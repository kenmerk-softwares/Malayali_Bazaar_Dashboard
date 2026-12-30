/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";
import {db} from "../../shared/config.js";
import {getStoreControls} from "../../shared/storeControls.js";
import {logInfo, logWarn, logError} from "../../shared/logger.js";
import {
  prepareValidatedOrderContext,
  placeOrderService,
  postOrderTasks,
  InsufficientStockError,
  PriceMismatchError,
} from "../Order/order.service.js";
import {getStripeClient, resolveCheckoutRedirectUrls} from "./stripe.client.js";
import {
  lockCoinsInTransaction,
  releaseLockedCoinsInTransaction,
} from "../Wallet/wallet.service.js";

const STRIPE_CURRENCY = "eur";

const CHECKOUT_TTL_MS = 30 * 60 * 1000;

/**
 * Appends query parameters to a URL without percent-encoding Stripe's
 * `{CHECKOUT_SESSION_ID}` template placeholder.
 * @param {string} baseUrl
 * @param {string} querySuffix
 * @return {string}
 */
const appendQueryString = (baseUrl, querySuffix) => {
  const separator = baseUrl.includes("?") ? "&" : "?";
  return `${baseUrl}${separator}${querySuffix}`;
};

/**
 * Writes an admin notification document for payment/fulfillment anomalies.
 * @param {Object} params
 */
