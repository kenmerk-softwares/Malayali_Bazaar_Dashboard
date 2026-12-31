/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

const orderItemSchema = Joi.object({
  productId: Joi.string().trim().required(),
  quantity: Joi.number().integer().positive().max(500).required(),
  schemeId: Joi.string().trim().allow("", null).optional(),
});

export const placeOrderSchema = Joi.object({
  items: Joi.array().items(orderItemSchema).min(1).optional(),
  productId: Joi.string().trim().allow("", null).optional(),
  quantity: Joi.number().integer().positive().max(500).optional(),
  schemeId: Joi.string().trim().allow("", null).optional(),
  placeId: Joi.string().trim().allow("", null).optional(),
  deliveryType: Joi.string()
      .trim()
      .valid("normal", "monthly_van", "courier")
      .optional(),
  deliveryAddress: Joi.object({
    fullName: Joi.string().trim().min(1).max(150).required(),
    phone: Joi.string().trim().min(5).max(30).required(),
    addressLine: Joi.string().trim().min(1).max(300).required(),
    city: Joi.string().trim().min(1).max(100).required(),
    postalCode: Joi.string().trim().min(2).max(20).required(),
    state: Joi.string().trim().max(100).allow("", null).optional(),
    stateCode: Joi.string().trim().max(10).allow("", null).optional(),
    country: Joi.string().trim().max(100).default("Germany"),
  }).required(),
  paymentMethod: Joi.string()
      .trim()
      .valid("Cash on Delivery")
      .default("Cash on Delivery"),
  notes: Joi.string().trim().max(500).allow("", null).default(""),
  usePromoCode: Joi.boolean().optional(),
  promoCode: Joi.string().trim().max(100).allow("", null).optional(),
  promoCodeId: Joi.string().trim().max(100).allow("", null).optional(),
  promocode: Joi.string().trim().max(100).allow("", null).optional(),
  useCoins: Joi.boolean().optional(),
  coinsToRedeem: Joi.number().integer().min(0).max(10000000).optional(),
  platform: Joi.string().trim().lowercase().valid("web", "app", "android", "ios").default("web"),
});

export const validatePromoCodeInputSchema = Joi.object({
  promoCode: Joi.string().trim().max(100).allow("", null).optional(),
  promoCodeId: Joi.string().trim().max(100).allow("", null).optional(),
  promocode: Joi.string().trim().max(100).allow("", null).optional(),
  productId: Joi.string().trim().allow("", null).optional(),
  quantity: Joi.number().integer().positive().max(500).optional(),
  schemeId: Joi.string().trim().allow("", null).optional(),
  productDocOnly: Joi.boolean().optional(),
  items: Joi.array().items(orderItemSchema).min(1).optional(),
  deliveryType: Joi.string()
      .trim()
      .valid("normal", "monthly_van", "courier")
      .default("normal"),
  postalCode: Joi.string().trim().allow("", null).optional(),
}).or("promoCode", "promoCodeId", "promocode");

export const validatePlaceOrder = (data = {}) => {
  const {error, value} = placeOrderSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return {
      success: false,
      message: error.details.map((item) => item.message).join(", "),
    };
  }

  return {
    success: true,
    data: value,
  };
};

export const ORDER_STATUSES = [
  "new",
  "processing",
  "dispatch",
  "outfordelivery",
  "delivered",
  "cancelled",
];

export const ORDER_STATUS_STEP_MAP = {
  "new": 1,
  "processing": 2,
  "dispatch": 3,
  "outfordelivery": 4,
  "delivered": 5,
  "cancelled": null,
};

export const getDeliveryStepForStatus = (status) => {
  const key = String(status || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ORDER_STATUS_STEP_MAP, key) ?
    ORDER_STATUS_STEP_MAP[key] :
    null;
};

export const PAYMENT_STATUSES = ["Pending", "Partial", "Paid", "Failed", "Refunded"];

export const updateOrderStatusSchema = Joi.object({
  orderDocId: Joi.string().trim().required(),
  status: Joi.string().trim().valid(...ORDER_STATUSES).optional(),
  paymentStatus: Joi.string().trim().valid(...PAYMENT_STATUSES).optional(),
  paidAmount: Joi.number().min(0).optional(),
  extraDiscount: Joi.number().min(0).optional(),
  extraDiscountType: Joi.string().trim().valid("fixed", "amount", "percentage").optional(),
  note: Joi.string().trim().max(500).allow("", null).optional(),
  refundStripe: Joi.boolean().optional(),
}).or("status", "paymentStatus", "paidAmount", "extraDiscount");

export const validateCheckPromoCode = (data = {}) => {
  const {error, value} = validatePromoCodeInputSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return {
      success: false,
      message: error.details.map((item) => item.message).join(", "),
    };
  }

  return {
    success: true,
    data: value,
  };
};

export const createStripeCheckoutSchema = Joi.object({
  items: Joi.array().items(orderItemSchema).min(1).optional(),
  productId: Joi.string().trim().allow("", null).optional(),
  quantity: Joi.number().integer().positive().max(500).optional(),
  schemeId: Joi.string().trim().allow("", null).optional(),
  placeId: Joi.string().trim().allow("", null).optional(),
  deliveryType: Joi.string()
      .trim()
      .valid("normal", "monthly_van", "courier")
      .optional(),
  deliveryAddress: Joi.object({
    fullName: Joi.string().trim().min(1).max(150).required(),
    phone: Joi.string().trim().min(5).max(30).required(),
    addressLine: Joi.string().trim().min(1).max(300).required(),
    city: Joi.string().trim().min(1).max(100).required(),
    postalCode: Joi.string().trim().min(2).max(20).required(),
    state: Joi.string().trim().max(100).allow("", null).optional(),
    stateCode: Joi.string().trim().max(10).allow("", null).optional(),
    country: Joi.string().trim().max(100).default("Germany"),
  }).required(),
  notes: Joi.string().trim().max(500).allow("", null).default(""),
  usePromoCode: Joi.boolean().optional(),
  promoCode: Joi.string().trim().max(100).allow("", null).optional(),
  promoCodeId: Joi.string().trim().max(100).allow("", null).optional(),
  promocode: Joi.string().trim().max(100).allow("", null).optional(),
  useCoins: Joi.boolean().optional(),
  coinsToRedeem: Joi.number().integer().min(0).max(10000000).optional(),
  platform: Joi.string().trim().lowercase().valid("web", "app", "android", "ios").default("web"),
  successUrl: Joi.string().trim().uri({scheme: ["http", "https", "asianavenue"]}).optional(),
  cancelUrl: Joi.string().trim().uri({scheme: ["http", "https", "asianavenue"]}).optional(),
});

export const validateCreateStripeCheckout = (data = {}) => {
  const {error, value} = createStripeCheckoutSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return {
      success: false,
      message: error.details.map((item) => item.message).join(", "),
    };
  }

  return {
    success: true,
    data: value,
  };
};

export const validateUpdateOrderStatus = (data = {}) => {
  const {error, value} = updateOrderStatusSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return {
      success: false,
      message: error.details.map((item) => item.message).join(", "),
    };
  }

  return {
    success: true,
    data: value,
  };
};
