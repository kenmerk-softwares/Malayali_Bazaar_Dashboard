/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

const transferItemSchema = Joi.object({
  productId: Joi.string().trim().required(),
  quantity: Joi.number().positive().required(),
  unitCost: Joi.number().min(0).optional().allow(null),
});

export const createStockTransferSchema = Joi.object({
  type: Joi.string().valid("transfer_in", "return_out").required(),
  sourceStore: Joi.string().trim().min(1).max(150).required(),
  transferNo: Joi.string().trim().allow("", null),
  referenceTransferId: Joi.string().trim().allow("", null),
  transferDate: Joi.alternatives().try(Joi.date().iso(), Joi.number(), Joi.string()).allow("", null),
  notes: Joi.string().trim().max(500).allow("", null),
  items: Joi.array().items(transferItemSchema).min(1).required(),
});

export const stockTransferIdSchema = Joi.object({
  transferId: Joi.string().trim().required(),
});

export const listStockTransfersSchema = Joi.object({
  type: Joi.string().valid("transfer_in", "return_out").allow("", null),
  limit: Joi.number().integer().min(1).max(200).default(50),
});
