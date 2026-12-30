/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/**
 * migrateDistributorBatches.mjs
 *
 * One-time idempotent migration: converts scalar `products.distributorPrice`
 * into the FIFO batch array format:
 *   [{ date: Timestamp, price: number, 
 * purchaseId: "INITIAL_MIGRATION", stock: number }]
 *
 * Usage:
 *   cd functions
 *   node scripts/migrateDistributorBatches.mjs
 */

import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore, FieldValue, Timestamp} from "firebase-admin/firestore";

if (getApps().length === 0) {
  initializeApp({
    projectId: process.env.GOOGLE_CLOUD_PROJECT || "malayali-bazaar",
  });
}

const db = getFirestore(undefined, "default");

async function migrate() {
  console.log("Fetching products from Firestore...");
  const snap = await db.collection("products").get();
  console.log(`Found ${snap.size} product(s).`);

  const ops = [];
  let skipped = 0;

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    if (Array.isArray(data.distributorPrice)) {
      skipped++;
      continue;
    }

    const rawPrice = data.distributorPrice;
    const hasPrice =
      rawPrice !== null &&
      rawPrice !== undefined &&
      rawPrice !== "" &&
      Number.isFinite(Number(rawPrice));
    const stock = Math.max(0, Number(data.stock ?? 0));

    const batches = hasPrice && stock > 0 ? [{
      date: data.updatedAt || data.createdAt || Timestamp.now(),
      price: Number(rawPrice),
      purchaseId: "INITIAL_MIGRATION",
      stock,
    }] : [];

    ops.push({ref: docSnap.ref, batches});
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + CHUNK_SIZE)) {
      batch.set(op.ref, {
        distributorPrice: op.batches,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    }
    await batch.commit();
  }

  console.log(`Migration complete. Migrated: ${ops.length}, Skipped (already array): ${skipped}`);
}

migrate().catch((err) => {
  console.error("Migration failed:", err.message || err);
  process.exit(1);
});
