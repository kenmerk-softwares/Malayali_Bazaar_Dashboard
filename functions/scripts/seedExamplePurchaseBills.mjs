/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/**
 * seedExamplePurchaseBills.mjs
 *
 * Creates 2 example purchase bills (older batch + newer batch with different
 * unit costs) covering all products in Firestore so FIFO batch deduction
 * can be tested end-to-end.
 *
 * Usage:
 *   cd functions
 *   node scripts/seedExamplePurchaseBills.mjs
 */

import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore, FieldValue, Timestamp} from "firebase-admin/firestore";
import {
  normalizeBatches,
  addPurchaseBatch,
  round2,
} from "../src/Product/distributorBatch.helper.js";
import {calculatePurchaseBillTotals} from "../src/PurchaseBill/purchaseBill.pricing.js";

if (getApps().length === 0) {
  initializeApp({
    projectId: process.env.GOOGLE_CLOUD_PROJECT || "malayali-bazaar",
  });
}

const db = getFirestore(undefined, "default");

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

async function ensureSampleVendors() {
  const existingSnap = await db.collection("vendors").limit(2).get();
  if (existingSnap.size >= 2) {
    return existingSnap.docs.slice(0, 2).map((vDoc) => {
      const vData = vDoc.data() || {};
      return {
        id: vDoc.id,
        name: vData.name || vData.companyName || "Vendor",
      };
    });
  }

  const seededVendors = [];
  for (const sample of SAMPLE_VENDORS) {
    const vRef = db.collection("vendors").doc(sample.id);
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
      console.log(`Seeded vendor: ${sample.name} (${sample.id})`);
    }
    seededVendors.push({id: sample.id, name: sample.name});
  }
  return seededVendors;
}

async function seedExamplePurchaseBills() {
  const [productsSnap, selectedVendors] = await Promise.all([
    db.collection("products").get(),
    ensureSampleVendors(),
  ]);

  if (productsSnap.empty) {
    console.log("No products found in Firestore. Nothing to seed.");
    return;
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

  // Track in-memory batches per product across both bills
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

  for (const def of batchDefinitions) {
    const billRef = db.collection("purchase_bills").doc();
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

    // Update in-memory batches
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
      createdBy: "seedExamplePurchaseBills",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await db.collection("vendors").doc(billVendor.id).update({
      totalPurchases: FieldValue.increment(totalAmount),
      balanceDue: FieldValue.increment(totalAmount),
      updatedAt: FieldValue.serverTimestamp(),
    });

    console.log(`Created ${def.billNo} (${billRef.id}) for ${billVendor.name} with ${enrichedItems.length} items, total €${totalAmount}`);
  }

  // Commit product batch & stock updates in chunks of 400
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

  console.log(`Updated ${entries.length} product(s) with 2 FIFO purchase batches each.`);
}

seedExamplePurchaseBills().catch((err) => {
  console.error("Seeding failed:", err.message || err);
  process.exit(1);
});
