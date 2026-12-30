/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {HttpsError} from "firebase-functions/v2/https";
import {FieldValue} from "firebase-admin/firestore";
import {db, auth} from "../../shared/config.js";
import {
  addAdminValidator,
  addPermissionsValidator,
  addUserValidator,
  adminCreateCustomerValidator,
} from "./admin.validation.js";

import {addAdminUserService, editPermissionsService} from "./admin.service.js";
/* eslint-disable max-len */
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {requireActiveAdmin} from "../../shared/utils.js";

// ======================================================
// MANAGE ADMIN USERS
// ======================================================

const manageAdmin = callableWrapper(async (req) => {
  await requireActiveAdmin(req, "You are not authorized to manage admin accounts.");
  const validationResult = addAdminValidator(req.data || {});
  if (!validationResult.success) {
    return validationResult;
  }
  return addAdminUserService(validationResult.data, req);
});

// ======================================================
// MANAGE PERMISSIONS
// ======================================================

const managePermission = callableWrapper(async (req) => {
  await requireActiveAdmin(req, "You are not authorized to manage permissions.");
  const validationResult = addPermissionsValidator(req.data || {});
  if (!validationResult.success) {
    return validationResult;
  }
  return editPermissionsService(validationResult.data, req);
});

// ============================ NEW USER DOCUMENT CREATION =============================== //

