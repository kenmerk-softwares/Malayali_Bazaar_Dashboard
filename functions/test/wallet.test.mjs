/* eslint-disable max-len */
import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../shared/config.js";
import {
  DEFAULT_WALLET_SETTINGS,
  mergeWalletSettings,
  getWalletSettings,
  updateWalletSettingsService,
  calculateCoinRedemption,
  calculateEarnCoins,
  creditCoinsInTransaction,
  debitCoinsInTransaction,
  lockCoinsInTransaction,
  commitLockedCoinsInTransaction,
  releaseLockedCoinsInTransaction,
  awardSignupBonusService,
  awardFirstOrderBonusInTransaction,
  previewCoinRedemptionService,
} from "../src/Wallet/wallet.service.js";
import {prepareValidatedOrderContext, placeOrderService} from "../src/Order/order.service.js";

const createMockFirestore = (initial = {}) => {
  const store = new Map(Object.entries(initial));
  let autoId = 0;

  const makeDocRef = (path) => {
    const ref = {
      id: path.split("/").pop(),
      path,
      async get() {
        const data = store.get(path);
        return {
          exists: data !== undefined,
          id: path.split("/").pop(),
          ref,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        };
      },
      async set(data, options = {}) {
        if (options.merge && store.has(path)) {
          store.set(path, {...store.get(path), ...data});
        } else {
          store.set(path, {...data});
        }
      },
    };
    return ref;
  };

  db.collection = (colName) => ({
    doc: (docId) => makeDocRef(`${colName}/${docId || `auto_${++autoId}`}`),
    where: (field, _op, value) => ({
      async get() {
        const docs = [];
        for (const [path, data] of store.entries()) {
          if (path.startsWith(`${colName}/`) && data && data[field] === value) {
            const id = path.split("/").pop();
            docs.push({id, data: () => structuredClone(data)});
          }
        }
        return {docs};
      },
    }),
  });

  db.runTransaction = async (fn) => {
    const tx = {
      async get(ref) {
        return ref.get();
      },
      set(ref, data, options) {
        if (options?.merge && store.has(ref.path)) {
          store.set(ref.path, {...store.get(ref.path), ...data});
        } else {
          store.set(ref.path, {...data});
        }
      },
      update(ref, data) {
        const current = store.get(ref.path) || {};
        store.set(ref.path, {...current, ...data});
      },
    };
    return fn(tx);
  };

  return store;
};

test("getWalletSettings returns defaults when wallet_settings/default is missing", async () => {
  createMockFirestore();
  const settings = await getWalletSettings();
  assert.equal(settings.enabled, true);
  assert.equal(settings.conversion.coinsPerCurrencyUnit, 100);
  assert.equal(settings.conversion.currencyPerCoin, 0.01);
  assert.equal(settings.earnRules.earnRatePercent, 2);
  assert.equal(settings.redeemRules.maxRedeemPercentOfOrder, 20);
});

test("calculateCoinRedemption enforces maxRedeemPercentOfOrder, available balance, and disabled state", () => {
  const settings = structuredClone(DEFAULT_WALLET_SETTINGS);

  // €50 order, max 20% = €10 = 1000 coins; user has 1500 available (1800 - 300 locked)
  const res1 = calculateCoinRedemption({
    walletData: {balance: 1800, lockedBalance: 300},
    settings,
    subtotal: 50,
    promoDiscount: 0,
    requestedCoins: null,
  });
  assert.equal(res1.canRedeem, true);
  assert.equal(res1.availableBalance, 1500);
  assert.equal(res1.maxRedeemableCoins, 1000);
  assert.equal(res1.coinsToRedeem, 1000);
  assert.equal(res1.coinDiscountAmount, 10);

  // Disabled wallet returns canRedeem: false
  const res2 = calculateCoinRedemption({
    walletData: {balance: 1800, lockedBalance: 0},
    settings: {...settings, enabled: false},
    subtotal: 50,
    promoDiscount: 5,
    requestedCoins: 200,
  });
  assert.equal(res2.canRedeem, false);
  assert.equal(res2.coinsToRedeem, 0);

  // Disallowed delivery method returns canRedeem: false
  const res3 = calculateCoinRedemption({
    walletData: {balance: 1800, lockedBalance: 0},
    settings: {...settings, deliveryMethods: {...settings.deliveryMethods, courier: false}},
    subtotal: 50,
    deliveryType: "courier",
  });
  assert.equal(res3.canRedeem, false);

  // Disallowed with promo code returns canRedeem: false
  const res4 = calculateCoinRedemption({
    walletData: {balance: 1800, lockedBalance: 0},
    settings: {...settings, allowWithPromoCode: false},
    subtotal: 50,
    promoDiscount: 5,
    hasPromoCode: true,
  });
  assert.equal(res4.canRedeem, false);
});

