/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {getStoreControls} from "../../shared/storeControls.js";
import {logInfo, logError} from "../../shared/logger.js";
import {
  calculateDiscount,
  recordPromoCodeUsage,
} from "../PromoCode/promocode.callable.js";
import {
  normalizeBatches,
  consumeFifoBatches,
  restoreFifoBatches,
  getNextFifoPrice,
} from "../Product/distributorBatch.helper.js";
import {getDeliveryStepForStatus} from "./order.validation.js";
import {
  getWalletSettings,
  calculateCoinRedemption,
  calculateEarnCoins,
  creditCoinsInTransaction,
  debitCoinsInTransaction,
  commitLockedCoinsInTransaction,
  awardFirstOrderBonusInTransaction,
} from "../Wallet/wallet.service.js";

/**
 * Error thrown when product stock is insufficient during order fulfillment.
 */
export class InsufficientStockError extends Error {
  /**
   * @param {string} message
   */
  constructor(message) {
    super(message);
    this.name = "InsufficientStockError";
  }
}

/**
 * Error thrown when live product/order total differs from verified Stripe paid amount.
 */
export class PriceMismatchError extends Error {
  /**
   * @param {string} message
   * @param {Object} details
   */
  constructor(message, details = {}) {
    super(message);
    this.name = "PriceMismatchError";
    this.details = details;
  }
}

/**
 * Rounds numbers safely to 2 decimal places.
 * @param {number} num
 * @return {number}
 */
const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

/**
 * Extracts the tax portion already included in a tax-inclusive gross amount.
 * @param {number} inclusiveAmount
 * @param {boolean} taxApplicable
 * @param {number|string|null} taxPercentage
 * @return {number}
 */
const calculateIncludedTax = (inclusiveAmount, taxApplicable, taxPercentage) => {
  const pct = Number(taxPercentage);
  if (taxApplicable !== true || !Number.isFinite(pct) || pct <= 0) return 0;
  return round2((Number(inclusiveAmount || 0) * pct) / (100 + pct));
};

/**
 * Parses a positive finite numeric value, returning null for empty strings, null, undefined, or <= 0.
 * @param {any} val
 * @return {number|null}
 */
