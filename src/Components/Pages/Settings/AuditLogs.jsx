/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileText,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Filter,
  User,
  Clock,
  AlertCircle,
  CheckCircle2,
  Pencil,
  Trash2,
  PlusCircle,
  EyeOff,
} from "lucide-react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from "firebase/firestore";

import { db } from "../../Config/Firebase";

const PAGE_SIZE = 50;

const COLLECTION_LABELS = {
  app_settings: "App Settings",
  products: "Products",
  orders: "Orders",
  users: "Customers",
  adminUsers: "Admin Users",
  permissions: "Permissions",
  promocodes: "Promo Codes",
  promoCodes: "Promo Codes",
  promo_codes: "Promo Codes",
  category: "Categories",
  subCategory: "Subcategories",
  brand: "Brands",
  brands: "Brands",
  productTypes: "Product Types",
  banners: "Banners",
  sections: "Sections",
  schemes: "Schemes",
  vendors: "Vendors",
  purchase_bills: "Purchase Bills",
  stock_transfers: "Stock Transfers",
  delivery_places: "Delivery Places",
  deliveryPlaces: "Delivery Places",
  delivery_settings: "Delivery Settings",
  admin_notification: "Admin Notifications",
  broadcast_notifications: "Broadcast Notifications",
  notification_templates: "Notification Templates",
  user_ledgers: "Customer Ledgers",
  ledger_payments: "Ledger Payments",
  vendor_payments: "Vendor Payments",
  websiteManagement: "Website Content",
};

const COLLECTION_FILTER_OPTIONS = [
  { value: "", label: "All Sections" },
  { value: "app_settings", label: "App Settings" },
  { value: "products", label: "Products" },
  { value: "orders", label: "Orders" },
  { value: "promocodes", label: "Promo Codes" },
  { value: "users", label: "Customers" },
  { value: "adminUsers", label: "Admin Users" },
  { value: "category", label: "Categories" },
  { value: "subCategory", label: "Subcategories" },
  { value: "brand", label: "Brands" },
  { value: "banners", label: "Banners" },
  { value: "sections", label: "Sections" },
  { value: "vendors", label: "Vendors" },
  { value: "purchase_bills", label: "Purchase Bills" },
  { value: "stock_transfers", label: "Stock Transfers" },
  { value: "delivery_places", label: "Delivery Places" },
];

const NOISY_FIELDS = new Set([
  "updatedAt",
  "updatedBy",
  "createdAt",
  "createdBy",
  "fcmToken",
  "lastLogin",
  "lastActive",
]);

const OPERATION_META = {
  create: {
    label: "Created",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: PlusCircle,
  },
  update: {
    label: "Updated",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    Icon: Pencil,
  },
  delete: {
    label: "Deleted",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    Icon: Trash2,
  },
  callable: {
    label: "Server Error",
    badge: "bg-red-50 text-red-700 border-red-200",
    Icon: AlertCircle,
  },
};

const LEVEL_BADGE = {
  info: "bg-slate-50 text-slate-600 border-slate-200",
  warn: "bg-amber-50 text-amber-700 border-amber-200",
  error: "bg-red-50 text-red-700 border-red-200",
};

const toReadableField = (field) =>
  String(field || "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const getCollectionLabel = (col) => {
  if (!col) return "System";
  return COLLECTION_LABELS[col] || toReadableField(col);
};