test("calculateEarnCoins computes percentage on net subtotal and enforces maxCoinsPerOrder", () => {
  const settings = structuredClone(DEFAULT_WALLET_SETTINGS);

  // Subtotal €100, promo €10, coinDiscount €10 -> eligible €80 -> 2% = €1.60 -> 160 coins
  const earned1 = calculateEarnCoins({
    subtotal: 100,
    promoDiscount: 10,
    coinDiscountAmount: 10,
    settings,
  });
  assert.equal(earned1, 160);

  // Disabled wallet -> 0 coins
  const earned2 = calculateEarnCoins({
    subtotal: 100,
    promoDiscount: 10,
    coinDiscountAmount: 0,
    settings: {...settings, enabled: false},
  });
  assert.equal(earned2, 0);

  // Disallowed delivery method -> 0 coins
  const earned3 = calculateEarnCoins({
    subtotal: 100,
    deliveryType: "monthly_van",
    settings: {...settings, deliveryMethods: {...settings.deliveryMethods, monthly_van: false}},
  });
  assert.equal(earned3, 0);

  // Disallowed with promo code -> 0 coins
  const earned4 = calculateEarnCoins({
    subtotal: 100,
    promoDiscount: 10,
    hasPromoCode: true,
    settings: {...settings, allowWithPromoCode: false},
  });
  assert.equal(earned4, 0);
});

test("creditCoinsInTransaction and debitCoinsInTransaction are idempotent and prevent double-spend", async () => {
  const store = createMockFirestore();

  await db.runTransaction(async (tx) => {
    const r1 = await creditCoinsInTransaction(tx, {
      userId: "user_1",
      amount: 500,
      type: "earn_order",
      idempotencyKey: "earn_order:ord_1",
      orderId: "ord_1",
      note: "Order delivered",
    });
    assert.equal(r1.applied, true);
    assert.equal(r1.balanceAfter, 500);

    // Duplicate credit with same idempotencyKey is ignored
    const r2 = await creditCoinsInTransaction(tx, {
      userId: "user_1",
      amount: 500,
      type: "earn_order",
      idempotencyKey: "earn_order:ord_1",
      orderId: "ord_1",
      note: "Duplicate trigger",
    });
    assert.equal(r2.applied, false);
    assert.equal(r2.duplicate, true);
  });

  assert.equal(store.get("wallets/user_1").balance, 500);

  // Debit 200 coins
  await db.runTransaction(async (tx) => {
    const d1 = await debitCoinsInTransaction(tx, {
      userId: "user_1",
      amount: 200,
      type: "redeem_order",
      idempotencyKey: "redeem_order:ord_2",
      orderId: "ord_2",
    });
    assert.equal(d1.applied, true);
    assert.equal(d1.balanceAfter, 300);
  });

  // Attempting to debit 400 when only 300 remain throws
  await assert.rejects(
      () => db.runTransaction((tx) => debitCoinsInTransaction(tx, {
        userId: "user_1",
        amount: 400,
        type: "redeem_order",
        idempotencyKey: "redeem_order:ord_3",
        orderId: "ord_3",
      })),
      /Insufficient Super Coins balance/,
  );
});

test("Stripe lock -> commit and lock -> release handle lockedBalance accurately", async () => {
  const store = createMockFirestore({
    "wallets/user_2": {userId: "user_2", balance: 600, lockedBalance: 0, lifetimeRedeemed: 0},
  });

  // Lock 250 coins for checkout A
  await db.runTransaction((tx) => lockCoinsInTransaction(tx, {userId: "user_2", amount: 250}));
  assert.equal(store.get("wallets/user_2").lockedBalance, 250);

  // Locking 400 more fails (only 350 available)
  await assert.rejects(
      () => db.runTransaction((tx) => lockCoinsInTransaction(tx, {userId: "user_2", amount: 400})),
      /Insufficient available Super Coins/,
  );

  // Commit 250 locked coins on payment success
  await db.runTransaction((tx) => commitLockedCoinsInTransaction(tx, {
    userId: "user_2",
    amount: 250,
    idempotencyKey: "redeem_order:ord_stripe_1",
    orderId: "ord_stripe_1",
    checkoutId: "chk_1",
  }));
  assert.equal(store.get("wallets/user_2").balance, 350);
  assert.equal(store.get("wallets/user_2").lockedBalance, 0);
  assert.equal(store.get("wallets/user_2").lifetimeRedeemed, 250);

  // Lock 100 then release on expiry
  await db.runTransaction((tx) => lockCoinsInTransaction(tx, {userId: "user_2", amount: 100}));
  assert.equal(store.get("wallets/user_2").lockedBalance, 100);
  await db.runTransaction((tx) => releaseLockedCoinsInTransaction(tx, {userId: "user_2", amount: 100}));
  assert.equal(store.get("wallets/user_2").lockedBalance, 0);
  assert.equal(store.get("wallets/user_2").balance, 350);
});

