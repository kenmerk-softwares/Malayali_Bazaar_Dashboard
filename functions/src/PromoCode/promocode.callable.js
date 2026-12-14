/* eslint-disable camelcase */
/* eslint-disable max-len */

import {HttpsError} from "firebase-functions/v2/https";
import {FieldValue} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {callableWrapper} from "../../shared/callable.wrapper.js";

// ==================================================
// COMMON HELPERS
// ==================================================

const round2 = (num) =>
  Math.round((Number(num) + Number.EPSILON) * 100) / 100;

const isTrue = (value) =>
  value === true || value === "true";

const parseDate = (value) => {
  if (!value) return null;

  let date;

  if (value instanceof Date) {
    date = value;
  } else if (typeof value.toDate === "function") {
    date = value.toDate();
  } else if (
    typeof value === "object" &&
    (value.seconds !== undefined ||
      value._seconds !== undefined)
  ) {
    date = new Date(
        (value.seconds ?? value._seconds) * 1000,
    );
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid promocode date");
  }

  return date;
};

const getNumber = (value, defaultValue = 0) => {
  if (
    value === undefined ||
    value === null ||
    value === ""
  ) {
    return defaultValue;
  }

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    throw new Error("Invalid numeric value");
  }

  return number;
};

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

const getUserDetails = async (transaction, userId) => {
  const userRef = db.collection("users").doc(userId);

  const userDoc = await transaction.get(userRef);

  if (!userDoc.exists) {
    throw new Error("User not found");
  }

  const userData = userDoc.data() || {};

  if (
    userData.isActive === false ||
    userData.isBlocked === true
  ) {
    throw new Error(
        "Your account has been deactivated or restricted",
    );
  }

  const schemeIds = normalizeSchemeIds(userData);

  const usageSnapshot = await transaction.get(
      userRef.collection("promoCodes"),
  );

  return {
    userData,
    usageDocs: usageSnapshot?.docs || [],
    schemeIds,
  };
};

const resolveUserDeliveryType = async (
    reader,
    userData = {},
    explicitDeliveryType = null,
) => {
  const explicitType = explicitDeliveryType ?
    String(explicitDeliveryType).trim().toLowerCase() :
    "";

  const placeId = String(userData?.placeId || "").trim();
  let placeData = null;
  if (placeId) {
    const placeSnap = await reader.get(
        db.collection("delivery_places").doc(placeId),
    );
    if (placeSnap.exists) {
      placeData = placeSnap.data() || {};
      if (placeData.status === false) {
        throw new Error(
            "Delivery is currently unavailable for your selected place",
        );
      }
    }
  }

  if (explicitType === "courier") {
    return "courier";
  }

  if (placeData) {
    const placeDeliveryType = String(
        placeData.deliveryType ||
        placeData.delivery_type ||
        explicitType ||
        userData?.deliveryType ||
        "normal",
    ).trim().toLowerCase();
    if (placeDeliveryType) {
      return placeDeliveryType;
    }
  }

  return (
    explicitType ||
    (userData?.deliveryType ?
      String(userData.deliveryType).trim().toLowerCase() :
      "") ||
    "normal"
  );
};

const findPromoDoc = async (transaction, promocodeCollection, promoInput) => {
  const cleanInput = String(promoInput || "").trim();
  if (!cleanInput) return null;

  const directDoc = await transaction.get(promocodeCollection.doc(cleanInput));
  if (directDoc.exists) {
    return directDoc;
  }

  if (typeof promocodeCollection.where === "function") {
    const codeQuery = await transaction.get(
        promocodeCollection.where("code", "==", cleanInput.toUpperCase()).limit(1),
    );
    if (codeQuery && !codeQuery.empty) {
      return codeQuery.docs[0];
    }

    const searchKeyQuery = await transaction.get(
        promocodeCollection.where("searchKey", "==", cleanInput.toLowerCase()).limit(1),
    );
    if (searchKeyQuery && !searchKeyQuery.empty) {
      return searchKeyQuery.docs[0];
    }
  }

  return null;
};

