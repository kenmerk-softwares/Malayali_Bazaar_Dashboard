import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {db} from "../shared/config.js";
import {placeOrder} from "../src/Order/order.callable.js";
import {validatePromoCodeService} from "../src/Order/order.service.js";
import {checkPromoCode, calculateDiscount} from "../src/PromoCode/promocode.callable.js";

const require = createRequire(import.meta.url);
const fft = require("firebase-functions-test")();

const setupOrderDb = () => {
  const store = new Map(Object.entries({
    "delivery_settings/normal": {
      status: true,
      delivery_charge: 1.99,
      minimum_order_amount: 10,
      price_increase_percentage: 0,
    },
    "configurations/order": {counter: 1000},
    "users/user1": {
      uid: "user1",
      name: "Aravind",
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
  }));

  let autoId = 1;
  const makeSnap = (path, data) => ({
    id: path.split("/").pop(),
    exists: data !== undefined,
    ref: makeRef(path),
    data: () => (data ? structuredClone(data) : undefined),
  });

  const makeRef = (path) => ({
    id: path.split("/").pop(),
    path,
    collection: (sub) => makeCol(`${path}/${sub}`),
    get: async () => makeSnap(path, store.get(path)),
    set: async (data, opts) =>
      applyOp(opts && opts.merge ? "set-merge" : "set-replace", {path}, data),
    update: async (data) => applyOp("update", {path}, data),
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
      } else if (
        v &&
        typeof v === "object" &&
        ctorName === "ServerTimestampTransform"
      ) {
        next[k] = "SERVER_TS";
      } else {
        next[k] = v;
      }
    }
    store.set(ref.path, next);
  };

  const makeCol = (colPath) => ({
    doc: (id) => makeRef(`${colPath}/${id || `auto_${autoId++}`}`),
    get: async () => {
      const docs = [];
      for (const [k, v] of store.entries()) {
        const prefix = `${colPath}/`;
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          docs.push(makeSnap(k, v));
        }
      }
      return {empty: docs.length === 0, docs};
    },
    where: (field, op, val) => ({
      where: () => ({
        limit: () => ({get: async () => ({empty: true, docs: []})}),
      }),
      limit: () => ({
        get: async () => {
          const docs = [];
          for (const [k, v] of store.entries()) {
            if (k.startsWith(`${colPath}/`) && v[field] === val) {
              docs.push(makeSnap(k, v));
            }
          }
          return {empty: docs.length === 0, docs};
        },
      }),
    }),
    limit: () => ({get: async () => ({empty: true, docs: []})}),
  });

  db.collection = (colName) => makeCol(colName);
  db.batch = () => {
    const ops = [];
    return {
      set: (ref, data, opts) =>
        ops.push([opts && opts.merge ? "set-merge" : "set-replace", ref, data]),
      update: (ref, data) => ops.push(["update", ref, data]),
      delete: (ref) => ops.push(["delete", ref]),
      commit: async () => {
        await new Promise((r) => setTimeout(r, 25));
        for (const [op, ref, data] of ops) applyOp(op, ref, data);
      },
    };
  };
  db.runTransaction = async (fn) => {
    const pending = [];
    const tx = {
      get: async (ref) => ref.get(),
      set: (ref, data, opts) =>
        pending.push([
          opts && opts.merge ? "set-merge" : "set-replace",
          ref,
          data,
        ]),
      update: (ref, data) => pending.push(["update", ref, data]),
      delete: (ref) => pending.push(["delete", ref]),
    };
    const res = await fn(tx);
    for (const [op, ref, data] of pending) applyOp(op, ref, data);
    return res;
  };

  return store;
};

test("H1.1: validatePromoCodeService falls back from empty offerPrice", async () => {
  setupOrderDb();
  const res = await validatePromoCodeService("user1", {
    promoCode: "SAVE10",
    items: [{productId: "p1", quantity: 2}],
  });
  assert.equal(res.valid, true);
  assert.equal(res.grossSubtotal, 30);
  assert.equal(res.discountAmount, 3);
});

