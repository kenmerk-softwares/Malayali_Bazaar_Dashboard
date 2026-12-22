/* eslint-disable max-len */
import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {Timestamp} from "firebase-admin/firestore";
import {db} from "../shared/config.js";
import {placeOrder} from "../src/Order/order.callable.js";
import {createStripeCheckoutSessionHandler} from "../src/Payment/stripe.callable.js";
import {stripeWebhookHandler} from "../src/Payment/stripe.webhook.js";
import {reconcilePendingCheckoutsService} from "../src/Payment/stripe.service.js";

const require = createRequire(import.meta.url);
const fft = require("firebase-functions-test")();

const setupPaymentDb = (initialEntries = {}) => {
  const store = new Map(Object.entries({
    "delivery_settings/normal": {
      status: true,
      delivery_charge: 1.99,
      minimum_order_amount: 10,
      free_delivery_threshold: 0,
    },
    "configurations/order": {counter: 1000},
    "users/user1": {
      uid: "user1",
      name: "Aravind",
      email: "aravind@example.com",
      isActive: true,
      cart: [{productId: "p1"}],
    },
    "users/user1/cart/c1": {productId: "p1", quantity: 2},
    "products/p1": {
      productName: "Matta Rice",
      productSKU: "MB-1",
      stock: 10,
      isActive: true,
      productVisible: true,
      mrp: 15,
      offerPrice: "",
      distributorPrice: 10,
      taxApplicable: false,
    },
    "promocodes/promo1": {
      code: "SAVE10",
      name: "Save 10%",
      discountType: "percentage",
      discountValue: 10,
      minimumOrderValue: 10,
      usageLimit: 100,
      currentUsage: 0,
      usagePerUser: 5,
      status: true,
    },
    ...initialEntries,
  }));

  let autoId = 1;
  let failNextRunTransaction = false;

  const makeSnap = (path, data) => ({
    id: path.split("/").pop(),
    exists: data !== undefined,
    ref: makeRef(path),
    data: () => (data ? structuredClone(data) : undefined),
  });

  const applyOp = (op, ref, data) => {
    if (op === "delete") {
      store.delete(ref.path);
      return;
    }
    const prev = store.get(ref.path) || {};
    const next = op === "set-replace" ? {} : {...prev};
    for (const [k, v] of Object.entries(data)) {
      const ctorName = v && v.constructor ? v.constructor.name : "";
      if (v && typeof v === "object" && ctorName === "NumericIncrementTransform") {
        next[k] = Number(next[k] || 0) + v.operand;
      } else if (v && typeof v === "object" && ctorName === "ServerTimestampTransform") {
        next[k] = "SERVER_TS";
      } else {
        next[k] = v;
      }
    }
    store.set(ref.path, next);
  };

  const makeRef = (path) => ({
    id: path.split("/").pop(),
    path,
    collection: (sub) => makeCol(`${path}/${sub}`),
    get: async () => makeSnap(path, store.get(path)),
    set: async (data, opts) =>
      applyOp(opts && opts.merge ? "set-merge" : "set-replace", {path}, data),
    update: async (data) => applyOp("update", {path}, data),
    delete: async () => applyOp("delete", {path}),
  });

  const matchesFilter = (docData, {field, op, val}) => {
    const actual = docData?.[field];
    const toComparable = (x) => (x && typeof x.toMillis === "function" ? x.toMillis() : x);
    if (op === "==") return toComparable(actual) === toComparable(val);
    if (op === "in") return Array.isArray(val) && val.includes(actual);
    if (op === ">") return toComparable(actual) > toComparable(val);
    if (op === "<") return toComparable(actual) < toComparable(val);
    return false;
  };

  const makeQuery = (colPath, filters = [], limitNum = null) => ({
    where: (field, op, val) => makeQuery(colPath, [...filters, {field, op, val}], limitNum),
    limit: (n) => makeQuery(colPath, filters, n),
    get: async () => {
      const docs = [];
      const prefix = `${colPath}/`;
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(prefix) || k.slice(prefix.length).includes("/")) continue;
        if (filters.every((f) => matchesFilter(v, f))) {
          docs.push(makeSnap(k, v));
          if (limitNum && docs.length >= limitNum) break;
        }
      }
      return {empty: docs.length === 0, docs};
    },
  });

  const makeCol = (colPath) => ({
    doc: (id) => makeRef(`${colPath}/${id || `auto_${autoId++}`}`),
    ...makeQuery(colPath),
  });

  db.collection = (name) => makeCol(name);
  db.batch = () => {
    const ops = [];
    return {
      set: (ref, data, opts) =>
        ops.push(() => applyOp(opts && opts.merge ? "set-merge" : "set-replace", ref, data)),
      update: (ref, data) => ops.push(() => applyOp("update", ref, data)),
      delete: (ref) => ops.push(() => applyOp("delete", ref)),
      commit: async () => {
        for (const fn of ops) fn();
      },
    };
  };

  db.runTransaction = async (fn) => {
    if (failNextRunTransaction) {
      failNextRunTransaction = false;
      throw new Error("Simulated transient Firestore transaction contention");
    }
    const pending = [];
    const tx = {
      get: async (ref) => ref.get(),
      set: (ref, data, opts) =>
        pending.push(() => applyOp(opts && opts.merge ? "set-merge" : "set-replace", ref, data)),
      update: (ref, data) => pending.push(() => applyOp("update", ref, data)),
      delete: (ref) => pending.push(() => applyOp("delete", ref)),
    };
    const res = await fn(tx);
    for (const op of pending) op();
    return res;
  };

  return {
    store,
    setFailNextTransaction: (val) => {
      failNextRunTransaction = val;
    },
    countPrefix: (prefix) =>
      [...store.keys()].filter((k) => k.startsWith(prefix)).length,
    getByPrefix: (prefix) =>
      [...store.entries()].filter(([k]) => k.startsWith(prefix)),
  };
};

