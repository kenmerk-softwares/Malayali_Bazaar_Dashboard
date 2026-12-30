/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {
  addPurchaseBatch,
  consumeTransferBatches,
  getNextFifoPrice,
  normalizeBatches,
  restoreFifoBatches,
  round2,
} from "../Product/distributorBatch.helper.js";

const stockTransfersCollection = db.collection("stock_transfers");
const productsCollection = db.collection("products");

const toTransferTimestamp = (transferDate) => {
  if (!transferDate) return Timestamp.now();
  const parsed = new Date(transferDate);
  if (Number.isNaN(parsed.getTime())) return Timestamp.now();
  return Timestamp.fromDate(parsed);
};

const aggregateItemsByProduct = (items = []) => {
  const map = new Map();
  for (const item of items) {
    const pid = String(item.productId);
    const qty = Number(item.quantity || 0);
    const hasUnitCost = item.unitCost !== undefined && item.unitCost !== null && item.unitCost !== "";
    const unitCost = hasUnitCost ? Number(item.unitCost) : null;
    const prev = map.get(pid);
    if (prev) {
      const totalQty = prev.quantity + qty;
      const weightedCost =
        prev.unitCost !== null && unitCost !== null ?
          round2(((prev.quantity * prev.unitCost) + (qty * unitCost)) / totalQty) :
          (unitCost ?? prev.unitCost);
      map.set(pid, {
        productId: pid,
        quantity: totalQty,
        unitCost: weightedCost,
      });
    } else {
      map.set(pid, {
        productId: pid,
        quantity: qty,
        unitCost,
      });
    }
  }
  return map;
};

/**
 * Lists stock transfers ordered by transferDate descending.
 * @param {Object} filters
 * @return {Promise<Array<Object>>}
 */
export const listStockTransfers = async (filters = {}) => {
  let queryRef = stockTransfersCollection.orderBy("transferDate", "desc");
  if (filters.type) {
    queryRef = stockTransfersCollection
        .where("type", "==", filters.type)
        .orderBy("transferDate", "desc");
  }
  const snap = await queryRef.limit(filters.limit || 50).get();
  return snap.docs.map((doc) => ({id: doc.id, ...doc.data()}));
};

/**
 * Fetches a single stock transfer by ID.
 * @param {string} transferId
 * @return {Promise<Object|null>}
 */
export const getStockTransfer = async (transferId) => {
  const doc = await stockTransfersCollection.doc(transferId).get();
  if (!doc.exists) return null;
  return {id: doc.id, ...doc.data()};
};

/**
 * Records a stock transfer in ("transfer_in") or stock return out ("return_out")
 * inside a Firestore transaction without touching vendors, purchase_bills, orders, or analytics.
 * @param {Object} data
 * @param {Object} adminUser
 * @return {Promise<Object>}
 */
