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
  getProductTypeImpact,
  getCategoryImpact,
  getSubCategoryImpact,
} from "./catalog.impact.js";

const REGION = "europe-west1";
const DATABASE = "default";

const buildNotificationMessage = ({
  entityLabel,
  entityName,
  changeType,
  impact,
}) => {
  const parts = [];
  if (impact.subCategoryCount > 0) {
    parts.push(
        `${impact.subCategoryCount} active subcategor${impact.subCategoryCount === 1 ? "y" : "ies"}`,
    );
  }
  if (impact.productCount > 0) {
    parts.push(
        `${impact.productCount} active product${impact.productCount === 1 ? "" : "s"}`,
    );
  }
  const affectedSummary = parts.join(" and ");

  if (changeType === "REENABLED") {
    return {
      title: `${entityLabel} Re-enabled`,
      body: `${entityLabel} "${entityName}" is active again. ${affectedSummary} can now be viewed by customers.`,
    };
  }

  const verb = changeType === "DELETED" ? "deleted" : "disabled";
  return {
    title: `${entityLabel} ${changeType === "DELETED" ? "Deleted" : "Disabled"}`,
    body: `${entityLabel} "${entityName}" was ${verb}. ${affectedSummary} may no longer be visible to customers until re-enabled or reassigned.`,
  };
};

