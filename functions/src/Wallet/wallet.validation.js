/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import Joi from "joi";

export const walletSettingsSchema = Joi.object({
  enabled: Joi.boolean().optional(),
  coinName: Joi.string().trim().min(1).max(50).optional(),
  currency: Joi.string().trim().min(3).max(10).optional(),

  conversion: Joi.object({
    coinsPerCurrencyUnit: Joi.number().positive().max(100000).optional(),
    currencyPerCoin: Joi.number().positive().max(1000).optional(),
    roundingMode: Joi.string().valid("floor", "round").optional(),
  }).optional(),

  earnRules: Joi.object({
    earnEnabled: Joi.boolean().optional(),
    earnType: Joi.string().valid("percentage", "fixed").optional(),
    earnRatePercent: Joi.number().min(0).max(100).optional(),
    fixedCoinsPerOrder: Joi.number().integer().min(0).max(100000).optional(),
    earnOnDeliveryFee: Joi.boolean().optional(),
    earnOnCoinDiscountedAmount: Joi.boolean().optional(),
    minOrderAmountToEarn: Joi.number().min(0).max(100000).optional(),
    maxCoinsPerOrder: Joi.number().integer().min(0).max(1000000).optional(),
    awardOnStatus: Joi.string().valid("delivered").optional(),
    requirePaidStatus: Joi.boolean().optional(),
  }).optional(),

  redeemRules: Joi.object({
    redeemEnabled: Joi.boolean().optional(),
    minOrderAmountToRedeem: Joi.number().min(0).max(100000).optional(),
    minCoinsToRedeem: Joi.number().integer().min(1).max(1000000).optional(),
    maxRedeemPercentOfOrder: Joi.number().min(0).max(100).optional(),
    maxRedeemCoinsPerOrder: Joi.number().integer().min(0).max(1000000).optional(),
    allowRedeemOnDeliveryFee: Joi.boolean().optional(),
  }).optional(),

  promoStacking: Joi.object({
    allowStackWithPromoCode: Joi.boolean().optional(),
    applyOrder: Joi.string().valid("promo_then_coins", "coins_then_promo").optional(),
    earnCoinsWhenPromoUsed: Joi.boolean().optional(),
  }).optional(),

  bonuses: Joi.object({
    signupBonusCoins: Joi.number().integer().min(0).max(100000).optional(),
    firstOrderBonusCoins: Joi.number().integer().min(0).max(100000).optional(),
  }).optional(),

  expiry: Joi.object({
    expiryEnabled: Joi.boolean().optional(),
    coinExpiryDays: Joi.number().integer().min(1).max(3650).allow(null).optional(),
  }).optional(),

  deliveryMethods: Joi.object({
    normal: Joi.boolean().optional(),
    monthly_van: Joi.boolean().optional(),
    courier: Joi.boolean().optional(),
  }).optional(),

  allowWithPromoCode: Joi.boolean().optional(),
});

export const previewCoinRedemptionSchema = Joi.object({
  subtotal: Joi.number().min(0).max(1000000).required(),
  deliveryFee: Joi.number().min(0).max(10000).default(0),
  promoDiscount: Joi.number().min(0).max(1000000).default(0),
  hasPromoCode: Joi.boolean().default(false),
  deliveryType: Joi.string().valid("normal", "monthly_van", "courier").allow(null).optional(),
  requestedCoins: Joi.number().integer().min(0).max(10000000).allow(null).optional(),
});

export const adminAdjustWalletSchema = Joi.object({
  userId: Joi.string().trim().min(1).required(),
  direction: Joi.string().valid("credit", "debit").required(),
  amount: Joi.number().integer().positive().max(10000000).required(),
  note: Joi.string().trim().min(1).max(500).required(),
});

export const getMyWalletSchema = Joi.object({
  limit: Joi.number().integer().min(1).max(100).default(25),
});
