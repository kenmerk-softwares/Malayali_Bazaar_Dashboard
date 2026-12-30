/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

const purchaseItemSchema = Joi.object({
  productId: Joi.string().trim().required(),
  quantity: Joi.number().positive().required(),
  unitCost: Joi.number().min(0).required(),
});

export const createPurchaseBillSchema = Joi.object({
  vendorId: Joi.string().trim().required(),
  billNo: Joi.string().trim().allow("", null),
  billDate: Joi.alternatives().try(Joi.date().iso(), Joi.number(), Joi.string()).allow("", null),
  notes: Joi.string().trim().allow("", null),
  items: Joi.array().items(purchaseItemSchema).min(1).required(),
});

export const updatePurchaseBillSchema = Joi.object({
  billId: Joi.string().trim().required(),
  vendorId: Joi.string().trim().required(),
  billNo: Joi.string().trim().allow("", null),
  billDate: Joi.alternatives().try(Joi.date().iso(), Joi.number(), Joi.string()).allow("", null),
  notes: Joi.string().trim().allow("", null),
  items: Joi.array().items(purchaseItemSchema).min(1).required(),
});

export const purchaseBillIdSchema = Joi.object({
  billId: Joi.string().trim().required(),
});

export const listPurchaseBillsSchema = Joi.object({
  vendorId: Joi.string().trim().allow("", null),
  limit: Joi.number().integer().min(1).max(200).default(50),
});
