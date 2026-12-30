/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
    User,
    Phone,
    Calendar,
    Clock,
    MapPin,
    ShoppingBag,
    FileText,
    ArrowLeft,
    Mail,
    Truck,
    PackageCheck,
    Printer,
    Save,
    Loader2,
    Tag,
    Coins,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import StatusBadge from '../../Shared/ui/StatusBadge';
import { formatCurrency } from '../../Shared/utils/formatters';
import {
    DELIVERY_STEPS,
    PAYMENT_STATUS_OPTIONS,
    getDeliveryStepMeta,
    getNextDeliveryStep,
    getStatusKey,
} from './orderSteps';

const getOrderDateObj = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === 'function') return value.toDate();
    if (value?.seconds != null) return new Date(value.seconds * 1000);
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

const formatOrderDateTime = (value) => {
    const date = getOrderDateObj(value);
    if (!date) return { date: '—', time: '—' };
    return {
        date: date.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
        }),
        time: date.toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
        }),
    };
};

const formatDate = (value) => {
    const { date, time } = formatOrderDateTime(value);
    if (date === '—') return '—';
    return time && time !== '—' ? `${date}, ${time}` : date;
};

export default function ViewOrder() {
    const [activeTab, setActiveTab] = useState('Details');
    const location = useLocation();
    const navigate = useNavigate();
    const { id: paramOrderId } = useParams();
    const { showToast } = useToast();
    const confirm = useConfirm();

    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const updateOrderStatusCallable = useMemo(
        () => httpsCallable(functions, 'updateOrderStatus'),
        [functions]
    );

    const [order, setOrder] = useState(location.state?.order || null);
    const resolvedLookupId =
        order?.orderDocId ||
        order?.id ||
        location.state?.orderId ||
        paramOrderId ||
        '';
    const [loading, setLoading] = useState(!location.state?.order && !!resolvedLookupId);

    const [selectedStatus, setSelectedStatus] = useState(order?.status || 'new');
    const [selectedPaymentStatus, setSelectedPaymentStatus] = useState(order?.paymentStatus || 'Pending');
    const [payNowInput, setPayNowInput] = useState('');
    const [extraDiscountType, setExtraDiscountType] = useState(
        order?.extraDiscountType === 'percentage' ? 'percentage' : 'fixed'
    );
    const [extraDiscountInput, setExtraDiscountInput] = useState(
        order?.extraDiscountType === 'percentage' && order?.extraDiscountValue !== undefined
            ? String(order.extraDiscountValue)
            : order?.extraDiscount !== undefined && order?.extraDiscount !== null
                ? String(order.extraDiscount)
                : ''
    );
    const [adminNote, setAdminNote] = useState(order?.adminNote || '');
    const [updating, setUpdating] = useState(false);

    useEffect(() => {
        if (!order) return;
        const normalized = getStatusKey(order.status || 'new');
        const valid =
            DELIVERY_STEPS.some((s) => s.status === normalized) || normalized === 'cancelled'
                ? normalized
                : 'new';
        setSelectedStatus(valid);
        setSelectedPaymentStatus(order.paymentStatus || 'Pending');
        setPayNowInput('');
        const nextExtraType = order.extraDiscountType === 'percentage' ? 'percentage' : 'fixed';
        setExtraDiscountType(nextExtraType);
        setExtraDiscountInput(
            nextExtraType === 'percentage' && order.extraDiscountValue !== undefined
                ? String(order.extraDiscountValue)
                : order.extraDiscount !== undefined && order.extraDiscount !== null
                    ? String(order.extraDiscount)
                    : ''
        );
        setAdminNote(order.adminNote || '');
    }, [order]);

    useEffect(() => {
        if (order || !resolvedLookupId) return;
        let cancelled = false;
        setLoading(true);

        const loadOrder = async () => {
            try {
                const directSnap = await getDoc(doc(db, 'orders', resolvedLookupId));
                if (!cancelled && directSnap.exists()) {
                    setOrder({ id: directSnap.id, orderDocId: directSnap.id, ...directSnap.data() });
                    return;
                }
                const byOrderId = await getDocs(
                    query(collection(db, 'orders'), where('orderId', '==', resolvedLookupId), limit(1))
                );
                if (!cancelled && !byOrderId.empty) {
                    const matched = byOrderId.docs[0];
                    setOrder({ id: matched.id, orderDocId: matched.id, ...matched.data() });
                }
            } catch (err) {
                console.error('Failed to fetch order:', err);
                if (!cancelled) {
                    showToast('Failed to load order details.', 'error');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        loadOrder();
        return () => {
            cancelled = true;
        };
    }, [order, resolvedLookupId, showToast]);

    const handleSaveWorkflow = async (e) => {
        e.preventDefault();
        if (!order || updating) return;

        const targetDocId = order.orderDocId || order.id;
        if (!targetDocId) {
            showToast('Order document ID is missing.', 'error');
            return;
        }

        const isCancelling =
            String(order.status || '').toLowerCase() !== 'cancelled' &&
            selectedStatus === 'cancelled';

        if (isCancelling) {
            const ok = await confirm({
                title: 'Cancel Order & Restore Stock',
                message: `Mark order #${order.orderId || targetDocId} as Cancelled? Item quantities will be restored back to product inventory.`,
                confirmLabel: 'Cancel Order',
                variant: 'danger',
            });
            if (!ok) return;
        }

        setUpdating(true);
        try {
            const payload = {
                orderDocId: targetDocId,
                status: selectedStatus,
                paymentStatus: selectedPaymentStatus,
                note: adminNote.trim(),
            };
            const currentAlreadyPaid = Number(
                order.paidAmount ?? (String(order.paymentStatus || '').toLowerCase() === 'paid' ? totalAmount : 0)
            );
            const parsedPayNow = payNowInput === '' ? null : Number(payNowInput);
            if (parsedPayNow !== null && Number.isFinite(parsedPayNow) && parsedPayNow > 0) {
                payload.paidAmount = Number((currentAlreadyPaid + parsedPayNow).toFixed(2));
            }
            const parsedExtra = extraDiscountInput === '' ? null : Number(extraDiscountInput);
            if (parsedExtra !== null && Number.isFinite(parsedExtra) && parsedExtra >= 0) {
                payload.extraDiscount = parsedExtra;
                payload.extraDiscountType = extraDiscountType;
            } else if (extraDiscountInput === '' && Number(order.extraDiscount || 0) > 0) {
                payload.extraDiscount = 0;
                payload.extraDiscountType = extraDiscountType;
            }

            const res = await updateOrderStatusCallable(payload);
            if (!res.data?.success) {
                throw new Error(res.data?.message || 'Unable to update order.');
            }

            setOrder((prev) => ({
                ...prev,
                status: res.data.data?.status || selectedStatus,
                paymentStatus: res.data.data?.paymentStatus || selectedPaymentStatus,
                paidAmount: res.data.data?.paidAmount ?? prev?.paidAmount,
                promoDiscount: res.data.data?.promoDiscount ?? prev?.promoDiscount,
                extraDiscount: res.data.data?.extraDiscount ?? prev?.extraDiscount,
                extraDiscountType: res.data.data?.extraDiscountType ?? prev?.extraDiscountType,
                extraDiscountValue: res.data.data?.extraDiscountValue ?? prev?.extraDiscountValue,
                discount: res.data.data?.discount ?? prev?.discount,
                totalAmount: res.data.data?.totalAmount ?? prev?.totalAmount,
                total: res.data.data?.totalAmount ?? prev?.total,
                netProfit: res.data.data?.netProfit ?? prev?.netProfit,
                adminNote: adminNote.trim(),
                stockRestored: res.data.data?.stockRestored ?? prev?.stockRestored,
            }));
            setPayNowInput('');

            showToast(
                res.data.data?.stockRestored && isCancelling
                    ? 'Order cancelled and inventory stock restored.'
                    : 'Order status and payment details updated.',
                'success'
            );
        } catch (err) {
            console.error('Failed to update order status:', err);
            showToast(err.message || 'Failed to update order status.', 'error');
        } finally {
            setUpdating(false);
        }
    };

    const formattedDateTime = formatOrderDateTime(order?.orderDate || order?.createdAt);

    const orderNo = order?.orderId || order?.orderDocId || order?.id || '—';
    const customerName = order?.customerName || order?.deliveryAddress?.fullName || '—';
    const customerPhone = order?.customerPhone || order?.deliveryAddress?.phone || '—';
    const customerEmail = order?.customerEmail || '—';
    const status = order?.status || 'new';
    const paymentStatus = order?.paymentStatus || 'Pending';
    const deliveryType = order?.deliveryType || 'Standard Delivery';
    const notes = order?.notes || '';

    const addressParts = order?.deliveryAddress ? [
        order.deliveryAddress.addressLine,
        order.deliveryAddress.postalCode,
        order.deliveryAddress.city,
        order.deliveryAddress.state,
        order.deliveryAddress.country,
    ].filter(Boolean) : [];
    const formattedAddress = addressParts.length > 0 ? addressParts.join(', ') : '—';

    const items = Array.isArray(order?.items) ? order.items : [];
    const totalItems = Number(
        order?.totalItems ?? items.reduce((sum, it) => sum + Number(it.quantity || 1), 0),
    );
    const subtotal = Number(order?.subtotal ?? order?.grossSubtotal ?? 0);
    const tax = Number(order?.tax ?? order?.taxCollected ?? 0);
    const deliveryCharge = Number(order?.deliveryCharge ?? order?.shipping ?? 0);
    const discount = Number(order?.discount ?? 0);
    const extraDiscount = Number(order?.extraDiscount ?? 0);
    const promoDiscount = Number(
        order?.promoDiscount ?? Math.max(0, discount - extraDiscount)
    );
    const promoCode = order?.promoCode || order?.promoCodeDetails?.code || '';
    const promoDetails = order?.promoCodeDetails || null;
    const costOfGoods = order?.costOfGoods !== undefined && order?.costOfGoods !== null ? Number(order.costOfGoods) : null;
    const netProfit = order?.netProfit !== undefined && order?.netProfit !== null ? Number(order.netProfit) : null;
    const totalAmount = Number(order?.totalAmount ?? order?.total ?? (subtotal + deliveryCharge - discount));
    const alreadyPaid = Number(
        order?.paidAmount ?? (String(paymentStatus).toLowerCase() === 'paid' ? totalAmount : 0)
    );
    const remainingBalance = Math.max(0, Number((totalAmount - alreadyPaid).toFixed(2)));

    return (
        <div className="min-h-screen bg-slate-50/40 pb-12 pt-6 page-container">
            <div className="max-w-5xl mx-auto space-y-6">

                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
                    <div className="flex items-center gap-4">
                        <button
                            type="button"
                            onClick={() => navigate('/orders')}
                            className="p-2.5 bg-white border border-tertiary/60 rounded-xl text-secondary hover:bg-slate-50 hover:text-gray-900 transition-colors shadow-sm"
                            aria-label="Back to orders"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-2xl sm:text-3xl font-bold font-jakarta text-gray-900">
                                    Order #{orderNo}
                                </h1>
                                {order && <StatusBadge status={status} />}
                                {order && <StatusBadge status={paymentStatus} label={`Payment: ${paymentStatus}`} />}
                            </div>
                            <p className="text-xs text-gray-500 mt-1">
                                Placed on {formattedDateTime.date} at {formattedDateTime.time}
                            </p>
                        </div>
                    </div>

                    {order && (
                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-2 rounded-xl border border-tertiary/50 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 shadow-sm transition hover:bg-slate-50"
                        >
                            <Printer size={16} className="text-primary" />
                            Print Receipt
                        </button>
                    )}
                </div>

                {loading ? (
                    <div className="p-12 text-center text-gray-500 bg-white rounded-2xl border border-tertiary/40">
                        <p className="animate-pulse">Loading order details...</p>
                    </div>
                ) : !order ? (
                    <div className="p-12 text-center bg-white rounded-2xl border border-tertiary/40 space-y-3">
                        <p className="text-base font-bold text-gray-900">Order not found</p>
                        <p className="text-sm text-gray-500">
                            The requested order could not be loaded or may have been removed.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/orders')}
                            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-secondary"
                        >
                            Return to Orders
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Order Workflow Controls */}
                        <form
                            onSubmit={handleSaveWorkflow}
                            className="rounded-2xl border border-tertiary/40 bg-white p-5 sm:p-6 shadow-sm print:hidden"
                        >
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h2 className="font-jakarta text-base font-bold text-gray-900">
                                        Order Status & Payment Workflow
                                    </h2>
                                    <p className="text-xs text-gray-500">
                                        Advance to the next delivery step or cancel the order. Cancelling automatically restores inventory stock.
                                    </p>
                                </div>
                            </div>

                            {/* 5-Step Delivery Progress Bar */}
                            {(() => {
                                const currentKey = getStatusKey(status);
                                const currentStepMeta = getDeliveryStepMeta(currentKey);
                                const nextStepMeta = getNextDeliveryStep(currentKey);
                                const isAlreadyCancelled = currentKey === 'cancelled';

                                return (
                                    <div className="mb-5 space-y-3">
                                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                            {DELIVERY_STEPS.map((stepItem) => {
                                                const isCompleted =
                                                    currentStepMeta && stepItem.step < currentStepMeta.step;
                                                const isCurrent =
                                                    currentStepMeta && stepItem.step === currentStepMeta.step;
                                                const isNext =
                                                    nextStepMeta && stepItem.step === nextStepMeta.step;

                                                return (
                                                    <div
                                                        key={stepItem.step}
                                                        className={`rounded-xl border px-3 py-2 text-left transition ${isCurrent
                                                                ? 'border-primary bg-primary/10'
                                                                : isCompleted
                                                                    ? 'border-emerald-200 bg-emerald-50/70'
                                                                    : isNext
                                                                        ? 'border-dashed border-emerald-300 bg-white'
                                                                        : 'border-tertiary/40 bg-slate-50/60 opacity-60'
                                                            }`}
                                                    >
                                                        <div className="flex items-center gap-2">
                                                            <span
                                                                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${isCurrent
                                                                        ? 'bg-primary text-white'
                                                                        : isCompleted
                                                                            ? 'bg-emerald-600 text-white'
                                                                            : 'bg-white text-gray-600 border border-tertiary/50'
                                                                    }`}
                                                            >
                                                                {stepItem.step}
                                                            </span>
                                                            <span className="text-xs font-bold text-gray-900">
                                                                {stepItem.shortLabel}
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div>
                                            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                                Order Status Action
                                            </label>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    disabled={updating}
                                                    onClick={() => setSelectedStatus(currentKey || 'new')}
                                                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${selectedStatus === (currentKey || 'new')
                                                            ? 'border-primary bg-primary/10 text-gray-900 ring-2 ring-primary/20'
                                                            : 'border-tertiary/60 bg-white text-gray-700 hover:bg-slate-50'
                                                        }`}
                                                >
                                                    Keep: {currentStepMeta ? `Step ${currentStepMeta.step} · ${currentStepMeta.shortLabel}` : currentKey}
                                                </button>

                                                {nextStepMeta && (
                                                    <button
                                                        type="button"
                                                        disabled={updating}
                                                        onClick={() => setSelectedStatus(nextStepMeta.status)}
                                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${selectedStatus === nextStepMeta.status
                                                                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                                                                : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                                            }`}
                                                    >
                                                        Next: Step {nextStepMeta.step} · {nextStepMeta.shortLabel}
                                                    </button>
                                                )}

                                                {!isAlreadyCancelled && (
                                                    <button
                                                        type="button"
                                                        disabled={updating}
                                                        onClick={() => setSelectedStatus('cancelled')}
                                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${selectedStatus === 'cancelled'
                                                                ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                                                                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                                            }`}
                                                    >
                                                        Cancel Order
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="mb-4 grid grid-cols-3 gap-3 rounded-xl border border-tertiary/30 bg-slate-50 p-3">
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Order Total</p>
                                    <p className="text-sm font-bold text-gray-900">{formatCurrency(totalAmount)}</p>
                                </div>
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Already Paid</p>
                                    <p className="text-sm font-bold text-emerald-700">{formatCurrency(alreadyPaid)}</p>
                                </div>
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Balance Due</p>
                                    <p className={`text-sm font-bold ${remainingBalance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                        {formatCurrency(remainingBalance)}
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">

                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        Payment Status
                                    </label>
                                    <select
                                        value={selectedPaymentStatus}
                                        onChange={(e) => setSelectedPaymentStatus(e.target.value)}
                                        disabled={updating}
                                        className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                    >
                                        {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                                {opt}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                        <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                            Pay Now (€)
                                        </label>
                                        {remainingBalance > 0 && (
                                            <button
                                                type="button"
                                                disabled={updating}
                                                onClick={() => {
                                                    setPayNowInput(remainingBalance.toFixed(2));
                                                    setSelectedPaymentStatus('Paid');
                                                }}
                                                className="text-[11px] font-bold text-primary hover:text-secondary underline"
                                            >
                                                Fill Balance ({formatCurrency(remainingBalance)})
                                            </button>
                                        )}
                                    </div>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={payNowInput}
                                        onChange={(e) => setPayNowInput(e.target.value)}
                                        placeholder={remainingBalance > 0 ? remainingBalance.toFixed(2) : '0.00'}
                                        disabled={updating}
                                        className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                    />
                                    {payNowInput !== '' && Number.isFinite(Number(payNowInput)) && Number(payNowInput) > 0 && (
                                        <p className="mt-1 text-[11px] font-medium text-gray-500">
                                            New Total Paid: {formatCurrency(alreadyPaid + Number(payNowInput))} • Remaining: {formatCurrency(Math.max(0, totalAmount - (alreadyPaid + Number(payNowInput))))}
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        Extra / Special Discount ({extraDiscountType === 'percentage' ? '%' : '€'})
                                    </label>
                                    <div className="flex rounded-xl border border-tertiary/50 bg-slate-50 focus-within:border-primary focus-within:bg-white focus-within:ring-2 focus-within:ring-primary/10 overflow-hidden">
                                        <select
                                            value={extraDiscountType}
                                            onChange={(e) => setExtraDiscountType(e.target.value)}
                                            disabled={updating}
                                            aria-label="Extra discount type"
                                            className="bg-slate-100 border-r border-tertiary/40 px-2.5 py-2.5 text-xs font-bold text-gray-700 outline-none"
                                        >
                                            <option value="fixed">€</option>
                                            <option value="percentage">%</option>
                                        </select>
                                        <input
                                            type="number"
                                            min="0"
                                            max={extraDiscountType === 'percentage' ? '100' : undefined}
                                            step="0.01"
                                            value={extraDiscountInput}
                                            onChange={(e) => setExtraDiscountInput(e.target.value)}
                                            placeholder={extraDiscountType === 'percentage' ? '0' : '0.00'}
                                            disabled={updating}
                                            className="w-full bg-transparent px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none"
                                        />
                                    </div>
                                    {extraDiscountType === 'percentage' && Number(extraDiscountInput) > 0 && (
                                        <p className="mt-1 text-[11px] font-medium text-emerald-700">
                                            ≈ -{formatCurrency(Math.min(Math.max(0, subtotal + deliveryCharge - promoDiscount), (subtotal * Math.min(100, Number(extraDiscountInput))) / 100))} on {formatCurrency(subtotal)} subtotal
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        Admin Note
                                    </label>
                                    <input
                                        type="text"
                                        value={adminNote}
                                        onChange={(e) => setAdminNote(e.target.value)}
                                        placeholder="Internal dispatch or payment note..."
                                        disabled={updating}
                                        className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                    />
                                </div>
                            </div>

                            <div className="mt-4 flex justify-end">
                                <button
                                    type="submit"
                                    disabled={updating}
                                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:opacity-60"
                                >
                                    {updating ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                                    {updating ? 'Saving...' : 'Update Order'}
                                </button>
                            </div>
                        </form>

                        {/* Main Content Area */}
                        <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 overflow-hidden">
                            {/* Tabs */}
                            <div className="flex border-b border-tertiary/40 bg-slate-50/50 print:hidden">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('Details')}
                                    className={`flex items-center gap-2 px-6 py-4 text-sm font-semibold transition-all relative ${activeTab === 'Details'
                                        ? 'text-primary bg-white'
                                        : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                        }`}
                                >
                                    <FileText size={18} />
                                    Order Details
                                    {activeTab === 'Details' && (
                                        <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('Products')}
                                    className={`flex items-center gap-2 px-6 py-4 text-sm font-semibold transition-all relative ${activeTab === 'Products'
                                        ? 'text-primary bg-white'
                                        : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                        }`}
                                >
                                    <ShoppingBag size={18} />
                                    Product List ({items.length})
                                    {activeTab === 'Products' && (
                                        <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                                    )}
                                </button>
                            </div>

                            {/* Tab Content */}
                            <div className="p-6 sm:p-8">
                                {activeTab === 'Details' && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-fadeIn">
                                        <div className="space-y-6">
                                            <h3 className="text-lg font-bold text-gray-900 border-b border-tertiary/30 pb-2">Customer Information</h3>

                                            <div className="space-y-4">
                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0">
                                                        <User size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Customer Name</p>
                                                        <p className="text-base font-bold text-gray-900 mt-0.5">{customerName}</p>
                                                    </div>
                                                </div>

                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0">
                                                        <Phone size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Customer Mobile</p>
                                                        <p className="text-base font-bold text-gray-900 mt-0.5">{customerPhone}</p>
                                                    </div>
                                                </div>

                                                {customerEmail !== '—' && (
                                                    <div className="flex items-start gap-4">
                                                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0">
                                                            <Mail size={20} />
                                                        </div>
                                                        <div>
                                                            <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Customer Email</p>
                                                            <p className="text-base font-bold text-gray-900 mt-0.5">{customerEmail}</p>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-600 shrink-0">
                                                        <Truck size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Delivery Mode</p>
                                                        <p className="text-base font-bold text-gray-900 mt-0.5 capitalize">{deliveryType.replace('_', ' ')}</p>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="space-y-6">
                                            <h3 className="text-lg font-bold text-gray-900 border-b border-tertiary/30 pb-2">Delivery & Logistics</h3>

                                            <div className="space-y-4">
                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
                                                        <Calendar size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Date</p>
                                                        <p className="text-base font-bold text-gray-900 mt-0.5">{formattedDateTime.date}</p>
                                                    </div>
                                                </div>

                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
                                                        <Clock size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Time</p>
                                                        <p className="text-base font-bold text-gray-900 mt-0.5">{formattedDateTime.time}</p>
                                                    </div>
                                                </div>

                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-600 shrink-0">
                                                        <MapPin size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Delivery Address</p>
                                                        <p className="text-sm font-medium text-gray-800 mt-1 leading-relaxed">
                                                            {formattedAddress}
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="flex items-start gap-4">
                                                    <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center text-amber-600 shrink-0">
                                                        <PackageCheck size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Current Status</p>
                                                        <div className="mt-1">
                                                            <StatusBadge status={status} />
                                                        </div>
                                                    </div>
                                                </div>

                                                {notes && (
                                                    <div className="p-3 bg-slate-50 rounded-xl border border-tertiary/30 text-xs text-gray-600">
                                                        <span className="font-bold text-gray-800 block mb-0.5">Order Notes:</span>
                                                        {notes}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="md:col-span-2 pt-2">
                                            <h3 className="text-lg font-bold text-gray-900 border-b border-tertiary/30 pb-2 mb-4">Promo & Order Summary</h3>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                                <div className="p-4 bg-slate-50 rounded-xl border border-tertiary/30 flex items-start gap-3">
                                                    <div className="w-9 h-9 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600 shrink-0">
                                                        <Tag size={18} />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Promo & Special Discount</p>
                                                        {promoCode || extraDiscount > 0 ? (
                                                            <>
                                                                {promoCode && (
                                                                    <>
                                                                        <p className="text-sm font-bold text-gray-900 mt-0.5 break-all">{promoCode}</p>
                                                                        {promoDetails?.name && (
                                                                            <p className="text-xs text-gray-500 truncate">{promoDetails.name}</p>
                                                                        )}
                                                                        <p className="text-xs font-semibold text-emerald-600 mt-0.5">
                                                                            Promo: -{formatCurrency(promoDiscount)}
                                                                            {promoDetails?.discountType === 'percentage' && promoDetails?.discountValue ? ` (${promoDetails.discountValue}% off)` : ''}
                                                                        </p>
                                                                    </>
                                                                )}
                                                                {extraDiscount > 0 && (
                                                                    <p className="text-xs font-semibold text-emerald-700 mt-0.5">
                                                                        Special Discount: -{formatCurrency(extraDiscount)}
                                                                        {order?.extraDiscountType === 'percentage' && order?.extraDiscountValue > 0 ? ` (${order.extraDiscountValue}%)` : ''}
                                                                    </p>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <p className="text-sm font-medium text-gray-400 mt-0.5">None</p>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="p-4 bg-slate-50 rounded-xl border border-tertiary/30 flex items-start gap-3">
                                                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                                                        <ShoppingBag size={18} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Items & Total</p>
                                                        <p className="text-sm font-bold text-gray-900 mt-0.5">{totalItems} {totalItems === 1 ? 'unit' : 'units'} ({items.length} {items.length === 1 ? 'item' : 'items'})</p>
                                                        <p className="text-xs font-semibold text-primary mt-0.5">Total: {formatCurrency(totalAmount)}</p>
                                                    </div>
                                                </div>

                                                <div className="p-4 bg-slate-50 rounded-xl border border-tertiary/30 flex items-start gap-3">
                                                    <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-600 shrink-0">
                                                        <FileText size={18} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Included Tax & Payment</p>
                                                        <p className="text-sm font-bold text-gray-900 mt-0.5">{formatCurrency(tax)}</p>
                                                        <p className="text-xs text-gray-500 mt-0.5">{order?.paymentMethod || 'Cash on Delivery'} • {paymentStatus}</p>
                                                    </div>
                                                </div>

                                                {(costOfGoods !== null || netProfit !== null) && (
                                                    <div className="p-4 bg-slate-50 rounded-xl border border-tertiary/30 flex items-start gap-3">
                                                        <div className="w-9 h-9 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-600 shrink-0">
                                                            <Coins size={18} />
                                                        </div>
                                                        <div>
                                                            <p className="text-xs font-semibold text-secondary/70 uppercase tracking-wider">Financials</p>
                                                            {costOfGoods !== null && (
                                                                <p className="text-xs text-gray-600 mt-0.5">COGS: <span className="font-bold text-gray-900">{formatCurrency(costOfGoods)}</span></p>
                                                            )}
                                                            {netProfit !== null && (
                                                                <p className="text-xs text-gray-600 mt-0.5">Net Profit: <span className="font-bold text-emerald-700">{formatCurrency(netProfit)}</span></p>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'Products' && (
                                    <div className="space-y-8 animate-fadeIn">
                                        <div className="border border-tertiary/40 rounded-xl overflow-hidden">
                                            <table className="w-full text-left border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50 border-b border-tertiary/40 text-xs font-semibold text-secondary uppercase tracking-wider">
                                                        <th className="px-6 py-4">Product Name</th>
                                                        <th className="px-6 py-4 text-center">Qty</th>
                                                        <th className="px-6 py-4 text-right">Price</th>
                                                        <th className="px-6 py-4 text-right">Subtotal</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-tertiary/30">
                                                    {items.length === 0 ? (
                                                        <tr>
                                                            <td colSpan="4" className="px-6 py-8 text-center text-gray-400">
                                                                No products found on this order.
                                                            </td>
                                                        </tr>
                                                    ) : (
                                                        items.map((product, index) => (
                                                            <tr key={product.productId || product.id || index} className="hover:bg-slate-50/50 transition-colors">
                                                                <td className="px-6 py-4 text-sm font-bold text-gray-900">
                                                                    {product.productName || product.name || 'Unnamed Product'}
                                                                    {(product.sku || product.productSKU || product.unit || product.schemeId || Number(product.tax || 0) > 0) && (
                                                                        <span className="block text-[11px] text-gray-400 font-normal mt-0.5">
                                                                            {[
                                                                                (product.sku || product.productSKU) && `SKU: ${product.sku || product.productSKU}`,
                                                                                product.unit && `Unit: ${product.unit}`,
                                                                                Number(product.tax || 0) > 0 && `Incl. Tax (${product.taxPercentage || 0}%): ${formatCurrency(product.tax)}`,
                                                                                product.schemeId && `Scheme: ${product.schemeId}`,
                                                                            ].filter(Boolean).join(' • ')}
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="px-6 py-4 text-sm font-semibold text-gray-900 text-center">
                                                                    {product.quantity || 1}
                                                                </td>
                                                                <td className="px-6 py-4 text-sm font-medium text-secondary/80 text-right">
                                                                    {formatCurrency(product.price || 0)}
                                                                </td>
                                                                <td className="px-6 py-4 text-sm font-bold text-gray-900 text-right">
                                                                    {formatCurrency(product.total || ((product.price || 0) * (product.quantity || 1)) || 0)}
                                                                </td>
                                                            </tr>
                                                        ))
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div className="bg-slate-50 rounded-xl p-6 border border-tertiary/30 ml-auto w-full md:w-[400px]">
                                            <h3 className="text-lg font-bold text-gray-900 mb-4 border-b border-tertiary/30 pb-3">Payment Summary</h3>

                                            <div className="space-y-3 mb-6">
                                                <div className="flex justify-between text-sm">
                                                    <span className="font-medium text-secondary/80">Subtotal</span>
                                                    <span className="font-bold text-gray-900">{formatCurrency(subtotal)}</span>
                                                </div>
                                                {tax > 0 && (
                                                    <div className="flex justify-between text-sm">
                                                        <span className="font-medium text-secondary/80">Included Tax</span>
                                                        <span className="font-bold text-gray-900">{formatCurrency(tax)}</span>
                                                    </div>
                                                )}
                                                <div className="flex justify-between text-sm">
                                                    <span className="font-medium text-secondary/80">Delivery / Shipping</span>
                                                    <span className="font-bold text-gray-900">{formatCurrency(deliveryCharge)}</span>
                                                </div>
                                                {promoDiscount > 0 && (
                                                    <div className="flex justify-between text-sm text-emerald-600">
                                                        <span className="font-medium">
                                                            Promo Discount{promoCode ? ` (${promoCode})` : ''}
                                                        </span>
                                                        <span className="font-bold">-{formatCurrency(promoDiscount)}</span>
                                                    </div>
                                                )}
                                                {extraDiscount > 0 && (
                                                    <div className="flex justify-between text-sm text-emerald-700">
                                                        <span className="font-medium">
                                                            Extra / Special Discount
                                                            {order?.extraDiscountType === 'percentage' && order?.extraDiscountValue > 0 ? ` (${order.extraDiscountValue}%)` : ''}
                                                        </span>
                                                        <span className="font-bold">-{formatCurrency(extraDiscount)}</span>
                                                    </div>
                                                )}
                                                {Number(order?.coinDiscountAmount || 0) > 0 && (
                                                    <div className="flex justify-between text-sm text-amber-700">
                                                        <span className="font-medium">
                                                            Super Coins Redeemed ({Number(order?.coinsRedeemed || 0)} coins)
                                                        </span>
                                                        <span className="font-bold">-{formatCurrency(Number(order.coinDiscountAmount))}</span>
                                                    </div>
                                                )}
                                                {Number(order?.coinsEarned || 0) > 0 && (
                                                    <div className="flex justify-between text-sm text-emerald-700">
                                                        <span className="font-medium">Super Coins Earned</span>
                                                        <span className="font-bold">+{Number(order.coinsEarned)} coins</span>
                                                    </div>
                                                )}
                                                <div className="pt-3 mt-3 border-t border-tertiary/30 flex justify-between">
                                                    <span className="font-bold text-base text-gray-900">Total Amount (incl. tax)</span>
                                                    <span className="font-bold text-xl text-primary">{formatCurrency(totalAmount)}</span>
                                                </div>
                                            </div>

                                            <div className="p-3 bg-white rounded-xl border border-tertiary/30 space-y-1 text-xs">
                                                <div className="flex justify-between">
                                                    <span className="text-gray-500">Payment Method:</span>
                                                    <span className="font-bold text-gray-800">{order?.paymentMethod || 'Cash on Delivery'}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-gray-500">Payment Status:</span>
                                                    <span className="font-bold text-gray-800">{paymentStatus}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-gray-500">Paid Amount:</span>
                                                    <span className="font-bold text-emerald-700">{formatCurrency(alreadyPaid)}</span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-gray-500">Balance Due:</span>
                                                    <span className={`font-bold ${remainingBalance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                                        {formatCurrency(remainingBalance)}
                                                    </span>
                                                </div>
                                                {order?.paymentGateway === 'stripe' && (
                                                    <>
                                                        {order?.paymentChannel && (
                                                            <div className="flex justify-between">
                                                                <span className="text-gray-500">Payment Channel:</span>
                                                                <span className="font-semibold text-gray-800 capitalize">{order.paymentChannel} ({order.paymentGateway})</span>
                                                            </div>
                                                        )}
                                                        {(order?.gatewayPaymentId || order?.paymentTransactionId) && (
                                                            <div className="flex justify-between gap-2">
                                                                <span className="text-gray-500 shrink-0">Transaction ID:</span>
                                                                <span className="font-mono text-[11px] text-gray-700 break-all text-right">
                                                                    {order.gatewayPaymentId || order.paymentTransactionId}
                                                                </span>
                                                            </div>
                                                        )}
                                                        {order?.paidAt && (
                                                            <div className="flex justify-between">
                                                                <span className="text-gray-500">Paid At:</span>
                                                                <span className="font-medium text-gray-700">{formatDate(order.paidAt)}</span>
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