const writePaymentAdminAlert = async ({
  title,
  body,
  type,
  checkoutId,
  userId,
  extra = {},
}) => {
  try {
    await db.collection("admin_notification").doc().set({
      title,
      body,
      type,
      checkoutId,
      userId,
      ...extra,
      status: "Unread",
      read: false,
      priority: "high",
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    logError("Failed to write payment admin alert:", {error: err.message, checkoutId});
  }
};

/**
 * Expires any active unpaid pending_checkouts for a user before creating a new session.
 * If Stripe reports an active session was already paid, returns it so the user is not double-charged.
 * @param {string} userId
 * @param {Object} stripe
 * @return {Promise<Object|null>}
 */
export const supersedeActiveCheckoutsForUser = async (userId, stripe) => {
  const now = Timestamp.now();
  const activeSnap = await db
      .collection("pending_checkouts")
      .where("userId", "==", userId)
      .where("checkoutStatus", "in", ["created", "pending_payment"])
      .where("expiresAt", ">", now)
      .get();

  if (activeSnap.empty) {
    return null;
  }

  for (const doc of activeSnap.docs) {
    const data = doc.data() || {};
    if (data.stripeSessionId) {
      try {
        const existingSession = await stripe.checkout.sessions.retrieve(data.stripeSessionId);
        if (existingSession?.payment_status === "paid") {
          return {
            checkoutId: doc.id,
            ...data,
          };
        }
        if (existingSession?.status === "open") {
          await stripe.checkout.sessions.expire(data.stripeSessionId);
        }
      } catch (err) {
        logInfo("Non-fatal: could not expire prior Stripe session:", {
          checkoutId: doc.id,
          stripeSessionId: data.stripeSessionId,
          error: err.message,
        });
      }
    }

    if (data.coinsLocked && !data.coinsReleased && Number(data.coinsToRedeem || 0) > 0) {
      await db.runTransaction(async (tx) => {
        await releaseLockedCoinsInTransaction(tx, {
          userId,
          amount: Number(data.coinsToRedeem || 0),
        });
        tx.set(doc.ref, {
          checkoutStatus: "superseded",
          coinsReleased: true,
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      });
    } else {
      await doc.ref.set({
        checkoutStatus: "superseded",
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }
  }

  return null;
};

/**
 * Builds Stripe Checkout line_items, optional shipping_options, and optional one-time coupon
 * whose total matches `grandTotalCents` exactly.
 * @param {Object} context
 * @param {Object} stripe
 * @return {Promise<{lineItems: Array<Object>, discounts: Array<Object>, shippingOptions: Array<Object>}>}
 */
const buildStripeLineItemsAndDiscounts = async (context, stripe) => {
  const grandTotalCents = Math.round(Number(context.grandTotal || 0) * 100);
  const lineItems = context.evaluatedItems.map((item) => ({
    price_data: {
      currency: STRIPE_CURRENCY,
      unit_amount: Math.round(Number(item.price || 0) * 100),
      product_data: {
        name: item.productName || "Product",
        metadata: {
          productId: item.productId,
          sku: item.sku || "",
        },
      },
    },
    quantity: item.quantity,
  }));

  const deliveryCents = Math.round(Number(context.deliveryFee || 0) * 100);
  const shippingOptions = deliveryCents > 0 ?
    [{
      shipping_rate_data: {
        type: "fixed_amount",
        fixed_amount: {
          amount: deliveryCents,
          currency: STRIPE_CURRENCY,
        },
        display_name: `Delivery (${context.deliveryType})`,
      },
    }] :
    [];

  const discountCents = Math.round(Number(context.discountAmount || 0) * 100);
  let discounts = [];
  if (discountCents > 0) {
    const coupon = await stripe.coupons.create({
      amount_off: discountCents,
      currency: STRIPE_CURRENCY,
      duration: "once",
      name: context.promoDetails?.code || context.promoInput || "Promo Discount",
    });
    discounts = [{coupon: coupon.id}];
  }

  const itemizedTotalCents = lineItems.reduce(
      (sum, li) => sum + (li.price_data.unit_amount * li.quantity),
      0,
  ) + deliveryCents - discountCents;

  if (itemizedTotalCents !== grandTotalCents) {
    logWarn("Stripe checkout itemized total mismatch; falling back to single aggregated line item", {
      itemizedTotalCents,
      grandTotalCents,
      grossSubtotal: context.grossSubtotal,
      totalTax: context.totalTax,
      deliveryFee: context.deliveryFee,
      discountAmount: context.discountAmount,
    });
    return {
      lineItems: [{
        price_data: {
          currency: STRIPE_CURRENCY,
          unit_amount: grandTotalCents,
          product_data: {
            name: "AsianAvenue Order",
          },
        },
        quantity: 1,
      }],
      discounts: [],
      shippingOptions: [],
    };
  }

  return {lineItems, discounts, shippingOptions};
};

/**
 * Validates cart, delivery, stock, and promo server-side, creates a `pending_checkouts`
 * document, and creates a Stripe Checkout Session in EUR.
 * @param {string} userId
 * @param {string} userEmail
 * @param {Object} payload
 * @param {Object} [stripeOverride]
 * @return {Promise<Object>}
 */
export const createStripeCheckoutSessionService = async (
    userId,
    userEmail,
    payload,
    stripeOverride = null,
) => {
  const storeControls = await getStoreControls();
  if (!storeControls.acceptingOrders) {
    throw new HttpsError("failed-precondition", storeControls.closedMessage);
  }
  if (!storeControls.onlinePaymentEnabled) {
    throw new HttpsError(
        "failed-precondition",
        "Online payment is currently disabled. Please use Cash on Delivery.",
    );
  }

  const stripe = stripeOverride || getStripeClient();
  const {platform, successUrlObj, cancelUrlObj} = resolveCheckoutRedirectUrls({
    platform: payload.platform,
    successUrl: payload.successUrl,
    cancelUrl: payload.cancelUrl,
  });

  const context = await prepareValidatedOrderContext(userId, payload);
  if (context.grandTotal <= 0) {
    throw new HttpsError(
        "failed-precondition",
        "Order total must be greater than €0.00 to pay via Stripe.",
    );
  }

  const existingPaid = await supersedeActiveCheckoutsForUser(userId, stripe);
  if (existingPaid) {
    return {
      alreadyPaid: true,
      checkoutId: existingPaid.checkoutId,
      sessionId: existingPaid.stripeSessionId,
      checkoutUrl: null,
      expiresAt: existingPaid.expiresAt?.toDate ?
        existingPaid.expiresAt.toDate().toISOString() :
        null,
    };
  }

  const checkoutRef = db.collection("pending_checkouts").doc();
  const expiresAtMs = Date.now() + CHECKOUT_TTL_MS;
  const expiresAt = Timestamp.fromMillis(expiresAtMs);
  const expectedTotalCents = Math.round(context.grandTotal * 100);

  if (Number(context.coinsToRedeem || 0) > 0) {
    await db.runTransaction(async (tx) => {
      await lockCoinsInTransaction(tx, {
        userId,
        amount: Number(context.coinsToRedeem || 0),
      });
    });
  }

  const pendingDoc = {
    checkoutId: checkoutRef.id,
    userId,
    userEmail: userEmail || "",
    platform,
    checkoutStatus: "created",
    paymentStatus: "Pending",
    paymentGateway: "stripe",
    paymentChannel: "online",
    stripeSessionId: null,
    gatewaySessionId: null,
    gatewayPaymentId: null,
    paymentTransactionId: null,
    stripeEventId: null,
    cartSnapshot: context.rawItems,
    productDocOnly: context.isDirectOrder,
    productDetails: context.evaluatedItems.map((it) => ({
      productId: it.productId,
      productName: it.productName,
      sku: it.sku,
      quantity: it.quantity,
      unitPrice: it.price,
      schemeId: it.schemeId || null,
      tax: it.tax,
      taxPercentage: it.taxPercentage,
      total: it.total,
    })),
    addressSnapshot: payload.deliveryAddress,
    deliveryDetails: {
      deliveryType: context.deliveryType,
      placeId: context.placeId || null,
      resolvedFromPlace: context.resolvedFromPlace,
      minimumOrderAmount: Number(context.deliveryConfig.minimum_order_amount || 0),
      freeDeliveryThreshold: Number(context.deliveryConfig.free_delivery_threshold || 0),
    },
    promoCodeInput: context.promoInput || null,
    promoDetails: context.promoDetails ? {
      promoCodeId: context.promoDetails.promoCodeId,
      code: context.promoDetails.code || context.promoInput,
      name: context.promoDetails.name || "",
      discountType: context.promoDetails.discountType || "percentage",
      discountValue: Number(context.promoDetails.discountValue || 0),
      discountAmount: context.discountAmount,
      maxDiscountValue: context.promoDetails.maxDiscountValue ?? null,
    } : null,
    subtotal: context.grossSubtotal,
    taxCollected: context.totalTax,
    deliveryCharge: context.deliveryFee,
    discount: context.discountAmount,
    coinsToRedeem: Number(context.coinsToRedeem || 0),
    coinDiscountAmount: Number(context.coinDiscountAmount || 0),
    coinConversionRateSnapshot: context.coinConversionRateSnapshot || null,
    coinsLocked: Number(context.coinsToRedeem || 0) > 0,
    coinsReleased: false,
    totalAmount: context.grandTotal,
    paidAmount: 0,
    currency: STRIPE_CURRENCY,
    notes: payload.notes || "",
    orderDocId: null,
    orderId: null,
    promoUsageRecorded: false,
    postOrderTasksCompleted: false,
    fulfillmentError: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    paidAt: null,
    expiresAt,
  };

  await checkoutRef.set(pendingDoc);

  const {lineItems, discounts, shippingOptions} = await buildStripeLineItemsAndDiscounts(context, stripe);

  const successUrl = appendQueryString(
      successUrlObj.toString(),
      `checkoutId=${encodeURIComponent(checkoutRef.id)}&session_id={CHECKOUT_SESSION_ID}`,
  );
  const cancelUrl = appendQueryString(
      cancelUrlObj.toString(),
      `checkoutId=${encodeURIComponent(checkoutRef.id)}`,
  );

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    currency: STRIPE_CURRENCY,
    expires_at: Math.floor(expiresAtMs / 1000),
    client_reference_id: checkoutRef.id,
    customer_email: userEmail || undefined,
    success_url: successUrl,
    cancel_url: cancelUrl,
    line_items: lineItems,
    ...(discounts.length > 0 ? {discounts} : {}),
    ...(shippingOptions.length > 0 ? {shipping_options: shippingOptions} : {}),
    metadata: {
      checkoutId: checkoutRef.id,
      userId,
      deliveryType: context.deliveryType,
      currency: STRIPE_CURRENCY,
      expectedTotalCents: String(expectedTotalCents),
    },
    payment_intent_data: {
      metadata: {
        checkoutId: checkoutRef.id,
        userId,
      },
    },
  }, {
    idempotencyKey: `checkout_${checkoutRef.id}`,
  });

  await checkoutRef.set({
    stripeSessionId: session.id,
    gatewaySessionId: session.id,
    checkoutStatus: "pending_payment",
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});

  logInfo("Stripe checkout calculation", {
    userId,
    userSchemeIds: context.userSchemeIds || [],
    checkoutId: checkoutRef.id,
    stripeSessionId: session.id,
    platform,
    deliveryType: context.deliveryType,
    itemCount: context.evaluatedItems.length,
    items: context.evaluatedItems.map((it) => ({
      productId: it.productId,
      productName: it.productName,
      quantity: it.quantity,
      unitPrice: it.price,
      schemeId: it.schemeId || null,
      itemSubtotal: it.total,
      itemTax: it.tax,
      taxPercentage: it.taxPercentage,
    })),
    grossSubtotal: context.grossSubtotal,
    totalTax: context.totalTax,
    discountAmount: context.discountAmount,
    promoCode: context.promoDetails?.code || context.promoInput || null,
    promoCodeId: context.promoDetails?.promoCodeId || null,
    deliveryFee: context.deliveryFee,
    freeDeliveryThreshold: Number(context.deliveryConfig.free_delivery_threshold || 0),
    minimumOrderAmount: Number(context.deliveryConfig.minimum_order_amount || 0),
    grandTotal: context.grandTotal,
    expectedTotalCents,
    stripeLineItemsCount: lineItems.length,
    stripeDiscountsCount: discounts.length,
  });

  return {
    checkoutId: checkoutRef.id,
    sessionId: session.id,
    checkoutUrl: session.url,
    expiresAt: expiresAt.toDate().toISOString(),
  };
};

/**
 * Validates a paid Stripe Checkout Session against `pending_checkouts/{checkoutId}`
 * and fulfills the order atomically via `placeOrderService`.
 * @param {Object} session
 * @param {string|null} eventId
 * @return {Promise<Object>}
 */
export const fulfillPaidCheckoutSession = async (session, eventId = null) => {
  const checkoutId = String(
      session?.metadata?.checkoutId || session?.client_reference_id || "",
  ).trim();
  if (!checkoutId) {
    throw new Error("Stripe session is missing checkoutId metadata.");
  }

  const checkoutRef = db.collection("pending_checkouts").doc(checkoutId);
  const checkoutSnap = await checkoutRef.get();
  if (!checkoutSnap.exists) {
    throw new Error(`Pending checkout "${checkoutId}" not found.`);
  }

  const checkout = checkoutSnap.data() || {};

  const failValidation = async (reason) => {
    logError("Stripe webhook checkout validation failed:", {checkoutId, reason, eventId});
    await checkoutRef.set({
      checkoutStatus: "validation_failed",
      fulfillmentError: reason,
      stripeEventId: eventId,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
    await writePaymentAdminAlert({
      title: "Stripe Payment Validation Failed",
      body: `Checkout ${checkoutId} failed validation: ${reason}`,
      type: "PAYMENT_VALIDATION_FAILED",
      checkoutId,
      userId: checkout.userId || null,
      extra: {stripeSessionId: session.id, eventId},
    });
    return {validationFailed: true, reason};
  };

  if (checkout.stripeSessionId !== session.id) {
    return await failValidation(`Session ID mismatch (${session.id} !== ${checkout.stripeSessionId}).`);
  }
  if (session.metadata?.userId && checkout.userId !== session.metadata.userId) {
    return await failValidation("User ID mismatch between checkout and Stripe metadata.");
  }
  if (session.payment_status !== "paid") {
    return await failValidation(`Unexpected payment_status "${session.payment_status}".`);
  }
  const paymentIntentId = typeof session.payment_intent === "string" ?
    session.payment_intent :
    session.payment_intent?.id;
  if (!paymentIntentId) {
    return await failValidation("Missing payment_intent on paid Stripe session.");
  }

  const expectedCents = Math.round(Number(checkout.totalAmount || 0) * 100);
  if (Number(session.amount_total) !== expectedCents) {
    return await failValidation(`Amount mismatch: Stripe=${session.amount_total}, Expected=${expectedCents}.`);
  }
  if (String(session.currency || "").toLowerCase() !== String(checkout.currency || STRIPE_CURRENCY).toLowerCase()) {
    return await failValidation(`Currency mismatch: Stripe=${session.currency}, Expected=${checkout.currency}.`);
  }

  // If order was already created on a prior delivery, ensure outbox tasks are done and return idempotently.
  if (checkout.orderDocId && checkout.checkoutStatus === "completed") {
    if (!checkout.postOrderTasksCompleted) {
      await postOrderTasks(checkout.userId, {
        orderId: checkout.orderId,
        orderDocId: checkout.orderDocId,
        totalAmount: checkout.totalAmount,
        discount: checkout.discount,
        promoCode: checkout.promoDetails?.code || checkout.promoCodeInput || null,
        productDocOnly: Boolean(checkout.productDocOnly),
        customerName: checkout.addressSnapshot?.fullName || "Customer",
      });
      await checkoutRef.set({
        postOrderTasksCompleted: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }
    return {duplicate: true, orderDocId: checkout.orderDocId, orderId: checkout.orderId};
  }

  const paidAmount = Math.round(Number(session.amount_total)) / 100;
  const paidAt = checkout.paidAt || FieldValue.serverTimestamp();

  // Persist paid state BEFORE order creation so a transient transaction failure never marks payment Failed.
  if (checkout.paymentStatus !== "Paid" || checkout.checkoutStatus !== "paid_order_pending") {
    await checkoutRef.set({
      paymentStatus: "Paid",
      checkoutStatus: "paid_order_pending",
      gatewayPaymentId: paymentIntentId,
      paymentTransactionId: paymentIntentId,
      paidAmount,
      paidAt,
      stripeEventId: eventId,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
  }

  const orderPayload = {
    items: checkout.cartSnapshot || [],
    productDocOnly: Boolean(checkout.productDocOnly),
    deliveryAddress: checkout.addressSnapshot,
    deliveryType: checkout.deliveryDetails?.deliveryType,
    placeId: checkout.deliveryDetails?.placeId || null,
    promoCode: checkout.promoCodeInput || null,
    useCoins: Number(checkout.coinsToRedeem || 0) > 0,
    coinsToRedeem: Number(checkout.coinsToRedeem || 0),
    notes: checkout.notes || "",
    platform: checkout.platform || "web",
  };

  try {
    const orderResult = await placeOrderService(
        checkout.userId,
        checkout.userEmail || "",
        orderPayload,
        {
          checkoutId,
          checkoutRef,
          verifiedPayment: {
            stripeSessionId: session.id,
            paymentIntentId,
            paidAmount,
            paidAmountCents: Number(session.amount_total),
            paidAt,
            paymentMethodLabel: "Stripe",
          },
        },
    );

    if (orderResult.promoUsageConflictError) {
      await writePaymentAdminAlert({
        title: "Paid Order Promo Usage Limit Conflict",
        body: `Payment succeeded for checkout ${checkoutId} (Order ${orderResult.orderId}), but promo usage could not be recorded: ${orderResult.promoUsageConflictError}`,
        type: "PAYMENT_PROMO_USAGE_CONFLICT",
        checkoutId,
        userId: checkout.userId,
        extra: {
          orderId: orderResult.orderId,
          promoCodeId: orderResult.promoCodeId,
          paymentIntentId,
        },
      });
    }

    if (!orderResult.postOrderTasksCompleted) {
      await postOrderTasks(checkout.userId, orderResult);
      await checkoutRef.set({
        postOrderTasksCompleted: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }

    logInfo(`Stripe order fulfilled: ${orderResult.orderId} (checkout ${checkoutId})`);
    return orderResult;
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      await checkoutRef.set({
        checkoutStatus: "fulfillment_failed_stock_conflict",
        paymentStatus: "Paid",
        gatewayPaymentId: paymentIntentId,
        paymentTransactionId: paymentIntentId,
        paidAmount,
        paidAt,
        fulfillmentError: err.message,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
      await writePaymentAdminAlert({
        title: "Paid Order Stock Conflict",
        body: `Payment succeeded for checkout ${checkoutId} (€${paidAmount.toFixed(2)}), but stock ran out: ${err.message}`,
        type: "PAYMENT_STOCK_CONFLICT",
        checkoutId,
        userId: checkout.userId,
        extra: {paymentIntentId, paidAmount},
      });
      return {stockConflict: true, error: err.message};
    }

    if (err instanceof PriceMismatchError) {
      await checkoutRef.set({
        checkoutStatus: "fulfillment_failed_price_mismatch",
        paymentStatus: "Paid",
        gatewayPaymentId: paymentIntentId,
        paymentTransactionId: paymentIntentId,
        paidAmount,
        paidAt,
        fulfillmentError: err.message,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
      await writePaymentAdminAlert({
        title: "Paid Order Price Mismatch",
        body: `Payment succeeded for checkout ${checkoutId} (€${paidAmount.toFixed(2)}), but live total changed: ${err.message}`,
        type: "PAYMENT_PRICE_MISMATCH",
        checkoutId,
        userId: checkout.userId,
        extra: {paymentIntentId, paidAmount},
      });
      return {priceMismatch: true, error: err.message};
    }

    throw err;
  }
};

const round2 = (num) =>
  Math.round((Number(num) + Number.EPSILON) * 100) / 100;

/**
 * Issues a Stripe refund for a cancelled order (outside Firestore transactions)
 * and marks the order as Refunded.
 * @param {Object} params
 * @return {Promise<Object>}
 */
export const issueStripeRefundForOrder = async ({
  orderDocId,
  paymentIntentId,
  stripeOverride = null,
}) => {
  if (!orderDocId || !paymentIntentId) {
    return {refunded: false, reason: "Missing orderDocId or paymentIntentId."};
  }
  const stripe = stripeOverride || getStripeClient();
  const refund = await stripe.refunds.create(
      {payment_intent: paymentIntentId},
      {idempotencyKey: `refund_${orderDocId}`},
  );
  await db.collection("orders").doc(orderDocId).set({
    paymentStatus: "Refunded",
    stripeRefundId: refund?.id || null,
    refundedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});
  logInfo(`Stripe refund issued for order ${orderDocId}: ${refund?.id}`);
  return {refunded: true, refundId: refund?.id || null};
};

/**
 * Syncs `charge.refunded` Stripe webhook events to `orders` and `pending_checkouts`.
 * @param {Object} charge
 * @param {string|null} eventId
 * @return {Promise<Object>}
 */
export const handleChargeRefunded = async (charge, eventId = null) => {
  const paymentIntentId = typeof charge?.payment_intent === "string" ?
    charge.payment_intent :
    charge?.payment_intent?.id;
  if (!paymentIntentId) {
    return {synced: false, reason: "Missing payment_intent on charge.refunded."};
  }

  const amountTotalCents = Number(charge.amount || 0);
  const amountRefundedCents = Number(charge.amount_refunded || 0);
  const isFullRefund = charge.refunded === true ||
    (amountTotalCents > 0 && amountRefundedCents >= amountTotalCents);
  const nextPaymentStatus = isFullRefund ? "Refunded" : "Partial";
  const refundedAmount = round2(amountRefundedCents / 100);
  const remainingPaidAmount = Math.max(0, round2((amountTotalCents - amountRefundedCents) / 100));

  let orderDoc = null;
  const orderSnap = await db.collection("orders")
      .where("paymentTransactionId", "==", paymentIntentId)
      .limit(1)
      .get();
  if (!orderSnap.empty) {
    orderDoc = orderSnap.docs[0];
  } else {
    const gatewaySnap = await db.collection("orders")
        .where("gatewayPaymentId", "==", paymentIntentId)
        .limit(1)
        .get();
    if (!gatewaySnap.empty) {
      orderDoc = gatewaySnap.docs[0];
    }
  }

  if (orderDoc) {
    await orderDoc.ref.set({
      paymentStatus: nextPaymentStatus,
      paidAmount: remainingPaidAmount,
      refundedAmount,
      refundedAt: FieldValue.serverTimestamp(),
      stripeRefundEventId: eventId,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
  }

  const checkoutSnap = await db.collection("pending_checkouts")
      .where("gatewayPaymentId", "==", paymentIntentId)
      .limit(1)
      .get();
  if (!checkoutSnap.empty) {
    await checkoutSnap.docs[0].ref.set({
      paymentStatus: nextPaymentStatus,
      refundedAmount,
      stripeRefundEventId: eventId,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
  }

  return {
    synced: Boolean(orderDoc || !checkoutSnap.empty),
    orderDocId: orderDoc?.id || null,
    paymentStatus: nextPaymentStatus,
    refundedAmount,
  };
};

/**
 * Processes a verified Stripe webhook event with idempotency via `payment_webhook_events/{event.id}`.
 * @param {Object} event
 * @return {Promise<Object>}
 */
export const handleStripeWebhookEvent = async (event) => {
  const eventRef = db.collection("payment_webhook_events").doc(event.id);
  const checkoutIdFromObj = event.data?.object?.metadata?.checkoutId ||
    event.data?.object?.client_reference_id ||
    null;

  const alreadyProcessed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(eventRef);
    if (snap.exists && snap.data()?.status === "processed") {
      return true;
    }
    tx.set(eventRef, {
      eventId: event.id,
      type: event.type,
      checkoutId: checkoutIdFromObj,
      status: "processing",
      receivedAt: snap.exists ? snap.data()?.receivedAt || FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
    return false;
  });

  if (alreadyProcessed) {
    return {received: true, duplicate: true};
  }

  try {
    const obj = event.data?.object || {};
    let result = {received: true};

    switch (event.type) {
      case "checkout.session.completed": {
        if (obj.payment_status === "paid") {
          result = await fulfillPaidCheckoutSession(obj, event.id);
        } else if (checkoutIdFromObj) {
          await db.collection("pending_checkouts").doc(checkoutIdFromObj).set({
            checkoutStatus: "pending_payment",
            stripeEventId: event.id,
            updatedAt: FieldValue.serverTimestamp(),
          }, {merge: true});
        }
        break;
      }
      case "checkout.session.async_payment_succeeded": {
        result = await fulfillPaidCheckoutSession(obj, event.id);
        break;
      }
      case "checkout.session.async_payment_failed": {
        if (checkoutIdFromObj) {
          const ref = db.collection("pending_checkouts").doc(checkoutIdFromObj);
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) return;
            const d = snap.data() || {};
            if (d.paymentStatus === "Paid" || d.orderDocId) return;
            tx.set(ref, {
              paymentStatus: "Failed",
              checkoutStatus: "failed",
              stripeEventId: event.id,
              updatedAt: FieldValue.serverTimestamp(),
            }, {merge: true});
          });
        }
        break;
      }
      case "checkout.session.expired": {
        if (checkoutIdFromObj) {
          const ref = db.collection("pending_checkouts").doc(checkoutIdFromObj);
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) return;
            const d = snap.data() || {};
            if (d.paymentStatus === "Paid" || d.orderDocId) return;
            if (d.coinsLocked && !d.coinsReleased && Number(d.coinsToRedeem || 0) > 0 && d.userId) {
              await releaseLockedCoinsInTransaction(tx, {
                userId: d.userId,
                amount: Number(d.coinsToRedeem || 0),
              });
            }
            tx.set(ref, {
              checkoutStatus: "expired",
              paymentStatus: "Expired",
              ...(d.coinsLocked ? {coinsReleased: true} : {}),
              stripeEventId: event.id,
              updatedAt: FieldValue.serverTimestamp(),
            }, {merge: true});
          });
        }
        break;
      }
      case "payment_intent.payment_failed": {
        if (checkoutIdFromObj) {
          const ref = db.collection("pending_checkouts").doc(checkoutIdFromObj);
          const snap = await ref.get();
          if (snap.exists && snap.data()?.paymentStatus !== "Paid") {
            await ref.set({
              lastPaymentError: obj.last_payment_error?.message || "Payment failed",
              stripeEventId: event.id,
              updatedAt: FieldValue.serverTimestamp(),
            }, {merge: true});
          }
        }
        break;
      }
      case "charge.refunded": {
        result = await handleChargeRefunded(obj, event.id);
        break;
      }
      default:
        break;
    }

    await eventRef.set({
      status: "processed",
      processedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});

    return {received: true, ...result};
  } catch (err) {
    await eventRef.set({
      status: "failed",
      lastError: err.message,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
    throw err;
  }
};

/**
 * Reconciles stale pending checkouts (expiring past expiresAt) and retries any
 * `paid_order_pending` checkouts whose initial order transaction failed transiently.
 * @param {Object} [stripeOverride]
 * @return {Promise<{expiredCount: number, retriedCount: number}>}
 */
export const reconcilePendingCheckoutsService = async (stripeOverride = null) => {
  const now = Timestamp.now();
  let expiredCount = 0;
  let retriedCount = 0;

  const staleSnap = await db
      .collection("pending_checkouts")
      .where("checkoutStatus", "in", ["created", "pending_payment"])
      .where("expiresAt", "<", now)
      .limit(50)
      .get();

  if (!staleSnap.empty) {
    for (const doc of staleSnap.docs) {
      const d = doc.data() || {};
      if (d.paymentStatus === "Paid" || d.orderDocId) continue;
      if (d.coinsLocked && !d.coinsReleased && Number(d.coinsToRedeem || 0) > 0 && d.userId) {
        const didExpire = await db.runTransaction(async (tx) => {
          const snap = await tx.get(doc.ref);
          if (!snap.exists) return false;
          const fresh = snap.data() || {};
          if (
            fresh.paymentStatus === "Paid" ||
            fresh.orderDocId ||
            fresh.checkoutStatus === "expired" ||
            fresh.coinsReleased
          ) {
            return false;
          }
          if (fresh.coinsLocked && Number(fresh.coinsToRedeem || 0) > 0 && fresh.userId) {
            await releaseLockedCoinsInTransaction(tx, {
              userId: fresh.userId,
              amount: Number(fresh.coinsToRedeem || 0),
            });
          }
          tx.set(doc.ref, {
            checkoutStatus: "expired",
            paymentStatus: "Expired",
            coinsReleased: true,
            updatedAt: FieldValue.serverTimestamp(),
          }, {merge: true});
          return true;
        });
        if (didExpire) {
          expiredCount++;
        }
      } else {
        await doc.ref.set({
          checkoutStatus: "expired",
          paymentStatus: "Expired",
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
        expiredCount++;
      }
    }
  }

  const paidPendingSnap = await db
      .collection("pending_checkouts")
      .where("checkoutStatus", "==", "paid_order_pending")
      .limit(25)
      .get();

  if (!paidPendingSnap.empty) {
    const stripe = stripeOverride || getStripeClient();
    for (const doc of paidPendingSnap.docs) {
      const d = doc.data() || {};
      if (d.orderDocId || !d.stripeSessionId) continue;
      try {
        const session = await stripe.checkout.sessions.retrieve(d.stripeSessionId);
        if (session?.payment_status === "paid") {
          await fulfillPaidCheckoutSession(session, d.stripeEventId || null);
          retriedCount++;
        }
      } catch (err) {
        logError("Reconcile retry failed for paid_order_pending checkout:", {
          checkoutId: doc.id,
          error: err.message,
        });
      }
    }
  }

  return {expiredCount, retriedCount};
};
