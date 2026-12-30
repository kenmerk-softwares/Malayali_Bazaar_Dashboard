/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {db} from "../../shared/config.js";

const productsCollection = db.collection("products");
const subCategoriesCollection = db.collection("subCategory");
const productTypesCollection = db.collection("productTypes");

const isProductReachable = (data = {}) =>
  data.isActive !== false && data.productVisible !== false;

const summarizeProducts = (docs = []) => {
  const activeDocs = docs.filter((doc) => isProductReachable(doc.data()));
  return {
    productCount: activeDocs.length,
    sampleProducts: activeDocs.slice(0, 10).map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        productId: data.productId || "",
        productName: data.productName || "Unnamed Product",
      };
    }),
  };
};

/**
 * Counts active products belonging to a product type.
 * @param {Object} params
 * @return {Promise<{productCount: number, sampleProducts: Array}>}
 */
export const getProductTypeImpact = async ({
  productTypeId,
  productTypeName,
} = {}) => {
  let resolvedName = String(productTypeName || "").trim();
  if (!resolvedName && productTypeId) {
    const typeDoc = await productTypesCollection.doc(productTypeId).get();
    if (typeDoc.exists) {
      resolvedName = String(typeDoc.data()?.productTypeName || "").trim();
    }
  }

  if (!resolvedName) {
    return {productCount: 0, sampleProducts: []};
  }

  const snap = await productsCollection
      .where("productType", "==", resolvedName)
      .get();

  return summarizeProducts(snap.docs);
};

/**
 * Counts active subcategories and active products belonging to a category.
 * @param {Object} params
 * @return {Promise<Object>}
 */
export const getCategoryImpact = async ({categoryId} = {}) => {
  if (!categoryId) {
    return {
      subCategoryCount: 0,
      subCategoryNames: [],
      productCount: 0,
      sampleProducts: [],
    };
  }

  const [subSnap, productSnap] = await Promise.all([
    subCategoriesCollection.where("categoryId", "==", categoryId).get(),
    productsCollection.where("categoryId", "==", categoryId).get(),
  ]);

  const activeSubs = subSnap.docs.filter((doc) => doc.data()?.status !== false);
  const productSummary = summarizeProducts(productSnap.docs);

  return {
    subCategoryCount: activeSubs.length,
    subCategoryNames: activeSubs
        .slice(0, 10)
        .map((doc) => doc.data()?.subCategoryName || "Unnamed Subcategory"),
    ...productSummary,
  };
};

/**
 * Counts active products belonging to a subcategory.
 * @param {Object} params
 * @return {Promise<{productCount: number, sampleProducts: Array}>}
 */
export const getSubCategoryImpact = async ({subCategoryId} = {}) => {
  if (!subCategoryId) {
    return {productCount: 0, sampleProducts: []};
  }

  const productSnap = await productsCollection
      .where("subCategoryId", "==", subCategoryId)
      .get();

  return summarizeProducts(productSnap.docs);
};
