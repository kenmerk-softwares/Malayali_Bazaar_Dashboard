/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {requireActiveAdmin, validate, getAction, getFields, fail} from "../../shared/utils.js";
import {
  walletSettingsSchema,
  previewCoinRedemptionSchema,
  adminAdjustWalletSchema,
  getMyWalletSchema,
} from "./wallet.validation.js";
import {
  getWalletSettings,
  updateWalletSettingsService,
  getMyWalletService,
  previewCoinRedemptionService,
  adminAdjustWalletService,
} from "./wallet.service.js";

export const manageWalletSettings = callableWrapper(async (req) => {
  try {
    const admin = await requireActiveAdmin(
        req,
        "Only active admins can manage Super Coins wallet settings.",
    );
    const action = getAction(req) || "get";
    const fields = getFields(req);

    if (action === "get" || action === "list") {
      const settings = await getWalletSettings();
      return {success: true, data: settings};
    }

    if (action !== "update") {
      return {success: false, message: "Invalid wallet settings action."};
    }

    const validation = validate(walletSettingsSchema, fields);
    if (!validation.success) {
      return validation;
    }

    const updated = await updateWalletSettingsService(admin.id, validation.data);
    return {
      success: true,
      message: "Super Coins wallet settings updated.",
      data: updated,
    };
  } catch (error) {
    return fail(error, "Failed to manage wallet settings.");
  }
});

export const getMyWallet = callableWrapper(async (req) => {
  const validation = validate(getMyWalletSchema, req.data || {});
  if (!validation.success) {
    return validation;
  }

  const data = await getMyWalletService(req.auth.uid, validation.data.limit);
  return {success: true, data};
});

export const previewCoinRedemption = callableWrapper(async (req) => {
  const validation = validate(previewCoinRedemptionSchema, req.data || {});
  if (!validation.success) {
    return validation;
  }

  const data = await previewCoinRedemptionService(req.auth.uid, validation.data);
  return {success: true, data};
});

export const adminAdjustWallet = callableWrapper(async (req) => {
  try {
    const admin = await requireActiveAdmin(
        req,
        "Only active admins can adjust customer Super Coins.",
    );
    const validation = validate(adminAdjustWalletSchema, req.data || {});
    if (!validation.success) {
      return validation;
    }

    const result = await adminAdjustWalletService(admin.id, validation.data);
    return {
      success: true,
      message: "Customer wallet updated successfully.",
      data: result,
    };
  } catch (error) {
    return fail(error, "Failed to adjust customer wallet.");
  }
});