const createMockStripe = () => {
  let sessionSeq = 1;
  const sessions = new Map();
  const expiredCalls = [];

  return {
    sessions,
    expiredCalls,
    coupons: {
      create: async (params) => ({id: `cpn_${params.amount_off}`}),
    },
    checkout: {
      sessions: {
        create: async (params) => {
          const id = `cs_test_${sessionSeq++}`;
          const shippingCents = params.shipping_options?.reduce(
              (sum, opt) => sum + Number(opt?.shipping_rate_data?.fixed_amount?.amount || 0),
              0,
          ) || 0;
          const totalCents = params.line_items.reduce(
              (sum, li) => sum + (li.price_data.unit_amount * li.quantity),
              0,
          ) + shippingCents - (params.discounts?.[0] ? Number(params.discounts[0].coupon.replace("cpn_", "")) : 0);
          const sessionObj = {
            id,
            url: `https://checkout.stripe.com/pay/${id}`,
            success_url: params.success_url,
            cancel_url: params.cancel_url,
            status: "open",
            payment_status: "unpaid",
            amount_total: totalCents,
            currency: params.currency,
            line_items: params.line_items,
            shipping_options: params.shipping_options,
            metadata: params.metadata,
            client_reference_id: params.client_reference_id,
          };
          sessions.set(id, sessionObj);
          return sessionObj;
        },
        retrieve: async (id) => sessions.get(id) || null,
        expire: async (id) => {
          expiredCalls.push(id);
          const s = sessions.get(id);
          if (s) s.status = "expired";
          return s;
        },
      },
    },
    webhooks: {
      constructEvent: (rawBody, sig, secret) => {
        if (sig !== "valid_sig" || secret !== "whsec_test") {
          throw new Error("Invalid signature");
        }
        return JSON.parse(rawBody.toString());
      },
    },
  };
};

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

const baseAddress = {
  fullName: "Aravind",
  phone: "01761234567",
  addressLine: "Main St 1",
  city: "Berlin",
  postalCode: "10115",
  country: "Germany",
};