const getCartDetails = async (
    transaction,
    userId,
    userSchemeIds = [],
    fallbackItems = [],
    forceFallbackItems = false,
) => {
  const safeUserSchemeIds = Array.isArray(userSchemeIds) ?
    userSchemeIds.filter(Boolean) :
    userSchemeIds ?
      [String(userSchemeIds)] :
      [];
  let cartItems = [];

  if (forceFallbackItems && Array.isArray(fallbackItems) && fallbackItems.length > 0) {
    cartItems = fallbackItems.filter(Boolean);
  } else {
    const cartRef = db.collection("cart").doc(userId);

    const cartSnapshot = await transaction.get(cartRef);

    if (cartSnapshot.exists) {
      const cartData = cartSnapshot.data() || {};

      if (Array.isArray(cartData.items)) {
        cartItems = cartData.items.filter(Boolean);
      }
    } else {
      const userCartRef = db
          .collection("users")
          .doc(userId)
          .collection("cart");

      const userCartSnapshot = await transaction.get(
          userCartRef,
      );

      const cartDocs = userCartSnapshot?.docs || [];
      cartItems = cartDocs.map((doc) => {
        const docData = doc.data() || {};
        return {
          ...docData,
          productId: docData.productId || doc.id,
          schemeIds: docData.schemeId || null,
        };
      });
    }

    if ((!Array.isArray(cartItems) || cartItems.length === 0) && Array.isArray(fallbackItems) && fallbackItems.length > 0) {
      cartItems = fallbackItems.filter(Boolean);
    }
  }

  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    return {
      cartTotal: 0,
      items: [],
    };
  }
  const productDocs = await Promise.all(
      cartItems.map((item) => {
        const productId = item?.documentId || item?.productId || item?.id;

        if (!productId) {
          throw new Error("Invalid cart product ID");
        }

        return transaction.get(
            db.collection("products").doc(productId),
        );
      }),
  );

  let cartTotal = 0;
  const items = [];

  for (let i = 0; i < cartItems.length; i++) {
    const item = cartItems[i];
    const productDoc = productDocs[i];

    if (!productDoc.exists) {
      throw new Error(
          `Product ${item.productId || item.id} not found`,
      );
    }

    const product = productDoc.data() || {};

    if (product.isActive === false) {
      throw new Error(
          `${product.productName || "Product"} is unavailable`,
      );
    }

    const quantity = Number(
        item.cartQuantity ?? item.quantity ?? 1);

    if (
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      throw new Error("Invalid cart item quantity");
    }
    const productSchemeIds = Array.isArray(product.schemeIds) ?
      product.schemeIds :
      [];
    const productSchemes = Array.isArray(product.schemes) ?
      product.schemes :
      [];

    let schemeOfferPrice = null;
    if (
      safeUserSchemeIds.length > 0 &&
      (productSchemeIds.length > 0 || productSchemes.length > 0)
    ) {
      const matchedScheme = productSchemes.find(
          (scheme) =>
            scheme &&
            safeUserSchemeIds.includes(scheme.schemeId) &&
            (productSchemeIds.length === 0 ||
              productSchemeIds.includes(scheme.schemeId)),
      );

      if (
        matchedScheme &&
        matchedScheme.offerPrice !== undefined &&
        matchedScheme.offerPrice !== null &&
        matchedScheme.offerPrice !== ""
      ) {
        schemeOfferPrice = matchedScheme.offerPrice;
      }
    }

    const rawPrice =
      schemeOfferPrice !== null ?
        schemeOfferPrice :
        product.offerPrice !== undefined &&
        product.offerPrice !== null &&
        product.offerPrice !== "" ?
          product.offerPrice :
          product.mrp;

    if (
      rawPrice === undefined ||
      rawPrice === null ||
      rawPrice === ""
    ) {
      throw new Error("Product price is unavailable");
    }

    const offerPrice = getNumber(rawPrice);

    const itemTotal = round2(
        offerPrice * quantity,
    );

    cartTotal = round2(cartTotal + itemTotal);

    items.push({
      productId: productDoc.id,
      productName: product.productName || "",
      offerPrice,
      quantity,
      itemTotal,
    });
  }
  return {
    cartTotal,
    items,
  };
};

