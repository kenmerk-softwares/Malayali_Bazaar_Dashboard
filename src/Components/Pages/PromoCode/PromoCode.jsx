import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getFunctions, httpsCallable } from "firebase/functions";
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
} from "lucide-react";

import { app } from "../../Config/Firebase";
import CommonTable from "../../Shared/Pages/CommonTable";
import { formatCurrency } from "../../Shared/utils/formatters";
import { useConfirm } from "../../Shared/ui/ConfirmDialog";

const functions = getFunctions(app, "europe-west1");
const eligibleCustomerOptions = ["Normal", "Monthly Van", "Courier"];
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
  eligibleCustomers: [],
  isCommon: true,
  isCustomersOnly: false,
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

const getPromoId = (promo) => promo.promoCodeId || promo.id || promo.docId;

const getErrorMessage = (error) =>
  error?.details?.message || error?.message || "Something went wrong. Please try again.";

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
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const toggleCustomer = (category) => {
    setForm((prev) => {
      const exists = prev.eligibleCustomers.includes(category);
      return {
        ...prev,
        eligibleCustomers: exists
          ? prev.eligibleCustomers.filter((item) => item !== category)
          : [...prev.eligibleCustomers, category],
      };
    });
  };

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
    setForm(initialForm);
    setError("");
    setNotice("");
    setIsModalOpen(true);
  };

  const openEditModal = (promo) => {
    setEditingPromo(promo);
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
      usagePerUser: String(promo.usagePerUser ?? "1"),
      currentUsage: String(promo.currentUsage ?? "0"),
      eligibleCustomers: Array.isArray(promo.eligibleCustomers)
        ? promo.eligibleCustomers
        : typeof promo.eligibleCustomers === "string" && promo.eligibleCustomers.trim()
        ? toIdArray(promo.eligibleCustomers)
        : [],
      isCommon: promo.isCommon !== undefined ? Boolean(promo.isCommon) : !promo.isCustomersOnly,
      isCustomersOnly: Boolean(promo.isCustomersOnly),
      isSingleUse: Boolean(promo.isSingleUse),
      status: promo.status !== false,
      visibility: promo.visibility !== false,
    });
    setError("");
    setNotice("");
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingPromo(null);
    setForm(initialForm);
    setError("");
  };

  const updateField = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((previous) => ({
      ...previous,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");

    const name = form.name.trim();
    const code = form.code.trim().toUpperCase();
    const discountValue = Number(form.discountValue);
    const usageLimit = Number(form.usageLimit);
    const usagePerUser = Number(form.usagePerUser);
    const minimumOrderValue = Number(form.minimumOrderValue);
    const maxDiscountValue =
      form.maxDiscountValue === "" ? null : Number(form.maxDiscountValue);

    if (!name || !code) {
      setError("Please enter both promo code name and promo code.");
      return;
    }
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      setError("Enter a valid discount value greater than zero.");
      return;
    }
    if (form.discountType === "percentage" && discountValue > 100) {
      setError("Percentage discount cannot be greater than 100.");
      return;
    }
    if (!form.startDate || !form.expirationDate) {
      setError("Please select both start date and expiration date.");
      return;
    }
    const startDate = new Date(form.startDate);
    const expirationDate = new Date(form.expirationDate);
    if (expirationDate <= startDate) {
      setError("Expiration date must be later than the start date.");
      return;
    }
    if (!Number.isFinite(usageLimit) || usageLimit < 0 ||
      !Number.isFinite(usagePerUser) || usagePerUser < 1 ||
      !Number.isFinite(minimumOrderValue) || minimumOrderValue < 0) {
      setError("Please enter valid usage and minimum order values.");
      return;
    }
    if (maxDiscountValue !== null &&
      (!Number.isFinite(maxDiscountValue) || maxDiscountValue < 0)) {
      setError("Maximum discount value must be zero or greater.");
      return;
    }
    if (form.isCustomersOnly && form.eligibleCustomers.length === 0) {
      setError("Please select at least one eligible customer type.");
      return;
    }

    const previousUsage = Number(editingPromo?.currentUsage || 0);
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
      currentUsage: Number(form.currentUsage || previousUsage || 0),
      usageLeft: Math.max(usageLimit - Number(form.currentUsage || previousUsage || 0), 0),
      eligibleCustomers: form.isCustomersOnly
        ? (Array.isArray(form.eligibleCustomers)
          ? form.eligibleCustomers
          : toIdArray(form.eligibleCustomers || ""))
        : [],
      isCommon: form.isCommon,
      isCustomersOnly: form.isCustomersOnly,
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
      await fetchPromos();
    } catch (err) {
      console.error("Save promo code error:", err);
      setError(getErrorMessage(err));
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-3 backdrop-blur-sm">
          <div className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-tertiary/30 px-5 py-2.5">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  {editingPromo ? "Edit Promocode" : "Add Promocode"}
                </h2>
              </div>
              <button type="button" onClick={closeModal} disabled={saving} aria-label="Close modal" className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-slate-100 hover:text-gray-900 disabled:opacity-50">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
              <div className="overflow-y-auto px-5 py-3">
                {error && (
                  <div role="alert" className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Promo Code Name *</label>
                    <input name="name" value={form.name} onChange={updateField} required maxLength={100} placeholder="e.g. FAMILY" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Promo Code *</label>
                    <input name="code" value={form.code} onChange={updateField} required maxLength={40} placeholder="e.g. FAMILY20" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm uppercase outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Description</label>
                    <input name="desc" value={form.desc} onChange={updateField} placeholder="Enter Description" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Discount Type *</label>
                    <select name="discountType" value={form.discountType} onChange={updateField} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10">
                      <option value="percentage">Percentage</option>
                      <option value="fixed">Fixed Amount</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Discount Value *</label>
                    <input name="discountValue" type="number" min="0.01" step="0.01" max={form.discountType === "percentage" ? 100 : undefined} value={form.discountValue} onChange={updateField} required placeholder={form.discountType === "percentage" ? "e.g. 20" : "e.g. 200"} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Start Date *</label>
                    <input name="startDate" type="datetime-local" value={form.startDate} onChange={updateField} required className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Expiration Date *</label>
                    <input name="expirationDate" type="datetime-local" value={form.expirationDate} onChange={updateField} required className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Minimum Order Value</label>
                    <input name="minimumOrderValue" type="number" min="0" step="0.01" value={form.minimumOrderValue} onChange={updateField} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Maximum Discount Value</label>
                    <input name="maxDiscountValue" type="number" min="0" step="0.01" value={form.maxDiscountValue} onChange={updateField} placeholder="Leave blank for no limit" className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Usage Limit</label>
                    <input name="usageLimit" type="number" min="0" step="1" value={form.usageLimit} onChange={updateField} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Usage Per User</label>
                    <input name="usagePerUser" type="number" min="1" step="1" value={form.usagePerUser} onChange={updateField} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-900">Current Usage</label>
                    <input name="currentUsage" type="number" min="0" step="1" value={form.currentUsage} onChange={updateField} className="w-full rounded-lg border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10" />
                  </div>
                  
-                  {/* Promocode Type Radio Button Group */}
                  <div className="rounded-xl border border-tertiary/40 bg-slate-50/60 p-2 md:col-span-2">
                    <label className="mb-1.5 block text-sm font-bold text-gray-900">
                      Promocode Type <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 transition ${
                          !form.isCustomersOnly
                            ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                            : "border-tertiary/50 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="promoCodeType"
                          value="common"
                          checked={!form.isCustomersOnly}
                          onChange={() =>
                            setForm((prev) => ({
                              ...prev,
                              isCommon: true,
                              isCustomersOnly: false,
                            }))
                          }
                          className="h-4 w-4 text-primary focus:ring-primary"
                        />
                        <span className="block text-sm font-bold text-gray-900">Common</span>
                      </label>

                      <label
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5 transition ${
                          form.isCustomersOnly
                            ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                            : "border-tertiary/50 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="promoCodeType"
                          value="customersOnly"
                          checked={form.isCustomersOnly}
                          onChange={() =>
                            setForm((prev) => ({
                              ...prev,
                              isCommon: false,
                              isCustomersOnly: true,
                            }))
                          }
                          className="h-4 w-4 text-primary focus:ring-primary"
                        />
                        <span className="block text-sm font-bold text-gray-900">Customers only</span>
                      </label>
                    </div>
                  </div>

                  {/* Eligible Customers (only shown when Customers only is selected) */}
                  {form.isCustomersOnly && (
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-sm font-semibold text-gray-900">
                        Eligible Customers <span className="text-rose-500">*</span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {eligibleCustomerOptions.map((category) => {
                          const isSelected = form.eligibleCustomers.includes(category);
                          return (
                            <button
                              key={category}
                              type="button"
                              onClick={() => toggleCustomer(category)}
                              aria-pressed={isSelected}
                              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                                isSelected
                                  ? "border-primary bg-primary/10 text-primary shadow-sm"
                                  : "border-tertiary/60 bg-slate-50/70 text-gray-700 hover:border-primary/40 hover:bg-white"
                              }`}
                            >
                              <span
                                className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[10px] ${
                                  isSelected
                                    ? "border-primary bg-primary text-white"
                                    : "border-gray-300 bg-white"
                                }`}
                              >
                                {isSelected ? "✓" : ""}
                              </span>
                              {category}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Status, Visibility Status, Single Use Only Toggle Buttons */}
                  <div className="rounded-xl border border-tertiary/40 bg-slate-50/50 p-2 md:col-span-2">
                    <h3 className="mb-1.5 text-sm font-bold text-gray-900">Settings & Visibility</h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {/* Status Toggle */}
                      <div className="flex items-center justify-between rounded-xl border border-tertiary/40 bg-white p-2.5 shadow-sm">
                        <div className="pr-2">
                          <p className="text-sm font-bold text-gray-900">Status</p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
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
                          <p className="text-sm font-bold text-gray-900">Visibility Status</p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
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
                          <p className="text-sm font-bold text-gray-900">Single Use Only</p>
                        </div>
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
                            type="checkbox"
                            name="isSingleUse"
                            checked={form.isSingleUse}
                            onChange={(e) =>
                              setForm((prev) => ({ ...prev, isSingleUse: e.target.checked }))
                            }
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
