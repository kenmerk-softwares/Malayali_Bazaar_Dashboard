/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {requireActiveAdmin, fail} from "../../shared/utils.js";
import {logInfo, logError} from "../../shared/logger.js";
import {
  normalizeBatches,
  getNextFifoPrice,
  getWeightedAveragePrice,
  toMillis,
  round2,
} from "../Product/distributorBatch.helper.js";

const getDateStrings = (timestamp) => {
  let date;
  if (timestamp && typeof timestamp.toDate === "function") {
    date = timestamp.toDate();
  } else if (timestamp && typeof timestamp._seconds === "number") {
    date = new Date(timestamp._seconds * 1000);
  } else if (timestamp && typeof timestamp.seconds === "number") {
    date = new Date(timestamp.seconds * 1000);
  } else if (timestamp) {
    date = new Date(timestamp);
  } else {
    date = new Date();
  }
  if (Number.isNaN(date.getTime())) date = new Date();

  const dateStr = date.toISOString().slice(0, 10);
  const monthStr = dateStr.slice(0, 7);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayOfWeek = days[date.getUTCDay()];
  return {dateStr, monthStr, dayOfWeek};
};

const isDeliveredStatus = (order) => {
  if (!order || typeof order !== "object") return false;
  const status = String(order.status || "").trim().toLowerCase();
  return status === "delivered" || status === "completed";
};

const commitChunkedWrites = async (operations) => {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const batch = db.batch();
    for (const op of operations.slice(i, i + CHUNK_SIZE)) {
      if (op.type === "delete") {
        batch.delete(op.ref);
      } else if (op.type === "set") {
        batch.set(op.ref, op.data, op.options || {});
      }
    }
    await batch.commit();
  }
};

/**
 * One-time idempotent migration: converts scalar products.distributorPrice
 * into FIFO batch array [{ date, price, purchaseId: "INITIAL_MIGRATION", stock }].
 */
export const migrateProductDistributorBatches = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);
    const snap = await db.collection("products").get();
    const ops = [];
    let migratedCount = 0;
    let skippedCount = 0;

    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      if (Array.isArray(data.distributorPrice)) {
        skippedCount++;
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

      ops.push({
        type: "set",
        ref: docSnap.ref,
        data: {
          distributorPrice: batches,
          updatedAt: FieldValue.serverTimestamp(),
        },
        options: {merge: true},
      });
      migratedCount++;
    }

    await commitChunkedWrites(ops);
    logInfo(`Product distributorPrice migration completed: migrated=${migratedCount}, skipped=${skippedCount}`);
    return {
      success: true,
      message: "Product distributorPrice migration completed.",
      data: {migratedCount, skippedCount, totalProducts: snap.size},
    };
  } catch (error) {
    logError("migrateProductDistributorBatches failed:", {error: error.message});
    return fail(error, "Failed to migrate products.");
  }
});

/**
 * Recalculates current analytics (overview, daily/monthly time series,
 * product analytics, and user ledgers) from existing orders, products, and users.
 */
