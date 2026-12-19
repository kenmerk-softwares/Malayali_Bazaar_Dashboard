import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {db} from "../shared/config.js";
import {searchProducts} from "../src/ProductSearch/productSearch.callable.js";

const require = createRequire(import.meta.url);
const fft = require("firebase-functions-test")();
const wrappedSearchProducts = fft.wrap(searchProducts);

const productsData = [];

const makeQuery = (
    filters = [],
    orderBys = [],
    startAfterDoc = null,
    limitCount = null,
) => ({
  where: (field, op, val) =>
    makeQuery(
        [...filters, {field, op, val}],
        orderBys,
        startAfterDoc,
        limitCount,
    ),
  orderBy: (field, dir = "asc") =>
    makeQuery(
        filters,
        [...orderBys, {field, dir}],
        startAfterDoc,
        limitCount,
    ),
  startAfter: (docSnap) =>
    makeQuery(filters, orderBys, docSnap, limitCount),
  limit: (n) => makeQuery(filters, orderBys, startAfterDoc, n),
  doc: (id) => ({
    get: async () => {
      const found = productsData.find((item) => item.id === id);
      if (!found) {
        return {exists: false, id, data: () => undefined};
      }
      return {exists: true, id: found.id, data: () => structuredClone(found)};
    },
  }),
  get: async () => {
    let matched = productsData.filter((doc) =>
      filters.every(({field, op, val}) => {
        if (op === "==") return doc[field] === val;
        return true;
      }),
    );
    if (orderBys.length > 0) {
      matched = [...matched].sort((a, b) => {
        for (const {field, dir} of orderBys) {
          const av = a[field];
          const bv = b[field];
          if (av !== bv) {
            const cmp = av < bv ? -1 : 1;
            return dir === "desc" ? -cmp : cmp;
          }
        }
        return a.id.localeCompare(b.id);
      });
    }
    if (startAfterDoc) {
      const idx = matched.findIndex((item) => item.id === startAfterDoc.id);
      matched = idx === -1 ? [] : matched.slice(idx + 1);
    }
    if (limitCount !== null) {
      matched = matched.slice(0, limitCount);
    }
    const docs = matched.map((item) => ({
      id: item.id,
      data: () => structuredClone(item),
    }));
    return {empty: docs.length === 0, docs};
  },
});

const originalCollection = db.collection.bind(db);

test.before(() => {
  db.collection = (name) => {
    if (name === "products") {
      return makeQuery();
    }
    return originalCollection(name);
  };
});

test.after(() => {
  db.collection = originalCollection;
});

test.beforeEach(() => {
  productsData.length = 0;
});

test("searchProducts filters combinations and hidden products", async () => {
  productsData.push(
      {
        id: "p1",
        productName: "Kerala Matta Rice",
        searchKey: "kerala matta rice",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand1",
        mrp: 250,
        isActive: true,
        productVisible: true,
        order: 2,
      },
      {
        id: "p2",
        productName: "Rice Flour",
        searchKey: "rice flour",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand1",
        mrp: 120,
        isActive: true,
        productVisible: false,
        order: 1,
      },
      {
        id: "p3",
        productName: "Inactive Rice",
        searchKey: "inactive rice",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand1",
        mrp: 150,
        isActive: false,
        productVisible: true,
        order: 3,
      },
      {
        id: "p4",
        productName: "Expensive Rice",
        searchKey: "expensive rice",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand1",
        mrp: 600,
        isActive: true,
        productVisible: true,
        order: 4,
      },
      {
        id: "p5",
        productName: "Other Brand Rice",
        searchKey: "other brand rice",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand2",
        mrp: 180,
        isActive: true,
        productVisible: true,
        order: 5,
      },
  );

  const res = await wrappedSearchProducts({
    data: {
      search_text: "rice",
      categoryId: "cat1",
      subCategoryId: "sub1",
      productTypeId: "pt1",
      brandId: "brand1",
      minMrp: 100,
      maxMrp: 300,
    },
  });

  assert.equal(res.success, true);
  assert.equal(res.count, 2);
  assert.deepEqual(
      res.data.map((p) => p.id),
      ["p2", "p1"],
  );
});

