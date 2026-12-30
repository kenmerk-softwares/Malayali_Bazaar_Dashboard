/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";

const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const round4 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 10000) / 10000;
const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

export const DEFAULT_WALLET_SETTINGS = {
  enabled: true,
  coinName: "Super Coins",
  currency: "EUR",
  conversion: {
    coinsPerCurrencyUnit: 100,
    currencyPerCoin: 0.01,
  },
  earnRules: {
    earnEnabled: true,
    earnRatePercent: 2,
    maxCoinsPerOrder: 500,
  },
  redeemRules: {
    redeemEnabled: true,
    minCoinsToRedeem: 100,
    maxRedeemPercentOfOrder: 20,
  },
  bonuses: {
    signupBonusCoins: 50,
    firstOrderBonusCoins: 100,
  },
  expiry: {
    expiryEnabled: true,
    coinExpiryDays: 180,
  },
  deliveryMethods: {
    normal: true,
    monthly_van: true,
    courier: true,
  },
  allowWithPromoCode: true,
};

export const mergeWalletSettings = (raw = {}) => {
  const coinsPerCurrencyUnit = Math.max(
      1,
      Number(raw.conversion?.coinsPerCurrencyUnit ?? DEFAULT_WALLET_SETTINGS.conversion.coinsPerCurrencyUnit) || 100,
  );
  const rawCurrencyPerCoin = raw.conversion?.currencyPerCoin;
  const currencyPerCoin = rawCurrencyPerCoin !== undefined && Number(rawCurrencyPerCoin) > 0 ?
    round4(Number(rawCurrencyPerCoin)) :
    round4(1 / coinsPerCurrencyUnit);

  const rawExpiryDays = raw.expiry?.coinExpiryDays !== undefined ?
    raw.expiry.coinExpiryDays :
    DEFAULT_WALLET_SETTINGS.expiry.coinExpiryDays;
  const expiryEnabled = raw.expiry?.expiryEnabled !== undefined ?
    Boolean(raw.expiry.expiryEnabled) && Number(rawExpiryDays) > 0 :
    Number(rawExpiryDays) > 0;
  const coinExpiryDays = expiryEnabled ? Math.max(1, Math.floor(Number(rawExpiryDays))) : null;

  const earnEnabled = raw.earnRules?.earnEnabled !== undefined ?
    Boolean(raw.earnRules.earnEnabled) :
    (raw.earnRules?.enabled !== undefined ?
      Boolean(raw.earnRules.enabled) :
      DEFAULT_WALLET_SETTINGS.earnRules.earnEnabled);

  const redeemEnabled = raw.redeemRules?.redeemEnabled !== undefined ?
    Boolean(raw.redeemRules.redeemEnabled) :
    DEFAULT_WALLET_SETTINGS.redeemRules.redeemEnabled;

  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_WALLET_SETTINGS.enabled,
    coinName: String(raw.coinName || DEFAULT_WALLET_SETTINGS.coinName).trim() || DEFAULT_WALLET_SETTINGS.coinName,
    currency: String(raw.currency || raw.conversion?.currency || DEFAULT_WALLET_SETTINGS.currency).trim() ||
      DEFAULT_WALLET_SETTINGS.currency,
    conversion: {
      coinsPerCurrencyUnit,
      currencyPerCoin,
    },
    earnRules: {
      earnEnabled,
      earnRatePercent: clamp(
          Number(raw.earnRules?.earnRatePercent ?? DEFAULT_WALLET_SETTINGS.earnRules.earnRatePercent),
          0,
          100,
      ),
      maxCoinsPerOrder: Math.max(
          0,
          Math.floor(Number(raw.earnRules?.maxCoinsPerOrder ?? DEFAULT_WALLET_SETTINGS.earnRules.maxCoinsPerOrder)),
      ),
    },
    redeemRules: {
      redeemEnabled,
      minCoinsToRedeem: Math.max(
          1,
          Math.floor(Number(raw.redeemRules?.minCoinsToRedeem ?? DEFAULT_WALLET_SETTINGS.redeemRules.minCoinsToRedeem)),
      ),
      maxRedeemPercentOfOrder: clamp(
          Number(raw.redeemRules?.maxRedeemPercentOfOrder ?? DEFAULT_WALLET_SETTINGS.redeemRules.maxRedeemPercentOfOrder),
          0,
          100,
      ),
    },
    bonuses: {
      signupBonusCoins: Math.max(
          0,
          Math.floor(Number(raw.bonuses?.signupBonusCoins ?? DEFAULT_WALLET_SETTINGS.bonuses.signupBonusCoins)),
      ),
      firstOrderBonusCoins: Math.max(
          0,
          Math.floor(Number(raw.bonuses?.firstOrderBonusCoins ?? DEFAULT_WALLET_SETTINGS.bonuses.firstOrderBonusCoins)),
      ),
    },
    expiry: {
      expiryEnabled,
      coinExpiryDays,
    },
    deliveryMethods: {
      normal: raw.deliveryMethods?.normal !== undefined ?
        Boolean(raw.deliveryMethods.normal) :
        DEFAULT_WALLET_SETTINGS.deliveryMethods.normal,
      monthly_van: raw.deliveryMethods?.monthly_van !== undefined ?
        Boolean(raw.deliveryMethods.monthly_van) :
        DEFAULT_WALLET_SETTINGS.deliveryMethods.monthly_van,
      courier: raw.deliveryMethods?.courier !== undefined ?
        Boolean(raw.deliveryMethods.courier) :
        DEFAULT_WALLET_SETTINGS.deliveryMethods.courier,
    },
    allowWithPromoCode: raw.allowWithPromoCode !== undefined ?
      Boolean(raw.allowWithPromoCode) :
      DEFAULT_WALLET_SETTINGS.allowWithPromoCode,
    updatedAt: raw.updatedAt || null,
    updatedBy: raw.updatedBy || null,
  };
};

