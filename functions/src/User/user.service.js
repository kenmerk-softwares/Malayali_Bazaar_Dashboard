/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {FieldValue} from "firebase-admin/firestore";
import {db, auth} from "../../shared/config.js";

/**
 * Normalizes a phone number string by stripping formatting characters.
 * @param {string} mobile
 * @return {string}
 */
const normalizeMobile = (mobile = "") =>
  String(mobile || "").replace(/[\s()-]/g, "").trim();

/**
 * Converts a normalized mobile string into E.164 format for Firebase Auth.
 * @param {string} cleanMobile
 * @return {string}
 */
const toE164Phone = (cleanMobile = "") =>
  cleanMobile && !cleanMobile.startsWith("+") ? `+${cleanMobile}` : cleanMobile;

/**
 * Updates the authenticated user's name, email, and/or phone in Firebase Auth
 * and Firestore only for fields that differ from existing values.
 *
 * @param {string} uid
 * @param {Object} payload
 * @param {Object} [deps]
 * @return {Promise<Object>}
 */
export const updateUserProfileAuthService = async (
    uid,
    payload = {},
    deps = {},
) => {
  const dbClient = deps.db || db;
  const authClient = deps.auth || auth;
  const serverTimestamp =
    deps.serverTimestamp || (() => FieldValue.serverTimestamp());

  if (!uid) {
    return {success: false, error: "Authentication is required."};
  }

  let userRecord;
  try {
    userRecord = await authClient.getUser(uid);
  } catch (err) {
    return {
      success: false,
      error: err?.message || "Authenticated user record not found.",
    };
  }

  if (userRecord.disabled === true) {
    return {
      success: false,
      error: "Your account has been deactivated or restricted.",
    };
  }

  const userRef = dbClient.collection("users").doc(uid);
  const userSnap = await userRef.get();
  const userData = userSnap.exists ? (userSnap.data() || {}) : {};
  if (userSnap.exists &&
    (userData.isActive === false || userData.isBlocked === true)) {
    return {
      success: false,
      error: "Your account has been deactivated or restricted.",
    };
  }

  const currentName = String(userRecord.displayName || "").trim();
  const currentEmail = String(userRecord.email || "").trim().toLowerCase();
  const currentPhone = String(userRecord.phoneNumber || "").trim();

  const fsName = String(userData.name || "").trim();
  const fsEmail = String(userData.email || "").trim().toLowerCase();
  const fsMobile = normalizeMobile(userData.mobile || userData.phone || "");

  const hasName = payload.name !== undefined;
  const hasEmail = payload.email !== undefined;
  const hasMobile = payload.mobile !== undefined;
  const hasPassword = Boolean(payload.password);

  const cleanName = hasName ? String(payload.name || "").trim() : currentName;
  const cleanEmail = hasEmail ?
    String(payload.email || "").trim().toLowerCase() :
    currentEmail;
  const cleanMobile = hasMobile ? normalizeMobile(payload.mobile) : fsMobile;
  const nextPhoneForAuth = hasMobile ?
    toE164Phone(cleanMobile) :
    currentPhone;

  const authUpdatePayload = {};
  const firestoreUpdate = {};
  const providersToUnlink = [];
  let authCredentialsChanged = false;

  const existingProviderIds = (userRecord.providerData || [])
      .map((provider) => provider?.providerId)
      .filter(Boolean);

  if (hasName && cleanName) {
    if (cleanName !== currentName) {
      authUpdatePayload.displayName = cleanName;
    }
    if (cleanName !== fsName) {
      firestoreUpdate.name = cleanName;
    }
  }

  if (hasEmail && cleanEmail !== currentEmail) {
    if (cleanEmail) {
      const existingEmail = await authClient
          .getUserByEmail(cleanEmail)
          .catch(() => null);
      if (existingEmail && existingEmail.uid !== uid) {
        return {
          success: false,
          error: "A user with this email address already exists.",
        };
      }
      authUpdatePayload.email = cleanEmail;
      authUpdatePayload.emailVerified = false;
      authCredentialsChanged = true;
    } else if (currentEmail) {
      if (!nextPhoneForAuth) {
        return {
          success: false,
          error: "Cannot remove email without a mobile number.",
        };
      }
      authUpdatePayload.email = null;
      if (existingProviderIds.includes("password")) {
        providersToUnlink.push("password");
      }
      authCredentialsChanged = true;
    }
  }
  if (hasEmail && cleanEmail !== fsEmail) {
    firestoreUpdate.email = cleanEmail;
  }

  if (hasMobile && nextPhoneForAuth !== currentPhone) {
    if (nextPhoneForAuth) {
      const existingPhone = await authClient
          .getUserByPhoneNumber(nextPhoneForAuth)
          .catch(() => null);
      if (existingPhone && existingPhone.uid !== uid) {
        return {
          success: false,
          error: "A user with this mobile number already exists.",
        };
      }
      authUpdatePayload.phoneNumber = nextPhoneForAuth;
      authCredentialsChanged = true;
    } else if (currentPhone) {
      if (!cleanEmail) {
        return {
          success: false,
          error: "Cannot remove mobile number without an email address.",
        };
      }
      authUpdatePayload.phoneNumber = null;
      if (existingProviderIds.includes("phone")) {
        providersToUnlink.push("phone");
      }
      authCredentialsChanged = true;
    }
  }
  if (hasMobile && cleanMobile !== fsMobile) {
    firestoreUpdate.mobile = cleanMobile;
    firestoreUpdate.phone = cleanMobile;
  }

  if (hasPassword) {
    authUpdatePayload.password = payload.password;
    authCredentialsChanged = true;
  }

  if (providersToUnlink.length > 0) {
    authUpdatePayload.providersToUnlink = providersToUnlink;
  }

  const hasAuthChanges = Object.keys(authUpdatePayload).length > 0;
  const hasFirestoreChanges = Object.keys(firestoreUpdate).length > 0;

  if (!hasAuthChanges && !hasFirestoreChanges) {
    return {
      success: true,
      changed: false,
      requiresReauth: false,
      message: "No changes detected.",
      data: {
        uid,
        name: cleanName || fsName,
        email: cleanEmail,
        mobile: cleanMobile || normalizeMobile(currentPhone),
      },
    };
  }

  const authSnapshot = {
    displayName: userRecord.displayName || null,
    email: userRecord.email || null,
    phoneNumber: userRecord.phoneNumber || null,
  };

  if (hasAuthChanges) {
    try {
      await authClient.updateUser(uid, authUpdatePayload);
    } catch (authError) {
      return {
        success: false,
        error:
          authError?.message || "Failed to update authentication credentials.",
      };
    }
  }

  if (hasFirestoreChanges) {
    try {
      await userRef.set(
          {
            uid,
            ...firestoreUpdate,
            updatedAt: serverTimestamp(),
          },
          {merge: true},
      );
    } catch (firestoreError) {
      if (hasAuthChanges) {
        await authClient.updateUser(uid, authSnapshot).catch(() => {});
      }
      throw firestoreError;
    }
  }

  if (authCredentialsChanged) {
    await authClient.revokeRefreshTokens(uid);
  }

  return {
    success: true,
    changed: true,
    requiresReauth: authCredentialsChanged,
    message: authCredentialsChanged ?
      "Profile and auth updated. Please sign in with your new credentials." :
      "Profile updated successfully.",
    data: {
      uid,
      name: cleanName || fsName,
      email: cleanEmail,
      mobile: cleanMobile || normalizeMobile(currentPhone),
    },
  };
};
