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
      totalPrice: 50,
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
          if (key.startsWith(prefix) && key.slice(prefix.length).indexOf("/") === -1) {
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
        if (key.startsWith(`${colName}/`) && key.slice(colName.length + 1).indexOf("/") === -1) {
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
            if (key.startsWith(`${colName}/`) && key.slice(colName.length + 1).indexOf("/") === -1) {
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

test("checkPromoCode: successfully validates and applies valid promo code", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "SAVE10",
      userId: "cart_user",
      totalPrice: 40,
    });

    assert.equal(result.success, true);
    assert.equal(result.data.code, "SAVE10");
    assert.equal(result.data.discountType, "percentage");
    assert.equal(result.data.discountAmount, 4); // 10% of 40 = 4 (under maxDiscount of 5)
    assert.equal(result.data.cartTotal, 40);
    assert.equal(result.data.totalAmount, 36);
  } finally {
    restore();
  }
});

test("checkPromoCode: fetches cart items and looks up product offerPrice or mrp", async () => {
  const {restore} = setupPromoDb();
  try {
    // cart_user has 2 * p_offer (15 each = 30) + 1 * p_mrp (10 each = 10) = 40 cartTotal
    const result = await checkPromoCode({
      code: "SAVE10",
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

test("checkPromoCode: caps percentage discount at maxDiscountValue", async () => {
  const {restore} = setupPromoDb();
  try {
    // 10% of 100 is 10, but maxDiscountValue is 5
    const result = await checkPromoCode({
      code: "SAVE10",
      userId: "user_no_cart",
      totalPrice: 100,
    });

    assert.equal(result.success, true);
    assert.equal(result.data.discountAmount, 5);
    assert.equal(result.data.totalAmount, 95);
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects inactive promo code", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "INACTIVE",
      userId: "cart_user",
    });

    assert.equal(result.success, false);
    assert.match(result.message, /inactive/i);
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects expired promo code", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "EXPIRED",
      userId: "cart_user",
    });

    assert.equal(result.success, false);
    assert.match(result.message, /expired/i);
  } finally {
    restore();
  }
});

test("checkPromoCode: rejects when global usage limit is reached", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "LIMITREACHED",
      userId: "cart_user",
    });

    assert.equal(result.success, false);
    assert.match(result.message, /maximum usage limit/i);
  } finally {
    restore();
  }
});

test("checkPromoCode: enforces isCustomersOnly customer restrictions", async () => {
  const {restore} = setupPromoDb();
  try {
    const anonResult = await checkPromoCode({
      code: "VIPONLY",
      totalPrice: 30,
    });
    assert.equal(anonResult.success, false);
    assert.match(anonResult.message, /userId is required/i);

    const normalResult = await checkPromoCode({
      code: "VIPONLY",
      userId: "normal_user",
      totalPrice: 30,
    });
    assert.equal(normalResult.success, false);
    assert.match(normalResult.message, /not eligible/i);

    const vipResult = await checkPromoCode({
      code: "VIPONLY",
      userId: "vip_user",
      totalPrice: 30,
    });
    assert.equal(vipResult.success, true);
    assert.equal(vipResult.data.discountAmount, 5);
  } finally {
    restore();
  }
});

test("checkPromoCode: enforces isSingleUse restriction from users/{userId}/promoCodes count", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "ONCEONLY",
      userId: "normal_user",
      totalPrice: 30,
    });

    assert.equal(result.success, false);
    assert.match(result.message, /only be used once/i);
  } finally {
    restore();
  }
});

test("checkPromoCode: enforces usagePerUser restriction from users/{userId}/promoCodes count", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "SAVE10",
      userId: "normal_user",
      totalPrice: 30,
    });

    assert.equal(result.success, false);
    assert.match(result.message, /maximum usage limit/i);
  } finally {
    restore();
  }
});

test("checkPromoCode: enforces minimumOrderValue restriction", async () => {
  const {restore} = setupPromoDb();
  try {
    const result = await checkPromoCode({
      code: "SAVE10",
      userId: "user_no_cart",
      totalPrice: 15, // Min is 20
    });

    assert.equal(result.success, false);
    assert.match(result.message, /minimum order value/i);
  } finally {
    restore();
  }
});

test("checkMinimumOrderValue: validates and returns min order value or throws error", () => {
  const promo = {code: "SAVE10", minimumOrderValue: 25};
  assert.equal(checkMinimumOrderValue(promo, 30), 25);
  assert.equal(checkMinimumOrderValue(promo, 25), 25);
  assert.throws(
      () => checkMinimumOrderValue(promo, 24.99),
      /minimum order value/i,
  );
});

test("calculateDiscount: computes percentage and flat discounts correctly", () => {
  const promoPercentage = {
    discountType: "percentage",
    discountValue: 20,
    maxDiscountValue: 15,
  };
  assert.equal(calculateDiscount(promoPercentage, 50), 10);
  assert.equal(calculateDiscount(promoPercentage, 100), 15);

  const promoFlat = {
    discountType: "flat",
    discountValue: 12,
  };
  assert.equal(calculateDiscount(promoFlat, 50), 12);
  assert.equal(calculateDiscount(promoFlat, 10), 10);
});

test("recordPromoCodeUsage: stores and increments count in users/{userId}/promoCodes subcollection", async () => {
  const {restore, store} = setupPromoDb();
  try {
    await recordPromoCodeUsage("vip_user", "promo_new_test");
    const docPath = "users/vip_user/promoCodes/promo_new_test";
    assert.ok(store.has(docPath));
    const data = store.get(docPath);
    assert.equal(data.promoDocId, "promo_new_test");
    assert.equal(data.id, "promo_new_test");
  } finally {
    restore();
  }
});

test("checkPromoCode: returns all eligible promocodes when no promo code id or code given", async () => {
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
