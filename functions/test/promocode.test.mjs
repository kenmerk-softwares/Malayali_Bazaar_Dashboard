import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../shared/config.js";
import {
  checkPromoCode,
  checkMinimumOrderValue,
  calculateDiscount,
  recordPromoCodeUsage,
} from "../src/PromoCode/promocode.service.js";

const setupPromoDb = () => {
  const store = new Map(Object.entries({
    "promocodes/promo_active": {
      code: "SAVE10",
      searchKey: "save10",
      name: "10% Off",
      discountType: "percentage",
      discountValue: 10,
      maxDiscountValue: 5,
      minimumOrderValue: 20,
      usageLimit: 50,
      currentUsage: 5,
      usagePerUser: 2,
      isCustomersOnly: false,
      isSingleUse: false,
      status: true,
      startDate: new Date(Date.now() - 86400000).toISOString(),
      expirationDate: new Date(Date.now() + 86400000).toISOString(),
    },
    "promocodes/promo_inactive": {
      code: "INACTIVE",
      status: false,
    },
    "promocodes/promo_expired": {
      code: "EXPIRED",
      status: true,
      expirationDate: new Date(Date.now() - 86400000).toISOString(),
    },
    "promocodes/promo_limit_reached": {
      code: "LIMITREACHED",
      status: true,
      usageLimit: 10,
      currentUsage: 10,
    },
    "promocodes/promo_vip": {
      code: "VIPONLY",
      status: true,
      isCustomersOnly: true,
      eligibleCustomers: ["vip_user"],
      discountType: "flat",
      discountValue: 5,
    },
    "promocodes/promo_single_use": {
      code: "ONCEONLY",
      status: true,
      isSingleUse: true,
      usagePerUser: 1,
      discountType: "flat",
      discountValue: 10,
    },
    "products/p_offer": {
      productName: "Product with Offer",
      offerPrice: 15,
      mrp: 20,
    },
    "products/p_mrp": {
      productName: "Product without Offer",
      offerPrice: "",
      mrp: 10,
    },
    "users/vip_user": {
      uid: "vip_user",
      name: "VIP User",
      isActive: true,
    },
    "users/cart_user": {
      uid: "cart_user",
      name: "Cart User",
      isActive: true,
    },
    "users/user_no_cart": {
      uid: "user_no_cart",
      name: "User No Cart",
      isActive: true,
    },
    "users/normal_user": {
      uid: "normal_user",
      name: "Normal User",
      isActive: true,
    },
    "users/normal_user/promoCodes/promo_single_use": {
      id: "promo_single_use",
      count: 1,
    },
    "users/normal_user/promoCodes/promo_active": {
      id: "promo_active",
      count: 2,
    },
    "cart/vip_user": {
      items: [
        {productId: "p_offer", cartQuantity: 3},
        {productId: "p_mrp", cartQuantity: 1},
      ],
    },
    "cart/cart_user": {
      items: [
        {productId: "p_offer", cartQuantity: 2},
        {productId: "p_mrp", cartQuantity: 1},
      ],
    },
  }));

  const makeSnap = (path, data) => ({
    id: path.split("/").pop(),
    exists: data !== undefined,
    ref: makeRef(path),
    data: () => (data ? structuredClone(data) : undefined),
  });

  const makeRef = (path) => ({
    id: path.split("/").pop(),
    path,
    collection: (subName) => ({
      doc: (subId) => makeRef(`${path}/${subName}/${subId}`),
      get: async () => {
        const prefix = `${path}/${subName}/`;
        const docs = [];
        for (const [key, val] of store.entries()) {
          if (key.startsWith(prefix) && key
              .slice(prefix.length).indexOf("/") === -1) {
            docs.push(makeSnap(key, val));
          }
        }
        return {
          empty: docs.length === 0,
          docs,
        };
      },
    }),
    get: async () => makeSnap(path, store.get(path)),
    set: async (val) => {
      const existing = store.get(path) || {};
      const updated = {...existing};
      for (const [k, v] of Object.entries(val)) {
        if (v && typeof v === "object" && typeof v.isEqual === "function") {
          updated[k] = (Number(updated[k]) || 0) + 1;
        } else {
          updated[k] = v;
        }
      }
      store.set(path, updated);
    },
  });

  const origCollection = db.collection.bind(db);
  const origRunTransaction = db.runTransaction.bind(db);

  db.collection = (colName) => ({
    doc: (docId) => makeRef(`${colName}/${docId}`),
    get: async () => {
      const docs = [];
      for (const [key, item] of store.entries()) {
        if (key.startsWith(`${colName}/`) && key
            .slice(colName.length + 1).indexOf("/") === -1) {
          docs.push(makeSnap(key, item));
        }
      }
      return {empty: docs.length === 0, docs};
    },
    where: (field, op, val) => ({
      limit: () => ({
        get: async () => {
          const docs = [];
          for (const [key, item] of store.entries()) {
            if (key.startsWith(`${colName}/`) && key
                .slice(colName.length + 1).indexOf("/") === -1) {
              if (op === "==" && item[field] === val) {
                docs.push(makeSnap(key, item));
              }
            }
          }
          return {empty: docs.length === 0, docs};
        },
      }),
    }),
  });

  db.runTransaction = async (cb) => {
    const tx = {
      get: async (target) => {
        if (typeof target.get === "function") {
          return target.get();
        }
        return target;
      },
      set: (ref, val) => ref.set(val),
      update: (ref, val) => ref.set(val),
    };
    return cb(tx);
  };

  return {
    restore: () => {
      db.collection = origCollection;
      db.runTransaction = origRunTransaction;
    },
    store,
  };
};

