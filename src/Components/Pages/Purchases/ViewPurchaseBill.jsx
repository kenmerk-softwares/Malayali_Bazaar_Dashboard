/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    ArrowLeft,
    Building2,
    Calendar,
    FileText,
    LoaderCircle,
    Pencil,
    ReceiptText,
    Trash2,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";

const functions = getFunctions(app, "europe-west1");
const managePurchaseBillCallable = httpsCallable(functions, "managePurchaseBill");

const formatDateTime = (value) => {
    if (!value) return "—";
    const date = value?.toDate ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

export default function ViewPurchaseBill() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [bill, setBill] = useState(null);
    const [loading, setLoading] = useState(true);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (!id) {
            setLoading(false);
            return;
        }

        const unsubscribe = onSnapshot(
            doc(db, "purchase_bills", id),
            (docSnap) => {
                if (docSnap.exists()) {
                    setBill({ id: docSnap.id, ...docSnap.data() });
                } else {
                    setBill(null);
                }
                setLoading(false);
            },
            (error) => {
                showToast(error?.message || "Failed to load purchase bill", "error");
                setLoading(false);
            }
        );

        return () => unsubscribe();
    }, [id, showToast]);

    const handleConfirmDelete = async () => {
        if (!bill) return;
        setDeleting(true);
        try {
            const res = await managePurchaseBillCallable({
                action: "delete",
                fields: { billId: bill.id },
            });
            const result = res?.data;
            if (!result?.success) {
                showToast(result?.message || "Failed to delete purchase bill", "error");
                return;
            }
            showToast(
                result.message || "Purchase bill deleted successfully",
                "success"
            );
            navigate("/purchase-bills");
        } catch (error) {
            showToast(error?.message || "Failed to delete purchase bill", "error");
        } finally {
            setDeleting(false);
        }
    };

    if (loading) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <LoaderCircle size={28} className="animate-spin text-primary" />
            </div>
        );
    }

    if (!bill) {
        return (
            <div className="p-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
                    <ReceiptText size={36} className="mx-auto text-slate-300" />
                    <h2 className="mt-3 text-lg font-bold text-slate-900">
                        Purchase Bill Not Found
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                        This purchase bill may have been deleted or does not exist.
                    </p>
                    <button
                        type="button"
                        onClick={() => navigate("/purchase-bills")}
                        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
                    >
                        <ArrowLeft size={16} />
                        Back to Purchase Bills
                    </button>
                </div>
            </div>
        );
    }

    const items = Array.isArray(bill.items) ? bill.items : [];
    const totalUnits = items.reduce(
        (sum, item) => sum + Number(item.quantity || 0),
        0
    );
    const grandTotal = Number(bill.totalAmount ?? bill.grandTotal ?? 0);

    return (
        <div className="space-y-6 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate("/purchase-bills")}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div>
                        <div className="flex items-center gap-2.5">
                            <h1 className="text-xl font-bold text-slate-900">
                                {bill.billNo || bill.id}
                            </h1>
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-600/20">
                                {bill.status || "Recorded"}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500">Bill ID: {bill.id}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => navigate(`/purchase-bills/edit/${bill.id}`)}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                        <Pencil size={15} />
                        Edit Bill
                    </button>
                    <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100"
                    >
                        <Trash2 size={15} />
                        Delete Bill
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <Building2 size={14} />
                        Vendor
                    </div>
                    {bill.vendorId ? (
                        <button
                            type="button"
                            onClick={() => navigate(`/vendors/view/${bill.vendorId}`)}
                            className="mt-2 block text-left text-base font-bold text-primary hover:underline"
                        >
                            {bill.vendorName || bill.vendorId}
                        </button>
                    ) : (
                        <p className="mt-2 text-base font-bold text-slate-900">
                            {bill.vendorName || "—"}
                        </p>
                    )}
                </div>

                <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <Calendar size={14} />
                        Bill Date
                    </div>
                    <p className="mt-2 text-base font-bold text-slate-900">
                        {formatDateTime(bill.billDate || bill.createdAt)}
                    </p>
                </div>

                <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <ReceiptText size={14} />
                        Items / Units
                    </div>
                    <p className="mt-2 text-base font-bold text-slate-900">
                        {formatNumber(items.length)} {items.length === 1 ? "line" : "lines"}{" "}
                        · {formatNumber(totalUnits)} units
                    </p>
                </div>

                <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <FileText size={14} />
                        Grand Total
                    </div>
                    <p className="mt-2 text-xl font-bold text-primary">
                        {formatCurrency(grandTotal)}
                    </p>
                </div>
            </div>

            {bill.notes && (
                <div className="rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <p className="text-xs font-semibold text-slate-500">Notes</p>
                    <p className="mt-1 text-sm text-slate-700">{bill.notes}</p>
                </div>
            )}

            <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
                <h2 className="border-b border-slate-100 pb-3 text-sm font-bold text-slate-900">
                    Purchased Line Items
                </h2>
                <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                                <th className="pb-2.5 pr-4">Product</th>
                                <th className="pb-2.5 pr-4">SKU</th>
                                <th className="pb-2.5 pr-4 text-right">Quantity</th>
                                <th className="pb-2.5 pr-4 text-right">Unit Cost</th>
                                <th className="pb-2.5 text-right">Line Total</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {items.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="py-8 text-center text-sm text-slate-500"
                                    >
                                        No line items recorded on this bill.
                                    </td>
                                </tr>
                            ) : (
                                items.map((item, idx) => (
                                    <tr key={`${item.productId || "item"}-${idx}`}>
                                        <td className="py-3 pr-4 font-medium text-slate-900">
                                            {item.productName || item.productId || "Product"}
                                        </td>
                                        <td className="py-3 pr-4 font-mono text-xs text-slate-500">
                                            {item.sku || "—"}
                                        </td>
                                        <td className="py-3 pr-4 text-right text-slate-700">
                                            {formatNumber(item.quantity)}
                                        </td>
                                        <td className="py-3 pr-4 text-right text-slate-700">
                                            {formatCurrency(item.unitCost)}
                                        </td>
                                        <td className="py-3 text-right font-semibold text-slate-900">
                                            {formatCurrency(
                                                item.lineTotal ??
                                                Number(item.quantity || 0) *
                                                Number(item.unitCost || 0)
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                        <tfoot>
                            <tr className="border-t border-slate-200">
                                <td
                                    colSpan={4}
                                    className="pt-4 pr-4 text-right text-sm font-bold text-slate-700"
                                >
                                    Grand Total
                                </td>
                                <td className="pt-4 text-right text-lg font-bold text-primary">
                                    {formatCurrency(grandTotal)}
                                </td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>

            {confirmDelete && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
                    onClick={() => !deleting && setConfirmDelete(false)}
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
                                {bill.billNo || bill.id}
                            </span>
                            ? This will revert its unconsumed FIFO stock batches and vendor
                            balance.
                        </p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setConfirmDelete(false)}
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

