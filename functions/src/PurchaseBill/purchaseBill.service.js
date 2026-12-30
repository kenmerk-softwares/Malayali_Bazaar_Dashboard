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
  normalizeBatches,
  addPurchaseBatch,
  sortBatchesFifo,
  toMillis,
  round2,
} from "../Product/distributorBatch.helper.js";
import {calculatePurchaseBillTotals} from "./purchaseBill.pricing.js";

const purchaseBillsCollection = db.collection("purchase_bills");
const vendorsCollection = db.collection("vendors");
const productsCollection = db.collection("products");

const toBillTimestamp = (billDate) => {
  if (!billDate) return Timestamp.now();
  const parsed = new Date(billDate);
  if (Number.isNaN(parsed.getTime())) return Timestamp.now();
  return Timestamp.fromDate(parsed);
};

const toDateKey = (value) => {
  const ms = toMillis(value);
  if (!ms) return "";
  return new Date(ms).toISOString().slice(0, 10);
};

const aggregateItemsByProduct = (items = []) => {
  const qtyByProduct = new Map();
  for (const item of items) {
    const productId = String(item?.productId || "").trim();
    const quantity = Number(item?.quantity || 0);
    const unitCost = Number(item?.unitCost ?? 0);
    if (!productId || quantity <= 0) continue;

    const prev = qtyByProduct.get(productId);
    if (prev) {
      const totalQty = prev.quantity + quantity;
      const weightedCost = ((prev.quantity * prev.unitCost) + (quantity * unitCost)) / totalQty;
      qtyByProduct.set(productId, {
        productId,
        quantity: totalQty,
        unitCost: weightedCost,
      });
    } else {
      qtyByProduct.set(productId, {
        productId,
        quantity,
        unitCost,
      });
    }
  }
  return qtyByProduct;
};

export const listPurchaseBills = async ({vendorId, limit = 50} = {}) => {
  let q = purchaseBillsCollection;
  if (vendorId) {
    q = q.where("vendorId", "==", String(vendorId));
  }
  const snap = await q.limit(Number(limit) || 50).get();
  return snap.docs.map((doc) => ({id: doc.id, ...doc.data()}));
};

export const getPurchaseBill = async (billId) => {
  const doc = await purchaseBillsCollection.doc(billId).get();
  if (!doc.exists) return null;
  return {id: doc.id, ...doc.data()};
};

/**
 * Records a purchase bill and appends FIFO cost batches to each product
 * without overwriting existing batches or selling prices (mrp/offerPrice).
 * @param {Object} data
 * @param {Object} adminUser
 * @return {Promise<Object>}
 */
