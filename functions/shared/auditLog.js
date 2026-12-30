/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {logger} from "firebase-functions";
import {db} from "./config.js";

const DEFAULT_TTL_DAYS = 90;
const MAX_STRING_LEN = 500;
const MAX_META_BYTES = 8192;

const SENSITIVE_KEY_PATTERN = /pass(word)?|secret|token|apikey|api_key|auth(orization)?|cookie|private_key|signature/i;

export const NOISY_ONLY_FIELDS = new Set([
  "fcmToken",
  "updatedAt",
  "lastLogin",
  "lastActive",
]);

/**
 * Returns true if an update only touched noisy background/sync fields.
 * @param {string[]} changedFields
 * @return {boolean}
 */
export const isNoisyOnlyUpdate = (changedFields = []) => {
  if (!Array.isArray(changedFields) || changedFields.length === 0) {
    return false;
  }
  return changedFields.every((field) => NOISY_ONLY_FIELDS.has(field));
};

export const EXCLUDED_AUDIT_COLLECTIONS = new Set([
  "audit_logs",
  "analytics",
  "analytics_time_series",
  "analytics_products",
  "analytics_vendors",
  "analytics_purchase_bills",
  "counters",
  "cart",
  "payment_webhook_events",
  "pending_checkouts",
]);

/**
 * Returns true if writes to the given top-level collection should be audited.
 * @param {string} collectionName
 * @return {boolean}
 */
export const shouldAuditCollection = (collectionName) => {
  if (!collectionName || typeof collectionName !== "string") {
    return false;
  }
  return !EXCLUDED_AUDIT_COLLECTIONS.has(collectionName);
};

const normalizeForCompare = (val) => {
  if (val === null || val === undefined) {
    return val;
  }
  if (typeof val.toMillis === "function") {
    return val.toMillis();
  }
  if (val instanceof Date) {
    return val.getTime();
  }
  if (Array.isArray(val)) {
    return val.map(normalizeForCompare);
  }
  if (typeof val === "object") {
    const out = {};
    Object.keys(val).sort().forEach((k) => {
      out[k] = normalizeForCompare(val[k]);
    });
    return out;
  }
  return val;
};

/**
 * Computes top-level keys that changed between beforeData and afterData.
 * @param {Object|null} beforeData
 * @param {Object|null} afterData
 * @return {string[]}
 */
export const getChangedFields = (beforeData, afterData) => {
  if (!beforeData || !afterData) {
    return [];
  }
  const keys = new Set([
    ...Object.keys(beforeData),
    ...Object.keys(afterData),
  ]);
  const changed = [];
  keys.forEach((key) => {
    const prev = JSON.stringify(normalizeForCompare(beforeData[key]));
    const next = JSON.stringify(normalizeForCompare(afterData[key]));
    if (prev !== next) {
      changed.push(key);
    }
  });
  return changed.sort();
};

const sanitizeValue = (val, depth = 0) => {
  if (val === null || val === undefined) {
    return null;
  }
  if (depth > 4) {
    return "[Truncated]";
  }
  if (typeof val === "string") {
    return val.length > MAX_STRING_LEN ?
      `${val.slice(0, MAX_STRING_LEN)}...[truncated]` :
      val;
  }
  if (typeof val === "number" || typeof val === "boolean") {
    return val;
  }
  if (typeof val.toDate === "function") {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof val === "object") {
    const sanitized = {};
    Object.keys(val).slice(0, 50).forEach((key) => {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = "[REDACTED]";
      } else {
        sanitized[key] = sanitizeValue(val[key], depth + 1);
      }
    });
    return sanitized;
  }
  return String(val);
};

/**
 * Sanitizes and bounds metadata size before storing in Firestore.
 * @param {Object} meta
 * @return {Object}
 */
export const sanitizeMeta = (meta = {}) => {
  if (!meta || typeof meta !== "object") {
    return {};
  }
  const clean = sanitizeValue(meta, 0);
  const serialized = JSON.stringify(clean);
  if (serialized.length <= MAX_META_BYTES) {
    return clean;
  }
  return {
    truncated: true,
    preview: serialized.slice(0, MAX_META_BYTES),
  };
};

/**
 * Builds an audit_logs document payload.
 * @param {Object} entry
 * @return {Object}
 */
export const buildAuditPayload = (entry = {}) => {
  const ttlDays = Number.isFinite(entry.ttlDays) && entry.ttlDays > 0 ?
    entry.ttlDays :
    DEFAULT_TTL_DAYS;
  const expiresAtDate = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  return {
    level: entry.level || "info",
    category: entry.category || "system",
    action: entry.action || "unknown",
    message: String(entry.message || "").slice(0, MAX_STRING_LEN),
    collection: entry.collection || null,
    docId: entry.docId || null,
    operation: entry.operation || null,
    changedFields: Array.isArray(entry.changedFields) ? entry.changedFields : [],
    actorId: entry.actorId || null,
    targetId: entry.targetId || null,
    meta: sanitizeMeta(entry.meta || {}),
    createdAt: FieldValue.serverTimestamp(),
    expiresAt: Timestamp.fromDate(expiresAtDate),
  };
};

/**
 * Persists an audit log entry to Firestore without throwing on failure.
 * @param {Object} entry
 * @param {Object} [firestoreDb]
 * @return {Promise<string|null>}
 */
export const persistLog = async (entry, firestoreDb = db) => {
  try {
    const payload = buildAuditPayload(entry);
    const ref = await firestoreDb.collection("audit_logs").add(payload);
    return ref.id;
  } catch (err) {
    logger.warn("Failed to persist audit log to Firestore", {
      error: err && err.message ? err.message : String(err),
      action: entry ? entry.action : null,
    });
    return null;
  }
};
