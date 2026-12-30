/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useState } from "react";
import { X, LoaderCircle, Building2 } from "lucide-react";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";

const functions = getFunctions(app, "europe-west1");
const manageVendorCallable = httpsCallable(functions, "manageVendor");

const INITIAL_FORM = {
  name: "",
  companyName: "",
  phone: "",
  email: "",
  taxId: "",
  paymentTerms: "",
  openingBalance: "",
  address: "",
  city: "",
  postalCode: "",
  country: "Germany",
  notes: "",
  isActive: true,
};

export default function VendorFormModal({
  isOpen,
  onClose,
  vendor = null,
  onSaved,
}) {
  const { showToast } = useToast();
  const [form, setForm] = useState(INITIAL_FORM);
  const [saving, setSaving] = useState(false);

  const isEdit = Boolean(vendor?.id);

  useEffect(() => {
    if (!isOpen) return;

    if (vendor) {
      setForm({
        name: vendor.name || "",
        companyName: vendor.companyName || "",
        phone: vendor.phone || "",
        email: vendor.email || "",
        taxId: vendor.taxId || "",
        paymentTerms: vendor.paymentTerms || "",
        openingBalance:
          vendor.openingBalance !== undefined && vendor.openingBalance !== null
            ? String(vendor.openingBalance)
            : "",
        address: vendor.address || "",
        city: vendor.city || "",
        postalCode: vendor.postalCode || "",
        country: vendor.country || "Germany",
        notes: vendor.notes || "",
        isActive: vendor.isActive !== undefined ? Boolean(vendor.isActive) : true,
      });
    } else {
      setForm(INITIAL_FORM);
    }
  }, [isOpen, vendor]);

  if (!isOpen) return null;

  const handleChange = (field) => (e) => {
    const value =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast("Vendor name is required", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        companyName: form.companyName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        taxId: form.taxId.trim(),
        paymentTerms: form.paymentTerms.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        postalCode: form.postalCode.trim(),
        country: form.country.trim() || "Germany",
        notes: form.notes.trim(),
        isActive: Boolean(form.isActive),
      };

      if (!isEdit) {
        payload.openingBalance = Number(form.openingBalance || 0);
      } else {
        payload.vendorId = vendor.id;
      }

      const res = await manageVendorCallable({
        action: isEdit ? "update" : "create",
        fields: payload,
      });

      const result = res?.data;
      if (!result?.success) {
        showToast(result?.message || "Failed to save vendor", "error");
        return;
      }

      showToast(
        result.message ||
          (isEdit ? "Vendor updated successfully" : "Vendor created successfully"),
        "success"
      );
      if (typeof onSaved === "function") {
        onSaved(result.data);
      }
      onClose();
    } catch (error) {
      showToast(error?.message || "Failed to save vendor", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-modal-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Building2 size={20} />
            </div>
            <div>
              <h2
                id="vendor-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                {isEdit ? "Edit Vendor" : "Add New Vendor"}
              </h2>
              <p className="text-xs text-slate-500">
                {isEdit
                  ? "Update vendor contact, tax, and status details"
                  : "Register a new supplier or vendor account"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Vendor Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={handleChange("name")}
                placeholder="e.g. Spice Traders GmbH"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Company / Trade Name
              </label>
              <input
                type="text"
                value={form.companyName}
                onChange={handleChange("companyName")}
                placeholder="Optional legal company name"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Phone Number
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={handleChange("phone")}
                placeholder="+49 123 456789"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                type="email"
                value={form.email}
                onChange={handleChange("email")}
                placeholder="billing@vendor.de"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                VAT / Tax ID
              </label>
              <input
                type="text"
                value={form.taxId}
                onChange={handleChange("taxId")}
                placeholder="DE123456789"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Payment Terms
              </label>
              <input
                type="text"
                value={form.paymentTerms}
                onChange={handleChange("paymentTerms")}
                placeholder="e.g. Net 15, Net 30, Immediate"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            {!isEdit && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Opening Balance (EUR)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.openingBalance}
                  onChange={handleChange("openingBalance")}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
            )}

            <div className={!isEdit ? "" : "sm:col-span-2"}>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Street Address
              </label>
              <input
                type="text"
                value={form.address}
                onChange={handleChange("address")}
                placeholder="Street and house number"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                City
              </label>
              <input
                type="text"
                value={form.city}
                onChange={handleChange("city")}
                placeholder="e.g. Berlin"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Postal Code
                </label>
                <input
                  type="text"
                  value={form.postalCode}
                  onChange={handleChange("postalCode")}
                  placeholder="10115"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Country
                </label>
                <input
                  type="text"
                  value={form.country}
                  onChange={handleChange("country")}
                  placeholder="Germany"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Notes
              </label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={handleChange("notes")}
                placeholder="Additional notes about this vendor..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={handleChange("isActive")}
                  className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                />
                <span className="text-sm font-medium text-slate-700">
                  Vendor is active
                </span>
              </label>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-60"
            >
              {saving && <LoaderCircle size={16} className="animate-spin" />}
              {isEdit ? "Save Changes" : "Create Vendor"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
