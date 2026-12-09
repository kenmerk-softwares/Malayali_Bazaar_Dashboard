import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
    ArrowLeft,
    Plus,
    Trash2,
    LoaderCircle,
    ReceiptText,
    AlertTriangle,
    Lock,
} from "lucide-react";
import { collection, doc, getDoc, onSnapshot, query } from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency } from "../../Shared/utils/formatters";

const functions = getFunctions(app, "europe-west1");
const managePurchaseBillCallable = httpsCallable(functions, "managePurchaseBill");

const getTodayDateString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const toDateInputString = (value) => {
    if (!value) return getTodayDateString();
    const date = value?.toDate ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return getTodayDateString();
    return date.toISOString().slice(0, 10);
};

const createEmptyItem = () => ({
    productId: "",
    quantity: 1,
    unitCost: "",
});

export default function AddPurchaseBill() {
    const { id } = useParams();
    const isEditMode = Boolean(id);
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { showToast } = useToast();

    const [vendors, setVendors] = useState([]);
    const [products, setProducts] = useState([]);
    const [loadingData, setLoadingData] = useState(true);
    const [billNotFound, setBillNotFound] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const [vendorId, setVendorId] = useState(searchParams.get("vendorId") || "");
    const [billNo, setBillNo] = useState("");
    const [billDate, setBillDate] = useState(getTodayDateString());
    const [notes, setNotes] = useState("");
    const [items, setItems] = useState([createEmptyItem()]);
    const [originalItems, setOriginalItems] = useState([]);

    useEffect(() => {
        let vendorsLoaded = false;
        let productsLoaded = false;
        let billLoaded = !isEditMode;
        const markLoaded = () => {
            if (vendorsLoaded && productsLoaded && billLoaded) {
                setLoadingData(false);
            }
        };

        if (isEditMode && id) {
            getDoc(doc(db, "purchase_bills", id))
                .then((snap) => {
                    if (!snap.exists()) {
                        setBillNotFound(true);
                    } else {
                        const data = snap.data() || {};
                        const billItems = Array.isArray(data.items) && data.items.length > 0
                            ? data.items.map((it) => ({
                                productId: String(it.productId || ""),
                                quantity: Number(it.quantity || 1),
                                unitCost: Number(it.unitCost ?? 0),
                            }))
                            : [createEmptyItem()];
                        setVendorId(String(data.vendorId || ""));
                        setBillNo(String(data.billNo || ""));
                        setBillDate(toDateInputString(data.billDate || data.createdAt));
                        setNotes(String(data.notes || ""));
                        setItems(billItems);
                        setOriginalItems(billItems);
                    }
                    billLoaded = true;
                    markLoaded();
                })
                .catch((error) => {
                    showToast(error?.message || "Failed to load purchase bill", "error");
                    billLoaded = true;
                    markLoaded();
                });
        }

        const unsubVendors = onSnapshot(
            query(collection(db, "vendors")),
            (snap) => {
                const list = snap.docs
                    .map((d) => {
                        const data = d.data() || {};
                        const isActive =
                            data.isActive !== undefined
                                ? Boolean(data.isActive)
                                : data.status !== undefined
                                    ? Boolean(data.status)
                                    : true;
                        return {
                            id: d.id,
                            name: String(data.name || data.companyName || d.id).trim(),
                            companyName: String(data.companyName || "").trim(),
                            isActive,
                        };
                    })
                    .filter((v) => v.isActive)
                    .sort((a, b) => a.name.localeCompare(b.name));
                setVendors(list);
                vendorsLoaded = true;
                markLoaded();
            },
            (error) => {
                showToast(error?.message || "Failed to load vendors", "error");
                vendorsLoaded = true;
                markLoaded();
            }
        );

        const unsubProducts = onSnapshot(
            query(collection(db, "products")),
            (snap) => {
                const list = snap.docs
                    .map((d) => {
                        const data = d.data() || {};
                        return {
                            id: d.id,
                            name: String(data.productName || "Unnamed Product").trim(),
                            sku: String(data.productSKU || "").trim(),
                            stock: Number(data.stock || 0),
                            distributorPrice: Array.isArray(data.distributorPrice)
                                ? data.distributorPrice
                                : [],
                        };
                    })
                    .sort((a, b) => a.name.localeCompare(b.name));
                setProducts(list);
                productsLoaded = true;
                markLoaded();
            },
            (error) => {
                showToast(error?.message || "Failed to load products", "error");
                productsLoaded = true;
                markLoaded();
            }
        );

        return () => {
            unsubVendors();
            unsubProducts();
        };
    }, [id, isEditMode, showToast]);

    const consumedByProduct = useMemo(() => {
        const map = new Map();
        if (!isEditMode || !id) return map;

        const oldQtyByProduct = new Map();
        originalItems.forEach((it) => {
            const pid = String(it.productId || "").trim();
            if (!pid) return;
            oldQtyByProduct.set(pid, (oldQtyByProduct.get(pid) || 0) + Number(it.quantity || 0));
        });

        const productMap = new Map(products.map((p) => [p.id, p]));
        oldQtyByProduct.forEach((oldQty, pid) => {
            const prod = productMap.get(pid);
            const batches = Array.isArray(prod?.distributorPrice) ? prod.distributorPrice : [];
            const batch = batches.find((b) => String(b?.purchaseId || "") === id);
            const remaining = batch ? Math.max(0, Number(batch.stock || 0)) : 0;
            const consumed = Math.max(0, Math.round((oldQty - remaining) * 100) / 100);
            if (consumed > 0) {
                map.set(pid, consumed);
            }
        });
        return map;
    }, [id, isEditMode, originalItems, products]);

    const hasConsumedItems = consumedByProduct.size > 0;

    const handleItemChange = (index, field, value) => {
        setItems((prev) =>
            prev.map((item, idx) =>
                idx === index ? { ...item, [field]: value } : item
            )
        );
    };

    const handleAddItem = () => {
        setItems((prev) => [...prev, createEmptyItem()]);
    };

    const handleRemoveItem = (index) => {
        if (items.length <= 1) return;
        setItems((prev) => prev.filter((_, idx) => idx !== index));
    };

    const { lineTotals, grandTotal } = useMemo(() => {
        let total = 0;
        const totals = items.map((item) => {
            const qty = Number(item.quantity || 0);
            const cost = Number(item.unitCost || 0);
            const lineTotal =
                Number.isFinite(qty) && Number.isFinite(cost) && qty > 0 && cost >= 0
                    ? Math.round(qty * cost * 100) / 100
                    : 0;
            total = Math.round((total + lineTotal) * 100) / 100;
            return lineTotal;
        });
        return { lineTotals: totals, grandTotal: total };
    }, [items]);

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!vendorId) {
            showToast("Please select a vendor.", "error");
            return;
        }

        const cleanedItems = items.map((item) => ({
            productId: String(item.productId || "").trim(),
            quantity: Number(item.quantity),
            unitCost: Number(item.unitCost),
        }));

        for (let i = 0; i < cleanedItems.length; i++) {
            const row = cleanedItems[i];
            if (!row.productId) {
                showToast(`Please select a product for row ${i + 1}.`, "error");
                return;
            }
            if (!Number.isFinite(row.quantity) || row.quantity <= 0) {
                showToast(
                    `Quantity must be greater than 0 for row ${i + 1}.`,
                    "error"
                );
                return;
            }
            if (!Number.isFinite(row.unitCost) || row.unitCost < 0) {
                showToast(`Unit cost must be 0 or greater for row ${i + 1}.`, "error");
                return;
            }
        }

        setSubmitting(true);
        try {
            const res = await managePurchaseBillCallable({
                action: isEditMode ? "update" : "create",
                fields: {
                    ...(isEditMode ? { billId: id } : {}),
                    vendorId,
                    billNo: billNo.trim(),
                    billDate: billDate || undefined,
                    notes: notes.trim(),
                    items: cleanedItems,
                },
            });
            const result = res?.data;
            if (!result?.success) {
                showToast(
                    result?.message || `Failed to ${isEditMode ? "update" : "create"} purchase bill`,
                    "error"
                );
                return;
            }
            showToast(
                result.message || `Purchase bill ${isEditMode ? "updated" : "recorded"} successfully`,
                "success"
            );
            const targetId = result?.data?.id || id;
            if (targetId) {
                navigate(`/purchase-bills/view/${targetId}`);
            } else {
                navigate("/purchase-bills");
            }
        } catch (error) {
            showToast(
                error?.message || `Failed to ${isEditMode ? "update" : "create"} purchase bill`,
                "error"
            );
        } finally {
            setSubmitting(false);
        }
    };

    if (loadingData) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <LoaderCircle size={28} className="animate-spin text-primary" />
            </div>
        );
    }

    if (isEditMode && billNotFound) {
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

    return (
        <div className="space-y-6 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(isEditMode ? `/purchase-bills/view/${id}` : "/purchase-bills")}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
                    >
                        <ArrowLeft size={18} />
                    </button>
                    <div>
                        <h1 className="text-xl font-bold text-slate-900">
                            {isEditMode ? "Edit Purchase Bill" : "Add Purchase Bill"}
                        </h1>
                        <p className="text-sm text-slate-500">
                            {isEditMode
                                ? "Update bill details and reconcile FIFO stock batches and vendor balance"
                                : "Record a supplier bill to add FIFO stock batches and update vendor balance"}
                        </p>
                    </div>
                </div>
            </div>

            {isEditMode && hasConsumedItems && (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-900">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
                    <div>
                        <p className="font-semibold">Some stock from this bill has already been sold</p>
                        <p className="mt-0.5 text-xs text-amber-800">
                            To preserve FIFO cost &amp; profit accuracy, vendor, bill date, unit cost, and item removal are locked for sold lines. You can still update bill metadata, add new items, or increase quantities above the sold count.
                        </p>
                    </div>
                </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
                <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
                        <ReceiptText size={18} className="text-primary" />
                        <h2 className="text-sm font-bold text-slate-900">Bill Details</h2>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                                Vendor <span className="text-rose-500">*</span>
                            </label>
                            <select
                                value={vendorId}
                                onChange={(e) => setVendorId(e.target.value)}
                                required
                                disabled={isEditMode && hasConsumedItems}
                                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                            >
                                <option value="">Select a vendor...</option>
                                {vendors.map((v) => (
                                    <option key={v.id} value={v.id}>
                                        {v.name}
                                        {v.companyName ? ` (${v.companyName})` : ""}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                                Bill / Invoice No
                            </label>
                            <input
                                type="text"
                                value={billNo}
                                onChange={(e) => setBillNo(e.target.value)}
                                placeholder="Auto-generated if left blank"
                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-primary"
                            />
                        </div>

                        <div>
                            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                                Bill Date
                            </label>
                            <input
                                type="date"
                                value={billDate}
                                onChange={(e) => setBillDate(e.target.value)}
                                disabled={isEditMode && hasConsumedItems}
                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                            />
                        </div>
                    </div>

                    <div className="mt-4">
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                            Notes
                        </label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Optional reference or remarks..."
                            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-primary"
                        />
                    </div>
                </div>

                <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900">Line Items</h2>
                            <p className="text-xs text-slate-500">
                                Each product will receive a new FIFO cost batch without
                                overwriting selling prices
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={handleAddItem}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200"
                        >
                            <Plus size={14} />
                            Add Row
                        </button>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                                    <th className="pb-2.5 pr-3">Product</th>
                                    <th className="w-32 pb-2.5 pr-3">Quantity</th>
                                    <th className="w-36 pb-2.5 pr-3">Unit Cost (€)</th>
                                    <th className="w-32 pb-2.5 pr-3 text-right">Line Total</th>
                                    <th className="w-12 pb-2.5 text-right"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {items.map((item, idx) => {
                                    const consumedQty = consumedByProduct.get(String(item.productId || "")) || 0;
                                    const lineLocked = isEditMode && consumedQty > 0;
                                    return (
                                    <tr key={idx}>
                                        <td className="py-3 pr-3">
                                            <select
                                                value={item.productId}
                                                onChange={(e) =>
                                                    handleItemChange(idx, "productId", e.target.value)
                                                }
                                                required
                                                disabled={lineLocked}
                                                className="w-full min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                                            >
                                                <option value="">Select product...</option>
                                                {products.map((p) => (
                                                    <option key={p.id} value={p.id}>
                                                        {p.name}
                                                        {p.sku ? ` [${p.sku}]` : ""} (Stock: {p.stock})
                                                    </option>
                                                ))}
                                            </select>
                                            {lineLocked && (
                                                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                                                    <Lock size={11} />
                                                    {consumedQty} unit(s) already sold
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3 pr-3">
                                            <input
                                                type="number"
                                                min={lineLocked ? consumedQty : 1}
                                                step="1"
                                                required
                                                value={item.quantity}
                                                onChange={(e) =>
                                                    handleItemChange(idx, "quantity", e.target.value)
                                                }
                                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary"
                                            />
                                        </td>
                                        <td className="py-3 pr-3">
                                            <input
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                required
                                                disabled={lineLocked}
                                                placeholder="0.00"
                                                value={item.unitCost}
                                                onChange={(e) =>
                                                    handleItemChange(idx, "unitCost", e.target.value)
                                                }
                                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
                                            />
                                        </td>
                                        <td className="py-3 pr-3 text-right font-semibold text-slate-900">
                                            {formatCurrency(lineTotals[idx])}
                                        </td>
                                        <td className="py-3 text-right">
                                            <button
                                                type="button"
                                                disabled={items.length <= 1 || lineLocked}
                                                onClick={() => handleRemoveItem(idx)}
                                                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                                                title={lineLocked ? "Cannot remove item with sold units" : "Remove row"}
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot>
                                <tr className="border-t border-slate-200">
                                    <td
                                        colSpan={3}
                                        className="pt-4 pr-3 text-right text-sm font-bold text-slate-700"
                                    >
                                        Grand Total
                                    </td>
                                    <td className="pt-4 pr-3 text-right text-lg font-bold text-primary">
                                        {formatCurrency(grandTotal)}
                                    </td>
                                    <td />
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>

                <div className="flex items-center justify-end gap-3">
                    <button
                        type="button"
                        disabled={submitting}
                        onClick={() => navigate(isEditMode ? `/purchase-bills/view/${id}` : "/purchase-bills")}
                        className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-60"
                    >
                        {submitting && <LoaderCircle size={16} className="animate-spin" />}
                        {isEditMode ? "Update Purchase Bill" : "Save Purchase Bill"}
                    </button>
                </div>
            </form>
        </div>
    );
}

