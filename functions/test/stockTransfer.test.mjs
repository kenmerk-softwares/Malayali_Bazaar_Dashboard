/* eslint-disable max-len */
import test from "node:test";
import assert from "node:assert/strict";
import {consumeTransferBatches} from "../src/Product/distributorBatch.helper.js";
import {createStockTransferSchema} from "../src/StockTransfer/stockTransfer.validation.js";

test("consumeTransferBatches prioritizes preferred TRANSFER batch over older vendor batches", () => {
  const batches = [
    {date: "2026-12-01T10:00:00Z", price: 10, purchaseId: "VENDOR_BILL_1", stock: 20},
    {date: "2026-12-05T10:00:00Z", price: 12, purchaseId: "TRANSFER_abc", stock: 8},
    {date: "2026-12-06T10:00:00Z", price: 11, purchaseId: "TRANSFER_xyz", stock: 5},
  ];

  const res = consumeTransferBatches(batches, 10, "TRANSFER_abc");
  assert.equal(res.unbatchedQty, 0);
  assert.deepEqual(
      res.consumedBatches.map((c) => ({id: c.purchaseId, q: c.quantity})),
      [
        {id: "TRANSFER_abc", q: 8},
        {id: "TRANSFER_xyz", q: 2},
      ],
  );
  // Vendor batch must remain completely untouched at 20
  const vendorBatch = res.remainingBatches.find((b) => b.purchaseId === "VENDOR_BILL_1");
  assert.equal(vendorBatch.stock, 20);
  const xyzBatch = res.remainingBatches.find((b) => b.purchaseId === "TRANSFER_xyz");
  assert.equal(xyzBatch.stock, 3);
});

test("consumeTransferBatches falls back to regular FIFO only after TRANSFER batches are exhausted", () => {
  const batches = [
    {date: "2026-12-01T10:00:00Z", price: 10, purchaseId: "VENDOR_BILL_1", stock: 5},
    {date: "2026-12-05T10:00:00Z", price: 12, purchaseId: "TRANSFER_abc", stock: 4},
  ];

  const res = consumeTransferBatches(batches, 6, "TRANSFER_abc");
  assert.equal(res.unbatchedQty, 0);
  assert.deepEqual(
      res.consumedBatches.map((c) => ({id: c.purchaseId, q: c.quantity})),
      [
        {id: "TRANSFER_abc", q: 4},
        {id: "VENDOR_BILL_1", q: 2},
      ],
  );
  assert.equal(res.remainingBatches.length, 1);
  assert.equal(res.remainingBatches[0].purchaseId, "VENDOR_BILL_1");
  assert.equal(res.remainingBatches[0].stock, 3);
});

test("createStockTransferSchema validates transfer_in and return_out payloads", () => {
  const validIn = createStockTransferSchema.validate({
    type: "transfer_in",
    sourceStore: "Branch 2",
    items: [{productId: "prod1", quantity: 5, unitCost: 12}],
  });
  assert.equal(validIn.error, undefined);

  const invalidType = createStockTransferSchema.validate({
    type: "invalid",
    sourceStore: "Branch 2",
    items: [{productId: "prod1", quantity: 5}],
  });
  assert.ok(invalidType.error);
});
