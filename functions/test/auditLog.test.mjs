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
import {handleAuditEvent} from "../src/Audit/audit.triggers.js";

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

const makeEvent = (docId, beforeData, afterData) => ({
  params: {docId},
  data: {
    before: beforeData ? {exists: true, data: () => beforeData} : {exists: false},
    after: afterData ? {exists: true, data: () => afterData} : {exists: false},
  },
});

test("handleAuditEvent audits writes on admin-sensitive collections", async () => {
  const entries = [];
  const persist = async (entry) => entries.push(entry);

  await handleAuditEvent(
      makeEvent("admin-1", null, {role: "superadmin", createdBy: "root"}),
      "adminUsers",
      {persist},
  );
  await handleAuditEvent(
      makeEvent("perm-1", {canEdit: false}, {canEdit: true, updatedBy: "root"}),
      "permissions",
      {persist},
  );
  await handleAuditEvent(
      makeEvent("default", {enabled: true}, null),
      "wallet_settings",
      {persist},
  );

  assert.equal(entries.length, 3);
  assert.equal(entries[0].action, "adminUsers.create");
  assert.equal(entries[0].actorId, "root");
  assert.equal(entries[1].action, "permissions.update");
  assert.deepEqual(entries[1].changedFields, ["canEdit", "updatedBy"]);
  assert.equal(entries[2].action, "wallet_settings.delete");
});

test("handleAuditEvent for orders only audits status or paymentStatus changes", async () => {
  const entries = [];
  const persist = async (entry) => entries.push(entry);

  await handleAuditEvent(
      makeEvent("ord-1", null, {status: "new"}),
      "orders",
      {requireOrderStatusChange: true, persist},
  );
  await handleAuditEvent(
      makeEvent("ord-1", {status: "new", note: "a"}, {status: "new", note: "b"}),
      "orders",
      {requireOrderStatusChange: true, persist},
  );
  await handleAuditEvent(
      makeEvent("ord-1", {status: "new"}, {status: "confirmed", updatedBy: "admin-1"}),
      "orders",
      {requireOrderStatusChange: true, persist},
  );
  await handleAuditEvent(
      makeEvent("ord-2", {status: "new", paymentStatus: "Pending"}, {status: "new", paymentStatus: "Paid"}),
      "orders",
      {requireOrderStatusChange: true, persist},
  );

  assert.equal(entries.length, 2);
  assert.equal(entries[0].action, "orders.update");
  assert.equal(entries[0].docId, "ord-1");
  assert.equal(entries[0].actorId, "admin-1");
  assert.equal(entries[1].docId, "ord-2");
});