export const recalculateAnalytics = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const [
      ordersSnap,
      productsSnap,
      usersSnap,
      vendorsSnap,
      billsSnap,
      existingTsSnap,
      existingProdAnalyticsSnap,
      existingVendorAnalyticsSnap,
      existingBillAnalyticsSnap,
    ] = await Promise.all([
      db.collection("orders").get(),
      db.collection("products").get(),
      db.collection("users").get(),
      db.collection("vendors").get(),
      db.collection("purchase_bills").get(),
      db.collection("analytics_time_series").get(),
      db.collection("analytics_products").get(),
      db.collection("analytics_vendors").get(),
      db.collection("analytics_purchase_bills").get(),
    ]);

    // Build fallback cost map & inventory valuation from current products
    const productFallbackCost = new Map();
    const productInventoryMap = new Map();
    let totalProducts = 0;
    let lowStockCount = 0;
    let inventoryCostValue = 0;
    let inventoryRetailValue = 0;
    const nowMs = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const agingBuckets = {
      days0to30: 0,
      days31to60: 0,
      days61to90: 0,
      days90plus: 0,
    };

    for (const pDoc of productsSnap.docs) {
      totalProducts++;
      const pData = pDoc.data() || {};
      const stock = Number(pData.stock ?? pData.productStock ?? 0);
      const threshold = Number(pData.threshold ?? pData.lowStockThreshold ?? 10);
      if (stock <= threshold) lowStockCount++;

      const batches = normalizeBatches(pData);
      const nextFifoCost = getNextFifoPrice(batches);
      const weightedAvgCost = getWeightedAveragePrice(batches);
      const sellingPrice = Number(pData.offerPrice) > 0 ? Number(pData.offerPrice) : Number(pData.mrp || 0);
      const pCostVal = round2(batches.reduce((sum, b) => sum + (b.stock * b.price), 0));
      const pRetailVal = round2(Math.max(0, stock) * sellingPrice);

      inventoryCostValue = round2(inventoryCostValue + pCostVal);
      inventoryRetailValue = round2(inventoryRetailValue + pRetailVal);

      for (const b of batches) {
        const bVal = round2(b.stock * b.price);
        const ageDays = Math.max(0, (nowMs - toMillis(b.date)) / DAY_MS);
        if (ageDays <= 30) agingBuckets.days0to30 = round2(agingBuckets.days0to30 + bVal);
        else if (ageDays <= 60) agingBuckets.days31to60 = round2(agingBuckets.days31to60 + bVal);
        else if (ageDays <= 90) agingBuckets.days61to90 = round2(agingBuckets.days61to90 + bVal);
        else agingBuckets.days90plus = round2(agingBuckets.days90plus + bVal);
      }

      productFallbackCost.set(pDoc.id, nextFifoCost);
      productInventoryMap.set(pDoc.id, {
        name: pData.productName || "Product",
        productName: pData.productName || "Product",
        sku: pData.productSKU || "",
        unit: pData.unit || "",
        image: pData.thumbnail || "",
        thumbnail: pData.thumbnail || "",
        currentStock: stock,
        nextFifoCost,
        weightedAvgCost,
        inventoryCostValue: pCostVal,
        batchCount: batches.length,
        sellingPrice,
        oldestBatchMs: batches.length > 0 ? toMillis(batches[0].date) : 0,
      });
    }

    const vendorAnalyticsMap = new Map();
    let totalVendorPayables = 0;
    let totalVendorPaid = 0;
    for (const vDoc of vendorsSnap.docs) {
      const vData = vDoc.data() || {};
      const balanceDue = Number(vData.balanceDue || 0);
      const totalPaid = Number(vData.totalPaid || 0);
      totalVendorPayables = round2(totalVendorPayables + balanceDue);
      totalVendorPaid = round2(totalVendorPaid + totalPaid);
      vendorAnalyticsMap.set(vDoc.id, {
        vendorId: vDoc.id,
        name: vData.name || vData.companyName || "Vendor",
        companyName: vData.companyName || "",
        isActive: vData.isActive !== undefined ? Boolean(vData.isActive) : true,
        totalPurchases: Number(vData.totalPurchases || 0),
        totalPaid,
        balanceDue,
        billCount: 0,
        unitsSold: 0,
        realizedRevenue: 0,
        realizedCogs: 0,
        realizedProfit: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const billAnalyticsMap = new Map();
    let totalPurchaseSpend = 0;
    for (const bDoc of billsSnap.docs) {
      const bData = bDoc.data() || {};
      const totalAmt = Number(bData.totalAmount ?? bData.grandTotal ?? 0);
      const vendorId = String(bData.vendorId || "").trim();
      const purchasedUnits = (bData.items || []).reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      totalPurchaseSpend = round2(totalPurchaseSpend + totalAmt);

      billAnalyticsMap.set(bDoc.id, {
        billId: bDoc.id,
        billNo: bData.billNo || "",
        vendorId,
        vendorName: bData.vendorName || "",
        billDate: bData.billDate || bData.createdAt || null,
        totalAmount: totalAmt,
        purchasedUnits,
        unitsSold: 0,
        realizedRevenue: 0,
        realizedCogs: 0,
        realizedProfit: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (vendorId && vendorAnalyticsMap.has(vendorId)) {
        vendorAnalyticsMap.get(vendorId).billCount += 1;
      }
    }

    const overview = {
      totalRevenue: 0,
      totalProfit: 0,
      netProfit: 0,
      productGrossProfit: 0,
      totalOrders: 0,
      itemsSold: 0,
      grossSubtotal: 0,
      taxCollected: 0,
      deliveryCharges: 0,
      discounts: 0,
      coinDiscounts: 0,
      coinsRedeemed: 0,
      coinsEarned: 0,
      ordersWithCoins: 0,
      ordersWithPromo: 0,
      costOfGoods: 0,
      totalReceivables: 0,
      totalPaid: 0,
      evaluatedOrders: 0,
      paidOrders: 0,
      pendingPaymentOrders: 0,
      totalProducts,
      lowStockCount,
      inventoryCostValue,
      inventoryRetailValue,
      agingBuckets,
      totalPurchaseSpend,
      totalPurchaseBills: billsSnap.size,
      totalVendors: vendorsSnap.size,
      totalVendorPayables,
      totalVendorPaid,
      totalUsers: usersSnap.size,
      updatedAt: FieldValue.serverTimestamp(),
    };

    const dailyMap = new Map();
    const monthlyMap = new Map();
    const productAnalyticsMap = new Map();
    const ledgerMap = new Map();

    for (const orderDoc of ordersSnap.docs) {
      const order = orderDoc.data() || {};
      if (!isDeliveredStatus(order)) continue;

      const items = Array.isArray(order.items) ? order.items : [];
      const revenue = Number(order.totalAmount ?? order.total ?? 0);
      const grossSubtotal = Number(order.grossSubtotal ?? order.subtotal ?? revenue);
      const tax = Number(order.taxCollected ?? order.tax ?? 0);
      const delivery = Number(order.deliveryCharge ?? order.shipping ?? 0);
      const discount = Number(order.discount ?? 0);
      const coinDiscount = Number(order.coinDiscountAmount ?? 0);
      const coinsRedeemed = Number(order.coinsRedeemed ?? 0);
      const coinsEarned = Number(order.coinsEarned ?? 0);
      const hasCoins = coinsRedeemed > 0 ? 1 : 0;
      const hasPromo = (discount > 0 || Boolean(order.promoCode || order.promoCodeId)) ? 1 : 0;

      // Compute authoritative COGS from items (FIFO itemCogs -> item.distributorPrice -> product fallback)
      let computedOrderCogs = 0;
      let totalUnits = 0;

      for (const item of items) {
        const productId = String(item.productId || item.id || "");
        const qty = Number(item.quantity || item.qty || 0);
        totalUnits += qty;

        const itemPrice = Number(item.price || 0);
        const itemRevenue = Number(item.total ?? (itemPrice * qty));
        const fallbackUnitCost = productFallbackCost.get(productId) ?? 0;
        const unitCost = item.distributorPrice !== undefined && item.distributorPrice !== null ?
          Number(item.distributorPrice) :
          fallbackUnitCost;
        const itemCogs = round2(
            item.itemCogs !== undefined && item.itemCogs !== null ?
              Number(item.itemCogs) :
              (unitCost * qty),
        );
        const itemProfit = round2(itemRevenue - itemCogs);
        computedOrderCogs = round2(computedOrderCogs + itemCogs);

        if (productId) {
          const invMeta = productInventoryMap.get(productId) || {};
          const prev = productAnalyticsMap.get(productId) || {
            name: item.productName || item.name || invMeta.name || "Product",
            productName: item.productName || item.name || invMeta.productName || "Product",
            sku: item.sku || invMeta.sku || "",
            unit: item.unit || invMeta.unit || "",
            image: item.thumbnail || item.image || invMeta.image || "",
            thumbnail: item.thumbnail || item.image || invMeta.thumbnail || "",
            currentStock: invMeta.currentStock ?? 0,
            nextFifoCost: invMeta.nextFifoCost ?? 0,
            weightedAvgCost: invMeta.weightedAvgCost ?? 0,
            inventoryCostValue: invMeta.inventoryCostValue ?? 0,
            batchCount: invMeta.batchCount ?? 0,
            sellingPrice: invMeta.sellingPrice ?? 0,
            oldestBatchMs: invMeta.oldestBatchMs ?? 0,
            quantity: 0,
            revenue: 0,
            costOfGoods: 0,
            profit: 0,
            lastSoldAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          prev.quantity += qty;
          prev.revenue = round2(prev.revenue + itemRevenue);
          prev.costOfGoods = round2(prev.costOfGoods + itemCogs);
          prev.profit = round2(prev.profit + itemProfit);
          productAnalyticsMap.set(productId, prev);
        }

        overview.productGrossProfit = round2(overview.productGrossProfit + itemProfit);

        // Attribute FIFO batch consumption to purchase bills & vendors
        const costBatches = Array.isArray(item.costBatches) ? item.costBatches : [];
        if (qty > 0 && costBatches.length > 0) {
          for (const cb of costBatches) {
            const purchaseId = String(cb?.purchaseId || "").trim();
            const batchQty = Number(cb?.quantity || 0);
            if (!purchaseId || purchaseId === "INITIAL_MIGRATION" || purchaseId === "LEGACY" || batchQty <= 0) {
              continue;
            }
            const batchCogs = round2(batchQty * Number(cb?.price || 0));
            const batchRev = round2(itemRevenue * (batchQty / qty));
            const batchProfit = round2(batchRev - batchCogs);

            const bEntry = billAnalyticsMap.get(purchaseId);
            if (bEntry) {
              bEntry.unitsSold += batchQty;
              bEntry.realizedRevenue = round2(bEntry.realizedRevenue + batchRev);
              bEntry.realizedCogs = round2(bEntry.realizedCogs + batchCogs);
              bEntry.realizedProfit = round2(bEntry.realizedProfit + batchProfit);

              const vEntry = bEntry.vendorId ? vendorAnalyticsMap.get(bEntry.vendorId) : null;
              if (vEntry) {
                vEntry.unitsSold += batchQty;
                vEntry.realizedRevenue = round2(vEntry.realizedRevenue + batchRev);
                vEntry.realizedCogs = round2(vEntry.realizedCogs + batchCogs);
                vEntry.realizedProfit = round2(vEntry.realizedProfit + batchProfit);
              }
            }
          }
        }
      }

      const cogs = Number(order.costOfGoods ?? computedOrderCogs);
      const profit = Number(order.netProfit ?? round2(revenue - cogs));
      const units = Number(order.totalItems ?? totalUnits);

      const isPaid = String(order.paymentStatus || "").toLowerCase() === "paid";
      const paidAmount = Number(order.paidAmount ?? (isPaid ? revenue : 0));
      const unpaidAmount = Math.max(0, round2(revenue - paidAmount));

      overview.totalRevenue = round2(overview.totalRevenue + revenue);
      overview.totalProfit = round2(overview.totalProfit + profit);
      overview.netProfit = round2(overview.netProfit + profit);
      overview.totalOrders += 1;
      overview.itemsSold += units;
      overview.grossSubtotal = round2(overview.grossSubtotal + grossSubtotal);
      overview.taxCollected = round2(overview.taxCollected + tax);
      overview.deliveryCharges = round2(overview.deliveryCharges + delivery);
      overview.discounts = round2(overview.discounts + discount);
      overview.coinDiscounts = round2(overview.coinDiscounts + coinDiscount);
      overview.coinsRedeemed += coinsRedeemed;
      overview.coinsEarned += coinsEarned;
      overview.ordersWithCoins += hasCoins;
      overview.ordersWithPromo += hasPromo;
      overview.costOfGoods = round2(overview.costOfGoods + cogs);
      overview.totalReceivables = round2(overview.totalReceivables + unpaidAmount);
      overview.totalPaid = round2(overview.totalPaid + paidAmount);
      overview.evaluatedOrders += 1;
      if (isPaid) overview.paidOrders += 1;
      else overview.pendingPaymentOrders += 1;

      const {dateStr, monthStr, dayOfWeek} = getDateStrings(order.orderDate || order.createdAt);

      const dEntry = dailyMap.get(dateStr) || {
        date: dateStr,
        dayOfWeek,
        revenue: 0,
        profit: 0,
        orders: 0,
        itemsSold: 0,
        grossSubtotal: 0,
        taxCollected: 0,
        deliveryCharges: 0,
        discounts: 0,
        coinDiscounts: 0,
        coinsRedeemed: 0,
        coinsEarned: 0,
        ordersWithCoins: 0,
        ordersWithPromo: 0,
        costOfGoods: 0,
        updatedAt: FieldValue.serverTimestamp(),
      };
      dEntry.revenue = round2(dEntry.revenue + revenue);
      dEntry.profit = round2(dEntry.profit + profit);
      dEntry.orders += 1;
      dEntry.itemsSold += units;
      dEntry.grossSubtotal = round2(dEntry.grossSubtotal + grossSubtotal);
      dEntry.taxCollected = round2(dEntry.taxCollected + tax);
      dEntry.deliveryCharges = round2(dEntry.deliveryCharges + delivery);
      dEntry.discounts = round2(dEntry.discounts + discount);
      dEntry.coinDiscounts = round2(dEntry.coinDiscounts + coinDiscount);
      dEntry.coinsRedeemed += coinsRedeemed;
      dEntry.coinsEarned += coinsEarned;
      dEntry.ordersWithCoins += hasCoins;
      dEntry.ordersWithPromo += hasPromo;
      dEntry.costOfGoods = round2(dEntry.costOfGoods + cogs);
      dailyMap.set(dateStr, dEntry);

      const mEntry = monthlyMap.get(monthStr) || {
        month: monthStr,
        time: new Date(`${monthStr}-01T00:00:00Z`).toLocaleString("en-US", {month: "short"}),
        revenue: 0,
        profit: 0,
        orders: 0,
        itemsSold: 0,
        grossSubtotal: 0,
        taxCollected: 0,
        deliveryCharges: 0,
        discounts: 0,
        coinDiscounts: 0,
        coinsRedeemed: 0,
        coinsEarned: 0,
        ordersWithCoins: 0,
        ordersWithPromo: 0,
        costOfGoods: 0,
        updatedAt: FieldValue.serverTimestamp(),
      };
      mEntry.revenue = round2(mEntry.revenue + revenue);
      mEntry.profit = round2(mEntry.profit + profit);
      mEntry.orders += 1;
      mEntry.itemsSold += units;
      mEntry.grossSubtotal = round2(mEntry.grossSubtotal + grossSubtotal);
      mEntry.taxCollected = round2(mEntry.taxCollected + tax);
      mEntry.deliveryCharges = round2(mEntry.deliveryCharges + delivery);
      mEntry.discounts = round2(mEntry.discounts + discount);
      mEntry.coinDiscounts = round2(mEntry.coinDiscounts + coinDiscount);
      mEntry.coinsRedeemed += coinsRedeemed;
      mEntry.coinsEarned += coinsEarned;
      mEntry.ordersWithCoins += hasCoins;
      mEntry.ordersWithPromo += hasPromo;
      mEntry.costOfGoods = round2(mEntry.costOfGoods + cogs);
      monthlyMap.set(monthStr, mEntry);

      const customerId = order.customerId || order.userId;
      if (customerId) {
        const lEntry = ledgerMap.get(customerId) || {
          uid: customerId,
          name: order.customerName || order.deliveryAddress?.fullName || order.customer || "Customer",
          phone: order.customerPhone || order.deliveryAddress?.phone || order.phone || "",
          mobile: order.customerPhone || order.deliveryAddress?.phone || order.phone || "",
          email: order.customerEmail || order.email || "",
          orders: 0,
          receivableAmount: 0,
          recievableAmount: 0,
          paidAmount: 0,
          payableAmount: 0,
          lastOrderId: order.orderId || order.orderDocId || orderDoc.id,
          lastOrderDate: order.orderDate || new Date().toISOString(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        lEntry.orders += 1;
        lEntry.receivableAmount = round2(lEntry.receivableAmount + revenue);
        lEntry.recievableAmount = lEntry.receivableAmount;
        lEntry.paidAmount = round2(lEntry.paidAmount + paidAmount);
        lEntry.payableAmount = round2(lEntry.payableAmount + unpaidAmount);
        ledgerMap.set(customerId, lEntry);
      }
    }

    const ops = [];
    for (const docSnap of existingTsSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }
    for (const docSnap of existingProdAnalyticsSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }
    for (const docSnap of existingVendorAnalyticsSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }
    for (const docSnap of existingBillAnalyticsSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }

    // Ensure unsold products with inventory still have analytics_products entries
    for (const [productId, invMeta] of productInventoryMap.entries()) {
      if (!productAnalyticsMap.has(productId)) {
        productAnalyticsMap.set(productId, {
          ...invMeta,
          quantity: 0,
          revenue: 0,
          costOfGoods: 0,
          profit: 0,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    ops.push({
      type: "set",
      ref: db.collection("analytics").doc("overview"),
      data: overview,
    });
    ops.push({
      type: "set",
      ref: db.collection("analytics").doc("products"),
      data: {count: totalProducts, updatedAt: FieldValue.serverTimestamp()},
      options: {merge: true},
    });

    for (const [dateStr, data] of dailyMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("analytics_time_series").doc(`daily_${dateStr}`),
        data,
      });
    }
    for (const [monthStr, data] of monthlyMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("analytics_time_series").doc(`monthly_${monthStr}`),
        data,
      });
    }
    for (const [productId, data] of productAnalyticsMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("analytics_products").doc(productId),
        data,
      });
    }
    for (const [vendorId, data] of vendorAnalyticsMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("analytics_vendors").doc(vendorId),
        data,
      });
    }
    for (const [billId, data] of billAnalyticsMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("analytics_purchase_bills").doc(billId),
        data,
      });
    }
    for (const [customerId, data] of ledgerMap.entries()) {
      ops.push({
        type: "set",
        ref: db.collection("user_ledgers").doc(customerId),
        data,
        options: {merge: true},
      });
    }

    await commitChunkedWrites(ops);
    logInfo(`Analytics recalculated: ${overview.totalOrders} delivered orders, revenue=${overview.totalRevenue}, profit=${overview.netProfit}`);
    return {
      success: true,
      message: "Analytics recalculated successfully.",
      data: {
        evaluatedOrders: overview.totalOrders,
        totalRevenue: overview.totalRevenue,
        costOfGoods: overview.costOfGoods,
        netProfit: overview.netProfit,
        productsUpdated: productAnalyticsMap.size,
      },
    };
  } catch (error) {
    logError("recalculateAnalytics failed:", {error: error.message});
    return fail(error, "Failed to recalculate analytics.");
  }
});

