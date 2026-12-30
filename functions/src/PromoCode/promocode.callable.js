/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable camelcase */
/* eslint-disable max-len */

import {HttpsError} from "firebase-functions/v2/https";
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {
  checkPromoCode,
  calculateDiscount,
  recordPromoCodeUsage,
} from "./promocode.service.js";

const checkPromocode = callableWrapper(async (req) => {
  if (!req.auth?.uid) {
    throw new HttpsError(
        "unauthenticated",
        "Please login to continue",
    );
  }

  const data = req.data || {};
  const fields = data.fields || data;

  const action = String(
      data.action || fields.action || "checkpromocode",
  ).trim().toLowerCase();

  const requestedUserId =
    fields.userId ||
    fields.customerId ||
    data.userId ||
    data.customerId ||
    req.auth.uid;

  if (requestedUserId !== req.auth.uid) {
    throw new HttpsError(
        "permission-denied",
        "You cannot access another customer's cart",
    );
  }

  const userId = req.auth.uid;

  const promoCodeId =
    fields.promoCodeId ||
    fields.promocodeId ||
    data.promoCodeId ||
    data.promocodeId ||
    null;

  const deliveryType =
    fields.deliveryType ||
    fields.delivery_type ||
    data.deliveryType ||
    data.delivery_type ||
    null;

  const rawProductId = String(
      fields.productId || data.productId || "",
  ).trim();
  const rawItems = Array.isArray(fields.items) ?
    fields.items :
    Array.isArray(data.items) ?
      data.items :
      null;
  const rawProductDocOnly = Boolean(
      fields.productDocOnly ?? data.productDocOnly ?? false,
  );

  let directItems = null;
  let isDirect = false;

  if (rawProductId) {
    const qty = Number(fields.quantity ?? data.quantity ?? 1);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 500) {
      return {
        success: false,
        message: "Invalid product quantity",
      };
    }
    const schemeId = fields.schemeId || data.schemeId || null;
    directItems = [{
      productId: rawProductId,
      quantity: qty,
      ...(schemeId ? {schemeId: String(schemeId).trim()} : {}),
    }];
    isDirect = true;
  } else if (Array.isArray(rawItems) && rawItems.length > 0) {
    directItems = rawItems
        .filter(Boolean)
        .map((item) => ({
          productId: String(item.productId || item.documentId || item.id || "").trim(),
          quantity: Number(item.cartQuantity ?? item.quantity ?? 1),
          ...(item.schemeId ? {schemeId: String(item.schemeId).trim()} : {}),
        }));
    isDirect = rawProductDocOnly || directItems.length > 0;
  }

  try {
    if (
      promoCodeId !== null &&
      (
        typeof promoCodeId !== "string" ||
        !promoCodeId.trim() ||
        promoCodeId.includes("/")
      )
    ) {
      throw new Error("Invalid promocode ID");
    }
    if (
      action === "checkpromocode" ||
      action === "promocodecheck" ||
      action === "check"
    ) {
      return await checkPromoCode({
        userId,
        promoCodeId,
        deliveryType,
        items: directItems,
        productDocOnly: isDirect,
      });
    }

    if (action === "discount") {
      return await calculateDiscount({
        userId,
        promoCodeId,
        deliveryType,
        items: directItems,
        productDocOnly: isDirect,
      });
    }

    return {
      success: false,
      message: "Invalid promocode action",
    };
  } catch (error) {
    console.error("Promocode error:", error);

    return {
      success: false,
      message: error.message || "Promocode operation failed",
    };
  }
});

export {
  checkPromocode,
  checkPromoCode,
  calculateDiscount,
  recordPromoCodeUsage,
};
