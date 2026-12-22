import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../shared/config.js";
import {
  renderTemplateText,
  sendTemplatedNotification,
  clearNotificationTemplateCache,
} from "../src/Notification/notification.js";
import {
  onOrderNotificationTrigger,
  onUserWelcomeNotificationTrigger,
  processPaymentDueReminders,
  onProductAdminAlertTrigger,
  onAdminNotificationPushTrigger,
} from "../src/Notification/notification.triggers.js";

const buildMockDb = (initialDocs = {}) => {
  const store = new Map(Object.entries(initialDocs));

  const makeSnap = (path, data) => ({
    id: path.split("/").pop(),
    exists: data !== undefined,
    data: () => (data ? structuredClone(data) : undefined),
  });

  const makeCollection = (colPath) => ({
    doc: (id) =>
      makeDocRef(id ? `${colPath}/${id}` : `${colPath}/auto_${store.size + 1}`),
    get: async () => {
      const docs = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(`${colPath}/`)) continue;
        if (k.slice(colPath.length + 1).includes("/")) continue;
        docs.push(makeSnap(k, v));
      }
      return {docs};
    },
    where: (field, op, value) => ({
      get: async () => {
        const docs = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(`${colPath}/`)) continue;
          if (k.slice(colPath.length + 1).includes("/")) continue;
          const matches = op === "in" ?
            Array.isArray(value) && value.includes(v[field]) :
            v[field] === value;
          if (matches) docs.push(makeSnap(k, v));
        }
        return {docs};
      },
    }),
    add: async (data) => {
      const ref = makeDocRef(`${colPath}/auto_${store.size + 1}`);
      await ref.set(data);
      return ref;
    },
  });

  const makeDocRef = (path) => ({
    id: path.split("/").pop(),
    path,
    collection: (subCol) => makeCollection(`${path}/${subCol}`),
    get: async () => makeSnap(path, store.get(path)),
    set: async (data, opts = {}) => {
      const prev = opts.merge ? (store.get(path) || {}) : {};
      store.set(path, structuredClone({...prev, ...data}));
    },
    update: async (data) => {
      const prev = store.get(path) || {};
      store.set(path, structuredClone({...prev, ...data}));
    },
  });

  return {
    store,
    collection: makeCollection,
  };
};

test.beforeEach(() => {
  clearNotificationTemplateCache();
});

test("renderTemplateText replaces {{variables}} and preserves missing keys", () => {
  const rendered = renderTemplateText(
      "Hi {{ customer_name }}, order #{{order_id}} is {{unknown}}",
      {customer_name: "Asha", order_id: "ORD-101"},
  );
  assert.equal(rendered, "Hi Asha, order #ORD-101 is {{unknown}}");
});

test("sendTemplatedNotification skips inactive or missing templates", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "notification_templates/INACTIVE_TPL": {
      title: "Hi",
      message: "Body",
      status: "Inactive",
    },
  });
  db.collection = mockDb.collection;

  try {
    const missingRes = await sendTemplatedNotification("MISSING_TPL", "user1", {});
    assert.equal(missingRes.skipped, true);
    assert.equal(missingRes.reason, "Template not found");

    const inactiveRes = await sendTemplatedNotification("INACTIVE_TPL", "user1", {});
    assert.equal(inactiveRes.skipped, true);
    assert.equal(inactiveRes.reason, "Template is inactive");
  } finally {
    db.collection = originalCollection;
  }
});