test("H1.2: placeOrder handles empty offerPrice and awaits tasks", async () => {
  const store = setupOrderDb();
  const wrapped = fft.wrap(placeOrder);
  const res = await wrapped({
    data: {
      items: [{productId: "p1", quantity: 2}],
      deliveryType: "normal",
      deliveryAddress: {
        fullName: "Aravind",
        phone: "+491234567",
        addressLine: "Main St 1",
        city: "Frankfurt",
        postalCode: "60311",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid: "user1", token: {email: "a@b.com"}},
  });

  assert.equal(res.success, true);
  assert.equal(res.data.totalAmount, 31.99);
  assert.equal(store.has("users/user1/cart/c1"), false);
  assert.deepEqual(store.get("users/user1").cart, []);
  const notifKeys = [...store.keys()].filter((k) =>
    k.startsWith("admin_notification/"),
  );
  assert.equal(notifKeys.length, 1);
});

test("H1.3: promocodeType validation handles common, customers_only, and delivery types", async () => {
  const store = setupOrderDb();
  store.set("promocodes/p_common", {
    code: "COMMON10",
    searchKey: "common10",
    promocodeType: "common",
    discountType: "percentage",
    discountValue: 10,
    minimumOrderValue: 10,
    usageLimit: 100,
    usageLeft: 100,
    currentUsage: 0,
    usagePerUser: 5,
    status: true,
  });
  store.set("promocodes/p_customers", {
    code: "VIP10",
    searchKey: "vip10",
    promocodeType: "customers_only",
    eligibleCustomers: ["vip_user"],
    discountType: "fixed",
    discountValue: 5,
    minimumOrderValue: 10,
    usageLimit: 100,
    usageLeft: 100,
    currentUsage: 0,
    usagePerUser: 5,
    status: true,
  });
  store.set("promocodes/p_van", {
    code: "VAN20",
    searchKey: "van20",
    promocodeType: "monthly_van",
    discountType: "fixed",
    discountValue: 5,
    minimumOrderValue: 10,
    usageLimit: 100,
    usageLeft: 100,
    currentUsage: 0,
    usagePerUser: 5,
    status: true,
  });

  const commonRes = await checkPromoCode({
    userId: "user1",
    promoCodeId: "COMMON10",
    deliveryType: "normal",
  });
  assert.equal(commonRes.success, true);

  await assert.rejects(
      () => calculateDiscount({
        userId: "user1",
        promoCodeId: "VIP10",
        deliveryType: "normal",
      }),
      /not eligible/i,
  );

  await assert.rejects(
      () => calculateDiscount({
        userId: "user1",
        promoCodeId: "VAN20",
        deliveryType: "normal",
      }),
      /only valid for monthly_van delivery/i,
  );

  const vanRes = await calculateDiscount({
    userId: "user1",
    promoCodeId: "VAN20",
    deliveryType: "monthly_van",
  });
  assert.equal(vanRes.success, true);
  assert.equal(vanRes.data.discountAmount, 5);
});

test("H1.4: placeOrder applies promocode via calculateDiscount and records usage", async () => {
  const store = setupOrderDb();
  store.set("promocodes/p_normal", {
    code: "NORMAL5",
    searchKey: "normal5",
    promocodeType: "normal",
    discountType: "fixed",
    discountValue: 5,
    minimumOrderValue: 10,
    usageLimit: 100,
    usageLeft: 100,
    currentUsage: 0,
    usagePerUser: 2,
    status: true,
  });

  const wrapped = fft.wrap(placeOrder);
  const res = await wrapped({
    data: {
      items: [{productId: "p1", quantity: 2}],
      deliveryType: "normal",
      promoCode: "NORMAL5",
      deliveryAddress: {
        fullName: "Aravind",
        phone: "+491234567",
        addressLine: "Main St 1",
        city: "Frankfurt",
        postalCode: "60311",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid: "user1", token: {email: "a@b.com"}},
  });

  assert.equal(res.success, true);
  assert.equal(res.data.discount, 5);
  assert.equal(res.data.totalAmount, 26.99);
  assert.equal(store.get("users/user1/promoCodes/p_normal").count, 1);
});

test("H1.5: placeOrder resolves cart items and deliveryType from user placeId with promo off", async () => {
  const store = setupOrderDb();
  store.set("delivery_settings/monthly_van", {
    delivery_type: "monthly_van",
    status: true,
    delivery_charge: 3.99,
    minimum_order_amount: 20,
    free_delivery_threshold: 100,
  });
  store.set("delivery_places/place_van", {
    placeId: "place_van",
    deliveryType: "monthly_van",
    postalCode: "71672",
    status: true,
  });
  store.set("users/user1", {
    uid: "user1",
    name: "Aravind",
    isActive: true,
    placeId: "place_van",
    cart: [{productId: "p1"}],
  });

  const wrapped = fft.wrap(placeOrder);
  const res = await wrapped({
    data: {
      usePromoCode: false,
      promoCode: "SHOULD_BE_IGNORED",
      deliveryAddress: {
        fullName: "Aravind",
        phone: "+491234567",
        addressLine: "Main St 1",
        city: "Marbach",
        postalCode: "71672",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid: "user1", token: {email: "a@b.com"}},
  });

  assert.equal(res.success, true);
  assert.equal(res.data.discount, 0);
  assert.equal(res.data.promoCode, null);
  assert.equal(res.data.totalAmount, 33.99);
  assert.equal(store.has("users/user1/cart/c1"), false);
});

test("H1.6: placeOrder productDocOnly fetches direct item, applies promo, and preserves cart", async () => {
  const store = setupOrderDb();
  store.set("products/p2", {
    productName: "Coconut Oil",
    productSKU: "MB-2",
    stock: 10,
    isActive: true,
    productVisible: true,
    mrp: 25,
    offerPrice: 20,
    distributorPrice: 12,
    taxApplicable: false,
  });
  store.set("promocodes/p_normal", {
    code: "NORMAL5",
    searchKey: "normal5",
    promocodeType: "normal",
    discountType: "fixed",
    discountValue: 5,
    minimumOrderValue: 10,
    usageLimit: 100,
    usageLeft: 100,
    currentUsage: 0,
    usagePerUser: 2,
    status: true,
  });

  const wrapped = fft.wrap(placeOrder);
  const res = await wrapped({
    data: {
      productId: "p2",
      quantity: 1,
      deliveryType: "normal",
      promoCode: "NORMAL5",
      deliveryAddress: {
        fullName: "Aravind",
        phone: "+491234567",
        addressLine: "Main St 1",
        city: "Frankfurt",
        postalCode: "60311",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid: "user1", token: {email: "a@b.com"}},
  });

  assert.equal(res.success, true);
  assert.equal(res.data.discount, 5);
  assert.equal(res.data.totalAmount, 16.99);
  assert.equal(store.has("users/user1/cart/c1"), true);
});

test("H1.7: existing user HrcCb5lDxxbYvgMcMO66tJ2p7xs2 cart & direct order with real Firestore data", async () => {
  const store = setupOrderDb();
  const uid = "HrcCb5lDxxbYvgMcMO66tJ2p7xs2";

  store.set("delivery_settings/normal", {
    delivery_type: "normal",
    status: true,
    delivery_charge: 1.99,
    minimum_order_amount: 10,
    free_delivery_threshold: 50,
  });
  store.set("delivery_places/eKuClsk0r64nzTradc6a", {
    placeId: "eKuClsk0r64nzTradc6a",
    city: "Oßweil",
    postalCode: "71640",
    deliveryType: "normal",
    status: true,
  });
  store.set(`users/${uid}`, {
    uid,
    name: "Abhinand NR",
    email: "abhinand.nr12@gmail.com",
    placeId: "eKuClsk0r64nzTradc6a",
    placeName: "Oßweil",
    schemeId: "",
  });
  store.set(`cart/${uid}`, {
    items: [
      {documentId: "FiCbTFnOE6Xj2q1aPR1v", cartQuantity: 2},
      {documentId: "YzLfORMHMlfCQAaMYU6Z", cartQuantity: 3},
      {documentId: "1qcTmBwt70HLcYanwih0", cartQuantity: 2},
    ],
  });
  store.set("products/FiCbTFnOE6Xj2q1aPR1v", {
    productName: "Paneer",
    productSKU: "20",
    stock: 100,
    isActive: true,
    productVisible: true,
    mrp: 300,
    offerPrice: 250,
    distributorPrice: 100,
    taxApplicable: true,
    taxPercentage: 7,
  });
  store.set("products/YzLfORMHMlfCQAaMYU6Z", {
    productName: "Paneer",
    productSKU: "20",
    stock: 100,
    isActive: true,
    productVisible: true,
    mrp: 350,
    offerPrice: 300,
    distributorPrice: 150,
    taxApplicable: true,
    taxPercentage: 7,
  });
  store.set("products/1qcTmBwt70HLcYanwih0", {
    productName: "Mango Pickle",
    productSKU: "20",
    stock: 100,
    isActive: true,
    productVisible: true,
    mrp: 250,
    offerPrice: 230,
    distributorPrice: 100,
    taxApplicable: true,
    taxPercentage: 9,
  });
  store.set("promocodes/GkoXGpDH6v7kH593pYSK", {
    code: "PROMO2",
    searchKey: "promo2",
    promocodeType: "customers_only",
    eligibleCustomers: ["8PdXRNsettfFkbYzUINERUJG6Y03", uid],
    discountType: "fixed",
    discountValue: 100,
    maxDiscountValue: 100,
    minimumOrderValue: 700,
    usageLimit: 1000,
    usageLeft: 1000,
    currentUsage: 0,
    usagePerUser: 1,
    isSingleUse: true,
    status: true,
  });
  store.set("promocodes/QUJsXFasGqc3tZL3QaGw", {
    code: "PROMO3",
    searchKey: "promo3",
    promocodeType: "normal",
    discountType: "percentage",
    discountValue: 10,
    maxDiscountValue: 500,
    minimumOrderValue: 30,
    usageLimit: 1000,
    usageLeft: 1000,
    currentUsage: 0,
    usagePerUser: 1,
    isSingleUse: false,
    status: true,
  });
  store.set("promocodes/EnrRpYHUfaBtB1hpsXxx", {
    code: "PROMO4",
    searchKey: "promo4",
    promocodeType: "monthly_van",
    discountType: "fixed",
    discountValue: 200,
    maxDiscountValue: 400,
    minimumOrderValue: 500,
    usageLimit: 1000,
    usageLeft: 1000,
    currentUsage: 0,
    usagePerUser: 1,
    isSingleUse: false,
    status: true,
  });

  const wrapped = fft.wrap(placeOrder);

  // 1. PROMO4 (monthly_van) should be rejected for normal place
  const rejectedRes = await wrapped({
    data: {
      promoCode: "PROMO4",
      deliveryAddress: {
        fullName: "Abhinand NR",
        phone: "09656500176",
        addressLine: "house 22",
        city: "Sulthan Btahery",
        postalCode: "673595",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid, token: {email: "abhinand.nr12@gmail.com"}},
  });
  assert.equal(rejectedRes.success, false);
  assert.match(rejectedRes.message, /monthly_van/i);

  // 2. Direct order (productId only) with PROMO3 (normal, 10% off) preserves cart/{uid}
  const directRes = await wrapped({
    data: {
      productId: "1qcTmBwt70HLcYanwih0",
      quantity: 1,
      promoCode: "PROMO3",
      deliveryAddress: {
        fullName: "Abhinand NR",
        phone: "09656500176",
        addressLine: "house 22",
        city: "Sulthan Btahery",
        postalCode: "673595",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid, token: {email: "abhinand.nr12@gmail.com"}},
  });
  assert.equal(directRes.success, true);
  assert.equal(directRes.data.discount, 23); // 10% of 230
  assert.equal(directRes.data.totalAmount, 227.7); // 230 - 23 + 20.7 (9% tax) + 0 (free delivery >= 50)
  assert.equal(store.has(`cart/${uid}`), true);

  // 3. Cart order with PROMO2 (customers_only, €100 off) clears cart/{uid}
  // Subtotal = 2*250 + 3*300 + 2*230 = 500 + 900 + 460 = 1860
  // Tax = 35 + 63 + 41.4 = 139.4
  // Total = 1860 - 100 + 139.4 + 0 = 1899.4
  const cartRes = await wrapped({
    data: {
      promoCode: "PROMO2",
      deliveryAddress: {
        fullName: "Abhinand NR",
        phone: "09656500176",
        addressLine: "house 22",
        city: "Sulthan Btahery",
        postalCode: "673595",
      },
      paymentMethod: "Cash on Delivery",
    },
    auth: {uid, token: {email: "abhinand.nr12@gmail.com"}},
  });
  assert.equal(cartRes.success, true);
  assert.equal(cartRes.data.discount, 100);
  assert.equal(cartRes.data.totalAmount, 1899.4);
  assert.equal(store.has(`cart/${uid}`), false);
});