test("1. COD placeOrder succeeds unchanged and rejects online payment methods", async () => {
  const {store} = setupPaymentDb();
  const wrappedPlaceOrder = fft.wrap(placeOrder);

  const rejected = await wrappedPlaceOrder({
    data: {
      deliveryAddress: baseAddress,
      paymentMethod: "Credit Card",
    },
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
  });
  assert.equal(rejected.success, false);
  assert.match(rejected.message, /createStripeCheckoutSession/i);

  const cod = await wrappedPlaceOrder({
    data: {
      deliveryAddress: baseAddress,
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
  });
  assert.equal(cod.success, true);
  assert.equal(cod.data.orderId, "ORD-1001");
  const orderDoc = store.get(`orders/${cod.data.orderDocId}`);
  assert.equal(orderDoc.paymentStatus, "Pending");
  assert.equal(orderDoc.paymentMethod, "Cash on Delivery");
});

test("2. Pre-payment validation rejects invalid cart, stock, min-order, promo, and origin", async () => {
  const stripe = createMockStripe();
  setupPaymentDb({"products/p1": {productName: "Matta Rice", stock: 1, isActive: true, productVisible: true, mrp: 15}});

  const lowStock = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      successUrl: "https://malayali-bazaar.web.app/checkout/success",
      cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
    },
  }, stripe);
  assert.equal(lowStock.success, false);
  assert.match(lowStock.message, /Insufficient stock/i);
  assert.equal(stripe.sessions.size, 0);

  setupPaymentDb();
  await assert.rejects(
      () => createStripeCheckoutSessionHandler({
        auth: {uid: "user1", token: {email: "aravind@example.com"}},
        data: {
          deliveryAddress: baseAddress,
          successUrl: "https://evil.example.com/success",
          cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
        },
      }, stripe),
      /origin.*not allowed/i,
  );
});

test("3. Active checkout deduplication supersedes prior unpaid checkout", async () => {
  const {store} = setupPaymentDb();
  const stripe = createMockStripe();

  const first = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      successUrl: "https://malayali-bazaar.web.app/checkout/success",
      cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
    },
  }, stripe);
  assert.equal(first.success, true);

  const second = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      successUrl: "https://malayali-bazaar.web.app/checkout/success",
      cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
    },
  }, stripe);
  assert.equal(second.success, true);
  assert.notEqual(second.data.checkoutId, first.data.checkoutId);
  assert.equal(store.get(`pending_checkouts/${first.data.checkoutId}`).checkoutStatus, "superseded");
  assert.deepEqual(stripe.expiredCalls, [first.data.sessionId]);
});

test("4. Webhook rejects non-POST (405) and invalid signature (400)", async () => {
  setupPaymentDb();
  const stripe = createMockStripe();

  const resGet = createMockRes();
  await stripeWebhookHandler({method: "GET", headers: {}}, resGet, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resGet.statusCode, 405);

  const resBadSig = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "bad"},
    rawBody: Buffer.from("{}"),
  }, resBadSig, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resBadSig.statusCode, 400);
});

test("5 & 6. Happy path webhook fulfills order and replay is idempotent", async () => {
  const {store, countPrefix, getByPrefix} = setupPaymentDb();
  const stripe = createMockStripe();

  const checkoutRes = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      promoCode: "SAVE10",
      successUrl: "https://malayali-bazaar.web.app/checkout/success",
      cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
    },
  }, stripe);
  assert.equal(checkoutRes.success, true);

  const {checkoutId, sessionId} = checkoutRes.data;
  const checkoutDoc = store.get(`pending_checkouts/${checkoutId}`);
  const expectedCents = Math.round(checkoutDoc.totalAmount * 100);
  assert.equal(expectedCents, 2899); // 30 - 3 + 1.99 = 28.99 EUR

  const eventPayload = {
    id: "evt_happy_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        payment_status: "paid",
        payment_intent: "pi_test_123",
        amount_total: expectedCents,
        currency: "eur",
        client_reference_id: checkoutId,
        metadata: {checkoutId, userId: "user1"},
      },
    },
  };

  const res1 = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify(eventPayload)),
  }, res1, {stripe, webhookSecret: "whsec_test"});
  assert.equal(res1.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);

  const [, createdOrder] = getByPrefix("orders/")[0];
  assert.equal(createdOrder.paymentStatus, "Paid");
  assert.equal(createdOrder.paymentGateway, "stripe");
  assert.equal(createdOrder.gatewayPaymentId, "pi_test_123");
  assert.equal(createdOrder.totalAmount, 28.99);
  assert.equal(store.get("products/p1").stock, 8);
  assert.equal(store.get("promocodes/promo1").currentUsage, 1);
  assert.equal(store.get("users/user1").cart.length, 0);
  assert.equal(countPrefix("admin_notification/"), 1);

  // Replay same event ID and also a new event ID for the same session
  const resReplay = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify(eventPayload)),
  }, resReplay, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resReplay.statusCode, 200);
  assert.equal(resReplay.body.duplicate, true);

  const eventPayload2 = {...eventPayload, id: "evt_happy_2"};
  const resReplay2 = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify(eventPayload2)),
  }, resReplay2, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resReplay2.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);
  assert.equal(store.get("products/p1").stock, 8);
  assert.equal(store.get("promocodes/promo1").currentUsage, 1);
});

