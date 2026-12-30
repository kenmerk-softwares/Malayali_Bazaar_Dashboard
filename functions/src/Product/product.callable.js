/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {callableWrapper} from "../../shared/callable.wrapper.js";
import {requireActiveAdmin} from "../../shared/utils.js";
import {
  addProductService,
  bulkUploadProductsService,
  deleteProductService,
  editProductService,
  reorderProductsService,
} from "./product.service.js";
import {
  bulkUploadProductsValidator,
  deleteProductValidator,
  editProductValidator,
  reorderProductsValidator,
  setProductValidator,
} from "./product.validation.js";

const manageProduct = callableWrapper(async (req) => {
  await requireActiveAdmin(req);

  const action = req.data?.action || "check";

  if (action === "add") {
    const validationResult = setProductValidator(
        req.data.fields || req.data,
    );
    if (!validationResult.success) return validationResult;
    return addProductService(validationResult.data);
  }

  if (action === "edit") {
    const validationResult = editProductValidator(req.data);
    if (!validationResult.success) return validationResult;
    return editProductService(validationResult.data);
  }

  if (action === "delete") {
    const validationResult = deleteProductValidator(req.data);
    if (!validationResult.success) return validationResult;
    return deleteProductService(validationResult.data);
  }

  if (action === "reorder") {
    const validationResult = reorderProductsValidator(
        req.data.fields || req.data,
    );
    if (!validationResult.success) return validationResult;
    return reorderProductsService(validationResult.data);
  }

  if (action === "bulkUpload") {
    const validationResult = bulkUploadProductsValidator(
        req.data.fields || req.data,
    );
    if (!validationResult.success) return validationResult;
    return bulkUploadProductsService(validationResult.data);
  }

  return {success: false, message: "Invalid product action"};
});


export {manageProduct};