test("mergeWalletSettings and updateWalletSettingsService handle earnEnabled, redeemEnabled, legacy fields, and 4-decimal precision", async () => {
  createMockFirestore();

  const merged = mergeWalletSettings({
    conversion: {coinsPerCurrencyUnit: 200, currency: "GBP"},
    earnRules: {enabled: false, earnRatePercent: 150, maxCoinsPerOrder: 500},
    redeemRules: {redeemEnabled: false, minCoinsToRedeem: 50, maxRedeemPercentOfOrder: 20},
  });
  assert.equal(merged.currency, "GBP");
  assert.equal(merged.conversion.currencyPerCoin, 0.005);
  assert.equal(merged.earnRules.earnEnabled, false);
  assert.equal(merged.earnRules.earnRatePercent, 100);
  assert.equal(merged.redeemRules.redeemEnabled, false);

  assert.equal(calculateEarnCoins({subtotal: 50, settings: merged}), 0);
  assert.equal(
      calculateCoinRedemption({walletData: {balance: 500}, subtotal: 50, settings: merged}).canRedeem,
      false,
  );

  const saved = await updateWalletSettingsService("admin_1", {
    conversion: {coinsPerCurrencyUnit: 200},
  });
  assert.equal(saved.conversion.currencyPerCoin, 0.005);
});

test("awardSignupBonusService credits welcome bonus once and respects disabled settings", async () => {
  const store = createMockFirestore({
    "wallet_settings/default": {
      enabled: true,
      coinName: "Super Coins",
      bonuses: {signupBonusCoins: 75, firstOrderBonusCoins: 100},
    },
  });

  const first = await awardSignupBonusService("user_signup_1");
  assert.equal(first.applied, true);
  assert.equal(first.balanceAfter, 75);
  assert.equal(store.get("wallets/user_signup_1").balance, 75);
  assert.equal(store.get("wallet_transactions/bonus_signup:user_signup_1").type, "bonus_signup");

  // Second call is idempotent
  const second = await awardSignupBonusService("user_signup_1");
  assert.equal(second.applied, false);
  assert.equal(second.duplicate, true);
  assert.equal(store.get("wallets/user_signup_1").balance, 75);

  // Disabled wallet skips bonus
  store.set("wallet_settings/default", {enabled: false, bonuses: {signupBonusCoins: 75}});
  const disabledRes = await awardSignupBonusService("user_signup_2");
  assert.equal(disabledRes.applied, false);
  assert.equal(disabledRes.reason, "wallet_disabled");
  assert.equal(store.get("wallets/user_signup_2"), undefined);
});

test("awardFirstOrderBonusInTransaction chains with earn_order and skips when prior delivered order exists", async () => {
  const store = createMockFirestore({
    "wallet_settings/default": {
      enabled: true,
      coinName: "Super Coins",
      bonuses: {signupBonusCoins: 50, firstOrderBonusCoins: 120},
    },
    "orders/ord_1": {userId: "user_fo_1", status: "delivered"},
  });

  const settings = await getWalletSettings();

  // Simulate earn_order (40 coins) + firstOrderBonus (120 coins) in one transaction
  await db.runTransaction(async (tx) => {
    const earnRes = await creditCoinsInTransaction(tx, {
      userId: "user_fo_1",
      amount: 40,
      type: "earn_order",
      idempotencyKey: "earn_order:ord_1",
      orderId: "ord_1",
      settings,
    });
    const bonusRes = await awardFirstOrderBonusInTransaction(tx, {
      userId: "user_fo_1",
      orderId: "ord_1",
      orderDocId: "ord_1",
      settings,
      walletSnap: {exists: true, data: () => earnRes.walletData},
    });
    assert.equal(bonusRes.applied, true);
    assert.equal(bonusRes.coins, 120);
  });

  assert.equal(store.get("wallets/user_fo_1").balance, 160);
  assert.equal(store.get("wallets/user_fo_1").lifetimeEarned, 160);
  assert.equal(store.get("wallet_transactions/bonus_first_order:user_fo_1").amount, 120);

  // User with a prior delivered order (and no bonus tx) is skipped
  store.set("orders/ord_prev", {userId: "user_fo_2", status: "delivered"});
  store.set("orders/ord_curr", {userId: "user_fo_2", status: "delivered"});
  const skipRes = await db.runTransaction((tx) => awardFirstOrderBonusInTransaction(tx, {
    userId: "user_fo_2",
    orderId: "ord_curr",
    orderDocId: "ord_curr",
    settings,
  }));
  assert.equal(skipRes.applied, false);
  assert.equal(skipRes.reason, "already_has_delivered_order");
  assert.equal(store.get("wallets/user_fo_2"), undefined);
});