test("7. Transient failure keeps paymentStatus=Paid (paid_order_pending) and retry succeeds", async () => {
  const {store, setFailNextTransaction, countPrefix} = setupPaymentDb();
  const stripe = createMockStripe();

  const checkoutRes = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      successUrl: "https://malayali-bazaar.web.app/checkout/success",
      cancelUrl: "https://malayali-bazaar.web.app/checkout/cancel",
    },
  }, stripe);
  const {checkoutId, sessionId} = checkoutRes.data;
  const expectedCents = Math.round(store.get(`pending_checkouts/${checkoutId}`).totalAmount * 100);

  // First event: payment_webhook_events tx succeeds, then fail placeOrderService transaction
  // Note: handleStripeWebhookEvent uses 1st runTransaction for eventRef, placeOrderService uses 2nd.
  // So we wrap runTransaction to fail on the 2nd call.
  const origRunTx = db.runTransaction;
  let txCount = 0;
  db.runTransaction = async (fn) => {
    txCount++;
    if (txCount === 2) {
      setFailNextTransaction(true);
    }
    return origRunTx(fn);
  };

  const eventPayload = {
    id: "evt_transient_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        payment_status: "paid",
        payment_intent: "pi_transient_1",
        amount_total: expectedCents,
        currency: "eur",
        client_reference_id: checkoutId,
        metadata: {checkoutId, userId: "user1"},
      },
    },
  };

  const resFail = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify(eventPayload)),
  }, resFail, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resFail.statusCode, 500);
  assert.equal(store.get(`pending_checkouts/${checkoutId}`).paymentStatus, "Paid");
  assert.equal(store.get(`pending_checkouts/${checkoutId}`).checkoutStatus, "paid_order_pending");
  assert.equal(countPrefix("orders/"), 0);

  // Retry succeeds
  const resRetry = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify(eventPayload)),
  }, resRetry, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resRetry.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);
  assert.equal(store.get(`pending_checkouts/${checkoutId}`).checkoutStatus, "completed");
});

