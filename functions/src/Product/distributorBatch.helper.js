/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */

/**
 * Rounds a number to 2 decimal places.
 * @param {number} value
 * @return {number}
 */
export const round2 = (value) =>
  Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

/**
 * Converts a Firestore Timestamp, Date, ISO string, or number to epoch ms.
 * @param {any} dateVal
 * @return {number}
 */
export const toMillis = (dateVal) => {
  if (!dateVal) return 0;
  if (typeof dateVal.toMillis === "function") return dateVal.toMillis();
  if (typeof dateVal.toDate === "function") return dateVal.toDate().getTime();
  if (typeof dateVal._seconds === "number") return dateVal._seconds * 1000;
  if (typeof dateVal.seconds === "number") return dateVal.seconds * 1000;
  if (dateVal instanceof Date) return Number.isNaN(dateVal.getTime()) ? 0 : dateVal.getTime();
  if (typeof dateVal === "number") return Number.isFinite(dateVal) ? dateVal : 0;
  const parsed = Date.parse(String(dateVal));
  return Number.isNaN(parsed) ? 0 : parsed;
};

/**
 * Sorts batches oldest-first (FIFO) by date, with purchaseId tie-breaker.
 * @param {Array<Object>} batches
 * @return {Array<Object>}
 */
export const sortBatchesFifo = (batches = []) => {
  return [...batches].sort((a, b) => {
    const diff = toMillis(a.date) - toMillis(b.date);
    if (diff !== 0) return diff;
    return String(a.purchaseId || "").localeCompare(String(b.purchaseId || ""));
  });
};

/**
 * Normalizes product.distributorPrice into a sorted FIFO array of positive-stock batches.
 * Supports legacy scalar distributorPrice numbers when product.stock > 0.
 * @param {Object} product
 * @return {Array<{date: any, price: number, purchaseId: string, stock: number}>}
 */
export const normalizeBatches = (product = {}) => {
  const raw = product?.distributorPrice;

  if (Array.isArray(raw)) {
    const valid = raw
        .filter((b) => b && Number(b.stock) > 0)
        .map((b) => ({
          date: b.date || new Date(0),
          price: Number(b.price ?? 0),
          purchaseId: String(b.purchaseId || ""),
          stock: Number(b.stock),
        }));
    return sortBatchesFifo(valid);
  }

  const legacyPrice =
    raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw)) ?
      Number(raw) :
      null;
  const legacyStock = Number(product?.stock ?? 0);

  if (legacyPrice !== null && legacyStock > 0) {
    return [{
      date: product?.updatedAt || product?.createdAt || new Date(0),
      price: legacyPrice,
      purchaseId: "LEGACY",
      stock: legacyStock,
    }];
  }

  return [];
};

/**
 * Sums remaining stock across batches.
 * @param {Array<Object>} batches
 * @return {number}
 */
export const sumBatchStock = (batches = []) =>
  batches.reduce((sum, b) => sum + Math.max(0, Number(b?.stock || 0)), 0);

/**
 * Returns the unit cost of the next FIFO batch to be sold.
 * @param {Array<Object>} batches
 * @return {number}
 */
export const getNextFifoPrice = (batches = []) => {
  const sorted = sortBatchesFifo(batches.filter((b) => Number(b?.stock) > 0));
  return sorted.length > 0 ? Number(sorted[0].price || 0) : 0;
};

/**
 * Returns the stock-weighted average cost across active batches.
 * @param {Array<Object>} batches
 * @return {number}
 */
export const getWeightedAveragePrice = (batches = []) => {
  let totalQty = 0;
  let totalCost = 0;
  for (const b of batches) {
    const qty = Math.max(0, Number(b?.stock || 0));
    if (qty > 0) {
      totalQty += qty;
      totalCost += qty * Number(b?.price || 0);
    }
  }
  return totalQty > 0 ? round2(totalCost / totalQty) : 0;
};

/**
 * Adds (or updates by purchaseId) a purchase batch and keeps FIFO order.
 * @param {Array<Object>} existingBatches
 * @param {{date: any, price: number, purchaseId: string, stock: number}} newBatch
 * @return {Array<Object>}
 */
export const addPurchaseBatch = (existingBatches = [], newBatch) => {
  const stock = Number(newBatch?.stock || 0);
  const price = Number(newBatch?.price ?? 0);
  const purchaseId = String(newBatch?.purchaseId || "");
  const date = newBatch?.date || new Date();

  const cleaned = existingBatches
      .filter((b) => b && Number(b.stock) > 0)
      .map((b) => ({
        date: b.date || new Date(0),
        price: Number(b.price ?? 0),
        purchaseId: String(b.purchaseId || ""),
        stock: Number(b.stock),
      }));

  if (stock <= 0) {
    return sortBatchesFifo(cleaned);
  }

  const idx = purchaseId ? cleaned.findIndex((b) => b.purchaseId === purchaseId) : -1;
  if (idx >= 0) {
    cleaned[idx] = {date, price, purchaseId, stock};
  } else {
    cleaned.push({date, price, purchaseId, stock});
  }

  return sortBatchesFifo(cleaned);
};

/**
 * Consumes requestedQty from batches in FIFO order (oldest first).
 * Batches that reach 0 stock are removed from remainingBatches.
 * @param {Array<Object>} batches
 * @param {number} requestedQty
 * @return {{
 *   remainingBatches: Array<Object>,
 *   totalCogs: number,
 *   effectiveUnitCost: number,
 *   consumedBatches: Array<{purchaseId: string, price: number, quantity: number, date: any}>,
 *   depletedBatches: Array<{purchaseId: string, price: number, date: any, depletedQty: number}>,
 *   unbatchedQty: number
 * }}
 */