const normalizeCategory = (value) =>
  String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, " ");

const validateDiscountConfig = (promoData = {}, {requirePositiveValue = true} = {}) => {
  const discountType = String(
      promoData.discountType || "percentage",
  ).trim().toLowerCase();

  if (
    discountType !== "percentage" &&
    discountType !== "fixed" &&
    discountType !== "flat"
  ) {
    throw new Error("Invalid discount type");
  }

  const hasDiscountValue =
    promoData.discountValue !== undefined &&
    promoData.discountValue !== null &&
    promoData.discountValue !== "";

  const discountValue = getNumber(promoData.discountValue, 0);
  if ((requirePositiveValue || hasDiscountValue) && discountValue <= 0) {
    throw new Error("Invalid discount value");
  }

  if (discountType === "percentage" && discountValue > 100) {
    throw new Error("Invalid discount percentage");
  }

  const maxDiscountValue = getNumber(promoData.maxDiscountValue, 0);

  return {
    discountType,
    discountValue,
    maxDiscountValue,
  };
};

const getAuthoritativeUserPromoUsage = (
    promoDoc,
    promoData,
    userId,
    usageDocs,
    userData = {},
) => {
  const safeUsageDocs = Array.isArray(usageDocs) ? usageDocs : [];
  const authoritativeDoc = safeUsageDocs.find((doc) => doc.id === promoDoc.id);
  if (authoritativeDoc) {
    return getNumber(authoritativeDoc.data()?.count, 0);
  }

  const legacyDoc = safeUsageDocs.find((doc) => {
    const usageData = doc.data() || {};
    return (
      doc.id === promoData.code ||
      usageData.promoDocId === promoDoc.id ||
      usageData.promoCodeId === promoDoc.id ||
      usageData.id === promoDoc.id ||
      (promoData.code && usageData.code === promoData.code)
    );
  });
  if (legacyDoc) {
    return getNumber(legacyDoc.data()?.count, 0);
  }

  if (userData?.usedPromoCodesCount?.[promoDoc.id] !== undefined) {
    return getNumber(userData.usedPromoCodesCount[promoDoc.id], 0);
  }
  if (promoData.code && userData?.usedPromoCodesCount?.[promoData.code] !== undefined) {
    return getNumber(userData.usedPromoCodesCount[promoData.code], 0);
  }
  if (promoData?.usedBy?.[userId] !== undefined) {
    return getNumber(promoData.usedBy[userId], 0);
  }

  return 0;
};

