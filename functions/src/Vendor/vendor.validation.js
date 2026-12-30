/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

export const createVendorSchema = Joi.object({
  name: Joi.string().trim().min(1).max(120).required().messages({
    "string.empty": "Vendor name is required",
    "any.required": "Vendor name is required",
  }),
  companyName: Joi.string().trim().max(160).allow("", null).default(""),
  phone: Joi.string().trim().max(40).allow("", null).default(""),
  email: Joi.string()
      .trim()
      .email({tlds: {allow: false}})
      .allow("", null)
      .default("")
      .messages({
        "string.email": "Please enter a valid email address",
      }),
  address: Joi.string().trim().max(300).allow("", null).default(""),
  city: Joi.string().trim().max(100).allow("", null).default(""),
  postalCode: Joi.string().trim().max(30).allow("", null).default(""),
  country: Joi.string().trim().max(80).allow("", null).default("Germany"),
  taxId: Joi.string().trim().max(60).allow("", null).default(""),
  paymentTerms: Joi.string().trim().max(80).allow("", null).default(""),
  notes: Joi.string().trim().max(500).allow("", null).default(""),
  openingBalance: Joi.number().min(0).precision(2).default(0),
  isActive: Joi.boolean().default(true),
}).unknown(true);

export const updateVendorSchema = Joi.object({
  vendorId: Joi.string().trim().min(1).required(),
  name: Joi.string().trim().min(1).max(120).required().messages({
    "string.empty": "Vendor name is required",
    "any.required": "Vendor name is required",
  }),
  companyName: Joi.string().trim().max(160).allow("", null).default(""),
  phone: Joi.string().trim().max(40).allow("", null).default(""),
  email: Joi.string()
      .trim()
      .email({tlds: {allow: false}})
      .allow("", null)
      .default("")
      .messages({
        "string.email": "Please enter a valid email address",
      }),
  address: Joi.string().trim().max(300).allow("", null).default(""),
  city: Joi.string().trim().max(100).allow("", null).default(""),
  postalCode: Joi.string().trim().max(30).allow("", null).default(""),
  country: Joi.string().trim().max(80).allow("", null).default("Germany"),
  taxId: Joi.string().trim().max(60).allow("", null).default(""),
  paymentTerms: Joi.string().trim().max(80).allow("", null).default(""),
  notes: Joi.string().trim().max(500).allow("", null).default(""),
  isActive: Joi.boolean().default(true),
}).unknown(true);

export const vendorIdSchema = Joi.object({
  vendorId: Joi.string().trim().min(1).required(),
}).unknown(true);

export const toggleVendorStatusSchema = Joi.object({
  vendorId: Joi.string().trim().min(1).required(),
  isActive: Joi.boolean().required(),
}).unknown(true);

export const recordVendorPaymentSchema = Joi.object({
  vendorId: Joi.string().trim().min(1).required(),
  amount: Joi.number().positive().precision(2).required(),
  paymentMethod: Joi.string()
      .trim()
      .valid(
          "Cash",
          "Bank Transfer",
          "UPI",
          "Credit Card",
          "Debit Card",
          "Cheque",
          "Other",
      )
      .default("Bank Transfer"),
  referenceNo: Joi.string().trim().max(100).allow("", null).default(""),
  note: Joi.string().trim().max(500).allow("", null).default(""),
}).unknown(true);