test("searchProducts supports type-only and price-only filters", async () => {
  productsData.push(
      {
        id: "p1",
        productName: "Coconut Oil",
        searchKey: "coconut oil",
        categoryId: "cat1",
        subCategoryId: "sub1",
        productTypeId: "pt1",
        brandId: "brand1",
        mrp: 180,
        isActive: true,
        productVisible: false,
        order: 1,
      },
      {
        id: "p2",
        productName: "Ghee",
        searchKey: "ghee",
        categoryId: "cat2",
        subCategoryId: "sub2",
        productTypeId: "pt1",
        brandId: "brand2",
        mrp: 450,
        isActive: true,
        productVisible: true,
        order: 2,
      },
  );

  const typeOnly = await wrappedSearchProducts({
    data: {productTypeId: "pt1"},
  });
  assert.equal(typeOnly.count, 2);

  const subAndText = await wrappedSearchProducts({
    data: {subCategoryId: "sub1", search_text: "oil"},
  });
  assert.deepEqual(subAndText.data.map((p) => p.id), ["p1"]);

  const priceOnly = await wrappedSearchProducts({
    data: {minMrp: 400},
  });
  assert.deepEqual(priceOnly.data.map((p) => p.id), ["p2"]);
});

test("searchProducts rejects invalid MRP range and caps at 50", async () => {
  const invalidRes = await wrappedSearchProducts({
    data: {minMrp: 500, maxMrp: 100},
  });
  assert.equal(invalidRes.success, false);

  for (let i = 1; i <= 65; i++) {
    productsData.push({
      id: `p${i}`,
      productName: `Coconut Oil ${i}`,
      searchKey: `coconut oil ${i}`,
      categoryId: "cat1",
      subCategoryId: "sub1",
      productTypeId: "pt1",
      brandId: "brand1",
      mrp: 100 + i,
      isActive: true,
      productVisible: i % 2 === 0,
      order: i,
    });
  }

  const res = await wrappedSearchProducts({
    data: {search_text: "coconut", minMrp: 100, maxMrp: 200},
  });
  assert.equal(res.success, true);
  assert.equal(res.count, 50);
  assert.equal(res.hasMore, true);
  assert.equal(res.lastDocId, "p50");
  assert.equal(res.data.length, 50);

  const nextRes = await wrappedSearchProducts({
    data: {
      search_text: "coconut",
      minMrp: 100,
      maxMrp: 200,
      startAfter: res.lastDocId,
    },
  });
  assert.equal(nextRes.success, true);
  assert.equal(nextRes.count, 15);
  assert.equal(nextRes.hasMore, false);
  assert.equal(nextRes.lastDocId, "p65");
  assert.equal(nextRes.data[0].id, "p51");
});

test("searchProducts orders asc and paginates 50 with startAfter", async () => {
  for (let i = 65; i >= 1; i--) {
    productsData.push({
      id: `p${i}`,
      productName: `Product ${i}`,
      searchKey: `product ${i}`,
      categoryId: "cat1",
      isActive: true,
      order: i,
    });
  }

  const page1 = await wrappedSearchProducts({
    data: {categoryId: "cat1"},
  });
  assert.equal(page1.success, true);
  assert.equal(page1.count, 50);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.data[0].id, "p1");
  assert.equal(page1.lastDocId, "p50");

  const page2 = await wrappedSearchProducts({
    data: {categoryId: "cat1", startAfter: page1.lastDocId},
  });
  assert.equal(page2.success, true);
  assert.equal(page2.count, 15);
  assert.equal(page2.hasMore, false);
  assert.equal(page2.data[0].id, "p51");
  assert.equal(page2.lastDocId, "p65");

  await assert.rejects(
      () => wrappedSearchProducts({
        data: {categoryId: "cat1", startAfter: "missing_id"},
      }),
      (err) => err.code === "not-found",
  );
});
