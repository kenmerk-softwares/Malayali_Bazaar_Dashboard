/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    PackageX,
    Eye,
    Layers,
    TrendingDown,
    ShoppingBag,
} from "lucide-react";
import {
    Timestamp,
    collection,
    limit,
    onSnapshot,
    orderBy,
    query,
    where,
} from "firebase/firestore";
import { db } from "../../Config/Firebase";
import CommonTable from "../../Shared/Pages/CommonTable";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";

const PAGE_STEP = 50;

const toMillis = (value) => {
    if (!value) return 0;
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (typeof value?.toDate === "function") return value.toDate().getTime();
    if (typeof value?._seconds === "number") return value._seconds * 1000;
    if (typeof value?.seconds === "number") return value.seconds * 1000;
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
};

const formatDateTime = (value) => {
    const ms = toMillis(value);
    if (!ms) return "—";
    return new Date(ms).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

const toDateInputValue = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

function SummaryCard({ title, value, subtitle, icon: Icon, iconStyle }) {
    return (
        <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {title}
                    </p>
                    <p className="mt-1.5 text-2xl font-bold text-slate-900">{value}</p>
                    {subtitle && (
                        <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
                    )}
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

export default function BatchStockOut() {
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [pageLimit, setPageLimit] = useState(PAGE_STEP);
    const [vendorFilter, setVendorFilter] = useState("all");
    const [productFilter, setProductFilter] = useState("all");
    const [datePreset, setDatePreset] = useState("all");
    const [fromDate, setFromDate] = useState("");
    const [toDate, setToDate] = useState("");

    const handleDatePresetChange = (preset) => {
        setDatePreset(preset);
        setPageLimit(PAGE_STEP);
        if (preset === "all") {
            setFromDate("");
            setToDate("");
            return;
        }
        const now = new Date();
        const todayStr = toDateInputValue(now);
        if (preset === "today") {
            setFromDate(todayStr);
            setToDate(todayStr);
        } else if (preset === "7d") {
            const start = new Date(now);
            start.setDate(start.getDate() - 6);
            setFromDate(toDateInputValue(start));
            setToDate(todayStr);
        } else if (preset === "30d") {
            const start = new Date(now);
            start.setDate(start.getDate() - 29);
            setFromDate(toDateInputValue(start));
            setToDate(todayStr);
        } else if (preset === "month") {
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            setFromDate(toDateInputValue(start));
            setToDate(todayStr);
        }
    };

    const handleResetFilters = () => {
        setVendorFilter("all");
        setProductFilter("all");
        setDatePreset("all");
        setFromDate("");
        setToDate("");
        setPageLimit(PAGE_STEP);
    };

    useEffect(() => {
        setLoading(true);
        const constraints = [];
        if (fromDate) {
            constraints.push(
                where("soldOutAt", ">=", Timestamp.fromDate(new Date(`${fromDate}T00:00:00`)))
            );
        }
        if (toDate) {
            constraints.push(
                where("soldOutAt", "<=", Timestamp.fromDate(new Date(`${toDate}T23:59:59.999`)))
            );
        }
        constraints.push(orderBy("soldOutAt", "desc"), limit(pageLimit));

        const q = query(collection(db, "batch_stock_outs"), ...constraints);
        const unsubscribe = onSnapshot(
            q,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data() || {};
                    const purchasedQty = Number(data.purchasedQty || 0);
                    const unitCost = Number(data.unitCost || 0);
                    return {
                        id: docSnap.id,
                        ...data,
                        productId: String(data.productId || ""),
                        productName: String(data.productName || "Product"),
                        sku: String(data.sku || "—"),
                        purchaseId: String(data.purchaseId || ""),
                        billNo: String(data.billNo || data.purchaseId || "—"),
                        vendorId: String(data.vendorId || ""),
                        vendorName: String(data.vendorName || "—"),
                        purchasedQty,
                        unitCost,
                        batchCostValue: purchasedQty * unitCost,
                        soldOutMs: toMillis(data.soldOutAt),
                    };
                });
                setRows(list);
                setLoading(false);
            },
            (error) => {
                console.error("Failed to listen to batch_stock_outs:", error);
                showToast(
                    error?.message || "Failed to load batch stock-out records",
                    "error"
                );
                setLoading(false);
            }
        );

        return () => unsubscribe();
    }, [fromDate, toDate, pageLimit, showToast]);

    const { vendorOptions, productOptions } = useMemo(() => {
        const vMap = new Map();
        const pMap = new Map();
        for (const r of rows) {
            if (r.vendorId && !vMap.has(r.vendorId)) {
                vMap.set(r.vendorId, r.vendorName || r.vendorId);
            }
            if (r.productId && !pMap.has(r.productId)) {
                pMap.set(r.productId, r.productName);
            }
        }
        return {
            vendorOptions: Array.from(vMap.entries())
                .map(([id, name]) => ({ id, name }))
                .sort((a, b) => a.name.localeCompare(b.name)),
            productOptions: Array.from(pMap.entries())
                .map(([id, name]) => ({ id, name }))
                .sort((a, b) => a.name.localeCompare(b.name)),
        };
    }, [rows]);

    const filteredRows = useMemo(() => {
        return rows.filter((row) => {
            if (vendorFilter !== "all" && row.vendorId !== vendorFilter) return false;
            if (productFilter !== "all" && row.productId !== productFilter) return false;
            return true;
        });
    }, [rows, vendorFilter, productFilter]);

    const summary = useMemo(() => {
        let totalUnits = 0;
        let totalCost = 0;
        const uniqueProducts = new Set();
        for (const r of filteredRows) {
            totalUnits += r.purchasedQty;
            totalCost += r.batchCostValue;
            if (r.productId) uniqueProducts.add(r.productId);
        }
        return {
            batchCount: filteredRows.length,
            totalUnits,
            totalCost,
            uniqueProductCount: uniqueProducts.size,
        };
    }, [filteredRows]);

    const hasActiveFilters =
        vendorFilter !== "all" ||
        productFilter !== "all" ||
        datePreset !== "all" ||
        Boolean(fromDate) ||
        Boolean(toDate);

    const isRealBill = (purchaseId) =>
        Boolean(
            purchaseId &&
                purchaseId !== "LEGACY" &&
                purchaseId !== "INITIAL_MIGRATION"
        );

    const columns = useMemo(
        () => [
            {
                key: "productName",
                header: "Product",
                sortable: true,
                render: (row) => (
                    <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                            {row.productName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                            SKU: {row.sku}
                        </p>
                    </div>
                ),
            },
            {
                key: "billNo",
                header: "Batch / Bill",
                sortable: true,
                render: (row) => (
                    <div>
                        {isRealBill(row.purchaseId) ? (
                            <button
                                type="button"
                                onClick={() =>
                                    navigate(`/purchase-bills/view/${row.purchaseId}`)
                                }
                                className="font-semibold text-primary hover:underline"
                            >
                                {row.billNo}
                            </button>
                        ) : (
                            <span className="font-mono text-xs font-semibold text-slate-700">
                                {row.billNo}
                            </span>
                        )}
                        <p className="text-xs text-slate-500">
                            Batch: {formatDateTime(row.batchDate || row.billDate)}
                        </p>
                    </div>
                ),
            },
            {
                key: "vendorName",
                header: "Vendor",
                sortable: true,
                render: (row) => (
                    <span className="text-sm text-slate-700">{row.vendorName}</span>
                ),
            },
            {
                key: "purchasedQty",
                header: "Batch Qty",
                sortable: true,
                align: "right",
                render: (row) => (
                    <span className="font-semibold text-slate-900">
                        {row.purchasedQty > 0 ? formatNumber(row.purchasedQty) : "—"}
                    </span>
                ),
            },
            {
                key: "unitCost",
                header: "Unit Cost",
                sortable: true,
                align: "right",
                render: (row) => (
                    <span className="text-slate-700">
                        {formatCurrency(row.unitCost)}
                    </span>
                ),
            },
            {
                key: "soldOutMs",
                header: "Sold Out On",
                sortable: true,
                render: (row) => (
                    <div>
                        <p className="text-sm font-medium text-slate-800">
                            {formatDateTime(row.soldOutAt)}
                        </p>
                        {row.orderId && (
                            <p className="text-xs text-slate-500">
                                Order: {row.orderId}
                            </p>
                        )}
                    </div>
                ),
            },
            {
                key: "status",
                header: "Status",
                render: () => (
                    <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                        Stock Out
                    </span>
                ),
            },
        ],
        [navigate]
    );

    const renderActions = (row) => (
        <div className="flex items-center justify-end gap-1.5">
            {isRealBill(row.purchaseId) && (
                <button
                    type="button"
                    onClick={() =>
                        navigate(`/purchase-bills/view/${row.purchaseId}`)
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-primary/40 hover:text-primary"
                    title="View Purchase Bill"
                >
                    <Eye size={14} />
                </button>
            )}
            {row.orderDocId && (
                <button
                    type="button"
                    onClick={() => navigate(`/orders/view/${row.orderDocId}`)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-primary/40 hover:text-primary"
                    title="View Depleting Order"
                >
                    <ShoppingBag size={14} />
                </button>
            )}
        </div>
    );

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <SummaryCard
                    title="Stock-Out Batches"
                    value={formatNumber(summary.batchCount)}
                    subtitle={`Showing latest ${formatNumber(rows.length)} depleted batches`}
                    icon={PackageX}
                    iconStyle="bg-rose-50 text-rose-600"
                />
                <SummaryCard
                    title="Units Sold (Loaded)"
                    value={formatNumber(summary.totalUnits)}
                    subtitle="Total purchased units in listed stock-out batches"
                    icon={TrendingDown}
                    iconStyle="bg-amber-50 text-amber-600"
                />
                <SummaryCard
                    title="Distinct Products"
                    value={formatNumber(summary.uniqueProductCount)}
                    subtitle="Products with closed batches in this view"
                    icon={Layers}
                    iconStyle="bg-indigo-50 text-indigo-600"
                />
            </div>

            <CommonTable
                title="Batch Stock Out"
                subtitle="Real-time log of FIFO purchase batches that reached 0 stock"
                columns={columns}
                data={filteredRows}
                total={filteredRows.length}
                loading={loading}
                clientSide={true}
                searchPlaceholder="Search by product, SKU, bill no, order, or vendor..."
                emptyMessage="No stock-out batches found"
                emptyDescription="Depleted batches will appear here in real time when orders sell out a batch."
                actions={renderActions}
                headerActions={
                    <div className="flex items-center gap-2">
                        {rows.length >= pageLimit && (
                            <button
                                type="button"
                                onClick={() => setPageLimit((prev) => prev + PAGE_STEP)}
                                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                            >
                                Load More (+{PAGE_STEP})
                            </button>
                        )}
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                            Live
                        </span>
                    </div>
                }
                filterContent={
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={datePreset}
                            onChange={(e) => handleDatePresetChange(e.target.value)}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
                            title="Date Preset"
                        >
                            <option value="all">All Dates</option>
                            <option value="today">Today</option>
                            <option value="7d">Last 7 Days</option>
                            <option value="30d">Last 30 Days</option>
                            <option value="month">This Month</option>
                            <option value="custom">Custom Range</option>
                        </select>

                        <div className="flex items-center gap-1.5">
                            <input
                                type="date"
                                value={fromDate}
                                onChange={(e) => {
                                    setFromDate(e.target.value);
                                    setDatePreset("custom");
                                    setPageLimit(PAGE_STEP);
                                }}
                                aria-label="From Date"
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
                            />
                            <span className="text-xs text-slate-400">to</span>
                            <input
                                type="date"
                                value={toDate}
                                onChange={(e) => {
                                    setToDate(e.target.value);
                                    setDatePreset("custom");
                                    setPageLimit(PAGE_STEP);
                                }}
                                aria-label="To Date"
                                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
                            />
                        </div>

                        <select
                            value={vendorFilter}
                            onChange={(e) => setVendorFilter(e.target.value)}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
                        >
                            <option value="all">All Vendors</option>
                            {vendorOptions.map((v) => (
                                <option key={v.id} value={v.id}>
                                    {v.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={productFilter}
                            onChange={(e) => setProductFilter(e.target.value)}
                            className="max-w-[200px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-primary"
                        >
                            <option value="all">All Products</option>
                            {productOptions.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </select>

                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                            >
                                Reset Filters
                            </button>
                        )}
                    </div>
                }
            />
        </div>
    );
}
