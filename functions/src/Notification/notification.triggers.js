/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onDocumentCreated, onDocumentWritten} from "firebase-functions/v2/firestore";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {FieldValue} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {
  sendTemplatedNotification,
  sendAdminTemplatedNotification,
  sendPushToAdmins,
  getNotificationTemplate,
} from "./notification.js";
import {sendOrderPlacedEmail} from "./email.service.js";
import {logInfo, logError} from "../../shared/logger.js";

const REGION = "europe-west1";
const DATABASE = "default";

const ORDER_STATUS_TEMPLATE_MAP = {
  confirmed: "ORDER_CONFIRMED",
  processing: "ORDER_PROCESSING",
  dispatch: "ORDER_DISPATCHED",
  dispatched: "ORDER_DISPATCHED",
  outfordelivery: "ORDER_OUT_FOR_DELIVERY",
  out_for_delivery: "ORDER_OUT_FOR_DELIVERY",
  delivered: "ORDER_DELIVERED",
  completed: "ORDER_DELIVERED",
  cancelled: "ORDER_CANCELLED",
};

const PAYMENT_STATUS_TEMPLATE_MAP = {
  paid: "PAYMENT_SUCCESSFUL",
  failed: "PAYMENT_FAILED",
};

const formatAmount = (value) => {
  const num = Number(value ?? 0);
  return `€${(Number.isFinite(num) ? num : 0).toFixed(2)}`;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DUE_DAYS = 7;
const REMINDER_WINDOW_DAYS = 2;

const toDateOrNull = (value) => {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value._seconds === "number") return new Date(value._seconds * 1000);
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDueDate = (date) =>
  date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const normalizeStatus = (value) => String(value || "").trim().toLowerCase();

/**
 * Trigger: Listens to orders/{orderId} creates and updates in the Enterprise
 * ("default") database and sends matching templated customer notifications.
 */
export const onOrderNotificationTrigger = onDocumentWritten(
    {document: "orders/{orderId}", region: REGION, database: DATABASE},
    async (event) => {
      const beforeData = event.data?.before?.data();
      const afterData = event.data?.after?.data();

      // Order deleted: nothing to notify
      if (!afterData) return;

      const userId = afterData.userId || afterData.customerId;
      if (!userId) return;

      const orderDocId = event.params.orderId;
      const orderId = afterData.orderId || orderDocId;
      const customerName = afterData.customerName ||
        afterData.deliveryAddress?.fullName ||
        "Customer";
      const totalAmount = formatAmount(afterData.totalAmount ?? afterData.total);
      const orderUrl = `/orders/${encodeURIComponent(orderDocId)}`;

      // 1. New order created
      if (!beforeData) {
        const orderPlacedTpl = await getNotificationTemplate("ORDER_PLACED");
        const orderPlacedActive =
          orderPlacedTpl.exists && orderPlacedTpl.data?.status === "Active";
        const hasOrderEmail = Boolean(String(afterData.customerEmail || "").trim());
        const emailNeedsUserLookup =
          String(process.env.ENABLE_EMAIL_NOTIFICATIONS || "").trim().toLowerCase() !== "false" &&
          afterData.isSampleOrder !== true &&
          afterData.skipNotifications !== true &&
          !hasOrderEmail;

        let userData;
        if (orderPlacedActive || emailNeedsUserLookup) {
          const userSnap = await db.collection("users").doc(userId).get();
          userData = userSnap.exists ? (userSnap.data() || {}) : null;
        }

        await Promise.allSettled([
          sendTemplatedNotification(
              "ORDER_PLACED",
              userId,
              {
                customer_name: customerName,
                order_id: orderId,
                total_amount: totalAmount,
              },
              {
                orderId,
                url: orderUrl,
                ...(userData !== undefined ? {userData} : {}),
              },
          ),
          sendOrderPlacedEmail(
              {...afterData, orderId, orderDocId},
              {
                userId,
                ...(userData !== undefined ? {userData} : {}),
              },
          ),
        ]);
        logInfo(`Sent ORDER_PLACED notification for ${orderId}`);
        return;
      }

      // 2. Order fulfillment status changed
      const prevStatus = normalizeStatus(beforeData.status);
      const nextStatus = normalizeStatus(afterData.status);

      if (prevStatus !== nextStatus && ORDER_STATUS_TEMPLATE_MAP[nextStatus]) {
        const templateId = ORDER_STATUS_TEMPLATE_MAP[nextStatus];
        const cancellationReason = afterData.cancellationReason ||
          afterData.note ||
          "Cancelled by store";

        await sendTemplatedNotification(
            templateId,
            userId,
            {
              customer_name: customerName,
              order_id: orderId,
              tracking_number: afterData.trackingNumber || afterData.trackingId || "N/A",
              cancellation_reason: cancellationReason,
            },
            {orderId, url: orderUrl},
        );
        logInfo(`Sent ${templateId} notification for ${orderId}`);

        if (nextStatus === "cancelled") {
          await sendAdminTemplatedNotification(
              "ADMIN_ORDER_CANCELLED",
              {
                order_id: orderId,
                customer_name: customerName,
                total_amount: totalAmount,
                cancellation_reason: cancellationReason,
              },
              {
                severity: "warning",
                orderId,
                orderDocId,
                details: {
                  customerName,
                  totalAmount: Number(afterData.totalAmount ?? afterData.total ?? 0),
                  status: "Cancelled",
                },
              },
          );
        }
      }

      // 3. Payment status or partial paidAmount changed
      const prevPaymentStatus = normalizeStatus(beforeData.paymentStatus);
      const nextPaymentStatus = normalizeStatus(afterData.paymentStatus);
      const prevPaidAmount = Number(beforeData.paidAmount ?? 0);
      const nextPaidAmount = Number(afterData.paidAmount ?? 0);
      const totalNumeric = Number(afterData.totalAmount ?? afterData.total ?? 0);

      if (
        prevPaymentStatus !== nextPaymentStatus &&
        PAYMENT_STATUS_TEMPLATE_MAP[nextPaymentStatus]
      ) {
        const paymentTemplateId = PAYMENT_STATUS_TEMPLATE_MAP[nextPaymentStatus];
        await sendTemplatedNotification(
            paymentTemplateId,
            userId,
            {
              customer_name: customerName,
              order_id: orderId,
              amount: totalAmount,
              transaction_id: afterData.transactionId || afterData.paymentIntentId || orderId,
            },
            {orderId, url: orderUrl},
        );
        logInfo(`Sent ${paymentTemplateId} notification for ${orderId}`);

        if (nextPaymentStatus === "failed") {
          await sendAdminTemplatedNotification(
              "ADMIN_PAYMENT_FAILED",
              {
                order_id: orderId,
                customer_name: customerName,
                amount: totalAmount,
              },
              {
                severity: "danger",
                orderId,
                orderDocId,
                details: {
                  customerName,
                  totalAmount: Number(afterData.totalAmount ?? afterData.total ?? 0),
                  status: "Payment Failed",
                },
              },
          );
        }
      } else if (
        nextPaymentStatus === "partial" &&
        (prevPaymentStatus !== "partial" || nextPaidAmount > prevPaidAmount)
      ) {
        const remainingNumeric = Math.max(0, totalNumeric - nextPaidAmount);
        await sendTemplatedNotification(
            "PAYMENT_PARTIAL",
            userId,
            {
              customer_name: customerName,
              order_id: orderId,
              paid_amount: formatAmount(nextPaidAmount),
              remaining_amount: formatAmount(remainingNumeric),
            },
            {orderId, url: orderUrl},
        );
        logInfo(`Sent PAYMENT_PARTIAL notification for ${orderId}`);
      }
    },
);

/**
 * Trigger: Sends WELCOME_MESSAGE when a new customer document is created.
 */
export const onUserWelcomeNotificationTrigger = onDocumentCreated(
    {document: "users/{userId}", region: REGION, database: DATABASE},
    async (event) => {
      const userData = event.data?.data();
      if (!userData) return;

      const userId = event.params.userId;
      const customerName = userData.name || userData.displayName || "Customer";

      try {
        await sendTemplatedNotification(
            "WELCOME_MESSAGE",
            userId,
            {customer_name: customerName},
            {url: "/"},
        );
        await sendAdminTemplatedNotification(
            "ADMIN_NEW_CUSTOMER",
            {
              customer_name: customerName,
              customer_email: userData.email || "No email",
            },
            {severity: "success"},
        );
        logInfo(`Sent WELCOME_MESSAGE notification for user ${userId}`);
      } catch (error) {
        logError("Welcome notification trigger failed:", {
          userId,
          error: error.message,
        });
      }
    },
);

/**
 * Evaluates Pending/Partial orders and sends PAYMENT_REMINDER (upcoming due)
 * or PAYMENT_OVERDUE (past due) notifications at most once per stage per order.
 * @param {Date} now
 * @return {Promise<{remindersSent: number, overdueSent: number}>}
 */
export const processPaymentDueReminders = async (now = new Date()) => {
  const [reminderTplSnap, overdueTplSnap] = await Promise.all([
    db.collection("notification_templates").doc("PAYMENT_REMINDER").get(),
    db.collection("notification_templates").doc("PAYMENT_OVERDUE").get(),
  ]);

  const reminderActive =
    reminderTplSnap.exists && reminderTplSnap.data()?.status === "Active";
  const overdueActive =
    overdueTplSnap.exists && overdueTplSnap.data()?.status === "Active";

  if (!reminderActive && !overdueActive) {
    return {remindersSent: 0, overdueSent: 0};
  }

  const unpaidSnap = await db
      .collection("orders")
      .where("paymentStatus", "in", ["Pending", "Partial"])
      .get();

  let remindersSent = 0;
  let overdueSent = 0;

  for (const docSnap of unpaidSnap.docs) {
    const order = docSnap.data() || {};
    if (normalizeStatus(order.status) === "cancelled") continue;
    if (order.overdueReminderSentAt && order.dueReminderSentAt) continue;

    const userId = order.userId || order.customerId;
    if (!userId) continue;

    const totalNumeric = Number(order.totalAmount ?? order.total ?? 0);
    const paidNumeric = Number(order.paidAmount ?? 0);
    const remainingNumeric = Math.max(0, totalNumeric - paidNumeric);
    if (remainingNumeric <= 0) continue;

    const createdAt = toDateOrNull(order.createdAt) || toDateOrNull(order.orderDate) || now;
    const dueDate = toDateOrNull(order.dueDate) ||
      new Date(createdAt.getTime() + DEFAULT_DUE_DAYS * DAY_MS);

    const orderDocId = docSnap.id;
    const orderId = order.orderId || orderDocId;
    const customerName = order.customerName ||
      order.deliveryAddress?.fullName ||
      "Customer";
    const orderUrl = `/orders/${encodeURIComponent(orderDocId)}`;
    const vars = {
      customer_name: customerName,
      order_id: orderId,
      amount: formatAmount(remainingNumeric),
      due_date: formatDueDate(dueDate),
    };

    const msUntilDue = dueDate.getTime() - now.getTime();

    if (msUntilDue < 0 && overdueActive && !order.overdueReminderSentAt) {
      const res = await sendTemplatedNotification(
          "PAYMENT_OVERDUE",
          userId,
          vars,
          {orderId, url: orderUrl},
      );
      if (res?.success) {
        await db.collection("orders").doc(orderDocId).update({
          overdueReminderSentAt: FieldValue.serverTimestamp(),
        });
        overdueSent += 1;
      }
    } else if (
      msUntilDue >= 0 &&
      msUntilDue <= REMINDER_WINDOW_DAYS * DAY_MS &&
      reminderActive &&
      !order.dueReminderSentAt
    ) {
      const res = await sendTemplatedNotification(
          "PAYMENT_REMINDER",
          userId,
          vars,
          {orderId, url: orderUrl},
      );
      if (res?.success) {
        await db.collection("orders").doc(orderDocId).update({
          dueReminderSentAt: FieldValue.serverTimestamp(),
        });
        remindersSent += 1;
      }
    }
  }

  return {remindersSent, overdueSent};
};

/**
 * Scheduled Trigger: Runs daily at 09:00 Europe/Berlin to notify customers
 * about upcoming and overdue order payments.
 */
export const onPaymentDueReminderTrigger = onSchedule(
    {
      schedule: "0 9 * * *",
      timeZone: "Europe/Berlin",
      region: REGION,
    },
    async () => {
      try {
        const result = await processPaymentDueReminders(new Date());
        logInfo("Payment due reminder job completed", result);
      } catch (error) {
        logError("Payment due reminder job failed:", {error: error.message});
      }
    },
);

const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/**
 * Trigger: Alerts admins when a product's stock drops to low-stock or out-of-stock.
 */
export const onProductAdminAlertTrigger = onDocumentWritten(
    {document: "products/{productId}", region: REGION, database: DATABASE},
    async (event) => {
      const beforeData = event.data?.before?.data();
      const afterData = event.data?.after?.data();
      if (!afterData) return;

      const prevStock = Number(beforeData?.stock ?? beforeData?.quantity ?? Infinity);
      const nextStock = Number(afterData.stock ?? afterData.quantity ?? 0);
      if (!Number.isFinite(nextStock)) return;

      const productName = afterData.name || afterData.title || event.params.productId;
      const sku = afterData.sku || event.params.productId;
      const threshold = Number(
          afterData.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      );

      if (prevStock > 0 && nextStock <= 0) {
        await sendAdminTemplatedNotification(
            "ADMIN_OUT_OF_STOCK",
            {product_name: productName, sku},
            {severity: "danger"},
        );
        logInfo(`Sent ADMIN_OUT_OF_STOCK alert for ${productName}`);
      } else if (prevStock > threshold && nextStock > 0 && nextStock <= threshold) {
        await sendAdminTemplatedNotification(
            "ADMIN_LOW_STOCK",
            {
              product_name: productName,
              sku,
              remaining_stock: String(nextStock),
            },
            {severity: "warning"},
        );
        logInfo(`Sent ADMIN_LOW_STOCK alert for ${productName}`);
      }
    },
);

/**
 * Trigger: Sends an FCM browser push to all active admins whenever a new
 * document is added to admin_notification.
 */
export const onAdminNotificationPushTrigger = onDocumentCreated(
    {
      document: "admin_notification/{notificationId}",
      region: REGION,
      database: DATABASE,
    },
    async (event) => {
      const notif = event.data?.data();
      if (!notif) return;

      const notificationId = event.params.notificationId;
      const title = String(notif.title || "Admin Alert").trim().slice(0, 100);
      const body = String(notif.message || notif.body || "")
          .trim()
          .slice(0, 500);
      if (!body) return;

      try {
        const result = await sendPushToAdmins(
            {
              title,
              body,
              type: notif.templateId || notif.type || "ADMIN_ALERT",
            },
            notificationId,
        );
        logInfo(`Admin push processed for ${notificationId}`, {
          totalTokens: result.totalTokens,
          successCount: result.successCount,
        });
      } catch (error) {
        logError("Admin FCM push failed:", {
          notificationId,
          error: error.message,
        });
      }
    },
);
