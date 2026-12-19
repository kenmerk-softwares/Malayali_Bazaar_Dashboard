/* eslint-disable max-len */
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {
  shouldAuditCollection,
  getChangedFields,
  isNoisyOnlyUpdate,
  persistLog,
} from "../../shared/auditLog.js";

const REGION = "europe-west1";
const DATABASE = "default";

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

export const onFirestoreWriteAuditTrigger = onDocumentWritten(
    {
      document: "{collection}/{docId}",
      region: REGION,
      database: DATABASE,
    },
    async (event) => {
      const collection = event.params ? event.params.collection : "";
      const docId = event.params ? event.params.docId : "";

      if (!shouldAuditCollection(collection)) {
        return;
      }

      const beforeSnap = event.data ? event.data.before : null;
      const afterSnap = event.data ? event.data.after : null;
      const beforeData = beforeSnap && beforeSnap.exists ? beforeSnap.data() : null;
      const afterData = afterSnap && afterSnap.exists ? afterSnap.data() : null;

      if (!beforeData && !afterData) {
        return;
      }

      let operation = "update";
      let changedFields = [];

      if (!beforeData) {
        operation = "create";
      } else if (!afterData) {
        operation = "delete";
      } else {
        changedFields = getChangedFields(beforeData, afterData);
        if (changedFields.length === 0 || isNoisyOnlyUpdate(changedFields)) {
          return;
        }
      }

      const actorId = extractActorId(afterData, beforeData);

      await persistLog({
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
    },
);
