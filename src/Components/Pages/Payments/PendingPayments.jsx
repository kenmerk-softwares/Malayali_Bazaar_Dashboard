import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    ArrowDown,
    ArrowUp,
    CheckCircle2,
    Clock,
    CreditCard,
    Download,
    Eye,
    Loader2,
    RefreshCw,
    Search,
    User,
    Wallet,
    X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
    collection,
    getCountFromServer,
    limit,
    onSnapshot,
    orderBy,
    query,
    Timestamp,
    where,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import CommonTable from '../../Shared/Pages/CommonTable';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import { downloadCsv } from '../../Shared/utils/csv';
import { formatCurrency, formatNumber } from '../../Shared/utils/formatters';
import { PAYMENT_STATUS_OPTIONS, getDeliveryStepMeta } from '../Orders/orderSteps';

const ORDER_BATCH = 250;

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

const getPaymentBadgeClass = (status) => {
    const s = String(status || '').toLowerCase().trim();
    if (s === 'paid' || s === 'success' || s === 'completed') {
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (s === 'partial') {
        return 'bg-sky-50 text-sky-700 border-sky-200';
    }
    if (s === 'pending') {
        return 'bg-amber-50 text-amber-700 border-amber-200';
    }
    if (s === 'failed' || s === 'cancelled') {
        return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-slate-50 text-slate-700 border-slate-200';
};

export default function PendingPayments() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [orderLimit, setOrderLimit] = useState(ORDER_BATCH);

    // Filters & sorting
    const [paymentFilter, setPaymentFilter] = useState('Pending'); // 'Pending' | 'unpaid' | 'Partial' | 'Failed' | 'All'
    const [paymentMethodFilter, setPaymentMethodFilter] = useState('All');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [dateSort, setDateSort] = useState('desc'); // 'desc' | 'asc' (direct Firestore createdAt sort)
    const [sortOrder, setSortOrder] = useState('newest'); // 'newest' | 'oldest' | 'highestDue' | 'highestTotal'
    const [refreshKey, setRefreshKey] = useState(0);
    const [serverCounts, setServerCounts] = useState({
        pending: null,
        partial: null,
        failed: null,
        matching: null,
        loading: true,
    });

    // Direct Customer Query state
    const [customers, setCustomers] = useState([]);
    const [customerSearch, setCustomerSearch] = useState('');
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [selectedCustomerLabel, setSelectedCustomerLabel] = useState('');
    const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

    // Update Payment Modal state
    const [modalOrder, setModalOrder] = useState(null);
    const [modalPaymentStatus, setModalPaymentStatus] = useState('Paid');
    const [modalPaidAmount, setModalPaidAmount] = useState('');
    const [modalNote, setModalNote] = useState('');
    const [modalSaving, setModalSaving] = useState(false);
    const [quickUpdatingId, setQuickUpdatingId] = useState(null);

    const navigate = useNavigate();
    const { showToast } = useToast();
    const confirm = useConfirm();

    const functions = useMemo(() => getFunctions(app, 'europe-west1'), []);
    const updateOrderStatusCallable = useMemo(
        () => httpsCallable(functions, 'updateOrderStatus'),
        [functions]
    );

    // Load customer list from user_ledgers for quick direct customer selection
    useEffect(() => {
        const unsub = onSnapshot(
            query(collection(db, 'user_ledgers'), limit(300)),
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const d = docSnap.data();
                    return {
                        id: docSnap.id,
                        uid: d.uid || docSnap.id,
                        name: d.name || 'Customer',
                        phone: d.phone || d.mobile || '',
                        email: d.email || '',
                        payableAmount: Number(d.payableAmount || 0),
                    };
                });
                list.sort((a, b) => b.payableAmount - a.payableAmount || a.name.localeCompare(b.name));
                setCustomers(list);
            },
            (err) => {
                console.warn('Customer list load warning:', err.message);
            }
        );
        return () => unsub();
    }, []);

    // Direct Firestore query on orders (by customer, paymentStatus, and/or date range)
    useEffect(() => {
        setLoading(true);
        let isMounted = true;
        let primaryUnsub = null;
        let fallbackUnsub = null;

        const mapSnapshot = (snapshot) => {
            if (!isMounted) return;
            const list = snapshot.docs.map((docSnap) => {
                const data = docSnap.data();
                const grandTotal = Number(data.grandTotal ?? data.totalAmount ?? data.total ?? 0);
                const paidAmount = Number(data.paidAmount ?? 0);
                const paymentStatus =
                    data.paymentStatus ||
                    (String(data.status || '').toLowerCase() === 'delivered' ? 'Paid' : 'Pending');
                const balanceDue =
                    String(paymentStatus).toLowerCase() === 'paid'
                        ? 0
                        : Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));
                const createdObj = getOrderDateObj(data.createdAt);

                return {
                    id: docSnap.id,
                    orderDocId: docSnap.id,
                    orderId: data.orderId || docSnap.id,
                    userId: data.userId || data.customerId || '',
                    customerName: data.customerName || data.userName || data.shippingAddress?.name || 'Customer',
                    customerPhone: data.customerPhone || data.phone || data.shippingAddress?.phone || '',
                    customerEmail: data.customerEmail || data.email || '',
                    grandTotal,
                    paidAmount,
                    balanceDue,
                    paymentMethod: data.paymentMethod || 'Cash on Delivery',
                    paymentStatus,
                    status: data.status || 'new',
                    note: data.note || '',
                    createdAt: data.createdAt,
                    createdAtMs: createdObj ? createdObj.getTime() : 0,
                    dateFormatted: formatOrderDate(data.createdAt),
                };
            });
            setOrders(list);
            setLoading(false);
        };

        const buildConstraints = () => {
            const constraints = [];

            if (selectedCustomerId) {
                constraints.push(where('userId', '==', selectedCustomerId));
            } else if (
                paymentFilter === 'Pending' ||
                paymentFilter === 'Partial' ||
                paymentFilter === 'Failed'
            ) {
                constraints.push(where('paymentStatus', '==', paymentFilter));
            } else if (paymentFilter === 'unpaid') {
                constraints.push(where('paymentStatus', 'in', ['Pending', 'Partial', 'Failed']));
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

        const constraints = buildConstraints();
        const primaryQuery = query(
            collection(db, 'orders'),
            ...constraints,
            orderBy('createdAt', dateSort),
            limit(orderLimit)
        );

        primaryUnsub = onSnapshot(
            primaryQuery,
            mapSnapshot,
            (error) => {
                console.warn('PendingPayments query fallback:', error.message);
                const fallbackQuery = query(
                    collection(db, 'orders'),
                    orderBy('createdAt', dateSort),
                    limit(orderLimit)
                );
                fallbackUnsub = onSnapshot(
                    fallbackQuery,
                    mapSnapshot,
                    (fallbackErr) => {
                        console.error('Failed to load pending payments:', fallbackErr);
                        if (isMounted) setLoading(false);
                    }
                );
            }
        );

        return () => {
            isMounted = false;
            if (primaryUnsub) primaryUnsub();
            if (fallbackUnsub) fallbackUnsub();
        };
    }, [selectedCustomerId, paymentFilter, startDate, endDate, dateSort, orderLimit, refreshKey]);

    // Fetch accurate server-side counts via getCountFromServer
    useEffect(() => {
        let isMounted = true;

        const fetchServerCounts = async () => {
            setServerCounts((prev) => ({ ...prev, loading: true }));

            const sharedConstraints = [];
            if (selectedCustomerId) {
                sharedConstraints.push(where('userId', '==', selectedCustomerId));
            }
            if (startDate) {
                const start = new Date(`${startDate}T00:00:00`);
                if (!Number.isNaN(start.getTime())) {
                    sharedConstraints.push(where('createdAt', '>=', Timestamp.fromDate(start)));
                }
            }
            if (endDate) {
                const end = new Date(`${endDate}T23:59:59.999`);
                if (!Number.isNaN(end.getTime())) {
                    sharedConstraints.push(where('createdAt', '<=', Timestamp.fromDate(end)));
                }
            }

            const safeCount = async (extraConstraints = []) => {
                try {
                    const q = query(
                        collection(db, 'orders'),
                        ...sharedConstraints,
                        ...extraConstraints
                    );
                    const snap = await getCountFromServer(q);
                    return snap.data().count;
                } catch (err) {
                    console.warn('getCountFromServer warning:', err.message);
                    return null;
                }
            };

            const [pendingCount, partialCount, failedCount, allCount] = await Promise.all([
                safeCount([where('paymentStatus', '==', 'Pending')]),
                safeCount([where('paymentStatus', '==', 'Partial')]),
                safeCount([where('paymentStatus', '==', 'Failed')]),
                paymentFilter === 'All' ? safeCount([]) : Promise.resolve(null),
            ]);

            if (!isMounted) return;

            let matching = null;
            if (paymentFilter === 'Pending') {
                matching = pendingCount;
            } else if (paymentFilter === 'Partial') {
                matching = partialCount;
            } else if (paymentFilter === 'Failed') {
                matching = failedCount;
            } else if (paymentFilter === 'unpaid') {
                if (pendingCount !== null && partialCount !== null && failedCount !== null) {
                    matching = pendingCount + partialCount + failedCount;
                }
            } else if (paymentFilter === 'All') {
                matching = allCount;
            }

            setServerCounts({
                pending: pendingCount,
                partial: partialCount,
                failed: failedCount,
                matching,
                loading: false,
            });
        };

        fetchServerCounts();
        return () => {
            isMounted = false;
        };
    }, [selectedCustomerId, paymentFilter, startDate, endDate, refreshKey]);

    const matchingCustomers = useMemo(() => {
        const term = customerSearch.trim().toLowerCase();
        if (!term) return customers.slice(0, 12);
        return customers
            .filter(
                (c) =>
                    (c.name || '').toLowerCase().includes(term) ||
                    (c.phone || '').toLowerCase().includes(term) ||
                    (c.email || '').toLowerCase().includes(term) ||
                    (c.uid || '').toLowerCase().includes(term)
            )
            .slice(0, 15);
    }, [customers, customerSearch]);

    const paymentMethods = useMemo(() => {
        const set = new Set();
        orders.forEach((o) => {
            if (o.paymentMethod) set.add(o.paymentMethod);
        });
        return Array.from(set).sort();
    }, [orders]);

    const filteredOrders = useMemo(() => {
        let list = orders.filter((order) => {
            // Exclude cancelled orders from pending payments unless explicitly viewing All
            const isCancelled = String(order.status || '').toLowerCase() === 'cancelled';
            if (paymentFilter !== 'All' && isCancelled) return false;

            // Direct customer filter fallback (if fallback query ran)
            if (selectedCustomerId && order.userId !== selectedCustomerId) {
                return false;
            }

            // Payment status filter
            const pStatus = String(order.paymentStatus || '').toLowerCase();
            if (paymentFilter === 'unpaid') {
                if (pStatus !== 'pending' && pStatus !== 'partial' && pStatus !== 'failed') {
                    return false;
                }
            } else if (paymentFilter !== 'All') {
                if (pStatus !== paymentFilter.toLowerCase()) return false;
            }

            // Payment method filter
            if (paymentMethodFilter !== 'All' && order.paymentMethod !== paymentMethodFilter) {
                return false;
            }

            // Date range safety filter
            if (startDate) {
                const startMs = new Date(`${startDate}T00:00:00`).getTime();
                if (!Number.isNaN(startMs) && order.createdAtMs < startMs) return false;
            }
            if (endDate) {
                const endMs = new Date(`${endDate}T23:59:59.999`).getTime();
                if (!Number.isNaN(endMs) && order.createdAtMs > endMs) return false;
            }

            return true;
        });

        list = [...list].sort((a, b) => {
            if (sortOrder === 'highestDue') {
                return b.balanceDue - a.balanceDue || b.createdAtMs - a.createdAtMs;
            }
            if (sortOrder === 'oldest') {
                return a.createdAtMs - b.createdAtMs;
            }
            if (sortOrder === 'highestTotal') {
                return b.grandTotal - a.grandTotal;
            }
            return b.createdAtMs - a.createdAtMs;
        });

        return list;
    }, [orders, paymentFilter, paymentMethodFilter, selectedCustomerId, startDate, endDate, sortOrder]);

    const summary = useMemo(() => {
        return filteredOrders.reduce(
            (acc, o) => {
                const p = String(o.paymentStatus || '').toLowerCase();
                if (p !== 'paid') {
                    acc.totalDue += o.balanceDue;
                }
                acc.totalPaid += o.paidAmount;
                if (p === 'pending') acc.pendingCount += 1;
                if (p === 'partial') acc.partialCount += 1;
                if (p === 'failed') acc.failedCount += 1;
                return acc;
            },
            { totalDue: 0, totalPaid: 0, pendingCount: 0, partialCount: 0, failedCount: 0 }
        );
    }, [filteredOrders]);

    const handleSelectCustomer = (customer) => {
        setSelectedCustomerId(customer.uid || customer.id);
        setSelectedCustomerLabel(`${customer.name}${customer.phone ? ` (${customer.phone})` : ''}`);
        setCustomerSearch('');
        setShowCustomerDropdown(false);
        setOrderLimit(ORDER_BATCH);
    };

    const handleDirectIdQuery = (e) => {
        e.preventDefault();
        const trimmed = customerSearch.trim();
        if (!trimmed) return;
        const exactMatch = customers.find(
            (c) =>
                c.uid === trimmed ||
                c.id === trimmed ||
                c.phone === trimmed ||
                (c.email && c.email.toLowerCase() === trimmed.toLowerCase())
        );
        if (exactMatch) {
            handleSelectCustomer(exactMatch);
        } else {
            // Query Firestore directly by entered userId
            setSelectedCustomerId(trimmed);
            setSelectedCustomerLabel(`User ID: ${trimmed}`);
            setCustomerSearch('');
            setShowCustomerDropdown(false);
            setOrderLimit(ORDER_BATCH);
        }
    };

    const clearCustomerSelection = () => {
        setSelectedCustomerId('');
        setSelectedCustomerLabel('');
        setCustomerSearch('');
    };

    const handleClearFilters = () => {
        setPaymentFilter('Pending');
        setPaymentMethodFilter('All');
        setStartDate('');
        setEndDate('');
        setDateSort('desc');
        setSortOrder('newest');
        clearCustomerSelection();
        setOrderLimit(ORDER_BATCH);
    };

    const openPaymentModal = (order) => {
        setModalOrder(order);
        const currentStatus = order.paymentStatus || 'Pending';
        setModalPaymentStatus(currentStatus === 'Pending' ? 'Paid' : currentStatus);
        setModalPaidAmount(
            currentStatus === 'Pending'
                ? String(order.grandTotal)
                : String(order.paidAmount ?? 0)
        );
        setModalNote(order.note || '');
    };

    const handleSavePayment = async (e) => {
        e.preventDefault();
        if (!modalOrder || modalSaving) return;

        const parsedPaid =
            modalPaidAmount !== '' && Number.isFinite(Number(modalPaidAmount))
                ? Number(modalPaidAmount)
                : undefined;

        setModalSaving(true);
        try {
            const payload = {
                orderDocId: modalOrder.orderDocId,
                paymentStatus: modalPaymentStatus,
                note: modalNote.trim(),
            };
            if (parsedPaid !== undefined) {
                payload.paidAmount = parsedPaid;
            }

            const res = await updateOrderStatusCallable(payload);
            if (!res.data?.success) {
                throw new Error(res.data?.message || 'Unable to update payment.');
            }

            showToast(
                `Payment updated for Order #${modalOrder.orderId} (${modalPaymentStatus}).`,
                'success'
            );
            setModalOrder(null);
        } catch (err) {
            console.error('Failed to update payment:', err);
            showToast(err.message || 'Failed to update payment.', 'error');
        } finally {
            setModalSaving(false);
        }
    };

    const handleQuickMarkPaid = async (order) => {
        const ok = await confirm({
            title: 'Mark Order as Paid',
            message: `Mark Order #${order.orderId} (${order.customerName}) as fully Paid for ${formatCurrency(order.grandTotal)}?`,
            confirmLabel: 'Mark Paid',
            tone: 'primary',
        });
        if (!ok) return;

        setQuickUpdatingId(order.orderDocId);
        try {
            const res = await updateOrderStatusCallable({
                orderDocId: order.orderDocId,
                paymentStatus: 'Paid',
                paidAmount: order.grandTotal,
            });
            if (!res.data?.success) {
                throw new Error(res.data?.message || 'Failed to mark order as paid.');
            }
            showToast(`Order #${order.orderId} marked as Paid.`, 'success');
        } catch (err) {
            console.error('Quick mark paid failed:', err);
            showToast(err.message || 'Failed to update payment.', 'error');
        } finally {
            setQuickUpdatingId(null);
        }
    };

    const handleExportCsv = () => {
        downloadCsv(
            [
                'Order ID',
                'Date',
                'Customer',
                'Phone',
                'Customer ID',
                'Order Total',
                'Paid Amount',
                'Balance Due',
                'Payment Method',
                'Payment Status',
                'Order Status',
            ],
            filteredOrders.map((o) => [
                o.orderId,
                o.dateFormatted,
                o.customerName,
                o.customerPhone,
                o.userId,
                o.grandTotal.toFixed(2),
                o.paidAmount.toFixed(2),
                o.balanceDue.toFixed(2),
                o.paymentMethod,
                o.paymentStatus,
                o.status,
            ]),
            `pending-payments-${new Date().toISOString().slice(0, 10)}.csv`
        );
        showToast('Pending payments exported to CSV.', 'success');
    };

    const columns = [
        {
            key: 'orderId',
            header: 'Order',
            sortable: true,
            render: (row) => (
                <button
                    type="button"
                    onClick={() => navigate(`/orders/view/${row.orderDocId}`)}
                    className="text-left font-bold text-primary hover:underline"
                >
                    #{row.orderId}
                </button>
            ),
        },
        {
            key: 'createdAtMs',
            header: 'Order Date',
            sortable: true,
            render: (row) => (
                <span className="text-xs font-medium text-slate-600">{row.dateFormatted}</span>
            ),
        },
        {
            key: 'customerName',
            header: 'Customer',
            sortable: true,
            render: (row) => (
                <div className="min-w-[140px]">
                    <p className="text-sm font-semibold text-gray-900">{row.customerName}</p>
                    <p className="text-xs text-slate-500">
                        {row.customerPhone || row.customerEmail || row.userId || '—'}
                    </p>
                </div>
            ),
        },
        {
            key: 'grandTotal',
            header: 'Total',
            sortable: true,
            align: 'right',
            render: (row) => (
                <span className="font-semibold text-gray-900">{formatCurrency(row.grandTotal)}</span>
            ),
        },
        {
            key: 'paidAmount',
            header: 'Paid',
            sortable: true,
            align: 'right',
            render: (row) => (
                <span className="font-semibold text-emerald-700">{formatCurrency(row.paidAmount)}</span>
            ),
        },
        {
            key: 'balanceDue',
            header: 'Balance Due',
            sortable: true,
            align: 'right',
            render: (row) => (
                <span className={`font-bold ${row.balanceDue > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                    {formatCurrency(row.balanceDue)}
                </span>
            ),
        },
        {
            key: 'paymentMethod',
            header: 'Method',
            sortable: true,
            render: (row) => (
                <span className="text-xs font-medium text-slate-700">{row.paymentMethod}</span>
            ),
        },
        {
            key: 'paymentStatus',
            header: 'Payment Status',
            sortable: true,
            render: (row) => (
                <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${getPaymentBadgeClass(
                        row.paymentStatus
                    )}`}
                >
                    {row.paymentStatus}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'Order Step',
            sortable: true,
            render: (row) => {
                const meta = getDeliveryStepMeta(row.status);
                return (
                    <span className="text-xs font-medium text-slate-600">
                        {meta ? `Step ${meta.step} · ${meta.shortLabel}` : row.status}
                    </span>
                );
            },
        },
    ];

    return (
        <main className="page-container min-h-screen bg-slate-50/40 pb-12">
            <div className="mx-auto max-w-[1600px] space-y-6">
                {/* Header */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="bg-gradient-to-br from-gray-900 to-secondary bg-clip-text text-3xl font-bold tracking-tight text-transparent">
                            Pending Payments
                        </h1>
                        <p className="mt-1 text-xs text-secondary/70">
                            Filter unpaid or partial orders by date, sort by balance due, query customers directly, and update payment status
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => setRefreshKey((k) => k + 1)}
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
                        >
                            <RefreshCw size={14} /> Refresh
                        </button>
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                    </div>
                </div>

                {/* Summary Cards */}
                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Total Balance Due
                            </p>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                <Wallet size={18} />
                            </div>
                        </div>
                        <p className="mt-2 text-2xl font-extrabold text-rose-600">
                            {formatCurrency(summary.totalDue)}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            Across {formatNumber(filteredOrders.length)} loaded
                            {serverCounts.matching !== null
                                ? ` of ${formatNumber(serverCounts.matching)} total`
                                : ''}
                        </p>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Pending Orders
                            </p>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                                <Clock size={18} />
                            </div>
                        </div>
                        <p className="mt-2 text-2xl font-extrabold text-slate-900">
                            {serverCounts.loading && serverCounts.pending === null
                                ? '—'
                                : formatNumber(
                                      serverCounts.pending !== null
                                          ? serverCounts.pending
                                          : summary.pendingCount
                                  )}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            Awaiting full payment · {formatNumber(summary.pendingCount)} loaded
                        </p>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Partial Payments
                            </p>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                                <CreditCard size={18} />
                            </div>
                        </div>
                        <p className="mt-2 text-2xl font-extrabold text-slate-900">
                            {serverCounts.loading && serverCounts.partial === null
                                ? '—'
                                : formatNumber(
                                      serverCounts.partial !== null
                                          ? serverCounts.partial
                                          : summary.partialCount
                                  )}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            {formatCurrency(summary.totalPaid)} collected ({formatNumber(summary.partialCount)} loaded)
                        </p>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Failed Payments
                            </p>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                                <AlertCircle size={18} />
                            </div>
                        </div>
                        <p className="mt-2 text-2xl font-extrabold text-slate-900">
                            {serverCounts.loading && serverCounts.failed === null
                                ? '—'
                                : formatNumber(
                                      serverCounts.failed !== null
                                          ? serverCounts.failed
                                          : summary.failedCount
                                  )}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                            Needs follow-up · {formatNumber(summary.failedCount)} loaded
                        </p>
                    </div>
                </section>

                {/* Direct Customer Query Bar */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                            <User size={15} className="text-primary" />
                            Direct Customer Query
                        </div>

                        {selectedCustomerId ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary">
                                    <User size={13} />
                                    {selectedCustomerLabel}
                                    <button
                                        type="button"
                                        onClick={clearCustomerSelection}
                                        className="rounded-full p-0.5 hover:bg-primary/20"
                                        aria-label="Clear selected customer"
                                    >
                                        <X size={13} />
                                    </button>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => navigate(`/customer-ledger/view/${encodeURIComponent(selectedCustomerId)}`)}
                                    className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Open Ledger
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleDirectIdQuery} className="relative flex-1 max-w-xl">
                                <div className="flex items-center gap-2">
                                    <div className="relative flex-1">
                                        <Search
                                            size={15}
                                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                                        />
                                        <input
                                            type="text"
                                            value={customerSearch}
                                            onFocus={() => setShowCustomerDropdown(true)}
                                            onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 180)}
                                            onChange={(e) => {
                                                setCustomerSearch(e.target.value);
                                                setShowCustomerDropdown(true);
                                            }}
                                            placeholder="Search customer by name, phone, email, or paste exact User ID..."
                                            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-gray-900 outline-none focus:border-primary focus:bg-white"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                                    >
                                        Query Customer
                                    </button>
                                </div>

                                {showCustomerDropdown && matchingCustomers.length > 0 && (
                                    <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                        {matchingCustomers.map((c) => (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onMouseDown={() => handleSelectCustomer(c)}
                                                className="flex w-full items-center justify-between border-b border-slate-100 px-3.5 py-2.5 text-left text-xs transition last:border-b-0 hover:bg-slate-50"
                                            >
                                                <div>
                                                    <p className="font-bold text-gray-900">{c.name}</p>
                                                    <p className="text-[11px] text-slate-500">
                                                        {c.phone || c.email || c.uid}
                                                    </p>
                                                </div>
                                                {c.payableAmount > 0 && (
                                                    <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-600">
                                                        Due: {formatCurrency(c.payableAmount)}
                                                    </span>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </form>
                        )}
                    </div>
                </section>

                {/* Table */}
                <CommonTable
                    title="Pending & Unpaid Orders"
                    subtitle="Direct order payment tracking with date range filters and payment updates"
                    data={filteredOrders}
                    columns={columns}
                    loading={loading}
                    clientSide={true}
                    rowKey="orderDocId"
                    searchPlaceholder="Filter loaded rows by order #, customer, phone..."
                    showDateFilter={true}
                    startDate={startDate}
                    endDate={endDate}
                    onStartDateChange={(val) => {
                        setStartDate(val);
                        setOrderLimit(ORDER_BATCH);
                    }}
                    onEndDateChange={(val) => {
                        setEndDate(val);
                        setOrderLimit(ORDER_BATCH);
                    }}
                    onClearFilters={handleClearFilters}
                    filterContent={
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={paymentFilter}
                                onChange={(e) => {
                                    setPaymentFilter(e.target.value);
                                    setOrderLimit(ORDER_BATCH);
                                }}
                                aria-label="Filter by payment status"
                                className="rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-primary"
                            >
                                <option value="Pending">Pending Only</option>
                                <option value="unpaid">Unpaid (Pending / Partial / Failed)</option>
                                <option value="Partial">Partial Only</option>
                                <option value="Failed">Failed Only</option>
                                <option value="All">All Payment Statuses</option>
                            </select>

                            <select
                                value={paymentMethodFilter}
                                onChange={(e) => setPaymentMethodFilter(e.target.value)}
                                aria-label="Filter by payment method"
                                className="rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-primary"
                            >
                                <option value="All">All Methods</option>
                                {paymentMethods.map((m) => (
                                    <option key={m} value={m}>
                                        {m}
                                    </option>
                                ))}
                            </select>

                            <button
                                type="button"
                                onClick={() => {
                                    const nextDir = dateSort === 'desc' ? 'asc' : 'desc';
                                    setDateSort(nextDir);
                                    setSortOrder(nextDir === 'asc' ? 'oldest' : 'newest');
                                    setOrderLimit(ORDER_BATCH);
                                }}
                                aria-label="Toggle date sort direction"
                                title={
                                    dateSort === 'desc'
                                        ? 'Sorted by Date: Newest first (click for Oldest first)'
                                        : 'Sorted by Date: Oldest first (click for Newest first)'
                                }
                                className="inline-flex items-center gap-1.5 rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 transition hover:bg-slate-50 focus:border-primary"
                            >
                                {dateSort === 'asc' ? (
                                    <ArrowUp size={14} className="text-primary" />
                                ) : (
                                    <ArrowDown size={14} className="text-primary" />
                                )}
                                Date: {dateSort === 'asc' ? 'Asc (Oldest)' : 'Desc (Newest)'}
                            </button>

                            <select
                                value={sortOrder}
                                onChange={(e) => {
                                    const nextSort = e.target.value;
                                    setSortOrder(nextSort);
                                    if (nextSort === 'oldest') {
                                        setDateSort('asc');
                                        setOrderLimit(ORDER_BATCH);
                                    } else if (nextSort === 'newest') {
                                        setDateSort('desc');
                                        setOrderLimit(ORDER_BATCH);
                                    }
                                }}
                                aria-label="Sort orders"
                                className="rounded-xl border border-tertiary/60 bg-white px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:border-primary"
                            >
                                <option value="newest">Sort: Date Desc (Newest)</option>
                                <option value="oldest">Sort: Date Asc (Oldest)</option>
                                <option value="highestDue">Sort: Highest Due</option>
                                <option value="highestTotal">Sort: Highest Order Total</option>
                            </select>
                        </div>
                    }
                    actions={(row) => {
                        const isPaid = String(row.paymentStatus || '').toLowerCase() === 'paid';
                        const isBusy = quickUpdatingId === row.orderDocId;
                        return (
                            <div className="flex items-center justify-end gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => openPaymentModal(row)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-bold text-primary transition hover:bg-primary hover:text-white"
                                >
                                    <CreditCard size={13} />
                                    Update Payment
                                </button>
                                {!isPaid && (
                                    <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleQuickMarkPaid(row)}
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-600 hover:text-white disabled:opacity-50"
                                        title="Mark fully paid"
                                    >
                                        {isBusy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                                        Paid
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => navigate(`/orders/view/${row.orderDocId}`)}
                                    className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-gray-900"
                                    title="View order details"
                                >
                                    <Eye size={15} />
                                </button>
                            </div>
                        );
                    }}
                />

                {(orders.length >= orderLimit ||
                    (serverCounts.matching !== null && orders.length < serverCounts.matching)) && (
                    <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row">
                        <p className="text-xs font-medium text-slate-600">
                            Loaded <span className="font-bold text-slate-900">{formatNumber(orders.length)}</span>
                            {serverCounts.matching !== null ? (
                                <>
                                    {' '}
                                    of <span className="font-bold text-slate-900">{formatNumber(serverCounts.matching)}</span> matching orders
                                </>
                            ) : (
                                ' orders'
                            )}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            {[100, 250, 500].map((step) => (
                                <button
                                    key={step}
                                    type="button"
                                    disabled={loading}
                                    onClick={() => setOrderLimit((prev) => prev + step)}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
                                >
                                    {loading && <Loader2 size={12} className="animate-spin" />}
                                    +{step} More
                                </button>
                            ))}
                            {serverCounts.matching !== null && serverCounts.matching > orders.length && (
                                <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => setOrderLimit(serverCounts.matching)}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                                >
                                    {loading && <Loader2 size={12} className="animate-spin" />}
                                    Load All ({formatNumber(serverCounts.matching)})
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Update Payment Modal */}
            {modalOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
                        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                            <div>
                                <h3 className="text-lg font-bold text-gray-900">
                                    Update Payment
                                </h3>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    Order #{modalOrder.orderId} · {modalOrder.customerName}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setModalOrder(null)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSavePayment} className="mt-4 space-y-4">
                            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
                                <div>
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Total</p>
                                    <p className="text-sm font-bold text-gray-900">
                                        {formatCurrency(modalOrder.grandTotal)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Paid</p>
                                    <p className="text-sm font-bold text-emerald-700">
                                        {formatCurrency(modalOrder.paidAmount)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[10px] font-bold uppercase text-slate-400">Due</p>
                                    <p className="text-sm font-bold text-rose-600">
                                        {formatCurrency(modalOrder.balanceDue)}
                                    </p>
                                </div>
                            </div>

                            <div>
                                <label className="mb-1.5 block text-xs font-bold text-gray-700">
                                    Payment Status
                                </label>
                                <select
                                    value={modalPaymentStatus}
                                    onChange={(e) => {
                                        const next = e.target.value;
                                        setModalPaymentStatus(next);
                                        if (next === 'Paid') {
                                            setModalPaidAmount(String(modalOrder.grandTotal));
                                        }
                                    }}
                                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary"
                                >
                                    {PAYMENT_STATUS_OPTIONS.map((opt) => (
                                        <option key={opt} value={opt}>
                                            {opt}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <div className="mb-1.5 flex items-center justify-between">
                                    <label className="text-xs font-bold text-gray-700">
                                        Paid Amount
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setModalPaidAmount(String(modalOrder.grandTotal));
                                            setModalPaymentStatus('Paid');
                                        }}
                                        className="text-[11px] font-semibold text-primary hover:underline"
                                    >
                                        Fill Full Total ({formatCurrency(modalOrder.grandTotal)})
                                    </button>
                                </div>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={modalPaidAmount}
                                    onChange={(e) => setModalPaidAmount(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none focus:border-primary"
                                />
                            </div>

                            <div>
                                <label className="mb-1.5 block text-xs font-bold text-gray-700">
                                    Payment Note (optional)
                                </label>
                                <textarea
                                    rows={2}
                                    value={modalNote}
                                    onChange={(e) => setModalNote(e.target.value)}
                                    placeholder="e.g. Cash collected by driver / bank transfer ref..."
                                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-primary"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setModalOrder(null)}
                                    disabled={modalSaving}
                                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={modalSaving}
                                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                                >
                                    {modalSaving && <Loader2 size={14} className="animate-spin" />}
                                    Save Payment
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </main>
    );
}
