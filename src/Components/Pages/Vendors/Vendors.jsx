/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Plus,
  Eye,
  Pencil,
  Trash2,
  CheckCircle2,
  XCircle,
  Wallet,
  TrendingUp,
  LoaderCircle,
} from "lucide-react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "../../Config/Firebase";
import CommonTable from "../../Shared/Pages/CommonTable";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";
import { invalidateVendorsCache } from "../../Shared/utils/staticDropdownCache";
import VendorFormModal from "./VendorFormModal";

const PAGE_SIZE = 50;

const functions = getFunctions(app, "europe-west1");
const manageVendorCallable = httpsCallable(functions, "manageVendor");

function SummaryCard({
  title,
  value,
  subtitle,
  icon: Icon,
  iconStyle,
  valueStyle = "text-slate-900",
}) {
  return (
    <div className="group min-w-0 rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500 sm:text-sm">
            {title}
          </p>
          <h3
            className={`mt-3 break-words text-xl font-bold tracking-tight sm:text-2xl ${valueStyle}`}
          >
            {value}
          </h3>
          <p className="mt-2 text-xs leading-5 text-slate-500">{subtitle}</p>
        </div>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconStyle}`}
        >
          <Icon size={19} strokeWidth={2} />
        </div>
      </div>
    </div>
  );
}

export default function Vendors() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const mapVendorDoc = useCallback((docSnap) => {
    const data = docSnap.data() || {};
    const isActive =
      data.isActive !== undefined
        ? Boolean(data.isActive)
        : data.status !== undefined
          ? Boolean(data.status)
          : true;
    return {
      id: docSnap.id,
      ...data,
      name: String(data.name || "").trim(),
      companyName: String(data.companyName || "").trim(),
      phone: String(data.phone || "").trim(),
      email: String(data.email || "").trim(),
      city: String(data.city || "").trim(),
      totalPurchases: Number(data.totalPurchases || 0),
      totalPaid: Number(data.totalPaid || 0),
      balanceDue: Number(data.balanceDue || 0),
      isActive,
    };
  }, []);

  const fetchVendors = useCallback(
    async (append = false, cursor = null) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const constraints = [orderBy("name", "asc")];
        if (append && cursor) {
          constraints.push(startAfter(cursor));
        }
        constraints.push(limit(PAGE_SIZE));

        const snapshot = await getDocs(
          query(collection(db, "vendors"), ...constraints)
        );
        const list = snapshot.docs.map(mapVendorDoc);
        list.sort((a, b) => a.name.localeCompare(b.name));

        setVendors((prev) => (append ? [...prev, ...list] : list));
        setLastDoc(
          snapshot.docs.length > 0
            ? snapshot.docs[snapshot.docs.length - 1]
            : null
        );
        setHasMore(snapshot.docs.length === PAGE_SIZE);
      } catch (error) {
        showToast(error?.message || "Failed to load vendors", "error");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [mapVendorDoc, showToast]
  );

  useEffect(() => {
    fetchVendors(false, null);
  }, [fetchVendors]);

  const filteredVendors = useMemo(() => {
    if (statusFilter === "active") {
      return vendors.filter((v) => v.isActive);
    }
    if (statusFilter === "inactive") {
      return vendors.filter((v) => !v.isActive);
    }
    return vendors;
  }, [vendors, statusFilter]);

  const summary = useMemo(() => {
    const totalCount = vendors.length;
    const activeCount = vendors.filter((v) => v.isActive).length;
    const totalPurchases = vendors.reduce(
      (sum, v) => sum + Number(v.totalPurchases || 0),
      0
    );
    const totalBalanceDue = vendors.reduce(
      (sum, v) => sum + Number(v.balanceDue || 0),
      0
    );
    return { totalCount, activeCount, totalPurchases, totalBalanceDue };
  }, [vendors]);

  const handleToggleStatus = async (vendor) => {
    try {
      const res = await manageVendorCallable({
        action: "toggleStatus",
        fields: {
          vendorId: vendor.id,
          isActive: !vendor.isActive,
        },
      });
      const result = res?.data;
      if (!result?.success) {
        showToast(result?.message || "Failed to update status", "error");
        return;
      }
      invalidateVendorsCache();
      setVendors((prev) =>
        prev.map((v) =>
          v.id === vendor.id ? { ...v, isActive: !vendor.isActive } : v
        )
      );
      showToast(result.message || "Vendor status updated", "success");
    } catch (error) {
      showToast(error?.message || "Failed to update status", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await manageVendorCallable({
        action: "delete",
        fields: { vendorId: deleteTarget.id },
      });
      const result = res?.data;
      if (!result?.success) {
        showToast(result?.message || "Failed to delete vendor", "error");
        return;
      }
      invalidateVendorsCache();
      setVendors((prev) => prev.filter((v) => v.id !== deleteTarget.id));
      showToast(result.message || "Vendor deleted successfully", "success");
      setDeleteTarget(null);
    } catch (error) {
      showToast(error?.message || "Failed to delete vendor", "error");
    } finally {
      setDeleting(false);
    }
  };

  const columns = [
    {
      key: "name",
      label: "Vendor",
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <div className="font-semibold text-slate-900">{row.name || "—"}</div>
          {row.companyName && (
            <div className="text-xs text-slate-500">{row.companyName}</div>
          )}
        </div>
      ),
    },
    {
      key: "phone",
      label: "Contact",
      render: (row) => (
        <div className="text-xs text-slate-600">
          <div>{row.phone || "—"}</div>
          {row.email && <div className="text-slate-400">{row.email}</div>}
        </div>
      ),
    },
    {
      key: "city",
      label: "Location",
      sortable: true,
      render: (row) => (
        <span className="text-sm text-slate-600">
          {[row.city, row.country].filter(Boolean).join(", ") || "—"}
        </span>
      ),
    },
    {
      key: "totalPurchases",
      label: "Total Purchases",
      sortable: true,
      render: (row) => (
        <span className="font-medium text-slate-800">
          {formatCurrency(row.totalPurchases)}
        </span>
      ),
    },
    {
      key: "balanceDue",
      label: "Balance Due",
      sortable: true,
      render: (row) => (
        <span
          className={`font-semibold ${
            Number(row.balanceDue || 0) > 0
              ? "text-rose-600"
              : "text-emerald-600"
          }`}
        >
          {formatCurrency(row.balanceDue)}
        </span>
      ),
    },
    {
      key: "isActive",
      label: "Status",
      sortable: true,
      render: (row) => (
        <button
          type="button"
          onClick={() => handleToggleStatus(row)}
          title="Click to toggle status"
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition ${
            row.isActive
              ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 hover:bg-emerald-100"
              : "bg-slate-100 text-slate-600 ring-slate-300/60 hover:bg-slate-200"
          }`}
        >
          {row.isActive ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
          {row.isActive ? "Active" : "Inactive"}
        </button>
      ),
    },
  ];

  const renderActions = (row) => (
    <div className="flex items-center justify-end gap-1.5">
      <button
        type="button"
        onClick={() => navigate(`/vendors/view/${row.id}`)}
        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-primary"
        title="View Vendor"
      >
        <Eye size={16} />
      </button>
      <button
        type="button"
        onClick={() => {
          setEditingVendor(row);
          setModalOpen(true);
        }}
        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-amber-600"
        title="Edit Vendor"
      >
        <Pencil size={16} />
      </button>
      <button
        type="button"
        onClick={() => setDeleteTarget(row)}
        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
        title="Delete Vendor"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          title="Total Vendors"
          value={formatNumber(summary.totalCount)}
          subtitle="Registered supplier accounts"
          icon={Building2}
          iconStyle="bg-blue-50 text-blue-600"
        />
        <SummaryCard
          title="Active Vendors"
          value={formatNumber(summary.activeCount)}
          subtitle="Currently active suppliers"
          icon={CheckCircle2}
          iconStyle="bg-emerald-50 text-emerald-600"
        />
        <SummaryCard
          title="Total Purchases"
          value={formatCurrency(summary.totalPurchases)}
          subtitle="Cumulative billed purchases"
          icon={TrendingUp}
          iconStyle="bg-indigo-50 text-indigo-600"
        />
        <SummaryCard
          title="Total Balance Due"
          value={formatCurrency(summary.totalBalanceDue)}
          subtitle="Outstanding payable to vendors"
          icon={Wallet}
          iconStyle="bg-rose-50 text-rose-600"
          valueStyle={
            summary.totalBalanceDue > 0 ? "text-rose-600" : "text-emerald-600"
          }
        />
      </div>

      <CommonTable
        title="Vendors"
        subtitle="Manage suppliers, contact information, and payable balances"
        columns={columns}
        data={filteredVendors}
        total={filteredVendors.length}
        loading={loading}
        clientSide={true}
        searchPlaceholder="Search vendors by name, company, phone, email, city..."
        emptyMessage="No vendors found"
        emptyDescription="Add your first vendor or adjust your status filter."
        actions={renderActions}
        headerActions={
          <button
            type="button"
            onClick={() => {
              setEditingVendor(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90"
          >
            <Plus size={16} />
            Add Vendor
          </button>
        }
        filterContent={
          <div className="flex items-center gap-2">
            {["all", "active", "inactive"].map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold capitalize transition ${
                  statusFilter === status
                    ? "bg-primary text-white shadow-sm"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        }
      />

      <VendorFormModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingVendor(null);
        }}
        vendor={editingVendor}
        onSaved={() => {
          invalidateVendorsCache();
          fetchVendors(false, null);
        }}
      />

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => fetchVendors(true, lastDoc)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          >
            {loadingMore && <LoaderCircle size={15} className="animate-spin" />}
            {loadingMore ? "Loading..." : "Load More Vendors"}
          </button>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-slate-900">Delete Vendor</h3>
            <p className="mt-2 text-sm text-slate-600">
              Are you sure you want to delete{" "}
              <span className="font-semibold text-slate-900">
                {deleteTarget.name}
              </span>
              ? This action cannot be undone.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting && <LoaderCircle size={15} className="animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