const addNewUser = callableWrapper(async (req) => {
  const uid = req.auth.uid;
  const payload = req.data || {};

  const ref = db.collection("users").doc(uid);
  const userDoc = await ref.get();
  if (userDoc.exists) {
    return {success: true, message: "User already exists", code: 200};
  }

  const validateResult = addUserValidator(payload);
  if (!validateResult.success) {
    return validateResult;
  }

  const {
    email,
    name,
    mobile = "",
    placeId = "",
    placeName: payloadPlaceName = "",
    platform = "",
  } = validateResult.data;
  const cleanPlaceId = String(placeId || "").trim();
  const cleanMobile = String(mobile || "").trim();
  const cleanPlatform = String(platform || "").trim();
  let schemeId = "";
  let schemeName = "";
  let placeName = String(payloadPlaceName || "").trim();

  if (cleanPlaceId) {
    const placeSnap = await db.collection("delivery_places").doc(cleanPlaceId).get();
    if (!placeSnap.exists) {
      throw new HttpsError("not-found", "Delivery place not found.");
    }
    const placeData = placeSnap.data() || {};
    schemeId = String(placeData.schemeId || "").trim();
    placeName = String(
        placeData.placeName || placeData.city || placeData.cityName || "",
    ).trim();

    if (schemeId) {
      const schemeSnap = await db.collection("schemes").doc(schemeId).get();
      if (schemeSnap.exists) {
        schemeName = String(schemeSnap.data()?.schemeName || "").trim();
      }
    }
  }

  if (!schemeId) {
    const defaultSchemeSnap = await db
        .collection("schemes")
        .where("isDefault", "==", true)
        .limit(1)
        .get();
    if (!defaultSchemeSnap.empty) {
      const defaultDoc = defaultSchemeSnap.docs[0];
      const defaultData = defaultDoc.data() || {};
      if (defaultData.status !== false) {
        schemeId = String(defaultData.schemeId || defaultDoc.id).trim();
        schemeName = String(defaultData.schemeName || "").trim();
      }
    }
  }

  if (!cleanPlaceId && placeName) {
    const placeNameLower = placeName.toLowerCase();
    const existingCourierPlaceSnap = await db
        .collection("courier_places")
        .where("placeNameLower", "==", placeNameLower)
        .limit(1)
        .get();

    if (existingCourierPlaceSnap.empty) {
      const courierPlaceRef = db.collection("courier_places").doc();
      const now = new Date();
      await courierPlaceRef.set({
        placeId: courierPlaceRef.id,
        placeName,
        placeNameLower,
        city: placeName,
        deliveryType: "courier",
        schemeId,
        schemeName,
        status: true,
        source: "user_signup",
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  await ref.set({
    uid,
    email,
    name,
    mobile: cleanMobile,
    platform: cleanPlatform,
    createdAt: new Date(),
    updatedAt: new Date(),
    schemeId,
    schemeName,
    placeId: cleanPlaceId,
    placeName,
    redeemCoin: true,
  });

  return {success: true, message: "User created successfully", code: 200};
});

// ============================ ADMIN CUSTOMER CREATION =============================== //

const adminCreateCustomer = callableWrapper(async (req) => {
  await requireActiveAdmin(req, "You are not authorized to create customer accounts.");
  const validateResult = adminCreateCustomerValidator(req.data || {});
  if (!validateResult.success) {
    return validateResult;
  }

  const {
    authMethod,
    name,
    email = "",
    mobile = "",
    password = "",
    placeId = "",
    schemeId: payloadSchemeId = "",
    city: payloadCity = "",
    status = "Active",
    notes = "",
  } = validateResult.data;

  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanMobile = String(mobile || "").replace(/[\s()-]/g, "").trim();
  const cleanPlaceId = String(placeId || "").trim();
  let schemeId = String(payloadSchemeId || "").trim();
  let schemeName = "";
  let placeName = "";
  let city = String(payloadCity || "").trim();

  if (cleanPlaceId) {
    const placeSnap = await db.collection("delivery_places").doc(cleanPlaceId).get();
    if (!placeSnap.exists) {
      return {success: false, error: "Selected delivery place not found."};
    }
    const placeData = placeSnap.data() || {};
    placeName = String(
        placeData.placeName || placeData.city || placeData.cityName || "",
    ).trim();
    if (!city) {
      city = String(placeData.city || placeData.cityName || "").trim();
    }
    if (!schemeId && placeData.schemeId) {
      schemeId = String(placeData.schemeId).trim();
    }
  }

  if (schemeId) {
    const schemeSnap = await db.collection("schemes").doc(schemeId).get();
    if (schemeSnap.exists) {
      schemeName = String(schemeSnap.data()?.schemeName || "").trim();
    }
  } else {
    const defaultSchemeSnap = await db
        .collection("schemes")
        .where("isDefault", "==", true)
        .limit(1)
        .get();
    if (!defaultSchemeSnap.empty) {
      const defaultDoc = defaultSchemeSnap.docs[0];
      const defaultData = defaultDoc.data() || {};
      if (defaultData.status !== false) {
        schemeId = String(defaultData.schemeId || defaultDoc.id).trim();
        schemeName = String(defaultData.schemeName || "").trim();
      }
    }
  }

  if (cleanEmail) {
    const existingEmail = await auth.getUserByEmail(cleanEmail).catch(() => null);
    if (existingEmail) {
      return {success: false, error: "A user with this email address already exists."};
    }
  }

  const normalizedPhoneForAuth = cleanMobile && !cleanMobile.startsWith("+") ?
    `+${cleanMobile}` :
    cleanMobile;

  if (authMethod === "mobile" && normalizedPhoneForAuth) {
    const existingPhone = await auth.getUserByPhoneNumber(normalizedPhoneForAuth).catch(() => null);
    if (existingPhone) {
      return {success: false, error: "A user with this mobile number already exists."};
    }
  }

  const createPayload = {
    displayName: name,
    disabled: status === "Blocked",
  };
  if (cleanEmail) createPayload.email = cleanEmail;
  if (password) createPayload.password = password;
  if (authMethod === "mobile" && normalizedPhoneForAuth) {
    createPayload.phoneNumber = normalizedPhoneForAuth;
  }

  let userRecord;
  try {
    userRecord = await auth.createUser(createPayload);
  } catch (authError) {
    return {
      success: false,
      error: authError?.message || "Failed to create authentication account.",
    };
  }

  const uid = userRecord.uid;
  try {
    await db.collection("users").doc(uid).set({
      uid,
      name,
      email: cleanEmail,
      mobile: cleanMobile,
      phone: cleanMobile,
      city,
      placeId: cleanPlaceId,
      placeName,
      schemeId,
      schemeName,
      status,
      isActive: status === "Active",
      isBlocked: status === "Blocked",
      redeemCoin: true,
      notes: String(notes || "").trim(),
      platform: "admin_dashboard",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (firestoreError) {
    await auth.deleteUser(uid).catch(() => {});
    throw firestoreError;
  }

  return {
    success: true,
    message: "Customer created successfully.",
    data: {uid, name, email: cleanEmail, mobile: cleanMobile, placeId: cleanPlaceId, placeName, schemeId, schemeName},
  };
});

export {manageAdmin, managePermission, addNewUser, adminCreateCustomer};