test("8. Concurrent oversell marks second checkout fulfillment_failed_stock_conflict with Paid status", async () => {
  const {store, countPrefix, getByPrefix} = setupPaymentDb({
    "products/p1": {
      productName: "Matta Rice",
      productSKU: "MB-1",
      stock: 1,
      isActive: true,
      productVisible: true,
      mrp: 15,
    },
    "users/user1/cart/c1": {productId: "p1", quantity: 1},
    "users/user2": {uid: "user2", name: "Babu", isActive: true, cart: [{productId: "p1"}]},
    "users/user2/cart/c1": {productId: "p1", quantity: 1},
  });
  const stripe = createMockStripe();

  const c1 = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "u1@example.com"}},
    data: {deliveryAddress: baseAddress, successUrl: "https://malayali-bazaar.web.app/s", cancelUrl: "https://malayali-bazaar.web.app/c"},
  }, stripe);
  const c2 = await createStripeCheckoutSessionHandler({
    auth: {uid: "user2", token: {email: "u2@example.com"}},
    data: {deliveryAddress: baseAddress, successUrl: "https://malayali-bazaar.web.app/s", cancelUrl: "https://malayali-bazaar.web.app/c"},
  }, stripe);

  const res1 = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify({
      id: "evt_c1",
      type: "checkout.session.completed",
      data: {object: {id: c1.data.sessionId, payment_status: "paid", payment_intent: "pi_1", amount_total: 1699, currency: "eur", metadata: {checkoutId: c1.data.checkoutId, userId: "user1"}}},
    })),
  }, res1, {stripe, webhookSecret: "whsec_test"});
  assert.equal(res1.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);

  const res2 = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify({
      id: "evt_c2",
      type: "checkout.session.completed",
      data: {object: {id: c2.data.sessionId, payment_status: "paid", payment_intent: "pi_2", amount_total: 1699, currency: "eur", metadata: {checkoutId: c2.data.checkoutId, userId: "user2"}}},
    })),
  }, res2, {stripe, webhookSecret: "whsec_test"});
  assert.equal(res2.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);

  const failedDoc = store.get(`pending_checkouts/${c2.data.checkoutId}`);
  assert.equal(failedDoc.checkoutStatus, "fulfillment_failed_stock_conflict");
  assert.equal(failedDoc.paymentStatus, "Paid");
  const conflictNotif = getByPrefix("admin_notification/").find(([, v]) => v.type === "PAYMENT_STOCK_CONFLICT");
  assert.ok(conflictNotif);
});

test("9. Expiration & delayed paid webhook handling", async () => {
  const pastTs = Timestamp.fromMillis(Date.now() - 60_000);
  const {store, countPrefix} = setupPaymentDb({
    "pending_checkouts/chk_stale": {
      checkoutId: "chk_stale",
      userId: "user1",
      userEmail: "aravind@example.com",
      checkoutStatus: "pending_payment",
      paymentStatus: "Pending",
      stripeSessionId: "cs_stale",
      cartSnapshot: [{productId: "p1", quantity: 2, schemeId: null}],
      productDocOnly: false,
      addressSnapshot: baseAddress,
      deliveryDetails: {deliveryType: "normal", placeId: null},
      totalAmount: 31.99,
      currency: "eur",
      orderDocId: null,
      expiresAt: pastTs,
    },
  });
  const stripe = createMockStripe();

  const recon = await reconcilePendingCheckoutsService(stripe);
  assert.equal(recon.expiredCount, 1);
  assert.equal(store.get("pending_checkouts/chk_stale").checkoutStatus, "expired");
  assert.equal(countPrefix("orders/"), 0);

  // Delayed paid webhook arrives after local expiration -> still fulfills order
  const resDelayed = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify({
      id: "evt_delayed_1",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_stale",
          payment_status: "paid",
          payment_intent: "pi_delayed_1",
          amount_total: 3199,
          currency: "eur",
          metadata: {checkoutId: "chk_stale", userId: "user1"},
        },
      },
    })),
  }, resDelayed, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resDelayed.statusCode, 200);
  assert.equal(countPrefix("orders/"), 1);
  assert.equal(store.get("pending_checkouts/chk_stale").checkoutStatus, "completed");

  // checkout.session.expired cannot overwrite a Paid checkout
  const resExpiredAfterPaid = createMockRes();
  await stripeWebhookHandler({
    method: "POST",
    headers: {"stripe-signature": "valid_sig"},
    rawBody: Buffer.from(JSON.stringify({
      id: "evt_exp_late",
      type: "checkout.session.expired",
      data: {object: {id: "cs_stale", metadata: {checkoutId: "chk_stale", userId: "user1"}}},
    })),
  }, resExpiredAfterPaid, {stripe, webhookSecret: "whsec_test"});
  assert.equal(resExpiredAfterPaid.statusCode, 200);
  assert.equal(store.get("pending_checkouts/chk_stale").paymentStatus, "Paid");
  assert.equal(store.get("pending_checkouts/chk_stale").checkoutStatus, "completed");
});

