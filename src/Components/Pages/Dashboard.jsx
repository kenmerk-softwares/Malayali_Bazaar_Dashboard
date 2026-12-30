/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ShoppingCart,
    Users,
    Package,
    TrendingUp,
    Activity,
    ArrowUpRight,
    ArrowDownRight,
    AlertCircle,
    UserX,
    MoreHorizontal,
    Euro,
    FileText,
    Clock,
    Wallet,
    Warehouse,
    Truck
} from 'lucide-react';
import { 
    doc, 
    collection, 
    onSnapshot, 
    query, 
    orderBy, 
    limit,
    where,
    getCountFromServer
} from 'firebase/firestore';
import { db } from '../Config/Firebase';
import { formatCurrency as sharedFormatCurrency, formatNumber } from '../Shared/utils/formatters';

const formatCurrency = (val) => sharedFormatCurrency(val);

const computeMomGrowth = (current, previous) => {
    const curr = Number(current || 0);
    const prev = Number(previous || 0);
    if (prev <= 0 && curr <= 0) return { label: '0.0%', isUp: true, hasComparison: false };
    if (prev <= 0 && curr > 0) return { label: '+100%', isUp: true, hasComparison: true };
    const pct = ((curr - prev) / prev) * 100;
    const sign = pct > 0 ? '+' : '';
    return {
        label: `${sign}${pct.toFixed(1)}%`,
        isUp: pct >= 0,
        hasComparison: true,
    };
};