test("onOrderNotificationTrigger sends ORDER_PLACED, status, and payment notifications", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "notification_templates/ORDER_PLACED": {
      title: "Order Placed",
      message: "Hi {{customer_name}}, order #{{order_id}} total {{total_amount}}",
      status: "Active",
    },
    "notification_templates/ORDER_DISPATCHED": {
      title: "Dispatched",
      message: "Hi {{customer_name}}, #{{order_id}} track {{tracking_number}}",
      status: "Active",
    },
    "notification_templates/PAYMENT_SUCCESSFUL": {
      title: "Paid",
      message: "Hi {{customer_name}}, paid {{amount}} for #{{order_id}} tx {{transaction_id}}",
      status: "Active",
    },
    "users/user1": {
      name: "Asha",
      fcmToken: {},
    },
  });
  db.collection = mockDb.collection;

  const makeEvent = (before, after, orderId = "doc1") => ({
    params: {orderId},
    data: {
      before: {data: () => before},
      after: {data: () => after},
    },
  });

  try {
    await onOrderNotificationTrigger.run(
        makeEvent(undefined, {
          userId: "user1",
          orderId: "ORD-55",
          customerName: "Asha",
          totalAmount: 42.5,
          status: "new",
          paymentStatus: "Pending",
        }),
    );

    await onOrderNotificationTrigger.run(
        makeEvent(
            {
              userId: "user1",
              orderId: "ORD-55",
              customerName: "Asha",
              totalAmount: 42.5,
              status: "new",
              paymentStatus: "Pending",
            },
            {
              userId: "user1",
              orderId: "ORD-55",
              customerName: "Asha",
              totalAmount: 42.5,
              status: "dispatch",
              trackingNumber: "TRK-9",
              paymentStatus: "Paid",
              transactionId: "TX-1",
            },
        ),
    );

    const saved = [...mockDb.store.entries()]
        .filter(([k]) => k.startsWith("users/user1/notifications/"))
        .map(([, v]) => v);

    assert.equal(saved.length, 3);
    assert.equal(saved[0].type, "ORDER_PLACED");
    assert.equal(saved[0].read, false);
    assert.equal(saved[0].body, "Hi Asha, order #ORD-55 total €42.50");
    assert.equal(saved[1].type, "ORDER_DISPATCHED");
    assert.equal(saved[1].body, "Hi Asha, #ORD-55 track TRK-9");
    assert.equal(saved[2].type, "PAYMENT_SUCCESSFUL");
    assert.equal(saved[2].body, "Hi Asha, paid €42.50 for #ORD-55 tx TX-1");
  } finally {
    db.collection = originalCollection;
  }
});

test("onUserWelcomeNotificationTrigger sends WELCOME_MESSAGE on user create", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "notification_templates/WELCOME_MESSAGE": {
      title: "Welcome!",
      message: "Hi {{customer_name}}, welcome!",
      status: "Active",
    },
    "users/user2": {
      name: "Ravi",
      fcmToken: {},
    },
  });
  db.collection = mockDb.collection;

  try {
    await onUserWelcomeNotificationTrigger.run({
      params: {userId: "user2"},
      data: {data: () => ({name: "Ravi"})},
    });

    const saved = [...mockDb.store.entries()]
        .filter(([k]) => k.startsWith("users/user2/notifications/"))
        .map(([, v]) => v);

    assert.equal(saved.length, 1);
    assert.equal(saved[0].type, "WELCOME_MESSAGE");
    assert.equal(saved[0].body, "Hi Ravi, welcome!");
  } finally {
    db.collection = originalCollection;
  }
});

test("onOrderNotificationTrigger sends PAYMENT_PARTIAL on partial payment", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "notification_templates/PAYMENT_PARTIAL": {
      title: "Partial Payment",
      message: "Hi {{customer_name}}, paid {{paid_amount}} on #{{order_id}}, due {{remaining_amount}}",
      status: "Active",
    },
    "users/user3": {
      name: "Meera",
      fcmToken: {},
    },
  });
  db.collection = mockDb.collection;

  try {
    await onOrderNotificationTrigger.run({
      params: {orderId: "doc3"},
      data: {
        before: {
          data: () => ({
            userId: "user3",
            orderId: "ORD-77",
            customerName: "Meera",
            totalAmount: 100,
            paidAmount: 0,
            paymentStatus: "Pending",
          }),
        },
        after: {
          data: () => ({
            userId: "user3",
            orderId: "ORD-77",
            customerName: "Meera",
            totalAmount: 100,
            paidAmount: 40,
            paymentStatus: "Partial",
          }),
        },
      },
    });

    const saved = [...mockDb.store.entries()]
        .filter(([k]) => k.startsWith("users/user3/notifications/"))
        .map(([, v]) => v);

    assert.equal(saved.length, 1);
    assert.equal(saved[0].type, "PAYMENT_PARTIAL");
    assert.equal(saved[0].body, "Hi Meera, paid €40.00 on #ORD-77, due €60.00");
  } finally {
    db.collection = originalCollection;
  }
});