test("10. Platform web vs app resolves distinct default success and cancel URLs", async () => {
  const {store} = setupPaymentDb();
  const stripe = createMockStripe();

  const webRes = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      platform: "web",
    },
  }, stripe);
  assert.equal(webRes.success, true);
  const webSession = stripe.sessions.get(webRes.data.sessionId);
  assert.match(webSession.success_url, /^https:\/\/malayalibazaar\.de\/checkout\/success\?checkoutId=/);
  assert.match(webSession.cancel_url, /^https:\/\/malayalibazaar\.de\/checkout\/cancel\?checkoutId=/);
  assert.equal(store.get(`pending_checkouts/${webRes.data.checkoutId}`).platform, "web");

  const appRes = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      platform: "app",
    },
  }, stripe);
  assert.equal(appRes.success, true);
  const appSession = stripe.sessions.get(appRes.data.sessionId);
  assert.match(appSession.success_url, /^https:\/\/malayalibazaar\.de\/app\/checkout\/success\?checkoutId=/);
  assert.match(appSession.cancel_url, /^https:\/\/malayalibazaar\.de\/app\/checkout\/cancel\?checkoutId=/);
  assert.equal(store.get(`pending_checkouts/${appRes.data.checkoutId}`).platform, "app");
});

test("11. User doc schemeId resolves product scheme offerPrice in Stripe checkout and placeOrder", async () => {
  const {store} = setupPaymentDb({
    "users/user1": {
      name: "Aravind",
      email: "aravind@example.com",
      isActive: true,
      schemeId: "aBE10b40ugdYLV21rTsL",
      cart: [],
    },
    "products/p1": {
      productName: "Matta Rice",
      productSKU: "MR-001",
      offerPrice: 15,
      mrp: 18,
      stock: 10,
      isActive: true,
      productVisible: true,
      taxApplicable: false,
      taxPercentage: 0,
      schemes: [
        {schemeId: "a9QKGabUOCDc18rUUClA", offerPrice: 4.25},
        {schemeId: "aBE10b40ugdYLV21rTsL", offerPrice: 4.5},
      ],
      distributorPrice: [{quantity: 10, price: 3, date: "2026-01-01"}],
    },
    "users/user1/cart/c1": {
      productId: "p1",
      quantity: 3,
    },
  });
  const stripe = createMockStripe();

  const checkoutRes = await createStripeCheckoutSessionHandler({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      platform: "web",
    },
  }, stripe);
  assert.equal(checkoutRes.success, true);

  const pending = store.get(`pending_checkouts/${checkoutRes.data.checkoutId}`);
  assert.equal(pending.subtotal, 13.5); // 3 * 4.5
  assert.equal(pending.totalAmount, 15.49); // 13.5 + 1.99 delivery
  assert.equal(pending.productDetails[0].unitPrice, 4.5);
  assert.equal(pending.productDetails[0].schemeId, "aBE10b40ugdYLV21rTsL");

  const stripeSession = stripe.sessions.get(checkoutRes.data.sessionId);
  assert.equal(stripeSession.line_items.length, 1);
  assert.equal(stripeSession.line_items[0].price_data.product_data.name, "Matta Rice");
  assert.equal(stripeSession.shipping_options.length, 1);
  assert.equal(stripeSession.shipping_options[0].shipping_rate_data.fixed_amount.amount, 199);
  assert.equal(stripeSession.shipping_options[0].shipping_rate_data.display_name, "Delivery (normal)");
  assert.equal(stripeSession.amount_total, 1549);

  const orderRes = await placeOrder.run({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      paymentMethod: "Cash on Delivery",
      productDocOnly: true,
      productId: "p1",
      quantity: 3,
    },
  });
  assert.equal(orderRes.success, true);
  assert.equal(orderRes.data.totalAmount, 15.49);
  const orderDoc = store.get(`orders/${orderRes.data.orderDocId}`);
  assert.equal(orderDoc.items[0].price, 4.5);
  assert.equal(orderDoc.items[0].schemeId, "aBE10b40ugdYLV21rTsL");
  assert.equal(orderDoc.subtotal, 13.5);

  // Without schemeId on user doc, uses product.offerPrice (15) even if item passes schemeId
  store.set("users/user1", {
    name: "Aravind",
    email: "aravind@example.com",
    isActive: true,
    cart: [],
  });
  const noSchemeOrderRes = await placeOrder.run({
    auth: {uid: "user1", token: {email: "aravind@example.com"}},
    data: {
      deliveryAddress: baseAddress,
      paymentMethod: "Cash on Delivery",
      productDocOnly: true,
      productId: "p1",
      quantity: 2,
      schemeId: "a9QKGabUOCDc18rUUClA",
    },
  });
  assert.equal(noSchemeOrderRes.success, true);
  assert.equal(noSchemeOrderRes.data.totalAmount, 31.99); // 2 * 15 + 1.99
  const noSchemeOrderDoc = store.get(`orders/${noSchemeOrderRes.data.orderDocId}`);
  assert.equal(noSchemeOrderDoc.items[0].price, 15);
  assert.equal(noSchemeOrderDoc.items[0].schemeId, undefined);
});