test("redeemCoin on user doc gates previewCoinRedemptionService and prepareValidatedOrderContext", async () => {
  const store = createMockFirestore({
    "wallet_settings/default": {
      enabled: true,
      coinName: "Super Coins",
      redeemRules: {redeemEnabled: true, minCoinsToRedeem: 100, maxRedeemPercentOfOrder: 50},
      conversion: {coinsPerCurrencyUnit: 100, currencyPerCoin: 0.01},
    },
    "wallets/user_no_flag": {balance: 1000, lockedBalance: 0},
    "users/user_no_flag": {isActive: true},
    "wallets/user_false": {balance: 1000, lockedBalance: 0},
    "users/user_false": {isActive: true, redeemCoin: false},
    "wallets/user_true": {balance: 1000, lockedBalance: 0},
    "users/user_true": {isActive: true, redeemCoin: true},
    "products/prod_1": {
      productName: "Rice",
      productVisible: true,
      isActive: true,
      stock: 10,
      distributorPrice: [{purchaseId: "b1", quantity: 10, price: 10, sellingPrice: 50}],
      offerPrice: 50,
      sellingPrice: 50,
    },
    "configurations/store_controls": {acceptingOrders: true, promoCodeEnabled: true},
    "delivery_settings/normal": {
      status: true,
      minimum_order_amount: 0,
      delivery_charge: 0,
      free_delivery_threshold: 0,
    },
  });

  // previewCoinRedemptionService rejects when redeemCoin is missing or false
  const prevNoFlag = await previewCoinRedemptionService("user_no_flag", {
    subtotal: 50,
    deliveryFee: 0,
    promoDiscount: 0,
    hasPromoCode: false,
    requestedCoins: null,
  });
  assert.equal(prevNoFlag.canRedeem, false);
  assert.equal(prevNoFlag.reason, "You have no option to redeem");

  const prevFalse = await previewCoinRedemptionService("user_false", {
    subtotal: 50,
    deliveryFee: 0,
    promoDiscount: 0,
    hasPromoCode: false,
    requestedCoins: null,
  });
  assert.equal(prevFalse.canRedeem, false);
  assert.equal(prevFalse.reason, "You have no option to redeem");

  const prevTrue = await previewCoinRedemptionService("user_true", {
    subtotal: 50,
    deliveryFee: 0,
    promoDiscount: 0,
    hasPromoCode: false,
    requestedCoins: null,
  });
  assert.equal(prevTrue.canRedeem, true);
  assert.equal(prevTrue.coinsToRedeem, 1000);

  // prepareValidatedOrderContext (used by Stripe checkout) rejects when redeemCoin !== true and useCoins is requested
  await assert.rejects(
      () => prepareValidatedOrderContext("user_false", {
        productId: "prod_1",
        quantity: 1,
        deliveryType: "normal",
        useCoins: true,
        deliveryAddress: {postalCode: "10115"},
      }),
      {message: "You have no option to redeem"},
  );

  // Allowed when redeemCoin: true
  const ctxOk = await prepareValidatedOrderContext("user_true", {
    productId: "prod_1",
    quantity: 1,
    deliveryType: "normal",
    useCoins: true,
    deliveryAddress: {postalCode: "10115"},
  });
  assert.equal(ctxOk.coinsToRedeem, 1000);
  assert.equal(ctxOk.coinDiscountAmount, 10);

  // Allowed without coins even if redeemCoin is false
  const ctxNoCoins = await prepareValidatedOrderContext("user_false", {
    productId: "prod_1",
    quantity: 1,
    deliveryType: "normal",
    useCoins: false,
    deliveryAddress: {postalCode: "10115"},
  });
  assert.equal(ctxNoCoins.coinsToRedeem, 0);

  // placeOrderService rejects when redeemCoin !== true and useCoins is requested
  await assert.rejects(
      () => placeOrderService("user_false", "u@test.com", {
        productId: "prod_1",
        quantity: 1,
        deliveryType: "normal",
        useCoins: true,
        deliveryAddress: {postalCode: "10115"},
      }),
      {message: "You have no option to redeem"},
  );

  // placeOrderService succeeds when redeemCoin: true
  const placed = await placeOrderService("user_true", "u@test.com", {
    productId: "prod_1",
    quantity: 1,
    deliveryType: "normal",
    useCoins: true,
    deliveryAddress: {postalCode: "10115"},
  });
  assert.equal(placed.totalAmount, 40);
  const placedOrderDoc = store.get(`orders/${placed.orderDocId}`);
  assert.equal(placedOrderDoc.coinsRedeemed, 1000);
  assert.equal(placedOrderDoc.coinDiscountAmount, 10);
});
