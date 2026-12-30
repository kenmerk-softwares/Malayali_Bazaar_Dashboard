/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import Joi from "joi";

const updateProfileSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).allow("", null).optional(),
  email: Joi.string().trim().email().lowercase().allow("", null).optional(),
  mobile: Joi.string()
      .trim()
      .pattern(/^\+?[0-9\s()-]{7,20}$/)
      .allow("", null)
      .optional(),
  password: Joi.string().min(6).max(128).allow("", null).optional(),
});

/**
 * Validates payload for user self-service profile & auth updates.
 * @param {Object} data
 * @return {Object}
 */
export const updateUserProfileAuthValidator = (data = {}) => {
  const {error, value} = updateProfileSchema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
    convert: true,
  });

  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message).join(", "),
    };
  }

  const hasAnyField =
    value.name !== undefined ||
    value.email !== undefined ||
    value.mobile !== undefined ||
    Boolean(value.password);

  if (!hasAnyField) {
    return {
      success: false,
      error: "Please provide at least one field to update.",
    };
  }

  return {
    success: true,
    data: value,
  };
};