export const getWalletSettings = async (tx = null) => {
  const ref = db.collection("wallet_settings").doc("default");
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) {
    return mergeWalletSettings({});
  }
  return mergeWalletSettings(snap.data() || {});
};

export const updateWalletSettingsService = async (adminId, payload) => {
  const ref = db.collection("wallet_settings").doc("default");
  const merged = mergeWalletSettings(payload);

  // Keep currencyPerCoin and coinsPerCurrencyUnit synchronized when one is edited
  if (payload.conversion?.coinsPerCurrencyUnit && !payload.conversion?.currencyPerCoin) {
    merged.conversion.currencyPerCoin = round4(1 / merged.conversion.coinsPerCurrencyUnit);
  } else if (payload.conversion?.currencyPerCoin && !payload.conversion?.coinsPerCurrencyUnit) {
    merged.conversion.coinsPerCurrencyUnit = Math.max(1, Math.round(1 / merged.conversion.currencyPerCoin));
  } else if (payload.conversion?.coinsPerCurrencyUnit) {
    merged.conversion.currencyPerCoin = round4(1 / merged.conversion.coinsPerCurrencyUnit);
  }

  const toSave = {
    ...merged,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: adminId,
  };

  await ref.set(toSave);
  return merged;
};

export const calculateCoinRedemption = ({
  walletData = {},
  settings = DEFAULT_WALLET_SETTINGS,
  subtotal = 0,
  promoDiscount = 0,
  hasPromoCode = false,
  deliveryType = null,
  requestedCoins = null,
  userData = null,
}) => {
  const availableBalance = Math.max(
      0,
      Math.floor(Number(walletData.balance || 0) - Number(walletData.lockedBalance || 0)),
  );
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);

  const disabledResult = (reason) => ({
    canRedeem: false,
    reason,
    availableBalance,
    maxRedeemableCoins: 0,
    coinsToRedeem: 0,
    coinDiscountAmount: 0,
    currencyPerCoin,
  });

  if (userData !== null && userData !== undefined && userData.redeemCoin !== true) {
    return disabledResult("You have no option to redeem");
  }

  if (!settings.enabled || settings.redeemRules?.redeemEnabled === false) {
    return disabledResult("Super Coins redemption is currently disabled.");
  }

  if (deliveryType && settings.deliveryMethods?.[deliveryType] === false) {
    return disabledResult("Super Coins cannot be used with this delivery method.");
  }

  if (hasPromoCode && settings.allowWithPromoCode === false) {
    return disabledResult("Super Coins cannot be combined with a promo code.");
  }

  const eligibleBase = Math.max(0, round2(Number(subtotal || 0) - Number(promoDiscount || 0)));
  const maxPercent = Number(settings.redeemRules?.maxRedeemPercentOfOrder || 0);
  const maxByPercentCoins = currencyPerCoin > 0 ?
    Math.floor(round2(eligibleBase * (maxPercent / 100)) / currencyPerCoin) :
    0;

  const maxRedeemableCoins = Math.max(0, Math.min(availableBalance, maxByPercentCoins));
  const minCoins = Math.max(1, Number(settings.redeemRules?.minCoinsToRedeem || 1));

  if (availableBalance < minCoins) {
    return disabledResult(`You need at least ${minCoins} ${settings.coinName} to redeem.`);
  }
  if (maxRedeemableCoins < minCoins) {
    return disabledResult(`Order total is too low to redeem the minimum ${minCoins} ${settings.coinName}.`);
  }

  let coinsToRedeem = maxRedeemableCoins;
  if (requestedCoins !== null && requestedCoins !== undefined) {
    const reqInt = Math.floor(Number(requestedCoins));
    if (reqInt <= 0) {
      return {
        canRedeem: true,
        reason: null,
        availableBalance,
        maxRedeemableCoins,
        coinsToRedeem: 0,
        coinDiscountAmount: 0,
        currencyPerCoin,
      };
    }
    if (reqInt < minCoins) {
      return disabledResult(`Minimum ${minCoins} ${settings.coinName} required per redemption.`);
    }
    coinsToRedeem = Math.min(reqInt, maxRedeemableCoins);
  }

  const coinDiscountAmount = Math.min(eligibleBase, round2(coinsToRedeem * currencyPerCoin));

  return {
    canRedeem: true,
    reason: null,
    availableBalance,
    maxRedeemableCoins,
    coinsToRedeem,
    coinDiscountAmount,
    currencyPerCoin,
  };
};

