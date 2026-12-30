/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {onDocumentUpdated, onDocumentWritten} from "firebase-functions/v2/firestore";
import {
  getChangedFields,
  isNoisyOnlyUpdate,
  persistLog,
} from "../../shared/auditLog.js";

const REGION = "europe-west1";
const DATABASE = "default";
const ORDER_STATUS_FIELDS = new Set(["status", "paymentStatus"]);

const extractActorId = (afterData, beforeData) => {
  if (afterData) {
    if (afterData.updatedBy) return afterData.updatedBy;
    if (afterData.createdBy) return afterData.createdBy;
    if (afterData.actorId) return afterData.actorId;
  }
  if (beforeData && beforeData.updatedBy) {
    return beforeData.updatedBy;
  }
  return null;
};

/**
 * Processes a Firestore trigger event and persists an audit log entry when applicable.
 * @param {Object} event
 * @param {string} collection
 * @param {Object} [options]
 * @param {boolean} [options.requireOrderStatusChange=false]
 * @param {Function} [options.persist=persistLog]
 * @return {Promise<void>}
 */
export const handleAuditEvent = async (
    event,
    collection,
    {requireOrderStatusChange = false, persist = persistLog} = {},
) => {
  const docId = event.params ? event.params.docId : "";

  const beforeSnap = event.data ? event.data.before : null;
  const afterSnap = event.data ? event.data.after : null;
  const beforeData = beforeSnap && beforeSnap.exists ? beforeSnap.data() : null;
  const afterData = afterSnap && afterSnap.exists ? afterSnap.data() : null;

  if (!beforeData && !afterData) {
    return;
  }

  let operation = "update";
  let changedFields = [];

  if (!beforeData || !afterData) {
    if (requireOrderStatusChange) {
      return;
    }
    operation = !beforeData ? "create" : "delete";
  } else {
    changedFields = getChangedFields(beforeData, afterData);
    if (changedFields.length === 0 || isNoisyOnlyUpdate(changedFields)) {
      return;
    }
    if (requireOrderStatusChange && !changedFields.some((field) => ORDER_STATUS_FIELDS.has(field))) {
      return;
    }
  }

  const actorId = extractActorId(afterData, beforeData);

  await persist({
    level: "info",
    category: "firestore",
    action: `${collection}.${operation}`,
    message: `${operation} ${collection}/${docId}`,
    collection,
    docId,
    operation,
    changedFields,
    actorId,
    targetId: docId,
    meta: {
      changedFields,
    },
  });
};

const createCollectionAuditTrigger = (collection, options = {}) => {
  const triggerFn = options.requireOrderStatusChange ? onDocumentUpdated : onDocumentWritten;
  return triggerFn(
      {
        document: `${collection}/{docId}`,
        region: REGION,
        database: DATABASE,
      },
      (event) => handleAuditEvent(event, collection, options),
  );
};

export const onAdminUsersAuditTrigger = createCollectionAuditTrigger("adminUsers");
export const onPermissionsAuditTrigger = createCollectionAuditTrigger("permissions");
export const onWalletSettingsAuditTrigger = createCollectionAuditTrigger("wallet_settings");
export const onOrderStatusAuditTrigger = createCollectionAuditTrigger("orders", {
  requireOrderStatusChange: true,
});