export const consumeFifoBatches = (batches = [], requestedQty = 0) => {
  const qty = Math.max(0, Number(requestedQty || 0));
  const sorted = sortBatchesFifo(
      batches
          .filter((b) => b && Number(b.stock) > 0)
          .map((b) => ({
            date: b.date || new Date(0),
            price: Number(b.price ?? 0),
            purchaseId: String(b.purchaseId || ""),
            stock: Number(b.stock),
          })),
  );

  if (qty <= 0) {
    return {
      remainingBatches: sorted,
      totalCogs,
      effectiveUnitCost: 0,
      consumedBatches: [],
      depletedBatches: [],
      unbatchedQty: 0,
    };
  }

  let remainingToConsume = qty;
  let rawCogs = 0;
  const remainingBatches = [];
  const consumedBatches = [];
  const depletedBatches = [];

  for (const batch of sorted) {
    if (remainingToConsume <= 0) {
      remainingBatches.push(batch);
      continue;
    }

    const take = Math.min(batch.stock, remainingToConsume);
    if (take > 0) {
      rawCogs += take * batch.price;
      consumedBatches.push({
        purchaseId: batch.purchaseId,
        price: batch.price,
        quantity: take,
        date: batch.date,
      });
      remainingToConsume -= take;
    }

    const left = batch.stock - take;
    if (left > 0) {
      remainingBatches.push({
        ...batch,
        stock: left,
      });
    } else if (take > 0) {
      depletedBatches.push({
        purchaseId: batch.purchaseId,
        price: batch.price,
        date: batch.date,
        depletedQty: take,
      });
    }
  }

  const totalCogs = round2(rawCogs);
  const effectiveUnitCost = qty > 0 ? round2(totalCogs / qty) : 0;

  return {
    remainingBatches,
    totalCogs,
    effectiveUnitCost,
    consumedBatches,
    depletedBatches,
    unbatchedQty: remainingToConsume,
  };
};

/**
 * Restores previously consumed batches back into the product's batch list (e.g. on order cancel).
 * @param {Array<Object>} currentBatches
 * @param {Array<{purchaseId: string, price: number, quantity: number, date: any}>} consumedBatches
 * @return {Array<Object>}
 */
export const restoreFifoBatches = (currentBatches = [], consumedBatches = []) => {
  const result = currentBatches
      .filter((b) => b && Number(b.stock) > 0)
      .map((b) => ({
        date: b.date || new Date(0),
        price: Number(b.price ?? 0),
        purchaseId: String(b.purchaseId || ""),
        stock: Number(b.stock),
      }));

  for (const consumed of consumedBatches || []) {
    const qty = Number(consumed?.quantity || 0);
    if (qty <= 0) continue;

    const pid = String(consumed.purchaseId || "");
    const existing = pid ? result.find((b) => b.purchaseId === pid) : null;

    if (existing) {
      existing.stock += qty;
    } else {
      result.push({
        date: consumed.date || new Date(0),
        price: Number(consumed.price ?? 0),
        purchaseId: pid || "RESTORED",
        stock: qty,
      });
    }
  }

  return sortBatchesFifo(result);
};

/**
 * Consumes requestedQty prioritizing a specific transfer batch (or any TRANSFER_* batch)
 * before falling back to regular FIFO batches. Used when returning transferred stock
 * so regular vendor purchase batches remain untouched whenever possible.
 * @param {Array<Object>} batches
 * @param {number} requestedQty
 * @param {string} [preferredPurchaseId]
 * @return {{
 *   remainingBatches: Array<Object>,
 *   consumedBatches: Array<{purchaseId: string, price: number, quantity: number, date: any}>,
 *   unbatchedQty: number
 * }}
 */
export const consumeTransferBatches = (
    batches = [],
    requestedQty = 0,
    preferredPurchaseId = "",
) => {
  const qty = Math.max(0, Number(requestedQty || 0));
  const cleaned = sortBatchesFifo(
      batches
          .filter((b) => b && Number(b.stock) > 0)
          .map((b) => ({
            date: b.date || new Date(0),
            price: Number(b.price ?? 0),
            purchaseId: String(b.purchaseId || ""),
            stock: Number(b.stock),
          })),
  );

  if (qty <= 0) {
    return {
      remainingBatches: cleaned,
      consumedBatches: [],
      unbatchedQty: 0,
    };
  }

  // Order: 1) preferredPurchaseId, 2) other TRANSFER_* batches (FIFO), 3) regular batches (FIFO)
  const prioritized = [
    ...cleaned.filter((b) => preferredPurchaseId && b.purchaseId === preferredPurchaseId),
    ...cleaned.filter(
        (b) =>
          (!preferredPurchaseId || b.purchaseId !== preferredPurchaseId) &&
          b.purchaseId.startsWith("TRANSFER_"),
    ),
    ...cleaned.filter(
        (b) =>
          (!preferredPurchaseId || b.purchaseId !== preferredPurchaseId) &&
          !b.purchaseId.startsWith("TRANSFER_"),
    ),
  ];

  let remainingToConsume = qty;
  const remainingBatches = [];
  const consumedBatches = [];

  for (const batch of prioritized) {
    if (remainingToConsume <= 0) {
      remainingBatches.push(batch);
      continue;
    }

    const take = Math.min(batch.stock, remainingToConsume);
    if (take > 0) {
      consumedBatches.push({
        purchaseId: batch.purchaseId,
        price: batch.price,
        quantity: take,
        date: batch.date,
      });
      remainingToConsume -= take;
    }

    const left = batch.stock - take;
    if (left > 0) {
      remainingBatches.push({
        ...batch,
        stock: left,
      });
    }
  }

  return {
    remainingBatches: sortBatchesFifo(remainingBatches),
    consumedBatches,
    unbatchedQty: remainingToConsume,
  };
};