export const calculateEarnCoins = ({
  subtotal = 0,
  promoDiscount = 0,
  coinDiscountAmount = 0,
  hasPromoCode = false,
  deliveryType = null,
  settings = DEFAULT_WALLET_SETTINGS,
}) => {
  if (!settings.enabled || settings.earnRules?.earnEnabled === false) {
    return 0;
  }

  if (deliveryType && settings.deliveryMethods?.[deliveryType] === false) {
    return 0;
  }

  if (hasPromoCode && settings.allowWithPromoCode === false) {
    return 0;
  }

  const earnBase = Math.max(
      0,
      round2(Number(subtotal || 0) - Number(promoDiscount || 0) - Number(coinDiscountAmount || 0)),
  );
  const earnRate = Number(settings.earnRules?.earnRatePercent || 0);
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);
  if (earnBase <= 0 || earnRate <= 0 || currencyPerCoin <= 0) {
    return 0;
  }

  const rounded = Math.floor((earnBase * (earnRate / 100)) / currencyPerCoin);
  const maxCoins = Number(settings.earnRules?.maxCoinsPerOrder || 0);
  return Math.max(0, maxCoins > 0 ? Math.min(rounded, maxCoins) : rounded);
};

const buildExpiryTimestamp = (settings) => {
  if (!settings.expiry?.expiryEnabled || !settings.expiry?.coinExpiryDays) {
    return null;
  }
  const ms = Number(settings.expiry.coinExpiryDays) * 24 * 60 * 60 * 1000;
  return Timestamp.fromMillis(Date.now() + ms);
};