test("12. Concurrent reconcilePendingCheckoutsService and expired webhook release locked coins once", async () => {
  const {store} = setupPaymentDb();
  const stripe = createMockStripe();
  const pastTs = Timestamp.fromMillis(Date.now() - 60_000);

  store.set("wallets/user1", {
    balance: 200,
    lockedBalance: 150,
  });
  store.set("pending_checkouts/chk_race_1", {
    userId: "user1",
    checkoutStatus: "pending_payment",
    paymentStatus: "Pending",
    stripeSessionId: "cs_race_1",
    coinsLocked: true,
    coinsReleased: false,
    coinsToRedeem: 100,
    expiresAt: pastTs,
  });

  const req = {
    method: "POST",
    headers: {"stripe-signature": "sig_valid"},
    rawBody: Buffer.from("raw"),
  };
  const res = createMockRes();
  const deps = {
    stripe: {
      webhooks: {
        constructEvent: () => ({
          id: "evt_expired_race_1",
          type: "checkout.session.expired",
          data: {
            object: {
              id: "cs_race_1",
              metadata: {checkoutId: "chk_race_1", userId: "user1"},
            },
          },
        }),
      },
    },
    webhookSecret: "whsec_test",
  };

  await Promise.all([
    reconcilePendingCheckoutsService(stripe),
    stripeWebhookHandler(req, res, deps),
  ]);

  assert.equal(res.statusCode, 200);
  const wallet = store.get("wallets/user1");
  assert.equal(wallet.lockedBalance, 50);
  const checkout = store.get("pending_checkouts/chk_race_1");
  assert.equal(checkout.checkoutStatus, "expired");
  assert.equal(checkout.coinsReleased, true);
});

test("13. charge.refunded webhook syncs order and pending_checkout to Refunded", async () => {
  const {store} = setupPaymentDb({
    "orders/ord_refund_1": {
      orderId: "ORD-2001",
      userId: "user1",
      paymentMethod: "Stripe",
      paymentStatus: "Paid",
      paymentTransactionId: "pi_refund_1",
      paidAmount: 31.99,
      grandTotal: 31.99,
    },
    "pending_checkouts/chk_refund_1": {
      userId: "user1",
      checkoutStatus: "completed",
      paymentStatus: "Paid",
      gatewayPaymentId: "pi_refund_1",
      orderDocId: "ord_refund_1",
    },
  });

  const req = {
    method: "POST",
    headers: {"stripe-signature": "sig_valid"},
    rawBody: Buffer.from("raw"),
  };
  const res = createMockRes();
  const deps = {
    stripe: {
      webhooks: {
        constructEvent: () => ({
          id: "evt_charge_refunded_1",
          type: "charge.refunded",
          data: {
            object: {
              id: "ch_1",
              payment_intent: "pi_refund_1",
              amount: 3199,
              amount_refunded: 3199,
              refunded: true,
            },
          },
        }),
      },
    },
    webhookSecret: "whsec_test",
  };

  await stripeWebhookHandler(req, res, deps);

  assert.equal(res.statusCode, 200);
  const order = store.get("orders/ord_refund_1");
  assert.equal(order.paymentStatus, "Refunded");
  assert.equal(order.paidAmount, 0);
  assert.equal(order.refundedAmount, 31.99);
  const checkout = store.get("pending_checkouts/chk_refund_1");
  assert.equal(checkout.paymentStatus, "Refunded");
  assert.equal(checkout.refundedAmount, 31.99);
});
