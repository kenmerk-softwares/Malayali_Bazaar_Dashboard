/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import Joi from "joi";

/* eslint-disable max-len */
// ======================================================
// ADMIN USER VALIDATION
// ======================================================

const addSchema = Joi.object({
  action: Joi.string().valid("add").default("add"),
  name: Joi.string().trim().min(2).max(100).required(),
  role: Joi.string().trim().min(2).max(100).required(),
  permissionId: Joi.string().trim().allow("", null),
  email: Joi.string().trim().email().lowercase().required(),
  password: Joi.string().min(6).max(128).required(),
  mobile: Joi.string().trim().pattern(/^\+?[0-9\s()-]{7,20}$/).required(),
});

const updateSchema = Joi.object({
  action: Joi.string().valid("update").required(),
  id: Joi.string().trim().required(),
  name: Joi.string().trim().min(2).max(100),
  role: Joi.string().trim().min(2).max(100),
  permissionId: Joi.string().trim().allow("", null),
  email: Joi.string().trim().email().lowercase(),
  password: Joi.string().min(6).max(128).allow(""),
  mobile: Joi.string().trim().pattern(/^\+?[0-9\s()-]{7,20}$/),
}).or("name", "role", "email", "password", "mobile", "permissionId");

const deleteAdminSchema = Joi.object({
  action: Joi.string().valid("delete").required(),
  id: Joi.string().trim().required(),
});

export const addAdminValidator = (data = {}) => {
  const action = data.action || "add";
  let schema;
  switch (action) {
    case "add":
      schema = addSchema;
      break;
    case "update":
      schema = updateSchema;
      break;
    case "delete":
      schema = deleteAdminSchema;
      break;
    default:
      return {
        success: false,
        error: "Invalid admin action. Use add, update, or delete.",
      };
  }

  const {error, value} = schema.validate(
      {...data, action},
      {
        abortEarly: false,
        stripUnknown: true,
        convert: true,
      },
  );

  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message).join(", "),
    };
  }
  return {
    success: true,
    data: value,
  };
};

// ======================================================
// ROLE AND PAGE-PERMISSION VALIDATION
// ======================================================

const permissionFields = {
  permissionName: Joi.string().trim().min(2).max(80).required(),
  roleName: Joi.string().trim().min(2).max(80),
  permissions: Joi.array().items(Joi.string().trim().min(1).max(300)).min(1).unique().required(),
};

const addPermissionSchema = Joi.object({
  action: Joi.string().valid("add").required(),
  ...permissionFields,
});

const updatePermissionSchema = Joi.object({
  action: Joi.string().valid("update").required(),
  id: Joi.string().trim().required(),
  ...permissionFields,
});

const deletePermissionSchema = Joi.object({
  action: Joi.string().valid("delete").required(),
  id: Joi.string().trim().required(),
});

export const addPermissionsValidator = (data = {}) => {
  const action = data.action;
  let schema;
  switch (action) {
    case "add":
      schema = addPermissionSchema;
      break;
    case "update":
      schema = updatePermissionSchema;
      break;
    case "delete":
      schema = deletePermissionSchema;
      break;
    default:
      return {
        success: false,
        error: "Invalid permission action. Use add, update, or delete.",
      };
  }

  const {error, value} = schema.validate(
      {...data, action},
      {
        abortEarly: false,
        stripUnknown: true,
        convert: true,
      },
  );
  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message).join(", "),
    };
  }
  if (action !== "delete") {
    value.permissionName = value.permissionName.trim();
    value.roleName = value.permissionName;
    value.permissions = [...new Set(value.permissions)];
  }
  return {
    success: true,
    data: value,
  };
};
// ================ USER VALIDATION ================ //

const addUserSchema = Joi.object({
  email: Joi.string().trim().email().lowercase().required(),
  name: Joi.string().trim().min(2).max(100).required(),
  mobile: Joi.string().trim().pattern(/^\+?[0-9\s()-]{7,20}$/).allow("", null).optional(),
  placeId: Joi.string().trim().allow("", null).optional(),
  placeName: Joi.string().trim().max(100).allow("", null).optional(),
  platform: Joi.string().trim().allow("", null).optional(),
});
export const addUserValidator = (data = {}) => {
  const {error, value} = addUserSchema.validate(
      data,
      {
        abortEarly: false,
        stripUnknown: true,
        convert: true,
      },
  );
  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message).join(", "),
    };
  }
  return {
    success: true,
    data: value,
  };
};

const adminCreateCustomerSchema = Joi.object({
  authMethod: Joi.string().valid("email", "mobile").default("email"),
  name: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().email().lowercase().allow("", null).optional(),
  mobile: Joi.string().trim().pattern(/^\+?[0-9\s()-]{7,20}$/).allow("", null).optional(),
  password: Joi.string().min(6).max(128).allow("", null).optional(),
  placeId: Joi.string().trim().allow("", null).optional(),
  schemeId: Joi.string().trim().allow("", null).optional(),
  city: Joi.string().trim().max(100).allow("", null).optional(),
  status: Joi.string().valid("Active", "Inactive", "Blocked").default("Active"),
  notes: Joi.string().trim().max(500).allow("", null).optional(),
});

export const adminCreateCustomerValidator = (data = {}) => {
  const {error, value} = adminCreateCustomerSchema.validate(
      data,
      {
        abortEarly: false,
        stripUnknown: true,
        convert: true,
      },
  );
  if (error) {
    return {
      success: false,
      error: error.details.map((item) => item.message).join(", "),
    };
  }
  if (value.authMethod === "email" && !value.email) {
    return {
      success: false,
      error: "Email address is required when creating a customer with email.",
    };
  }
  if (value.authMethod === "mobile" && !value.mobile) {
    return {
      success: false,
      error: "Mobile number is required when creating a customer with mobile.",
    };
  }
  if (!value.email && !value.mobile) {
    return {
      success: false,
      error: "Please provide either an email address or a mobile number.",
    };
  }
  return {
    success: true,
    data: value,
  };
};