test("processPaymentDueReminders sends PAYMENT_REMINDER and PAYMENT_OVERDUE once", async () => {
  const originalCollection = db.collection;
  const now = new Date("2026-12-10T09:00:00Z");
  const mockDb = buildMockDb({
    "notification_templates/PAYMENT_REMINDER": {
      title: "Reminder",
      message: "Hi {{customer_name}}, {{amount}} for #{{order_id}} due {{due_date}}",
      status: "Active",
    },
    "notification_templates/PAYMENT_OVERDUE": {
      title: "Overdue",
      message: "Hi {{customer_name}}, {{amount}} for #{{order_id}} was due {{due_date}}",
      status: "Active",
    },
    "users/u_due": {name: "Kiran", fcmToken: {}},
    "users/u_over": {name: "Neha", fcmToken: {}},
    "orders/o_due": {
      userId: "u_due",
      orderId: "ORD-10",
      customerName: "Kiran",
      totalAmount: 50,
      paidAmount: 10,
      paymentStatus: "Partial",
      status: "delivered",
      dueDate: "2026-12-11T09:00:00Z",
    },
    "orders/o_over": {
      userId: "u_over",
      orderId: "ORD-11",
      customerName: "Neha",
      totalAmount: 80,
      paidAmount: 0,
      paymentStatus: "Pending",
      status: "delivered",
      dueDate: "2026-12-08T09:00:00Z",
    },
    "orders/o_cancelled": {
      userId: "u_over",
      orderId: "ORD-12",
      customerName: "Neha",
      totalAmount: 20,
      paymentStatus: "Pending",
      status: "cancelled",
      dueDate: "2026-12-08T09:00:00Z",
    },
  });
  db.collection = mockDb.collection;

  try {
    const first = await processPaymentDueReminders(now);
    assert.deepEqual(first, {remindersSent: 1, overdueSent: 1});

    // Running again should not duplicate already-sent reminders
    const second = await processPaymentDueReminders(now);
    assert.deepEqual(second, {remindersSent: 0, overdueSent: 0});
  } finally {
    db.collection = originalCollection;
  }
});

test("processPaymentDueReminders skips querying orders when both templates are inactive", async () => {
  const originalCollection = db.collection;
  const now = new Date("2026-12-10T09:00:00Z");
  const mockDb = buildMockDb({
    "notification_templates/PAYMENT_REMINDER": {
      title: "Reminder",
      message: "Hi",
      status: "Inactive",
    },
    "notification_templates/PAYMENT_OVERDUE": {
      title: "Overdue",
      message: "Hi",
      status: "Inactive",
    },
  });

  let ordersQueried = false;
  db.collection = (colPath) => {
    if (colPath === "orders") {
      ordersQueried = true;
    }
    return mockDb.collection(colPath);
  };

  try {
    const res = await processPaymentDueReminders(now);
    assert.deepEqual(res, {remindersSent: 0, overdueSent: 0});
    assert.equal(ordersQueried, false);
  } finally {
    db.collection = originalCollection;
  }
});

