/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {callableWrapper} from "../../shared/callable.wrapper.js";
import {updateUserProfileAuthValidator} from "./user.validation.js";
import {updateUserProfileAuthService} from "./user.service.js";

/**
 * Core handler for `updateProfile`, exported for unit testing.
 * @param {Object} req
 * @param {Object} [deps]
 * @return {Promise<Object>}
 */
export const updateProfileHandler = async (req, deps = {}) => {
  const uid = req.auth?.uid;
  if (!uid) {
    return {
      success: false,
      error: "You must be logged in to update your profile.",
    };
  }

  const validation = updateUserProfileAuthValidator(req.data || {});
  if (!validation.success) {
    return validation;
  }

  return updateUserProfileAuthService(uid, validation.data, deps);
};

export const updateProfile = callableWrapper(async (req) => {
  return updateProfileHandler(req);
});