const checkPromoEligibility = (
    promoDoc,
    userId,
    usageDocs,
    cartTotal,
    userData = {},
    options = {},
) => {
  if (!promoDoc || !promoDoc.exists) {
    return {eligible: false, reason: "Promocode not found"};
  }
  const promoData = promoDoc.data() || {};
  const promoName = promoData.code || promoDoc.id;

  if (promoData.status === false) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" is inactive`,
    };
  }
  if (promoData.visibility === false) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" is not visible`,
    };
  }
  const now = new Date();

  const startDate = parseDate(
      promoData.startDate,
  );

  const expirationDate = parseDate(
      promoData.expirationDate,
  );

  if (startDate && now < startDate) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" is not active yet`,
    };
  }

  if (expirationDate && now > expirationDate) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" has expired`,
    };
  }
  const usageLimit = getNumber(
      promoData.usageLimit,
      1,
  );

  const currentUsage = getNumber(
      promoData.currentUsage,
      0,
  );

  const usageLeft =
    promoData.usageLeft !== undefined &&
    promoData.usageLeft !== null &&
    promoData.usageLeft !== "" ?
      getNumber(promoData.usageLeft, usageLimit) :
      Math.max(usageLimit - currentUsage, 0);

  if (usageLimit > 0 && (usageLeft <= 0 || currentUsage >= usageLimit)) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" has reached its usage limit`,
    };
  }

  const rawPromocodeType =
    promoData.promocodeType !== undefined && promoData.promocodeType !== null ?
      String(promoData.promocodeType).trim().toLowerCase() :
      "";

  let promocodeType = rawPromocodeType;
  if (!promocodeType) {
    if (isTrue(promoData.isCommon)) {
      promocodeType = "common";
    } else if (isTrue(promoData.isCustomersOnly)) {
      promocodeType = "customers_only";
    } else if (
      promoData.promocodeType === undefined &&
      promoData.isCommon === undefined &&
      promoData.isCustomersOnly === undefined
    ) {
      promocodeType = "common";
    }
  }

  if (!promocodeType) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" has an invalid type`,
    };
  }

  const eligibleCustomers = Array.isArray(
      promoData.eligibleCustomers,
  ) ?
    promoData.eligibleCustomers :
    [];

  if (promocodeType === "customers_only") {
    const userCategory =
      userData?.customerType ||
      userData?.deliveryType ||
      userData?.userType ||
      userData?.category ||
      "";
    const normalizedUserCategory = normalizeCategory(userCategory);
    const normalizedEligible = eligibleCustomers.map(normalizeCategory);

    const isEligible =
      eligibleCustomers.includes(userId) ||
      (normalizedUserCategory &&
        normalizedEligible.includes(normalizedUserCategory));

    if (!isEligible) {
      return {
        eligible: false,
        reason: `You are not eligible for promocode "${promoName}"`,
      };
    }
  } else if (promocodeType !== "common") {
    const requestedDeliveryType =
      options.deliveryType ||
      userData?.deliveryType ||
      "";

    if (
      requestedDeliveryType &&
      normalizeCategory(requestedDeliveryType) !== normalizeCategory(promocodeType)
    ) {
      return {
        eligible: false,
        reason: `Promocode "${promoName}" is only valid for ${promocodeType} delivery`,
      };
    }
  }

  validateDiscountConfig(promoData, {requirePositiveValue: false});

  const userPromoUseCount = getAuthoritativeUserPromoUsage(
      promoDoc,
      promoData,
      userId,
      usageDocs,
      userData,
  );

  if (
    isTrue(promoData.isSingleUse) &&
    userPromoUseCount >= 1
  ) {
    return {
      eligible: false,
      reason: `Promocode "${promoName}" can only be used once`,
    };
  }
  const usagePerUser = getNumber(
      promoData.usagePerUser,
      1,
  );

  if (
    usagePerUser > 0 &&
    userPromoUseCount >= usagePerUser
  ) {
    return {
      eligible: false,
      reason: `You have reached the usage limit for "${promoName}"`,
    };
  }

  const minimumOrderValue = getNumber(
      promoData.minimumOrderValue,
      0,
  );

  if (cartTotal < minimumOrderValue) {
    return {
      eligible: false,
      reason:
        `Minimum order value of €${minimumOrderValue.toFixed(2)} ` +
        `is required for "${promoName}". ` +
        `Current cart total is €${cartTotal.toFixed(2)}`,
    };
  }

  return {eligible: true, promoData};
};

const validatePromoCode = (
    promoDoc,
    userId,
    usageDocs,
    cartTotal,
    userData = {},
    options = {},
) => {
  const result = checkPromoEligibility(
      promoDoc,
      userId,
      usageDocs,
      cartTotal,
      userData,
      options,
  );

  if (!result.eligible) {
    throw new Error(result.reason);
  }

  return result.promoData;
};

const collectEligiblePromoCodes = (
    promoDocs,
    {userId, usageDocs, cartTotal, userData, deliveryType},
) => {
  const promoCodeIds = [];
  const promocodes = [];
  const safePromoDocs = Array.isArray(promoDocs) ? promoDocs : [];

  for (const promoDoc of safePromoDocs) {
    if (!promoDoc || !promoDoc.exists) continue;

    try {
      const result = checkPromoEligibility(
          promoDoc,
          userId,
          usageDocs,
          cartTotal,
          userData,
          {deliveryType},
      );

      if (result.eligible) {
        promoCodeIds.push(promoDoc.id);
        promocodes.push({
          id: promoDoc.id,
          ...result.promoData,
        });
      }
    } catch (error) {
      continue;
    }
  }

  return {promoCodeIds, promocodes};
};