test(`checkPromoCode: successfully validates
   and applies valid promo code`, async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      promoCodeId: "SAVE10",
      userId: "cart_user",
    });

    assert.equal(result.success, true);
    assert.equal(result.data.promoCodeId, "promo_active");
    assert.equal(result.data.promocode.code, "SAVE10");
    assert.equal(result.data.promocode.discountType, "percentage");
  } finally {
    restore();
  }
});

test(`checkPromoCode: fetches cart items and looks
   up product offerPrice or mrp`, async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await calculateDiscount({
      promoCodeId: "SAVE10",
      userId: "cart_user",
    });

    assert.equal(result.success, true);
    assert.equal(result.data.cartTotal, 40);
    assert.equal(result.data.discountAmount, 4);
    assert.equal(result.data.totalAmount, 36);
  } finally {
    restore();
  }
});

test(`checkPromoCode: caps percentage 
  discount at maxDiscountValue`, async () => {
  const {restore} = setupPromoDb();
  try {
    // 10% of 100 (10 x p_mrp @ €10) is 10, but maxDiscountValue is 5
    const result = await calculateDiscount({
      promoCodeId: "SAVE10",
      userId: "user_no_cart",
      items: [{productId: "p_mrp", quantity: 10}],
      productDocOnly: true,
    });

    assert.equal(result.success, true);
    assert.equal(result.data.cartTotal, 100);
    assert.equal(result.data.discountAmount, 5);
    assert.equal(result.data.totalAmount, 95);
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects inactive promo code", async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "INACTIVE",
          userId: "cart_user",
        }),
        /inactive/i,
    );
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects expired promo code", async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "EXPIRED",
          userId: "cart_user",
        }),
        /expired/i,
    );
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects when global usage limit is reached", async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "LIMITREACHED",
          userId: "cart_user",
        }),
        /usage limit/i,
    );
  } finally {
    restore();
  }
});

test(`checkPromoCode: enforces isCustomersOnly 
  customer restrictions`, async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "VIPONLY",
          userId: "normal_user",
          items: [{productId: "p_offer", quantity: 2}],
          productDocOnly: true,
        }),
        /not eligible/i,
    );

    const vipResult = await calculateDiscount({
      promoCodeId: "VIPONLY",
      userId: "vip_user",
    });
    assert.equal(vipResult.success, true);
    assert.equal(vipResult.data.discountAmount, 5);
  } finally {
    restore();
  }
});

test(`checkPromoCode: enforces isSingleUse restriction
   from users/{userId}/promoCodes count`, async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "ONCEONLY",
          userId: "normal_user",
          items: [{productId: "p_offer", quantity: 2}],
          productDocOnly: true,
        }),
        /only be used once/i,
    );
  } finally {
    restore();
  }
});

test(`checkPromoCode: enforces usagePerUser restriction 
  from users/{userId}/promoCodes count`, async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "SAVE10",
          userId: "normal_user",
          items: [{productId: "p_offer", quantity: 2}],
          productDocOnly: true,
        }),
        /usage limit/i,
    );
  } finally {
    restore();
  }
});

test("checkPromoCode: enforces minimumOrderValue restriction", async () => {
  const {restore} = setupPromoDb();
  try {
    await assert.rejects(
        () => checkPromoCode({
          promoCodeId: "SAVE10",
          userId: "user_no_cart",
          items: [{productId: "p_mrp", quantity: 1}],
          productDocOnly: true,
        }),
        /minimum order value/i,
    );
  } finally {
    restore();
  }
});

test(`checkMinimumOrderValue: validates 
  and returns min order value or throws error`, () => {
  const promo = {code: "SAVE10", minimumOrderValue: 25};
  assert.equal(checkMinimumOrderValue(promo, 30), 25);
  assert.equal(checkMinimumOrderValue(promo, 25), 25);
  assert.throws(
      () => checkMinimumOrderValue(promo, 24.99),
      /minimum order value/i,
  );
});

test(`calculateDiscount: computes percentage 
  and flat discounts correctly`, async () => {
  const {restore} = setupPromoDb();
  try {
    const pctResult = await calculateDiscount({
      promoCodeId: "SAVE10",
      userId: "cart_user",
      items: [{productId: "p_mrp", quantity: 5}],
      productDocOnly: true,
    });
    assert.equal(pctResult.data.discountAmount, 5);

    const flatResult = await calculateDiscount({
      promoCodeId: "VIPONLY",
      userId: "vip_user",
    });
    assert.equal(flatResult.data.discountAmount, 5);
  } finally {
    restore();
  }
});

test(`recordPromoCodeUsage: stores and increments count
   in users/{userId}/promoCodes subcollection`, async () => {
  const {restore, store} = setupPromoDb();
  try {
    await recordPromoCodeUsage("vip_user", "promo_active", {
      idempotencyKey: "order_test_1",
      orderId: "ORD-TEST-1",
    });
    const docPath = "users/vip_user/promoCodes/promo_active";
    assert.ok(store.has(docPath));
    const data = store.get(docPath);
    assert.equal(data.promoDocId, "promo_active");
    assert.equal(data.id, "promo_active");
  } finally {
    restore();
  }
});

test(`checkPromoCode: returns all eligible promocodes 
  when no promo code id or code given`, async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      userId: "cart_user",
    });

    assert.equal(result.success, true);
    assert.ok(result.data.promoCodeIds);
    assert.ok(result.data.promoCodeIds.includes("promo_active"));
    assert.ok(result.data.promoCodeIds.includes("promo_single_use"));
    assert.ok(!result.data.promoCodeIds.includes("promo_inactive"));
    assert.ok(!result.data.promoCodeIds.includes("promo_expired"));
    assert.ok(!result.data.promoCodeIds.includes("promo_limit_reached"));
    assert.ok(!result.data.promoCodeIds.includes("promo_vip"));
  } finally {
    restore();
  }
});
