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
  createStockTransferSchema,
  stockTransferIdSchema,
  listStockTransfersSchema,
} from "./stockTransfer.validation.js";
import {
  listStockTransfers,
  getStockTransfer,
  createStockTransfer,
  deleteStockTransfer,
} from "./stockTransfer.service.js";

/**
 * Callable Function: Manages store stock transfers and returns (list, get, create, delete).
 */
export const manageStockTransfer = callableWrapper(async (req) => {
  try {
    const adminUser = await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);

    if (action === "list") {
      const check = validate(listStockTransfersSchema, fields);
      if (!check.success) return check;
      const transfers = await listStockTransfers(check.data);
      return {success: true, data: transfers};
    }

    if (action === "get") {
      const check = validate(stockTransferIdSchema, fields);
      if (!check.success) return check;
      const transfer = await getStockTransfer(check.data.transferId);
      if (!transfer) return {success: false, message: "Stock transfer not found."};
      return {success: true, data: transfer};
    }

    if (action === "create") {
      const check = validate(createStockTransferSchema, fields);
      if (!check.success) return check;
      const created = await createStockTransfer(check.data, adminUser);
      return {
        success: true,
        message:
          check.data.type === "transfer_in" ?
            "Stock transfer in recorded and product stock updated." :
            "Stock return recorded and product stock updated.",
        data: created,
      };
    }

    if (action === "delete") {
      const check = validate(stockTransferIdSchema, fields);
      if (!check.success) return check;
      const deleted = await deleteStockTransfer(check.data.transferId);
      return {
        success: true,
        message: "Stock transfer reverted and deleted.",
        data: deleted,
      };
    }

    return {success: false, message: `Unsupported stock transfer action: ${action}`};
  } catch (error) {
    logError("manageStockTransfer failed:", {error: error.message});
    fail(error.message || "Failed to manage stock transfer.");
  }
});
