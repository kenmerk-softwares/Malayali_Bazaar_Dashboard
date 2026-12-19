/* eslint-disable max-len */
import assert from "node:assert/strict";
import test from "node:test";
import {
  shouldAuditCollection,
  getChangedFields,
  isNoisyOnlyUpdate,
  sanitizeMeta,
  buildAuditPayload,
  persistLog,
} from "../shared/auditLog.js";

test("shouldAuditCollection excludes audit_logs and derived/high-churn collections", () => {
  assert.equal(shouldAuditCollection("audit_logs"), false);
  assert.equal(shouldAuditCollection("analytics"), false);
  assert.equal(shouldAuditCollection("analytics_time_series"), false);
  assert.equal(shouldAuditCollection("counters"), false);
  assert.equal(shouldAuditCollection("cart"), false);
  assert.equal(shouldAuditCollection("payment_webhook_events"), false);
  assert.equal(shouldAuditCollection("pending_checkouts"), false);
  assert.equal(shouldAuditCollection(""), false);

  assert.equal(shouldAuditCollection("orders"), true);
  assert.equal(shouldAuditCollection("products"), true);
  assert.equal(shouldAuditCollection("promocodes"), true);
  assert.equal(shouldAuditCollection("app_settings"), true);
});

test("getChangedFields returns sorted differing top-level keys", () => {
  const before = {name: "Rice", price: 10, stock: 5, meta: {a: 1}};
  const after = {name: "Rice", price: 12, stock: 5, meta: {a: 2}, active: true};

  assert.deepEqual(getChangedFields(before, after), ["active", "meta", "price"]);
  assert.deepEqual(getChangedFields(before, {...before}), []);
  assert.deepEqual(getChangedFields(null, after), []);
});

test("isNoisyOnlyUpdate skips fcmToken/timestamp-only updates", () => {
  assert.equal(isNoisyOnlyUpdate(["fcmToken", "updatedAt"]), true);
  assert.equal(isNoisyOnlyUpdate(["lastActive"]), true);
  assert.equal(isNoisyOnlyUpdate(["fcmToken", "status"]), false);
  assert.equal(isNoisyOnlyUpdate([]), false);
});

test("sanitizeMeta redacts sensitive keys and truncates long strings", () => {
  const longText = "x".repeat(600);
  const clean = sanitizeMeta({
    apiKey: "secret-123",
    password: "pw",
    nested: {token: "tok", ok: "value"},
    notes: longText,
  });

  assert.equal(clean.apiKey, "[REDACTED]");
  assert.equal(clean.password, "[REDACTED]");
  assert.equal(clean.nested.token, "[REDACTED]");
  assert.equal(clean.nested.ok, "value");
  assert.ok(clean.notes.endsWith("...[truncated]"));
  assert.ok(clean.notes.length < 520);
});

test("buildAuditPayload populates required fields and expiresAt", () => {
  const payload = buildAuditPayload({
    level: "warn",
    category: "firestore",
    action: "products.update",
    message: "update products/p1",
    collection: "products",
    docId: "p1",
    operation: "update",
    changedFields: ["price"],
    actorId: "admin-1",
    targetId: "p1",
  });

  assert.equal(payload.level, "warn");
  assert.equal(payload.collection, "products");
  assert.equal(payload.operation, "update");
  assert.deepEqual(payload.changedFields, ["price"]);
  assert.equal(payload.actorId, "admin-1");
  assert.ok(payload.expiresAt);
  assert.ok(payload.createdAt);
});

test("persistLog writes to audit_logs and never throws on Firestore error", async () => {
  let capturedCollection = null;
  let capturedPayload = null;
  const mockDb = {
    collection: (name) => {
      capturedCollection = name;
      return {
        add: async (data) => {
          capturedPayload = data;
          return {id: "log-123"};
        },
      };
    },
  };

  const id = await persistLog(
      {
        action: "orders.create",
        message: "create orders/o1",
        collection: "orders",
        docId: "o1",
        operation: "create",
      },
      mockDb,
  );

  assert.equal(id, "log-123");
  assert.equal(capturedCollection, "audit_logs");
  assert.equal(capturedPayload.action, "orders.create");

  const failingDb = {
    collection: () => ({
      add: async () => {
        throw new Error("Firestore unavailable");
      },
    }),
  };

  const failedId = await persistLog({action: "orders.create"}, failingDb);
  assert.equal(failedId, null);
});