const toDateObj = (ts) => {
  if (!ts) return null;
  const date = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatRelativeTime = (ts) => {
  const date = toDateObj(ts);
  if (!date) return "—";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString();
};

const formatFullDate = (ts) => {
  const date = toDateObj(ts);
  return date ? date.toLocaleString() : "—";
};

const isBackgroundSyncLog = (log) => {
  if (log.level === "error" || log.operation !== "update") return false;
  const fields = Array.isArray(log.changedFields) ? log.changedFields : [];
  if (fields.length === 0) return false;
  return fields.every((f) => NOISY_FIELDS.has(f));
};

const getMeaningfulFields = (fields = []) => {
  const filtered = fields.filter((f) => !NOISY_FIELDS.has(f));
  return filtered.length > 0 ? filtered : fields;
};

const formatSummaryTitle = (log) => {
  if (log.level === "error" || log.operation === "callable") {
    return log.message || "A server action failed";
  }
  const opLabel = OPERATION_META[log.operation]?.label || "Modified";
  const colLabel = getCollectionLabel(log.collection);
  return `${opLabel} ${colLabel}`;
};

function AuditLogs() {
  const [logs, setLogs] = useState([]);
  const [adminMap, setAdminMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  const [levelFilter, setLevelFilter] = useState("all");
  const [operationFilter, setOperationFilter] = useState("all");
  const [collectionFilter, setCollectionFilter] = useState("");
  const [hideBackgroundSyncs, setHideBackgroundSyncs] = useState(true);

  useEffect(() => {
    let active = true;
    const loadAdmins = async () => {
      try {
        const snap = await getDocs(collection(db, "adminUsers"));
        if (!active) return;
        const map = {};
        snap.docs.forEach((d) => {
          const data = d.data();
          const uid = data.uid || d.id;
          map[uid] = {
            name: data.name || data.email || uid,
            email: data.email || "",
            role: data.role || "ADMIN",
          };
        });
        setAdminMap(map);
      } catch {
        // Non-fatal: falls back to showing actorId
      }
    };
    loadAdmins();
    return () => {
      active = false;
    };
  }, []);

  const buildQuery = useCallback(
    (cursor = null) => {
      const constraints = [];
      if (collectionFilter) {
        constraints.push(where("collection", "==", collectionFilter));
      } else if (levelFilter !== "all") {
        constraints.push(where("level", "==", levelFilter));
      } else if (operationFilter !== "all") {
        constraints.push(where("operation", "==", operationFilter));
      }

      constraints.push(orderBy("createdAt", "desc"));
      if (cursor) {
        constraints.push(startAfter(cursor));
      }
      constraints.push(limit(PAGE_SIZE));

      return query(collection(db, "audit_logs"), ...constraints);
    },
    [collectionFilter, levelFilter, operationFilter]
  );

  const fetchLogs = useCallback(
    async (append = false, cursor = null) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError("");
      }

      try {
        const snap = await getDocs(buildQuery(append ? cursor : null));
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

        const filtered = items.filter((item) => {
          if (levelFilter !== "all" && item.level !== levelFilter) return false;
          if (operationFilter !== "all" && item.operation !== operationFilter) {
            return false;
          }
          return true;
        });

        setLogs((prev) => (append ? [...prev, ...filtered] : filtered));
        setLastDoc(snap.docs[snap.docs.length - 1] || null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        setError(err?.message || "Failed to load activity logs.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [buildQuery, levelFilter, operationFilter]
  );

  useEffect(() => {
    fetchLogs(false, null);
  }, [fetchLogs]);

  const visibleLogs = useMemo(() => {
    if (!hideBackgroundSyncs) return logs;
    return logs.filter((log) => !isBackgroundSyncLog(log));
  }, [logs, hideBackgroundSyncs]);

  const hiddenCount = logs.length - visibleLogs.length;

  const getActorDisplay = (actorId) => {
    if (!actorId) return { name: "System", sub: "Automated" };
    const admin = adminMap[actorId];
    if (admin) return { name: admin.name, sub: admin.email || admin.role };
    return {
      name: `${actorId.slice(0, 8)}…`,
      sub: "User ID",
    };
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Activity &amp; Audit Logs</h1>
            <p className="text-xs text-gray-500">
              Track store changes, admin actions, and server errors
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchLogs(false, null)}
          disabled={loading}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-gray-500">
            <Filter className="h-3.5 w-3.5" />
            Filter
          </div>

          <select
            value={collectionFilter}
            onChange={(e) => setCollectionFilter(e.target.value)}
            className="rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-1.5 text-xs font-medium text-gray-700 transition focus:border-primary focus:bg-white focus:outline-none"
          >
            {COLLECTION_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={operationFilter}
            onChange={(e) => setOperationFilter(e.target.value)}
            className="rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-1.5 text-xs font-medium text-gray-700 transition focus:border-primary focus:bg-white focus:outline-none"
          >
            <option value="all">All Actions</option>
            <option value="create">Created</option>
            <option value="update">Updated</option>
            <option value="delete">Deleted</option>
            <option value="callable">Server Errors</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-1.5 text-xs font-medium text-gray-700 transition focus:border-primary focus:bg-white focus:outline-none"
          >
            <option value="all">All Severities</option>
            <option value="info">Normal</option>
            <option value="warn">Warnings</option>
            <option value="error">Errors</option>
          </select>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100">
          <input
            type="checkbox"
            checked={hideBackgroundSyncs}
            onChange={(e) => setHideBackgroundSyncs(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <EyeOff className="h-3.5 w-3.5 text-gray-400" />
          <span>
            Hide system syncs
            {hiddenCount > 0 && (
              <span className="ml-1 text-gray-400">({hiddenCount})</span>
            )}
          </span>
        </label>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Activity List */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        {loading && visibleLogs.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-gray-400">
            Loading activity logs...
          </div>
        ) : visibleLogs.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-gray-300" />
            <p className="text-sm font-medium text-gray-600">No matching activity</p>
            <p className="mt-1 text-xs text-gray-400">
              Try changing the filters or refreshing the list.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {visibleLogs.map((log) => {
              const isExpanded = expandedId === log.id;
              const opInfo = OPERATION_META[log.operation] || {
                label: log.operation || "Event",
                badge: "bg-gray-50 text-gray-700 border-gray-200",
                Icon: FileText,
              };
              const OpIcon = opInfo.Icon;
              const actor = getActorDisplay(log.actorId);
              const fields = getMeaningfulFields(log.changedFields || []);

              return (
                <div key={log.id} className="transition hover:bg-gray-50/60">
                  <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    {/* Left: Action & Summary */}
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${opInfo.badge}`}
                      >
                        <OpIcon className="h-4 w-4" />
                      </span>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-gray-900">
                            {formatSummaryTitle(log)}
                          </span>
                          {log.docId && (
                            <span className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] text-gray-600">
                              #{log.docId}
                            </span>
                          )}
                          {log.level === "error" && (
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${LEVEL_BADGE.error}`}
                            >
                              Error
                            </span>
                          )}
                        </div>

                        {fields.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-gray-400">
                              Changed:
                            </span>
                            {fields.slice(0, 5).map((f) => (
                              <span
                                key={f}
                                className="rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] font-medium text-gray-700"
                              >
                                {toReadableField(f)}
                              </span>
                            ))}
                            {fields.length > 5 && (
                              <span className="text-[11px] text-gray-400">
                                +{fields.length - 5} more
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Actor, Time & Toggle */}
                    <div className="flex shrink-0 items-center justify-between gap-4 pl-11 sm:justify-end sm:pl-0">
                      <div className="flex items-center gap-1.5 text-xs text-gray-600">
                        <User className="h-3.5 w-3.5 text-gray-400" />
                        <span className="font-medium">{actor.name}</span>
                      </div>

                      <div
                        className="flex items-center gap-1 text-xs text-gray-500"
                        title={formatFullDate(log.createdAt)}
                      >
                        <Clock className="h-3.5 w-3.5 text-gray-400" />
                        <span>{formatRelativeTime(log.createdAt)}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : log.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 transition hover:bg-gray-50"
                      >
                        {isExpanded ? (
                          <>
                            Less <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Details <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Clean Structured Details */}
                  {isExpanded && (
                    <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-3 sm:px-5">
                      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                        <div>
                          <span className="block text-[11px] font-semibold text-gray-400">
                            Performed By
                          </span>
                          <span className="font-medium text-gray-800">
                            {actor.name}
                          </span>
                          <span className="block text-[11px] text-gray-500">
                            {actor.sub}
                          </span>
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold text-gray-400">
                            Exact Time
                          </span>
                          <span className="font-medium text-gray-800">
                            {formatFullDate(log.createdAt)}
                          </span>
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold text-gray-400">
                            Record
                          </span>
                          <span className="font-medium text-gray-800">
                            {getCollectionLabel(log.collection)}
                            {log.docId ? ` (#${log.docId})` : ""}
                          </span>
                        </div>
                      </div>

                      {fields.length > 0 && (
                        <div className="mt-3">
                          <span className="mb-1 block text-[11px] font-semibold text-gray-400">
                            All Updated Fields
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {fields.map((f) => (
                              <span
                                key={f}
                                className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700"
                              >
                                {toReadableField(f)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {log.level === "error" && log.meta?.code && (
                        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                          <span className="font-semibold">Error Code:</span>{" "}
                          {log.meta.code}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {hasMore && (
          <div className="border-t border-gray-100 bg-gray-50/40 px-4 py-3 text-center">
            <button
              type="button"
              onClick={() => fetchLogs(true, lastDoc)}
              disabled={loadingMore}
              className="rounded-xl border border-gray-200 bg-white px-4 py-1.5 text-xs font-semibold text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load More Activity"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default AuditLogs;
