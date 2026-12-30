/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {onCall, HttpsError} from "firebase-functions/v2/https";
import {logger} from "firebase-functions";
import Joi from "joi";
import {db} from "../../shared/config.js";

const PRODUCT_SEARCH_LIMIT = 50;

const optionalPriceField = Joi.alternatives()
    .try(
        Joi.number().min(0),
        Joi.string().trim().allow("", null),
    )
    .optional();

const searchProductsSchema = Joi.object({
  search_text: Joi.string().trim().allow("", null).default(""),
  categoryId: Joi.string().trim().allow("", null).default(""),
  subCategoryId: Joi.string().trim().allow("", null).default(""),
  productTypeId: Joi.string().trim().allow("", null).default(""),
  brandId: Joi.string().trim().allow("", null).default(""),
  minMrp: optionalPriceField,
  maxMrp: optionalPriceField,
  startAfter: Joi.string().trim().allow("", null).default(""),
}).custom((value, helpers) => {
  const min = parseOptionalNumber(value.minMrp);
  const max = parseOptionalNumber(value.maxMrp);

  if (Number.isNaN(min) || Number.isNaN(max)) {
    return helpers.message(
        "minMrp and maxMrp must be valid non-negative numbers.",
    );
  }

  if (min !== null && max !== null && min > max) {
    return helpers.message("minMrp cannot be greater than maxMrp.");
  }

  return {
    ...value,
    minMrp: min,
    maxMrp: max,
  };
}, "MRP range validation");

const parseOptionalNumber = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return Number.NaN;
  }
  return num;
};

const validateSearchInput = (data) => {
  const {error, value} = searchProductsSchema.validate(data || {}, {
    abortEarly: false,
    stripUnknown: true,
    convert: true,
  });

  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message),
    };
  }

  return {
    success: true,
    data: value,
  };
};

const getProductSearchKey = (product = {}) =>
  String(product.searchKey || product.productName || "").toLowerCase();

const getOrderValue = (product = {}) => {
  const num = Number(product.order);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
};

const searchProducts = onCall({region: "europe-west1"}, async (req) => {
  try {
    const validationResult = validateSearchInput(req.data || {});
    if (!validationResult.success) return validationResult;

    const data = validationResult.data;
    const searchTerm = String(data.search_text || "").trim().toLowerCase();
    const categoryId = String(data.categoryId || "").trim();
    const subCategoryId = String(data.subCategoryId || "").trim();
    const productTypeId = String(data.productTypeId || "").trim();
    const brandId = String(data.brandId || "").trim();
    const startAfterId = String(data.startAfter || "").trim();
    const {minMrp, maxMrp} = data;

    let query = db
        .collection("products")
        .where("isActive", "==", true);

    if (categoryId) {
      query = query.where("categoryId", "==", categoryId);
    }

    if (subCategoryId) {
      query = query.where("subCategoryId", "==", subCategoryId);
    }

    if (productTypeId) {
      query = query.where("productTypeId", "==", productTypeId);
    }

    if (brandId) {
      query = query.where("brandId", "==", brandId);
    }

    query = query.orderBy("order", "asc");

    const hasPriceFilter = minMrp !== null || maxMrp !== null;
    const isFirestorePaginated = !searchTerm && !hasPriceFilter;

    if (isFirestorePaginated) {
      if (startAfterId) {
        const startAfterDoc = await db
            .collection("products")
            .doc(startAfterId)
            .get();
        if (!startAfterDoc.exists) {
          throw new HttpsError("not-found", "startAfter product not found.");
        }
        query = query.startAfter(startAfterDoc);
      }
      query = query.limit(PRODUCT_SEARCH_LIMIT + 1);
    }

    const snapshot = await query.get();
    let hasMore = false;
    let docs = snapshot.docs;

    if (isFirestorePaginated && docs.length > PRODUCT_SEARCH_LIMIT) {
      hasMore = true;
      docs = docs.slice(0, PRODUCT_SEARCH_LIMIT);
    }

    let products = docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    if (hasPriceFilter) {
      products = products.filter((item) => {
        const mrp = Number(item.mrp);
        if (!Number.isFinite(mrp)) return false;
        if (minMrp !== null && mrp < minMrp) return false;
        if (maxMrp !== null && mrp > maxMrp) return false;
        return true;
      });
    }

    if (searchTerm) {
      products = products
          .filter((item) => getProductSearchKey(item).includes(searchTerm))
          .sort((a, b) => {
            const keyA = getProductSearchKey(a);
            const keyB = getProductSearchKey(b);
            const aStarts = keyA.startsWith(searchTerm) ? 0 : 1;
            const bStarts = keyB.startsWith(searchTerm) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;

            const orderDiff = getOrderValue(a) - getOrderValue(b);
            if (orderDiff !== 0) return orderDiff;

            return keyA.localeCompare(keyB);
          });
    } else {
      products.sort((a, b) => getOrderValue(a) - getOrderValue(b));
    }

    if (!isFirestorePaginated) {
      if (startAfterId) {
        const startAfterIndex = products.findIndex(
            (item) => item.id === startAfterId,
        );
        products = startAfterIndex === -1 ?
          [] :
          products.slice(startAfterIndex + 1);
      }
      hasMore = products.length > PRODUCT_SEARCH_LIMIT;
      products = products.slice(0, PRODUCT_SEARCH_LIMIT);
    }

    return {
      success: true,
      count: products.length,
      hasMore,
      lastDocId: products.length > 0 ? products[products.length - 1].id : null,
      data: products,
    };
  } catch (error) {
    logger.error("searchProducts failed", {
      message: error.message,
      stack: error.stack,
    });
    if (error instanceof HttpsError) {
      throw error;
    }
    throw new HttpsError(
        "internal",
        error.message || "An unknown server error occurred.",
    );
  }
});

export {searchProducts};
