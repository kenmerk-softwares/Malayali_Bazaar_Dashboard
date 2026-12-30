/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    ArrowLeftRight,
    ArrowDownToLine,
    ArrowUpFromLine,
    Plus,
    Trash2,
    Eye,
    LoaderCircle,
    Package,
    X,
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
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "../../Config/Firebase";
import CommonTable from "../../Shared/Pages/CommonTable";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";
import {
    getCachedProducts,
    invalidateProductsCache,
} from "../../Shared/utils/staticDropdownCache";

const PAGE_SIZE = 50;

const functions = getFunctions(app, "europe-west1");
const manageStockTransferCallable = httpsCallable(functions, "manageStockTransfer");

const toMillis = (value) => {
    if (!value) return 0;
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (typeof value?.toDate === "function") return value.toDate().getTime();
    if (typeof value?._seconds === "number") return value._seconds * 1000;
    if (typeof value?.seconds === "number") return value.seconds * 1000;
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
};

const formatDate = (value) => {
    const ms = toMillis(value);
    if (!ms) return "—";
    return new Date(ms).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

const todayInputValue = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
};

function SummaryCard({ title, value, subtitle, icon: Icon, iconStyle }) {
    return (
        <div className="min-w-0 rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-500 sm:text-sm">{title}</p>
                    <h3 className="mt-2.5 break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                        {value}
                    </h3>
                    <p className="mt-1.5 text-xs leading-5 text-slate-500">{subtitle}</p>
                </div>
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconStyle}`}>
                    <Icon size={19} strokeWidth={2} />
                </div>
            </div>
        </div>
    );
}

const emptyItemRow = () => ({ productId: "", quantity: "", unitCost: "" });

export default function StockTransfers() {
    const { showToast } = useToast();

    const [transfers, setTransfers] = useState([]);
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [lastDoc, setLastDoc] = useState(null);
    const [typeFilter, setTypeFilter] = useState("all");

    const [modalOpen, setModalOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [formType, setFormType] = useState("transfer_in");
    const [sourceStore, setSourceStore] = useState("");
    const [transferNo, setTransferNo] = useState("");
    const [referenceTransferId, setReferenceTransferId] = useState("");
    const [transferDate, setTransferDate] = useState(todayInputValue());
    const [notes, setNotes] = useState("");
    const [items, setItems] = useState([emptyItemRow()]);

    const [viewTarget, setViewTarget] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);

    const mapTransferDoc = useCallback((docSnap) => {
        const data = docSnap.data() || {};
        const rowItems = Array.isArray(data.items) ? data.items : [];
        return {
            id: docSnap.id,
            ...data,
            transferNo: String(data.transferNo || docSnap.id).trim(),
            sourceStore: String(data.sourceStore || "—").trim(),
            type: data.type === "return_out" ? "return_out" : "transfer_in",
            itemsCount: rowItems.length,
            totalQuantity: Number(
                data.totalQuantity ??
                    rowItems.reduce((s, item) => s + Number(item.quantity || 0), 0)
            ),
            totalValue: Number(data.totalValue || 0),
            sortTime: toMillis(data.transferDate || data.createdAt),
        };
    }, []);

    const fetchTransfers = useCallback(
        async (append = false, cursor = null) => {
            if (append) {
                setLoadingMore(true);
            } else {
                setLoading(true);
            }
            try {
                const constraints = [];
                if (typeFilter !== "all") {
                    constraints.push(where("type", "==", typeFilter));
                }
                constraints.push(orderBy("transferDate", "desc"));
                if (append && cursor) {
                    constraints.push(startAfter(cursor));
                }
                constraints.push(limit(PAGE_SIZE));

                const snapshot = await getDocs(
                    query(collection(db, "stock_transfers"), ...constraints)
                );
                const list = snapshot.docs.map(mapTransferDoc);
                list.sort((a, b) => b.sortTime - a.sortTime);

                setTransfers((prev) => (append ? [...prev, ...list] : list));
                setLastDoc(
                    snapshot.docs.length > 0
                        ? snapshot.docs[snapshot.docs.length - 1]
                        : null
                );
                setHasMore(snapshot.docs.length === PAGE_SIZE);
            } catch (error) {
                showToast(error?.message || "Failed to load stock transfers", "error");
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        },
        [mapTransferDoc, showToast, typeFilter]
    );

    useEffect(() => {
        fetchTransfers(false, null);
    }, [fetchTransfers]);

    useEffect(() => {
        let mounted = true;
        getCachedProducts()
            .then((list) => {
                if (!mounted) return;
                setProducts(list);
            })
            .catch(() => {});
        return () => {
            mounted = false;
        };
    }, []);

    const transferInRecords = useMemo(
        () => transfers.filter((t) => t.type === "transfer_in"),
        [transfers]
    );

    const filteredTransfers = useMemo(() => {
        if (typeFilter === "all") return transfers;
        return transfers.filter((t) => t.type === typeFilter);
    }, [transfers, typeFilter]);

    const summary = useMemo(() => {
        let inCount = 0;
        let inUnits = 0;
        let outCount = 0;
        let outUnits = 0;
        for (const t of transfers) {
            if (t.type === "transfer_in") {
                inCount += 1;
                inUnits += Number(t.totalQuantity || 0);
            } else {
                outCount += 1;
                outUnits += Number(t.totalQuantity || 0);
            }
        }
        return {
            inCount,
            inUnits,
            outCount,
            outUnits,
            netUnits: inUnits - outUnits,
            totalCount: transfers.length,
        };
    }, [transfers]);

    const productMap = useMemo(() => {
        const map = new Map();
        products.forEach((p) => map.set(p.id, p));
        return map;
    }, [products]);

    const openCreateModal = (type) => {
        setFormType(type);
        setSourceStore("");
        setTransferNo("");
        setReferenceTransferId("");
        setTransferDate(todayInputValue());
        setNotes("");
        setItems([emptyItemRow()]);
        setModalOpen(true);
    };

    const handleReferenceSelect = (refId) => {
        setReferenceTransferId(refId);
        if (!refId) return;
        const found = transferInRecords.find((t) => t.id === refId);
        if (!found) return;
        if (!sourceStore.trim()) {
            setSourceStore(found.sourceStore || "");
        }
        if (Array.isArray(found.items) && found.items.length > 0) {
            setItems(
                found.items.map((item) => ({
                    productId: item.productId || "",
                    quantity: String(item.quantity || ""),
                    unitCost: item.unitCost !== undefined && item.unitCost !== null ? String(item.unitCost) : "",
                }))
            );
        }
    };

    const handleItemChange = (index, field, value) => {
        setItems((prev) =>
            prev.map((row, i) => {
                if (i !== index) return row;
                const next = { ...row, [field]: value };
                if (field === "productId" && value && row.unitCost === "") {
                    const p = productMap.get(value);
                    if (p && Array.isArray(p.distributorPrice) && p.distributorPrice.length > 0) {
                        next.unitCost = String(p.distributorPrice[0].price ?? "");
                    } else if (p && typeof p.distributorPrice === "number") {
                        next.unitCost = String(p.distributorPrice);
                    }
                }
                return next;
            })
        );
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!sourceStore.trim()) {
            showToast("Please enter the source/target store name.", "error");
            return;
        }
        const validItems = items
            .filter((row) => row.productId && Number(row.quantity) > 0)
            .map((row) => ({
                productId: row.productId,
                quantity: Number(row.quantity),
                ...(row.unitCost !== "" ? { unitCost: Number(row.unitCost) } : {}),
            }));

        if (validItems.length === 0) {
            showToast("Add at least one product with a positive quantity.", "error");
            return;
        }

        setSubmitting(true);
        try {
            const res = await manageStockTransferCallable({
                action: "create",
                fields: {
                    type: formType,
                    sourceStore: sourceStore.trim(),
                    transferNo: transferNo.trim() || undefined,
                    referenceTransferId:
                        formType === "return_out" && referenceTransferId
                            ? referenceTransferId
                            : undefined,
                    transferDate: transferDate || undefined,
                    notes: notes.trim() || undefined,
                    items: validItems,
                },
            });
            const payload = res?.data;
            if (!payload?.success) {
                throw new Error(payload?.message || "Failed to record stock transfer.");
            }
            invalidateProductsCache();
            showToast(payload.message || "Stock transfer recorded.", "success");
            setModalOpen(false);
            fetchTransfers(false, null);
        } catch (err) {
            showToast(err?.message || "Failed to record stock transfer.", "error");
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            const res = await manageStockTransferCallable({
                action: "delete",
                fields: { transferId: deleteTarget.id },
            });
            const payload = res?.data;
            if (!payload?.success) {
                throw new Error(payload?.message || "Failed to delete stock transfer.");
            }
            invalidateProductsCache();
            showToast(payload.message || "Stock transfer reverted and deleted.", "success");
            setTransfers((prev) => prev.filter((t) => t.id !== deleteTarget.id));
            setDeleteTarget(null);
        } catch (err) {
            showToast(err?.message || "Failed to delete stock transfer.", "error");
        } finally {
            setDeleting(false);
        }
    };

    const columns = [
        {
            key: "transferNo",
            header: "Transfer No",
            sortable: true,
            render: (row) => (
                <div>
                    <div className="font-semibold text-slate-900">{row.transferNo}</div>
                    {row.referenceTransferNo && (
                        <div className="text-xs text-slate-500">Ref: {row.referenceTransferNo}</div>
                    )}
                </div>
            ),
        },
        {
            key: "type",
            header: "Type",
            sortable: true,
            render: (row) =>
                row.type === "transfer_in" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        <ArrowDownToLine size={12} /> Transfer In
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                        <ArrowUpFromLine size={12} /> Return Out
                    </span>
                ),
        },
        {
            key: "sourceStore",
            header: "Store / Branch",
            sortable: true,
            render: (row) => <span className="font-medium text-slate-700">{row.sourceStore}</span>,
        },
        {
            key: "transferDate",
            header: "Date",
            sortable: true,
            sortValue: (row) => row.sortTime,
            render: (row) => <span className="text-slate-600">{formatDate(row.transferDate)}</span>,
        },
        {
            key: "totalQuantity",
            header: "Items / Qty",
            sortable: true,
            render: (row) => (
                <div className="text-sm text-slate-700">
                    <span className="font-semibold">{formatNumber(row.totalQuantity)}</span> units
                    <span className="ml-1.5 text-xs text-slate-500">
                        ({row.itemsCount} {row.itemsCount === 1 ? "item" : "items"})
                    </span>
                </div>
            ),
        },
        {
            key: "totalValue",
            header: "Est. Value",
            sortable: true,
            render: (row) => (
                <span className="font-medium text-slate-900">{formatCurrency(row.totalValue)}</span>
            ),
        },
        {
            key: "actions",
            header: "Actions",
            render: (row) => (
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setViewTarget(row)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                        title="View details"
                    >
                        <Eye size={15} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setDeleteTarget(row)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 transition hover:bg-red-50"
                        title="Revert & delete"
                    >
                        <Trash2 size={15} />
                    </button>
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-6 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                        Stock Transfers & Returns
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                        Record temporary stock transferred into your store and stock returned back out, without affecting vendor balances or sales analytics.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={() => openCreateModal("transfer_in")}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                    >
                        <ArrowDownToLine size={16} />
                        Transfer In
                    </button>
                    <button
                        type="button"
                        onClick={() => openCreateModal("return_out")}
                        className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700"
                    >
                        <ArrowUpFromLine size={16} />
                        Return Out
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <SummaryCard
                    title="Transfers In"
                    value={formatNumber(summary.inCount)}
                    subtitle={`${formatNumber(summary.inUnits)} units received`}
                    icon={ArrowDownToLine}
                    iconStyle="bg-emerald-50 text-emerald-600"
                />
                <SummaryCard
                    title="Returns Out"
                    value={formatNumber(summary.outCount)}
                    subtitle={`${formatNumber(summary.outUnits)} units returned`}
                    icon={ArrowUpFromLine}
                    iconStyle="bg-amber-50 text-amber-600"
                />
                <SummaryCard
                    title="Net Transferred Stock"
                    value={`${formatNumber(summary.netUnits)} units`}
                    subtitle="Received minus returned"
                    icon={Package}
                    iconStyle="bg-blue-50 text-blue-600"
                />
                <SummaryCard
                    title="Total Records"
                    value={formatNumber(summary.totalCount)}
                    subtitle="All transfer & return logs"
                    icon={ArrowLeftRight}
                    iconStyle="bg-slate-100 text-slate-700"
                />
            </div>

            <div className="flex flex-wrap items-center gap-2">
                {[
                    { key: "all", label: "All" },
                    { key: "transfer_in", label: "Transfer In" },
                    { key: "return_out", label: "Return Out" },
                ].map((tab) => (
                    <button
                        key={tab.key}
                        type="button"
                        onClick={() => setTypeFilter(tab.key)}
                        className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                            typeFilter === tab.key
                                ? "bg-slate-900 text-white"
                                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            <CommonTable
                columns={columns}
                data={filteredTransfers}
                loading={loading}
                searchPlaceholder="Search by transfer no or store..."
                searchFields={["transferNo", "sourceStore", "referenceTransferNo"]}
                emptyMessage="No stock transfers or returns recorded yet."
            />

            {hasMore && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => fetchTransfers(true, lastDoc)}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
                    >
                        {loadingMore && <LoaderCircle size={15} className="animate-spin" />}
                        {loadingMore ? "Loading..." : "Load More Transfers"}
                    </button>
                </div>
            )}

            {modalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <h2 className="text-lg font-bold text-slate-900">
                                {formType === "transfer_in" ? "Record Stock Transfer In" : "Record Stock Return Out"}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setModalOpen(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setFormType("transfer_in")}
                                    className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                                        formType === "transfer_in"
                                            ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                    }`}
                                >
                                    Transfer In (Receive)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFormType("return_out")}
                                    className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                                        formType === "return_out"
                                            ? "border-amber-600 bg-amber-50 text-amber-700"
                                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                                    }`}
                                >
                                    Return Out (Send Back)
                                </button>
                            </div>

                            {formType === "return_out" && transferInRecords.length > 0 && (
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        Reference Original Transfer In (Optional)
                                    </label>
                                    <select
                                        value={referenceTransferId}
                                        onChange={(e) => handleReferenceSelect(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                    >
                                        <option value="">-- Select transfer-in record (optional) --</option>
                                        {transferInRecords.map((t) => (
                                            <option key={t.id} value={t.id}>
                                                {t.transferNo} — {t.sourceStore} ({formatNumber(t.totalQuantity)} units on {formatDate(t.transferDate)})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        {formType === "transfer_in" ? "Source Store *" : "Return To Store *"}
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={sourceStore}
                                        onChange={(e) => setSourceStore(e.target.value)}
                                        placeholder="e.g., Main Warehouse / Branch 2"
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        Transfer Date
                                    </label>
                                    <input
                                        type="date"
                                        value={transferDate}
                                        onChange={(e) => setTransferDate(e.target.value)}
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        Reference No (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={transferNo}
                                        onChange={(e) => setTransferNo(e.target.value)}
                                        placeholder="Auto-generated if blank"
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                                        Notes (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Reason or remarks"
                                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-semibold text-slate-700">Products *</label>
                                    <button
                                        type="button"
                                        onClick={() => setItems((prev) => [...prev, emptyItemRow()])}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900"
                                    >
                                        <Plus size={14} /> Add Item
                                    </button>
                                </div>

                                {items.map((row, idx) => (
                                    <div key={idx} className="grid grid-cols-12 items-center gap-2">
                                        <select
                                            required
                                            value={row.productId}
                                            onChange={(e) => handleItemChange(idx, "productId", e.target.value)}
                                            className="col-span-6 rounded-xl border border-slate-200 px-2.5 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                        >
                                            <option value="">Select product...</option>
                                            {products.map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.productName} (Stock: {Number(p.stock ?? 0)})
                                                </option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            min="1"
                                            step="any"
                                            required
                                            placeholder="Qty"
                                            value={row.quantity}
                                            onChange={(e) => handleItemChange(idx, "quantity", e.target.value)}
                                            className="col-span-2 rounded-xl border border-slate-200 px-2.5 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                        />
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            placeholder="Cost"
                                            value={row.unitCost}
                                            onChange={(e) => handleItemChange(idx, "unitCost", e.target.value)}
                                            className="col-span-3 rounded-xl border border-slate-200 px-2.5 py-2 text-sm focus:border-slate-400 focus:outline-none"
                                        />
                                        <button
                                            type="button"
                                            disabled={items.length === 1}
                                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                                            className="col-span-1 flex justify-center rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                                <button
                                    type="button"
                                    onClick={() => setModalOpen(false)}
                                    className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                                >
                                    {submitting && <LoaderCircle size={15} className="animate-spin" />}
                                    {formType === "transfer_in" ? "Record Transfer In" : "Record Return Out"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {viewTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900">{viewTarget.transferNo}</h3>
                                <p className="text-xs text-slate-500">
                                    {viewTarget.type === "transfer_in" ? "Transfer In" : "Return Out"} • {viewTarget.sourceStore} • {formatDate(viewTarget.transferDate)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setViewTarget(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {viewTarget.notes && (
                            <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                                {viewTarget.notes}
                            </p>
                        )}

                        <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
                            {(viewTarget.items || []).map((item, idx) => (
                                <div
                                    key={idx}
                                    className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-sm"
                                >
                                    <div>
                                        <div className="font-medium text-slate-800">{item.productName}</div>
                                        {item.sku && <div className="text-xs text-slate-400">SKU: {item.sku}</div>}
                                    </div>
                                    <div className="text-right">
                                        <div className="font-semibold text-slate-900">{formatNumber(item.quantity)} units</div>
                                        <div className="text-xs text-slate-500">{formatCurrency(item.lineTotal || 0)}</div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-sm font-semibold text-slate-900">
                            <span>Total ({formatNumber(viewTarget.totalQuantity)} units)</span>
                            <span>{formatCurrency(viewTarget.totalValue)}</span>
                        </div>
                    </div>
                </div>
            )}

            {deleteTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                        <h3 className="text-lg font-bold text-slate-900">Revert & Delete Transfer?</h3>
                        <p className="mt-2 text-sm text-slate-600">
                            This will revert the stock changes for <strong>{deleteTarget.transferNo}</strong>. Transfer-in records can only be deleted if their transferred stock has not been sold or returned.
                        </p>
                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={handleDelete}
                                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                                {deleting && <LoaderCircle size={15} className="animate-spin" />}
                                Revert & Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
