/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getFunctions, httpsCallable } from "firebase/functions";
import { collection, getDocs, limit, query } from "firebase/firestore";
import {
  Plus,
  Edit,
  Trash2,
  X,
  RefreshCw,
  Loader2,
  Tag,
  CalendarDays,
  Eye,
  EyeOff,
  Search,
  Check,
} from "lucide-react";

import { app, db } from "../../Config/Firebase";
import CommonTable from "../../Shared/Pages/CommonTable";
import { formatCurrency } from "../../Shared/utils/formatters";
import { useConfirm } from "../../Shared/ui/ConfirmDialog";

const functions = getFunctions(app, "europe-west1");
const initialForm = {
  name: "",
  code: "",
  desc: "",
  discountType: "percentage",
  discountValue: "",
  startDate: "",
  expirationDate: "",
  minimumOrderValue: "0",
  maxDiscountValue: "",
  usageLimit: "1000",
  usagePerUser: "1",
  currentUsage: "",
  promocodeType: "common",
  eligibleCustomers: [],
  isSingleUse: false,
  status: true,
  visibility: true,
};

const toDateTimeLocal = (value) => {
  if (!value) return "";
  let date;
  if (value instanceof Date) date = value;
  else if (typeof value?.toDate === "function") date = value.toDate();
  else if (typeof value === "object" && (value.seconds || value._seconds)) {
    date = new Date((value.seconds || value._seconds) * 1000);
  } else {
    date = new Date(value);
  }
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

const toIdArray = (value) =>
  Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [...new Set(value.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean))]
      : [];

