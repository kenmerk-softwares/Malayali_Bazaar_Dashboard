/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Phone,
  Mail,
  MapPin,
  FileText,
  Pencil,
  Wallet,
  CreditCard,
  CheckCircle2,
  XCircle,
  LoaderCircle,
  X,
  ReceiptText,
} from "lucide-react";
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency } from "../../Shared/utils/formatters";
import VendorFormModal from "./VendorFormModal";

const PAGE_SIZE = 50;

const functions = getFunctions(app, "europe-west1");
const manageVendorCallable = httpsCallable(functions, "manageVendor");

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

export default function ViewVendor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [vendor, setVendor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState([]);
  const [paymentsHasMore, setPaymentsHasMore] = useState(false);
  const [paymentsLastDoc, setPaymentsLastDoc] = useState(null);
  const [loadingMorePayments, setLoadingMorePayments] = useState(false);
  const [bills, setBills] = useState([]);
  const [billsHasMore, setBillsHasMore] = useState(false);
  const [billsLastDoc, setBillsLastDoc] = useState(null);
  const [loadingMoreBills, setLoadingMoreBills] = useState(false);
  const [activeTab, setActiveTab] = useState("payments");

  const [editOpen, setEditOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
  const [referenceNo, setReferenceNo] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [recordingPayment, setRecordingPayment] = useState(false);

  const fetchVendorSubcollection = useCallback(
    async ({ collectionName, append, cursor }) => {
      const baseWhere = where("vendorId", "==", id);
      const indexedConstraints = [baseWhere, orderBy("createdAt", "desc")];
      if (append && cursor) {
        indexedConstraints.push(startAfter(cursor));
      }
      indexedConstraints.push(limit(PAGE_SIZE));

      try {
        return await getDocs(
          query(collection(db, collectionName), ...indexedConstraints)
        );
      } catch (err) {
        if (err?.code !== "failed-precondition") {
          throw err;
        }
        const fallbackConstraints = [baseWhere];
        if (append && cursor) {
          fallbackConstraints.push(startAfter(cursor));
        }
        fallbackConstraints.push(limit(PAGE_SIZE));
        return getDocs(
          query(collection(db, collectionName), ...fallbackConstraints)
        );
      }
    },
    [id]
  );

  const fetchPayments = useCallback(
    async (append = false, cursor = null) => {
      if (!id) return;
      if (append) setLoadingMorePayments(true);
      try {
        const snap = await fetchVendorSubcollection({
          collectionName: "vendor_payments",
          append,
          cursor,
        });
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => {
          const tA = a.createdAt?.toMillis?.() || 0;
          const tB = b.createdAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setPayments((prev) => (append ? [...prev, ...list] : list));
        setPaymentsLastDoc(
          snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null
        );
        setPaymentsHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        showToast(err?.message || "Failed to load vendor payments", "error");
      } finally {
        if (append) setLoadingMorePayments(false);
      }
    },
    [fetchVendorSubcollection, id, showToast]
  );

  const fetchBills = useCallback(
    async (append = false, cursor = null) => {
      if (!id) return;
      if (append) setLoadingMoreBills(true);
      try {
        const snap = await fetchVendorSubcollection({
          collectionName: "purchase_bills",
          append,
          cursor,
        });
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => {
          const tA = a.createdAt?.toMillis?.() || 0;
          const tB = b.createdAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setBills((prev) => (append ? [...prev, ...list] : list));
        setBillsLastDoc(
          snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null
        );
        setBillsHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        showToast(err?.message || "Failed to load purchase bills", "error");
      } finally {
        if (append) setLoadingMoreBills(false);
      }
    },
    [fetchVendorSubcollection, id, showToast]
  );

  useEffect(() => {
    if (!id) return;

    const unsubVendor = onSnapshot(
      doc(db, "vendors", id),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() || {};
          setVendor({
            id: snap.id,
            ...data,
            isActive:
              data.isActive !== undefined
                ? Boolean(data.isActive)
                : data.status !== undefined
                  ? Boolean(data.status)
                  : true,
          });
        } else {
          setVendor(null);
        }
        setLoading(false);
      },
      (err) => {
        showToast(err?.message || "Failed to load vendor", "error");
        setLoading(false);
      }
    );

    fetchPayments(false, null);
    fetchBills(false, null);

    return () => {
      unsubVendor();
    };
  }, [fetchBills, fetchPayments, id, showToast]);

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Enter a valid positive payment amount", "error");
      return;
    }

    setRecordingPayment(true);
    try {
      const res = await manageVendorCallable({
        action: "recordPayment",
        fields: {
          vendorId: id,
          amount,
          paymentMethod,
          referenceNo: referenceNo.trim(),
          note: paymentNote.trim(),
        },
      });
      const result = res?.data;
      if (!result?.success) {
        showToast(result?.message || "Failed to record payment", "error");
        return;
      }
      showToast(result.message || "Payment recorded", "success");
      setPaymentAmount("");
      setReferenceNo("");
      setPaymentNote("");
      setPaymentModalOpen(false);
      fetchPayments(false, null);
    } catch (error) {
      showToast(error?.message || "Failed to record payment", "error");
    } finally {
      setRecordingPayment(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center p-6">
        <LoaderCircle size={28} className="animate-spin text-primary" />
      </div>
    );
  }

  if (!vendor) {
    return (
      <div className="p-6">
        <button
          type="button"
          onClick={() => navigate("/vendors")}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft size={16} />
          Back to Vendors
        </button>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-base font-semibold text-slate-800">
            Vendor not found
          </p>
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
            onClick={() => navigate("/vendors")}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                {vendor.name}
              </h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                  vendor.isActive
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
                    : "bg-slate-100 text-slate-600 ring-slate-300/60"
                }`}
              >
                {vendor.isActive ? (
                  <CheckCircle2 size={12} />
                ) : (
                  <XCircle size={12} />
                )}
                {vendor.isActive ? "Active" : "Inactive"}
              </span>
            </div>
            {vendor.companyName && (
              <p className="text-sm text-slate-500">{vendor.companyName}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Pencil size={15} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => setPaymentModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-primary/90"
          >
            <CreditCard size={15} />
            Record Payment
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Opening Balance</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatCurrency(vendor.openingBalance)}
          </p>
        </div>
        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Total Purchases</p>
          <p className="mt-2 text-2xl font-bold text-blue-600">
            {formatCurrency(vendor.totalPurchases)}
          </p>
        </div>
        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Total Paid</p>
          <p className="mt-2 text-2xl font-bold text-emerald-600">
            {formatCurrency(vendor.totalPaid)}
          </p>
        </div>
        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500">Balance Due</p>
          <p
            className={`mt-2 text-2xl font-bold ${
              Number(vendor.balanceDue || 0) > 0
                ? "text-rose-600"
                : "text-emerald-600"
            }`}
          >
            {formatCurrency(vendor.balanceDue)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Building2 size={18} className="text-primary" />
            Vendor Information
          </h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-start gap-2.5">
              <Phone size={15} className="mt-0.5 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-400">Phone</dt>
                <dd className="font-medium text-slate-800">
                  {vendor.phone || "—"}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Mail size={15} className="mt-0.5 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-400">Email</dt>
                <dd className="font-medium text-slate-800">
                  {vendor.email || "—"}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin size={15} className="mt-0.5 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-400">Address</dt>
                <dd className="font-medium text-slate-800">
                  {[
                    vendor.address,
                    [vendor.postalCode, vendor.city].filter(Boolean).join(" "),
                    vendor.country,
                  ]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <FileText size={15} className="mt-0.5 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-400">VAT / Tax ID</dt>
                <dd className="font-medium text-slate-800">
                  {vendor.taxId || "—"}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Wallet size={15} className="mt-0.5 shrink-0 text-slate-400" />
              <div>
                <dt className="text-xs text-slate-400">Payment Terms</dt>
                <dd className="font-medium text-slate-800">
                  {vendor.paymentTerms || "—"}
                </dd>
              </div>
            </div>
            {vendor.notes && (
              <div className="border-t border-slate-100 pt-3">
                <dt className="text-xs text-slate-400">Notes</dt>
                <dd className="mt-1 text-slate-700">{vendor.notes}</dd>
              </div>
            )}
          </dl>
        </div>

        <div className="rounded-2xl border border-tertiary/40 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <button
              type="button"
              onClick={() => setActiveTab("payments")}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === "payments"
                  ? "bg-primary text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Payment History ({payments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("bills")}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                activeTab === "bills"
                  ? "bg-primary text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              Purchase Bills ({bills.length})
            </button>
          </div>

          {activeTab === "payments" ? (
            payments.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                No payments recorded for this vendor yet.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                      <th className="pb-2.5 pr-4">Date</th>
                      <th className="pb-2.5 pr-4">Method</th>
                      <th className="pb-2.5 pr-4">Reference</th>
                      <th className="pb-2.5 pr-4">Note</th>
                      <th className="pb-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          {formatDateTime(p.createdAt)}
                        </td>
                        <td className="py-3 pr-4 font-medium text-slate-800">
                          {p.paymentMethod || "—"}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          {p.referenceNo || "—"}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-500">
                          {p.note || "—"}
                        </td>
                        <td className="py-3 text-right font-semibold text-emerald-600">
                          {formatCurrency(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {paymentsHasMore && (
                  <div className="mt-4 flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMorePayments}
                      onClick={() => fetchPayments(true, paymentsLastDoc)}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {loadingMorePayments && (
                        <LoaderCircle size={14} className="animate-spin" />
                      )}
                      {loadingMorePayments ? "Loading..." : "Load More Payments"}
                    </button>
                  </div>
                )}
              </div>
            )
          ) : bills.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center text-sm text-slate-500">
              <ReceiptText size={28} className="mb-2 text-slate-300" />
              No purchase bills linked to this vendor yet.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                    <th className="pb-2.5 pr-4">Bill No</th>
                    <th className="pb-2.5 pr-4">Date</th>
                    <th className="pb-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bills.map((bill) => (
                    <tr key={bill.id}>
                      <td className="py-3 pr-4 font-medium text-slate-800">
                        {bill.billNo || bill.id}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {formatDateTime(bill.billDate || bill.createdAt)}
                      </td>
                      <td className="py-3 text-right font-semibold text-slate-900">
                        {formatCurrency(bill.totalAmount || bill.grandTotal || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {billsHasMore && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreBills}
                    onClick={() => fetchBills(true, billsLastDoc)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    {loadingMoreBills && (
                      <LoaderCircle size={14} className="animate-spin" />
                    )}
                    {loadingMoreBills ? "Loading..." : "Load More Bills"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <VendorFormModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        vendor={vendor}
      />

      {paymentModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm"
          onClick={() => !recordingPayment && setPaymentModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-slate-900">
                Record Vendor Payment
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Amount (EUR) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Debit Card">Debit Card</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="Transaction / invoice reference"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Note
                </label>
                <textarea
                  rows={2}
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Optional payment note"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={recordingPayment}
                  onClick={() => setPaymentModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recordingPayment}
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
                >
                  {recordingPayment && (
                    <LoaderCircle size={15} className="animate-spin" />
                  )}
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