const handleCatalogStatusTrigger = async ({
  event,
  entityType,
  entityLabel,
  entityId,
  getName,
  fetchImpact,
}) => {
  try {
    const beforeSnap = event.data?.before;
    const afterSnap = event.data?.after;
    const existsBefore = beforeSnap?.exists ?? false;
    const existsAfter = afterSnap?.exists ?? false;

    if (!existsBefore) {
      return;
    }

    const beforeData = beforeSnap.data() || {};
    const afterData = existsAfter ? (afterSnap.data() || {}) : null;

    const wasActive = beforeData.status !== false;
    const isNowActive = existsAfter && afterData?.status !== false;

    let changeType = null;
    if (wasActive && !existsAfter) {
      changeType = "DELETED";
    } else if (wasActive && !isNowActive) {
      changeType = "DISABLED";
    } else if (!wasActive && isNowActive) {
      changeType = "REENABLED";
    }

    if (!changeType) {
      return;
    }

    const entityName = getName(afterData || beforeData);
    const impact = await fetchImpact(afterData || beforeData);
    const hasImpact =
      (impact.productCount || 0) > 0 || (impact.subCategoryCount || 0) > 0;

    if (!hasImpact) {
      return;
    }

    const {title, body} = buildNotificationMessage({
      entityLabel,
      entityName,
      changeType,
      impact,
    });

    await db.collection("admin_notification").add({
      title,
      body,
      type: "CATALOG_STATUS",
      entityType,
      entityId,
      entityName,
      changeType,
      affectedProductCount: impact.productCount || 0,
      affectedSubCategoryCount: impact.subCategoryCount || 0,
      sampleProducts: impact.sampleProducts || [],
      status: "Unread",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    logInfo(`Catalog status notification created for ${entityType}:${entityId}`, {
      changeType,
      affectedProductCount: impact.productCount || 0,
      affectedSubCategoryCount: impact.subCategoryCount || 0,
    });
  } catch (error) {
    logError(`Error in catalog status trigger for ${entityType}:${entityId}`, {
      error: error?.message || error,
    });
  }
};

export const onProductTypeStatusTrigger = onDocumentWritten(
    {document: "productTypes/{productTypeId}", region: REGION, database: DATABASE},
    async (event) => {
      const productTypeId = event.params.productTypeId;
      await handleCatalogStatusTrigger({
        event,
        entityType: "productType",
        entityLabel: "Product Type",
        entityId: productTypeId,
        getName: (data) => data.productTypeName || "Unnamed Product Type",
        fetchImpact: (data) =>
          getProductTypeImpact({
            productTypeId,
            productTypeName: data.productTypeName,
          }),
      });
    },
);

export const onCategoryStatusTrigger = onDocumentWritten(
    {document: "category/{categoryId}", region: REGION, database: DATABASE},
    async (event) => {
      const categoryId = event.params.categoryId;
      await handleCatalogStatusTrigger({
        event,
        entityType: "category",
        entityLabel: "Category",
        entityId: categoryId,
        getName: (data) => data.categoryName || "Unnamed Category",
        fetchImpact: () => getCategoryImpact({categoryId}),
      });
    },
);

export const onSubCategoryStatusTrigger = onDocumentWritten(
    {document: "subCategory/{subCategoryId}", region: REGION, database: DATABASE},
    async (event) => {
      const subCategoryId = event.params.subCategoryId;
      await handleCatalogStatusTrigger({
        event,
        entityType: "subCategory",
        entityLabel: "Subcategory",
        entityId: subCategoryId,
        getName: (data) => data.subCategoryName || "Unnamed Subcategory",
        fetchImpact: () => getSubCategoryImpact({subCategoryId}),
      });
    },
);

const isProductReachable = (data = {}) =>
  data.isActive !== false && data.productVisible !== false;

const checkIfProductTypeEmpty = async (productTypeName) => {
  if (!productTypeName) return null;
  const snap = await db.collection("productTypes")
      .where("productTypeName", "==", productTypeName)
      .limit(1)
      .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  if (doc.data()?.status === false) return null;
  const impact = await getProductTypeImpact({productTypeName});
  if (impact.productCount > 0) return null;
  return {
    entityType: "productType",
    entityLabel: "Product Type",
    entityId: doc.id,
    entityName: productTypeName,
    docRef: doc.ref,
  };
};

const checkIfDocParentEmpty = async ({
  collectionName,
  entityType,
  entityLabel,
  entityId,
  nameField,
  fetchImpact,
}) => {
  if (!entityId) return null;
  const doc = await db.collection(collectionName).doc(entityId).get();
  if (!doc.exists || doc.data()?.status === false) return null;
  const impact = await fetchImpact();
  if (impact.productCount > 0) return null;
  return {
    entityType,
    entityLabel,
    entityId,
    entityName: doc.data()?.[nameField] || `Unnamed ${entityLabel}`,
    docRef: doc.ref,
  };
};

export const onProductCatalogImpactTrigger = onDocumentWritten(
    {document: "products/{productId}", region: REGION, database: DATABASE},
    async (event) => {
      const productDocId = event.params.productId;
      try {
        const beforeSnap = event.data?.before;
        const afterSnap = event.data?.after;
        if (!beforeSnap?.exists) return;

        const beforeData = beforeSnap.data() || {};
        if (!isProductReachable(beforeData)) return;

        const existsAfter = afterSnap?.exists ?? false;
        const afterData = existsAfter ? (afterSnap.data() || {}) : {};
        const stillReachable = existsAfter && isProductReachable(afterData);

        const checks = [];
        if (!stillReachable || beforeData.productType !== afterData.productType) {
          checks.push(checkIfProductTypeEmpty(beforeData.productType));
        }
        if (!stillReachable || beforeData.categoryId !== afterData.categoryId) {
          checks.push(checkIfDocParentEmpty({
            collectionName: "category",
            entityType: "category",
            entityLabel: "Category",
            entityId: beforeData.categoryId,
            nameField: "categoryName",
            fetchImpact: () => getCategoryImpact({categoryId: beforeData.categoryId}),
          }));
        }
        if (!stillReachable || beforeData.subCategoryId !== afterData.subCategoryId) {
          checks.push(checkIfDocParentEmpty({
            collectionName: "subCategory",
            entityType: "subCategory",
            entityLabel: "Subcategory",
            entityId: beforeData.subCategoryId,
            nameField: "subCategoryName",
            fetchImpact: () => getSubCategoryImpact({subCategoryId: beforeData.subCategoryId}),
          }));
        }

        if (checks.length === 0) return;

        const emptyParents = (await Promise.all(checks)).filter(Boolean);
        if (emptyParents.length === 0) return;

        const changeType = !existsAfter ?
          "PRODUCT_DELETED" :
          (!stillReachable ? "PRODUCT_DISABLED" : "PRODUCT_REASSIGNED");

        const batch = db.batch();
        emptyParents.forEach((parent) => {
          batch.update(parent.docRef, {
            status: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
        await batch.commit();

        logInfo(`Auto-disabled empty catalog parents for product:${productDocId}`, {
          changeType,
          disabledParents: emptyParents.map(({entityType, entityId, entityName}) => ({
            entityType,
            entityId,
            entityName,
          })),
        });
      } catch (error) {
        logError(`Error in product catalog impact trigger for ${productDocId}`, {
          error: error?.message || error,
        });
      }
    },
);