const formatDate = (value) => {
  const local = toDateTimeLocal(value);
  if (!local) return "—";
  const date = new Date(local);
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const CODE_PATTERN = /^[A-Z0-9_-]+$/;

const formatDeliveryTypeLabel = (value) => {
  const clean = String(value || "").trim();
  if (!clean) return "";
  const formatted = clean
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
  return formatted.toLowerCase().includes("delivery")
    ? formatted
    : `${formatted} Delivery`;
};

const getPromoId = (promo) => promo.promoCodeId || promo.id || promo.docId;

const getErrorMessage = (error) =>
  error?.details?.message || error?.message || "Something went wrong. Please try again.";

const validatePromoForm = (form, { promos = [], editingPromo = null } = {}) => {
  const errors = {};
  const name = form.name.trim();
  const code = form.code.trim().toUpperCase();
  const discountValue = Number(form.discountValue);
  const usageLimit = Number(form.usageLimit);
  const usagePerUser = Number(form.usagePerUser);
  const currentUsage =
    form.currentUsage === "" ? 0 : Number(form.currentUsage);
  const minimumOrderValue =
    form.minimumOrderValue === "" ? 0 : Number(form.minimumOrderValue);
  const maxDiscountValue =
    form.maxDiscountValue === "" ? null : Number(form.maxDiscountValue);

  if (!name) {
    errors.name = "Promo code name is required.";
  }

  if (!code) {
    errors.code = "Promo code is required.";
  } else if (!CODE_PATTERN.test(code)) {
    errors.code = "Use only letters, numbers, hyphens (-), or underscores (_).";
  } else {
    const editingId = editingPromo ? getPromoId(editingPromo) : null;
    const duplicate = promos.find(
      (item) =>
        String(item.code || "").trim().toUpperCase() === code &&
        getPromoId(item) !== editingId
    );
    if (duplicate) {
      errors.code = `Promo code "${code}" already exists.`;
    }
  }

  if (
    form.discountValue === "" ||
    !Number.isFinite(discountValue) ||
    discountValue <= 0
  ) {
    errors.discountValue = "Enter a discount value greater than 0.";
  } else if (form.discountType === "percentage" && discountValue > 100) {
    errors.discountValue = "Percentage discount cannot exceed 100%.";
  }

  const startDate = form.startDate ? new Date(form.startDate) : null;
  const expirationDate = form.expirationDate
    ? new Date(form.expirationDate)
    : null;

  if (!form.startDate || !startDate || Number.isNaN(startDate.getTime())) {
    errors.startDate = "Please select a valid start date.";
  }
  if (
    !form.expirationDate ||
    !expirationDate ||
    Number.isNaN(expirationDate.getTime())
  ) {
    errors.expirationDate = "Please select a valid expiration date.";
  } else if (
    startDate &&
    !Number.isNaN(startDate.getTime()) &&
    expirationDate <= startDate
  ) {
    errors.expirationDate = "Expiration date must be later than the start date.";
  }

  if (!Number.isFinite(minimumOrderValue) || minimumOrderValue < 0) {
    errors.minimumOrderValue = "Minimum order value must be 0 or greater.";
  }

  if (
    form.discountType === "percentage" &&
    maxDiscountValue !== null &&
    (!Number.isFinite(maxDiscountValue) || maxDiscountValue < 0)
  ) {
    errors.maxDiscountValue = "Maximum discount value must be 0 or greater.";
  }

  if (
    form.usageLimit === "" ||
    !Number.isInteger(usageLimit) ||
    usageLimit < 0
  ) {
    errors.usageLimit = "Usage limit must be a whole number (0 for unlimited).";
  }

  if (
    form.usagePerUser === "" ||
    !Number.isInteger(usagePerUser) ||
    usagePerUser < 1
  ) {
    errors.usagePerUser = "Usage per user must be a whole number of at least 1.";
  } else if (
    Number.isInteger(usageLimit) &&
    usageLimit > 0 &&
    usagePerUser > usageLimit
  ) {
    errors.usagePerUser = "Usage per user cannot exceed total usage limit.";
  }

  if (!Number.isInteger(currentUsage) || currentUsage < 0) {
    errors.currentUsage = "Current usage must be a whole number of 0 or greater.";
  } else if (
    Number.isInteger(usageLimit) &&
    usageLimit > 0 &&
    currentUsage > usageLimit
  ) {
    errors.currentUsage = "Current usage cannot exceed total usage limit.";
  }

  if (!form.promocodeType) {
    errors.promocodeType = "Please select a promo code type.";
  }

  if (
    form.promocodeType === "customers_only" &&
    form.eligibleCustomers.length === 0
  ) {
    errors.eligibleCustomers = "Select at least one eligible customer.";
  }

  return errors;
};

const getInputClass = (hasError, extra = "") =>
  `w-full rounded-lg border bg-slate-50 px-3.5 py-2 text-sm outline-none transition focus:bg-white focus:ring-2 ${
    hasError
      ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15"
      : "border-tertiary/60 focus:border-primary focus:ring-primary/10"
  } ${extra}`.trim();

export default function PromoCode() {
  const confirm = useConfirm();
  const managePromoCode = useMemo(
    () => httpsCallable(functions, "managePromoCode"),
    []
  );

  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState(null);
  const [form, setForm] = useState(initialForm);
  const [deliveryTypes, setDeliveryTypes] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const customerDropdownRef = useRef(null);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [optionsError, setOptionsError] = useState("");
  const [notice, setNotice] = useState("");

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const toggleCustomer = (customerId) => {
    clearFieldError("eligibleCustomers");
    setForm((prev) => {
      const exists = prev.eligibleCustomers.includes(customerId);
      return {
        ...prev,
        eligibleCustomers: exists
          ? prev.eligibleCustomers.filter((item) => item !== customerId)
          : [...prev.eligibleCustomers, customerId],
      };
    });
  };

  useEffect(() => {
    let active = true;
    const loadOptions = async () => {
      try {
        const [deliverySnap, customersSnap] = await Promise.all([
          getDocs(query(collection(db, "delivery_settings"), limit(50))),
          getDocs(query(collection(db, "users"), limit(500))),
        ]);
        if (!active) return;
        setDeliveryTypes(deliverySnap.docs.map((docSnap) => docSnap.id));
        setCustomers(
          customersSnap.docs.map((docSnap) => {
            const data = docSnap.data() || {};
            return {
              id: docSnap.id,
              name: data.name || data.fullName || data.displayName || "Unnamed Customer",
              email: data.email || "",
              phone: data.phone || data.phoneNumber || "",
            };
          })
        );
      } catch (loadErr) {
        console.error("Failed to load promo code options:", loadErr);
        if (active) {
          setOptionsError(
            "Unable to load delivery types or customer list. Some options may be unavailable."
          );
        }
      }
    };
    loadOptions();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        customerDropdownRef.current &&
        !customerDropdownRef.current.contains(event.target)
      ) {
        setIsCustomerDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const filteredCustomers = useMemo(() => {
    const term = customerSearch.trim().toLowerCase();
    if (!term) return customers.slice(0, 50);
    return customers
      .filter((customer) =>
        [customer.name, customer.email, customer.phone, customer.id].some((field) =>
          String(field || "").toLowerCase().includes(term)
        )
      )
      .slice(0, 50);
  }, [customers, customerSearch]);

  const customerMap = useMemo(() => {
    const map = new Map();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  const fetchPromos = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await managePromoCode({ action: "list" });
      if (!response.data?.success) {
        throw new Error(response.data?.message || "Unable to load promo codes.");
      }
      const rows = response.data.data || [];
      setPromos(
        [...rows].sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
      );
    } catch (err) {
      console.error("Failed to load promo codes:", err);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [managePromoCode]);

  useEffect(() => {
    fetchPromos();
  }, [fetchPromos]);

  const openAddModal = () => {
    setEditingPromo(null);
    setForm({ ...initialForm, currentUsage: "0" });
    setCustomerSearch("");
    setIsCustomerDropdownOpen(false);
    setFormError("");
    setFieldErrors({});
    setNotice("");
    setIsModalOpen(true);
  };

  const openEditModal = (promo) => {
    setEditingPromo(promo);
    const isSingleUse = Boolean(promo.isSingleUse);
    setForm({
      name: promo.name || "",
      code: promo.code || "",
      desc: promo.desc || "",
      discountType: promo.discountType || "percentage",
      discountValue: String(promo.discountValue ?? ""),
      startDate: toDateTimeLocal(promo.startDate),
      expirationDate: toDateTimeLocal(promo.expirationDate),
      minimumOrderValue: String(promo.minimumOrderValue ?? promo.minOrderValue ?? 0),
      maxDiscountValue: String(promo.maxDiscountValue ?? ""),
      usageLimit: String(promo.usageLimit ?? ""),
      usagePerUser: isSingleUse ? "1" : String(promo.usagePerUser ?? "1"),
      currentUsage: String(promo.currentUsage ?? "0"),
      promocodeType:
        promo.promocodeType ||
        (promo.isCustomersOnly ? "customers_only" : "common"),
      eligibleCustomers: Array.isArray(promo.eligibleCustomers)
        ? promo.eligibleCustomers
        : typeof promo.eligibleCustomers === "string" && promo.eligibleCustomers.trim()
        ? toIdArray(promo.eligibleCustomers)
        : [],
      isSingleUse,
      status: promo.status !== false,
      visibility: promo.visibility !== false,
    });
    setCustomerSearch("");
    setIsCustomerDropdownOpen(false);
    setFormError("");
    setFieldErrors({});
    setNotice("");
    setIsModalOpen(true);
  };

  const closeModal = useCallback(() => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingPromo(null);
    setForm(initialForm);
    setCustomerSearch("");
    setIsCustomerDropdownOpen(false);
    setFormError("");
    setFieldErrors({});
  }, [saving]);

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeModal();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen, closeModal]);

  const updateField = (event) => {
    const { name, value, type, checked } = event.target;
    clearFieldError(name);
    if (name === "discountType") {
      clearFieldError("discountValue");
      clearFieldError("maxDiscountValue");
    }
    if (name === "usageLimit") {
      clearFieldError("usagePerUser");
      clearFieldError("currentUsage");
    }
    if (name === "startDate") {
      clearFieldError("expirationDate");
    }
    setForm((previous) => {
      if (name === "code") {
        return {
          ...previous,
          code: value.replace(/\s+/g, "").toUpperCase(),
        };
      }
      if (name === "discountType" && value === "fixed") {
        return {
          ...previous,
          discountType: value,
          maxDiscountValue: "",
        };
      }
      return {
        ...previous,
        [name]: type === "checkbox" ? checked : value,
      };
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    setNotice("");

    const errors = validatePromoForm(form, { promos, editingPromo });
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError("Please fix the highlighted fields before saving.");
      return;
    }
    setFieldErrors({});

    const name = form.name.trim();
    const code = form.code.trim().toUpperCase();
    const discountValue = Number(form.discountValue);
    const usageLimit = Number(form.usageLimit);
    const usagePerUser = form.isSingleUse ? 1 : Number(form.usagePerUser);
    const minimumOrderValue =
      form.minimumOrderValue === "" ? 0 : Number(form.minimumOrderValue);
    const maxDiscountValue =
      form.discountType === "fixed" || form.maxDiscountValue === ""
        ? null
        : Number(form.maxDiscountValue);
    const startDate = new Date(form.startDate);
    const expirationDate = new Date(form.expirationDate);
    const previousUsage = Number(editingPromo?.currentUsage || 0);
    const resolvedCurrentUsage =
      form.currentUsage === "" ? previousUsage : Number(form.currentUsage);

    const fields = {
      name,
      code,
      desc: form.desc.trim(),
      discountType: form.discountType,
      discountValue,
      startDate: startDate.toISOString(),
      expirationDate: expirationDate.toISOString(),
      minimumOrderValue,
      maxDiscountValue,
      usageLimit,
      usagePerUser,
      currentUsage: resolvedCurrentUsage,
      usageLeft:
        usageLimit > 0
          ? Math.max(usageLimit - resolvedCurrentUsage, 0)
          : 0,
      promocodeType: form.promocodeType,
      eligibleCustomers:
        form.promocodeType === "customers_only"
          ? (Array.isArray(form.eligibleCustomers)
            ? form.eligibleCustomers
            : toIdArray(form.eligibleCustomers || ""))
          : [],
      isSingleUse: form.isSingleUse,
      status: form.status,
      visibility: form.visibility,
    };

    if (editingPromo) {
      fields.promoCodeId = getPromoId(editingPromo);
    }

    setSaving(true);
    try {
      const action = editingPromo ? "update" : "add";
      const response = await managePromoCode({ action, fields });
      if (!response.data?.success) {
        throw new Error(response.data?.message || "Promo code operation failed.");
      }
      setNotice(
        response.data.message ||
        (editingPromo ? "Promo code updated successfully." : "Promo code added successfully.")
      );
      setIsModalOpen(false);
      setEditingPromo(null);
      setForm(initialForm);
      setFieldErrors({});
      await fetchPromos();
    } catch (err) {
      console.error("Save promo code error:", err);
      setFormError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (promo) => {
    const promoCodeId = getPromoId(promo);
    if (!promoCodeId) {
      setError("Cannot delete this promo code: document ID is missing.");
      return;
    }
    const confirmed = await confirm({
      title: "Delete Promo Code",
      message: `Delete promo code "${promo.code || promo.name}"? This cannot be undone.`,
      confirmLabel: "Delete",
    });
    if (!confirmed) {
      return;
    }

    setError("");
    setNotice("");
    setDeletingId(promoCodeId);
    try {
      const response = await managePromoCode({
        action: "delete",
        fields: { promoCodeId },
      });
      if (!response.data?.success) {
        throw new Error(response.data?.message || "Failed to delete promo code.");
      }
      setNotice(response.data.message || "Promo code deleted successfully.");
      setPromos((previous) =>
        previous.filter((item) => getPromoId(item) !== promoCodeId)
      );
    } catch (err) {
      console.error("Delete promo code error:", err);
      setError(getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = promos.filter((promo) => promo.status === true).length;
  const inactiveCount = promos.length - activeCount;

  const stats = [
    {
      title: "Total Promo Codes",
      value: promos.length,
      icon: Tag,
      color: "text-primary",
      bg: "bg-primary/10",
      border: "border-tertiary/40",
    },
    {
      title: "Active",
      value: activeCount,
      icon: Eye,
      color: "text-emerald-500",
      bg: "bg-emerald-50",
      border: "border-emerald-200",
    },
    {
      title: "Inactive",
      value: inactiveCount,
      icon: EyeOff,
      color: "text-slate-500",
      bg: "bg-slate-100",
      border: "border-slate-200",
    },
  ];

  return (
    <div className="min-h-screen bg-white pb-10 page-container">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="items-start">
            <h1 className="bg-gradient-to-br from-gray-900 to-secondary bg-clip-text text-3xl font-bold text-transparent">
              Promo Code Management
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              Create, manage and track promotional discounts.
            </p>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={openAddModal}
              className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-secondary focus:outline-none"
            >
              <Plus size={18} />
              Add Promo Code
            </button>
            <button
              type="button"
              onClick={fetchPromos}
              disabled={loading}
              className="flex items-center gap-2 rounded-lg bg-white border border-tertiary/60 px-4 py-2.5 text-sm font-bold text-gray-900 shadow-sm transition hover:bg-slate-50 focus:outline-none disabled:opacity-50"
            >
              <RefreshCw
                size={16}
                className={`text-secondary ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
          </div>
        </div>

        {optionsError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          >
            <span>{optionsError}</span>
            <button
              type="button"
              onClick={() => setOptionsError("")}
              aria-label="Dismiss warning"
            >
              <X size={16} />
            </button>
          </div>
        )}
        {error && !isModalOpen && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              aria-label="Dismiss error"
            >
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice("")}
              aria-label="Dismiss message"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {stats.map((stat, idx) => (
            <div
              key={idx}
              className={`flex items-center gap-4 rounded-xl border ${stat.border} bg-white p-5 shadow-sm`}
            >
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-full ${stat.bg} ${stat.color}`}
              >
                <stat.icon size={24} />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">{stat.title}</p>
                <p className={`text-2xl font-black mt-0.5 ${stat.color}`}>
                  {stat.value}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* CommonTable */}
        <CommonTable
          title="Promo Codes"
          subtitle="All promo codes stored in your database."
          columns={[
            {
              key: "code",
              header: "Promo Code",
              sortable: true,
              render: (promo) => (
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Tag size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900">{promo.code || "—"}</p>
                    <p className="max-w-xs truncate text-xs text-gray-500">
                      {promo.name || "—"}{promo.desc ? ` · ${promo.desc}` : ""}
                    </p>
                  </div>
                </div>
              ),
            },
            {
              key: "discountValue",
              header: "Discount",
              sortable: true,
              render: (promo) => (
                <span className="font-semibold text-gray-800">
                  {promo.discountType === "percentage"
                    ? `${promo.discountValue ?? 0}%`
                    : formatCurrency(promo.discountValue || 0)}
                </span>
              ),
            },
            {
              key: "minimumOrderValue",
              header: "Minimum Order",
              sortable: true,
              render: (promo) => (
                <span className="text-gray-700">
                  {formatCurrency(promo.minimumOrderValue || 0)}
                </span>
              ),
            },
            {
              key: "startDate",
              header: "Validity",
              sortable: true,
              render: (promo) => (
                <div className="flex items-center gap-2 text-gray-600">
                  <CalendarDays size={15} className="text-gray-400" />
                  <span>
                    {formatDate(promo.startDate)} – {formatDate(promo.expirationDate)}
                  </span>
                </div>
              ),
            },
            {
              key: "currentUsage",
              header: "Usage",
              sortable: true,
              render: (promo) => (
                <div className="text-gray-700">
                  <span className="font-semibold">{Number(promo.currentUsage || 0)}</span>
                  <span className="text-gray-400"> / {Number(promo.usageLimit || 0)}</span>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {Number(
                      promo.usageLeft ??
                        Math.max(
                          Number(promo.usageLimit || 0) - Number(promo.currentUsage || 0),
                          0
                        )
                    )}{" "}
                    left
                  </p>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              sortable: true,
              render: (promo) => {
                const isActive = promo.status === true;
                return (
                  <div>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${
                        isActive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {isActive ? "Active" : "Inactive"}
                    </span>
                    <p className="mt-1 flex items-center gap-1 text-xs text-gray-400">
                      {promo.visibility === false ? <EyeOff size={12} /> : <Eye size={12} />}
                      {promo.visibility === false ? "Hidden" : "Visible"}
                    </p>
                  </div>
                );
              },
            },
          ]}
          data={promos}
          total={promos.length}
          loading={loading}
          clientSide
          showRowNumbers={false}
          rowKey={(promo) => getPromoId(promo) || promo.code}
          searchPlaceholder="Search promo codes..."
          actions={(promo) => {
            const id = getPromoId(promo);
            return (
              <div className="flex justify-end gap-1">
                <button
                  type="button"
                  title="Edit promo code"
                  onClick={() => openEditModal(promo)}
                  className="rounded-lg p-2 text-gray-700 transition hover:bg-slate-100 hover:text-primary"
                >
                  <Edit size={16} />
                </button>
                <button
                  type="button"
                  title="Delete promo code"
                  onClick={() => handleDelete(promo)}
                  disabled={deletingId === id}
                  className="rounded-lg p-2 text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  {deletingId === id ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Trash2 size={16} />
                  )}
                </button>
              </div>
            );
          }}
        />
      </div>

      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="promo-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-3 backdrop-blur-sm"
        >
          <div className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-tertiary/30 px-5 py-2.5">
              <div>
                <h2 id="promo-modal-title" className="text-lg font-bold text-gray-900">
                  {editingPromo ? "Edit Promocode" : "Add Promocode"}
                </h2>
              </div>
              <button type="button" onClick={closeModal} disabled={saving} aria-label="Close modal" className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-slate-100 hover:text-gray-900 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
              <div className="overflow-y-auto px-5 py-3">
                {formError && (
                  <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 md:grid-cols-3">
                  <div>
                    <label htmlFor="promo-name" className="mb-1 block text-sm font-semibold text-gray-900">
                      Promo Code Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="promo-name"
                      name="name"
                      value={form.name}
                      onChange={updateField}
                      required
                      maxLength={100}
                      placeholder="e.g. FAMILY"
                      aria-invalid={Boolean(fieldErrors.name)}
                      className={getInputClass(fieldErrors.name)}
                    />
                    {fieldErrors.name && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.name}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="promo-code" className="mb-1 block text-sm font-semibold text-gray-900">
                      Promo Code <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="promo-code"
                      name="code"
                      value={form.code}
                      onChange={updateField}
                      required
                      maxLength={40}
                      placeholder="e.g. FAMILY20"
                      aria-invalid={Boolean(fieldErrors.code)}
                      className={getInputClass(fieldErrors.code, "uppercase")}
                    />
                    {fieldErrors.code ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.code}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">
                        Letters, numbers, - and _ only (no spaces).
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="promo-desc" className="mb-1 block text-sm font-semibold text-gray-900">
                      Description
                    </label>
                    <input
                      id="promo-desc"
                      name="desc"
                      value={form.desc}
                      onChange={updateField}
                      placeholder="Enter Description"
                      className={getInputClass(false)}
                    />
                  </div>

                  <div>
                    <label htmlFor="promo-discount-type" className="mb-1 block text-sm font-semibold text-gray-900">
                      Discount Type <span className="text-rose-500">*</span>
                    </label>
                    <select
                      id="promo-discount-type"
                      name="discountType"
                      value={form.discountType}
                      onChange={updateField}
                      className={getInputClass(false)}
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed Amount (€)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="promo-discount-value" className="mb-1 block text-sm font-semibold text-gray-900">
                      Discount Value ({form.discountType === "percentage" ? "%" : "€"}){" "}
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="promo-discount-value"
                      name="discountValue"
                      type="number"
                      min="0.01"
                      step="0.01"
                      max={form.discountType === "percentage" ? 100 : undefined}
                      value={form.discountValue}
                      onChange={updateField}
                      required
                      placeholder={form.discountType === "percentage" ? "e.g. 20" : "e.g. 10.00"}
                      aria-invalid={Boolean(fieldErrors.discountValue)}
                      className={getInputClass(fieldErrors.discountValue)}
                    />
                    {fieldErrors.discountValue && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.discountValue}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="promo-start-date" className="mb-1 block text-sm font-semibold text-gray-900">
                      Start Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="promo-start-date"
                      name="startDate"
                      type="datetime-local"
                      value={form.startDate}
                      onChange={updateField}
                      required
                      aria-invalid={Boolean(fieldErrors.startDate)}
                      className={getInputClass(fieldErrors.startDate)}
                    />
                    {fieldErrors.startDate && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.startDate}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="promo-expiration-date" className="mb-1 block text-sm font-semibold text-gray-900">
                      Expiration Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="promo-expiration-date"
                      name="expirationDate"
                      type="datetime-local"
                      value={form.expirationDate}
                      onChange={updateField}
                      required
                      aria-invalid={Boolean(fieldErrors.expirationDate)}
                      className={getInputClass(fieldErrors.expirationDate)}
                    />
                    {fieldErrors.expirationDate && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.expirationDate}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="promo-min-order" className="mb-1 block text-sm font-semibold text-gray-900">
                      Minimum Order Value (€)
                    </label>
                    <input
                      id="promo-min-order"
                      name="minimumOrderValue"
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.minimumOrderValue}
                      onChange={updateField}
                      aria-invalid={Boolean(fieldErrors.minimumOrderValue)}
                      className={getInputClass(fieldErrors.minimumOrderValue)}
                    />
                    {fieldErrors.minimumOrderValue ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.minimumOrderValue}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">Set 0 for no minimum order.</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="promo-max-discount" className="mb-1 block text-sm font-semibold text-gray-900">
                      Maximum Discount Value (€)
                    </label>
                    <input
                      id="promo-max-discount"
                      name="maxDiscountValue"
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={form.discountType === "fixed"}
                      value={form.maxDiscountValue}
                      onChange={updateField}
                      placeholder={
                        form.discountType === "fixed"
                          ? "Not applicable for fixed amount"
                          : "Leave blank for no cap"
                      }
                      aria-invalid={Boolean(fieldErrors.maxDiscountValue)}
                      className={getInputClass(
                        fieldErrors.maxDiscountValue,
                        "disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-gray-400"
                      )}
                    />
                    {fieldErrors.maxDiscountValue ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.maxDiscountValue}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">
                        {form.discountType === "fixed"
                          ? "Only applies to percentage discounts."
                          : "Optional cap on % discount amount."}
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="promo-usage-limit" className="mb-1 block text-sm font-semibold text-gray-900">
                      Usage Limit
                    </label>
                    <input
                      id="promo-usage-limit"
                      name="usageLimit"
                      type="number"
                      min="0"
                      step="1"
                      value={form.usageLimit}
                      onChange={updateField}
                      aria-invalid={Boolean(fieldErrors.usageLimit)}
                      className={getInputClass(fieldErrors.usageLimit)}
                    />
                    {fieldErrors.usageLimit ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.usageLimit}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">
                        Total redemptions allowed (0 = unlimited).
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="promo-usage-per-user" className="mb-1 block text-sm font-semibold text-gray-900">
                      Usage Per User
                    </label>
                    <input
                      id="promo-usage-per-user"
                      name="usagePerUser"
                      type="number"
                      min="1"
                      step="1"
                      disabled={form.isSingleUse}
                      value={form.isSingleUse ? "1" : form.usagePerUser}
                      onChange={updateField}
                      aria-invalid={Boolean(fieldErrors.usagePerUser)}
                      className={getInputClass(
                        fieldErrors.usagePerUser,
                        "disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-gray-500"
                      )}
                    />
                    {fieldErrors.usagePerUser ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.usagePerUser}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">
                        {form.isSingleUse
                          ? "Locked to 1 while Single Use Only is enabled."
                          : "Maximum redemptions per customer."}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="promo-current-usage" className="mb-1 block text-sm font-semibold text-gray-900">
                      Current Usage
                    </label>
                    <input
                      id="promo-current-usage"
                      name="currentUsage"
                      type="number"
                      min="0"
                      step="1"
                      disabled={!editingPromo}
                      value={form.currentUsage}
                      onChange={updateField}
                      aria-invalid={Boolean(fieldErrors.currentUsage)}
                      className={getInputClass(
                        fieldErrors.currentUsage,
                        "disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-gray-500"
                      )}
                    />
                    {fieldErrors.currentUsage ? (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.currentUsage}</p>
                    ) : (
                      <p className="mt-1 text-[11px] text-gray-500">
                        {editingPromo ? "Redemptions recorded so far." : "Starts at 0 for new promo codes."}
                      </p>
                    )}
                  </div>
                  
                  {/* Promocode Type Select */}
                  <div>
                    <label
                      htmlFor="promocodeType"
                      className="mb-1 block text-sm font-bold text-gray-900"
                    >
                      Promocode Type <span className="text-rose-500">*</span>
                    </label>
                    <select
                      id="promocodeType"
                      name="promocodeType"
                      value={form.promocodeType}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        clearFieldError("promocodeType");
                        clearFieldError("eligibleCustomers");
                        setForm((prev) => ({
                          ...prev,
                          promocodeType: nextType,
                          eligibleCustomers:
                            nextType === "customers_only" ? prev.eligibleCustomers : [],
                        }));
                        if (nextType !== "customers_only") {
                          setIsCustomerDropdownOpen(false);
                          setCustomerSearch("");
                        }
                      }}
                      aria-invalid={Boolean(fieldErrors.promocodeType)}
                      className={getInputClass(fieldErrors.promocodeType, "font-semibold text-gray-900")}
                    >
                      <option value="common">Common (All Orders)</option>
                      {deliveryTypes.map((docId) => (
                        <option key={docId} value={docId}>
                          {formatDeliveryTypeLabel(docId)}
                        </option>
                      ))}
                      <option value="customers_only">Customers Only</option>
                    </select>
                    {fieldErrors.promocodeType && (
                      <p className="mt-1 text-xs font-medium text-rose-600">{fieldErrors.promocodeType}</p>
                    )}
                  </div>

                  {/* Eligible Customers Autoselect */}
                  {form.promocodeType === "customers_only" && (
                    <div className="md:col-span-2" ref={customerDropdownRef}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label htmlFor="promo-customer-search" className="block text-sm font-semibold text-gray-900">
                          Eligible Customers <span className="text-rose-500">*</span>
                        </label>
                        {form.eligibleCustomers.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              clearFieldError("eligibleCustomers");
                              setForm((prev) => ({ ...prev, eligibleCustomers: [] }));
                            }}
                            className="text-xs font-semibold text-rose-600 hover:text-rose-700"
                          >
                            Clear all ({form.eligibleCustomers.length})
                          </button>
                        )}
                      </div>

                      <div className="relative">
                        <Search
                          size={16}
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                        />
                        <input
                          id="promo-customer-search"
                          type="text"
                          value={customerSearch}
                          onFocus={() => setIsCustomerDropdownOpen(true)}
                          onChange={(e) => {
                            setCustomerSearch(e.target.value);
                            setIsCustomerDropdownOpen(true);
                          }}
                          placeholder="Search customers by name, email, or phone..."
                          aria-invalid={Boolean(fieldErrors.eligibleCustomers)}
                          className={getInputClass(
                            fieldErrors.eligibleCustomers,
                            "py-2 pl-9 pr-3.5 text-gray-900 placeholder:text-gray-400"
                          )}
                        />

                        {isCustomerDropdownOpen && (
                          <div className="absolute z-30 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-tertiary/50 bg-white p-1 shadow-xl">
                            {filteredCustomers.length === 0 ? (
                              <div className="px-3.5 py-4 text-center text-xs font-medium text-gray-500">
                                No matching customers found.
                              </div>
                            ) : (
                              filteredCustomers.map((customer) => {
                                const isSelected = form.eligibleCustomers.includes(customer.id);
                                return (
                                  <button
                                    key={customer.id}
                                    type="button"
                                    onClick={() => {
                                      toggleCustomer(customer.id);
                                      setCustomerSearch("");
                                      setIsCustomerDropdownOpen(false);
                                    }}
                                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                                      isSelected
                                        ? "bg-primary/10 font-semibold text-primary"
                                        : "text-gray-700 hover:bg-slate-50"
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate font-semibold text-gray-900">
                                        {customer.name}
                                      </p>
                                      <p className="truncate text-[11px] text-gray-500">
                                        {[customer.email, customer.phone]
                                          .filter(Boolean)
                                          .join(" · ") || customer.id}
                                      </p>
                                    </div>
                                    <span
                                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                                        isSelected
                                          ? "border-primary bg-primary text-white"
                                          : "border-gray-300 bg-white"
                                      }`}
                                    >
                                      {isSelected && <Check size={12} />}
                                    </span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>

                      {fieldErrors.eligibleCustomers && (
                        <p className="mt-1 text-xs font-medium text-rose-600">
                          {fieldErrors.eligibleCustomers}
                        </p>
                      )}

                      {form.eligibleCustomers.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {form.eligibleCustomers.map((customerId) => {
                            const customer = customerMap.get(customerId);
                            const displayLabel = customer
                              ? customer.name || customer.email || customerId
                              : customerId;
                            return (
                              <span
                                key={customerId}
                                className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-white px-3 py-1 text-xs font-semibold text-gray-800 shadow-sm"
                              >
                                <span className="max-w-[200px] truncate">{displayLabel}</span>
                                <button
                                  type="button"
                                  onClick={() => toggleCustomer(customerId)}
                                  aria-label={`Remove ${displayLabel}`}
                                  className="rounded-full p-0.5 text-gray-400 transition hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <X size={12} />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Status, Visibility Status, Single Use Only Toggle Buttons */}
                  <div className="rounded-xl border border-tertiary/40 bg-slate-50/50 p-2 md:col-span-3">
                    <h3 className="mb-1.5 text-sm font-bold text-gray-900">Settings & Visibility</h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {/* Status Toggle */}
                      <div className="flex items-center justify-between rounded-xl border border-tertiary/40 bg-white p-2.5 shadow-sm">
                        <div className="pr-2">
                          <label htmlFor="promo-status-toggle" className="cursor-pointer text-sm font-bold text-gray-900">
                            Status
                          </label>
                          <p className="text-[11px] text-gray-500">
                            Enable or pause this promo code.
                          </p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
                            id="promo-status-toggle"
                            type="checkbox"
                            name="status"
                            checked={form.status}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, status: e.target.checked }))
                            }
                            className="peer sr-only"
                          />
                          <div className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-emerald-500 peer-focus:outline-none"></div>
                          <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5 shadow-sm"></span>
                        </label>
                      </div>

                      {/* Visibility Status Toggle */}
                      <div className="flex items-center justify-between rounded-xl border border-tertiary/40 bg-white p-2.5 shadow-sm">
                        <div className="pr-2">
                          <label htmlFor="promo-visibility-toggle" className="cursor-pointer text-sm font-bold text-gray-900">
                            Visibility Status
                          </label>
                          <p className="text-[11px] text-gray-500">
                            Hidden codes cannot be applied at checkout.
                          </p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
                            id="promo-visibility-toggle"
                            type="checkbox"
                            name="visibility"
                            checked={form.visibility}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, visibility: e.target.checked }))
                            }
                            className="peer sr-only"
                          />
                          <div className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-blue-600 peer-focus:outline-none"></div>
                          <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5 shadow-sm"></span>
                        </label>
                      </div>

                      {/* Single Use Only Toggle */}
                      <div className="flex items-center justify-between rounded-xl border border-tertiary/40 bg-white p-2.5 shadow-sm">
                        <div className="pr-2">
                          <label htmlFor="promo-single-use-toggle" className="cursor-pointer text-sm font-bold text-gray-900">
                            Single Use Only
                          </label>
                          <p className="text-[11px] text-gray-500">
                            Restrict to 1 use per customer.
                          </p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
                            id="promo-single-use-toggle"
                            type="checkbox"
                            name="isSingleUse"
                            checked={form.isSingleUse}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              clearFieldError("usagePerUser");
                              setForm((prev) => ({
                                ...prev,
                                isSingleUse: checked,
                                usagePerUser: checked ? "1" : prev.usagePerUser,
                              }));
                            }}
                            className="peer sr-only"
                          />
                          <div className="h-6 w-11 rounded-full bg-slate-200 transition peer-checked:bg-indigo-600 peer-focus:outline-none"></div>
                          <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5 shadow-sm"></span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-tertiary/30 bg-slate-50 px-5 py-2.5">
                <button type="button" onClick={closeModal} disabled={saving} className="rounded-lg px-4 py-2 text-sm font-bold text-gray-700 transition hover:bg-slate-200 disabled:opacity-50">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="flex items-center gap-2 rounded-lg bg-primary px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60">
                  {saving && <Loader2 size={16} className="animate-spin" />}
                  {saving ? "Saving..." : editingPromo ? "Update Promo Code" : "Save Promo Code"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
