/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import { collection, getDocs, query } from "firebase/firestore";
import { db } from "../../Config/Firebase";

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

const vendorsCache = {
  data: null,
  updatedAt: 0,
  inFlight: null,
};

const productsCache = {
  data: null,
  updatedAt: 0,
  inFlight: null,
};

const isFresh = (entry, ttlMs) =>
  Array.isArray(entry.data) && Date.now() - entry.updatedAt < ttlMs;

/**
 * Fetches vendors once with getDocs and caches the normalized list in memory.
 * @param {Object} [options]
 * @param {boolean} [options.forceRefresh=false]
 * @param {number} [options.ttlMs=300000]
 * @return {Promise<Array>}
 */
export const getCachedVendors = async ({
  forceRefresh = false,
  ttlMs = DEFAULT_TTL_MS,
} = {}) => {
  if (!forceRefresh && isFresh(vendorsCache, ttlMs)) {
    return vendorsCache.data;
  }
  if (vendorsCache.inFlight) {
    return vendorsCache.inFlight;
  }

  vendorsCache.inFlight = getDocs(query(collection(db, "vendors")))
    .then((snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() || {};
          const isActive =
            data.isActive !== undefined
              ? Boolean(data.isActive)
              : data.status !== undefined
                ? Boolean(data.status)
                : true;
          return {
            id: d.id,
            name: String(data.name || data.companyName || d.id).trim(),
            companyName: String(data.companyName || "").trim(),
            isActive,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      vendorsCache.data = list;
      vendorsCache.updatedAt = Date.now();
      return list;
    })
    .finally(() => {
      vendorsCache.inFlight = null;
    });

  return vendorsCache.inFlight;
};

export const invalidateVendorsCache = () => {
  vendorsCache.data = null;
  vendorsCache.updatedAt = 0;
};

/**
 * Fetches products once with getDocs and caches the normalized list in memory.
 * @param {Object} [options]
 * @param {boolean} [options.forceRefresh=false]
 * @param {number} [options.ttlMs=300000]
 * @return {Promise<Array>}
 */
export const getCachedProducts = async ({
  forceRefresh = false,
  ttlMs = DEFAULT_TTL_MS,
} = {}) => {
  if (!forceRefresh && isFresh(productsCache, ttlMs)) {
    return productsCache.data;
  }
  if (productsCache.inFlight) {
    return productsCache.inFlight;
  }

  productsCache.inFlight = getDocs(query(collection(db, "products")))
    .then((snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() || {};
          return {
            id: d.id,
            name: String(data.productName || "Unnamed Product").trim(),
            productName: String(data.productName || "Unnamed Product").trim(),
            sku: String(data.productSKU || "").trim(),
            productSKU: String(data.productSKU || "").trim(),
            stock: Number(data.stock || 0),
            distributorPrice: Array.isArray(data.distributorPrice)
              ? data.distributorPrice
              : [],
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      productsCache.data = list;
      productsCache.updatedAt = Date.now();
      return list;
    })
    .finally(() => {
      productsCache.inFlight = null;
    });

  return productsCache.inFlight;
};

export const invalidateProductsCache = () => {
  productsCache.data = null;
  productsCache.updatedAt = 0;
};