/**
 * Resets stock to 0 and clears distributorPrice FIFO batches on all products.
 */
export const resetAllProductStocks = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);
    const snap = await db.collection("products").get();

    const ops = snap.docs.map((docSnap) => ({
      type: "set",
      ref: docSnap.ref,
      data: {
        stock: 0,
        distributorPrice: [],
        updatedAt: FieldValue.serverTimestamp(),
      },
      options: {merge: true},
    }));

    await commitChunkedWrites(ops);
    logInfo(`Reset stock to 0 and cleared distributorPrice batches for ${snap.size} product(s).`);
    return {
      success: true,
      message: "All product stocks reset to 0.",
      data: {productsUpdated: snap.size},
    };
  } catch (error) {
    logError("resetAllProductStocks failed:", {error: error.message});
    return fail(error, "Failed to reset product stocks.");
  }
});

/**
 * Resets order analytics (overview sales metrics & time series), customer ledgers, and deletes all orders.
 * Does not touch product, vendor, or purchase bill analytics.
 */
export const resetAllAnalyticsAndOrders = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    // Suppress onOrderAnalyticsTrigger decrements while bulk-deleting orders
    await db.collection("configurations").doc("analytics_state").set({
      suppressOrderDeleteUntil: Timestamp.fromMillis(Date.now() + 30000),
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});

    const [
      ordersSnap,
      tsSnap,
      ledgersSnap,
    ] = await Promise.all([
      db.collection("orders").get(),
      db.collection("analytics_time_series").get(),
      db.collection("user_ledgers").get(),
    ]);

    const ops = [];

    for (const docSnap of ordersSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }
    for (const docSnap of tsSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }

    // Delete user_ledgers and their payments subcollections
    const paymentSnaps = await Promise.all(
        ledgersSnap.docs.map((ledgerDoc) => ledgerDoc.ref.collection("payments").get()),
    );
    for (const pSnap of paymentSnaps) {
      for (const pDoc of pSnap.docs) {
        ops.push({type: "delete", ref: pDoc.ref});
      }
    }
    for (const docSnap of ledgersSnap.docs) {
      ops.push({type: "delete", ref: docSnap.ref});
    }

    // Reset order-related fields in analytics/overview (preserve product/vendor/purchase bill fields)
    ops.push({
      type: "set",
      ref: db.collection("analytics").doc("overview"),
      data: {
        totalRevenue: 0,
        totalProfit: 0,
        netProfit: 0,
        productGrossProfit: 0,
        totalOrders: 0,
        itemsSold: 0,
        grossSubtotal: 0,
        taxCollected: 0,
        deliveryCharges: 0,
        discounts: 0,
        coinDiscounts: 0,
        coinsRedeemed: 0,
        coinsEarned: 0,
        ordersWithCoins: 0,
        ordersWithPromo: 0,
        costOfGoods: 0,
        totalReceivables: 0,
        totalPaid: 0,
        evaluatedOrders: 0,
        paidOrders: 0,
        pendingPaymentOrders: 0,
        updatedAt: FieldValue.serverTimestamp(),
      },
      options: {merge: true},
    });

    // Reset sequential order counter to 1000 (next order will be ORD-1001)
    ops.push({
      type: "set",
      ref: db.collection("configurations").doc("order"),
      data: {
        counter: 1000,
        updatedAt: FieldValue.serverTimestamp(),
      },
      options: {merge: true},
    });

    await commitChunkedWrites(ops);

    logInfo(`Reset order analytics and orders: ordersDeleted=${ordersSnap.size}, timeSeriesDeleted=${tsSnap.size}, ledgersDeleted=${ledgersSnap.size}`);

    return {
      success: true,
      message: "Order analytics, time series, customer ledgers, and orders have been reset.",
      data: {
        ordersDeleted: ordersSnap.size,
        analyticsDocsDeleted: tsSnap.size,
        ledgersDeleted: ledgersSnap.size,
      },
    };
  } catch (error) {
    logError("resetAllAnalyticsAndOrders failed:", {error: error.message});
    return fail(error, "Failed to reset all analytics and orders.");
  }
});