export const creditCoinsInTransaction = async (
    tx,
    {
      userId,
      amount,
      type,
      idempotencyKey,
      orderId = null,
      checkoutId = null,
      note = "",
      createdBy = "system",
      settings = DEFAULT_WALLET_SETTINGS,
      walletSnap: preloadedWalletSnap = null,
      existingTxSnap: preloadedTxSnap = null,
    },
) => {
  const coins = Math.floor(Number(amount || 0));
  if (!userId || coins <= 0) {
    return {applied: false, balanceAfter: null};
  }

  const txRef = db.collection("wallet_transactions").doc(idempotencyKey);
  const existingTx = preloadedTxSnap || await tx.get(txRef);
  if (existingTx.exists) {
    return {
      applied: false,
      duplicate: true,
      balanceAfter: existingTx.data()?.balanceAfter ?? null,
    };
  }

  const walletRef = db.collection("wallets").doc(userId);
  const walletSnap = preloadedWalletSnap || await tx.get(walletRef);
  const wallet = walletSnap.exists ? walletSnap.data() || {} : {};

  const currentBalance = Math.floor(Number(wallet.balance || 0));
  const newBalance = currentBalance + coins;
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);

  const nextWalletData = {
    userId,
    balance: newBalance,
    lockedBalance: Math.floor(Number(wallet.lockedBalance || 0)),
    lifetimeEarned: Math.floor(Number(wallet.lifetimeEarned || 0)) + (type === "refund_order" ? 0 : coins),
    lifetimeRedeemed: Math.floor(Number(wallet.lifetimeRedeemed || 0)) - (type === "refund_order" ? coins : 0),
    lifetimeExpired: Math.floor(Number(wallet.lifetimeExpired || 0)),
  };

  tx.set(walletRef, {
    ...nextWalletData,
    ...(walletSnap.exists ? {} : {createdAt: FieldValue.serverTimestamp()}),
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});

  const expiresAt = type === "refund_order" ? null : buildExpiryTimestamp(settings);

  tx.set(txRef, {
    id: idempotencyKey,
    userId,
    type,
    direction: "credit",
    amount: coins,
    balanceAfter: newBalance,
    currencyValue: round2(coins * currencyPerCoin),
    orderId,
    checkoutId,
    idempotencyKey,
    expiresAt,
    remainingAmount: expiresAt ? coins : 0,
    isExpired: false,
    note,
    createdBy,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {applied: true, balanceAfter: newBalance, walletData: nextWalletData};
};

export const debitCoinsInTransaction = async (
    tx,
    {
      userId,
      amount,
      type,
      idempotencyKey,
      orderId = null,
      checkoutId = null,
      note = "",
      createdBy = "system",
      settings = DEFAULT_WALLET_SETTINGS,
      allowNegative = false,
      walletSnap: preloadedWalletSnap = null,
      existingTxSnap: preloadedTxSnap = null,
    },
) => {
  const coins = Math.floor(Number(amount || 0));
  if (!userId || coins <= 0) {
    return {applied: false, balanceAfter: null};
  }

  const txRef = db.collection("wallet_transactions").doc(idempotencyKey);
  const existingTx = preloadedTxSnap || await tx.get(txRef);
  if (existingTx.exists) {
    return {
      applied: false,
      duplicate: true,
      balanceAfter: existingTx.data()?.balanceAfter ?? null,
    };
  }

  const walletRef = db.collection("wallets").doc(userId);
  const walletSnap = preloadedWalletSnap || await tx.get(walletRef);
  const wallet = walletSnap.exists ? walletSnap.data() || {} : {};

  const currentBalance = Math.floor(Number(wallet.balance || 0));
  const lockedBalance = Math.floor(Number(wallet.lockedBalance || 0));
  const available = currentBalance - lockedBalance;

  if (!allowNegative && available < coins) {
    throw new Error(`Insufficient Super Coins balance. Available: ${Math.max(0, available)}, requested: ${coins}.`);
  }

  const newBalance = currentBalance - coins;
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);

  tx.set(walletRef, {
    userId,
    balance: newBalance,
    lockedBalance,
    lifetimeEarned: Math.floor(Number(wallet.lifetimeEarned || 0)),
    lifetimeRedeemed: Math.floor(Number(wallet.lifetimeRedeemed || 0)) + (type === "redeem_order" ? coins : 0),
    lifetimeExpired: Math.floor(Number(wallet.lifetimeExpired || 0)) + (type === "expiry" ? coins : 0),
    ...(walletSnap.exists ? {} : {createdAt: FieldValue.serverTimestamp()}),
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});

  tx.set(txRef, {
    id: idempotencyKey,
    userId,
    type,
    direction: "debit",
    amount: -coins,
    balanceAfter: newBalance,
    currencyValue: round2(coins * currencyPerCoin),
    orderId,
    checkoutId,
    idempotencyKey,
    expiresAt: null,
    remainingAmount: 0,
    isExpired: false,
    note,
    createdBy,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {applied: true, balanceAfter: newBalance};
};

export const lockCoinsInTransaction = async (tx, {userId, amount}) => {
  const coins = Math.floor(Number(amount || 0));
  if (!userId || coins <= 0) {
    return;
  }

  const walletRef = db.collection("wallets").doc(userId);
  const walletSnap = await tx.get(walletRef);
  const wallet = walletSnap.exists ? walletSnap.data() || {} : {};
  const balance = Math.floor(Number(wallet.balance || 0));
  const locked = Math.floor(Number(wallet.lockedBalance || 0));
  const available = balance - locked;

  if (available < coins) {
    throw new Error(`Insufficient available Super Coins to lock. Available: ${Math.max(0, available)}.`);
  }

  tx.set(walletRef, {
    userId,
    balance,
    lockedBalance: locked + coins,
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});
};

export const releaseLockedCoinsInTransaction = async (tx, {userId, amount}) => {
  const coins = Math.floor(Number(amount || 0));
  if (!userId || coins <= 0) {
    return;
  }

  const walletRef = db.collection("wallets").doc(userId);
  const walletSnap = await tx.get(walletRef);
  if (!walletSnap.exists) {
    return;
  }
  const wallet = walletSnap.data() || {};
  const locked = Math.floor(Number(wallet.lockedBalance || 0));

  tx.set(walletRef, {
    lockedBalance: Math.max(0, locked - coins),
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});
};

export const commitLockedCoinsInTransaction = async (
    tx,
    {
      userId,
      amount,
      idempotencyKey,
      orderId = null,
      checkoutId = null,
      note = "",
      settings = DEFAULT_WALLET_SETTINGS,
      walletSnap: preloadedWalletSnap = null,
      existingTxSnap: preloadedTxSnap = null,
    },
) => {
  const coins = Math.floor(Number(amount || 0));
  if (!userId || coins <= 0) {
    return {applied: false, balanceAfter: null};
  }

  const txRef = db.collection("wallet_transactions").doc(idempotencyKey);
  const existingTx = preloadedTxSnap || await tx.get(txRef);
  if (existingTx.exists) {
    return {
      applied: false,
      duplicate: true,
      balanceAfter: existingTx.data()?.balanceAfter ?? null,
    };
  }

  const walletRef = db.collection("wallets").doc(userId);
  const walletSnap = preloadedWalletSnap || await tx.get(walletRef);
  const wallet = walletSnap.exists ? walletSnap.data() || {} : {};
  const currentBalance = Math.floor(Number(wallet.balance || 0));
  const currentLocked = Math.floor(Number(wallet.lockedBalance || 0));
  const newBalance = Math.max(0, currentBalance - coins);
  const newLocked = Math.max(0, currentLocked - coins);
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);

  tx.set(walletRef, {
    userId,
    balance: newBalance,
    lockedBalance: newLocked,
    lifetimeRedeemed: Math.floor(Number(wallet.lifetimeRedeemed || 0)) + coins,
    updatedAt: FieldValue.serverTimestamp(),
  }, {merge: true});

  tx.set(txRef, {
    id: idempotencyKey,
    userId,
    type: "redeem_order",
    direction: "debit",
    amount: -coins,
    balanceAfter: newBalance,
    currencyValue: round2(coins * currencyPerCoin),
    orderId,
    checkoutId,
    idempotencyKey,
    expiresAt: null,
    remainingAmount: 0,
    isExpired: false,
    note,
    createdBy: "system",
    createdAt: FieldValue.serverTimestamp(),
  });

  return {applied: true, balanceAfter: newBalance};
};

export const getMyWalletService = async (userId, limit = 25) => {
  const [settings, walletSnap, txSnap] = await Promise.all([
    getWalletSettings(),
    db.collection("wallets").doc(userId).get(),
    db.collection("wallet_transactions")
        .where("userId", "==", userId)
        .orderBy("createdAt", "desc")
        .limit(limit)
        .get(),
  ]);

  const wallet = walletSnap.exists ?
    walletSnap.data() :
    {
      userId,
      balance: 0,
      lockedBalance: 0,
      lifetimeEarned: 0,
      lifetimeRedeemed: 0,
      lifetimeExpired: 0,
    };

  const availableBalance = Math.max(
      0,
      Math.floor(Number(wallet.balance || 0) - Number(wallet.lockedBalance || 0)),
  );
  const currencyPerCoin = Number(settings.conversion?.currencyPerCoin || 0.01);

  return {
    wallet: {
      ...wallet,
      availableBalance,
      availableCurrencyValue: round2(availableBalance * currencyPerCoin),
    },
    settings: {
      enabled: settings.enabled,
      coinName: settings.coinName,
      currency: settings.currency,
      conversion: settings.conversion,
      earnRules: settings.earnRules,
      redeemRules: settings.redeemRules,
      deliveryMethods: settings.deliveryMethods,
      allowWithPromoCode: settings.allowWithPromoCode,
    },
    transactions: txSnap.docs.map((doc) => ({id: doc.id, ...doc.data()})),
  };
};

export const previewCoinRedemptionService = async (userId, payload) => {
  const [settings, walletSnap, userSnap] = await Promise.all([
    getWalletSettings(),
    db.collection("wallets").doc(userId).get(),
    db.collection("users").doc(userId).get(),
  ]);
  const walletData = walletSnap.exists ? walletSnap.data() || {} : {};
  const userData = userSnap.exists ? userSnap.data() || {} : {};

  let deliveryType = "courier";
  const placeId = String(userData.placeId || "").trim();
  if (placeId) {
    const placeSnap = await db.collection("delivery_places").doc(placeId).get();
    if (placeSnap.exists) {
      const placeData = placeSnap.data() || {};
      deliveryType = String(
          placeData.deliveryType || placeData.delivery_type || "courier",
      ).trim().toLowerCase();
    }
  }

  const redemption = calculateCoinRedemption({
    walletData,
    settings,
    subtotal: payload.subtotal,
    deliveryFee: payload.deliveryFee,
    promoDiscount: payload.promoDiscount,
    hasPromoCode: payload.hasPromoCode,
    deliveryType,
    requestedCoins: payload.requestedCoins,
    userData,
  });

  const estimatedEarnCoins = calculateEarnCoins({
    subtotal: payload.subtotal,
    deliveryFee: payload.deliveryFee,
    promoDiscount: payload.promoDiscount,
    coinDiscountAmount: redemption.coinDiscountAmount,
    hasPromoCode: payload.hasPromoCode,
    deliveryType,
    settings,
  });

  return {
    ...redemption,
    estimatedEarnCoins,
    coinName: settings.coinName,
    currency: settings.currency,
  };
};

export const adminAdjustWalletService = async (adminId, {userId, direction, amount, note}) => {
  const settings = await getWalletSettings();
  const idempotencyKey = `admin_${direction}:${userId}:${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return db.runTransaction(async (tx) => {
    if (direction === "credit") {
      return creditCoinsInTransaction(tx, {
        userId,
        amount,
        type: "admin_credit",
        idempotencyKey,
        note,
        createdBy: adminId,
        settings,
      });
    }

    return debitCoinsInTransaction(tx, {
      userId,
      amount,
      type: "admin_debit",
      idempotencyKey,
      note,
      createdBy: adminId,
      settings,
      allowNegative: false,
    });
  });
};

/**
 * Awards the configured welcome / signup bonus coins to a newly created user.
 * Idempotent per userId via `bonus_signup:${userId}`.
 * @param {string} userId
 * @return {Promise<Object>}
 */
export const awardSignupBonusService = async (userId) => {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) {
    return {applied: false, reason: "missing_user_id"};
  }

  const idempotencyKey = `bonus_signup:${cleanUserId}`;

  return db.runTransaction(async (tx) => {
    const [settings, walletSnap, existingTxSnap] = await Promise.all([
      getWalletSettings(tx),
      tx.get(db.collection("wallets").doc(cleanUserId)),
      tx.get(db.collection("wallet_transactions").doc(idempotencyKey)),
    ]);

    if (!settings.enabled) {
      return {applied: false, reason: "wallet_disabled"};
    }

    const bonusCoins = Math.floor(Number(settings.bonuses?.signupBonusCoins || 0));
    if (bonusCoins <= 0) {
      return {applied: false, reason: "signup_bonus_disabled"};
    }

    return creditCoinsInTransaction(tx, {
      userId: cleanUserId,
      amount: bonusCoins,
      type: "bonus_signup",
      idempotencyKey,
      note: `Welcome bonus: +${bonusCoins} ${settings.coinName}`,
      createdBy: "system",
      settings,
      walletSnap,
      existingTxSnap,
    });
  });
};

/**
 * Awards the configured first-order bonus coins inside an order delivery transaction.
 * Idempotent per userId via `bonus_first_order:${userId}` and skips if the user
 * already has another delivered order.
 * @param {Object} tx Firestore transaction
 * @param {Object} params
 * @return {Promise<Object>}
 */
export const awardFirstOrderBonusInTransaction = async (
    tx,
    {
      userId,
      orderId = null,
      orderDocId = null,
      settings = DEFAULT_WALLET_SETTINGS,
      walletSnap = null,
      existingBonusTxSnap = null,
      userOrdersSnap = null,
    },
) => {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId || !settings?.enabled) {
    return {applied: false, coins: 0};
  }

  const bonusCoins = Math.floor(Number(settings.bonuses?.firstOrderBonusCoins || 0));
  if (bonusCoins <= 0) {
    return {applied: false, coins: 0};
  }

  const idempotencyKey = `bonus_first_order:${cleanUserId}`;
  const bonusTxSnap = existingBonusTxSnap || await tx.get(db.collection("wallet_transactions").doc(idempotencyKey));
  if (bonusTxSnap.exists) {
    return {applied: false, duplicate: true, coins: 0};
  }

  const ordersSnap = userOrdersSnap || await tx.get(db.collection("orders").where("userId", "==", cleanUserId));
  const hasPriorDeliveredOrder = (ordersSnap?.docs || []).some((doc) => {
    if (orderDocId && doc.id === orderDocId) return false;
    const data = doc.data ? doc.data() : {};
    return String(data?.status || "").trim().toLowerCase() === "delivered";
  });

  if (hasPriorDeliveredOrder) {
    return {applied: false, reason: "already_has_delivered_order", coins: 0};
  }

  const res = await creditCoinsInTransaction(tx, {
    userId: cleanUserId,
    amount: bonusCoins,
    type: "bonus_first_order",
    idempotencyKey,
    orderId: orderId || orderDocId,
    note: `First order bonus: +${bonusCoins} ${settings.coinName} on order ${orderId || orderDocId}`,
    createdBy: "system",
    settings,
    walletSnap,
    existingTxSnap: bonusTxSnap,
  });

  return {...res, coins: res.applied ? bonusCoins : 0};
};
