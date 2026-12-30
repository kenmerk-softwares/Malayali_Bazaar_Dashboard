/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ArrowRight,
    CheckCircle2,
    Download,
    Eye,
    Loader2,
    Printer,
    RefreshCw,
    SlidersHorizontal,
    X,
    XCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
    collection,
    getCountFromServer,
    getDocs,
    limit,
    orderBy,
    query,
    startAfter,
    Timestamp,
    where,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import CommonTable from '../../Shared/Pages/CommonTable';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import { escapeHtml, formatCurrency } from '../../Shared/utils/formatters';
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

const formatOrderDate = (value) => {
    const date = getOrderDateObj(value);
    if (!date) return '—';
    return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

const getStatusBadgeClass = (status) => {
    const stepMeta = getDeliveryStepMeta(status);
    if (stepMeta) return stepMeta.badgeClass;
    const key = getStatusKey(status);
    if (key === 'cancelled') {
        return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-gray-50 text-gray-700 border-gray-200';
};

const getPaymentStatusClass = (status) => {
    const s = String(status || '').toLowerCase().trim();
    if (s === 'paid' || s === 'success' || s === 'completed') {
        return 'text-emerald-600';
    }
    if (s === 'pending' || s === 'partial') {
        return 'text-amber-600';
    }
    if (s === 'failed' || s === 'cancelled') {
        return 'text-rose-600';
    }
    return 'text-gray-600';
};

const formatDeliveryTypeLabel = (value) => {
    const raw = String(value || 'normal').trim().toLowerCase();
    if (raw === 'monthly_van') return 'Monthly Van';
    if (raw === 'courier') return 'Courier';
    if (raw === 'normal' || raw === 'standard') return 'Normal';
    return value || 'Standard';
};

const buildOrderFilterConstraints = ({
    status,
    deliveryType,
    paymentStatus,
    startDate,
    endDate,
}) => {
    const constraints = [];

    if (status && status !== 'All') {
        constraints.push(where('status', '==', status));
    }

    if (deliveryType && deliveryType !== 'All') {
        constraints.push(where('deliveryType', '==', deliveryType));
    }

    if (paymentStatus && paymentStatus !== 'All') {
        constraints.push(where('paymentStatus', '==', paymentStatus));
    }

    if (startDate) {
        const start = new Date(`${startDate}T00:00:00`);
        if (!Number.isNaN(start.getTime())) {
            constraints.push(where('createdAt', '>=', Timestamp.fromDate(start)));
        }
    }

    if (endDate) {
        const end = new Date(`${endDate}T23:59:59.999`);
        if (!Number.isNaN(end.getTime())) {
            constraints.push(where('createdAt', '<=', Timestamp.fromDate(end)));
        }
    }

    return constraints;
};

const ORDER_PAGE_SIZE = 50;

export default function Orders() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [lastDoc, setLastDoc] = useState(null);
    const [activeTab, setActiveTab] = useState('All');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [deliveryTypeFilter, setDeliveryTypeFilter] = useState('All');
    const [paymentStatusFilter, setPaymentStatusFilter] = useState('All');
    const [refreshKey, setRefreshKey] = useState(0);
    const [tabCounts, setTabCounts] = useState({
        All: 0,
        new: 0,
        processing: 0,
        dispatch: 0,
        outfordelivery: 0,
        delivered: 0,
        cancelled: 0,
    });

    // Status update state
    const [updatingOrderId, setUpdatingOrderId] = useState(null);
    const [selectedOrderIds, setSelectedOrderIds] = useState([]);
    const [bulkUpdating, setBulkUpdating] = useState(false);

    // Modal state for step + criteria update
    const [modalOrder, setModalOrder] = useState(null);
    const [modalStatus, setModalStatus] = useState('new');
    const [modalPaymentStatus, setModalPaymentStatus] = useState('Pending');
    const [modalPaidAmount, setModalPaidAmount] = useState('');
    const [modalNote, setModalNote] = useState('');
    const [modalSaving, setModalSaving] = useState(false);

    const navigate = useNavigate();
    const { showToast } = useToast();
    const confirm = useConfirm();

    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const updateOrderStatusCallable = useMemo(
        () => httpsCallable(functions, 'updateOrderStatus'),
        [functions]
    );

    const mapOrderDocs = useCallback((snapshot) => {
        const list = snapshot.docs.map((docSnap) => ({
            id: docSnap.id,
            orderDocId: docSnap.id,
            ...docSnap.data(),
        }));

        list.sort((a, b) => {
            const dateA = getOrderDateObj(a.createdAt || a.orderDate)?.getTime() || 0;
            const dateB = getOrderDateObj(b.createdAt || b.orderDate)?.getTime() || 0;
            return dateB - dateA;
        });

        return list;
    }, []);

    const fetchOrders = useCallback(
        async (append = false, cursor = null) => {
            if (append) {
                setLoadingMore(true);
            } else {
                setLoading(true);
            }

            const filterConstraints = buildOrderFilterConstraints({
                status: activeTab,
                deliveryType: deliveryTypeFilter,
                paymentStatus: paymentStatusFilter,
                startDate,
                endDate,
            });

            try {
                const primaryConstraints = [
                    ...filterConstraints,
                    orderBy('createdAt', 'desc'),
                ];
                if (append && cursor) {
                    primaryConstraints.push(startAfter(cursor));
                }
                primaryConstraints.push(limit(ORDER_PAGE_SIZE));

                let snapshot;
                try {
                    snapshot = await getDocs(
                        query(collection(db, 'orders'), ...primaryConstraints)
                    );
                } catch (err) {
                    if (err?.code !== 'failed-precondition') {
                        throw err;
                    }
                    console.warn('Orders direct query failed (likely missing composite index), falling back:', err);
                    const fallbackConstraints = activeTab !== 'All'
                        ? [where('status', '==', activeTab)]
                        : [];
                    if (append && cursor) {
                        fallbackConstraints.push(startAfter(cursor));
                    }
                    fallbackConstraints.push(limit(ORDER_PAGE_SIZE));
                    snapshot = await getDocs(
                        query(collection(db, 'orders'), ...fallbackConstraints)
                    );
                }

                const list = mapOrderDocs(snapshot);
                setOrders((prev) => (append ? [...prev, ...list] : list));
                setLastDoc(
                    snapshot.docs.length > 0
                        ? snapshot.docs[snapshot.docs.length - 1]
                        : null
                );
                setHasMore(snapshot.docs.length === ORDER_PAGE_SIZE);
            } catch (error) {
                console.error('Failed to load orders:', error);
                showToast(error?.message || 'Failed to load orders.', 'error');
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        },
        [
            activeTab,
            deliveryTypeFilter,
            paymentStatusFilter,
            startDate,
            endDate,
            mapOrderDocs,
            showToast,
        ]
    );

    useEffect(() => {
        fetchOrders(false, null);
    }, [fetchOrders, refreshKey]);

    useEffect(() => {
        let isMounted = true;
        const tabKeys = ['All', ...DELIVERY_STEPS.map((step) => step.status), 'cancelled'];

        const fetchTabCounts = async () => {
            try {
                const results = await Promise.all(
                    tabKeys.map(async (tabKey) => {
                        const constraints = buildOrderFilterConstraints({
                            status: tabKey,
                            deliveryType: deliveryTypeFilter,
                            paymentStatus: paymentStatusFilter,
                            startDate,
                            endDate,
                        });
                        const countSnap = await getCountFromServer(
                            query(collection(db, 'orders'), ...constraints)
                        );
                        return [tabKey, countSnap.data().count];
                    })
                );
                if (!isMounted) return;
                setTabCounts(Object.fromEntries(results));
            } catch (err) {
                console.warn('Failed to fetch order tab counts via getCountFromServer:', err);
            }
        };

        fetchTabCounts();
        return () => {
            isMounted = false;
        };
    }, [deliveryTypeFilter, paymentStatusFilter, startDate, endDate, refreshKey]);

    const tabs = [
        ...DELIVERY_STEPS.map((stepItem) => ({
            id: stepItem.status,
            step: stepItem.step,
            label: stepItem.label,
            count: tabCounts[stepItem.status] || 0,
        })),
        { id: 'cancelled', step: null, label: 'Cancelled', count: tabCounts.cancelled },
        { id: 'All', step: null, label: 'All', count: tabCounts.All },
    ];

    const filteredOrders = useMemo(() => {
        return orders.filter((order) => {
            // Tab status filter
            if (activeTab !== 'All') {
                const statusKey = getStatusKey(order.status);
                if (statusKey !== activeTab) return false;
            }

            // Delivery type filter
            if (deliveryTypeFilter !== 'All') {
                const rawType = String(order.deliveryType || 'normal').trim().toLowerCase();
                if (rawType !== deliveryTypeFilter) return false;
            }

            // Payment status filter
            if (paymentStatusFilter !== 'All') {
                const rawPay = String(order.paymentStatus || 'Pending').trim().toLowerCase();
                if (rawPay !== paymentStatusFilter.toLowerCase()) return false;
            }

            // Date range filter
            if (startDate || endDate) {
                const d = getOrderDateObj(order.orderDate || order.createdAt);
                if (!d) return false;
                if (startDate) {
                    const start = new Date(`${startDate}T00:00:00`);
                    if (d < start) return false;
                }
                if (endDate) {
                    const end = new Date(`${endDate}T23:59:59`);
                    if (d > end) return false;
                }
            }

            return true;
        });
    }, [orders, activeTab, deliveryTypeFilter, paymentStatusFilter, startDate, endDate]);

    // Keep selection synced with visible filtered orders
    const visibleOrderIdSet = useMemo(
        () => new Set(filteredOrders.map((o) => o.orderDocId || o.id)),
        [filteredOrders]
    );
    const activeSelectedIds = useMemo(
        () => selectedOrderIds.filter((id) => visibleOrderIdSet.has(id)),
        [selectedOrderIds, visibleOrderIdSet]
    );

    const bulkSelectionSummary = useMemo(() => {
        if (!activeSelectedIds.length) {
            return {
                selectedOrders: [],
                advanceableOrders: [],
                commonNextStep: null,
                canCancelAny: false,
            };
        }
        const idSet = new Set(activeSelectedIds);
        const selectedOrders = filteredOrders.filter((o) => idSet.has(o.orderDocId || o.id));
        const advanceableOrders = selectedOrders.filter((o) => Boolean(getNextDeliveryStep(o.status)));
        const nextSteps = new Set(
            advanceableOrders.map((o) => getNextDeliveryStep(o.status)?.status).filter(Boolean)
        );
        const commonNextStep =
            nextSteps.size === 1
                ? getDeliveryStepMeta(Array.from(nextSteps)[0])
                : null;
        const canCancelAny = selectedOrders.some(
            (o) => getStatusKey(o.status) !== 'cancelled'
        );

        return {
            selectedOrders,
            advanceableOrders,
            commonNextStep,
            canCancelAny,
        };
    }, [activeSelectedIds, filteredOrders]);

    const handleTabChange = (tabId) => {
        setActiveTab(tabId);
        setSelectedOrderIds([]);
    };

    const handleClearFilters = () => {
        setActiveTab('All');
        setDeliveryTypeFilter('All');
        setPaymentStatusFilter('All');
        setStartDate('');
        setEndDate('');
        setSelectedOrderIds([]);
    };

    const handleQuickStepUpdate = async (order, targetStatus) => {
        const targetDocId = order.orderDocId || order.id;
        if (!targetDocId || updatingOrderId) return;

        const targetStep = getDeliveryStepMeta(targetStatus);
        const isCancelling =
            getStatusKey(order.status) !== 'cancelled' && targetStatus === 'cancelled';

        if (isCancelling) {
            const ok = await confirm({
                title: 'Cancel Order & Restore Stock',
                message: `Mark order #${order.orderId || targetDocId} as Cancelled? Item quantities will be restored back to product inventory.`,
                confirmLabel: 'Cancel Order',
                variant: 'danger',
            });
            if (!ok) return;
        }

        setUpdatingOrderId(targetDocId);
        try {
            const res = await updateOrderStatusCallable({
                orderDocId: targetDocId,
                status: targetStatus,
            });
            if (!res.data?.success) {
                throw new Error(res.data?.message || 'Unable to update order status.');
            }
            const label = targetStep
                ? `Step ${targetStep.step}: ${targetStep.label}`
                : targetStatus;
            showToast(`Order #${order.orderId || targetDocId} moved to ${label}.`, 'success');
            setRefreshKey((k) => k + 1);
        } catch (err) {
            console.error('Failed to update order status:', err);
            showToast(err.message || 'Failed to update order status.', 'error');
        } finally {
            setUpdatingOrderId(null);
        }
    };

    const openStatusModal = (order) => {
        const normalizedStatus = getStatusKey(order.status);
        const validStatus =
            DELIVERY_STEPS.some((s) => s.status === normalizedStatus) || normalizedStatus === 'cancelled'
                ? normalizedStatus
                : 'new';

        setModalOrder(order);
        setModalStatus(validStatus);
        setModalPaymentStatus(order.paymentStatus || 'Pending');
        setModalPaidAmount(
            order.paidAmount !== undefined && order.paidAmount !== null
                ? String(order.paidAmount)
                : ''
        );
        setModalNote(order.adminNote || '');
    };

    const closeStatusModal = () => {
        if (modalSaving) return;
        setModalOrder(null);
    };

    const handleModalSubmit = async (e) => {
        e.preventDefault();
        if (!modalOrder || modalSaving) return;

        const targetDocId = modalOrder.orderDocId || modalOrder.id;
        if (!targetDocId) {
            showToast('Order document ID is missing.', 'error');
            return;
        }

        const isCancelling =
            getStatusKey(modalOrder.status) !== 'cancelled' && modalStatus === 'cancelled';

        if (isCancelling) {
            const ok = await confirm({
                title: 'Cancel Order & Restore Stock',
                message: `Mark order #${modalOrder.orderId || targetDocId} as Cancelled? Item quantities will be restored back to product inventory.`,
                confirmLabel: 'Cancel Order',
                variant: 'danger',
            });
            if (!ok) return;
        }

        setModalSaving(true);
        try {
            const payload = {
                orderDocId: targetDocId,
                status: modalStatus,
                paymentStatus: modalPaymentStatus,
                note: modalNote.trim(),
            };
            if (modalPaidAmount !== '' && Number.isFinite(Number(modalPaidAmount))) {
                payload.paidAmount = Number(modalPaidAmount);
            }

            const res = await updateOrderStatusCallable(payload);
            if (!res.data?.success) {
                throw new Error(res.data?.message || 'Unable to update order.');
            }

            const stepMeta = getDeliveryStepMeta(modalStatus);
            const statusText = stepMeta
                ? `Step ${stepMeta.step} (${stepMeta.label})`
                : modalStatus;

            showToast(
                res.data.data?.stockRestored && isCancelling
                    ? 'Order cancelled and inventory stock restored.'
                    : `Order #${modalOrder.orderId || targetDocId} updated to ${statusText}.`,
                'success'
            );
            setModalOrder(null);
            setRefreshKey((k) => k + 1);
        } catch (err) {
            console.error('Failed to update order status:', err);
            showToast(err.message || 'Failed to update order status.', 'error');
        } finally {
            setModalSaving(false);
        }
    };

    const handleToggleSelectOrder = (orderId) => {
        setSelectedOrderIds((prev) =>
            prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
        );
    };

    const handleToggleSelectAllVisible = () => {
        const visibleIds = filteredOrders.map((o) => o.orderDocId || o.id).filter(Boolean);
        const allSelected =
            visibleIds.length > 0 && visibleIds.every((id) => activeSelectedIds.includes(id));

        if (allSelected) {
            setSelectedOrderIds([]);
        } else {
            setSelectedOrderIds(visibleIds);
        }
    };

    const handleBulkAdvanceNextStep = async () => {
        const { advanceableOrders, commonNextStep } = bulkSelectionSummary;
        if (!advanceableOrders.length || bulkUpdating) return;

        setBulkUpdating(true);
        let successCount = 0;
        let failCount = 0;

        for (const order of advanceableOrders) {
            const docId = order.orderDocId || order.id;
            const nextStep = getNextDeliveryStep(order.status);
            if (!docId || !nextStep) continue;
            try {
                const res = await updateOrderStatusCallable({
                    orderDocId: docId,
                    status: nextStep.status,
                });
                if (res.data?.success) {
                    successCount += 1;
                } else {
                    failCount += 1;
                }
            } catch (err) {
                console.error(`Failed bulk advance for ${docId}:`, err);
                failCount += 1;
            }
        }

        setBulkUpdating(false);
        setSelectedOrderIds([]);

        const targetLabel = commonNextStep
            ? `Step ${commonNextStep.step}: ${commonNextStep.label}`
            : 'their next delivery step';

        if (successCount > 0 && failCount === 0) {
            showToast(`Moved ${successCount} order(s) to ${targetLabel}.`, 'success');
        } else if (successCount > 0) {
            showToast(`Updated ${successCount} order(s) to ${targetLabel}; ${failCount} failed.`, 'warning');
        } else {
            showToast('Failed to advance selected orders.', 'error');
        }
        if (successCount > 0) {
            setRefreshKey((k) => k + 1);
        }
    };

    const handleBulkCancel = async () => {
        const cancellableOrders = bulkSelectionSummary.selectedOrders.filter(
            (o) => getStatusKey(o.status) !== 'cancelled'
        );
        if (!cancellableOrders.length || bulkUpdating) return;

        const ok = await confirm({
            title: 'Cancel Selected Orders',
            message: `Cancel ${cancellableOrders.length} selected order(s)? Inventory stock will be restored for non-cancelled orders.`,
            confirmLabel: 'Cancel Orders',
            variant: 'danger',
        });
        if (!ok) return;

        setBulkUpdating(true);
        let successCount = 0;
        let failCount = 0;

        for (const order of cancellableOrders) {
            const docId = order.orderDocId || order.id;
            if (!docId) continue;
            try {
                const res = await updateOrderStatusCallable({
                    orderDocId: docId,
                    status: 'cancelled',
                });
                if (res.data?.success) {
                    successCount += 1;
                } else {
                    failCount += 1;
                }
            } catch (err) {
                console.error(`Failed bulk cancel for ${docId}:`, err);
                failCount += 1;
            }
        }

        setBulkUpdating(false);
        setSelectedOrderIds([]);

        if (successCount > 0 && failCount === 0) {
            showToast(`Cancelled ${successCount} order(s).`, 'success');
        } else if (successCount > 0) {
            showToast(`Cancelled ${successCount} order(s); ${failCount} failed.`, 'warning');
        } else {
            showToast('Failed to cancel selected orders.', 'error');
        }
        if (successCount > 0) {
            setRefreshKey((k) => k + 1);
        }
    };

    const handleExportCSV = () => {
        if (!filteredOrders.length) return;
        const headers = [
            "Order ID",
            "Customer Name",
            "Customer Email",
            "Customer Phone",
            "Delivery Type",
            "Date",
            "Payment Method",
            "Payment Status",
            "Delivery Step",
            "Status",
            "Total Amount",
        ];
        const rows = filteredOrders.map((o) => {
            const stepMeta = getDeliveryStepMeta(o.status);
            return [
                o.orderId || o.orderDocId || o.id,
                `"${(o.customerName || o.deliveryAddress?.fullName || '').replace(/"/g, '""')}"`,
                `"${(o.customerEmail || '').replace(/"/g, '""')}"`,
                `"${(o.customerPhone || o.deliveryAddress?.phone || '').replace(/"/g, '""')}"`,
                formatDeliveryTypeLabel(o.deliveryType),
                formatOrderDate(o.orderDate || o.createdAt),
                `"${(o.paymentMethod || '').replace(/"/g, '""')}"`,
                o.paymentStatus || '',
                stepMeta ? `Step ${stepMeta.step}` : (getStatusKey(o.status) === 'cancelled' ? 'Cancelled' : '—'),
                o.status || '',
                Number(o.totalAmount ?? o.total ?? 0).toFixed(2),
            ];
        });
        const csvContent =
            "\uFEFF" +
            [headers.join(","), ...rows.map((e) => e.join(","))].join("\r\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `orders_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handlePrintOrder = (order) => {
        const printWindow = window.open('', '_blank');
        if (!printWindow) return;
        printWindow.opener = null;

        const safeOrderId = escapeHtml(order.orderId || order.orderDocId || order.id);
        const safeDate = escapeHtml(formatOrderDate(order.orderDate || order.createdAt));
        const safeCustomer = escapeHtml(order.customerName || order.deliveryAddress?.fullName || '—');
        const safePhone = escapeHtml(order.customerPhone || order.deliveryAddress?.phone || '—');
        const safeAddress = order.deliveryAddress
            ? escapeHtml(`${order.deliveryAddress.addressLine || ''}, ${order.deliveryAddress.postalCode || ''} ${order.deliveryAddress.city || ''}, ${order.deliveryAddress.country || ''}`)
            : '—';
        const safePayment = `${escapeHtml(order.paymentMethod || '—')} (${escapeHtml(order.paymentStatus || 'Pending')})`;

        const itemsHtml = (order.items || []).map(item => `
            <tr>
                <td style="padding: 8px; border-bottom: 1px solid #ddd;">${escapeHtml(item.productName || item.sku || 'Item')}</td>
                <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: center;">${Number(item.quantity || 1)}</td>
                <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${escapeHtml(formatCurrency(item.price || 0))}</td>
                <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${escapeHtml(formatCurrency(item.total || 0))}</td>
            </tr>
        `).join('');

        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
                <head>
                    <title>Order Receipt - ${safeOrderId}</title>
                    <style>
                        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 24px; color: #111; max-width: 650px; margin: 0 auto; }
                        h1 { margin-bottom: 4px; font-size: 22px; }
                        p { margin: 4px 0; font-size: 13px; color: #444; }
                        table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
                        th { background: #f8f9fa; padding: 8px; text-align: left; border-bottom: 2px solid #ddd; font-weight: 600; }
                        .total-row { font-weight: bold; font-size: 14px; }
                    </style>
                </head>
                <body>
                    <h1>Order Receipt</h1>
                    <p><strong>Order ID:</strong> ${safeOrderId}</p>
                    <p><strong>Date:</strong> ${safeDate}</p>
                    <p><strong>Customer:</strong> ${safeCustomer}</p>
                    <p><strong>Phone:</strong> ${safePhone}</p>
                    <p><strong>Delivery Address:</strong> ${safeAddress}</p>
                    <p><strong>Payment Method:</strong> ${safePayment}</p>
                    <table>
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th style="text-align: center;">Qty</th>
                                <th style="text-align: right;">Price</th>
                                <th style="text-align: right;">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${itemsHtml}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colspan="3" style="padding: 8px; text-align: right;">Subtotal:</td>
                                <td style="padding: 8px; text-align: right;">${escapeHtml(formatCurrency(order.subtotal || order.grossSubtotal || 0))}</td>
                            </tr>
                            <tr>
                                <td colspan="3" style="padding: 8px; text-align: right;">Delivery Charge:</td>
                                <td style="padding: 8px; text-align: right;">${escapeHtml(formatCurrency(order.deliveryCharge || order.shipping || 0))}</td>
                            </tr>
                            ${Number(order.discount || 0) > 0 ? `
                            <tr>
                                <td colspan="3" style="padding: 8px; text-align: right; color: #16a34a;">Discount:</td>
                                <td style="padding: 8px; text-align: right; color: #16a34a;">-${escapeHtml(formatCurrency(order.discount))}</td>
                            </tr>` : ''}
                            <tr class="total-row">
                                <td colspan="3" style="padding: 8px; text-align: right; border-top: 2px solid #333;">Total Amount:</td>
                                <td style="padding: 8px; text-align: right; border-top: 2px solid #333;">${escapeHtml(formatCurrency(order.totalAmount ?? order.total ?? 0))}</td>
                            </tr>
                        </tfoot>
                    </table>
                    <script>
                        window.onload = function() { window.print(); }
                    </script>
                </body>
            </html>
        `);
        printWindow.document.close();
    };

    const allVisibleSelected =
        filteredOrders.length > 0 &&
        filteredOrders.every((o) => activeSelectedIds.includes(o.orderDocId || o.id));

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="max-w-7xl mx-auto space-y-6">

                {/* Header Section */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Orders Management
                        </h1>
                        <p className="mt-1 text-sm text-secondary/80">
                            Track orders across delivery steps 1–5 and update fulfillment or payment status.
                        </p>
                    </div>
                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={handleExportCSV}
                            disabled={!filteredOrders.length}
                            className="flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-medium hover:bg-secondary transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50"
                        >
                            <Download size={16} />
                            Export Data
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setLoading(true);
                                setRefreshKey((prev) => prev + 1);
                            }}
                            disabled={loading}
                            className="flex items-center gap-2 rounded-xl bg-white border border-tertiary/60 px-4 py-2.5 text-sm font-bold text-gray-900 shadow-sm transition hover:bg-slate-50 focus:outline-none disabled:opacity-50"
                        >
                            <RefreshCw size={16} className={`text-secondary ${loading ? 'animate-spin' : ''}`} />
                            Refresh
                        </button>
                    </div>
                </div>

                {/* Delivery Step Tabs Section */}
                <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 p-2 overflow-x-auto">
                    <div className="flex items-center space-x-1 min-w-max">
                        {tabs.map((tab) => {
                            const isActive = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => handleTabChange(tab.id)}
                                    className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                                        isActive
                                            ? 'bg-primary/10 text-gray-900 shadow-sm'
                                            : 'text-secondary/70 hover:bg-slate-50 hover:text-gray-900'
                                    }`}
                                >
                                    {tab.step !== null && (
                                        <span
                                            className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                                                isActive
                                                    ? 'bg-primary text-white'
                                                    : 'bg-slate-100 text-secondary'
                                            }`}
                                        >
                                            {tab.step}
                                        </span>
                                    )}
                                    <span>{tab.label}</span>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                                            isActive
                                                ? 'bg-primary text-white'
                                                : 'bg-tertiary/30 text-secondary'
                                        }`}
                                    >
                                        {tab.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Bulk Next Step / Cancel Bar */}
                {activeSelectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 shadow-sm">
                        <div className="flex items-center gap-2.5">
                            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-white">
                                {activeSelectedIds.length}
                            </span>
                            <span className="text-sm font-bold text-gray-900">
                                order(s) selected
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {bulkSelectionSummary.advanceableOrders.length > 0 && (
                                <button
                                    type="button"
                                    disabled={bulkUpdating}
                                    onClick={handleBulkAdvanceNextStep}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                                >
                                    {bulkUpdating ? (
                                        <Loader2 size={14} className="animate-spin" />
                                    ) : (
                                        <ArrowRight size={14} />
                                    )}
                                    {bulkSelectionSummary.commonNextStep
                                        ? `Move to Step ${bulkSelectionSummary.commonNextStep.step}: ${bulkSelectionSummary.commonNextStep.shortLabel}`
                                        : `Advance ${bulkSelectionSummary.advanceableOrders.length} to Next Step`}
                                </button>
                            )}
                            {bulkSelectionSummary.canCancelAny && (
                                <button
                                    type="button"
                                    disabled={bulkUpdating}
                                    onClick={handleBulkCancel}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                                >
                                    <XCircle size={14} />
                                    Cancel Order(s)
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={bulkUpdating}
                                onClick={() => setSelectedOrderIds([])}
                                className="rounded-xl px-2.5 py-2 text-xs font-semibold text-secondary hover:bg-white"
                            >
                                Clear
                            </button>
                        </div>
                    </div>
                )}

                <CommonTable
                    title="Orders"
                    subtitle="Review orders, filter by criteria, and advance delivery steps 1–5"
                    showDateFilter={true}
                    startDate={startDate}
                    endDate={endDate}
                    onStartDateChange={(val) => {
                        setStartDate(val);
                    }}
                    onEndDateChange={(val) => {
                        setEndDate(val);
                    }}
                    onClearFilters={handleClearFilters}
                    filterContent={
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={deliveryTypeFilter}
                                onChange={(e) => {
                                    setDeliveryTypeFilter(e.target.value);
                                }}
                                aria-label="Filter by delivery type"
                                className="rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-primary"
                            >
                                <option value="All">All Delivery Types</option>
                                <option value="normal">Normal</option>
                                <option value="monthly_van">Monthly Van</option>
                                <option value="courier">Courier</option>
                            </select>
                            <select
                                value={paymentStatusFilter}
                                onChange={(e) => {
                                    setPaymentStatusFilter(e.target.value);
                                }}
                                aria-label="Filter by payment status"
                                className="rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-primary"
                            >
                                <option value="All">All Payment Statuses</option>
                                {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                    <option key={opt} value={opt}>
                                        Payment: {opt}
                                    </option>
                                ))}
                            </select>
                        </div>
                    }
                    columns={[
                        {
                            key: "select",
                            header: (
                                <input
                                    type="checkbox"
                                    checked={allVisibleSelected}
                                    onChange={handleToggleSelectAllVisible}
                                    aria-label="Select all visible orders"
                                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                />
                            ),
                            sortable: false,
                            render: (order) => {
                                const docId = order.orderDocId || order.id;
                                return (
                                    <input
                                        type="checkbox"
                                        checked={activeSelectedIds.includes(docId)}
                                        onChange={() => handleToggleSelectOrder(docId)}
                                        aria-label={`Select order ${order.orderId || docId}`}
                                        className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                    />
                                );
                            },
                        },
                        {
                            key: "orderId",
                            header: "Order ID",
                            sortable: true,
                            render: (order) => (
                                <span className="font-bold text-gray-900">
                                    {order.orderId || order.orderDocId || order.id || '—'}
                                </span>
                            ),
                        },
                        {
                            key: "customerName",
                            header: "Customer",
                            sortable: true,
                            render: (order) => (
                                <div>
                                    <p className="font-bold text-gray-900">
                                        {order.customerName || order.deliveryAddress?.fullName || '—'}
                                    </p>
                                    {(order.customerPhone || order.deliveryAddress?.phone || order.customerEmail) && (
                                        <p className="mt-0.5 text-xs text-secondary/70">
                                            {order.customerPhone || order.deliveryAddress?.phone || order.customerEmail}
                                        </p>
                                    )}
                                </div>
                            ),
                        },
                        {
                            key: "deliveryType",
                            header: "Delivery Type",
                            sortable: true,
                            render: (order) => (
                                <span className="capitalize text-gray-700">
                                    {formatDeliveryTypeLabel(order.deliveryType)}
                                </span>
                            ),
                        },
                        {
                            key: "orderDate",
                            header: "Date",
                            sortable: true,
                            render: (order) => (
                                <span className="text-xs text-gray-700 font-medium">
                                    {formatOrderDate(order.orderDate || order.createdAt)}
                                </span>
                            ),
                        },
                        {
                            key: "paymentMethod",
                            header: "Payment",
                            sortable: true,
                            render: (order) => (
                                <div>
                                    <p className="text-xs font-semibold text-gray-800">
                                        {order.paymentMethod || '—'}
                                    </p>
                                    {order.paymentStatus && (
                                        <span className={`text-[11px] font-bold ${getPaymentStatusClass(order.paymentStatus)}`}>
                                            {order.paymentStatus}
                                        </span>
                                    )}
                                </div>
                            ),
                        },
                        {
                            key: "status",
                            header: "Delivery Step & Status",
                            sortable: true,
                            render: (order) => {
                                const badgeClass = getStatusBadgeClass(order.status);
                                const stepMeta = getDeliveryStepMeta(order.status);
                                return (
                                    <div className="space-y-1.5 min-w-[135px]">
                                        <div className="flex items-center gap-1.5">
                                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${badgeClass}`}>
                                                {stepMeta ? `Step ${stepMeta.step} · ${stepMeta.shortLabel}` : (order.status || 'Pending')}
                                            </span>
                                        </div>
                                        {stepMeta && (
                                            <div className="flex items-center gap-1" title={`Delivery Step ${stepMeta.step} of 5`}>
                                                {DELIVERY_STEPS.map((s) => (
                                                    <span
                                                        key={s.step}
                                                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                                                            s.step <= stepMeta.step
                                                                ? stepMeta.barClass
                                                                : 'bg-slate-200'
                                                        }`}
                                                    />
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            },
                        },
                        {
                            key: "totalAmount",
                            header: "Total Amount",
                            sortable: true,
                            render: (order) => (
                                <span className="font-black text-gray-900">
                                    {formatCurrency(order.totalAmount ?? order.total ?? 0)}
                                </span>
                            ),
                        },
                        {
                            key: "paidAmount",
                            header: "Paid Amount",
                            sortable: true,
                            render: (order) => {
                                const totalAmt = Number(order.totalAmount ?? order.total ?? 0);
                                const isPaid = String(order.paymentStatus || '').toLowerCase() === 'paid';
                                const paidVal =
                                    order.paidAmount !== undefined && order.paidAmount !== null
                                        ? Number(order.paidAmount)
                                        : (isPaid ? totalAmt : 0);
                                const fullyPaid = isPaid || (totalAmt > 0 && paidVal >= totalAmt);
                                return (
                                    <span className={`font-semibold ${fullyPaid ? 'text-emerald-600' : 'text-amber-600'}`}>
                                        {formatCurrency(paidVal)}
                                    </span>
                                );
                            },
                        },
                    ]}
                    data={filteredOrders}
                    total={filteredOrders.length}
                    loading={loading}
                    clientSide
                    showRowNumbers={true}
                    rowKey="id"
                    searchPlaceholder="Search by order ID, customer, phone, email..."
                    actions={(order) => {
                        const docId = order.orderDocId || order.id;
                        const nextStep = getNextDeliveryStep(order.status);
                        const isUpdatingThis = updatingOrderId === docId;

                        return (
                            <div className="inline-flex items-center justify-end gap-1">
                                {nextStep && (
                                    <button
                                        type="button"
                                        disabled={isUpdatingThis}
                                        onClick={() => handleQuickStepUpdate(order, nextStep.status)}
                                        title={`Advance to Step ${nextStep.step}: ${nextStep.label}`}
                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
                                    >
                                        {isUpdatingThis ? (
                                            <Loader2 size={12} className="animate-spin" />
                                        ) : (
                                            <>
                                                <span>Step {nextStep.step}</span>
                                                <ArrowRight size={12} />
                                            </>
                                        )}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="rounded-lg p-2 text-indigo-700 transition hover:bg-indigo-100 hover:text-indigo-900"
                                    title="Update Delivery Step & Status"
                                    onClick={() => openStatusModal(order)}
                                >
                                    <SlidersHorizontal size={17} />
                                </button>
                                <button
                                    type="button"
                                    className="rounded-lg p-2 text-blue-700 transition hover:bg-blue-100 hover:text-blue-900"
                                    title="View Order"
                                    onClick={() => navigate(`/orders/view/${encodeURIComponent(order.orderDocId || order.id || order.orderId)}`, {
                                        state: {
                                            order,
                                            orderId: order.orderDocId || order.id || order.orderId,
                                        },
                                    })}
                                >
                                    <Eye size={18} />
                                </button>
                                <button
                                    type="button"
                                    className="rounded-lg p-2 text-red-700 transition hover:bg-red-100 hover:text-red-900"
                                    title="Print Order Receipt"
                                    onClick={() => handlePrintOrder(order)}
                                >
                                    <Printer size={18} />
                                </button>
                            </div>
                        );
                    }}
                />

                {hasMore && (
                    <div className="mt-6 flex justify-center">
                        <button
                            type="button"
                            disabled={loadingMore}
                            onClick={() => fetchOrders(true, lastDoc)}
                            className="inline-flex items-center gap-2 rounded-xl border border-tertiary/60 bg-white px-5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
                        >
                            {loadingMore && <Loader2 size={15} className="animate-spin" />}
                            {loadingMore ? 'Loading...' : `Load more orders (${orders.length} loaded)`}
                        </button>
                    </div>
                )}

            </div>

            {/* Update Order Status & Delivery Step Modal */}
            {modalOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-xl rounded-2xl border border-tertiary/40 bg-white shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between border-b border-tertiary/30 px-6 py-4">
                            <div>
                                <h2 className="text-lg font-bold text-gray-900">
                                    Update Order Status
                                </h2>
                                <p className="text-xs text-secondary/80">
                                    Order #{modalOrder.orderId || modalOrder.orderDocId || modalOrder.id} ·{' '}
                                    {modalOrder.customerName || modalOrder.deliveryAddress?.fullName || 'Customer'} ·{' '}
                                    {formatDeliveryTypeLabel(modalOrder.deliveryType)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeStatusModal}
                                disabled={modalSaving}
                                className="rounded-lg p-1.5 text-gray-500 hover:bg-slate-100 hover:text-gray-900"
                                aria-label="Close modal"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleModalSubmit} className="p-6 space-y-5">
                            {/* Delivery Step Progress + Next Action / Cancel */}
                            {(() => {
                                const currentStatusKey = getStatusKey(modalOrder.status);
                                const currentStepMeta = getDeliveryStepMeta(currentStatusKey);
                                const nextStepMeta = getNextDeliveryStep(currentStatusKey);
                                const isAlreadyCancelled = currentStatusKey === 'cancelled';

                                return (
                                    <div className="space-y-3">
                                        <label className="block text-xs font-bold uppercase tracking-wider text-gray-500">
                                            Delivery Progress (Steps 1–5)
                                        </label>

                                        {/* Read-only 5-step progress indicator */}
                                        <div className="grid grid-cols-5 gap-1.5">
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
                                                        className={`rounded-xl border p-2 text-center transition ${
                                                            isCurrent
                                                                ? 'border-primary bg-primary/10'
                                                                : isCompleted
                                                                ? 'border-emerald-200 bg-emerald-50/70'
                                                                : isNext
                                                                ? 'border-dashed border-emerald-300 bg-white'
                                                                : 'border-tertiary/40 bg-slate-50/60 opacity-60'
                                                        }`}
                                                    >
                                                        <span
                                                            className={`mx-auto inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                                                                isCurrent
                                                                    ? 'bg-primary text-white'
                                                                    : isCompleted
                                                                    ? 'bg-emerald-600 text-white'
                                                                    : 'bg-white text-gray-600 border border-tertiary/50'
                                                            }`}
                                                        >
                                                            {stepItem.step}
                                                        </span>
                                                        <p className="mt-1 text-[11px] font-bold text-gray-900 leading-tight">
                                                            {stepItem.shortLabel}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Actionable Status Choices: Keep Current, Next Step, or Cancel */}
                                        <div className="space-y-2 pt-1">
                                            <span className="block text-xs font-semibold text-gray-600">
                                                Choose Action:
                                            </span>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    disabled={modalSaving}
                                                    onClick={() => setModalStatus(currentStatusKey || 'new')}
                                                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                                                        modalStatus === (currentStatusKey || 'new')
                                                            ? 'border-primary bg-primary/10 text-gray-900 ring-2 ring-primary/20'
                                                            : 'border-tertiary/60 bg-white text-gray-700 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    {modalStatus === (currentStatusKey || 'new') && (
                                                        <CheckCircle2 size={14} className="text-primary" />
                                                    )}
                                                    Keep: {currentStepMeta ? `Step ${currentStepMeta.step} · ${currentStepMeta.shortLabel}` : currentStatusKey}
                                                </button>

                                                {nextStepMeta && (
                                                    <button
                                                        type="button"
                                                        disabled={modalSaving}
                                                        onClick={() => setModalStatus(nextStepMeta.status)}
                                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                                                            modalStatus === nextStepMeta.status
                                                                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                                                                : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                                        }`}
                                                    >
                                                        <ArrowRight size={14} />
                                                        Next: Step {nextStepMeta.step} · {nextStepMeta.shortLabel}
                                                    </button>
                                                )}

                                                {!isAlreadyCancelled && (
                                                    <button
                                                        type="button"
                                                        disabled={modalSaving}
                                                        onClick={() => setModalStatus('cancelled')}
                                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                                                            modalStatus === 'cancelled'
                                                                ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                                                                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                                        }`}
                                                    >
                                                        <XCircle size={14} />
                                                        Cancel Order
                                                    </button>
                                                )}
                                            </div>
                                            {modalStatus === 'cancelled' && !isAlreadyCancelled && (
                                                <p className="text-xs font-medium text-rose-700">
                                                    Cancelling this order will restore item quantities back to product stock.
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Payment & Note Criteria */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        Payment Status
                                    </label>
                                    <select
                                        value={modalPaymentStatus}
                                        onChange={(e) => {
                                            const nextPay = e.target.value;
                                            setModalPaymentStatus(nextPay);
                                            if (nextPay === 'Paid' && (modalPaidAmount === '' || Number(modalPaidAmount) === 0)) {
                                                const totalAmt = Number(modalOrder.totalAmount ?? modalOrder.total ?? 0);
                                                if (totalAmt > 0) setModalPaidAmount(totalAmt.toFixed(2));
                                            }
                                        }}
                                        disabled={modalSaving}
                                        className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary focus:bg-white"
                                    >
                                        {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                                {opt}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                        Paid Amount (€)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={modalPaidAmount}
                                        onChange={(e) => setModalPaidAmount(e.target.value)}
                                        placeholder={Number(modalOrder.totalAmount ?? modalOrder.total ?? 0).toFixed(2)}
                                        disabled={modalSaving}
                                        className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary focus:bg-white"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500">
                                    Admin / Delivery Note
                                </label>
                                <input
                                    type="text"
                                    value={modalNote}
                                    onChange={(e) => setModalNote(e.target.value)}
                                    placeholder="Optional courier, van route, or status note..."
                                    disabled={modalSaving}
                                    maxLength={500}
                                    className="w-full rounded-xl border border-tertiary/50 bg-slate-50 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-primary focus:bg-white"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2.5 border-t border-tertiary/30 pt-4">
                                <button
                                    type="button"
                                    onClick={closeStatusModal}
                                    disabled={modalSaving}
                                    className="rounded-xl border border-tertiary/60 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={modalSaving}
                                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:opacity-50"
                                >
                                    {modalSaving && <Loader2 size={15} className="animate-spin" />}
                                    Save Status
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