const directReader = {
  get: (target) => target.get(),
};

const checkPromoCode = async ({
  userId,
  promoCodeId,
  deliveryType = null,
  items = null,
  productDocOnly = false,
}) => {
  const {userData, usageDocs, schemeIds} = await getUserDetails(
      directReader,
      userId,
  );
  const resolvedDeliveryType = await resolveUserDeliveryType(
      directReader,
      userData,
      deliveryType,
  );

  const {cartTotal, items: cartItems} = await getCartDetails(
      directReader,
      userId,
      schemeIds,
      Array.isArray(items) ? items : [],
      Boolean(productDocOnly),
  );

  const safeItems = Array.isArray(cartItems) ? cartItems : [];
  if (safeItems.length === 0) {
    if (promoCodeId) {
      throw new Error("Your cart is empty");
    }

    return {
      success: true,
      message: "Your cart is empty",
      data: {
        promoCodeIds: [],
        promocodes: [],
      },
    };
  }

  const promocodeCollection = db.collection("promocodes");

  if (promoCodeId) {
    const promoDoc = await findPromoDoc(
        directReader,
        promocodeCollection,
        promoCodeId,
    );

    if (!promoDoc || !promoDoc.exists) {
      throw new Error("Promocode not found");
    }

    const promoData = validatePromoCode(
        promoDoc,
        userId,
        usageDocs,
        cartTotal,
        userData,
        {deliveryType: resolvedDeliveryType},
    );

    return {
      success: true,
      message: "Promocode verified successfully",
      data: {
        promoCodeId: promoDoc.id,
        promocode: {
          id: promoDoc.id,
          ...promoData,
        },
      },
    };
  }

  const promoSnapshot = await directReader.get(promocodeCollection);
  const {promoCodeIds, promocodes} = collectEligiblePromoCodes(
      promoSnapshot?.docs,
      {
        userId,
        usageDocs,
        cartTotal,
        userData,
        deliveryType: resolvedDeliveryType,
      },
  );

  return {
    success: true,
    message: promoCodeIds.length > 0 ?
      "Eligible promocodes fetched successfully" :
      "No eligible promocodes found",
    data: {
      promoCodeIds,
      promocodes,
    },
  };
};

const calculateDiscount = async ({
  userId,
  promoCodeId,
  schemeIds,
  deliveryType = null,
  items = null,
  productDocOnly = false,
}) => {
  if (!promoCodeId) {
    throw new Error("promoCodeId is required");
  }

  return db.runTransaction(async (transaction) => {
    const promocodeCollection = db.collection("promocodes");
    const promoDoc = await findPromoDoc(
        transaction,
        promocodeCollection,
        promoCodeId,
    );

    if (!promoDoc || !promoDoc.exists) {
      throw new Error("Promocode not found");
    }
    const {userData, usageDocs, schemeIds: userSchemeIds} = await getUserDetails(
        transaction,
        userId,
    );
    const resolvedDeliveryType = await resolveUserDeliveryType(
        transaction,
        userData,
        deliveryType,
    );

    const {cartTotal, items: cartItems} = await getCartDetails(
        transaction,
        userId,
        schemeIds ?? userSchemeIds,
        Array.isArray(items) ? items : [],
        Boolean(productDocOnly),
    );

    const safeItems = Array.isArray(cartItems) ? cartItems : [];
    if (safeItems.length === 0) {
      throw new Error("Your cart is empty");
    }

    const promoData = validatePromoCode(
        promoDoc,
        userId,
        usageDocs,
        cartTotal,
        userData,
        {deliveryType: resolvedDeliveryType},
    );

    const {
      discountType,
      discountValue,
      maxDiscountValue,
    } = validateDiscountConfig(promoData);

    let discountAmount = 0;

    if (discountType === "percentage") {
      discountAmount = round2(
          (cartTotal * discountValue) / 100,
      );
    } else {
      discountAmount = round2(discountValue);
    }

    if (
      maxDiscountValue > 0 &&
      discountAmount > maxDiscountValue
    ) {
      discountAmount = round2(maxDiscountValue);
    }

    discountAmount = round2(
        Math.max(
            0,
            Math.min(discountAmount, cartTotal),
        ),
    );

    const totalAmount = round2(
        cartTotal - discountAmount,
    );

    return {
      success: true,
      message: "Discount calculated successfully",
      data: {
        promoCodeId: promoDoc.id,
        code: promoData.code || "",
        name: promoData.name || "",
        discountType,
        discountValue,
        maxDiscountValue,
        minimumOrderValue: getNumber(
            promoData.minimumOrderValue,
            0,
        ),
        cartTotal,
        discountAmount,
        discount: discountAmount,
        totalAmount,
      },
    };
  });
};