export const createStockTransfer = async (data, adminUser) => {
  const transferDateTs = toTransferTimestamp(data.transferDate);
  const transferRef = stockTransfersCollection.doc();
  const isTransferIn = data.type === "transfer_in";
  const prefix = isTransferIn ? "ST-IN" : "ST-RET";
  const qtyByProduct = aggregateItemsByProduct(data.items);

  return await db.runTransaction(async (transaction) => {
    let refTransferDoc = null;
    if (!isTransferIn && data.referenceTransferId) {
      const refDocSnap = await transaction.get(
          stockTransfersCollection.doc(data.referenceTransferId),
      );
      if (!refDocSnap.exists) {
        throw new Error("Referenced transfer-in record not found.");
      }
      refTransferDoc = refDocSnap.data() || {};
      if (refTransferDoc.type !== "transfer_in") {
        throw new Error("Referenced record must be a transfer-in entry.");
      }
    }

    const productIds = Array.from(qtyByProduct.keys());
    const productSnaps = await Promise.all(
        productIds.map((pid) => transaction.get(productsCollection.doc(pid))),
    );

    const productMap = new Map();
    for (let i = 0; i < productIds.length; i++) {
      const snap = productSnaps[i];
      if (!snap.exists) {
        throw new Error(`Product "${productIds[i]}" not found.`);
      }
      productMap.set(productIds[i], snap);
    }

    const batchTag = `TRANSFER_${transferRef.id}`;
    const preferredBatchTag =
      !isTransferIn && data.referenceTransferId ?
        `TRANSFER_${data.referenceTransferId}` :
        "";

    const consumedByProduct = {};

    for (const [productId, agg] of qtyByProduct.entries()) {
      const pSnap = productMap.get(productId);
      const pData = pSnap.data() || {};
      const currentBatches = normalizeBatches(pData);
      const currentStock = Number(pData.stock ?? 0);

      if (isTransferIn) {
        const resolvedUnitCost =
          agg.unitCost !== null ? agg.unitCost : getNextFifoPrice(currentBatches);
        agg.resolvedUnitCost = resolvedUnitCost;

        const updatedBatches = addPurchaseBatch(currentBatches, {
          date: transferDateTs,
          price: resolvedUnitCost,
          purchaseId: batchTag,
          stock: agg.quantity,
        });

        transaction.update(pSnap.ref, {
          distributorPrice: updatedBatches,
          stock: FieldValue.increment(agg.quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        if (currentStock < agg.quantity) {
          throw new Error(
              `Insufficient stock for "${pData.productName || productId}": available ${currentStock}, requested return ${agg.quantity}.`,
          );
        }

        const {remainingBatches, consumedBatches} = consumeTransferBatches(
            currentBatches,
            agg.quantity,
            preferredBatchTag,
        );
        consumedByProduct[productId] = consumedBatches;

        const weightedReturnCost =
          agg.unitCost !== null ?
            agg.unitCost :
            consumedBatches.length > 0 ?
              round2(
                  consumedBatches.reduce((s, c) => s + (c.quantity * c.price), 0) /
                    consumedBatches.reduce((s, c) => s + c.quantity, 0),
              ) :
              getNextFifoPrice(currentBatches);
        agg.resolvedUnitCost = weightedReturnCost;

        transaction.update(pSnap.ref, {
          distributorPrice: remainingBatches,
          stock: FieldValue.increment(-agg.quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const enrichedItems = data.items.map((item) => {
      const pData = productMap.get(item.productId).data() || {};
      const agg = qtyByProduct.get(item.productId);
      const unitCost =
        item.unitCost !== undefined && item.unitCost !== null && item.unitCost !== "" ?
          Number(item.unitCost) :
          Number(agg?.resolvedUnitCost ?? 0);
      const quantity = Number(item.quantity || 0);
      return {
        productId: item.productId,
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
        quantity,
        unitCost: round2(unitCost),
        lineTotal: round2(quantity * unitCost),
      };
    });

    const totalQuantity = enrichedItems.reduce((sum, i) => sum + i.quantity, 0);
    const totalValue = round2(enrichedItems.reduce((sum, i) => sum + i.lineTotal, 0));

    const transferPayload = {
      transferId: transferRef.id,
      transferNo: data.transferNo || `${prefix}-${transferRef.id.slice(0, 8).toUpperCase()}`,
      type: data.type,
      sourceStore: data.sourceStore,
      referenceTransferId: !isTransferIn && data.referenceTransferId ? data.referenceTransferId : null,
      referenceTransferNo: refTransferDoc?.transferNo || null,
      transferDate: transferDateTs,
      notes: data.notes || "",
      items: enrichedItems,
      totalQuantity,
      totalValue,
      consumedByProduct: isTransferIn ? null : consumedByProduct,
      status: "Recorded",
      createdBy: adminUser?.id || adminUser?.uid || null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    transaction.set(transferRef, transferPayload);

    return {
      id: transferRef.id,
      ...transferPayload,
    };
  });
};

/**
 * Deletes (reverts) a stock transfer record if safe to do so.
 * - transfer_in: only allowed if its TRANSFER_<id> batch is still fully unconsumed.
 * - return_out: restores the returned stock & consumed batches back to the product.
 * @param {string} transferId
 * @return {Promise<Object>}
 */
export const deleteStockTransfer = async (transferId) => {
  const transferRef = stockTransfersCollection.doc(transferId);

  return await db.runTransaction(async (transaction) => {
    const transferSnap = await transaction.get(transferRef);
    if (!transferSnap.exists) {
      throw new Error("Stock transfer record not found.");
    }
    const transferData = transferSnap.data() || {};
    const qtyByProduct = aggregateItemsByProduct(transferData.items || []);
    const productIds = Array.from(qtyByProduct.keys());

    const productSnaps = await Promise.all(
        productIds.map((pid) => transaction.get(productsCollection.doc(pid))),
    );

    if (transferData.type === "transfer_in") {
      const batchTag = `TRANSFER_${transferId}`;
      for (let i = 0; i < productIds.length; i++) {
        const pSnap = productSnaps[i];
        if (!pSnap.exists) continue;
        const pData = pSnap.data() || {};
        const agg = qtyByProduct.get(productIds[i]);
        const currentBatches = normalizeBatches(pData);
        const matchingBatch = currentBatches.find((b) => b.purchaseId === batchTag);

        if (!matchingBatch || Number(matchingBatch.stock) < agg.quantity) {
          throw new Error(
              `Cannot delete transfer-in: stock from "${pData.productName || productIds[i]}" has already been sold, returned, or adjusted.`,
          );
        }

        const remainingBatches = currentBatches.filter((b) => b.purchaseId !== batchTag);
        transaction.update(pSnap.ref, {
          distributorPrice: remainingBatches,
          stock: FieldValue.increment(-agg.quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    } else {
      const consumedByProduct = transferData.consumedByProduct || {};
      for (let i = 0; i < productIds.length; i++) {
        const pSnap = productSnaps[i];
        if (!pSnap.exists) continue;
        const pData = pSnap.data() || {};
        const agg = qtyByProduct.get(productIds[i]);
        const currentBatches = normalizeBatches(pData);
        const consumedList = Array.isArray(consumedByProduct[productIds[i]]) ?
          consumedByProduct[productIds[i]] :
          [{
            purchaseId: transferData.referenceTransferId ?
              `TRANSFER_${transferData.referenceTransferId}` :
              `TRANSFER_REVERT_${transferId}`,
            price: agg.unitCost ?? getNextFifoPrice(currentBatches),
            quantity: agg.quantity,
            date: transferData.transferDate || new Date(),
          }];

        const restoredBatches = restoreFifoBatches(currentBatches, consumedList);
        transaction.update(pSnap.ref, {
          distributorPrice: restoredBatches,
          stock: FieldValue.increment(agg.quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    transaction.delete(transferRef);
    return {id: transferId, deleted: true};
  });
};
