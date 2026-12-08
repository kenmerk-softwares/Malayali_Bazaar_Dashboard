import {HttpsError} from "firebase-functions/v2/https";
import {db} from "../../shared/config.js";
import {
  addAdminValidator,
  addPermissionsValidator,
  addUserValidator,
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

  const {email, name, mobile = "", placeId = ""} = validateResult.data;
  const cleanPlaceId = String(placeId || "").trim();
  const cleanMobile = String(mobile || "").trim();
  let schemeId = "";
  let schemeName = "";
  let placeName = "";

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

  await ref.set({
    uid,
    email,
    name,
    mobile: cleanMobile,
    createdAt: new Date(),
    updatedAt: new Date(),
    schemeId,
    schemeName,
    placeId: cleanPlaceId,
    placeName,
  });

  return {success: true, message: "User created successfully", code: 200};
});

export {manageAdmin, managePermission, addNewUser};