test("processPaymentDueReminders only sends active template stage", async () => {
  const originalCollection = db.collection;
  const now = new Date("2026-12-10T09:00:00Z");
  const mockDb = buildMockDb({
    "notification_templates/PAYMENT_REMINDER": {
      title: "Reminder",
      message: "Hi {{customer_name}}",
      status: "Inactive",
    },
    "notification_templates/PAYMENT_OVERDUE": {
      title: "Overdue",
      message: "Hi {{customer_name}}, {{amount}} for #{{order_id}} was due {{due_date}}",
      status: "Active",
    },
    "users/u_due": {name: "Kiran", fcmToken: {}},
    "users/u_over": {name: "Neha", fcmToken: {}},
    "orders/o_due": {
      userId: "u_due",
      orderId: "ORD-10",
      customerName: "Kiran",
      totalAmount: 50,
      paidAmount: 10,
      paymentStatus: "Partial",
      status: "delivered",
      dueDate: "2026-12-11T09:00:00Z",
    },
    "orders/o_over": {
      userId: "u_over",
      orderId: "ORD-11",
      customerName: "Neha",
      totalAmount: 80,
      paidAmount: 0,
      paymentStatus: "Pending",
      status: "delivered",
      dueDate: "2026-12-08T09:00:00Z",
    },
  });
  db.collection = mockDb.collection;

  try {
    const res = await processPaymentDueReminders(now);
    assert.deepEqual(res, {remindersSent: 0, overdueSent: 1});
  } finally {
    db.collection = originalCollection;
  }
});

test("admin alerts fire for low stock, out of stock, cancel, payment fail, and new customer", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "notification_templates/ADMIN_LOW_STOCK": {
      title: "Low Stock: {{product_name}}",
      message: "{{product_name}} ({{sku}}) left: {{remaining_stock}}",
      status: "Active",
    },
    "notification_templates/ADMIN_OUT_OF_STOCK": {
      title: "Out of Stock: {{product_name}}",
      message: "{{product_name}} ({{sku}}) is 0",
      status: "Active",
    },
    "notification_templates/ADMIN_ORDER_CANCELLED": {
      title: "Cancelled #{{order_id}}",
      message: "{{customer_name}} {{total_amount}} {{cancellation_reason}}",
      status: "Active",
    },
    "notification_templates/ADMIN_PAYMENT_FAILED": {
      title: "Payment Failed #{{order_id}}",
      message: "{{customer_name}} {{amount}}",
      status: "Active",
    },
    "notification_templates/ADMIN_NEW_CUSTOMER": {
      title: "New Customer",
      message: "{{customer_name}} ({{customer_email}})",
      status: "Active",
    },
    "users/u_admin_test": {name: "Anu", email: "anu@example.com", fcmToken: {}},
  });
  db.collection = mockDb.collection;

  try {
    await onProductAdminAlertTrigger.run({
      params: {productId: "p1"},
      data: {
        before: {data: () => ({name: "Matta Rice", sku: "MR-5", stock: 8})},
        after: {data: () => ({name: "Matta Rice", sku: "MR-5", stock: 3})},
      },
    });

    await onProductAdminAlertTrigger.run({
      params: {productId: "p1"},
      data: {
        before: {data: () => ({name: "Matta Rice", sku: "MR-5", stock: 3})},
        after: {data: () => ({name: "Matta Rice", sku: "MR-5", stock: 0})},
      },
    });

    await onOrderNotificationTrigger.run({
      params: {orderId: "doc_c"},
      data: {
        before: {
          data: () => ({
            userId: "u_admin_test",
            orderId: "ORD-90",
            customerName: "Anu",
            totalAmount: 30,
            status: "processing",
            paymentStatus: "Pending",
          }),
        },
        after: {
          data: () => ({
            userId: "u_admin_test",
            orderId: "ORD-90",
            customerName: "Anu",
            totalAmount: 30,
            status: "cancelled",
            cancellationReason: "Out of stock",
            paymentStatus: "Failed",
          }),
        },
      },
    });

    await onUserWelcomeNotificationTrigger.run({
      params: {userId: "u_admin_test"},
      data: {data: () => ({name: "Anu", email: "anu@example.com"})},
    });

    const adminAlerts = [...mockDb.store.entries()]
        .filter(([k]) => k.startsWith("admin_notification/"))
        .map(([, v]) => v);

    assert.equal(adminAlerts.length, 5);
    assert.deepEqual(
        adminAlerts.map((a) => a.templateId),
        [
          "ADMIN_LOW_STOCK",
          "ADMIN_OUT_OF_STOCK",
          "ADMIN_ORDER_CANCELLED",
          "ADMIN_PAYMENT_FAILED",
          "ADMIN_NEW_CUSTOMER",
        ],
    );
    assert.equal(adminAlerts[0].status, "Unread");
    assert.equal(adminAlerts[0].read, false);
  } finally {
    db.collection = originalCollection;
  }
});