export const createPurchaseBill = async (data, adminUser) => {
  const {items: pricedItems, totalAmount} = calculatePurchaseBillTotals(data.items);
  const billDateTs = toBillTimestamp(data.billDate);
  const billRef = purchaseBillsCollection.doc();
  const vendorRef = vendorsCollection.doc(data.vendorId);

  // Aggregate quantities if the same productId appears multiple times in one bill
  const qtyByProduct = aggregateItemsByProduct(pricedItems);

  return await db.runTransaction(async (transaction) => {
    const vendorSnap = await transaction.get(vendorRef);
    if (!vendorSnap.exists) {
      throw new Error("Vendor not found.");
    }
    const vendorData = vendorSnap.data() || {};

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

    const enrichedItems = pricedItems.map((item) => {
      const pData = productMap.get(item.productId).data() || {};
      return {
        ...item,
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
      };
    });

    const billPayload = {
      billId: billRef.id,
      billNo: data.billNo || `PB-${billRef.id.slice(0, 8).toUpperCase()}`,
      vendorId: data.vendorId,
      vendorName: vendorData.name || vendorData.companyName || "",
      billDate: billDateTs,
      notes: data.notes || "",
      items: enrichedItems,
      totalAmount,
      grandTotal: totalAmount,
      status: "Recorded",
      createdBy: adminUser?.id || adminUser?.uid || null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    for (const [productId, agg] of qtyByProduct.entries()) {
      const pSnap = productMap.get(productId);
      const pData = pSnap.data() || {};
      const currentBatches = normalizeBatches(pData);
      const updatedBatches = addPurchaseBatch(currentBatches, {
        date: billDateTs,
        price: agg.unitCost,
        purchaseId: billRef.id,
        stock: agg.quantity,
      });

      transaction.update(pSnap.ref, {
        distributorPrice: updatedBatches,
        stock: FieldValue.increment(agg.quantity),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    transaction.update(vendorRef, {
      totalPurchases: FieldValue.increment(totalAmount),
      balanceDue: FieldValue.increment(totalAmount),
      updatedAt: FieldValue.serverTimestamp(),
    });

    transaction.set(billRef, billPayload);

    return {
      id: billRef.id,
      ...billPayload,
    };
  });
};

/**
 * Updates a purchase bill while preserving FIFO batch integrity and vendor balances.
 * Consumed lines lock unitCost, item removal, vendorId, and billDate, and disallow
 * reducing quantity below already-consumed units.
 * @param {Object} data
 * @param {Object} adminUser
 * @return {Promise<Object>}
 */
export const updatePurchaseBill = async (data, adminUser) => {
  const {billId} = data;
  const {items: pricedItems, totalAmount} = calculatePurchaseBillTotals(data.items);
  const newQtyByProduct = aggregateItemsByProduct(pricedItems);
  const billRef = purchaseBillsCollection.doc(billId);
  const newVendorRef = vendorsCollection.doc(data.vendorId);

  const result = await db.runTransaction(async (transaction) => {
    const billSnap = await transaction.get(billRef);
    if (!billSnap.exists) {
      throw new Error("Purchase bill not found.");
    }

    const oldBillData = billSnap.data() || {};
    const oldQtyByProduct = aggregateItemsByProduct(oldBillData.items || []);
    const oldVendorId = String(oldBillData.vendorId || "");
    const newVendorId = String(data.vendorId || "");
    const oldVendorRef = oldVendorId ? vendorsCollection.doc(oldVendorId) : null;

    const [newVendorSnap, oldVendorSnap] = await Promise.all([
      transaction.get(newVendorRef),
      oldVendorRef && oldVendorId !== newVendorId ? transaction.get(oldVendorRef) : Promise.resolve(null),
    ]);

    if (!newVendorSnap.exists) {
      throw new Error("Vendor not found.");
    }
    const newVendorData = newVendorSnap.data() || {};

    const allProductIds = Array.from(new Set([
      ...oldQtyByProduct.keys(),
      ...newQtyByProduct.keys(),
    ]));

    const productSnaps = await Promise.all(
        allProductIds.map((pid) => transaction.get(productsCollection.doc(pid))),
    );
    const productMap = new Map();
    for (let i = 0; i < allProductIds.length; i++) {
      const pid = allProductIds[i];
      const snap = productSnaps[i];
      if (newQtyByProduct.has(pid) && !snap.exists) {
        throw new Error(`Product "${pid}" not found.`);
      }
      if (snap.exists) {
        productMap.set(pid, snap);
      }
    }

    const oldDateSource = oldBillData.billDate || oldBillData.createdAt;
    const oldDateKey = toDateKey(oldDateSource);
    const requestedDateTs = data.billDate ? toBillTimestamp(data.billDate) : null;
    const requestedDateKey = requestedDateTs ? toDateKey(requestedDateTs) : oldDateKey;
    const dateChanged = Boolean(data.billDate && requestedDateKey && requestedDateKey !== oldDateKey);
    const nextBillDateTs = dateChanged ? requestedDateTs : (oldDateSource || Timestamp.now());

    // First pass: validate FIFO consumption rules before mutating any document
    let anyConsumed = false;
    const productUpdates = [];

    for (const pid of allProductIds) {
      const pSnap = productMap.get(pid);
      if (!pSnap) continue;
      const pData = pSnap.data() || {};
      const productName = pData.productName || pid;
      const batches = normalizeBatches(pData);
      const oldAgg = oldQtyByProduct.get(pid);
      const newAgg = newQtyByProduct.get(pid);

      const oldQty = oldAgg ? Number(oldAgg.quantity || 0) : 0;
      const oldCost = oldAgg ? Number(oldAgg.unitCost || 0) : 0;
      const newQty = newAgg ? Number(newAgg.quantity || 0) : 0;
      const newCost = newAgg ? Number(newAgg.unitCost || 0) : 0;

      const targetBatch = batches.find((b) => b.purchaseId === billId);
      const remainingBatchStock = targetBatch ? Number(targetBatch.stock || 0) : 0;
      const consumedQty = oldQty > 0 ? Math.max(0, round2(oldQty - remainingBatchStock)) : 0;
      const isConsumed = consumedQty > 0;
      if (isConsumed) anyConsumed = true;

      if (isConsumed) {
        if (newQty <= 0) {
          throw new Error(
              `Cannot remove "${productName}": ${consumedQty} unit(s) from this bill have already been sold or adjusted.`,
          );
        }
        if (newQty < consumedQty) {
          throw new Error(
              `Cannot reduce quantity of "${productName}" below ${consumedQty} (already sold or adjusted).`,
          );
        }
        if (round2(newCost) !== round2(oldCost)) {
          throw new Error(
              `Cannot change unit cost of "${productName}" because ${consumedQty} unit(s) from this bill have already been sold.`,
          );
        }
      }

      const stockDelta = round2(newQty - oldQty);
      const newRemainingBatchStock = round2(newQty - consumedQty);
      const withoutBillBatch = batches.filter((b) => b.purchaseId !== billId);
      const updatedBatches = newRemainingBatchStock > 0 ?
        addPurchaseBatch(withoutBillBatch, {
          date: nextBillDateTs,
          price: newCost,
          purchaseId: billId,
          stock: newRemainingBatchStock,
        }) :
        sortBatchesFifo(withoutBillBatch);

      productUpdates.push({
        ref: pSnap.ref,
        stockDelta,
        updatedBatches,
      });
    }

    if (anyConsumed && oldVendorId && newVendorId !== oldVendorId) {
      throw new Error("Cannot change vendor because stock from this bill has already been sold.");
    }
    if (anyConsumed && dateChanged) {
      throw new Error("Cannot change bill date because stock from this bill has already been sold.");
    }

    for (const upd of productUpdates) {
      const payload = {
        distributorPrice: upd.updatedBatches,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (upd.stockDelta !== 0) {
        payload.stock = FieldValue.increment(upd.stockDelta);
      }
      transaction.update(upd.ref, payload);
    }

    const oldTotal = Number(oldBillData.totalAmount ?? oldBillData.grandTotal ?? 0);
    if (oldVendorId === newVendorId) {
      const totalDelta = round2(totalAmount - oldTotal);
      if (totalDelta !== 0) {
        transaction.update(newVendorRef, {
          totalPurchases: FieldValue.increment(totalDelta),
          balanceDue: FieldValue.increment(totalDelta),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    } else {
      if (oldVendorSnap?.exists) {
        transaction.update(oldVendorRef, {
          totalPurchases: FieldValue.increment(-oldTotal),
          balanceDue: FieldValue.increment(-oldTotal),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      transaction.update(newVendorRef, {
        totalPurchases: FieldValue.increment(totalAmount),
        balanceDue: FieldValue.increment(totalAmount),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const enrichedItems = pricedItems.map((item) => {
      const pData = productMap.get(item.productId)?.data() || {};
      return {
        ...item,
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
      };
    });

    const nextBillNo = String(data.billNo || "").trim() || oldBillData.billNo || `PB-${billId.slice(0, 8).toUpperCase()}`;
    const updatePayload = {
      billNo: nextBillNo,
      vendorId: newVendorId,
      vendorName: newVendorData.name || newVendorData.companyName || "",
      billDate: nextBillDateTs,
      notes: data.notes !== undefined ? String(data.notes || "") : (oldBillData.notes || ""),
      items: enrichedItems,
      totalAmount,
      grandTotal: totalAmount,
      updatedBy: adminUser?.id || adminUser?.uid || null,
      updatedAt: FieldValue.serverTimestamp(),
    };

    transaction.update(billRef, updatePayload);

    return {
      id: billId,
      ...oldBillData,
      ...updatePayload,
    };
  });

  // Best-effort sync of denormalized bill metadata on batch_stock_outs
  try {
    const stockOutsSnap = await db.collection("batch_stock_outs")
        .where("purchaseId", "==", billId)
        .get();
    if (!stockOutsSnap.empty) {
      const batch = db.batch();
      stockOutsSnap.docs.forEach((docSnap) => {
        const rec = docSnap.data() || {};
        const agg = newQtyByProduct.get(String(rec.productId || ""));
        batch.set(docSnap.ref, {
          billNo: result.billNo,
          vendorId: result.vendorId,
          vendorName: result.vendorName,
          billDate: result.billDate,
          ...(agg ? {purchasedQty: agg.quantity} : {}),
        }, {merge: true});
      });
      await batch.commit();
    }
  } catch (syncErr) {
    console.warn("Non-fatal: failed to sync batch_stock_outs on bill update:", syncErr?.message || syncErr);
  }

  return result;
};

/**
 * Deletes a purchase bill only if all of its batch stock is still unconsumed.
 * @param {string} billId
 * @return {Promise<Object>}
 */
export const deletePurchaseBill = async (billId) => {
  const billRef = purchaseBillsCollection.doc(billId);

  return await db.runTransaction(async (transaction) => {
    const billSnap = await transaction.get(billRef);
    if (!billSnap.exists) {
      throw new Error("Purchase bill not found.");
    }

    const billData = billSnap.data() || {};
    const vendorRef = vendorsCollection.doc(billData.vendorId);
    const vendorSnap = await transaction.get(vendorRef);

    const qtyByProduct = new Map();
    for (const item of billData.items || []) {
      const pid = String(item.productId || "");
      if (!pid) continue;
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(item.quantity || 0));
    }

    const productIds = Array.from(qtyByProduct.keys());
    const productSnaps = await Promise.all(
        productIds.map((pid) => transaction.get(productsCollection.doc(pid))),
    );

    for (let i = 0; i < productIds.length; i++) {
      const pSnap = productSnaps[i];
      if (!pSnap.exists) continue;
      const pid = productIds[i];
      const billedQty = qtyByProduct.get(pid);
      const pData = pSnap.data() || {};
      const batches = normalizeBatches(pData);
      const targetBatch = batches.find((b) => b.purchaseId === billId);

      if (!targetBatch || targetBatch.stock < billedQty) {
        throw new Error(
            `Cannot delete purchase bill: stock from product "${pData.productName || pid}" has already been sold or adjusted.`,
        );
      }

      const remainingBatches = batches.filter((b) => b.purchaseId !== billId);
      transaction.update(pSnap.ref, {
        distributorPrice: remainingBatches,
        stock: FieldValue.increment(-billedQty),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (vendorSnap.exists) {
      const billTotal = Number(billData.totalAmount || billData.grandTotal || 0);
      transaction.update(vendorRef, {
        totalPurchases: FieldValue.increment(-billTotal),
        balanceDue: FieldValue.increment(-billTotal),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    transaction.delete(billRef);

    return {id: billId, deleted: true};
  });
};

const SAMPLE_VENDORS = [
  {
    id: "sample-vendor-malabar-foods",
    name: "Malabar Foods GmbH",
    companyName: "Malabar Foods Wholesale GmbH",
    phone: "+49 30 90182011",
    email: "orders@malabarfoods.de",
    address: "Industriestraße 42",
    city: "Berlin",
    postalCode: "10115",
    country: "Germany",
    taxId: "DE298451209",
    paymentTerms: "Net 15",
    notes: "Sample primary dry goods & staples distributor",
  },
  {
    id: "sample-vendor-kochi-spices",
    name: "Kochi Spice Imports",
    companyName: "Kochi Spice & Fresh Imports GmbH",
    phone: "+49 40 88219400",
    email: "billing@kochispices.de",
    address: "Hafenstraße 18",
    city: "Hamburg",
    postalCode: "20457",
    country: "Germany",
    taxId: "DE314772810",
    paymentTerms: "Net 30",
    notes: "Sample spices, snacks & specialty distributor",
  },
];

const ensureSampleVendors = async () => {
  const existingSnap = await vendorsCollection.limit(2).get();
  if (existingSnap.size >= 2) {
    return existingSnap.docs.slice(0, 2).map((vDoc) => {
      const vData = vDoc.data() || {};
      return {
        id: vDoc.id,
        name: vData.name || vData.companyName || "Vendor",
      };
    });
  }

  const seeded = [];
  for (const sample of SAMPLE_VENDORS) {
    const vRef = vendorsCollection.doc(sample.id);
    const vSnap = await vRef.get();
    if (!vSnap.exists) {
      await vRef.set({
        vendorId: sample.id,
        name: sample.name,
        companyName: sample.companyName,
        phone: sample.phone,
        email: sample.email,
        address: sample.address,
        city: sample.city,
        postalCode: sample.postalCode,
        country: sample.country,
        taxId: sample.taxId,
        paymentTerms: sample.paymentTerms,
        notes: sample.notes,
        openingBalance: 0,
        totalPurchases: 0,
        totalPaid: 0,
        balanceDue: 0,
        isActive: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    seeded.push({id: sample.id, name: sample.name});
  }
  return seeded;
};

/**
 * Seeds 2 example purchase bills (older + newer FIFO batches) for all products.
 * @param {Object} adminUser
 * @return {Promise<Object>}
 */
export const seedExamplePurchaseBills = async (adminUser) => {
  const [productsSnap, selectedVendors] = await Promise.all([
    productsCollection.get(),
    ensureSampleVendors(),
  ]);

  if (productsSnap.empty) {
    return {productsUpdated: 0, billsCreated: 0};
  }

  const now = Date.now();
  const batchDefinitions = [
    {
      billNo: `PB-SAMPLE-OLD-${String(now).slice(-4)}`,
      billDate: Timestamp.fromMillis(now - 2 * 24 * 60 * 60 * 1000),
      qty: 5,
      costMultiplier: 0.65,
      notes: "Sample older purchase batch (FIFO #1)",
      vendor: selectedVendors[0],
    },
    {
      billNo: `PB-SAMPLE-NEW-${String(now).slice(-4)}`,
      billDate: Timestamp.fromMillis(now - 1 * 60 * 60 * 1000),
      qty: 10,
      costMultiplier: 0.6,
      notes: "Sample newer purchase batch (FIFO #2)",
      vendor: selectedVendors[1] || selectedVendors[0],
    },
  ];

  const productState = new Map();
  for (const pDoc of productsSnap.docs) {
    const pData = pDoc.data() || {};
    productState.set(pDoc.id, {
      ref: pDoc.ref,
      data: pData,
      batches: normalizeBatches(pData),
      addedStock: 0,
    });
  }

  const createdBillIds = [];
  for (const def of batchDefinitions) {
    const billRef = purchaseBillsCollection.doc();
    const rawItems = [];

    for (const [productId, state] of productState.entries()) {
      const pData = state.data;
      const basePrice = Number(pData.offerPrice || pData.mrp || 10);
      const unitCost = round2(Math.max(0.5, basePrice * def.costMultiplier));
      rawItems.push({
        productId,
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
        quantity: def.qty,
        unitCost,
      });
    }

    const {items: pricedItems, totalAmount} = calculatePurchaseBillTotals(rawItems);
    const enrichedItems = pricedItems.map((it, idx) => ({
      ...it,
      productName: rawItems[idx].productName,
      sku: rawItems[idx].sku,
    }));

    for (const item of enrichedItems) {
      const state = productState.get(item.productId);
      state.batches = addPurchaseBatch(state.batches, {
        date: def.billDate,
        price: item.unitCost,
        purchaseId: billRef.id,
        stock: item.quantity,
      });
      state.addedStock += item.quantity;
    }

    const billVendor = def.vendor;
    await billRef.set({
      billId: billRef.id,
      billNo: def.billNo,
      vendorId: billVendor.id,
      vendorName: billVendor.name,
      billDate: def.billDate,
      notes: def.notes,
      items: enrichedItems,
      totalAmount,
      grandTotal: totalAmount,
      status: "Recorded",
      createdBy: adminUser?.id || adminUser?.uid || null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    createdBillIds.push(billRef.id);

    await vendorsCollection.doc(billVendor.id).update({
      totalPurchases: FieldValue.increment(totalAmount),
      balanceDue: FieldValue.increment(totalAmount),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  const entries = Array.from(productState.values());
  for (let i = 0; i < entries.length; i += 400) {
    const batch = db.batch();
    for (const state of entries.slice(i, i + 400)) {
      batch.update(state.ref, {
        distributorPrice: state.batches,
        stock: FieldValue.increment(state.addedStock),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return {
    productsUpdated: entries.length,
    billsCreated: createdBillIds.length,
    billIds: createdBillIds,
  };
};