export default function Dashboard() {
    const navigate = useNavigate();

    // 1. Overview state
    const [overview, setOverview] = useState({
        totalOrders: 0,
        totalUsers: 0,
        totalProducts: 0,
        totalRevenue: 0,
        itemsSold: 0,
        netProfit: 0,
        costOfGoods: 0,
        totalPaid: 0,
        totalReceivables: 0,
        lowStockCount: 0,
        inventoryCostValue: 0,
        inventoryRetailValue: 0,
        totalVendorPayables: 0,
        paidOrders: 0,
        pendingPaymentOrders: 0,
    });

    // Monthly time-series comparison (current month vs previous month)
    const [monthlyComparison, setMonthlyComparison] = useState({
        current: null,
        previous: null,
    });

    // Active (in-flight) & cancelled order counts
    const [orderPipeline, setOrderPipeline] = useState({
        pendingCount: 0,
        cancelledCount: 0,
    });

    // 2. Top products state
    const [mostOrdered, setMostOrdered] = useState([]);

    // 3. Low stock state
    const [lowStock, setLowStock] = useState([]);

    // 4. Debtors state
    const [debtors, setDebtors] = useState([]);

    // Firestore listener: Overview doc
    useEffect(() => {
        const unsubscribeOverview = onSnapshot(
            doc(db, "analytics", "overview"),
            (docSnap) => {
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    setOverview({
                        totalOrders: data.totalOrders ?? 0,
                        totalUsers: data.totalUsers ?? 0,
                        totalProducts: data.totalProducts ?? 0,
                        totalRevenue: data.totalRevenue ?? 0,
                        itemsSold: data.itemsSold ?? 0,
                        netProfit: data.netProfit ?? data.totalProfit ?? 0,
                        costOfGoods: data.costOfGoods ?? 0,
                        totalPaid: data.totalPaid ?? 0,
                        totalReceivables: data.totalReceivables ?? 0,
                        lowStockCount: data.lowStockCount ?? 0,
                        inventoryCostValue: data.inventoryCostValue ?? 0,
                        inventoryRetailValue: data.inventoryRetailValue ?? 0,
                        totalVendorPayables: data.totalVendorPayables ?? 0,
                        paidOrders: data.paidOrders ?? 0,
                        pendingPaymentOrders: data.pendingPaymentOrders ?? 0,
                    });
                }
            },
            (error) => {
                console.error("Dashboard overview subscription error:", error);
            }
        );

        return () => unsubscribeOverview();
    }, []);

    // Firestore listener: Current & Previous Month from analytics_time_series
    useEffect(() => {
        const now = new Date();
        const currMonth = now.toISOString().slice(0, 7);
        const prevDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        const prevMonth = prevDate.toISOString().slice(0, 7);

        const unsubCurr = onSnapshot(
            doc(db, "analytics_time_series", `monthly_${currMonth}`),
            (snap) => {
                setMonthlyComparison((prev) => ({
                    ...prev,
                    current: snap.exists() ? snap.data() : null,
                }));
            },
            (err) => console.warn("Current month series warning:", err.message)
        );

        const unsubPrev = onSnapshot(
            doc(db, "analytics_time_series", `monthly_${prevMonth}`),
            (snap) => {
                setMonthlyComparison((prev) => ({
                    ...prev,
                    previous: snap.exists() ? snap.data() : null,
                }));
            },
            (err) => console.warn("Previous month series warning:", err.message)
        );

        return () => {
            unsubCurr();
            unsubPrev();
        };
    }, []);

    // Firestore aggregate count: Active (in-flight) & Cancelled orders via getCountFromServer
    useEffect(() => {
        let isMounted = true;

        const fetchOrderCounts = async () => {
            try {
                const pendingQuery = query(
                    collection(db, "orders"),
                    where("status", "in", ["new", "processing", "dispatch", "outfordelivery"])
                );
                const cancelledQuery = query(
                    collection(db, "orders"),
                    where("status", "==", "cancelled")
                );

                const [pendingSnap, cancelledSnap] = await Promise.all([
                    getCountFromServer(pendingQuery),
                    getCountFromServer(cancelledQuery),
                ]);

                if (isMounted) {
                    setOrderPipeline({
                        pendingCount: pendingSnap.data().count || 0,
                        cancelledCount: cancelledSnap.data().count || 0,
                    });
                }
            } catch (err) {
                console.warn("Order pipeline count warning:", err.message);
            }
        };

        fetchOrderCounts();

        return () => {
            isMounted = false;
        };
    }, [overview.totalOrders]);

    // Firestore listener: Top Products from analytics_products
    useEffect(() => {
        const topProductsQuery = query(
            collection(db, "analytics_products"),
            orderBy("quantity", "desc"),
            limit(4)
        );

        const unsubscribeProducts = onSnapshot(
            topProductsQuery,
            (snapshot) => {
                if (!snapshot.empty) {
                    const list = snapshot.docs
                        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
                        .filter((data) => Number(data.quantity || 0) > 0)
                        .map((data) => ({
                            name: data.productName || data.name || data.id,
                            orders: `${formatNumber(data.quantity || 0)} sold`,
                            price: formatCurrency(data.revenue || 0),
                            image: data.image || data.thumbnail || 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=200&h=200',
                        }));
                    setMostOrdered(list);
                } else {
                    setMostOrdered([]);
                }
            },
            (error) => {
                console.warn("Top products query error:", error.message);
            }
        );

        return () => unsubscribeProducts();
    }, []);

    // Firestore listener: Low stock products (bounded to lowest-stock items)
    useEffect(() => {
        let isMounted = true;
        let primaryUnsub = null;
        let fallbackUnsub = null;

        const handleStockSnapshot = (snapshot) => {
            if (!isMounted) return;
            if (!snapshot.empty) {
                const lowStockList = [];
                snapshot.docs.forEach((docSnap) => {
                    const data = docSnap.data();
                    const stock = Number(data.stock ?? data.productStock ?? 0);
                    const threshold = Number(data.threshold ?? data.lowStockThreshold ?? 10);
                    if (stock <= threshold) {
                        lowStockList.push({
                            name: data.productName || data.name || "Product",
                            stock,
                            threshold,
                            image: Array.isArray(data.images) && data.images[0]
                                ? data.images[0]
                                : (data.productImage || 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=200&h=200'),
                        });
                    }
                });

                lowStockList.sort((a, b) => a.stock - b.stock);
                setLowStock(lowStockList.slice(0, 4));
            } else {
                setLowStock([]);
            }
        };

        const lowStockQuery = query(
            collection(db, "products"),
            orderBy("stock", "asc"),
            limit(25)
        );

        primaryUnsub = onSnapshot(
            lowStockQuery,
            handleStockSnapshot,
            (error) => {
                console.warn("Low stock ordered query failed, falling back:", error.message);
                if (typeof primaryUnsub === "function") {
                    primaryUnsub();
                    primaryUnsub = null;
                }
                if (!isMounted) return;
                fallbackUnsub = onSnapshot(
                    query(collection(db, "products"), limit(25)),
                    handleStockSnapshot,
                    (fallbackErr) => {
                        console.warn("Products stock query warning:", fallbackErr.message);
                    }
                );
            }
        );

        return () => {
            isMounted = false;
            if (typeof primaryUnsub === "function") primaryUnsub();
            if (typeof fallbackUnsub === "function") fallbackUnsub();
        };
    }, []);

    // Firestore listener: Debtors from user_ledgers
    useEffect(() => {
        const debtorsQuery = query(
            collection(db, "user_ledgers"),
            orderBy("payableAmount", "desc"),
            limit(4)
        );

        const unsubscribeDebtors = onSnapshot(
            debtorsQuery,
            (snapshot) => {
                if (!snapshot.empty) {
                    const list = snapshot.docs
                        .map((docSnap) => {
                            const data = docSnap.data();
                            const payable = Number(data.payableAmount || 0);
                            return {
                                name: data.name || "Customer",
                                amount: formatCurrency(payable),
                                phone: data.phone || data.mobile || "—",
                                payable,
                            };
                        })
                        .filter((item) => item.payable > 0);

                    setDebtors(list.slice(0, 4));
                } else {
                    setDebtors([]);
                }
            },
            (error) => {
                console.warn("User ledgers query warning:", error.message);
            }
        );

        return () => unsubscribeDebtors();
    }, []);

    // Format top stat cards with real MoM trends & contextual sub-metrics
    const stats = useMemo(() => {
        const curr = monthlyComparison.current || {};
        const prev = monthlyComparison.previous || {};

        const orderMom = computeMomGrowth(curr.orders, prev.orders);
        const revMom = computeMomGrowth(curr.revenue, prev.revenue);
        const unitsMom = computeMomGrowth(curr.itemsSold, prev.itemsSold);
        const profitMom = computeMomGrowth(curr.profit, prev.profit);

        const profitMargin = overview.totalRevenue > 0
            ? ((overview.netProfit / overview.totalRevenue) * 100).toFixed(1)
            : '0.0';
        const avgOrderVal = overview.totalOrders > 0
            ? formatCurrency(overview.totalRevenue / overview.totalOrders)
            : formatCurrency(0);

        return [
            {
                title: 'Delivered Orders',
                value: formatNumber(overview.totalOrders || 0),
                icon: ShoppingCart,
                badge: orderMom.label,
                badgeLabel: 'vs last month',
                isUp: orderMom.isUp,
                route: '/orders',
            },
            {
                title: 'Total Customers',
                value: formatNumber(overview.totalUsers || 0),
                icon: Users,
                badge: `${formatNumber(debtors.length)} due`,
                badgeLabel: 'active debtors',
                isUp: debtors.length === 0,
                route: '/users',
            },
            {
                title: 'Total Products',
                value: formatNumber(overview.totalProducts || 0),
                icon: Package,
                badge: `${formatNumber(overview.lowStockCount || 0)} low`,
                badgeLabel: 'low stock items',
                isUp: (overview.lowStockCount || 0) === 0,
                route: '/products',
            },
            {
                title: 'Total Sales',
                value: formatCurrency(overview.totalRevenue),
                icon: Euro,
                badge: revMom.label,
                badgeLabel: `avg ${avgOrderVal}/order`,
                isUp: revMom.isUp,
                route: '/analytics',
            },
            {
                title: 'Items Sold',
                value: formatNumber(overview.itemsSold || 0),
                icon: TrendingUp,
                badge: unitsMom.label,
                badgeLabel: 'vs last month',
                isUp: unitsMom.isUp,
                route: '/analytics',
            },
            {
                title: 'Net Profit',
                value: formatCurrency(overview.netProfit),
                icon: Activity,
                badge: `${profitMargin}%`,
                badgeLabel: `margin (${profitMom.label} MoM)`,
                isUp: overview.netProfit >= 0 && profitMom.isUp,
                route: '/reports',
            },
        ];
    }, [overview, monthlyComparison, debtors.length]);

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="max-w-7xl mx-auto space-y-8">

                {/* Header Area */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Dashboard Overview
                        </h1>
                        {/* <p className="mt-1 text-xs text-secondary/70">
                            Real-time store performance, product sales, and financial summary
                        </p> */}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button 
                            type="button"
                            onClick={() => navigate('/reports')}
                            className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-tertiary/60 text-secondary rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                        >
                            <FileText size={15} />
                            <span>Financial Reports</span>
                        </button>
                        <button 
                            type="button"
                            onClick={() => navigate('/analytics')}
                            className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white rounded-xl text-sm font-semibold hover:bg-gray-800 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 active:scale-95"
                        >
                            <TrendingUp size={15} />
                            <span>Detailed Analytics</span>
                        </button>
                    </div>
                </div>

                {/* Top Stat Cards Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-6">
                    {stats.map((stat, index) => (
                        <div key={index} className="bg-white rounded-2xl shadow-sm border border-tertiary/30 p-5 hover:shadow-md hover:border-tertiary/60 transition-all group">
                            <div className="flex items-start justify-between">
                                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-gray-900 group-hover:bg-primary group-hover:text-white transition-colors duration-300 shadow-sm">
                                    <stat.icon size={20} />
                                </div>
                                <button 
                                    type="button"
                                    onClick={() => navigate(stat.route || '/analytics')}
                                    className="text-tertiary hover:text-gray-900 transition-colors"
                                    aria-label="View more details"
                                >
                                    <MoreHorizontal size={18} />
                                </button>
                            </div>
                            <div className="mt-4">
                                <h3 className="text-2xl font-bold text-gray-900">{stat.value}</h3>
                                <p className="text-xs font-bold text-secondary/70 mt-1 uppercase tracking-wide">{stat.title}</p>
                            </div>
                            <div className="mt-4 pt-4 border-t border-tertiary/20 flex items-center gap-2">
                                <span className={`flex items-center text-xs font-bold ${stat.isUp ? 'text-emerald-600 bg-emerald-50' : 'text-rose-600 bg-rose-50'} px-1.5 py-0.5 rounded-md shrink-0`}>
                                    {stat.isUp ? <ArrowUpRight size={14} className="mr-0.5" /> : <ArrowDownRight size={14} className="mr-0.5" />}
                                    {stat.badge}
                                </span>
                                <span className="text-[10px] text-secondary/60 font-medium truncate">{stat.badgeLabel}</span>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Operational & Financial Health Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <button
                        type="button"
                        onClick={() => navigate('/orders')}
                        className="flex items-center justify-between rounded-2xl border border-tertiary/30 bg-slate-50/70 p-4 text-left transition hover:bg-white hover:shadow-sm"
                    >
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-secondary/60">Active Order Pipeline</p>
                            <p className="mt-1 text-xl font-bold text-gray-900">
                                {formatNumber(orderPipeline.pendingCount)} <span className="text-xs font-semibold text-secondary/70">in progress</span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-secondary/60">
                                {formatNumber(orderPipeline.cancelledCount)} cancelled (excluded from sales)
                            </p>
                        </div>
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                            <Clock size={18} />
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate('/customer-ledger')}
                        className="flex items-center justify-between rounded-2xl border border-tertiary/30 bg-slate-50/70 p-4 text-left transition hover:bg-white hover:shadow-sm"
                    >
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-secondary/60">Collections &amp; Receivables</p>
                            <p className="mt-1 text-xl font-bold text-emerald-700">
                                {formatCurrency(overview.totalPaid)} <span className="text-xs font-semibold text-secondary/70">paid</span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-rose-600 font-medium">
                                {formatCurrency(overview.totalReceivables)} outstanding ({formatNumber(overview.pendingPaymentOrders)} unpaid)
                            </p>
                        </div>
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                            <Wallet size={18} />
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate('/products/stock')}
                        className="flex items-center justify-between rounded-2xl border border-tertiary/30 bg-slate-50/70 p-4 text-left transition hover:bg-white hover:shadow-sm"
                    >
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-secondary/60">Inventory Valuation</p>
                            <p className="mt-1 text-xl font-bold text-gray-900">
                                {formatCurrency(overview.inventoryCostValue)} <span className="text-xs font-semibold text-secondary/70">cost</span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-secondary/60">
                                Retail value: {formatCurrency(overview.inventoryRetailValue)}
                            </p>
                        </div>
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                            <Warehouse size={18} />
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate('/vendors')}
                        className="flex items-center justify-between rounded-2xl border border-tertiary/30 bg-slate-50/70 p-4 text-left transition hover:bg-white hover:shadow-sm"
                    >
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-secondary/60">Vendor Payables</p>
                            <p className="mt-1 text-xl font-bold text-gray-900">
                                {formatCurrency(overview.totalVendorPayables)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-secondary/60">
                                COGS realized: {formatCurrency(overview.costOfGoods)}
                            </p>
                        </div>
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                            <Truck size={18} />
                        </div>
                    </button>
                </div>

                {/* 3 Container Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                    {/* Container 1: Most Ordered Items */}
                    <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 p-6 flex flex-col h-full hover:shadow-md transition-shadow">
                        <div className="flex items-center justify-between mb-6">
                            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                                <TrendingUp size={20} className="text-secondary" />
                                Top Products
                            </h2>
                            <button 
                                type="button"
                                onClick={() => navigate('/analytics')}
                                className="text-xs text-gray-900 font-semibold hover:underline"
                            >
                                View All
                            </button>
                        </div>
                        <div className="flex-1 flex flex-col gap-3">
                            {mostOrdered.length > 0 ? (
                                mostOrdered.map((item, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors border border-transparent hover:border-tertiary/30 group">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-tertiary/20 flex-shrink-0 border border-tertiary/40 shadow-sm">
                                                <img
                                                    src={item.image}
                                                    alt={item.name}
                                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                />
                                            </div>
                                            <div className="flex flex-col items-start justify-start text-left truncate">
                                                <p className="text-sm font-semibold text-gray-900 truncate">{item.name}</p>
                                                <p className="text-xs text-secondary/70 mt-0.5">{item.orders}</p>
                                            </div>
                                        </div>
                                        <span className="text-sm font-bold text-gray-900 ml-2 shrink-0">{item.price}</span>
                                    </div>
                                ))
                            ) : (
                                <div className="flex flex-1 items-center justify-center py-8 text-center text-xs text-slate-400">
                                    No sales recorded yet
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Container 2: Low Stock Items */}
                    <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 p-6 flex flex-col h-full hover:shadow-md transition-shadow">
                        <div className="flex items-center justify-between mb-6">
                            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                                <AlertCircle size={20} className="text-amber-500" />
                                Low Stock Alerts
                            </h2>
                            <button 
                                type="button"
                                onClick={() => navigate('/products/stock')}
                                className="text-xs text-gray-900 font-semibold hover:underline"
                            >
                                Restock
                            </button>
                        </div>
                        <div className="flex-1 flex flex-col gap-3">
                            {lowStock.length > 0 ? (
                                lowStock.map((item, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-3 rounded-xl hover:bg-amber-50/50 transition-colors border border-transparent hover:border-amber-100 group">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-amber-50 flex-shrink-0 border border-amber-200/60 shadow-sm">
                                                <img
                                                    src={item.image}
                                                    alt={item.name}
                                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                />
                                            </div>
                                            <div className="truncate">
                                                <p className="text-sm font-semibold text-gray-900 truncate">{item.name}</p>
                                                <p className="text-xs text-secondary/70 mt-0.5">
                                                    Threshold: <span className="font-semibold text-slate-600">{item.threshold}</span>
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2.5 w-20 justify-end flex-shrink-0">
                                            <span className={`text-xs font-bold px-2 py-0.5 rounded-md min-w-[28px] text-center ${item.stock < 5 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                                                {item.stock} left
                                            </span>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="flex flex-1 items-center justify-center py-8 text-center text-xs text-slate-400">
                                    All products are sufficiently stocked
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Container 3: Debtors */}
                    <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 p-6 flex flex-col h-full hover:shadow-md transition-shadow">
                        <div className="flex items-center justify-between mb-6">
                            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                                <UserX size={20} className="text-rose-500" />
                                Outstanding Debtors
                            </h2>
                            <button 
                                type="button"
                                onClick={() => navigate('/customer-ledger')}
                                className="text-xs text-gray-900 font-semibold hover:underline"
                            >
                                View Ledger
                            </button>
                        </div>
                        <div className="flex-1 flex flex-col gap-3">
                            {debtors.length > 0 ? (
                                debtors.map((item, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-3 rounded-xl hover:bg-rose-50/50 transition-colors border border-transparent hover:border-rose-100">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center text-rose-600 font-bold shadow-sm shrink-0">
                                                {item.name.charAt(0)}
                                            </div>
                                            <div className="truncate">
                                                <p className="text-sm font-semibold text-gray-900 truncate">{item.name}</p>
                                                <p className="text-xs text-secondary/80 font-medium mt-0.5">
                                                    {item.phone}
                                                </p>
                                            </div>
                                        </div>
                                        <span className="text-sm font-bold text-rose-600 ml-2 shrink-0">{item.amount}</span>
                                    </div>
                                ))
                            ) : (
                                <div className="flex flex-1 items-center justify-center py-8 text-center text-xs text-slate-400">
                                    No outstanding customer receivables
                                </div>
                            )}
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
}
