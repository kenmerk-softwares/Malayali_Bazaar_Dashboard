/* eslint-disable max-len */
import Joi from "joi";

const schemeItemSchema = Joi.object({
  schemeId: Joi.string().trim().required(),
  offerPrice: Joi.number().min(0).required(),
});

const productFields = {
  productName: Joi.string().trim().required(),
  productSKU: Joi.number().integer().required(),
  productType: Joi.string().required(),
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
        productId: Joi.string().required(),
      }),
  ),
  details: Joi.object().unknown(true).allow(null),
  isActive: Joi.boolean(),
  taxApplicable: Joi.boolean(),
  taxPercentage: Joi.number().min(0).max(100).allow("", null),
  productVisible: Joi.boolean(),
  codeLetters: Joi.string().trim().required(),
  codeNumber: Joi.number().integer().required(),
  hsnCode: Joi.string().allow("", null),
  quantity: Joi.number().required(),
  unit: Joi.string().required(),
  stock: Joi.number().min(0).required(),
  mrp: Joi.number().min(0).required(),
  offerPrice: Joi.number().min(0).required(),
  distributorPrice: Joi.number().min(0).allow("", null),
  thumbnail: Joi.string().allow("", null),
  images: Joi.array().items(Joi.string()),
  sourceProductId: Joi.string().trim().allow("", null),
};
const validateSchemeIds = (value, helpers) => {
  const {schemes, schemeIds} = value;

  if (schemes !== undefined && schemeIds !== undefined) {
    const expectedIds = schemes.map((scheme) => scheme.schemeId);

    if (
      expectedIds.length !== schemeIds.length ||
      expectedIds.some((id) => !schemeIds.includes(id))
    ) {
      return helpers.error("any.invalid", {
        message: "schemeIds must match the schemeId values in schemes.",
      });
    }
  }

  return value;
};

const setProductSchema = Joi.object(productFields)
    .custom(validateSchemeIds, "scheme ID consistency validation");

const editProductFieldsSchema = Joi.object(productFields)
    .fork(
        Object.keys(productFields),
        (field) => field.optional(),
    )
    .min(1)
    .unknown(false)
    .custom(validateSchemeIds, "scheme ID consistency validation");

const editProductSchema = Joi.object({
  productDocId: Joi.string().trim().required(),
  fields: editProductFieldsSchema.required(),
});

const deleteProductSchema = Joi.object({
  productDocId: Joi.string().trim().required(),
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

export {
  setProductValidator,
  editProductValidator,
  deleteProductValidator,
};