const toPositiveNumber = (val) => {
  if (val === "" || val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
};

/**
 * Normalizes schemeId / schemeIds from a user document into a deduplicated string array.
 * @param {Object} userData
 * @return {Array<string>}
 */
const normalizeSchemeIds = (userData = {}) => {
  const raw = [];
  if (Array.isArray(userData.schemeIds)) {
    raw.push(...userData.schemeIds);
  } else if (userData.schemeIds) {
    raw.push(userData.schemeIds);
  }
  if (Array.isArray(userData.schemeId)) {
    raw.push(...userData.schemeId);
  } else if (userData.schemeId) {
    raw.push(userData.schemeId);
  }
  return [...new Set(raw.map((id) => String(id || "").trim()).filter(Boolean))];
};

/**
 * Merges duplicate items in the cart by productId and schemeId.
 * @param {Array<Object>} rawItems
 * @return {Array<Object>}
 */
const deduplicateItems = (rawItems = []) => {
  const map = new Map();

  for (const item of rawItems) {
    const productId = String(item.productId || "").trim();
    if (!productId) continue;

    const quantity = Math.max(1, parseInt(item.quantity, 10) || 1);
    const schemeId = item.schemeId ? String(item.schemeId).trim() : null;
    const key = `${productId}_${schemeId || "none"}`;

    if (map.has(key)) {
      const existing = map.get(key);
      existing.quantity += quantity;
    } else {
      map.set(key, {productId, quantity, schemeId});
    }
  }

  return Array.from(map.values());
};

/**
 * Fetches delivery configuration for the specified delivery type directly from Firestore (delivery_settings collection).
 * No default values are used; settings must exist in the database.
 * @param {string} deliveryType
 * @return {Promise<Object>}
 */
export const fetchDeliverySettingsFromDb = async (deliveryType) => {
  const targetType = String(deliveryType || "normal").trim().toLowerCase();
  const deliverySettingsCollection = db.collection("delivery_settings");

  let data = null;

  const directDoc = await deliverySettingsCollection.doc(targetType).get();
  if (directDoc.exists) {
    data = directDoc.data();
  }

  if (!data) {
    throw new Error(`Delivery configuration for "${targetType}" delivery does not exist in the database.`);
  }

  const isStatusActive = data.status !== undefined ? Boolean(data.status) : false;
  if (!isStatusActive) {
    throw new Error(`The delivery method "${targetType}" is currently not available.`);
  }

  return {
    delivery_type: targetType,
    status: isStatusActive,
    delivery_charge: Number(data.delivery_charge ?? 0),
    minimum_order_amount: Number(data.minimum_order_amount ?? 0),
    free_delivery_threshold: Number(data.free_delivery_threshold ?? 0),
  };
};

/**
 * Resolves the order items from direct productId or from the user's cart.
 * @param {string} userId
 * @param {Object} payload
 * @return {Promise<Array<Object>>}
 */
const resolveOrderItems = async (userId, payload = {}) => {
  const directProductId = String(payload.productId || "").trim();

  if (directProductId) {
    return deduplicateItems([{
      productId: directProductId,
      quantity: payload.quantity || 1,
      schemeId: payload.schemeId || null,
    }]);
  }

  if (Array.isArray(payload.items) && payload.items.length > 0) {
    return deduplicateItems(payload.items);
  }

  // Fetch from cart/{userId} first, then users/{userId}/cart subcollection
  const cartDoc = await db.collection("cart").doc(userId).get();
  let rawCartItems = [];
  if (cartDoc.exists) {
    const cartData = cartDoc.data() || {};
    if (Array.isArray(cartData.items)) {
      rawCartItems = cartData.items.filter(Boolean);
    }
  } else {
    const userCartSnap = await db.collection("users").doc(userId).collection("cart").get();
    rawCartItems = (userCartSnap?.docs || []).map((doc) => {
      const docData = doc.data() || {};
      return {
        ...docData,
        productId: docData.productId || docData.documentId || docData.id || doc.id,
      };
    });
  }

  const normalized = rawCartItems.map((item) => ({
    productId: item.productId || item.documentId || item.id,
    quantity: item.cartQuantity ?? item.quantity ?? 1,
    schemeId: item.schemeId || null,
  }));

  return deduplicateItems(normalized);
};

/**
 * Resolves deliveryType from user's placeId -> delivery_places/{placeId}.deliveryType,
 * unless courier delivery is explicitly requested.
 * @param {string} userId
 * @param {Object} payload
 * @return {Promise<{deliveryType: string, resolvedFromPlace: boolean}>}
 */
const resolveDeliveryType = async (userId, payload = {}) => {
  const explicitType = payload.deliveryType ?
    String(payload.deliveryType).trim().toLowerCase() :
    "";

  let placeId = String(payload.placeId || "").trim();
  if (!placeId && userId) {
    const userSnap = await db.collection("users").doc(userId).get();
    if (userSnap.exists) {
      placeId = String(userSnap.data()?.placeId || "").trim();
    }
  }

  let placeData = null;
  if (placeId) {
    const placeSnap = await db.collection("delivery_places").doc(placeId).get();
    if (!placeSnap.exists) {
      throw new Error("Selected delivery place does not exist.");
    }
    placeData = placeSnap.data() || {};
    if (placeData.status === false) {
      throw new Error("Delivery is currently unavailable for your selected place.");
    }
  }

  if (explicitType === "courier") {
    return {deliveryType: "courier", resolvedFromPlace: false, placeId: placeId || null};
  }

  if (placeData) {
    const placeDeliveryType = String(
        placeData.deliveryType || placeData.delivery_type || explicitType || "normal",
    ).trim().toLowerCase();
    return {deliveryType: placeDeliveryType, resolvedFromPlace: true, placeId};
  }

  return {deliveryType: explicitType || "normal", resolvedFromPlace: false, placeId: null};
};

/**
 * Evaluates delivery settings from database and postal serviceability.
 * @param {string} deliveryType
 * @param {string} postalCode
 * @param {boolean} skipPostalCheck
 * @return {Promise<Object>}
 */
const evaluateDeliverySettings = async (deliveryType, postalCode, skipPostalCheck = false) => {
  const targetType = String(deliveryType || "normal").trim().toLowerCase();

  // 1. Fetch strictly from the database (no hardcoded fallback defaults)
  const config = await fetchDeliverySettingsFromDb(targetType);

  // Validate German postal code serviceability for normal and monthly_van when not already resolved via placeId
  if (!skipPostalCheck && (targetType === "normal" || targetType === "monthly_van")) {
    const cleanPostal = String(postalCode || "").trim();
    if (!cleanPostal) {
      throw new Error("A valid postal code is required for delivery.");
    }

    try {
      // Query delivery_places to check if any places are defined
      const placesRef = db.collection("delivery_places");
      const anyPlacesSnap = await placesRef.limit(1).get();

      // Only enforce postal check if delivery_places has records
      if (!anyPlacesSnap.empty) {
        const placeQuery = await placesRef
            .where("postalCode", "==", cleanPostal)
            .where("status", "==", true)
            .limit(5)
            .get();

        if (placeQuery.empty) {
          throw new Error(`Delivery is currently unavailable for postal code "${cleanPostal}".`);
        }

        const matchesType = placeQuery.docs.some((doc) => {
          const d = doc.data();
          const dType = String(d.deliveryType || d.delivery_type || "normal").toLowerCase();
          return dType.includes(targetType === "monthly_van" ? "van" : "normal");
        });

        if (!matchesType) {
          throw new Error(`Postal code "${cleanPostal}" is not serviced under ${targetType} delivery.`);
        }
      }
    } catch (err) {
      if (err.message.includes("unavailable for postal code") || err.message.includes("not serviced")) {
        throw err;
      }
      logInfo("Postal code query warning:", {error: err.message});
    }
  }

  return config;
};

/**
 * Evaluates a single product document against an order line-item request,
 * computing authoritative price, tax, and FIFO batch consumption without mutating Firestore.
 * @param {FirebaseFirestore.DocumentSnapshot} productDoc
 * @param {Object} itemRequest
 * @param {Array<string>} [userSchemeIds]
 * @return {Object}
 */
const evaluateProductLineItem = (productDoc, itemRequest, userSchemeIds = []) => {
  if (!productDoc.exists) {
    throw new Error(`Product "${itemRequest.productId}" does not exist or has been removed.`);
  }

  const product = productDoc.data() || {};

  if (product.isActive === false || product.productVisible === false) {
    throw new Error(`Product "${product.productName || itemRequest.productId}" is not available for purchase.`);
  }

  const availableStock = Number(product.stock ?? 0);
  if (availableStock < itemRequest.quantity) {
    throw new InsufficientStockError(
        `Insufficient stock for "${product.productName}". Available: ${availableStock}, Requested: ${itemRequest.quantity}`,
    );
  }

  let unitPrice = toPositiveNumber(product.offerPrice) ?? toPositiveNumber(product.mrp) ?? 0;
  let appliedSchemeId = null;

  if (userSchemeIds.length > 0 && Array.isArray(product.schemes) && product.schemes.length > 0) {
    const productSchemeIds = Array.isArray(product.schemeIds) ? product.schemeIds : [];
    const requestedSchemeId = itemRequest.schemeId ? String(itemRequest.schemeId).trim() : null;
    const targetSchemeIds = requestedSchemeId ?
      (userSchemeIds.includes(requestedSchemeId) ? [requestedSchemeId] : []) :
      userSchemeIds;

    const matchedScheme = targetSchemeIds.length > 0 ?
      product.schemes.find(
          (s) =>
            s &&
            targetSchemeIds.includes(s.schemeId) &&
            (productSchemeIds.length === 0 || productSchemeIds.includes(s.schemeId)),
      ) :
      null;

    const schemeOfferPrice = toPositiveNumber(matchedScheme?.offerPrice);
    if (schemeOfferPrice !== null) {
      unitPrice = schemeOfferPrice;
      appliedSchemeId = matchedScheme.schemeId || null;
    }
  }

  if (unitPrice <= 0) {
    throw new Error(`Invalid price configured for "${product.productName}".`);
  }

  const itemSubtotal = round2(unitPrice * itemRequest.quantity);
  const itemTax = calculateIncludedTax(itemSubtotal, product.taxApplicable, product.taxPercentage);

  const currentBatches = normalizeBatches(product);
  const fifoResult = consumeFifoBatches(currentBatches, itemRequest.quantity);
  const distributorPrice = fifoResult.effectiveUnitCost;
  const itemCogs = fifoResult.totalCogs;

  return {
    product,
    unitPrice,
    itemSubtotal,
    itemTax,
    itemCogs,
    fifoResult,
    evaluatedItem: {
      productId: productDoc.id,
      productName: product.productName || "Product",
      sku: product.productSKU || "",
      thumbnail: product.thumbnail || "",
      unit: product.unit || "",
      quantity: itemRequest.quantity,
      price: unitPrice,
      mrp: Number(product.mrp ?? unitPrice),
      distributorPrice,
      itemCogs,
      costBatches: fifoResult.consumedBatches,
      tax: itemTax,
      taxPercentage: Number(product.taxPercentage || 0),
      total: itemSubtotal,
      ...(appliedSchemeId ? {schemeId: appliedSchemeId} : {}),
    },
  };
};

/**
 * Validates customer account, cart items, delivery settings, product stock/pricing,
 * promo discount, and totals without mutating Firestore.
 * Used by both COD order placement and Stripe Checkout session creation.
 * @param {string} userId
 * @param {Object} payload
 * @return {Promise<Object>}
 */
export const prepareValidatedOrderContext = async (userId, payload = {}) => {
  const userDoc = await db.collection("users").doc(userId).get();
  let userData = {};
  if (userDoc.exists) {
    userData = userDoc.data() || {};
    if (userData.isActive === false || userData.isBlocked === true) {
      throw new Error("Your account has been deactivated or restricted.");
    }
  }
  const userSchemeIds = normalizeSchemeIds(userData);

  const isDirectOrder = Boolean(String(payload.productId || "").trim());
  const rawItems = await resolveOrderItems(userId, payload);
  if (rawItems.length === 0) {
    throw new Error("Your cart is empty.");
  }

  const {deliveryType, resolvedFromPlace, placeId} = await resolveDeliveryType(userId, payload);
  const postalCode = payload.deliveryAddress?.postalCode;

  const deliveryConfig = await evaluateDeliverySettings(
      deliveryType,
      postalCode,
      resolvedFromPlace,
  );

  const productsCollection = db.collection("products");
  const productDocs = await Promise.all(
      rawItems.map((item) => productsCollection.doc(item.productId).get()),
  );

  let grossSubtotal = 0;
  let totalTax = 0;
  const evaluatedItems = [];

  for (let i = 0; i < rawItems.length; i++) {
    const lineEval = evaluateProductLineItem(productDocs[i], rawItems[i], userSchemeIds);
    grossSubtotal = round2(grossSubtotal + lineEval.itemSubtotal);
    totalTax = round2(totalTax + lineEval.itemTax);
    evaluatedItems.push(lineEval.evaluatedItem);
  }

  const minOrderAmount = Number(deliveryConfig.minimum_order_amount || 0);
  if (grossSubtotal < minOrderAmount) {
    throw new Error(
        `Minimum order amount for ${deliveryType} delivery is €${minOrderAmount}. Current subtotal is €${grossSubtotal}.`,
    );
  }

  const storeControls = await getStoreControls();
  if (!storeControls.acceptingOrders) {
    throw new Error(storeControls.closedMessage);
  }

  const promoInput = String(payload.promoCode || payload.promoCodeId || payload.promocode || "").trim();
  const shouldApplyPromo = Boolean(promoInput) && payload.usePromoCode !== false;
  if (shouldApplyPromo && !storeControls.promoCodeEnabled) {
    throw new Error("Promo codes are currently disabled.");
  }
  let promoDetails = null;
  if (shouldApplyPromo) {
    const discountResult = await calculateDiscount({
      userId,
      promoCodeId: promoInput,
      deliveryType,
      items: rawItems,
      productDocOnly: isDirectOrder,
    });
    promoDetails = discountResult?.data || null;
  }

  const discountAmount = promoDetails ?
    round2(Math.max(0, Math.min(Number(promoDetails.discountAmount || 0), grossSubtotal))) :
    0;

  const freeDeliveryThreshold = Number(deliveryConfig.free_delivery_threshold || 0);
  const deliveryFee =
    freeDeliveryThreshold > 0 && grossSubtotal >= freeDeliveryThreshold ?
      0 :
      round2(Number(deliveryConfig.delivery_charge || 0));

  let coinsToRedeem = 0;
  let coinDiscountAmount = 0;
  let coinConversionRateSnapshot = null;

  const wantsCoins = Boolean(payload.useCoins) || Number(payload.coinsToRedeem || 0) > 0;
  if (wantsCoins) {
    if (userData.redeemCoin !== true) {
      throw new Error("You have no option to redeem");
    }
    const [walletSettings, walletSnap] = await Promise.all([
      getWalletSettings(),
      db.collection("wallets").doc(userId).get(),
    ]);
    const walletData = walletSnap.exists ? walletSnap.data() || {} : {};
    const redemption = calculateCoinRedemption({
      walletData,
      settings: walletSettings,
      subtotal: grossSubtotal,
      deliveryFee,
      promoDiscount: discountAmount,
      hasPromoCode: Boolean(promoDetails),
      deliveryType,
      requestedCoins: payload.coinsToRedeem !== undefined ? Number(payload.coinsToRedeem) : null,
      userData,
    });
    if (!redemption.canRedeem && Number(payload.coinsToRedeem || 0) > 0) {
      throw new Error(redemption.reason || "Cannot redeem Super Coins for this order.");
    }
    coinsToRedeem = redemption.coinsToRedeem;
    coinDiscountAmount = redemption.coinDiscountAmount;
    coinConversionRateSnapshot = redemption.currencyPerCoin;
  }

  const grandTotal = round2(Math.max(0, grossSubtotal - discountAmount - coinDiscountAmount + deliveryFee));

  return {
    isDirectOrder,
    userSchemeIds,
    rawItems,
    deliveryType,
    placeId,
    resolvedFromPlace,
    deliveryConfig,
    promoInput,
    promoDetails,
    evaluatedItems,
    grossSubtotal,
    totalTax,
    discountAmount,
    coinsToRedeem,
    coinDiscountAmount,
    coinConversionRateSnapshot,
    deliveryFee,
    grandTotal,
  };
};

/**
 * Places an order atomically, evaluating all products in the database, verifying stock,
 * validating and deducting promocode discounts, and recording usage on order, customer, and promocode.
 * @param {string} userId
 * @param {string} userEmail
 * @param {Object} payload
 * @param {Object} [options]
 * @return {Promise<Object>}
 */
export const placeOrderService = async (userId, userEmail, payload, options = {}) => {
  const verifiedPayment = options?.verifiedPayment || null;
  const checkoutId = options?.checkoutId || null;
  const checkoutRef = options?.checkoutRef || null;

  const promoInput = String(payload.promoCode || payload.promoCodeId || payload.promocode || "").trim();
  const shouldApplyPromo = Boolean(promoInput) && payload.usePromoCode !== false;

  if (!verifiedPayment) {
    const storeControls = await getStoreControls();
    if (!storeControls.acceptingOrders) {
      throw new Error(storeControls.closedMessage);
    }
    if (!storeControls.codEnabled) {
      throw new Error("Cash on Delivery is currently disabled. Please use Online Payment.");
    }
    if (shouldApplyPromo && !storeControls.promoCodeEnabled) {
      throw new Error("Promo codes are currently disabled.");
    }
  }

  const isDirectOrder = Boolean(
      payload.productDocOnly || String(payload.productId || "").trim(),
  );
  const rawItems = await resolveOrderItems(userId, payload);
  if (rawItems.length === 0) {
    throw new Error("Your cart is empty.");
  }

  const {deliveryType, resolvedFromPlace} = await resolveDeliveryType(userId, payload);
  const postalCode = payload.deliveryAddress?.postalCode;

  // 1. Evaluate delivery settings & location pre-transaction
  const deliveryConfig = await evaluateDeliverySettings(
      deliveryType,
      postalCode,
      resolvedFromPlace,
  );

  // 2. If promo code is provided (and not explicitly disabled), validate and calculate discount using promocode.callable.js
  let promoDetails = null;
  if (shouldApplyPromo) {
    const discountResult = await calculateDiscount({
      userId,
      promoCodeId: promoInput,
      deliveryType,
      items: rawItems,
      productDocOnly: isDirectOrder,
    });
    promoDetails = discountResult?.data || null;
  }

  const counterRef = db.collection("configurations").doc("order");
  const orderRef = db.collection("orders").doc();
  const userRef = db.collection("users").doc(userId);
  const productsCollection = db.collection("products");

  // 3. Run Firestore transaction to evaluate products, verify stock, apply promocode, and place order
  const orderResult = await db.runTransaction(async (transaction) => {
    // 0. If linked to a pending_checkouts document, check idempotency first (all reads before writes)
    let checkoutSnap = null;
    if (checkoutRef) {
      checkoutSnap = await transaction.get(checkoutRef);
      if (checkoutSnap.exists) {
        const existingCheckout = checkoutSnap.data() || {};
        if (existingCheckout.orderDocId) {
          return {
            alreadyCompleted: true,
            orderId: existingCheckout.orderId || null,
            orderDocId: existingCheckout.orderDocId,
            totalAmount: Number(existingCheckout.totalAmount || 0),
            discount: Number(existingCheckout.discount || 0),
            promoCode: existingCheckout.promoDetails?.code || existingCheckout.promoCodeInput || null,
            promoCodeId: existingCheckout.promoDetails?.promoCodeId || null,
            productDocOnly: Boolean(existingCheckout.productDocOnly),
            customerName: existingCheckout.addressSnapshot?.fullName || "Customer",
            promoUsageRecorded: Boolean(existingCheckout.promoUsageRecorded),
            postOrderTasksCompleted: Boolean(existingCheckout.postOrderTasksCompleted),
            depletedBatchRecords: [],
          };
        }
      }
    }

    // A. Check user status
    const userDoc = await transaction.get(userRef);
    let userData = {};
    if (userDoc.exists) {
      userData = userDoc.data() || {};
      if (userData.isActive === false || userData.isBlocked === true) {
        throw new Error("Your account has been deactivated or restricted.");
      }
    }
    const userSchemeIds = normalizeSchemeIds(userData);

    // B. Fetch sequential order counter (e.g. ORD-1001)
    const counterDoc = await transaction.get(counterRef);
    const currentCounter = counterDoc.exists ? (counterDoc.data()?.counter || 1000) : 1000;
    const nextCounter = currentCounter + 1;
    const orderNumber = `ORD-${nextCounter}`;

    // C. Read all required product documents inside the transaction (all reads before writes)
    const productDocs = await Promise.all(
        rawItems.map((item) => transaction.get(productsCollection.doc(item.productId))),
    );

    const wantsCoins = Boolean(payload.useCoins) || Number(payload.coinsToRedeem || 0) > 0;
    let preloadedWalletSettings = null;
    let preloadedWalletSnap = null;
    let preloadedRedeemTxSnap = null;
    const redeemIdempotencyKey = `redeem_order:${orderRef.id}`;
    if (wantsCoins) {
      [preloadedWalletSettings, preloadedWalletSnap, preloadedRedeemTxSnap] = await Promise.all([
        getWalletSettings(transaction),
        transaction.get(db.collection("wallets").doc(userId)),
        transaction.get(db.collection("wallet_transactions").doc(redeemIdempotencyKey)),
      ]);
    }

    let grossSubtotal = 0;
    let totalTax = 0;
    let totalCogs = 0;
    const evaluatedItems = [];
    const depletedBatchRecords = [];

    // E. Evaluate each product document
    for (let i = 0; i < rawItems.length; i++) {
      const itemRequest = rawItems[i];
      const productDoc = productDocs[i];
      const lineEval = evaluateProductLineItem(productDoc, itemRequest, userSchemeIds);
      const {product, fifoResult} = lineEval;

      grossSubtotal = round2(grossSubtotal + lineEval.itemSubtotal);
      totalTax = round2(totalTax + lineEval.itemTax);
      totalCogs = round2(totalCogs + lineEval.itemCogs);
      evaluatedItems.push(lineEval.evaluatedItem);

      // Atomically decrement product stock and update remaining FIFO batches
      transaction.update(productDoc.ref, {
        distributorPrice: fifoResult.remainingBatches,
        stock: FieldValue.increment(-itemRequest.quantity),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const dBatch of fifoResult.depletedBatches || []) {
        const pid = String(dBatch.purchaseId || "").trim();
        if (!pid) continue;
        const stockOutDocId = `${productDoc.id}_${pid}`;
        const stockOutData = {
          productId: productDoc.id,
          productName: product.productName || "Product",
          sku: product.productSKU || "",
          purchaseId: pid,
          unitCost: Number(dBatch.price ?? 0),
          batchDate: dBatch.date || null,
          orderId: orderNumber,
          orderDocId: orderRef.id,
          soldOutAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        transaction.set(db.collection("batch_stock_outs").doc(stockOutDocId), stockOutData, {merge: true});
        depletedBatchRecords.push({
          docId: stockOutDocId,
          productId: productDoc.id,
          purchaseId: pid,
        });
      }
    }

    // F. Minimum order amount check for selected delivery method
    const minOrderAmount = Number(deliveryConfig.minimum_order_amount || 0);
    if (grossSubtotal < minOrderAmount) {
      throw new Error(
          `Minimum order amount for ${deliveryType} delivery is €${minOrderAmount}. Current subtotal is €${grossSubtotal}.`,
      );
    }

    // G. Promo code discount calculation (computed via promocode.callable.js)
    const discountAmount = promoDetails ?
      round2(Math.max(0, Math.min(Number(promoDetails.discountAmount || 0), grossSubtotal))) :
      0;

    // H. Final Delivery Fee & Grand Total
    const freeDeliveryThreshold = Number(deliveryConfig.free_delivery_threshold || 0);
    const deliveryFee =
      freeDeliveryThreshold > 0 && grossSubtotal >= freeDeliveryThreshold ?
        0 :
        round2(Number(deliveryConfig.delivery_charge || 0));

    let coinsRedeemed = 0;
    let coinDiscountAmount = 0;
    let coinConversionRateSnapshot = null;

    if (wantsCoins) {
      const walletData = preloadedWalletSnap?.exists ? preloadedWalletSnap.data() || {} : {};
      if (verifiedPayment) {
        // For Stripe fulfillment, coins were already locked at checkout creation.
        const requested = Math.floor(Number(payload.coinsToRedeem || 0));
        const rate = Number(preloadedWalletSettings?.conversion?.currencyPerCoin || 0.01);
        coinsRedeemed = Math.min(requested, Math.floor(Number(walletData.lockedBalance || requested)));
        coinDiscountAmount = round2(Math.min(
            Math.max(0, grossSubtotal - discountAmount + (preloadedWalletSettings?.redeemRules?.allowRedeemOnDeliveryFee ? deliveryFee : 0)),
            coinsRedeemed * rate,
        ));
        coinConversionRateSnapshot = rate;
        if (coinsRedeemed > 0) {
          await commitLockedCoinsInTransaction(transaction, {
            userId,
            amount: coinsRedeemed,
            idempotencyKey: redeemIdempotencyKey,
            orderId: orderNumber,
            checkoutId: checkoutId || null,
            note: `Redeemed ${coinsRedeemed} Super Coins on order ${orderNumber}`,
            settings: preloadedWalletSettings,
            walletSnap: preloadedWalletSnap,
            existingTxSnap: preloadedRedeemTxSnap,
          });
        }
      } else {
        if (userData.redeemCoin !== true) {
          throw new Error("You have no option to redeem");
        }
        const redemption = calculateCoinRedemption({
          walletData,
          settings: preloadedWalletSettings,
          subtotal: grossSubtotal,
          deliveryFee,
          promoDiscount: discountAmount,
          hasPromoCode: Boolean(promoDetails),
          deliveryType,
          requestedCoins: payload.coinsToRedeem !== undefined ? Number(payload.coinsToRedeem) : null,
          userData,
        });
        if (!redemption.canRedeem && Number(payload.coinsToRedeem || 0) > 0) {
          throw new Error(redemption.reason || "Cannot redeem Super Coins for this order.");
        }
        coinsRedeemed = redemption.coinsToRedeem;
        coinDiscountAmount = redemption.coinDiscountAmount;
        coinConversionRateSnapshot = redemption.currencyPerCoin;
        if (coinsRedeemed > 0) {
          await debitCoinsInTransaction(transaction, {
            userId,
            amount: coinsRedeemed,
            type: "redeem_order",
            idempotencyKey: redeemIdempotencyKey,
            orderId: orderNumber,
            note: `Redeemed ${coinsRedeemed} Super Coins on order ${orderNumber}`,
            settings: preloadedWalletSettings,
            walletSnap: preloadedWalletSnap,
            existingTxSnap: preloadedRedeemTxSnap,
          });
        }
      }
    }

    const grandTotal = round2(Math.max(0, grossSubtotal - discountAmount - coinDiscountAmount + deliveryFee));
    const netProfit = round2(grandTotal - totalCogs);
    const computedCents = Math.round(grandTotal * 100);

    logInfo("placeOrder calculation", {
      userId,
      userSchemeIds,
      orderId: orderNumber,
      orderDocId: orderRef.id,
      checkoutId,
      isStripeFulfillment: Boolean(verifiedPayment),
      deliveryType,
      itemCount: evaluatedItems.length,
      items: evaluatedItems.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        quantity: it.quantity,
        unitPrice: it.price,
        schemeId: it.schemeId || null,
        itemSubtotal: it.total,
        itemTax: it.tax,
        taxPercentage: it.taxPercentage,
        itemCogs: it.itemCogs,
      })),
      grossSubtotal,
      totalTax,
      discountAmount,
      promoCode: promoDetails ? (promoDetails.code || promoInput) : null,
      promoCodeId: promoDetails ? promoDetails.promoCodeId : null,
      deliveryFee,
      freeDeliveryThreshold,
      minOrderAmount,
      grandTotal,
      totalCogs,
      netProfit,
      computedCents,
      verifiedPaidAmountCents: verifiedPayment ? Number(verifiedPayment.paidAmountCents) : null,
    });

    if (verifiedPayment) {
      if (computedCents !== Number(verifiedPayment.paidAmountCents)) {
        throw new PriceMismatchError(
            `Order total (${computedCents} cents) does not match verified Stripe paid amount (${verifiedPayment.paidAmountCents} cents).`,
            {computedCents, paidAmountCents: verifiedPayment.paidAmountCents},
        );
      }
    }

    // I. Construct customer profile
    const customerName = payload.deliveryAddress?.fullName || userData.name || userData.displayName || "Customer";
    const customerPhone = payload.deliveryAddress?.phone || userData.phone || userData.phoneNumber || "";

    const newOrderData = {
      orderId: orderNumber,
      orderDocId: orderRef.id,
      userId,
      customerId: userId,
      customerEmail: userEmail || userData.email || "",
      customerName,
      customerPhone,
      deliveryAddress: payload.deliveryAddress,
      deliveryType,
      items: evaluatedItems,
      totalItems: evaluatedItems.reduce((acc, it) => acc + it.quantity, 0),
      grossSubtotal,
      subtotal: grossSubtotal,
      taxCollected: totalTax,
      tax: totalTax,
      deliveryCharge: deliveryFee,
      shipping: deliveryFee,
      discount: discountAmount,
      coinsRedeemed,
      coinDiscountAmount,
      coinConversionRateSnapshot,
      coinsEarned: 0,
      coinsAwardedAt: null,
      coinsReversedAt: null,
      totalAmount: grandTotal,
      total: grandTotal,
      costOfGoods: totalCogs,
      netProfit,
      status: "new",
      deliveryStep: 1,
      platform: ["web", "app", "android", "ios"].includes(
          String(payload.platform || "web").trim().toLowerCase(),
      ) ?
        String(payload.platform || "web").trim().toLowerCase() :
        "web",
      paymentStatus: verifiedPayment ? "Paid" : "Pending",
      paymentMethod: verifiedPayment ?
        (verifiedPayment.paymentMethodLabel || "Stripe") :
        (payload.paymentMethod || "Cash on Delivery"),
      ...(verifiedPayment ? {
        paymentChannel: "online",
        paymentGateway: "stripe",
        stripeSessionId: verifiedPayment.stripeSessionId,
        gatewaySessionId: verifiedPayment.stripeSessionId,
        gatewayPaymentId: verifiedPayment.paymentIntentId,
        paymentTransactionId: verifiedPayment.paymentIntentId,
        paidAmount: verifiedPayment.paidAmount,
        paidAt: verifiedPayment.paidAt,
        checkoutId,
      } : {}),
      notes: payload.notes || "",
      promoCode: promoDetails ? (promoDetails.code || promoInput) : null,
      promoCodeId: promoDetails ? promoDetails.promoCodeId : null,
      promoCodeDetails: promoDetails ? {
        id: promoDetails.promoCodeId,
        code: promoDetails.code || promoInput,
        name: promoDetails.name || "",
        discountType: promoDetails.discountType || "percentage",
        discountValue: Number(promoDetails.discountValue || 0),
        discountAmount,
        maxDiscountValue: promoDetails.maxDiscountValue ?? null,
      } : null,
      orderDate: new Date().toISOString(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    // J. Write order document, update order counter, and complete pending_checkouts if present
    transaction.set(orderRef, newOrderData);
    transaction.set(counterRef, {
      counter: nextCounter,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});

    if (checkoutRef) {
      transaction.set(checkoutRef, {
        orderDocId: orderRef.id,
        orderId: orderNumber,
        checkoutStatus: "completed",
        paymentStatus: "Paid",
        gatewayPaymentId: verifiedPayment?.paymentIntentId || null,
        paymentTransactionId: verifiedPayment?.paymentIntentId || null,
        paidAmount: verifiedPayment?.paidAmount ?? grandTotal,
        paidAt: verifiedPayment?.paidAt || FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }

    return {
      alreadyCompleted: false,
      orderId: orderNumber,
      orderDocId: orderRef.id,
      totalAmount: grandTotal,
      discount: discountAmount,
      promoCode: promoDetails ? (promoDetails.code || promoInput) : null,
      promoCodeId: promoDetails ? promoDetails.promoCodeId : null,
      productDocOnly: isDirectOrder,
      customerName,
      promoUsageRecorded: Boolean(checkoutSnap?.exists && checkoutSnap.data()?.promoUsageRecorded),
      postOrderTasksCompleted: Boolean(checkoutSnap?.exists && checkoutSnap.data()?.postOrderTasksCompleted),
      depletedBatchRecords,
    };
  });

  if (orderResult.alreadyCompleted) {
    delete orderResult.depletedBatchRecords;
    return orderResult;
  }

  if (orderResult.promoCodeId && !orderResult.promoUsageRecorded) {
    const idempotencyKey =
      verifiedPayment?.paymentIntentId ||
      checkoutId ||
      orderResult.orderDocId ||
      orderResult.orderId;
    try {
      await recordPromoCodeUsage(userId, orderResult.promoCodeId, {
        idempotencyKey,
        orderId: orderResult.orderId,
        orderDocId: orderResult.orderDocId,
        checkoutId,
        paymentIntentId: verifiedPayment?.paymentIntentId || null,
      });
      if (checkoutRef) {
        await checkoutRef.set({
          promoUsageRecorded: true,
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      }
      orderResult.promoUsageRecorded = true;
    } catch (promoUsageErr) {
      if (verifiedPayment) {
        logError("Paid order promo usage recording conflict:", {
          orderId: orderResult.orderId,
          promoCodeId: orderResult.promoCodeId,
          error: promoUsageErr.message,
        });
        orderResult.promoUsageConflictError = promoUsageErr.message;
      } else {
        throw promoUsageErr;
      }
    }
  }

  if (Array.isArray(orderResult.depletedBatchRecords) && orderResult.depletedBatchRecords.length > 0) {
    try {
      const uniqueBillIds = [...new Set(
          orderResult.depletedBatchRecords
              .map((r) => r.purchaseId)
              .filter((id) => id && id !== "LEGACY" && id !== "INITIAL_MIGRATION"),
      )];
      if (uniqueBillIds.length > 0) {
        const billSnaps = await Promise.all(
            uniqueBillIds.map((bid) => db.collection("purchase_bills").doc(bid).get()),
        );
        const billMap = new Map();
        billSnaps.forEach((snap) => {
          if (snap.exists) billMap.set(snap.id, snap.data() || {});
        });

        await Promise.all(
            orderResult.depletedBatchRecords.map((rec) => {
              const bill = billMap.get(rec.purchaseId);
              if (!bill) return Promise.resolve();
              const billItem = Array.isArray(bill.items) ?
                bill.items.find((it) => it?.productId === rec.productId) :
                null;
              return db.collection("batch_stock_outs").doc(rec.docId).set({
                billNo: bill.billNo || rec.purchaseId,
                vendorId: bill.vendorId || "",
                vendorName: bill.vendorName || "",
                billDate: bill.billDate || bill.createdAt || null,
                purchasedQty: Number(billItem?.quantity || 0),
              }, {merge: true});
            }),
        );
      }
    } catch (enrichErr) {
      logError("Non-fatal: failed to enrich batch_stock_outs metadata:", {error: enrichErr.message});
    }
  }

  delete orderResult.depletedBatchRecords;
  return orderResult;
};

/**
 * Evaluates a promo code for a given user and optional cart items/subtotal.
 * Delegates to calculateDiscount in promocode.callable.js.
 * @param {string} userId
 * @param {Object} payload
 * @return {Promise<Object>}
 */
export const validatePromoCodeService = async (userId, payload = {}) => {
  const storeControls = await getStoreControls();
  if (!storeControls.promoCodeEnabled) {
    throw new Error("Promo codes are currently disabled.");
  }

  const promoInput = String(payload.promoCode || payload.promoCodeId || payload.promocode || "").trim();
  if (!promoInput) {
    throw new Error("A promo code is required.");
  }

  const directProductId = String(payload.productId || "").trim();
  const rawItems = directProductId ?
    deduplicateItems([{
      productId: directProductId,
      quantity: payload.quantity || 1,
      schemeId: payload.schemeId || null,
    }]) :
    deduplicateItems(payload.items || []);
  const isDirectOrder = Boolean(
      payload.productDocOnly || directProductId || rawItems.length > 0,
  );
  const discountResult = await calculateDiscount({
    userId,
    promoCodeId: promoInput,
    deliveryType: payload.deliveryType || null,
    items: rawItems.length > 0 ? rawItems : null,
    productDocOnly: isDirectOrder,
  });

  const data = discountResult?.data || {};
  return {
    valid: true,
    promoCode: data.code || promoInput,
    promoCodeId: data.promoCodeId || null,
    name: data.name || "",
    description: "",
    discountType: data.discountType,
    discountValue: Number(data.discountValue || 0),
    maxDiscountValue: data.maxDiscountValue ?? null,
    discountAmount: Number(data.discountAmount || 0),
    applicableSubtotal: Number(data.cartTotal || 0),
    grossSubtotal: Number(data.cartTotal || 0),
    message: `Promo code "${data.code || promoInput}" is valid.`,
  };
};

/**
 * Executes post-order actions: clears customer cart and records admin notifications.
 * @param {string} userId
 * @param {Object} orderResult
 */
export const postOrderTasks = async (userId, orderResult) => {
  try {
    const batch = db.batch();

    // Only clear cart when the order was placed from cart (not productDocOnly direct order)
    if (!orderResult.productDocOnly) {
      // 1. Clear cart subcollections if any exist
      const cartRef = db.collection("users").doc(userId).collection("cart");
      const cartSnap = await cartRef.get();
      cartSnap.docs.forEach((doc) => batch.delete(doc.ref));

      // 2. Also clear cart/{userId} doc if it exists
      const topCartRef = db.collection("cart").doc(userId);
      const topCartSnap = await topCartRef.get();
      if (topCartSnap.exists) {
        batch.delete(topCartRef);
      }

      // 3. Also clear cart field on the user document itself if present
      const userDocRef = db.collection("users").doc(userId);
      batch.set(userDocRef, {
        cart: [],
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }

    // 3. Post an admin notification (including promo discount note if applicable)
    const promoNote = orderResult.discount > 0 ?
      ` (Discount applied: €${Number(orderResult.discount).toFixed(2)} via promo "${orderResult.promoCode}")` :
      "";
    const adminNotificationRef = db.collection("admin_notification").doc();
    batch.set(adminNotificationRef, {
      title: "New Order Received",
      body: `Order ${orderResult.orderId} placed by ${orderResult.customerName} for €${Number(orderResult.totalAmount).toFixed(2)}.${promoNote}`,
      orderId: orderResult.orderId,
      orderDocId: orderResult.orderDocId,
      type: "ORDER",
      status: "Unread",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    logInfo(`Post-order tasks completed for ${orderResult.orderId}`);
  } catch (err) {
    logError("Post-order tasks error:", {error: err.message});
  }
};

/**
 * Updates an existing order's fulfillment or payment status atomically.
 * Restores product stock once when transitioning a non-cancelled order to Cancelled.
 * @param {string} adminId
 * @param {Object} payload
 * @return {Promise<Object>}
 */
export const updateOrderStatusService = async (adminId, payload = {}) => {
  const orderRef = db.collection("orders").doc(payload.orderDocId);

  return await db.runTransaction(async (transaction) => {
    const orderSnap = await transaction.get(orderRef);
    if (!orderSnap.exists) {
      throw new Error("Order not found.");
    }

    const orderData = orderSnap.data() || {};
    const prevStatus = String(orderData.status || "new");
    const nextStatus = payload.status || prevStatus;

    const shouldRestoreStock =
      prevStatus.toLowerCase() !== "cancelled" &&
      nextStatus.toLowerCase() === "cancelled" &&
      orderData.stockRestored !== true;

    const itemRestores = [];
    if (shouldRestoreStock && Array.isArray(orderData.items)) {
      const restoreByProduct = new Map();
      for (const item of orderData.items) {
        const pid = String(item.productId || item.id || "").trim();
        const qty = Number(item.quantity || item.qty || 0);
        if (pid && qty > 0) {
          const entry = restoreByProduct.get(pid) || {quantity: 0, batches: []};
          entry.quantity += qty;
          if (Array.isArray(item.costBatches) && item.costBatches.length > 0) {
            entry.batches.push(...item.costBatches);
          } else if (item.distributorPrice !== undefined && item.distributorPrice !== null) {
            entry.batches.push({
              purchaseId: `ORDER_RESTORE_${orderData.orderId || orderRef.id}`,
              price: Number(item.distributorPrice || 0),
              quantity: qty,
              date: orderData.createdAt || new Date(),
            });
          }
          restoreByProduct.set(pid, entry);
        }
      }

      for (const [productId, restoreInfo] of restoreByProduct.entries()) {
        const productRef = db.collection("products").doc(productId);
        const productSnap = await transaction.get(productRef);
        if (productSnap.exists) {
          itemRestores.push({
            productRef,
            productData: productSnap.data() || {},
            quantity: restoreInfo.quantity,
            batches: restoreInfo.batches,
          });
        }
      }
    }

    const orderUserId = String(orderData.userId || orderData.customerId || "").trim();
    const nextStatusLower = nextStatus.toLowerCase();
    const prevStatusLower = prevStatus.toLowerCase();
    const nextPaymentStatus = payload.paymentStatus || orderData.paymentStatus || "Pending";

    const shouldEvaluateEarn = Boolean(orderUserId) && nextStatusLower === "delivered" && !orderData.coinsAwardedAt;
    const shouldRefundRedeemed = Boolean(orderUserId) &&
      prevStatusLower !== "cancelled" &&
      nextStatusLower === "cancelled" &&
      Number(orderData.coinsRedeemed || 0) > 0 &&
      !orderData.coinsReversedAt;
    const shouldClawbackEarned = Boolean(orderUserId) &&
      prevStatusLower !== "cancelled" &&
      nextStatusLower === "cancelled" &&
      Number(orderData.coinsEarned || 0) > 0 &&
      Boolean(orderData.coinsAwardedAt) &&
      !orderData.coinsReversedAt;

    let walletSettingsForStatus = null;
    let walletSnapForStatus = null;
    let statusWalletTxSnap = null;
    let firstOrderBonusTxSnap = null;
    let userOrdersSnapForBonus = null;
    const earnTxId = `earn_order:${orderRef.id}`;
    const refundTxId = `refund_order:${orderRef.id}`;
    const clawbackTxId = `clawback_cancel:${orderRef.id}`;
    const firstOrderBonusTxId = `bonus_first_order:${orderUserId}`;

    if (shouldEvaluateEarn || shouldRefundRedeemed || shouldClawbackEarned) {
      const targetTxId = shouldEvaluateEarn ? earnTxId : (shouldRefundRedeemed ? refundTxId : clawbackTxId);
      const readTasks = [
        getWalletSettings(transaction),
        transaction.get(db.collection("wallets").doc(orderUserId)),
        transaction.get(db.collection("wallet_transactions").doc(targetTxId)),
      ];
      if (shouldEvaluateEarn) {
        readTasks.push(
            transaction.get(db.collection("wallet_transactions").doc(firstOrderBonusTxId)),
            transaction.get(db.collection("orders").where("userId", "==", orderUserId)),
        );
      }
      [
        walletSettingsForStatus,
        walletSnapForStatus,
        statusWalletTxSnap,
        firstOrderBonusTxSnap = null,
        userOrdersSnapForBonus = null,
      ] = await Promise.all(readTasks);
    }

    const updateFields = {
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: adminId,
    };

    if (payload.status) {
      updateFields.status = payload.status;
      updateFields.deliveryStep = getDeliveryStepForStatus(payload.status);
      if (payload.status === "delivered" && !orderData.deliveredAt) {
        updateFields.deliveredAt = FieldValue.serverTimestamp();
      }
      if (payload.status === "cancelled" && !orderData.cancelledAt) {
        updateFields.cancelledAt = FieldValue.serverTimestamp();
      }
    }

    if (payload.paymentStatus) {
      updateFields.paymentStatus = payload.paymentStatus;
    }

    if (payload.paidAmount !== undefined) {
      updateFields.paidAmount = round2(payload.paidAmount);
    }

    if (payload.note !== undefined) {
      updateFields.adminNote = payload.note;
    }

    const resolvedPromoDiscount = orderData.promoDiscount !== undefined ?
      round2(Math.max(0, Number(orderData.promoDiscount))) :
      (orderData.promoCodeDetails?.discountAmount !== undefined ?
        round2(Math.max(0, Number(orderData.promoCodeDetails.discountAmount))) :
        round2(Math.max(0, Number(orderData.discount || 0) - Number(orderData.extraDiscount || 0))));
    let resolvedExtraDiscount = round2(Math.max(0, Number(orderData.extraDiscount || 0)));
    let resolvedExtraDiscountType = orderData.extraDiscountType === "percentage" ? "percentage" : "fixed";
    let resolvedExtraDiscountValue = round2(
        Math.max(0, Number(orderData.extraDiscountValue ?? resolvedExtraDiscount)),
    );
    let resolvedDiscount = round2(Math.max(0, Number(orderData.discount ?? resolvedPromoDiscount)));
    let resolvedTotalAmount = round2(Number(orderData.totalAmount ?? orderData.total ?? 0));
    let resolvedNetProfit = round2(Number(orderData.netProfit ?? 0));

    if (payload.extraDiscount !== undefined) {
      const grossSubtotal = round2(Number(orderData.grossSubtotal ?? orderData.subtotal ?? 0));
      const deliveryFee = round2(Number(orderData.deliveryCharge ?? orderData.shipping ?? 0));
      const maxExtra = round2(Math.max(0, grossSubtotal + deliveryFee - resolvedPromoDiscount));
      resolvedExtraDiscountType = payload.extraDiscountType === "percentage" ? "percentage" : "fixed";
      const rawValue = round2(Math.max(0, Number(payload.extraDiscount)));

      if (resolvedExtraDiscountType === "percentage") {
        resolvedExtraDiscountValue = round2(Math.min(100, rawValue));
        const computedExtra = round2((grossSubtotal * resolvedExtraDiscountValue) / 100);
        resolvedExtraDiscount = round2(Math.min(computedExtra, maxExtra));
      } else {
        resolvedExtraDiscount = round2(Math.min(rawValue, maxExtra));
        resolvedExtraDiscountValue = resolvedExtraDiscount;
      }

      resolvedDiscount = round2(resolvedPromoDiscount + resolvedExtraDiscount);
      resolvedTotalAmount = round2(Math.max(0, grossSubtotal + deliveryFee - resolvedDiscount));
      const totalCogs = round2(Number(orderData.costOfGoods ?? 0));
      resolvedNetProfit = round2(resolvedTotalAmount - totalCogs);

      updateFields.promoDiscount = resolvedPromoDiscount;
      updateFields.extraDiscount = resolvedExtraDiscount;
      updateFields.extraDiscountType = resolvedExtraDiscountType;
      updateFields.extraDiscountValue = resolvedExtraDiscountValue;
      updateFields.discount = resolvedDiscount;
      updateFields.totalAmount = resolvedTotalAmount;
      updateFields.total = resolvedTotalAmount;
      updateFields.netProfit = resolvedNetProfit;
    }

    if (shouldRestoreStock) {
      updateFields.stockRestored = true;
      for (const {productRef, productData, quantity, batches} of itemRestores) {
        const updatePayload = {
          stock: FieldValue.increment(quantity),
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (Array.isArray(productData.distributorPrice) || batches.length > 0) {
          updatePayload.distributorPrice = restoreFifoBatches(
              normalizeBatches(productData),
              batches,
          );
        }
        transaction.update(productRef, updatePayload);

        for (const restored of batches) {
          const pid = String(restored?.purchaseId || "").trim();
          if (!pid) continue;
          transaction.delete(db.collection("batch_stock_outs").doc(`${productRef.id}_${pid}`));
        }
      }
    }

    if (shouldEvaluateEarn && walletSettingsForStatus) {
      const requirePaid = walletSettingsForStatus.earnRules?.requirePaidStatus !== false;
      const isPaidOk = !requirePaid || String(nextPaymentStatus).toLowerCase() === "paid";
      if (isPaidOk) {
        let latestWalletSnap = walletSnapForStatus;
        const earnedCoins = calculateEarnCoins({
          subtotal: Number(orderData.grossSubtotal ?? orderData.subtotal ?? 0),
          deliveryFee: Number(orderData.deliveryCharge ?? orderData.shipping ?? 0),
          promoDiscount: resolvedPromoDiscount,
          coinDiscountAmount: Number(orderData.coinDiscountAmount || 0),
          hasPromoCode: Boolean(orderData.promoCode || orderData.promoCodeId),
          deliveryType: orderData.deliveryType || null,
          settings: walletSettingsForStatus,
        });
        if (earnedCoins > 0) {
          const earnResult = await creditCoinsInTransaction(transaction, {
            userId: orderUserId,
            amount: earnedCoins,
            type: "earn_order",
            idempotencyKey: earnTxId,
            orderId: orderData.orderId || orderRef.id,
            note: `Earned ${earnedCoins} Super Coins on delivered order ${orderData.orderId || orderRef.id}`,
            createdBy: "system",
            settings: walletSettingsForStatus,
            walletSnap: latestWalletSnap,
            existingTxSnap: statusWalletTxSnap,
          });
          if (earnResult.applied && earnResult.walletData) {
            latestWalletSnap = {exists: true, data: () => earnResult.walletData};
          }
          updateFields.coinsEarned = earnedCoins;
        }

        const firstOrderRes = await awardFirstOrderBonusInTransaction(transaction, {
          userId: orderUserId,
          orderId: orderData.orderId || orderRef.id,
          orderDocId: orderRef.id,
          settings: walletSettingsForStatus,
          walletSnap: latestWalletSnap,
          existingBonusTxSnap: firstOrderBonusTxSnap,
          userOrdersSnap: userOrdersSnapForBonus,
        });
        if (firstOrderRes.applied && firstOrderRes.coins > 0) {
          updateFields.firstOrderBonusCoins = firstOrderRes.coins;
        }

        if (earnedCoins > 0 || firstOrderRes.applied) {
          updateFields.coinsAwardedAt = FieldValue.serverTimestamp();
        }
      }
    } else if (shouldRefundRedeemed && walletSettingsForStatus) {
      await creditCoinsInTransaction(transaction, {
        userId: orderUserId,
        amount: Number(orderData.coinsRedeemed || 0),
        type: "refund_order",
        idempotencyKey: refundTxId,
        orderId: orderData.orderId || orderRef.id,
        note: `Refunded ${orderData.coinsRedeemed} Super Coins for cancelled order ${orderData.orderId || orderRef.id}`,
        createdBy: adminId,
        settings: walletSettingsForStatus,
        walletSnap: walletSnapForStatus,
        existingTxSnap: statusWalletTxSnap,
      });
      updateFields.coinsReversedAt = FieldValue.serverTimestamp();
    } else if (shouldClawbackEarned && walletSettingsForStatus) {
      await debitCoinsInTransaction(transaction, {
        userId: orderUserId,
        amount: Number(orderData.coinsEarned || 0),
        type: "clawback_cancel",
        idempotencyKey: clawbackTxId,
        orderId: orderData.orderId || orderRef.id,
        note: `Reversed ${orderData.coinsEarned} earned Super Coins for cancelled order ${orderData.orderId || orderRef.id}`,
        createdBy: adminId,
        settings: walletSettingsForStatus,
        allowNegative: true,
        walletSnap: walletSnapForStatus,
        existingTxSnap: statusWalletTxSnap,
      });
      updateFields.coinsReversedAt = FieldValue.serverTimestamp();
    }

    transaction.update(orderRef, updateFields);

    return {
      orderDocId: orderRef.id,
      orderId: orderData.orderId || orderRef.id,
      previousStatus: prevStatus,
      status: nextStatus,
      deliveryStep: getDeliveryStepForStatus(nextStatus),
      paymentStatus: payload.paymentStatus || orderData.paymentStatus || "Pending",
      paymentMethod: orderData.paymentMethod || "",
      paymentTransactionId: orderData.paymentTransactionId || orderData.gatewayPaymentId || null,
      paidAmount:
        payload.paidAmount !== undefined ?
          round2(payload.paidAmount) :
          round2(orderData.paidAmount ?? 0),
      promoDiscount: resolvedPromoDiscount,
      extraDiscount: resolvedExtraDiscount,
      extraDiscountType: resolvedExtraDiscountType,
      extraDiscountValue: resolvedExtraDiscountValue,
      discount: resolvedDiscount,
      totalAmount: resolvedTotalAmount,
      netProfit: resolvedNetProfit,
      stockRestored: shouldRestoreStock,
    };
  });
};

/**
 * Seeds sample orders covering all statuses, payment methods, payment statuses,
 * delivery types, promo codes, delivery fees, and multi-date time-series entries.
 * @param {string} adminId
 * @return {Promise<Object>}
 */
export const seedExampleOrdersService = async (adminId) => {
  const [productsSnap, usersSnap, promoSnap, counterSnap] = await Promise.all([
    db.collection("products").get(),
    db.collection("users").limit(10).get(),
    db.collection("promo_codes").limit(5).get(),
    db.collection("configurations").doc("order").get(),
  ]);

  if (productsSnap.empty) {
    throw new Error("No products found in the database. Please add at least one product first.");
  }

  const products = productsSnap.docs.map((doc) => ({
    id: doc.id,
    ref: doc.ref,
    data: doc.data() || {},
    batches: normalizeBatches(doc.data() || {}),
    stock: Number((doc.data() || {}).stock ?? 0),
  }));

  const users = usersSnap.docs.map((doc) => {
    const u = doc.data() || {};
    return {
      id: doc.id,
      name: u.name || u.displayName || "Sample Customer",
      email: u.email || `${doc.id}@example.com`,
      phone: u.phone || u.phoneNumber || "+49 170 1234567",
      address: u.address || u.deliveryAddress || null,
    };
  });

  if (users.length === 0) {
    users.push(
        {
          id: "sample_customer_1",
          name: "Aarav Menon",
          email: "aarav.menon@example.com",
          phone: "+49 170 1112233",
        },
        {
          id: "sample_customer_2",
          name: "Meera Nair",
          email: "meera.nair@example.com",
          phone: "+49 171 4445566",
        },
        {
          id: "sample_customer_3",
          name: "Rohan Pillai",
          email: "rohan.pillai@example.com",
          phone: "+49 172 7778899",
        },
    );
  }

  const activePromo = promoSnap.docs.find((d) => d.data()?.isActive !== false);
  const samplePromo = activePromo ? {
    id: activePromo.id,
    code: activePromo.data()?.code || "WELCOME10",
    name: activePromo.data()?.name || "Sample Promo",
    discountType: activePromo.data()?.discountType || "percentage",
    discountValue: Number(activePromo.data()?.discountValue || 10),
    maxDiscountValue: activePromo.data()?.maxDiscountValue ?? 15,
  } : {
    id: "SAMPLE_PROMO_10",
    code: "WELCOME10",
    name: "Sample 10% Off",
    discountType: "percentage",
    discountValue: 10,
    maxDiscountValue: 15,
  };

  const sampleCities = [
    {city: "Berlin", postalCode: "10115", state: "Berlin", stateCode: "BE", addressLine: "Friedrichstraße 102"},
    {city: "Munich", postalCode: "80331", state: "Bavaria", stateCode: "BY", addressLine: "Marienplatz 14"},
    {city: "Hamburg", postalCode: "20095", state: "Hamburg", stateCode: "HH", addressLine: "Mönckebergstraße 22"},
    {city: "Frankfurt", postalCode: "60311", state: "Hesse", stateCode: "HE", addressLine: "Zeil 48"},
  ];

  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;

  const scenarios = [
    {
      status: "delivered",
      paymentMethod: "Cash on Delivery",
      paymentStatus: "Paid",
      deliveryType: "normal",
      usePromo: true,
      deliveryFee: 0,
      itemCount: 2,
      daysAgo: 0,
      notes: "Sample delivered COD Paid order with promo & free delivery",
    },
    {
      status: "delivered",
      paymentMethod: "UPI",
      paymentStatus: "Paid",
      deliveryType: "monthly_van",
      usePromo: false,
      deliveryFee: 4.99,
      itemCount: 3,
      daysAgo: 1,
      notes: "Sample delivered UPI Paid monthly van order",
    },
    {
      status: "delivered",
      paymentMethod: "Bank Transfer",
      paymentStatus: "Partial",
      deliveryType: "courier",
      usePromo: true,
      deliveryFee: 6.99,
      itemCount: 2,
      daysAgo: 3,
      notes: "Sample delivered Bank Transfer Partial payment courier order",
    },
    {
      status: "delivered",
      paymentMethod: "Credit Card",
      paymentStatus: "Pending",
      deliveryType: "normal",
      usePromo: false,
      deliveryFee: 0,
      itemCount: 1,
      daysAgo: 7,
      notes: "Sample delivered Credit Card Pending payment order",
    },
    {
      status: "delivered",
      paymentMethod: "Debit Card",
      paymentStatus: "Paid",
      deliveryType: "courier",
      usePromo: false,
      deliveryFee: 5.99,
      itemCount: 2,
      daysAgo: 35,
      notes: "Sample delivered Debit Card Paid previous-month order",
    },
    {
      status: "new",
      paymentMethod: "Cash on Delivery",
      paymentStatus: "Pending",
      deliveryType: "normal",
      usePromo: false,
      deliveryFee: 4.99,
      itemCount: 2,
      daysAgo: 0,
      notes: "Sample new COD order",
    },
    {
      status: "processing",
      paymentMethod: "UPI",
      paymentStatus: "Paid",
      deliveryType: "monthly_van",
      usePromo: true,
      deliveryFee: 0,
      itemCount: 2,
      daysAgo: 0,
      notes: "Sample processing UPI Paid order with promo",
    },
    {
      status: "dispatch",
      paymentMethod: "Bank Transfer",
      paymentStatus: "Partial",
      deliveryType: "courier",
      usePromo: false,
      deliveryFee: 6.99,
      itemCount: 1,
      daysAgo: 1,
      notes: "Sample dispatch Bank Transfer Partial order",
    },
    {
      status: "outfordelivery",
      paymentMethod: "Credit Card",
      paymentStatus: "Paid",
      deliveryType: "normal",
      usePromo: false,
      deliveryFee: 0,
      itemCount: 3,
      daysAgo: 0,
      notes: "Sample out-for-delivery Credit Card Paid order",
    },
    {
      status: "cancelled",
      paymentMethod: "Other",
      paymentStatus: "Failed",
      deliveryType: "normal",
      usePromo: true,
      deliveryFee: 4.99,
      itemCount: 1,
      daysAgo: 2,
      notes: "Sample cancelled order with Failed payment",
    },
  ];

  let nextCounter = counterSnap.exists ? Number(counterSnap.data()?.counter || 1000) : 1000;
  const batch = db.batch();
  const createdOrders = [];
  const modifiedProducts = new Set();

  for (let i = 0; i < scenarios.length; i++) {
    const sc = scenarios[i];
    nextCounter += 1;
    const orderNumber = `ORD-${nextCounter}`;
    const orderRef = db.collection("orders").doc();
    const customer = users[i % users.length];
    const addr = sampleCities[i % sampleCities.length];

    const evaluatedItems = [];
    let grossSubtotal = 0;
    let totalTax = 0;
    let totalCogs = 0;

    const itemsToPick = Math.min(sc.itemCount, products.length);
    for (let j = 0; j < itemsToPick; j++) {
      const prod = products[(i + j) % products.length];
      const pData = prod.data;
      const qty = (j % 3) + 1;
      const unitPrice = toPositiveNumber(pData.offerPrice) ?? toPositiveNumber(pData.mrp) ?? 9.99;
      const itemSubtotal = round2(unitPrice * qty);
      const itemTax = calculateIncludedTax(itemSubtotal, pData.taxApplicable, pData.taxPercentage);

      let distributorPrice = 0;
      let itemCogs = 0;
      let costBatches = [];

      if (prod.stock >= qty && prod.batches.length > 0) {
        const fifoResult = consumeFifoBatches(prod.batches, qty);
        prod.batches = fifoResult.remainingBatches;
        prod.stock -= qty;
        distributorPrice = fifoResult.effectiveUnitCost;
        itemCogs = fifoResult.totalCogs;
        costBatches = fifoResult.consumedBatches;
        modifiedProducts.add(prod);

        for (const dBatch of fifoResult.depletedBatches || []) {
          const pid = String(dBatch.purchaseId || "").trim();
          if (!pid) continue;
          batch.set(db.collection("batch_stock_outs").doc(`${prod.id}_${pid}`), {
            productId: prod.id,
            productName: pData.productName || "Product",
            sku: pData.productSKU || "",
            purchaseId: pid,
            unitCost: Number(dBatch.price ?? 0),
            batchDate: dBatch.date || null,
            orderId: orderNumber,
            orderDocId: orderRef.id,
            soldOutAt: orderTimestamp,
            updatedAt: FieldValue.serverTimestamp(),
            isSampleOrder: true,
          }, {merge: true});
        }
      } else {
        const fallbackCost = getNextFifoPrice(prod.batches) || round2(unitPrice * 0.6);
        distributorPrice = fallbackCost;
        itemCogs = round2(fallbackCost * qty);
      }

      grossSubtotal = round2(grossSubtotal + itemSubtotal);
      totalTax = round2(totalTax + itemTax);
      totalCogs = round2(totalCogs + itemCogs);

      evaluatedItems.push({
        productId: prod.id,
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
        thumbnail: pData.thumbnail || "",
        unit: pData.unit || "",
        quantity: qty,
        price: unitPrice,
        mrp: Number(pData.mrp ?? unitPrice),
        distributorPrice,
        itemCogs,
        costBatches,
        tax: itemTax,
        taxPercentage: Number(pData.taxPercentage || 0),
        total: itemSubtotal,
      });
    }

    let discountAmount = 0;
    let promoDetails = null;
    if (sc.usePromo) {
      const rawDiscount = samplePromo.discountType === "fixed" ?
        samplePromo.discountValue :
        round2((grossSubtotal * samplePromo.discountValue) / 100);
      const cappedDiscount = samplePromo.maxDiscountValue ?
        Math.min(rawDiscount, Number(samplePromo.maxDiscountValue)) :
        rawDiscount;
      discountAmount = round2(Math.max(0, Math.min(cappedDiscount, grossSubtotal)));
      promoDetails = {
        ...samplePromo,
        discountAmount,
      };
    }

    const deliveryFee = round2(sc.deliveryFee);
    const grandTotal = round2(Math.max(0, grossSubtotal - discountAmount + deliveryFee));
    const netProfit = round2(grandTotal - totalCogs);

    let paidAmount = 0;
    if (sc.paymentStatus === "Paid") {
      paidAmount = grandTotal;
    } else if (sc.paymentStatus === "Partial") {
      paidAmount = round2(grandTotal * 0.5);
    }

    const orderDateObj = new Date(nowMs - sc.daysAgo * DAY_MS);
    const orderTimestamp = Timestamp.fromDate(orderDateObj);

    const orderDoc = {
      orderId: orderNumber,
      orderDocId: orderRef.id,
      userId: customer.id,
      customerId: customer.id,
      customerEmail: customer.email,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: {
        fullName: customer.name,
        phone: customer.phone,
        addressLine: addr.addressLine,
        city: addr.city,
        postalCode: addr.postalCode,
        state: addr.state,
        stateCode: addr.stateCode,
        country: "Germany",
      },
      deliveryType: sc.deliveryType,
      items: evaluatedItems,
      totalItems: evaluatedItems.reduce((acc, it) => acc + it.quantity, 0),
      grossSubtotal,
      subtotal: grossSubtotal,
      taxCollected: totalTax,
      tax: totalTax,
      deliveryCharge: deliveryFee,
      shipping: deliveryFee,
      discount: discountAmount,
      coinsRedeemed: 0,
      coinDiscountAmount: 0,
      coinConversionRateSnapshot: null,
      coinsEarned: 0,
      coinsAwardedAt: null,
      coinsReversedAt: null,
      totalAmount: grandTotal,
      total: grandTotal,
      costOfGoods: totalCogs,
      netProfit,
      status: sc.status,
      deliveryStep: getDeliveryStepForStatus(sc.status),
      paymentStatus: sc.paymentStatus,
      paidAmount,
      paymentMethod: sc.paymentMethod,
      notes: sc.notes,
      promoCode: promoDetails ? promoDetails.code : null,
      promoCodeId: promoDetails ? promoDetails.id : null,
      promoCodeDetails: promoDetails,
      orderDate: orderDateObj.toISOString(),
      createdAt: orderTimestamp,
      updatedAt: FieldValue.serverTimestamp(),
      seededBy: adminId,
      isSampleOrder: true,
    };

    if (sc.status === "delivered") {
      orderDoc.deliveredAt = orderTimestamp;
    } else if (sc.status === "cancelled") {
      orderDoc.cancelledAt = orderTimestamp;
    }

    batch.set(orderRef, orderDoc);
    createdOrders.push({orderId: orderNumber, status: sc.status, totalAmount: grandTotal});
  }

  for (const prod of modifiedProducts) {
    batch.update(prod.ref, {
      stock: prod.stock,
      distributorPrice: prod.batches,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(db.collection("configurations").doc("order"), {
    counter: nextCounter,
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});

  await batch.commit();
  logInfo(`Seeded ${createdOrders.length} sample orders across all criteria by admin ${adminId}`);

  return {
    ordersCreated: createdOrders.length,
    deliveredCount: createdOrders.filter((o) => o.status === "delivered").length,
    orders: createdOrders,
  };
};
