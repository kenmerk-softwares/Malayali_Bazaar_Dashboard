/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {FieldValue} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {logInfo, logError} from "../../shared/logger.js";
import {
  normalizeBatches,
  getNextFifoPrice,
  getWeightedAveragePrice,
  toMillis,
  round2,
} from "../Product/distributorBatch.helper.js";

const REGION = "europe-west1";
const DATABASE = "default";

/**
 * Normalizes date to "YYYY-MM-DD", "YYYY-MM", and day of week strings.
 * Safely handles Firestore Timestamp objects, ISO strings, numbers, and nulls.
 * @param {any} timestamp Firestore timestamp, date string, or number
 * @return {{dateStr: string, monthStr: string, dayOfWeek: string}}
 */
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

  if (Number.isNaN(date.getTime())) {
    date = new Date();
  }

  const dateStr = date.toISOString().slice(0, 10);
  const monthStr = dateStr.slice(0, 7);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayOfWeek = days[date.getUTCDay()];

  return {dateStr, monthStr, dayOfWeek};
};

/**
 * Checks whether an order is considered delivered / completed.
 * @param {Object} order
 * @return {boolean}
 */
const isDeliveredStatus = (order) => {
  if (!order || typeof order !== "object") return false;
  const status = String(order.status || "").trim().toLowerCase();
  return status === "delivered" || status === "completed";
};

/**
 * Trigger: Listens to changes in orders/{orderId}.
 * Automatically keeps analytics/overview, analytics_time_series,
 * analytics_products, and user_ledgers up-to-date according to order fields.
 */
