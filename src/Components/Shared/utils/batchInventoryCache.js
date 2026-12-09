import { collection, onSnapshot, query } from "firebase/firestore";
import { db } from "../../Config/Firebase";

/**
 * Shared real-time store for products and purchase_bills.
 * Uses a single onSnapshot listener per collection so BatchStockOut
 * receives live real-time updates while avoiding re-reading the entire
 * collections on every page navigation.
 */

const cache = {
    products: null,
    productsUpdatedAt: 0,
    purchaseBills: null,
    purchaseBillsUpdatedAt: 0,
    error: null,
};

const listeners = new Set();
let productsUnsub = null;
let billsUnsub = null;

const notify = () => {
    const snapshot = getBatchInventoryCache();
    listeners.forEach((listener) => {
        try {
            listener(snapshot);
        } catch (err) {
            console.warn("batchInventoryCache listener error:", err);
        }
    });
};

export const getBatchInventoryCache = () => ({
    products: cache.products,
    productsUpdatedAt: cache.productsUpdatedAt,
    purchaseBills: cache.purchaseBills,
    purchaseBillsUpdatedAt: cache.purchaseBillsUpdatedAt,
    error: cache.error,
});

export const setCachedProducts = (products) => {
    if (!Array.isArray(products)) return;
    cache.products = products;
    cache.productsUpdatedAt = Date.now();
    notify();
};

export const setCachedPurchaseBills = (bills) => {
    if (!Array.isArray(bills)) return;
    cache.purchaseBills = bills;
    cache.purchaseBillsUpdatedAt = Date.now();
    notify();
};

export const ensureRealtimeBatchInventory = () => {
    if (!productsUnsub) {
        productsUnsub = onSnapshot(
            query(collection(db, "products")),
            (snap) => {
                cache.products = snap.docs.map((docSnap) => ({
                    ...docSnap.data(),
                    id: docSnap.id,
                }));
                cache.productsUpdatedAt = Date.now();
                cache.error = null;
                notify();
            },
            (err) => {
                console.error("Realtime products listener error:", err);
                cache.error = err?.message || "Failed to listen to products";
                notify();
            }
        );
    }

    if (!billsUnsub) {
        billsUnsub = onSnapshot(
            query(collection(db, "purchase_bills")),
            (snap) => {
                cache.purchaseBills = snap.docs.map((docSnap) => ({
                    id: docSnap.id,
                    ...(docSnap.data() || {}),
                }));
                cache.purchaseBillsUpdatedAt = Date.now();
                cache.error = null;
                notify();
            },
            (err) => {
                console.error("Realtime purchase_bills listener error:", err);
                cache.error = err?.message || "Failed to listen to purchase bills";
                notify();
            }
        );
    }
};

export const subscribeBatchInventoryCache = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};
