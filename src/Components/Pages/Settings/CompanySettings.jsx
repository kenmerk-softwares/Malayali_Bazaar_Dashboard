/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useState } from "react";
import {
  Building2,
  Info,
  Landmark,
  Smartphone,
  Save,
  RotateCcw,
} from "lucide-react";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";

import { db, auth } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { useCompanyInfo } from "../../Shared/hooks/CompanyInfoContext";
import { LEGAL_INFO } from "../../Shared/constants/legal";

const DEFAULT_COMPANY_INFO = {
  // App & Contact Information
  appName: "",
  tagline: "",
  supportEmail: "",
  supportPhone: "",
  whatsappNumber: "",
  websiteUrl: "",

  // Company & Legal Details
  companyName: "",
  registrationNumber: "",
  taxNumber: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "",

  // Bank Details
  bankName: "",
  accountHolderName: "",
  accountNumber: "",
  branchCode: "",
  iban: "",
  swiftCode: "",
  branchName: "",
  upiId: "",
};

const INPUT_CLASS =
  "w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:bg-gray-50 disabled:text-gray-500";

const LABEL_CLASS = "mb-1.5 block text-xs font-semibold text-gray-700";

function SectionCard({ icon: Icon, title, subtitle, children }) {
  return (
    <div className="rounded-2xl border border-tertiary/40 bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-start gap-3 border-b border-gray-100 pb-4">
        <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
          <Icon size={20} />
        </div>
        <div>
          <h2 className="text-base font-bold text-primary">{title}</h2>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function FormField({
  label,
  name,
  value,
  onChange,
  placeholder,
  type = "text",
  disabled = false,
  className = "",
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={LABEL_CLASS}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        className={INPUT_CLASS}
      />
    </div>
  );
}

export default function CompanySettings() {
  const { showToast } = useToast();
  const { appName } = useCompanyInfo();

  const [formData, setFormData] = useState(DEFAULT_COMPANY_INFO);
  const [savedData, setSavedData] = useState(DEFAULT_COMPANY_INFO);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const settingsRef = doc(db, "app_settings", "company_info");
    const unsubscribe = onSnapshot(
      settingsRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() || {};
          const merged = Object.keys(DEFAULT_COMPANY_INFO).reduce(
            (acc, key) => {
              acc[key] = typeof data[key] === "string" ? data[key] : "";
              return acc;
            },
            {}
          );
          setFormData(merged);
          setSavedData(merged);
        } else {
          setFormData(DEFAULT_COMPANY_INFO);
          setSavedData(DEFAULT_COMPANY_INFO);
        }
        setLoading(false);
      },
      (error) => {
        console.error("Error loading company settings:", error);
        setLoading(false);
        showToast("Unable to load company & app settings.", "error");
      }
    );

    return unsubscribe;
  }, [showToast]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleReset = () => {
    setFormData(savedData);
    showToast("Unsaved changes reverted.", "info");
  };

  const hasChanges = Object.keys(DEFAULT_COMPANY_INFO).some(
    (key) => formData[key] !== savedData[key]
  );

  const handleSave = async (event) => {
    if (event) event.preventDefault();

    const trimmedEmail = formData.supportEmail.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      showToast("Please enter a valid support email address.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = Object.keys(DEFAULT_COMPANY_INFO).reduce((acc, key) => {
        acc[key] = String(formData[key] || "").trim();
        return acc;
      }, {});

      await setDoc(
        doc(db, "app_settings", "company_info"),
        {
          ...payload,
          updatedAt: serverTimestamp(),
          updatedBy: auth.currentUser?.uid || null,
        },
        { merge: true }
      );

      showToast("Company & app settings saved successfully.", "success");
    } catch (error) {
      console.error("Failed to save company settings:", error);
      showToast(
        error?.message || "Failed to save company & app settings.",
        "error"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container min-h-screen bg-white pb-12">
      <form onSubmit={handleSave} className="mx-auto max-w-7xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <h1 className="bg-gradient-to-br from-gray-900 to-secondary bg-clip-text text-3xl font-bold text-transparent">
              Company &amp; App Info
            </h1>
            <p className="mt-2 text-sm text-gray-500">
              Manage your app branding, legal company information, and bank
              details.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {hasChanges && (
              <button
                type="button"
                onClick={handleReset}
                disabled={loading || saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
              >
                <RotateCcw size={16} />
                Discard
              </button>
            )}

            <button
              type="submit"
              disabled={loading || saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md transition hover:bg-secondary disabled:opacity-60"
            >
              <Save size={16} />
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </div>

        {/* App & Contact Information */}
        <SectionCard
          icon={Smartphone}
          title="App & Contact Information"
          subtitle="Public app name, support channels, and website links."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <FormField
              label="App Name"
              name="appName"
              value={formData.appName}
              onChange={handleChange}
              placeholder="e.g. AsianAvenue"
              disabled={loading}
            />
            <FormField
              label="Tagline"
              name="tagline"
              value={formData.tagline}
              onChange={handleChange}
              placeholder="e.g. Fresh groceries delivered to your door"
              disabled={loading}
            />
            <FormField
              label="Website URL"
              name="websiteUrl"
              value={formData.websiteUrl}
              onChange={handleChange}
              placeholder="https://example.com"
              disabled={loading}
            />
            <FormField
              label="Support Email"
              name="supportEmail"
              type="email"
              value={formData.supportEmail}
              onChange={handleChange}
              placeholder="support@company.com"
              disabled={loading}
            />
            <FormField
              label="Support Phone"
              name="supportPhone"
              value={formData.supportPhone}
              onChange={handleChange}
              placeholder="+44 20 1234 5678"
              disabled={loading}
            />
            <FormField
              label="WhatsApp Number"
              name="whatsappNumber"
              value={formData.whatsappNumber}
              onChange={handleChange}
              placeholder="+44 7700 900077"
              disabled={loading}
            />
          </div>
        </SectionCard>

        {/* Company & Legal Details */}
        <SectionCard
          icon={Building2}
          title="Company & Legal Details"
          subtitle="Registered business name, tax identifiers, and office address."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <FormField
              label="Registered Company Name"
              name="companyName"
              value={formData.companyName}
              onChange={handleChange}
              placeholder="e.g. AsianAvenue"
              disabled={loading}
            />
            <FormField
              label="Company Registration No."
              name="registrationNumber"
              value={formData.registrationNumber}
              onChange={handleChange}
              placeholder="e.g. 12345678"
              disabled={loading}
            />
            <FormField
              label="VAT / GST / Tax ID"
              name="taxNumber"
              value={formData.taxNumber}
              onChange={handleChange}
              placeholder="e.g. GB123456789"
              disabled={loading}
            />
            <FormField
              label="Address Line 1"
              name="addressLine1"
              value={formData.addressLine1}
              onChange={handleChange}
              placeholder="Street address, building"
              disabled={loading}
              className="md:col-span-2 lg:col-span-2"
            />
            <FormField
              label="Address Line 2"
              name="addressLine2"
              value={formData.addressLine2}
              onChange={handleChange}
              placeholder="Suite, unit, floor (optional)"
              disabled={loading}
            />
            <FormField
              label="City"
              name="city"
              value={formData.city}
              onChange={handleChange}
              placeholder="e.g. London"
              disabled={loading}
            />
            <FormField
              label="State / County"
              name="state"
              value={formData.state}
              onChange={handleChange}
              placeholder="e.g. Greater London"
              disabled={loading}
            />
            <FormField
              label="Postal / ZIP Code"
              name="postalCode"
              value={formData.postalCode}
              onChange={handleChange}
              placeholder="e.g. SW1A 1AA"
              disabled={loading}
            />
            <FormField
              label="Country"
              name="country"
              value={formData.country}
              onChange={handleChange}
              placeholder="e.g. United Kingdom"
              disabled={loading}
            />
          </div>
        </SectionCard>

        {/* Bank Details */}
        <SectionCard
          icon={Landmark}
          title="Bank Details"
          subtitle="Bank account information used for invoices, transfers, and settlements."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <FormField
              label="Bank Name"
              name="bankName"
              value={formData.bankName}
              onChange={handleChange}
              placeholder="e.g. Barclays Bank"
              disabled={loading}
            />
            <FormField
              label="Account Holder Name"
              name="accountHolderName"
              value={formData.accountHolderName}
              onChange={handleChange}
              placeholder="e.g. AsianAvenue"
              disabled={loading}
            />
            <FormField
              label="Account Number"
              name="accountNumber"
              value={formData.accountNumber}
              onChange={handleChange}
              placeholder="e.g. 12345678"
              disabled={loading}
            />
            <FormField
              label="Sort Code / IFSC / Routing No."
              name="branchCode"
              value={formData.branchCode}
              onChange={handleChange}
              placeholder="e.g. 20-00-00"
              disabled={loading}
            />
            <FormField
              label="IBAN"
              name="iban"
              value={formData.iban}
              onChange={handleChange}
              placeholder="e.g. GB29BARC20000012345678"
              disabled={loading}
            />
            <FormField
              label="SWIFT / BIC Code"
              name="swiftCode"
              value={formData.swiftCode}
              onChange={handleChange}
              placeholder="e.g. BARCGB22"
              disabled={loading}
            />
            <FormField
              label="Branch Name"
              name="branchName"
              value={formData.branchName}
              onChange={handleChange}
              placeholder="e.g. Canary Wharf Branch"
              disabled={loading}
            />
            <FormField
              label="UPI ID (Optional)"
              name="upiId"
              value={formData.upiId}
              onChange={handleChange}
              placeholder="e.g. business@upi"
              disabled={loading}
            />
          </div>
        </SectionCard>

        {/* About & Software Ownership */}
        <SectionCard
          icon={Info}
          title="About & Software Ownership"
          subtitle="Official software ownership, application version, and proprietary licensing information."
        >
          <dl className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-gray-100 bg-slate-50/70 p-3.5">
              <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                Company
              </dt>
              <dd className="mt-1 font-semibold text-gray-900">
                {LEGAL_INFO.company}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 bg-slate-50/70 p-3.5">
              <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                Owner
              </dt>
              <dd className="mt-1 font-semibold text-gray-900">
                {LEGAL_INFO.owner}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 bg-slate-50/70 p-3.5">
              <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                Application Name
              </dt>
              <dd className="mt-1 font-medium text-gray-800">
                {appName} — Admin Dashboard
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 bg-slate-50/70 p-3.5">
              <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                Application Version
              </dt>
              <dd className="mt-1 font-medium text-gray-800">
                {LEGAL_INFO.appVersion}
              </dd>
            </div>
            <div className="rounded-xl border border-gray-100 bg-slate-50/70 p-3.5 md:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                Copyright
              </dt>
              <dd className="mt-1 font-medium text-gray-800">
                {LEGAL_INFO.copyright}
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
            {LEGAL_INFO.proprietaryNotice}
          </p>
        </SectionCard>

        {/* Bottom Save Bar */}
        <div className="flex items-center justify-end gap-3 pt-2">
          {hasChanges && (
            <button
              type="button"
              onClick={handleReset}
              disabled={loading || saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
            >
              <RotateCcw size={16} />
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={loading || saving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold text-white shadow-md transition hover:bg-secondary disabled:opacity-60"
          >
            <Save size={16} />
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
