/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    ReceiptText,
    Plus,
    Eye,
    Pencil,
    Trash2,
    Building2,
    Package,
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
import {
    getCachedVendors,
    invalidateProductsCache,
    invalidateVendorsCache,
} from "../../Shared/utils/staticDropdownCache";

const PAGE_SIZE = 50;

const functions = getFunctions(app, "europe-west1");
const managePurchaseBillCallable = httpsCallable(functions, "managePurchaseBill");

const toMillis = (value) => {
    if (!value) return 0;
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (typeof value?.toDate === "function") return value.toDate().getTime();
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
};

const formatDate = (value) => {
    if (!value) return "—";
    const date = value?.toDate ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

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

export default function PurchaseBills() {
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [bills, setBills] = useState([]);
    const [vendorOptions, setVendorOptions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [lastDoc, setLastDoc] = useState(null);
    const [vendorFilter, setVendorFilter] = useState("all");
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);

    const mapBillDoc = useCallback((docSnap) => {
        const data = docSnap.data() || {};
        const items = Array.isArray(data.items) ? data.items : [];
        const totalUnits = items.reduce(
            (sum, item) => sum + Number(item.quantity || 0),
            0
        );
        return {
            id: docSnap.id,
            ...data,
            billNo: String(data.billNo || docSnap.id).trim(),
            vendorName: String(data.vendorName || "—").trim(),
            totalAmount: Number(data.totalAmount ?? data.grandTotal ?? 0),
            itemsCount: items.length,
            totalUnits,
            status: String(data.status || "Recorded").trim(),
            sortTime: toMillis(data.billDate || data.createdAt),
        };
    }, []);

    const fetchBills = useCallback(
        async (append = false, cursor = null) => {
            if (append) {
                setLoadingMore(true);
            } else {
                setLoading(true);
            }
            try {
                const constraints = [orderBy("createdAt", "desc")];
                if (append && cursor) {
                    constraints.push(startAfter(cursor));
                }
                constraints.push(limit(PAGE_SIZE));

                const snapshot = await getDocs(
                    query(collection(db, "purchase_bills"), ...constraints)
                );
                const list = snapshot.docs.map(mapBillDoc);
                list.sort((a, b) => b.sortTime - a.sortTime);

                setBills((prev) => (append ? [...prev, ...list] : list));
                setLastDoc(
                    snapshot.docs.length > 0
                        ? snapshot.docs[snapshot.docs.length - 1]
                        : null
                );
                setHasMore(snapshot.docs.length === PAGE_SIZE);
            } catch (error) {
                showToast(error?.message || "Failed to load purchase bills", "error");
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        },
        [mapBillDoc, showToast]
    );

    useEffect(() => {
        fetchBills(false, null);
    }, [fetchBills]);

    useEffect(() => {
        let mounted = true;
        getCachedVendors()
            .then((list) => {
                if (!mounted) return;
                setVendorOptions(
                    list.map((v) => ({ id: v.id, name: v.name || v.id }))
                );
            })
            .catch(() => {});
        return () => {
            mounted = false;
        };
    }, []);

    const filteredBills = useMemo(() => {
        if (vendorFilter === "all") return bills;
        return bills.filter((b) => b.vendorId === vendorFilter);
    }, [bills, vendorFilter]);

    const summary = useMemo(() => {
        const totalBills = bills.length;
        const totalSpend = bills.reduce((sum, b) => sum + b.totalAmount, 0);
        const totalUnits = bills.reduce((sum, b) => sum + b.totalUnits, 0);
        const uniqueVendors = new Set(
            bills.map((b) => b.vendorId).filter(Boolean)
        ).size;
        return { totalBills, totalSpend, totalUnits, uniqueVendors };
    }, [bills]);

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            const res = await managePurchaseBillCallable({
                action: "delete",
                fields: { billId: deleteTarget.id },
            });
            const result = res?.data;
            if (!result?.success) {
                showToast(result?.message || "Failed to delete purchase bill", "error");
                return;
            }
            invalidateProductsCache();
            invalidateVendorsCache();
            showToast(
                result.message || "Purchase bill deleted successfully",
                "success"
            );
            setBills((prev) => prev.filter((b) => b.id !== deleteTarget.id));
            setDeleteTarget(null);
        } catch (error) {
            showToast(error?.message || "Failed to delete purchase bill", "error");
        } finally {
            setDeleting(false);
        }
    };

    const columns = [
        {
            key: "billNo",
            label: "Bill No",
            sortable: true,
            render: (row) => (
                <div className="min-w-0">
                    <button
                        type="button"
                        onClick={() => navigate(`/purchase-bills/view/${row.id}`)}
                        className="font-semibold text-primary hover:underline"
                    >
                        {row.billNo}
                    </button>
                    {row.notes && (
                        <div className="max-w-[220px] truncate text-xs text-slate-400">
                            {row.notes}
                        </div>
                    )}
                </div>
            ),
        },
        {
            key: "vendorName",
            label: "Vendor",
            sortable: true,
            render: (row) => (
                <span className="font-medium text-slate-800">{row.vendorName}</span>
            ),
        },
        {
            key: "sortTime",
            label: "Bill Date",
            sortable: true,
            render: (row) => (
                <span className="text-sm text-slate-600">
                    {formatDate(row.billDate || row.createdAt)}
                </span>
            ),
        },
        {
            key: "itemsCount",
            label: "Items",
            sortable: true,
            render: (row) => (
                <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">
                        {formatNumber(row.itemsCount)}
                    </span>{" "}
                    {row.itemsCount === 1 ? "line" : "lines"} ·{" "}
                    <span>{formatNumber(row.totalUnits)} units</span>
                </div>
            ),
        },
        {
            key: "totalAmount",
            label: "Total Amount",
            sortable: true,
            render: (row) => (
                <span className="font-semibold text-slate-900">
                    {formatCurrency(row.totalAmount)}
                </span>
            ),
        },
        {
            key: "status",
            label: "Status",
            sortable: true,
            render: (row) => (
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
                    {row.status}
                </span>
            ),
        },
    ];

    const renderActions = (row) => (
        <div className="flex items-center justify-end gap-1.5">
            <button
                type="button"
                onClick={() => navigate(`/purchase-bills/view/${row.id}`)}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-primary"
                title="View Purchase Bill"
            >
                <Eye size={16} />
            </button>
            <button
                type="button"
                onClick={() => navigate(`/purchase-bills/edit/${row.id}`)}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-amber-600"
                title="Edit Purchase Bill"
            >
                <Pencil size={16} />
            </button>
            <button
                type="button"
                onClick={() => setDeleteTarget(row)}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                title="Delete Purchase Bill"
            >
                <Trash2 size={16} />
            </button>
        </div>
    );

    return (
        <div className="space-y-6 p-4 sm:p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <SummaryCard
                    title="Total Purchase Bills"
                    value={formatNumber(summary.totalBills)}
                    subtitle="Recorded supplier invoices"
                    icon={ReceiptText}
                    iconStyle="bg-blue-50 text-blue-600"
                />
                <SummaryCard
                    title="Total Purchase Value"
                    value={formatCurrency(summary.totalSpend)}
                    subtitle="Cumulative billed inventory cost"
                    icon={TrendingUp}
                    iconStyle="bg-emerald-50 text-emerald-600"
                />
                <SummaryCard
                    title="Total Units Purchased"
                    value={formatNumber(summary.totalUnits)}
                    subtitle="Stock units added via FIFO batches"
                    icon={Package}
                    iconStyle="bg-indigo-50 text-indigo-600"
                />
                <SummaryCard
                    title="Vendors Billed"
                    value={formatNumber(summary.uniqueVendors)}
                    subtitle="Suppliers with recorded bills"
                    icon={Building2}
                    iconStyle="bg-amber-50 text-amber-600"
                />
            </div>

            <CommonTable
                title="Purchase Bills"
                subtitle="Record supplier purchase bills and update FIFO inventory batches"
                columns={columns}
                data={filteredBills}
                total={filteredBills.length}
                loading={loading}
                clientSide={true}
                searchPlaceholder="Search by bill no, vendor name, or notes..."
                emptyMessage="No purchase bills found"
                emptyDescription="Record your first purchase bill to add FIFO stock batches."
                actions={renderActions}
                headerActions={
                    <button
                        type="button"
                        onClick={() => navigate("/purchase-bills/add")}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90"
                    >
                        <Plus size={16} />
                        Add Purchase Bill
                    </button>
                }
                filterContent={
                    <div className="flex items-center gap-2">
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
                    </div>
                }
            />

            {hasMore && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => fetchBills(true, lastDoc)}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
                    >
                        {loadingMore && <LoaderCircle size={15} className="animate-spin" />}
                        {loadingMore ? "Loading..." : "Load More Bills"}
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
                        <h3 className="text-lg font-bold text-slate-900">
                            Delete Purchase Bill
                        </h3>
                        <p className="mt-2 text-sm text-slate-600">
                            Are you sure you want to delete{" "}
                            <span className="font-semibold text-slate-900">
                                {deleteTarget.billNo}
                            </span>
                            ? This will revert its unconsumed FIFO stock batches and vendor
                            balance. Deletion is blocked if any stock from this bill has
                            already been sold or adjusted.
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

