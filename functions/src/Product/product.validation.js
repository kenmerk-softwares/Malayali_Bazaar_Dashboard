/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

const schemeItemSchema = Joi.object({
  schemeId: Joi.string().trim().required(),
  offerPrice: Joi.number().min(0).required(),
});

const distributorBatchSchema = Joi.object({
  date: Joi.any().required(),
  price: Joi.number().min(0).required(),
  purchaseId: Joi.string().allow("", null),
  stock: Joi.number().min(0).required(),
});

const productFields = {
  productName: Joi.string().trim().required(),
  productSKU: Joi.number().integer().required(),
  productType: Joi.string().required(),
  productTypeId: Joi.string().trim().allow("", null).optional(),
  order: Joi.number().integer().min(1).optional(),
  category: Joi.string().required(),
  categoryId: Joi.string().required(),
  subCategory: Joi.string().required(),
  subCategoryId: Joi.string().required(),
  brand: Joi.string().required(),
  brandId: Joi.string().required(),
  productCategory: Joi.array().items(Joi.string()).required(),
  schemes: Joi.array()
      .items(schemeItemSchema)
      .unique("schemeId"),
  schemeIds: Joi.array()
      .items(Joi.string().trim().required())
      .unique(),
  relatedProduct: Joi.array().items(
      Joi.object({
        productId: Joi.string().trim().required(),
        productName: Joi.string().trim().allow("", null),
      }),
  ).unique("productId"),
  details: Joi.object().unknown(true).allow(null),
  isActive: Joi.boolean(),
  taxApplicable: Joi.boolean(),
  taxPercentage: Joi.number().min(0).max(100).allow("", null),
  productVisible: Joi.boolean(),
  codeLetters: Joi.string().trim().uppercase().required(),
  codeNumber: Joi.number().integer().min(0).required(),
  hsnCode: Joi.string().allow("", null),
  quantity: Joi.number().positive().required(),
  unit: Joi.string().required(),
  stock: Joi.number().min(0).required(),
  mrp: Joi.number().min(0).required(),
  offerPrice: Joi.number().min(0).required(),
  distributorPrice: Joi.alternatives().try(
      Joi.array().items(distributorBatchSchema),
      Joi.number().min(0).allow("", null),
  ),
  thumbnail: Joi.string().allow("", null),
  images: Joi.array().items(Joi.string()),
  sourceProductId: Joi.string().trim().allow("", null),
};
const validateProductRules = (value, helpers) => {
  const {
    schemes,
    schemeIds,
    mrp,
    offerPrice,
    taxApplicable,
    taxPercentage,
  } = value;

  if (schemes !== undefined && schemeIds !== undefined) {
    const expectedIds = schemes.map((scheme) => scheme.schemeId);

    if (
      expectedIds.length !== schemeIds.length ||
      expectedIds.some((id) => !schemeIds.includes(id))
    ) {
      return helpers.message(
          "schemeIds must match the schemeId values in schemes.",
      );
    }
  }

  if (mrp !== undefined && offerPrice !== undefined && offerPrice > mrp) {
    return helpers.message("Offer price cannot be greater than MRP.");
  }

  if (
    mrp !== undefined &&
    Array.isArray(schemes) &&
    schemes.some((scheme) => scheme.offerPrice > mrp)
  ) {
    return helpers.message(
        "Scheme offer price cannot be greater than MRP.",
    );
  }

  if (taxApplicable === true) {
    const validTax =
      typeof taxPercentage === "number" &&
      !Number.isNaN(taxPercentage) &&
      taxPercentage > 0 &&
      taxPercentage <= 100;
    if (!validTax) {
      return helpers.message(
          "Tax percentage must be greater than 0 and at most 100 when tax is applicable.",
      );
    }
  }

  return value;
};

const editableProductFields = Object.fromEntries(
    Object.entries(productFields).filter(([key]) => key !== "sourceProductId"),
);

const setProductSchema = Joi.object(productFields)
    .custom(validateProductRules, "product business rules validation");

const editProductFieldsSchema = Joi.object(editableProductFields)
    .fork(
        Object.keys(editableProductFields),
        (field) => field.optional(),
    )
    .min(1)
    .unknown(false)
    .custom(validateProductRules, "product business rules validation");

const editProductSchema = Joi.object({
  productDocId: Joi.string().trim().required(),
  fields: editProductFieldsSchema.required(),
});

const deleteProductSchema = Joi.object({
  productDocId: Joi.string().trim().required(),
});

const reorderProductsSchema = Joi.object({
  orders: Joi.array()
      .items(
          Joi.object({
            id: Joi.string().trim().required(),
            order: Joi.number().integer().min(1).required(),
          }),
      )
      .min(1)
      .required(),
});

const bulkUploadProductsSchema = Joi.object({
  products: Joi.array()
      .items(Joi.object().unknown(true))
      .min(1)
      .required(),
});

const validateData = (schema, data) => {
  const {error, value} = schema.validate(data, {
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

const setProductValidator = (data) =>
  validateData(setProductSchema, data);

const editProductValidator = (data) =>
  validateData(editProductSchema, data);

const deleteProductValidator = (data) =>
  validateData(deleteProductSchema, data);

const reorderProductsValidator = (data) =>
  validateData(reorderProductsSchema, data);

const bulkUploadProductsValidator = (data) =>
  validateData(bulkUploadProductsSchema, data);

export {
  setProductValidator,
  editProductValidator,
  deleteProductValidator,
  reorderProductsValidator,
  bulkUploadProductsValidator,
};
