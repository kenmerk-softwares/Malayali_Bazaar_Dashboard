/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable max-len */
import {FieldValue} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {logInfo} from "../../shared/logger.js";

const vendorsCollection = db.collection("vendors");
const vendorPaymentsCollection = db.collection("vendor_payments");
const purchaseBillsCollection = db.collection("purchase_bills");

export const normalizeVendorDoc = (docSnap) => {
  const data = docSnap.data() || {};
  const isActive =
    data.isActive !== undefined ?
      Boolean(data.isActive) :
      data.status !== undefined ?
        Boolean(data.status) :
        true;

  return {
    id: docSnap.id,
    vendorId: docSnap.id,
    name: String(data.name || "").trim(),
    companyName: String(data.companyName || "").trim(),
    phone: String(data.phone || "").trim(),
    email: String(data.email || "").trim(),
    address: String(data.address || "").trim(),
    city: String(data.city || "").trim(),
    postalCode: String(data.postalCode || "").trim(),
    country: String(data.country || "Germany").trim(),
    taxId: String(data.taxId || "").trim(),
    paymentTerms: String(data.paymentTerms || "").trim(),
    notes: String(data.notes || "").trim(),
    openingBalance: Number(data.openingBalance || 0),
    totalPurchases: Number(data.totalPurchases || 0),
    totalPaid: Number(data.totalPaid || 0),
    balanceDue: Number(data.balanceDue || 0),
    isActive,
    lastPaymentAmount: Number(data.lastPaymentAmount || 0),
    lastPaymentAt: data.lastPaymentAt || null,
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null,
  };
};

export const listVendors = async ({search = "", status = "all"} = {}) => {
  const snapshot = await vendorsCollection.get();
  let vendors = snapshot.docs.map(normalizeVendorDoc);

  if (status === "active") {
    vendors = vendors.filter((v) => v.isActive);
  } else if (status === "inactive") {
    vendors = vendors.filter((v) => !v.isActive);
  }

  const term = String(search || "").trim().toLowerCase();
  if (term) {
    vendors = vendors.filter((v) =>
      [v.name, v.companyName, v.phone, v.email, v.city, v.taxId]
          .some((field) => String(field || "").toLowerCase().includes(term)),
    );
  }

  vendors.sort((a, b) => a.name.localeCompare(b.name));
  return vendors;
};

export const getVendorDetails = async (vendorId) => {
  const vendorSnap = await vendorsCollection.doc(vendorId).get();
  if (!vendorSnap.exists) {
    return null;
  }

  const [paymentsSnap, billsSnap] = await Promise.all([
    vendorPaymentsCollection.where("vendorId", "==", vendorId).get(),
    purchaseBillsCollection.where("vendorId", "==", vendorId).get(),
  ]);

  const payments = paymentsSnap.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  }));

  const purchaseBills = billsSnap.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  }));

  return {
    vendor: normalizeVendorDoc(vendorSnap),
    payments,
    purchaseBills,
  };
};

export const createVendor = async (data, adminUser) => {
  const docRef = vendorsCollection.doc();
  const openingBalance = Number(data.openingBalance || 0);

  const payload = {
    vendorId: docRef.id,
    name: data.name,
    companyName: data.companyName || "",
    phone: data.phone || "",
    email: data.email || "",
    address: data.address || "",
    city: data.city || "",
    postalCode: data.postalCode || "",
    country: data.country || "Germany",
    taxId: data.taxId || "",
    paymentTerms: data.paymentTerms || "",
    notes: data.notes || "",
    openingBalance,
    totalPurchases: 0,
    totalPaid: 0,
    balanceDue: openingBalance,
    isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
    createdBy: adminUser?.id || adminUser?.uid || null,
    updatedBy: adminUser?.id || adminUser?.uid || null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  await docRef.set(payload);
  logInfo("Vendor created", {vendorId: docRef.id, name: data.name});

  const saved = await docRef.get();
  return normalizeVendorDoc(saved);
};

export const updateVendor = async (vendorId, data, adminUser) => {
  const docRef = vendorsCollection.doc(vendorId);
  const existing = await docRef.get();

  if (!existing.exists) {
    return null;
  }

  const updatePayload = {
    name: data.name,
    companyName: data.companyName || "",
    phone: data.phone || "",
    email: data.email || "",
    address: data.address || "",
    city: data.city || "",
    postalCode: data.postalCode || "",
    country: data.country || "Germany",
    taxId: data.taxId || "",
    paymentTerms: data.paymentTerms || "",
    notes: data.notes || "",
    isActive: data.isActive !== undefined ? Boolean(data.isActive) : true,
    updatedBy: adminUser?.id || adminUser?.uid || null,
    updatedAt: FieldValue.serverTimestamp(),
  };

  await docRef.update(updatePayload);
  logInfo("Vendor updated", {vendorId, name: data.name});

  const updated = await docRef.get();
  return normalizeVendorDoc(updated);
};

export const toggleVendorStatus = async (vendorId, isActive, adminUser) => {
  const docRef = vendorsCollection.doc(vendorId);
  const existing = await docRef.get();

  if (!existing.exists) {
    return null;
  }

  await docRef.update({
    isActive: Boolean(isActive),
    updatedBy: adminUser?.id || adminUser?.uid || null,
    updatedAt: FieldValue.serverTimestamp(),
  });

  logInfo("Vendor status toggled", {vendorId, isActive: Boolean(isActive)});
  const updated = await docRef.get();
  return normalizeVendorDoc(updated);
};

export const deleteVendor = async (vendorId) => {
  const docRef = vendorsCollection.doc(vendorId);
  const existing = await docRef.get();

  if (!existing.exists) {
    return {deleted: false, reason: "not_found"};
  }

  const billsSnap = await purchaseBillsCollection
      .where("vendorId", "==", vendorId)
      .limit(1)
      .get();

  if (!billsSnap.empty) {
    return {deleted: false, reason: "has_bills"};
  }

  await docRef.delete();
  logInfo("Vendor deleted", {vendorId});
  return {deleted: true};
};

export const recordVendorPayment = async (data, adminUser) => {
  const {vendorId, amount, paymentMethod, referenceNo, note} = data;

  return db.runTransaction(async (transaction) => {
    const vendorRef = vendorsCollection.doc(vendorId);
    const vendorSnap = await transaction.get(vendorRef);

    if (!vendorSnap.exists) {
      return null;
    }

    const vendorData = vendorSnap.data() || {};
    const currentPaid = Number(vendorData.totalPaid || 0);
    const currentBalanceDue = Number(vendorData.balanceDue || 0);
    const newTotalPaid = Number((currentPaid + amount).toFixed(2));
    const newBalanceDue = Number(Math.max(0, currentBalanceDue - amount).toFixed(2));

    const paymentRef = vendorPaymentsCollection.doc();

    transaction.update(vendorRef, {
      totalPaid: newTotalPaid,
      balanceDue: newBalanceDue,
      lastPaymentAmount: amount,
      lastPaymentAt: FieldValue.serverTimestamp(),
      updatedBy: adminUser?.id || adminUser?.uid || null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    transaction.set(paymentRef, {
      paymentId: paymentRef.id,
      vendorId,
      vendorName: vendorData.name || "",
      amount,
      paymentMethod,
      referenceNo: referenceNo || "",
      note: note || "",
      recordedBy: adminUser?.id || adminUser?.uid || null,
      recordedByName: adminUser?.name || adminUser?.email || "Admin",
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      paymentId: paymentRef.id,
      vendorId,
      totalPaid: newTotalPaid,
      balanceDue: newBalanceDue,
    };
  });
};
