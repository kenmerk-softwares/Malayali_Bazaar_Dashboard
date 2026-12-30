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
  createVendorSchema,
  updateVendorSchema,
  vendorIdSchema,
  toggleVendorStatusSchema,
  recordVendorPaymentSchema,
} from "./vendor.validation.js";
import {
  listVendors,
  getVendorDetails,
  createVendor,
  updateVendor,
  toggleVendorStatus,
  deleteVendor,
  recordVendorPayment,
} from "./vendor.service.js";

/**
 * Callable Function: Manages vendors (list, get, create, update, toggleStatus, delete, recordPayment).
 */
export const manageVendor = callableWrapper(async (req) => {
  try {
    const adminUser = await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);

    if (action === "list") {
      const vendors = await listVendors({
        search: fields.search,
        status: fields.status,
      });
      return {success: true, data: vendors};
    }

    if (action === "get") {
      const check = validate(vendorIdSchema, fields);
      if (!check.success) return check;

      const details = await getVendorDetails(check.data.vendorId);
      if (!details) {
        return {success: false, message: "Vendor not found"};
      }
      return {success: true, data: details};
    }

    if (action === "create") {
      const check = validate(createVendorSchema, fields);
      if (!check.success) return check;

      const created = await createVendor(check.data, adminUser);
      return {
        success: true,
        message: "Vendor created successfully",
        data: created,
      };
    }

    if (action === "update") {
      const check = validate(updateVendorSchema, fields);
      if (!check.success) return check;

      const updated = await updateVendor(check.data.vendorId, check.data, adminUser);
      if (!updated) {
        return {success: false, message: "Vendor not found"};
      }
      return {
        success: true,
        message: "Vendor updated successfully",
        data: updated,
      };
    }

    if (action === "toggleStatus") {
      const check = validate(toggleVendorStatusSchema, fields);
      if (!check.success) return check;

      const updated = await toggleVendorStatus(
          check.data.vendorId,
          check.data.isActive,
          adminUser,
      );
      if (!updated) {
        return {success: false, message: "Vendor not found"};
      }
      return {
        success: true,
        message: `Vendor ${updated.isActive ? "activated" : "deactivated"} successfully`,
        data: updated,
      };
    }

    if (action === "delete") {
      const check = validate(vendorIdSchema, fields);
      if (!check.success) return check;

      const result = await deleteVendor(check.data.vendorId);
      if (!result.deleted) {
        if (result.reason === "has_bills") {
          return {
            success: false,
            message: "Cannot delete vendor with existing purchase bills. Deactivate instead.",
          };
        }
        return {success: false, message: "Vendor not found"};
      }
      return {success: true, message: "Vendor deleted successfully"};
    }

    if (action === "recordPayment") {
      const check = validate(recordVendorPaymentSchema, fields);
      if (!check.success) return check;

      const result = await recordVendorPayment(check.data, adminUser);
      if (!result) {
        return {success: false, message: "Vendor not found"};
      }
      return {
        success: true,
        message: "Vendor payment recorded successfully",
        data: result,
      };
    }

    return {success: false, message: `Unsupported action: ${action || "none"}`};
  } catch (error) {
    logError("manageVendor failed", {error: error.message});
    return fail(error, "Failed to manage vendor");
  }
});
