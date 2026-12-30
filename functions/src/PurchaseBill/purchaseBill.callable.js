/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {
  requireActiveAdmin,
  getAction,
  getFields,
  fail,
  validate,
} from "../../shared/utils.js";
import {logError} from "../../shared/logger.js";
import {
  createPurchaseBillSchema,
  updatePurchaseBillSchema,
  purchaseBillIdSchema,
  listPurchaseBillsSchema,
} from "./purchaseBill.validation.js";
import {
  listPurchaseBills,
  getPurchaseBill,
  createPurchaseBill,
  updatePurchaseBill,
  deletePurchaseBill,
  seedExamplePurchaseBills,
} from "./purchaseBill.service.js";

/**
 * Callable Function: Manages purchase bills (list, get, create, delete).
 */
export const managePurchaseBill = callableWrapper(async (req) => {
  try {
    const adminUser = await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);

    if (action === "list") {
      const check = validate(listPurchaseBillsSchema, fields);
      if (!check.success) return check;
      const bills = await listPurchaseBills(check.data);
      return {success: true, data: bills};
    }

    if (action === "get") {
      const check = validate(purchaseBillIdSchema, fields);
      if (!check.success) return check;
      const bill = await getPurchaseBill(check.data.billId);
      if (!bill) return {success: false, message: "Purchase bill not found."};
      return {success: true, data: bill};
    }

    if (action === "create") {
      const check = validate(createPurchaseBillSchema, fields);
      if (!check.success) return check;
      const created = await createPurchaseBill(check.data, adminUser);
      return {
        success: true,
        message: "Purchase bill recorded and FIFO stock batches updated.",
        data: created,
      };
    }

    if (action === "update") {
      const check = validate(updatePurchaseBillSchema, fields);
      if (!check.success) return check;
      const updated = await updatePurchaseBill(check.data, adminUser);
      return {
        success: true,
        message: "Purchase bill updated and FIFO stock batches reconciled.",
        data: updated,
      };
    }

    if (action === "delete") {
      const check = validate(purchaseBillIdSchema, fields);
      if (!check.success) return check;
      const deleted = await deletePurchaseBill(check.data.billId);
      return {
        success: true,
        message: "Purchase bill deleted and unconsumed batches reverted.",
        data: deleted,
      };
    }

    if (action === "seedExamples") {
      const seeded = await seedExamplePurchaseBills(adminUser);
      return {
        success: true,
        message: "Example purchase bills created for all products.",
        data: seeded,
      };
    }

    return {success: false, message: `Unsupported purchase bill action: ${action}`};
  } catch (error) {
    logError("managePurchaseBill failed:", {error: error.message});
    fail(error.message || "Failed to manage purchase bill.");
  }
});
