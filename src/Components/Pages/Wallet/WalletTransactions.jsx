/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Coins,
  Download,
  ExternalLink,
  FilterX,
  Loader2,
  RefreshCw,
  Search,
  User,
} from "lucide-react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
} from "firebase/firestore";

import { db } from "../../Config/Firebase";
import PageHeader from "../../Shared/ui/PageHeader";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency } from "../../Shared/utils/formatters";
import { downloadCsv } from "../../Shared/utils/csv";

const PAGE_SIZE = 50;

const TX_TYPE_META = {
  earn_order: {
    label: "Order Earned",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  redeem_order: {
    label: "Order Redeemed",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
  },
  refund_order: {
    label: "Order Refund",
    badge: "bg-sky-50 text-sky-700 border-sky-200",
  },
  admin_credit: {
    label: "Admin Credit",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  admin_debit: {
    label: "Admin Debit",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
  },
  bonus_signup: {
    label: "Signup Bonus",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
  },
  bonus_first_order: {
    label: "First Order Bonus",
    badge: "bg-violet-50 text-violet-700 border-violet-200",
  },
  expiry: {
    label: "Coins Expired",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const TX_TYPE_OPTIONS = [
  { value: "all", label: "All Types" },
  { value: "earn_order", label: "Order Earned" },
  { value: "redeem_order", label: "Order Redeemed" },
  { value: "refund_order", label: "Order Refund" },
  { value: "admin_credit", label: "Admin Credit" },
  { value: "admin_debit", label: "Admin Debit" },
  { value: "bonus_signup", label: "Signup Bonus" },
  { value: "bonus_first_order", label: "First Order Bonus" },
  { value: "expiry", label: "Coins Expired" },
];

const parseDateObj = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value?.toDate === "function") {
    const d = value.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (value?.seconds != null) {
    const d = new Date(value.seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const formatDateTime = (value) => {
  const date = parseDateObj(value);
  if (!date) return "—";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getTypeMeta = (type) => {
  if (TX_TYPE_META[type]) return TX_TYPE_META[type];
  const readable = String(type || "transaction")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    label: readable,
    badge: "bg-slate-50 text-slate-700 border-slate-200",
  };
};

export default function WalletTransactions() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  // Direct query filters & sorting
  const [sortField, setSortField] = useState("createdAt"); // "createdAt" | "userId"
  const [sortDir, setSortDir] = useState("desc"); // "asc" | "desc"
  const [customerId, setCustomerId] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [directionFilter, setDirectionFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [quickSearch, setQuickSearch] = useState("");

  // Data state
  const [transactions, setTransactions] = useState([]);
  const [usersMap, setUsersMap] = useState({});
  const [customerOptions, setCustomerOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  // Load customer directory once for customer filter dropdown & name display
  useEffect(() => {
    let active = true;
    const loadCustomers = async () => {
      try {
        const snap = await getDocs(collection(db, "users"));
        if (!active) return;

        const map = {};
        const list = [];
        snap.docs.forEach((docSnap) => {
          const data = docSnap.data() || {};
          const name =
            data.name ||
            data.fullName ||
            data.displayName ||
            data.email ||
            data.mobile ||
            data.phone ||
            docSnap.id;
          const mobile = data.mobile || data.phone || data.phoneNumber || "";
          const email = data.email || "";
          const entry = { id: docSnap.id, name, mobile, email };
          map[docSnap.id] = entry;
          list.push(entry);
        });

        list.sort((a, b) =>
          String(a.name).localeCompare(String(b.name), undefined, {
            sensitivity: "base",
          })
        );

        setUsersMap(map);
        setCustomerOptions(list);
      } catch (err) {
        console.error("Failed to load customers for wallet transactions:", err);
      }
    };

    loadCustomers();
    return () => {
      active = false;
    };
  }, []);

  const buildDirectQuery = useCallback(
    (cursor = null) => {
      const constraints = [];

      if (customerId) {
        constraints.push(where("userId", "==", customerId));
      }

      if (typeFilter !== "all") {
        constraints.push(where("type", "==", typeFilter));
      }

      const hasDateRange = Boolean(startDate || endDate);

      if (startDate) {
        const start = new Date(`${startDate}T00:00:00`);
        if (!Number.isNaN(start.getTime())) {
          constraints.push(where("createdAt", ">=", Timestamp.fromDate(start)));
        }
      }

      if (endDate) {
        const end = new Date(`${endDate}T23:59:59.999`);
        if (!Number.isNaN(end.getTime())) {
          constraints.push(where("createdAt", "<=", Timestamp.fromDate(end)));
        }
      }

      // Firestore requires range filter field (createdAt) to be the first orderBy
      if (sortField === "userId" && !customerId && !hasDateRange) {
        constraints.push(orderBy("userId", sortDir));
        constraints.push(orderBy("createdAt", "desc"));
      } else if (hasDateRange && sortField === "userId") {
        constraints.push(orderBy("createdAt", "desc"));
        constraints.push(orderBy("userId", sortDir));
      } else {
        constraints.push(orderBy("createdAt", sortDir));
      }

      if (cursor) {
        constraints.push(startAfter(cursor));
      }

      constraints.push(limit(PAGE_SIZE));
      return query(collection(db, "wallet_transactions"), ...constraints);
    },
    [customerId, typeFilter, startDate, endDate, sortField, sortDir]
  );

  const fetchTransactions = useCallback(
    async (append = false, cursor = null) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setUsingFallback(false);
      }

      try {
        const q = buildDirectQuery(append ? cursor : null);
        const snap = await getDocs(q);
        const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

        // If date range + customer sort was requested, order the fetched slice by customer
        if (sortField === "userId" && (startDate || endDate) && !customerId) {
          docs.sort((a, b) => {
            const cmp = String(a.userId || "").localeCompare(
              String(b.userId || "")
            );
            return sortDir === "asc" ? cmp : -cmp;
          });
        }

        setTransactions((prev) => (append ? [...prev, ...docs] : docs));
        setLastDoc(snap.docs[snap.docs.length - 1] || null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        console.warn("Direct wallet_transactions query failed, using fallback:", err);
        setUsingFallback(true);

        try {
          const fallbackSnap = await getDocs(
            query(
              collection(db, "wallet_transactions"),
              orderBy("createdAt", "desc"),
              limit(250)
            )
          );
          let docs = fallbackSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

          if (customerId) {
            docs = docs.filter((tx) => tx.userId === customerId);
          }
          if (typeFilter !== "all") {
            docs = docs.filter((tx) => tx.type === typeFilter);
          }
          if (startDate) {
            const startMs = new Date(`${startDate}T00:00:00`).getTime();
            docs = docs.filter((tx) => {
              const d = parseDateObj(tx.createdAt);
              return d && d.getTime() >= startMs;
            });
          }
          if (endDate) {
            const endMs = new Date(`${endDate}T23:59:59.999`).getTime();
            docs = docs.filter((tx) => {
              const d = parseDateObj(tx.createdAt);
              return d && d.getTime() <= endMs;
            });
          }

          docs.sort((a, b) => {
            if (sortField === "userId") {
              const cmp = String(a.userId || "").localeCompare(
                String(b.userId || "")
              );
              if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
            }
            const aMs = parseDateObj(a.createdAt)?.getTime() || 0;
            const bMs = parseDateObj(b.createdAt)?.getTime() || 0;
            return sortDir === "asc" ? aMs - bMs : bMs - aMs;
          });

          setTransactions(docs);
          setLastDoc(null);
          setHasMore(false);
        } catch (fallbackErr) {
          console.error("Fallback wallet_transactions query failed:", fallbackErr);
          showToast(
            fallbackErr?.message || "Failed to load wallet transactions.",
            "error"
          );
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      buildDirectQuery,
      customerId,
      typeFilter,
      startDate,
      endDate,
      sortField,
      sortDir,
      showToast,
    ]
  );

  useEffect(() => {
    fetchTransactions(false, null);
  }, [fetchTransactions, refreshKey]);

  const visibleTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (directionFilter !== "all" && tx.direction !== directionFilter) {
        return false;
      }

      if (quickSearch.trim()) {
        const needle = quickSearch.trim().toLowerCase();
        const customer = usersMap[tx.userId];
        const haystack = [
          tx.id,
          tx.userId,
          tx.orderId,
          tx.note,
          tx.type,
          customer?.name,
          customer?.mobile,
          customer?.email,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(needle)) return false;
      }

      return true;
    });
  }, [transactions, directionFilter, quickSearch, usersMap]);

  const stats = useMemo(() => {
    let credits = 0;
    let debits = 0;
    visibleTransactions.forEach((tx) => {
      const amt = Number(tx.amount || 0);
      if (amt >= 0) credits += amt;
      else debits += Math.abs(amt);
    });
    return {
      count: visibleTransactions.length,
      credits,
      debits,
      net: credits - debits,
    };
  }, [visibleTransactions]);

  const handleSortToggle = (field) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "createdAt" ? "desc" : "asc");
    }
  };

  const handleClearFilters = () => {
    setCustomerId("");
    setTypeFilter("all");
    setDirectionFilter("all");
    setStartDate("");
    setEndDate("");
    setQuickSearch("");
    setSortField("createdAt");
    setSortDir("desc");
  };

  const hasActiveFilters = Boolean(
    customerId ||
      typeFilter !== "all" ||
      directionFilter !== "all" ||
      startDate ||
      endDate ||
      quickSearch.trim()
  );

  const handleExportCsv = () => {
    if (visibleTransactions.length === 0) {
      showToast("No wallet transactions to export.", "error");
      return;
    }

    const headers = [
      "Transaction ID",
      "Date",
      "Customer ID",
      "Customer Name",
      "Customer Phone",
      "Type",
      "Direction",
      "Coins",
      "Currency Value",
      "Balance After",
      "Order ID",
      "Note",
      "Created By",
    ];

    const rows = visibleTransactions.map((tx) => {
      const customer = usersMap[tx.userId];
      return [
        tx.id,
        formatDateTime(tx.createdAt),
        tx.userId || "",
        customer?.name || "",
        customer?.mobile || "",
        tx.type || "",
        tx.direction || "",
        Number(tx.amount || 0),
        Number(tx.currencyValue || 0),
        tx.balanceAfter ?? "",
        tx.orderId || "",
        tx.note || "",
        tx.createdBy || "",
      ];
    });

    downloadCsv({
      filename: `wallet-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows,
    });
    showToast("Wallet transactions exported to CSV.", "success");
  };

  const renderSortIcon = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown size={14} className="text-gray-400" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp size={14} className="text-primary" />
    ) : (
      <ArrowDown size={14} className="text-primary" />
    );
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Wallet Transactions"
        subtitle="Direct Firestore ledger of Super Coins credits, redemptions, bonuses, and adjustments."
        icon={Coins}
        actions={
          <>
            <button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-60"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90"
            >
              <Download size={15} />
              <span>Export CSV</span>
            </button>
          </>
        }
      />

      {/* Summary Stats */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500">
            Showing Rows
          </p>
          <p className="mt-1 text-2xl font-black text-gray-900">
            {stats.count.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
            Total Credits (+)
          </p>
          <p className="mt-1 text-2xl font-black text-emerald-700">
            +{stats.credits.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200/70 bg-rose-50/40 p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
            Total Debits (-)
          </p>
          <p className="mt-1 text-2xl font-black text-rose-700">
            -{stats.debits.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Net Coins
          </p>
          <p className="mt-1 text-2xl font-black text-amber-800">
            {stats.net >= 0 ? `+${stats.net.toLocaleString()}` : stats.net.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Direct Query Filters & Sorting Bar */}
      <div className="mb-6 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          {/* Customer Filter (Direct where userId == ...) */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-600">
              <User size={13} />
              <span>Customer</span>
            </label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
            >
              <option value="">All Customers</option>
              {customerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.mobile ? ` (${c.mobile})` : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Sort By (Direct orderBy) */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-600">
              <ArrowUpDown size={13} />
              <span>Sort Order (Direct Query)</span>
            </label>
            <select
              value={`${sortField}:${sortDir}`}
              onChange={(e) => {
                const [field, dir] = e.target.value.split(":");
                setSortField(field);
                setSortDir(dir);
              }}
              className="w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
            >
              <option value="createdAt:desc">Date: Newest First</option>
              <option value="createdAt:asc">Date: Oldest First</option>
              <option value="userId:asc">Customer: A → Z</option>
              <option value="userId:desc">Customer: Z → A</option>
            </select>
          </div>

          {/* Start Date */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-600">
              <Calendar size={13} />
              <span>From Date</span>
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>

          {/* End Date */}
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-gray-600">
              <Calendar size={13} />
              <span>To Date</span>
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
          >
            {TX_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Direction Filter */}
          <select
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value)}
            className="rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
          >
            <option value="all">All Directions (Credit & Debit)</option>
            <option value="credit">Credits Only (+)</option>
            <option value="debit">Debits Only (-)</option>
          </select>

          {/* Quick Search */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search order ID, note, customer..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50/60 py-2 pl-9 pr-3 text-sm text-gray-800 focus:border-primary focus:bg-white focus:outline-none"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                title="Clear all filters"
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition hover:bg-gray-50"
              >
                <FilterX size={14} />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {usingFallback && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Showing recent 250 transactions with local sorting/filtering because the composite Firestore index for this exact combination is not deployed yet.
          </p>
        )}
      </div>

      {/* Transactions Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50/80 text-xs font-bold uppercase tracking-wider text-gray-500">
              <tr>
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => handleSortToggle("createdAt")}
                    className="inline-flex items-center gap-1.5 hover:text-gray-900"
                  >
                    <span>Date</span>
                    {renderSortIcon("createdAt")}
                  </button>
                </th>
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => handleSortToggle("userId")}
                    className="inline-flex items-center gap-1.5 hover:text-gray-900"
                  >
                    <span>Customer</span>
                    {renderSortIcon("userId")}
                  </button>
                </th>
                <th className="px-4 py-3.5">Type</th>
                <th className="px-4 py-3.5 text-right">Coins</th>
                <th className="px-4 py-3.5 text-right">Value</th>
                <th className="px-4 py-3.5 text-right">Balance After</th>
                <th className="px-4 py-3.5">Order</th>
                <th className="px-4 py-3.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center">
                    <div className="inline-flex items-center gap-2 text-sm font-medium text-gray-500">
                      <Loader2 size={18} className="animate-spin text-primary" />
                      <span>Loading wallet transactions...</span>
                    </div>
                  </td>
                </tr>
              ) : visibleTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center">
                    <p className="text-sm font-semibold text-gray-700">
                      No wallet transactions found
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      Try adjusting the customer, date range, or transaction type filters.
                    </p>
                  </td>
                </tr>
              ) : (
                visibleTransactions.map((tx) => {
                  const customer = usersMap[tx.userId];
                  const typeMeta = getTypeMeta(tx.type);
                  const numericAmount = Number(tx.amount || 0);
                  const isCredit = numericAmount >= 0;

                  return (
                    <tr
                      key={tx.id}
                      className="transition hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-gray-700">
                        {formatDateTime(tx.createdAt)}
                      </td>

                      <td className="px-4 py-3">
                        {tx.userId ? (
                          <div className="flex flex-col">
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/users/view?uid=${encodeURIComponent(tx.userId)}`
                                )
                              }
                              className="inline-flex items-center gap-1 text-left font-semibold text-primary hover:underline"
                            >
                              <span>{customer?.name || tx.userId}</span>
                              <ExternalLink size={12} />
                            </button>
                            {(customer?.mobile || customer?.email) && (
                              <span className="text-xs text-gray-500">
                                {customer.mobile || customer.email}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${typeMeta.badge}`}
                        >
                          {typeMeta.label}
                        </span>
                      </td>

                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-bold ${
                          isCredit ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {isCredit
                          ? `+${numericAmount.toLocaleString()}`
                          : numericAmount.toLocaleString()}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right text-xs font-medium text-gray-600">
                        {tx.currencyValue != null
                          ? formatCurrency(tx.currencyValue)
                          : "—"}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-right text-xs font-semibold text-gray-800">
                        {tx.balanceAfter != null
                          ? Number(tx.balanceAfter).toLocaleString()
                          : "—"}
                      </td>

                      <td className="whitespace-nowrap px-4 py-3 text-xs">
                        {tx.orderId ? (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/orders/view/${encodeURIComponent(tx.orderId)}`
                              )
                            }
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            <span>{tx.orderId}</span>
                            <ExternalLink size={11} />
                          </button>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>

                      <td className="max-w-xs truncate px-4 py-3 text-xs text-gray-600" title={tx.note || ""}>
                        {tx.note || "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Load More Pagination */}
        {hasMore && !loading && (
          <div className="flex justify-center border-t border-gray-100 bg-gray-50/50 px-4 py-3">
            <button
              type="button"
              onClick={() => fetchTransactions(true, lastDoc)}
              disabled={loadingMore}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-bold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-60"
            >
              {loadingMore && <Loader2 size={14} className="animate-spin" />}
              <span>{loadingMore ? "Loading..." : "Load More Transactions"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