const recordPromoCodeUsage = async (
    userId,
    promoCodeId,
    options = {},
) => {
  if (!userId || !promoCodeId) {
    throw new Error(
        "userId and promoCodeId are required",
    );
  }

  const {
    idempotencyKey = null,
    orderId = null,
    orderDocId = null,
    checkoutId = null,
    paymentIntentId = null,
  } = options || {};

  const effectiveKey = String(
      idempotencyKey ||
      paymentIntentId ||
      checkoutId ||
      orderDocId ||
      orderId ||
      "",
  ).trim();

  if (!effectiveKey) {
    throw new Error(
        "An idempotencyKey (paymentIntentId, checkoutId, or orderId) is required to record promocode usage",
    );
  }

  const promoRef = db.collection("promocodes").doc(promoCodeId);
  const usageRecordRef = promoRef.collection("usage_records").doc(effectiveKey);
  const userUsageRef = db
      .collection("users")
      .doc(userId)
      .collection("promoCodes")
      .doc(promoCodeId);

  return db.runTransaction(async (transaction) => {
    const [usageRecordSnap, promoSnap, userUsageSnap] = await Promise.all([
      transaction.get(usageRecordRef),
      transaction.get(promoRef),
      transaction.get(userUsageRef),
    ]);

    if (usageRecordSnap.exists) {
      return {
        success: true,
        duplicate: true,
        message: "Promocode usage already recorded",
      };
    }

    if (!promoSnap.exists) {
      throw new Error("Promocode not found");
    }

    const promoData = promoSnap.data() || {};
    const promoName = promoData.code || promoCodeId;

    if (promoData.status === false) {
      throw new Error(`Promocode "${promoName}" is inactive`);
    }

    const usageLimit = getNumber(promoData.usageLimit, 1);
    const currentUsage = getNumber(promoData.currentUsage, 0);
    const usageLeft =
      promoData.usageLeft !== undefined &&
      promoData.usageLeft !== null &&
      promoData.usageLeft !== "" ?
        getNumber(promoData.usageLeft, usageLimit) :
        Math.max(usageLimit - currentUsage, 0);

    if (usageLimit > 0 && (usageLeft <= 0 || currentUsage >= usageLimit)) {
      throw new Error(`Promocode "${promoName}" has reached its usage limit`);
    }

    const userPromoUseCount = userUsageSnap.exists ?
      getNumber(userUsageSnap.data()?.count, 0) :
      0;

    if (isTrue(promoData.isSingleUse) && userPromoUseCount >= 1) {
      throw new Error(`Promocode "${promoName}" can only be used once`);
    }

    const usagePerUser = getNumber(promoData.usagePerUser, 1);
    if (usagePerUser > 0 && userPromoUseCount >= usagePerUser) {
      throw new Error(`You have reached the usage limit for "${promoName}"`);
    }

    const nextUsage = currentUsage + 1;
    const nextUsageLeft = usageLimit > 0 ? Math.max(0, usageLimit - nextUsage) : 0;

    transaction.set(usageRecordRef, {
      idempotencyKey: effectiveKey,
      userId,
      promoCodeId,
      orderId: orderId || null,
      orderDocId: orderDocId || null,
      checkoutId: checkoutId || null,
      paymentIntentId: paymentIntentId || null,
      createdAt: FieldValue.serverTimestamp(),
    });

    transaction.set(userUsageRef, {
      id: promoCodeId,
      promoDocId: promoCodeId,
      count: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});

    transaction.update(promoRef, {
      currentUsage: FieldValue.increment(1),
      usageLeft: nextUsageLeft,
      [`usedBy.${userId}`]: FieldValue.increment(1),
      usersUsed: FieldValue.arrayUnion(userId),
      lastUsedAt: FieldValue.serverTimestamp(),
      lastUsedBy: userId,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      success: true,
      duplicate: false,
      message: "Promocode usage recorded successfully",
    };
  });
};

const checkPromocode = callableWrapper(async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError(
        "unauthenticated",
        "Please login to continue",
    );
  }

  const data = req.data || {};
  const fields = data.fields || data;

  const action = String(
      data.action || fields.action || "checkpromocode",
  ).trim().toLowerCase();

  const requestedUserId =
    fields.userId ||
    fields.customerId ||
    data.userId ||
    data.customerId ||
    req.auth.uid;

  if (requestedUserId !== req.auth.uid) {
    throw new HttpsError(
        "permission-denied",
        "You cannot access another customer's cart",
    );
  }

  const userId = req.auth.uid;

  const promoCodeId =
    fields.promoCodeId ||
    fields.promocodeId ||
    data.promoCodeId ||
    data.promocodeId ||
    null;

  const deliveryType =
    fields.deliveryType ||
    fields.delivery_type ||
    data.deliveryType ||
    data.delivery_type ||
    null;

  const rawProductId = String(
      fields.productId || data.productId || "",
  ).trim();
  const rawItems = Array.isArray(fields.items) ?
    fields.items :
    Array.isArray(data.items) ?
      data.items :
      null;
  const rawProductDocOnly = Boolean(
      fields.productDocOnly ?? data.productDocOnly ?? false,
  );

  let directItems = null;
  let isDirect = false;

  if (rawProductId) {
    const qty = Number(fields.quantity ?? data.quantity ?? 1);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 500) {
      return {
        success: false,
        message: "Invalid product quantity",
      };
    }
    const schemeId = fields.schemeId || data.schemeId || null;
    directItems = [{
      productId: rawProductId,
      quantity: qty,
      ...(schemeId ? {schemeId: String(schemeId).trim()} : {}),
    }];
    isDirect = true;
  } else if (Array.isArray(rawItems) && rawItems.length > 0) {
    directItems = rawItems
        .filter(Boolean)
        .map((item) => ({
          productId: String(item.productId || item.documentId || item.id || "").trim(),
          quantity: Number(item.cartQuantity ?? item.quantity ?? 1),
          ...(item.schemeId ? {schemeId: String(item.schemeId).trim()} : {}),
        }));
    isDirect = rawProductDocOnly || directItems.length > 0;
  }

  try {
    if (
      promoCodeId !== null &&
      (
        typeof promoCodeId !== "string" ||
        !promoCodeId.trim() ||
        promoCodeId.includes("/")
      )
    ) {
      throw new Error("Invalid promocode ID");
    }
    if (
      action === "checkpromocode" ||
      action === "promocodecheck" ||
      action === "check"
    ) {
      return await checkPromoCode({
        userId,
        promoCodeId,
        deliveryType,
        items: directItems,
        productDocOnly: isDirect,
      });
    }

    if (action === "discount") {
      return await calculateDiscount({
        userId,
        promoCodeId,
        deliveryType,
        items: directItems,
        productDocOnly: isDirect,
      });
    }

    return {
      success: false,
      message: "Invalid promocode action",
    };
  } catch (error) {
    console.error("Promocode error:", error);

    return {
      success: false,
      message: error.message || "Promocode operation failed",
    };
  }
});

export {
  checkPromocode,
  checkPromoCode,
  calculateDiscount,
  recordPromoCodeUsage,
};
