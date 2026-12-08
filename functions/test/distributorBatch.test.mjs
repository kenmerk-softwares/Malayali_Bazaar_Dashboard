/* eslint-disable max-len */
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBatches,
  consumeFifoBatches,
  restoreFifoBatches,
  addPurchaseBatch,
  getNextFifoPrice,
  getWeightedAveragePrice,
  sumBatchStock,
} from "../src/Product/distributorBatch.helper.js";

test("normalizeBatches sorts unsorted batches oldest-first (FIFO) and filters 0 stock", () => {
  const product = {
    distributorPrice: [
      {
        date: "2026-12-08T00:23:00+05:30",
        price: 8.6,
        purchaseId: "newer",
        stock: 10,
      },
      {
        date: "2026-12-07T10:00:01+05:30",
        price: 9.8,
        purchaseId: "older",
        stock: 3,
      },
      {
        date: "2026-12-06T10:00:00+05:30",
        price: 7.5,
        purchaseId: "empty",
        stock: 0,
      },
    ],
  };

  const normalized = normalizeBatches(product);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].purchaseId, "older");
  assert.equal(normalized[0].price, 9.8);
  assert.equal(normalized[1].purchaseId, "newer");
  assert.equal(sumBatchStock(normalized), 13);
  assert.equal(getNextFifoPrice(normalized), 9.8);
  assert.equal(getWeightedAveragePrice(normalized), 8.88);
});

test("normalizeBatches wraps legacy scalar distributorPrice when stock > 0", () => {
  const normalized = normalizeBatches({
    distributorPrice: 12.5,
    stock: 4,
    createdAt: "2026-12-01T00:00:00Z",
  });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].purchaseId, "LEGACY");
  assert.equal(normalized[0].price, 12.5);
  assert.equal(normalized[0].stock, 4);
});

test("consumeFifoBatches deducts oldest batch first, deletes 0-stock batch, and calculates exact COGS", () => {
  const batches = [
    {date: "2026-12-08T00:23:00+05:30", price: 8.6, purchaseId: "asfasdfsdf", stock: 10},
    {date: "2026-12-07T10:00:01+05:30", price: 9.8, purchaseId: "sglhasgbhdlg", stock: 3},
  ];

  // Order 5 units: 3 @ 9.8 (29.40) + 2 @ 8.6 (17.20) = 46.60
  const res = consumeFifoBatches(batches, 5);
  assert.equal(res.totalCogs, 46.6);
  assert.equal(res.effectiveUnitCost, 9.32);
  assert.equal(res.unbatchedQty, 0);
  assert.equal(res.consumedBatches.length, 2);
  assert.deepEqual(
      res.consumedBatches.map((c) => ({id: c.purchaseId, q: c.quantity, p: c.price})),
      [
        {id: "sglhasgbhdlg", q: 3, p: 9.8},
        {id: "asfasdfsdf", q: 2, p: 8.6},
      ],
  );
  // First batch hit 0 so it is deleted; only 8 units remain in second batch
  assert.equal(res.remainingBatches.length, 1);
  assert.equal(res.remainingBatches[0].purchaseId, "asfasdfsdf");
  assert.equal(res.remainingBatches[0].stock, 8);
});

test("restoreFifoBatches re-inserts deleted batch and increments remaining batch", () => {
  const current = [
    {date: "2026-12-08T00:23:00+05:30", price: 8.6, purchaseId: "asfasdfsdf", stock: 8},
  ];
  const consumed = [
    {date: "2026-12-07T10:00:01+05:30", price: 9.8, purchaseId: "sglhasgbhdlg", quantity: 3},
    {date: "2026-12-08T00:23:00+05:30", price: 8.6, purchaseId: "asfasdfsdf", quantity: 2},
  ];

  const restored = restoreFifoBatches(current, consumed);
  assert.equal(restored.length, 2);
  assert.equal(restored[0].purchaseId, "sglhasgbhdlg");
  assert.equal(restored[0].stock, 3);
  assert.equal(restored[1].purchaseId, "asfasdfsdf");
  assert.equal(restored[1].stock, 10);
});

test("addPurchaseBatch appends new batch without overwriting earlier batches", () => {
  const initial = [
    {date: "2026-12-07T10:00:01+05:30", price: 9.8, purchaseId: "p1", stock: 3},
  ];
  const updated = addPurchaseBatch(initial, {
    date: "2026-12-08T00:23:00+05:30",
    price: 8.6,
    purchaseId: "p2",
    stock: 10,
  });
  assert.equal(updated.length, 2);
  assert.equal(updated[0].purchaseId, "p1");
  assert.equal(updated[1].purchaseId, "p2");
});