export const onOrderAnalyticsTrigger = onDocumentWritten(
    {document: "orders/{orderId}", region: REGION, database: DATABASE},
    async (event) => {
      const beforeData = event.data?.before?.data();
      const afterData = event.data?.after?.data();
      const orderDocId = event.params.orderId;

      const wasDelivered = isDeliveredStatus(beforeData);
      const nowDelivered = isDeliveredStatus(afterData);

      // Handle payment or discount/total updates on already delivered orders
      if (wasDelivered && nowDelivered) {
        const beforeRevenue = Number(beforeData.totalAmount ?? beforeData.total ?? 0);
        const afterRevenue = Number(afterData.totalAmount ?? afterData.total ?? 0);
        const deltaRevenue = round2(afterRevenue - beforeRevenue);

        const beforeDiscount = Number(beforeData.discount ?? 0);
        const afterDiscount = Number(afterData.discount ?? 0);
        const deltaDiscount = round2(afterDiscount - beforeDiscount);

        const beforeCoinDiscount = Number(beforeData.coinDiscountAmount ?? 0);
        const afterCoinDiscount = Number(afterData.coinDiscountAmount ?? 0);
        const deltaCoinDiscount = round2(afterCoinDiscount - beforeCoinDiscount);

        const beforeCoinsRedeemed = Number(beforeData.coinsRedeemed ?? 0);
        const afterCoinsRedeemed = Number(afterData.coinsRedeemed ?? 0);
        const deltaCoinsRedeemed = afterCoinsRedeemed - beforeCoinsRedeemed;

        const beforeCoinsEarned = Number(beforeData.coinsEarned ?? 0);
        const afterCoinsEarned = Number(afterData.coinsEarned ?? 0);
        const deltaCoinsEarned = afterCoinsEarned - beforeCoinsEarned;

        const beforeHasCoins = beforeCoinsRedeemed > 0 ? 1 : 0;
        const afterHasCoins = afterCoinsRedeemed > 0 ? 1 : 0;
        const deltaOrdersWithCoins = afterHasCoins - beforeHasCoins;

        const beforeHasPromo = (beforeDiscount > 0 || Boolean(beforeData.promoCode || beforeData.promoCodeId)) ? 1 : 0;
        const afterHasPromo = (afterDiscount > 0 || Boolean(afterData.promoCode || afterData.promoCodeId)) ? 1 : 0;
        const deltaOrdersWithPromo = afterHasPromo - beforeHasPromo;

        const beforeCogs = Number(beforeData.costOfGoods ?? 0);
        const afterCogs = Number(afterData.costOfGoods ?? 0);
        const beforeProfit = Number(beforeData.netProfit ?? (beforeRevenue - beforeCogs));
        const afterProfit = Number(afterData.netProfit ?? (afterRevenue - afterCogs));
        const deltaProfit = round2(afterProfit - beforeProfit);

        const beforeIsPaid = String(beforeData.paymentStatus || "").toLowerCase() === "paid";
        const afterIsPaid = String(afterData.paymentStatus || "").toLowerCase() === "paid";

        const beforePaid = Number(beforeData.paidAmount ?? (beforeIsPaid ? beforeRevenue : 0));
        const afterPaid = Number(afterData.paidAmount ?? (afterIsPaid ? afterRevenue : 0));

        const deltaPaid = round2(afterPaid - beforePaid);
        const beforeUnpaid = Math.max(0, beforeRevenue - beforePaid);
        const afterUnpaid = Math.max(0, afterRevenue - afterPaid);
        const deltaReceivable = round2(afterUnpaid - beforeUnpaid);

        if (
          deltaPaid !== 0 ||
          deltaReceivable !== 0 ||
          deltaRevenue !== 0 ||
          deltaDiscount !== 0 ||
          deltaCoinDiscount !== 0 ||
          deltaCoinsRedeemed !== 0 ||
          deltaCoinsEarned !== 0 ||
          deltaOrdersWithCoins !== 0 ||
          deltaOrdersWithPromo !== 0 ||
          deltaProfit !== 0
        ) {
          try {
            const batch = db.batch();
            const customerId = afterData.customerId || afterData.userId;

            if (customerId && (deltaPaid !== 0 || deltaReceivable !== 0 || deltaRevenue !== 0)) {
              const ledgerRef = db.collection("user_ledgers").doc(customerId);
              batch.set(ledgerRef, {
                ...(deltaRevenue !== 0 ? {
                  receivableAmount: FieldValue.increment(deltaRevenue),
                  recievableAmount: FieldValue.increment(deltaRevenue),
                } : {}),
                ...(deltaPaid !== 0 ? {paidAmount: FieldValue.increment(deltaPaid)} : {}),
                ...(deltaReceivable !== 0 ? {payableAmount: FieldValue.increment(deltaReceivable)} : {}),
                updatedAt: FieldValue.serverTimestamp(),
              }, {merge: true});
            }

            const overviewRef = db.collection("analytics").doc("overview");
            const overviewUpdate = {
              ...(deltaRevenue !== 0 ? {totalRevenue: FieldValue.increment(deltaRevenue)} : {}),
              ...(deltaProfit !== 0 ? {
                totalProfit: FieldValue.increment(deltaProfit),
                netProfit: FieldValue.increment(deltaProfit),
              } : {}),
              ...(deltaDiscount !== 0 ? {discounts: FieldValue.increment(deltaDiscount)} : {}),
              ...(deltaCoinDiscount !== 0 ? {coinDiscounts: FieldValue.increment(deltaCoinDiscount)} : {}),
              ...(deltaCoinsRedeemed !== 0 ? {coinsRedeemed: FieldValue.increment(deltaCoinsRedeemed)} : {}),
              ...(deltaCoinsEarned !== 0 ? {coinsEarned: FieldValue.increment(deltaCoinsEarned)} : {}),
              ...(deltaOrdersWithCoins !== 0 ? {ordersWithCoins: FieldValue.increment(deltaOrdersWithCoins)} : {}),
              ...(deltaOrdersWithPromo !== 0 ? {ordersWithPromo: FieldValue.increment(deltaOrdersWithPromo)} : {}),
              ...(deltaPaid !== 0 ? {totalPaid: FieldValue.increment(deltaPaid)} : {}),
              ...(deltaReceivable !== 0 ? {totalReceivables: FieldValue.increment(deltaReceivable)} : {}),
              updatedAt: FieldValue.serverTimestamp(),
            };

            if (!beforeIsPaid && afterIsPaid) {
              overviewUpdate.paidOrders = FieldValue.increment(1);
              overviewUpdate.pendingPaymentOrders = FieldValue.increment(-1);
            } else if (beforeIsPaid && !afterIsPaid) {
              overviewUpdate.paidOrders = FieldValue.increment(-1);
              overviewUpdate.pendingPaymentOrders = FieldValue.increment(1);
            }

            batch.set(overviewRef, overviewUpdate, {merge: true});

            if (
              deltaRevenue !== 0 ||
              deltaProfit !== 0 ||
              deltaDiscount !== 0 ||
              deltaCoinDiscount !== 0 ||
              deltaCoinsRedeemed !== 0 ||
              deltaCoinsEarned !== 0 ||
              deltaOrdersWithCoins !== 0 ||
              deltaOrdersWithPromo !== 0
            ) {
              const {dateStr, monthStr} = getDateStrings(afterData.orderDate || afterData.createdAt);
              const tsUpdate = {
                ...(deltaRevenue !== 0 ? {revenue: FieldValue.increment(deltaRevenue)} : {}),
                ...(deltaProfit !== 0 ? {profit: FieldValue.increment(deltaProfit)} : {}),
                ...(deltaDiscount !== 0 ? {discounts: FieldValue.increment(deltaDiscount)} : {}),
                ...(deltaCoinDiscount !== 0 ? {coinDiscounts: FieldValue.increment(deltaCoinDiscount)} : {}),
                ...(deltaCoinsRedeemed !== 0 ? {coinsRedeemed: FieldValue.increment(deltaCoinsRedeemed)} : {}),
                ...(deltaCoinsEarned !== 0 ? {coinsEarned: FieldValue.increment(deltaCoinsEarned)} : {}),
                ...(deltaOrdersWithCoins !== 0 ? {ordersWithCoins: FieldValue.increment(deltaOrdersWithCoins)} : {}),
                ...(deltaOrdersWithPromo !== 0 ? {ordersWithPromo: FieldValue.increment(deltaOrdersWithPromo)} : {}),
                updatedAt: FieldValue.serverTimestamp(),
              };
              batch.set(db.collection("analytics_time_series").doc(`daily_${dateStr}`), tsUpdate, {merge: true});
              batch.set(db.collection("analytics_time_series").doc(`monthly_${monthStr}`), tsUpdate, {merge: true});
            }

            await batch.commit();
            logInfo(
                `Delivered order updated for ${orderDocId}: ` +
                `deltaRevenue=${deltaRevenue}, deltaProfit=${deltaProfit}, deltaPaid=${deltaPaid}`,
            );
          } catch (error) {
            logError(`Failed to update delivered order analytics for ${orderDocId}:`, {error: error.message});
          }
        }
        return;
      }

      // We only adjust analytics if delivery/completion status changed
      if (wasDelivered === nowDelivered) return;

      // Skip decrement if orders are being bulk-deleted by resetAllAnalyticsAndOrders
      if (!afterData && beforeData) {
        try {
          const stateSnap = await db.collection("configurations").doc("analytics_state").get();
          const suppressUntil = stateSnap.exists ? stateSnap.data()?.suppressOrderDeleteUntil : null;
          if (suppressUntil && toMillis(suppressUntil) > Date.now()) {
            return;
          }
        } catch (err) {
          logError("Failed to check analytics_state suppression:", {error: err.message});
        }
      }

      const multiplier = nowDelivered ? 1 : -1;
      const order = nowDelivered ? afterData : beforeData;
      if (!order) return;

      // Extract order fields as constructed in Order/order.service.js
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
      const cogs = Number(order.costOfGoods ?? 0);
      const profit = Number(order.netProfit ?? (revenue - cogs));
      const items = Array.isArray(order.items) ? order.items : [];
      const totalUnits = Number(
          order.totalItems ??
          items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
      );

      const isPaid = String(order.paymentStatus || "").toLowerCase() === "paid";
      const paidAmount = Number(
          order.paidAmount ?? (isPaid ? revenue : 0),
      );
      const unpaidAmount = Math.max(0, revenue - paidAmount);

      const orderIdentifier = order.orderId || order.orderDocId || orderDocId;
      const {dateStr, monthStr, dayOfWeek} = getDateStrings(order.orderDate || order.createdAt);

      try {
        const batch = db.batch();

        // 1. Update Global KPI Overview (/analytics/overview)
        const orderProductGrossProfit = items.reduce((sum, item) => {
          const qty = Number(item.quantity || 0);
          const itemPrice = Number(item.price || 0);
          const itemCost = Number(item.distributorPrice ?? 0);
          const itemRevenue = Number(item.total ?? (itemPrice * qty));
          const itemCogs = Number(
              item.itemCogs ?? (item.distributorPrice !== undefined ? (itemCost * qty) : 0),
          );
          return round2(sum + (itemRevenue - itemCogs));
        }, 0);

        const overviewRef = db.collection("analytics").doc("overview");
        batch.set(overviewRef, {
          totalRevenue: FieldValue.increment(revenue * multiplier),
          totalProfit: FieldValue.increment(profit * multiplier),
          netProfit: FieldValue.increment(profit * multiplier),
          productGrossProfit: FieldValue.increment(orderProductGrossProfit * multiplier),
          totalOrders: FieldValue.increment(1 * multiplier),
          itemsSold: FieldValue.increment(totalUnits * multiplier),
          grossSubtotal: FieldValue.increment(grossSubtotal * multiplier),
          taxCollected: FieldValue.increment(tax * multiplier),
          deliveryCharges: FieldValue.increment(delivery * multiplier),
          discounts: FieldValue.increment(discount * multiplier),
          coinDiscounts: FieldValue.increment(coinDiscount * multiplier),
          coinsRedeemed: FieldValue.increment(coinsRedeemed * multiplier),
          coinsEarned: FieldValue.increment(coinsEarned * multiplier),
          ordersWithCoins: FieldValue.increment(hasCoins * multiplier),
          ordersWithPromo: FieldValue.increment(hasPromo * multiplier),
          costOfGoods: FieldValue.increment(cogs * multiplier),
          totalReceivables: FieldValue.increment(unpaidAmount * multiplier),
          totalPaid: FieldValue.increment(paidAmount * multiplier),
          evaluatedOrders: FieldValue.increment(1 * multiplier),
          paidOrders: FieldValue.increment((isPaid ? 1 : 0) * multiplier),
          pendingPaymentOrders: FieldValue.increment((!isPaid ? 1 : 0) * multiplier),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        // 2. Update Daily Time-Series (/analytics_time_series/daily_{YYYY-MM-DD})
        const dailyRef = db.collection("analytics_time_series").doc(`daily_${dateStr}`);
        batch.set(dailyRef, {
          date: dateStr,
          dayOfWeek,
          revenue: FieldValue.increment(revenue * multiplier),
          profit: FieldValue.increment(profit * multiplier),
          orders: FieldValue.increment(1 * multiplier),
          itemsSold: FieldValue.increment(totalUnits * multiplier),
          grossSubtotal: FieldValue.increment(grossSubtotal * multiplier),
          taxCollected: FieldValue.increment(tax * multiplier),
          deliveryCharges: FieldValue.increment(delivery * multiplier),
          discounts: FieldValue.increment(discount * multiplier),
          coinDiscounts: FieldValue.increment(coinDiscount * multiplier),
          coinsRedeemed: FieldValue.increment(coinsRedeemed * multiplier),
          coinsEarned: FieldValue.increment(coinsEarned * multiplier),
          ordersWithCoins: FieldValue.increment(hasCoins * multiplier),
          ordersWithPromo: FieldValue.increment(hasPromo * multiplier),
          costOfGoods: FieldValue.increment(cogs * multiplier),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        // 3. Update Monthly Time-Series (/analytics_time_series/monthly_{YYYY-MM})
        const monthlyRef = db.collection("analytics_time_series").doc(`monthly_${monthStr}`);
        batch.set(monthlyRef, {
          month: monthStr,
          time: new Date(`${monthStr}-01T00:00:00Z`).toLocaleString("en-US", {month: "short"}),
          revenue: FieldValue.increment(revenue * multiplier),
          profit: FieldValue.increment(profit * multiplier),
          orders: FieldValue.increment(1 * multiplier),
          itemsSold: FieldValue.increment(totalUnits * multiplier),
          grossSubtotal: FieldValue.increment(grossSubtotal * multiplier),
          taxCollected: FieldValue.increment(tax * multiplier),
          deliveryCharges: FieldValue.increment(delivery * multiplier),
          discounts: FieldValue.increment(discount * multiplier),
          coinDiscounts: FieldValue.increment(coinDiscount * multiplier),
          coinsRedeemed: FieldValue.increment(coinsRedeemed * multiplier),
          coinsEarned: FieldValue.increment(coinsEarned * multiplier),
          ordersWithCoins: FieldValue.increment(hasCoins * multiplier),
          ordersWithPromo: FieldValue.increment(hasPromo * multiplier),
          costOfGoods: FieldValue.increment(cogs * multiplier),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        // 4. Update Product-wise Sales Analytics (/analytics_products/{productId})
        for (const item of items) {
          const productId = item.productId || item.id;
          if (!productId) continue;

          const qty = Number(item.quantity || 0);
          const itemPrice = Number(item.price || 0);
          const itemCost = Number(item.distributorPrice ?? 0);
          const itemRevenue = Number(item.total ?? (itemPrice * qty));
          const itemCogs = Number(
              item.itemCogs ?? (item.distributorPrice !== undefined ? (itemCost * qty) : 0),
          );
          const itemProfit = itemRevenue - itemCogs;
          const productName = item.productName || item.name || "Product";
          const image = item.thumbnail || item.image || "";
          const sku = item.sku || "";
          const unit = item.unit || "";

          const prodRef = db.collection("analytics_products").doc(String(productId));
          const prodData = {
            name: productName,
            productName,
            sku,
            unit,
            quantity: FieldValue.increment(qty * multiplier),
            revenue: FieldValue.increment(itemRevenue * multiplier),
            costOfGoods: FieldValue.increment(itemCogs * multiplier),
            profit: FieldValue.increment(itemProfit * multiplier),
            lastSoldAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };

          if (image) {
            prodData.image = image;
            prodData.thumbnail = image;
          }

          batch.set(prodRef, prodData, {merge: true});
        }

        // 4b. Attribute batch-level COGS & profit to purchase bills and vendors
        const billAttribution = new Map();
        for (const item of items) {
          const qty = Number(item.quantity || 0);
          const itemPrice = Number(item.price || 0);
          const itemRevenue = Number(item.total ?? (itemPrice * qty));
          const costBatches = Array.isArray(item.costBatches) ? item.costBatches : [];
          if (qty <= 0 || costBatches.length === 0) continue;

          for (const cb of costBatches) {
            const purchaseId = String(cb?.purchaseId || "").trim();
            const batchQty = Number(cb?.quantity || 0);
            if (!purchaseId || purchaseId === "INITIAL_MIGRATION" || purchaseId === "LEGACY" || batchQty <= 0) {
              continue;
            }
            const batchPrice = Number(cb?.price || 0);
            const batchCogs = round2(batchQty * batchPrice);
            const batchRevenue = round2(itemRevenue * (batchQty / qty));
            const batchProfit = round2(batchRevenue - batchCogs);

            const prev = billAttribution.get(purchaseId) || {
              unitsSold: 0,
              realizedRevenue: 0,
              realizedCogs: 0,
              realizedProfit: 0,
            };
            prev.unitsSold += batchQty;
            prev.realizedRevenue = round2(prev.realizedRevenue + batchRevenue);
            prev.realizedCogs = round2(prev.realizedCogs + batchCogs);
            prev.realizedProfit = round2(prev.realizedProfit + batchProfit);
            billAttribution.set(purchaseId, prev);
          }
        }

        if (billAttribution.size > 0) {
          const billIds = Array.from(billAttribution.keys());
          const billSnaps = await Promise.all(
              billIds.map((bid) => db.collection("purchase_bills").doc(bid).get()),
          );
          const vendorAttribution = new Map();

          for (let i = 0; i < billIds.length; i++) {
            const bid = billIds[i];
            const stats = billAttribution.get(bid);
            const billDoc = billSnaps[i];
            const billData = billDoc.exists ? (billDoc.data() || {}) : {};
            const vendorId = String(billData.vendorId || "").trim();

            batch.set(db.collection("analytics_purchase_bills").doc(bid), {
              billId: bid,
              ...(billData.billNo ? {billNo: billData.billNo} : {}),
              ...(vendorId ? {vendorId, vendorName: billData.vendorName || ""} : {}),
              unitsSold: FieldValue.increment(stats.unitsSold * multiplier),
              realizedRevenue: FieldValue.increment(stats.realizedRevenue * multiplier),
              realizedCogs: FieldValue.increment(stats.realizedCogs * multiplier),
              realizedProfit: FieldValue.increment(stats.realizedProfit * multiplier),
              updatedAt: FieldValue.serverTimestamp(),
            }, {merge: true});

            if (vendorId) {
              const vPrev = vendorAttribution.get(vendorId) || {
                vendorName: billData.vendorName || "",
                unitsSold: 0,
                realizedRevenue: 0,
                realizedCogs: 0,
                realizedProfit: 0,
              };
              vPrev.unitsSold += stats.unitsSold;
              vPrev.realizedRevenue = round2(vPrev.realizedRevenue + stats.realizedRevenue);
              vPrev.realizedCogs = round2(vPrev.realizedCogs + stats.realizedCogs);
              vPrev.realizedProfit = round2(vPrev.realizedProfit + stats.realizedProfit);
              vendorAttribution.set(vendorId, vPrev);
            }
          }

          for (const [vid, vStats] of vendorAttribution.entries()) {
            batch.set(db.collection("analytics_vendors").doc(vid), {
              vendorId: vid,
              ...(vStats.vendorName ? {name: vStats.vendorName} : {}),
              unitsSold: FieldValue.increment(vStats.unitsSold * multiplier),
              realizedRevenue: FieldValue.increment(vStats.realizedRevenue * multiplier),
              realizedCogs: FieldValue.increment(vStats.realizedCogs * multiplier),
              realizedProfit: FieldValue.increment(vStats.realizedProfit * multiplier),
              updatedAt: FieldValue.serverTimestamp(),
            }, {merge: true});
          }
        }

        // 5. Update Customer Ledger (/user_ledgers/{customerId})
        const customerId = order.customerId || order.userId;
        if (customerId) {
          const ledgerRef = db.collection("user_ledgers").doc(customerId);
          const customerName = order.customerName ||
            order.deliveryAddress?.fullName ||
            order.customer ||
            "Customer";
          const customerPhone = order.customerPhone ||
            order.deliveryAddress?.phone ||
            order.phone ||
            "";
          const customerEmail = order.customerEmail || order.email || "";

          batch.set(ledgerRef, {
            uid: customerId,
            name: customerName,
            phone: customerPhone,
            mobile: customerPhone,
            email: customerEmail,
            orders: FieldValue.increment(1 * multiplier),
            receivableAmount: FieldValue.increment(revenue * multiplier),
            recievableAmount: FieldValue.increment(revenue * multiplier),
            paidAmount: FieldValue.increment(paidAmount * multiplier),
            payableAmount: FieldValue.increment(unpaidAmount * multiplier),
            lastOrderId: orderIdentifier,
            lastOrderDate: order.orderDate || new Date().toISOString(),
            updatedAt: FieldValue.serverTimestamp(),
          }, {merge: true});
        }

        await batch.commit();
        logInfo(`Order analytics updated for order ${orderIdentifier} (status: ${order.status})`);
      } catch (error) {
        logError(`Failed to update order analytics for ${orderIdentifier}:`, {error: error.message});
      }
    },
);

/**
 * Trigger: Listens to changes in products/{productId}.
 * Maintains totalProducts count and tracks lowStockCount in /analytics/overview.
 */
export const onProductAnalyticsTrigger = onDocumentWritten(
    {document: "products/{productId}", region: REGION, database: DATABASE},
    async (event) => {
      const before = event.data?.before;
      const after = event.data?.after;
      const beforeData = before?.data();
      const afterData = after?.data();

      const existsBefore = before?.exists ?? false;
      const existsAfter = after?.exists ?? false;

      const overviewRef = db.collection("analytics").doc("overview");
      const productCounterRef = db.collection("analytics").doc("products");

      const isLowStock = (data) => {
        if (!data) return false;
        const stock = Number(data.stock ?? data.productStock ?? 0);
        const threshold = Number(data.threshold ?? data.lowStockThreshold ?? 10);
        return stock <= threshold;
      };

      const getInventoryMetrics = (data) => {
        if (!data) return {costValue: 0, retailValue: 0, nextFifo: 0, weightedAvg: 0, batchCount: 0, stock: 0, sellingPrice: 0, oldestBatchMs: 0};
        const batches = normalizeBatches(data);
        const stock = Number(data.stock ?? data.productStock ?? 0);
        const sellingPrice = Number(data.offerPrice) > 0 ? Number(data.offerPrice) : Number(data.mrp || 0);
        const costValue = round2(batches.reduce((sum, b) => sum + (b.stock * b.price), 0));
        const retailValue = round2(Math.max(0, stock) * sellingPrice);
        const oldestBatchMs = batches.length > 0 ? toMillis(batches[0].date) : 0;
        return {
          costValue,
          retailValue,
          nextFifo: getNextFifoPrice(batches),
          weightedAvg: getWeightedAveragePrice(batches),
          batchCount: batches.length,
          stock,
          sellingPrice,
          oldestBatchMs,
        };
      };

      const beforeInv = getInventoryMetrics(beforeData);
      const afterInv = getInventoryMetrics(afterData);
      const deltaCostValue = round2(afterInv.costValue - beforeInv.costValue);
      const deltaRetailValue = round2(afterInv.retailValue - beforeInv.retailValue);

      const batch = db.batch();
      const prodAnalyticsRef = db.collection("analytics_products").doc(event.params.productId);

      // Case 1: Product created
      if (!existsBefore && existsAfter) {
        batch.set(overviewRef, {
          totalProducts: FieldValue.increment(1),
          lowStockCount: isLowStock(afterData) ? FieldValue.increment(1) : FieldValue.increment(0),
          inventoryCostValue: FieldValue.increment(afterInv.costValue),
          inventoryRetailValue: FieldValue.increment(afterInv.retailValue),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        batch.set(productCounterRef, {
          count: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        batch.set(prodAnalyticsRef, {
          name: afterData.productName || "Product",
          productName: afterData.productName || "Product",
          sku: afterData.productSKU || "",
          unit: afterData.unit || "",
          currentStock: afterInv.stock,
          nextFifoCost: afterInv.nextFifo,
          weightedAvgCost: afterInv.weightedAvg,
          inventoryCostValue: afterInv.costValue,
          batchCount: afterInv.batchCount,
          sellingPrice: afterInv.sellingPrice,
          oldestBatchMs: afterInv.oldestBatchMs,
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      } else if (existsBefore && !existsAfter) {
        // Case 2: Product deleted
        batch.set(overviewRef, {
          totalProducts: FieldValue.increment(-1),
          lowStockCount: isLowStock(beforeData) ? FieldValue.increment(-1) : FieldValue.increment(0),
          inventoryCostValue: FieldValue.increment(-beforeInv.costValue),
          inventoryRetailValue: FieldValue.increment(-beforeInv.retailValue),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        batch.set(productCounterRef, {
          count: FieldValue.increment(-1),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      } else if (existsBefore && existsAfter) {
        // Case 3: Product updated (stock, batches, or price change)
        const wasLow = isLowStock(beforeData);
        const nowLow = isLowStock(afterData);
        const lowDelta = (!wasLow && nowLow) ? 1 : (wasLow && !nowLow) ? -1 : 0;

        if (lowDelta !== 0 || deltaCostValue !== 0 || deltaRetailValue !== 0) {
          const overviewUpdate = {
            updatedAt: FieldValue.serverTimestamp(),
          };
          if (lowDelta !== 0) overviewUpdate.lowStockCount = FieldValue.increment(lowDelta);
          if (deltaCostValue !== 0) overviewUpdate.inventoryCostValue = FieldValue.increment(deltaCostValue);
          if (deltaRetailValue !== 0) overviewUpdate.inventoryRetailValue = FieldValue.increment(deltaRetailValue);
          batch.set(overviewRef, overviewUpdate, {merge: true});
        }

        batch.set(prodAnalyticsRef, {
          name: afterData.productName || "Product",
          productName: afterData.productName || "Product",
          sku: afterData.productSKU || "",
          unit: afterData.unit || "",
          currentStock: afterInv.stock,
          nextFifoCost: afterInv.nextFifo,
          weightedAvgCost: afterInv.weightedAvg,
          inventoryCostValue: afterInv.costValue,
          batchCount: afterInv.batchCount,
          sellingPrice: afterInv.sellingPrice,
          oldestBatchMs: afterInv.oldestBatchMs,
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      }

      try {
        await batch.commit();
      } catch (error) {
        logError("Failed to update product analytics overview:", {error: error.message});
      }
    },
);

/**
 * Trigger: Listens to changes in users/{userId}.
 * Automatically increments / decrements totalUsers count in /analytics/overview.
 */
export const onUserAnalyticsTrigger = onDocumentWritten(
    {document: "users/{userId}", region: REGION, database: DATABASE},
    async (event) => {
      const existsBefore = event.data?.before?.exists ?? false;
      const existsAfter = event.data?.after?.exists ?? false;

      // Only act on user creation or deletion
      if (existsBefore === existsAfter) return;

      const increment = existsAfter ? 1 : -1;
      const overviewRef = db.collection("analytics").doc("overview");

      try {
        await overviewRef.set({
          totalUsers: FieldValue.increment(increment),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      } catch (error) {
        logError("Failed to update total users analytics:", {error: error.message});
      }
    },
);

/**
 * Trigger: Listens to changes in purchase_bills/{billId}.
 * Keeps overview purchase spend and analytics_purchase_bills metadata synced.
 */
export const onPurchaseBillAnalyticsTrigger = onDocumentWritten(
    {document: "purchase_bills/{billId}", region: REGION, database: DATABASE},
    async (event) => {
      const beforeData = event.data?.before?.data();
      const afterData = event.data?.after?.data();
      const existsBefore = event.data?.before?.exists ?? false;
      const existsAfter = event.data?.after?.exists ?? false;
      const billId = event.params.billId;

      const beforeAmt = existsBefore ? Number(beforeData?.totalAmount ?? beforeData?.grandTotal ?? 0) : 0;
      const afterAmt = existsAfter ? Number(afterData?.totalAmount ?? afterData?.grandTotal ?? 0) : 0;
      const deltaAmt = round2(afterAmt - beforeAmt);
      const countDelta = (existsAfter ? 1 : 0) - (existsBefore ? 1 : 0);

      const batch = db.batch();
      const overviewRef = db.collection("analytics").doc("overview");

      if (deltaAmt !== 0 || countDelta !== 0) {
        batch.set(overviewRef, {
          totalPurchaseSpend: FieldValue.increment(deltaAmt),
          totalPurchaseBills: FieldValue.increment(countDelta),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      }

      if (existsAfter && afterData) {
        const purchasedUnits = (afterData.items || []).reduce(
            (sum, it) => sum + Number(it.quantity || 0),
            0,
        );
        const vendorId = String(afterData.vendorId || "").trim();

        batch.set(db.collection("analytics_purchase_bills").doc(billId), {
          billId,
          billNo: afterData.billNo || "",
          vendorId,
          vendorName: afterData.vendorName || "",
          billDate: afterData.billDate || afterData.createdAt || null,
          totalAmount: afterAmt,
          purchasedUnits,
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});

        if (!existsBefore && vendorId) {
          batch.set(db.collection("analytics_vendors").doc(vendorId), {
            vendorId,
            ...(afterData.vendorName ? {name: afterData.vendorName} : {}),
            billCount: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          }, {merge: true});
        }
      } else if (existsBefore && !existsAfter) {
        batch.delete(db.collection("analytics_purchase_bills").doc(billId));
        const vendorId = String(beforeData?.vendorId || "").trim();
        if (vendorId) {
          batch.set(db.collection("analytics_vendors").doc(vendorId), {
            billCount: FieldValue.increment(-1),
            updatedAt: FieldValue.serverTimestamp(),
          }, {merge: true});
        }
      }

      try {
        await batch.commit();
      } catch (error) {
        logError(`Failed to update purchase bill analytics for ${billId}:`, {error: error.message});
      }
    },
);

/**
 * Trigger: Listens to changes in vendors/{vendorId}.
 * Keeps overview vendor payables and analytics_vendors synced.
 */
export const onVendorAnalyticsTrigger = onDocumentWritten(
    {document: "vendors/{vendorId}", region: REGION, database: DATABASE},
    async (event) => {
      const beforeData = event.data?.before?.data();
      const afterData = event.data?.after?.data();
      const existsBefore = event.data?.before?.exists ?? false;
      const existsAfter = event.data?.after?.exists ?? false;
      const vendorId = event.params.vendorId;

      const beforePayable = existsBefore ? Number(beforeData?.balanceDue || 0) : 0;
      const afterPayable = existsAfter ? Number(afterData?.balanceDue || 0) : 0;
      const beforePaid = existsBefore ? Number(beforeData?.totalPaid || 0) : 0;
      const afterPaid = existsAfter ? Number(afterData?.totalPaid || 0) : 0;
      const countDelta = (existsAfter ? 1 : 0) - (existsBefore ? 1 : 0);

      const batch = db.batch();
      const overviewRef = db.collection("analytics").doc("overview");

      const deltaPayable = round2(afterPayable - beforePayable);
      const deltaPaid = round2(afterPaid - beforePaid);

      if (countDelta !== 0 || deltaPayable !== 0 || deltaPaid !== 0) {
        batch.set(overviewRef, {
          totalVendors: FieldValue.increment(countDelta),
          totalVendorPayables: FieldValue.increment(deltaPayable),
          totalVendorPaid: FieldValue.increment(deltaPaid),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      }

      if (existsAfter && afterData) {
        batch.set(db.collection("analytics_vendors").doc(vendorId), {
          vendorId,
          name: afterData.name || afterData.companyName || "Vendor",
          companyName: afterData.companyName || "",
          isActive: afterData.isActive !== undefined ? Boolean(afterData.isActive) : true,
          totalPurchases: Number(afterData.totalPurchases || 0),
          totalPaid: Number(afterData.totalPaid || 0),
          balanceDue: Number(afterData.balanceDue || 0),
          updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      } else if (existsBefore && !existsAfter) {
        batch.delete(db.collection("analytics_vendors").doc(vendorId));
      }

      try {
        await batch.commit();
      } catch (error) {
        logError(`Failed to update vendor analytics for ${vendorId}:`, {error: error.message});
      }
    },
);