test("onAdminNotificationPushTrigger processes adminUsers without crashing", async () => {
  const originalCollection = db.collection;
  const mockDb = buildMockDb({
    "adminUsers/a_inactive": {
      status: false,
      fcmToken: {web: ["tok-inactive"]},
    },
    "adminUsers/a_active_notok": {
      status: true,
      fcmToken: {},
    },
  });
  db.collection = mockDb.collection;

  try {
    await onAdminNotificationPushTrigger.run({
      params: {notificationId: "notif_1"},
      data: {
        data: () => ({
          title: "Low Stock Alert",
          message: "Matta Rice has 3 left.",
          templateId: "ADMIN_LOW_STOCK",
        }),
      },
    });
  } finally {
    db.collection = originalCollection;
  }
});


test("sendTemplatedNotification caches template reads across calls", async () => {
  const originalCollection = db.collection;
  let templateReads = 0;
  const mockDb = buildMockDb({
    "notification_templates/CACHED_TPL": {
      title: "Hello",
      message: "Hi {{name}}",
      status: "Active",
    },
    "users/u_cache": {name: "Asha", fcmToken: {}},
  });

  db.collection = (colPath) => {
    const col = mockDb.collection(colPath);
    if (colPath !== "notification_templates") return col;
    return {
      ...col,
      doc: (id) => {
        const docRef = col.doc(id);
        return {
          ...docRef,
          get: async () => {
            templateReads += 1;
            return docRef.get();
          },
        };
      },
    };
  };

  try {
    await sendTemplatedNotification("CACHED_TPL", "u_cache", {name: "Asha"});
    await sendTemplatedNotification("CACHED_TPL", "u_cache", {name: "Asha"});
    assert.equal(templateReads, 1);

    clearNotificationTemplateCache();
    await sendTemplatedNotification("CACHED_TPL", "u_cache", {name: "Asha"});
    assert.equal(templateReads, 2);
  } finally {
    db.collection = originalCollection;
  }
});


test("onOrderNotificationTrigger reads users/{userId} at most once on new order when email is empty", async () => {
  const originalCollection = db.collection;
  let userReads = 0;
  const mockDb = buildMockDb({
    "notification_templates/ORDER_PLACED": {
      title: "Order Placed",
      message: "Hi {{customer_name}}, #{{order_id}} total {{total_amount}}",
      status: "Active",
    },
    "users/u_single_read": {
      name: "Ravi",
      email: "",
      fcmToken: {},
    },
  });

  db.collection = (colPath) => {
    const col = mockDb.collection(colPath);
    if (colPath !== "users") return col;
    return {
      ...col,
      doc: (id) => {
        const docRef = col.doc(id);
        return {
          ...docRef,
          get: async () => {
            userReads += 1;
            return docRef.get();
          },
        };
      },
    };
  };

  try {
    await onOrderNotificationTrigger.run({
      params: {orderId: "ord_single"},
      data: {
        before: {data: () => undefined},
        after: {
          data: () => ({
            userId: "u_single_read",
            orderId: "ORD-101",
            customerName: "Ravi",
            totalAmount: 20,
          }),
        },
      },
    });
    assert.equal(userReads, 1);
  } finally {
    db.collection = originalCollection;
  }
});
