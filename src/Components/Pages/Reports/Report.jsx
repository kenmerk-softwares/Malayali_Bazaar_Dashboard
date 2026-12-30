/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
    FaCalendarAlt,
    FaCheckCircle,
    FaFileAlt,
    FaPrint,
    FaSyncAlt,
    FaShoppingBag,
    FaChartLine,
    FaWallet,
    FaBoxOpen,
    FaReceipt,
    FaPercentage,
    FaRedoAlt,
} from "react-icons/fa";
import {
    doc,
    collection,
    limit,
    onSnapshot,
    orderBy,
    query,
    Timestamp,
    where
} from "firebase/firestore";
import { db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { useCompanyInfo } from "../../Shared/hooks/CompanyInfoContext";
import { downloadCsv } from "../../Shared/utils/csv";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";

const currency = (value) => formatCurrency(value);

const dateLabel = (value) => {
    if (!value) return "Not selected";

    const date = new Date(`${value}T00:00:00`);

    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

const toInputDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
};

function KPI({ title, value, caption, icon: Icon, iconClass }) {
    return (
        <div className="group relative overflow-hidden rounded-2xl border border-tertiary/30 bg-white p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-tertiary/60 hover:shadow-md sm:p-6">
            <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-secondary/70">
                        {title}
                    </p>

                    <h3 className="mt-3 break-words text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
                        {value}
                    </h3>

                    <p className="mt-2 text-xs font-medium text-secondary/60">
                        {caption}
                    </p>
                </div>

                <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110 ${iconClass}`}
                >
                    <Icon size={19} />
                </div>
            </div>

            <div className="pointer-events-none absolute -bottom-8 -right-6 h-20 w-20 rounded-full bg-primary/5 transition-transform duration-300 group-hover:scale-150" />
        </div>
    );
}

function SectionHeading({ number, title, description }) {
    return (
        <div className="mb-5 flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-xs font-bold text-gray-900">
                {number}
            </div>

            <div className="min-w-0">
                <h3 className="text-sm font-bold text-gray-900 sm:text-base">
                    {title}
                </h3>

                <p className="mt-1 text-xs leading-relaxed text-secondary/60">
                    {description}
                </p>
            </div>
        </div>
    );
}

function SummaryRow({ label, value, valueClass = "text-gray-900" }) {
    return (
        <div className="flex items-center justify-between gap-4 border-b border-tertiary/20 py-3 last:border-0">
            <span className="text-sm font-medium text-secondary">{label}</span>

            <span
                className={`shrink-0 text-right text-sm font-semibold ${valueClass}`}
            >
                {value}
            </span>
        </div>
    );
}

function StatusBadge({ status }) {
    const normalized = String(status || "").trim().toLowerCase();
    const statusClasses = {
        delivered: "bg-emerald-50 text-emerald-700 ring-emerald-600/10",
        completed: "bg-emerald-50 text-emerald-700 ring-emerald-600/10",
        processing: "bg-amber-50 text-amber-700 ring-amber-600/10",
        dispatch: "bg-indigo-50 text-indigo-700 ring-indigo-600/10",
        outfordelivery: "bg-blue-50 text-blue-700 ring-blue-600/10",
        "out of delivery": "bg-blue-50 text-blue-700 ring-blue-600/10",
        new: "bg-sky-50 text-sky-700 ring-sky-600/10",
        cancelled: "bg-rose-50 text-rose-700 ring-rose-600/10",
    };

    const dotClasses = {
        delivered: "bg-emerald-500",
        completed: "bg-emerald-500",
        processing: "bg-amber-500",
        dispatch: "bg-indigo-500",
        outfordelivery: "bg-blue-500",
        "out of delivery": "bg-blue-500",
        new: "bg-sky-500",
        cancelled: "bg-rose-500",
    };

    return (
        <span
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${
                statusClasses[normalized] || "bg-slate-100 text-slate-600 ring-slate-200"
            }`}
        >
            <span
                className={`h-1.5 w-1.5 rounded-full ${
                    dotClasses[normalized] || "bg-slate-400"
                }`}
            />
            {status}
        </span>
    );
}

function PaymentBadge({ status }) {
    const isPaid = String(status || "").toLowerCase() === "paid";
    return (
        <span
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${
                isPaid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
            }`}
        >
            <span className={`h-1 w-1 rounded-full ${isPaid ? "bg-emerald-500" : "bg-amber-500"}`} />
            {isPaid ? "Paid" : (status || "Pending")}
        </span>
    );
}

export default function Report() {
    const { showToast } = useToast();
    const { appName } = useCompanyInfo();
    const today = new Date();
    const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    const initialFromDate = toInputDate(firstOfMonth);
    const initialToDate = toInputDate(today);

    const [fromDate, setFromDate] = useState(initialFromDate);
    const [toDate, setToDate] = useState(initialToDate);
    const [loading, setLoading] = useState(false);

    // Live data states
    const [overviewData, setOverviewData] = useState(null);
    const [liveOrders, setLiveOrders] = useState([]);
    const [generatedRange, setGeneratedRange] = useState({
        from: initialFromDate,
        to: initialToDate,
    });

    // 1. Fetch overview summary from /analytics/overview
    useEffect(() => {
        const unsubscribe = onSnapshot(
            doc(db, "analytics", "overview"),
            (docSnap) => {
                if (docSnap.exists()) {
                    setOverviewData(docSnap.data());
                }
            },
            (error) => {
                console.warn("Analytics overview subscription warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 2. Fetch orders bounded by the selected report date range
    useEffect(() => {
        let isMounted = true;
        let primaryUnsub = null;
        let fallbackUnsub = null;

        const handleSnapshot = (snapshot) => {
            if (!isMounted) return;
            if (!snapshot.empty) {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();

                    // Safely normalize date to "YYYY-MM-DD"
                    let rawDate = data.orderDate;
                    if (!rawDate && data.createdAt?.toDate) {
                        rawDate = toInputDate(data.createdAt.toDate());
                    }
                    let cleanDate = toInputDate(new Date());
                    if (typeof rawDate === "string") {
                        cleanDate = rawDate.slice(0, 10);
                    } else if (rawDate && typeof rawDate.toDate === "function") {
                        cleanDate = toInputDate(rawDate.toDate());
                    } else if (rawDate) {
                        cleanDate = toInputDate(new Date(rawDate));
                    }

                    const items = Array.isArray(data.items) ? data.items : [];
                    const totalUnits = Number(
                        data.totalItems ??
                        items.reduce((sum, i) => sum + Number(i.quantity || 0), 0)
                    );
                    const revenue = Number(data.totalAmount ?? data.total ?? 0);
                    const grossSubtotal = Number(data.grossSubtotal ?? data.subtotal ?? revenue);
                    const tax = Number(data.taxCollected ?? data.tax ?? 0);
                    const delivery = Number(data.deliveryCharge ?? data.deliveryCharges ?? data.shipping ?? 0);
                    const discount = Number(data.discount ?? 0);
                    const coinDiscount = Number(data.coinDiscountAmount ?? 0);
                    const coinsRedeemed = Number(data.coinsRedeemed ?? 0);
                    const coinsEarned = Number(data.coinsEarned ?? 0);
                    const hasCoins = coinsRedeemed > 0 ? 1 : 0;
                    const hasPromo = (discount > 0 || Boolean(data.promoCode || data.promoCodeId)) ? 1 : 0;
                    const cogs = Number(data.costOfGoods ?? 0);
                    const profit = Number(data.netProfit ?? (revenue - cogs));
                    const isPaid = String(data.paymentStatus || "").toLowerCase() === "paid";
                    const paidAmount = Number(data.paidAmount ?? (isPaid ? revenue : 0));
                    const unpaidAmount = Math.max(0, revenue - paidAmount);

                    return {
                        id: data.orderId || docSnap.id,
                        orderDocId: data.orderDocId || docSnap.id,
                        date: cleanDate,
                        customer: data.customerName || data.customer || "Customer",
                        customerPhone: data.customerPhone || data.phone || "",
                        customerEmail: data.customerEmail || data.email || "",
                        deliveryType: data.deliveryType || "normal",
                        items: totalUnits,
                        itemList: items,
                        amount: revenue,
                        grossSubtotal,
                        taxCollected: tax,
                        deliveryCharges: delivery,
                        discounts: discount,
                        coinDiscounts: coinDiscount,
                        coinsRedeemed,
                        coinsEarned,
                        hasCoins,
                        hasPromo,
                        costOfGoods: cogs,
                        netProfit: profit,
                        status: data.status || "delivered",
                        paymentMethod: data.paymentMethod || "Cash on Delivery",
                        paymentStatus: data.paymentStatus || (String(data.status || "").toLowerCase() === "delivered" ? "Paid" : "Pending"),
                        paidAmount,
                        unpaidAmount,
                    };
                });

                list.sort((a, b) => b.date.localeCompare(a.date));
                setLiveOrders(list);
            } else {
                setLiveOrders([]);
            }
        };

        const startDate = new Date(`${generatedRange.from}T00:00:00`);
        const endDate = new Date(`${generatedRange.to}T23:59:59.999`);
        const hasValidRange = !Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime());

        const boundedQuery = hasValidRange
            ? query(
                collection(db, "orders"),
                where("createdAt", ">=", Timestamp.fromDate(startDate)),
                where("createdAt", "<=", Timestamp.fromDate(endDate)),
                orderBy("createdAt", "desc"),
                limit(500)
            )
            : query(
                collection(db, "orders"),
                orderBy("createdAt", "desc"),
                limit(500)
            );

        primaryUnsub = onSnapshot(
            boundedQuery,
            handleSnapshot,
            (error) => {
                console.warn("Bounded orders report query failed, falling back:", error.message);
                if (typeof primaryUnsub === "function") {
                    primaryUnsub();
                    primaryUnsub = null;
                }
                if (!isMounted) return;
                fallbackUnsub = onSnapshot(
                    query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(500)),
                    handleSnapshot,
                    (fallbackErr) => {
                        console.warn("Orders subscription warning:", fallbackErr.message);
                    }
                );
            }
        );

        return () => {
            isMounted = false;
            if (typeof primaryUnsub === "function") primaryUnsub();
            if (typeof fallbackUnsub === "function") fallbackUnsub();
        };
    }, [generatedRange.from, generatedRange.to]);

    const report = useMemo(() => {
        const filteredOrders = liveOrders.filter(
            (order) =>
                order.date >= generatedRange.from &&
                order.date <= generatedRange.to
        );

        const isCancelled = (status) =>
            String(status || "").trim().toLowerCase() === "cancelled";

        const soldOrders = filteredOrders.filter((o) => !isCancelled(o.status));
        const cancelledOrders = filteredOrders.filter((o) => isCancelled(o.status));

        const totalRevenue = soldOrders.reduce((sum, o) => sum + o.amount, 0);
        const netProfit = soldOrders.reduce((sum, o) => sum + o.netProfit, 0);
        const totalOrders = soldOrders.length;
        const itemsSold = soldOrders.reduce((sum, o) => sum + o.items, 0);
        const grossSubtotal = soldOrders.reduce((sum, o) => sum + o.grossSubtotal, 0);
        const taxCollected = soldOrders.reduce((sum, o) => sum + o.taxCollected, 0);
        const deliveryCharges = soldOrders.reduce((sum, o) => sum + o.deliveryCharges, 0);
        const discounts = soldOrders.reduce((sum, o) => sum + o.discounts, 0);
        const coinDiscounts = soldOrders.reduce((sum, o) => sum + o.coinDiscounts, 0);
        const coinsRedeemed = soldOrders.reduce((sum, o) => sum + o.coinsRedeemed, 0);
        const coinsEarned = soldOrders.reduce((sum, o) => sum + o.coinsEarned, 0);
        const ordersWithCoins = soldOrders.reduce((sum, o) => sum + o.hasCoins, 0);
        const ordersWithPromo = soldOrders.reduce((sum, o) => sum + o.hasPromo, 0);
        const costOfGoods = soldOrders.reduce((sum, o) => sum + o.costOfGoods, 0);
        const totalPaid = soldOrders.reduce((sum, o) => sum + o.paidAmount, 0);
        const totalReceivables = soldOrders.reduce((sum, o) => sum + o.unpaidAmount, 0);
        const cancelledCount = cancelledOrders.length;
        const cancelledAmount = cancelledOrders.reduce((sum, o) => sum + o.amount, 0);

        return {
            totalRevenue,
            netProfit,
            totalOrders,
            itemsSold,
            grossSubtotal,
            taxCollected,
            deliveryCharges,
            discounts,
            coinDiscounts,
            coinsRedeemed,
            coinsEarned,
            ordersWithCoins,
            ordersWithPromo,
            costOfGoods,
            totalPaid,
            totalReceivables,
            cancelledCount,
            cancelledAmount,
            filteredOrders,
        };
    }, [generatedRange, liveOrders]);

    const handleGenerate = () => {
        if (loading) return;

        if (!fromDate || !toDate) {
            showToast("Please select both the start date and end date.", "error");
            return;
        }

        if (fromDate > toDate) {
            showToast(
                "The start date must be earlier than or equal to the end date.",
                "error"
            );
            return;
        }

        setLoading(true);

        window.setTimeout(() => {
            setGeneratedRange({
                from: fromDate,
                to: toDate,
            });

            setLoading(false);
        }, 300);
    };

    const handleReset = () => {
        if (loading) return;

        setFromDate(initialFromDate);
        setToDate(initialToDate);

        setGeneratedRange({
            from: initialFromDate,
            to: initialToDate,
        });
    };

    const hasLiveOrders = liveOrders.length > 0;
    const activeRevenue = hasLiveOrders ? report.totalRevenue : (overviewData?.totalRevenue || 0);
    const activeProfit = hasLiveOrders ? report.netProfit : (overviewData?.netProfit ?? overviewData?.totalProfit ?? 0);
    const activeOrders = hasLiveOrders ? report.totalOrders : (overviewData?.totalOrders || 0);
    const activeItems = hasLiveOrders ? report.itemsSold : (overviewData?.itemsSold || 0);
    const activeGross = hasLiveOrders ? report.grossSubtotal : (overviewData?.grossSubtotal || activeRevenue);
    const activeTax = hasLiveOrders ? report.taxCollected : (overviewData?.taxCollected || 0);
    const activeDelivery = hasLiveOrders ? report.deliveryCharges : (overviewData?.deliveryCharges || 0);
    const activeDiscounts = hasLiveOrders ? report.discounts : (overviewData?.discounts || 0);
    const activeCoinDiscounts = hasLiveOrders ? report.coinDiscounts : (overviewData?.coinDiscounts || 0);
    const activeCoinsRedeemed = hasLiveOrders ? report.coinsRedeemed : (overviewData?.coinsRedeemed || 0);
    const activeCoinsEarned = hasLiveOrders ? report.coinsEarned : (overviewData?.coinsEarned || 0);
    const activeOrdersWithCoins = hasLiveOrders ? report.ordersWithCoins : (overviewData?.ordersWithCoins || 0);
    const activeOrdersWithPromo = hasLiveOrders ? report.ordersWithPromo : (overviewData?.ordersWithPromo || 0);
    const activeCogs = hasLiveOrders ? report.costOfGoods : (overviewData?.costOfGoods || 0);
    const activePaid = hasLiveOrders ? report.totalPaid : (overviewData?.totalPaid ?? 0);
    const activeReceivables = hasLiveOrders ? report.totalReceivables : (overviewData?.totalReceivables || 0);

    const exportCsv = () => {
        const rows = [
            [`${appName} - Financial Report`],
            [
                "Period",
                dateLabel(generatedRange.from),
                "to",
                dateLabel(generatedRange.to),
            ],
            [],
            ["Financial Metric", "Value (€)"],
            ["Total Sales Revenue", activeRevenue],
            ["Net Profit", activeProfit],
            ["Total Orders Processed", activeOrders],
            ["Total Items Sold", activeItems],
            ["Gross Subtotal", activeGross],
            ["Tax Collected", activeTax],
            ["Delivery Charges", activeDelivery],
            ["Promo Discounts Applied", activeDiscounts],
            ["Super Coins Discounts", activeCoinDiscounts],
            ["Super Coins Redeemed", activeCoinsRedeemed],
            ["Super Coins Earned", activeCoinsEarned],
            ["Orders with Promo Code", activeOrdersWithPromo],
            ["Orders with Super Coins", activeOrdersWithCoins],
            ["Cost of Goods Sold (COGS)", activeCogs],
            ["Total Paid Collected", activePaid],
            ["Total Outstanding Receivables", activeReceivables],
            [],
            [
                "Order ID",
                "Date",
                "Customer",
                "Delivery Type",
                "Payment Method",
                "Payment Status",
                "Items Count",
                "Gross Subtotal",
                "Tax",
                "Delivery Fee",
                "Promo Discount",
                "Coin Discount",
                "Coins Redeemed",
                "Coins Earned",
                "Total Amount",
                "COGS",
                "Net Profit",
                "Status",
            ],
            ...report.filteredOrders.map((order) => [
                order.id,
                order.date,
                order.customer,
                order.deliveryType,
                order.paymentMethod,
                order.paymentStatus,
                order.items,
                order.grossSubtotal,
                order.taxCollected,
                order.deliveryCharges,
                order.discounts,
                order.coinDiscounts,
                order.coinsRedeemed,
                order.coinsEarned,
                order.amount,
                order.costOfGoods,
                order.netProfit,
                order.status,
            ]),
        ];

        downloadCsv(rows, `financial-report-${generatedRange.from}-to-${generatedRange.to}.csv`);
    };

    const kpis = [
        {
            title: "Total Sales Revenue",
            value: currency(activeRevenue),
            caption: "Revenue for selected period",
            icon: FaWallet,
            iconClass: "bg-primary/15 text-gray-900",
        },
        {
            title: "Net Profit",
            value: currency(activeProfit),
            caption: "After product costs",
            icon: FaChartLine,
            iconClass: "bg-emerald-50 text-emerald-700",
        },
        {
            title: "Total Orders",
            value: formatNumber(activeOrders),
            caption: report.cancelledCount > 0
                ? `${formatNumber(activeItems)} items sold · ${formatNumber(report.cancelledCount)} cancelled`
                : `${formatNumber(activeItems)} items sold`,
            icon: FaShoppingBag,
            iconClass: "bg-tertiary/30 text-secondary",
        },
        {
            title: "Average Order Value",
            value: currency(
                activeOrders
                    ? activeRevenue / activeOrders
                    : 0
            ),
            caption: "Revenue per order",
            icon: FaCheckCircle,
            iconClass: "bg-amber-50 text-amber-700",
        },
    ];

    const profitMargin = activeRevenue
        ? (activeProfit / activeRevenue) * 100
        : 0;

    return (
        <main className="page-container min-h-screen bg-slate-50 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
            <div className="mx-auto max-w-[1440px] space-y-7">

                {/* Page heading and date filters */}
                <header className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between print:hidden">
                    <div>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Financial Reports
                        </h1>
                        <p className="mt-1 text-xs text-secondary/70">
                            Comprehensive P&L breakdown, tax, shipping, and transaction audits
                        </p>
                    </div>

                    <div className="flex flex-wrap items-end gap-3">
                        <label className="flex min-w-[140px] flex-1 flex-col gap-2 sm:flex-none">
                            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-secondary/70">
                                <FaCalendarAlt size={12} />
                                From date
                            </span>

                            <input
                                type="date"
                                value={fromDate}
                                max={toDate || undefined}
                                onChange={(event) => setFromDate(event.target.value)}
                                className="h-10 w-full rounded-xl border border-tertiary/40 bg-white px-3 text-sm font-medium text-gray-800 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10 sm:w-[165px]"
                            />
                        </label>

                        <label className="flex min-w-[140px] flex-1 flex-col gap-2 sm:flex-none">
                            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-secondary/70">
                                <FaCalendarAlt size={12} />
                                To date
                            </span>

                            <input
                                type="date"
                                value={toDate}
                                min={fromDate || undefined}
                                onChange={(event) => setToDate(event.target.value)}
                                className="h-10 w-full rounded-xl border border-tertiary/40 bg-white px-3 text-sm font-medium text-gray-800 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10 sm:w-[165px]"
                            />
                        </label>

                        <button
                            type="button"
                            onClick={handleGenerate}
                            disabled={loading}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-gray-800 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <FaSyncAlt
                                size={12}
                                className={loading ? "animate-spin" : ""}
                            />
                            {loading ? "Generating..." : "Generate"}
                        </button>

                        <button
                            type="button"
                            onClick={exportCsv}
                            className="inline-flex h-10 items-center gap-2 rounded-xl border border-tertiary/40 bg-white px-4 text-xs font-bold text-secondary shadow-sm transition hover:bg-slate-100 hover:text-gray-900"
                        >
                            <FaFileAlt size={14} />
                            Export CSV
                        </button>

                        <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex h-10 items-center gap-2 rounded-xl bg-gray-900 px-4 text-xs font-bold text-white shadow-sm transition hover:bg-gray-800 active:scale-95"
                        >
                            <FaPrint size={14} />
                            Print Report
                        </button>

                        <button
                            type="button"
                            onClick={handleReset}
                            disabled={loading}
                            title="Reset date range"
                            aria-label="Reset date range"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-tertiary/40 bg-white text-secondary transition hover:bg-slate-100 hover:text-gray-900 disabled:opacity-50"
                        >
                            <FaRedoAlt size={13} />
                        </button>
                    </div>
                </header>

                {/* KPI cards */}
                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
                    {kpis.map((kpi) => (
                        <KPI key={kpi.title} {...kpi} />
                    ))}
                </section>

                {/* Main report card */}
                <section
                    className={`overflow-hidden rounded-2xl border border-tertiary/30 bg-white shadow-sm print:rounded-none print:border-0 print:shadow-none ${
                        loading ? "opacity-60" : ""
                    }`}
                >
                    <div className="space-y-8 p-5 sm:p-8">
                        {loading && (
                            <div className="flex items-center justify-center gap-3 rounded-xl border border-tertiary/30 bg-slate-50 py-4 text-sm font-semibold text-secondary">
                                <FaSyncAlt size={15} className="animate-spin" />
                                Updating report preview...
                            </div>
                        )}

                        {/* Operational overview */}
                        <section>
                            <SectionHeading
                                number="01"
                                title="Operational overview"
                                description="High-level order count and sales volume for the selected timeframe."
                            />

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                <div className="rounded-xl border border-tertiary/30 bg-slate-50/70 p-4 transition hover:bg-white hover:shadow-sm">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-secondary/70">
                                            Orders processed
                                        </span>
                                        <FaShoppingBag size={15} className="text-secondary/50" />
                                    </div>

                                    <p className="mt-3 text-2xl font-bold text-gray-900">
                                        {formatNumber(activeOrders)}
                                    </p>

                                    <p className="mt-1 text-[11px] text-secondary/60">
                                        Active &amp; delivered orders (excl. cancelled)
                                    </p>
                                </div>

                                <div className="rounded-xl border border-tertiary/30 bg-slate-50/70 p-4 transition hover:bg-white hover:shadow-sm">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-secondary/70">
                                            Items sold
                                        </span>
                                        <FaBoxOpen size={15} className="text-secondary/50" />
                                    </div>

                                    <p className="mt-3 text-2xl font-bold text-gray-900">
                                        {formatNumber(activeItems)}
                                    </p>

                                    <p className="mt-1 text-[11px] text-secondary/60">
                                        Total quantity sold
                                    </p>
                                </div>

                                <div className="rounded-xl border border-tertiary/30 bg-slate-50/70 p-4 transition hover:bg-white hover:shadow-sm">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-secondary/70">
                                            Average order value
                                        </span>
                                        <FaReceipt size={15} className="text-secondary/50" />
                                    </div>

                                    <p className="mt-3 break-words text-2xl font-bold text-gray-900">
                                        {currency(
                                            activeOrders
                                                ? activeRevenue / activeOrders
                                                : 0
                                        )}
                                    </p>

                                    <p className="mt-1 text-[11px] text-secondary/60">
                                        Revenue per order
                                    </p>
                                </div>

                                <div className="rounded-xl border border-rose-200/70 bg-rose-50/40 p-4 transition hover:bg-white hover:shadow-sm">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-rose-700/80">
                                            Cancelled / Returned
                                        </span>
                                        <FaReceipt size={15} className="text-rose-400" />
                                    </div>

                                    <p className="mt-3 text-2xl font-bold text-rose-700">
                                        {formatNumber(report.cancelledCount)}
                                    </p>

                                    <p className="mt-1 text-[11px] text-rose-600/80">
                                        {currency(report.cancelledAmount)} excluded from sales
                                    </p>
                                </div>
                            </div>
                        </section>

                        {/* Revenue and profitability */}
                        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                            <div className="rounded-2xl border border-tertiary/30 p-5 sm:p-6">
                                <SectionHeading
                                    number="02"
                                    title="Revenue breakdown"
                                    description="A detailed view of sales and revenue adjustments."
                                />

                                <SummaryRow
                                    label="Gross subtotal"
                                    value={currency(activeGross)}
                                />

                                <SummaryRow
                                    label="Tax collected"
                                    value={`+${currency(activeTax)}`}
                                />

                                <SummaryRow
                                    label="Delivery charges"
                                    value={`+${currency(activeDelivery)}`}
                                />

                                <SummaryRow
                                    label="Promo discounts applied"
                                    value={`−${currency(activeDiscounts)}`}
                                    valueClass="text-rose-600"
                                />

                                <SummaryRow
                                    label="Super Coins discounts"
                                    value={`−${currency(activeCoinDiscounts)}`}
                                    valueClass="text-rose-600"
                                />

                                <SummaryRow
                                    label="Super Coins redeemed"
                                    value={`${formatNumber(activeCoinsRedeemed)} coins (${formatNumber(activeOrdersWithCoins)} orders)`}
                                />

                                <SummaryRow
                                    label="Super Coins earned"
                                    value={`+${formatNumber(activeCoinsEarned)} coins`}
                                    valueClass="text-emerald-700"
                                />

                                <SummaryRow
                                    label="Promo code orders"
                                    value={`${formatNumber(activeOrdersWithPromo)} orders`}
                                />

                                <SummaryRow
                                    label="Paid amount collected"
                                    value={currency(activePaid)}
                                    valueClass="text-emerald-700"
                                />

                                <SummaryRow
                                    label="Outstanding receivables"
                                    value={currency(activeReceivables)}
                                    valueClass={activeReceivables > 0 ? "text-amber-700" : "text-gray-500"}
                                />

                                <div className="mt-4 rounded-xl bg-primary/15 p-4">
                                    <div className="flex items-center justify-between gap-4">
                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-700">
                                                Total sales revenue
                                            </p>

                                            <p className="mt-1 text-xs text-secondary/70">
                                                Reported sales
                                            </p>
                                        </div>

                                        <p className="break-words text-right text-lg font-bold text-gray-900 sm:text-xl">
                                            {currency(activeRevenue)}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-tertiary/30 p-5 sm:p-6">
                                <SectionHeading
                                    number="03"
                                    title="Profitability summary"
                                    description="Understand revenue, product costs, and profit."
                                />

                                <div className="rounded-xl bg-slate-50 p-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-semibold text-secondary/70">
                                                Net profit
                                            </p>

                                            <p className="mt-2 break-words text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
                                                {currency(activeProfit)}
                                            </p>
                                        </div>

                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                                            <FaChartLine size={18} />
                                        </div>
                                    </div>

                                    <div className="mt-5 flex items-center justify-between gap-3">
                                        <span className="text-xs font-medium text-secondary/70">
                                            Profit margin
                                        </span>

                                        <span className="text-sm font-bold text-emerald-700">
                                            {profitMargin.toFixed(2)}%
                                        </span>
                                    </div>

                                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200">
                                        <div
                                            className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                                            style={{
                                                width: `${Math.min(
                                                    Math.max(profitMargin, 0),
                                                    100
                                                )}%`,
                                            }}
                                        />
                                    </div>
                                </div>

                                <div className="mt-4">
                                    <SummaryRow
                                        label="Total sales revenue"
                                        value={currency(activeRevenue)}
                                    />

                                    <SummaryRow
                                        label="Cost of goods sold"
                                        value={currency(activeCogs)}
                                        valueClass="text-rose-600"
                                    />

                                    <SummaryRow
                                        label="Net profit"
                                        value={currency(activeProfit)}
                                        valueClass="text-emerald-700"
                                    />
                                </div>

                                <div className="mt-4 flex items-start gap-3 rounded-xl border border-tertiary/30 p-3.5">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-gray-900">
                                        <FaPercentage size={15} />
                                    </div>

                                    <div>
                                        <p className="text-xs font-bold text-gray-900">
                                            Profit performance
                                        </p>

                                        <p className="mt-1 text-[11px] leading-relaxed text-secondary/70">
                                            Net profit represents approximately{" "}
                                            {profitMargin.toFixed(2)}% of reported sales revenue.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </section>

                        {/* Recent orders */}
                        <section>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                <SectionHeading
                                    number="04"
                                    title="Recent orders"
                                    description="Line-item audit of orders falling within the selected date range."
                                />

                                <span className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-tertiary/30 bg-slate-50 px-3 py-2 text-xs font-semibold text-secondary">
                                    <FaReceipt size={12} />
                                    {report.filteredOrders.length} records in range
                                </span>
                            </div>

                            <div className="overflow-hidden rounded-xl border border-tertiary/30">
                                <div className="overflow-x-auto">
                                    <table className="w-full min-w-[720px] text-left text-sm">
                                        <thead className="bg-slate-50">
                                            <tr className="text-[10px] font-bold uppercase tracking-wider text-secondary/70">
                                                <th className="px-5 py-4">Order details</th>
                                                <th className="px-4 py-4">Date</th>
                                                <th className="px-4 py-4">Customer</th>
                                                <th className="px-4 py-4 text-center">Items</th>
                                                <th className="px-4 py-4 text-right">Amount</th>
                                                <th className="px-4 py-4 text-center">Payment</th>
                                                <th className="px-5 py-4">Status</th>
                                            </tr>
                                        </thead>

                                        <tbody className="divide-y divide-tertiary/20">
                                            {report.filteredOrders.length > 0 ? (
                                                report.filteredOrders.map((order) => (
                                                    <tr
                                                        key={order.id}
                                                        className="transition-colors hover:bg-slate-50/80"
                                                    >
                                                        <td className="px-5 py-4">
                                                            <div className="flex items-center gap-3">
                                                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-gray-900">
                                                                    <FaShoppingBag size={14} />
                                                                </div>

                                                                <div>
                                                                    <p className="font-bold text-gray-900">
                                                                        {order.id}
                                                                    </p>

                                                                    <p className="mt-0.5 text-[10px] font-semibold uppercase text-secondary/60">
                                                                        {order.deliveryType || "Order"}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </td>

                                                        <td className="whitespace-nowrap px-4 py-4 text-xs font-medium text-secondary">
                                                            {dateLabel(order.date)}
                                                        </td>

                                                        <td className="px-4 py-4">
                                                            <p className="font-semibold text-gray-800">
                                                                {order.customer}
                                                            </p>
                                                            {order.customerPhone && (
                                                                <p className="text-[10px] text-secondary/60">
                                                                    {order.customerPhone}
                                                                </p>
                                                            )}
                                                        </td>

                                                        <td className="px-4 py-4 text-center text-xs font-semibold text-secondary">
                                                            {order.items}
                                                        </td>

                                                        <td className="whitespace-nowrap px-4 py-4 text-right">
                                                            {String(order.status || "").toLowerCase() === "cancelled" ? (
                                                                <>
                                                                    <p className="font-semibold text-gray-400 line-through">
                                                                        {currency(order.amount)}
                                                                    </p>
                                                                    <p className="text-[10px] font-medium text-rose-500">
                                                                        Returned · Not counted
                                                                    </p>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <p className="font-bold text-gray-900">
                                                                        {currency(order.amount)}
                                                                    </p>
                                                                    {order.costOfGoods > 0 && (
                                                                        <p className="text-[10px] font-medium text-emerald-600">
                                                                            Profit: {currency(order.netProfit)}
                                                                        </p>
                                                                    )}
                                                                </>
                                                            )}
                                                        </td>

                                                        <td className="whitespace-nowrap px-4 py-4 text-center">
                                                            <PaymentBadge status={order.paymentStatus} />
                                                        </td>

                                                        <td className="px-5 py-4">
                                                            <StatusBadge status={order.status} />
                                                        </td>
                                                    </tr>
                                                ))
                                            ) : (
                                                <tr>
                                                    <td colSpan={7} className="px-5 py-14 text-center">
                                                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-secondary/60">
                                                            <FaReceipt size={20} />
                                                        </div>

                                                        <p className="mt-4 text-sm font-bold text-gray-900">
                                                            No orders found
                                                        </p>

                                                        <p className="mt-1 text-xs text-secondary/60">
                                                            Select a different date range to view orders.
                                                        </p>
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>

                                <div className="flex flex-col gap-2 border-t border-tertiary/30 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                                    <p className="text-[11px] text-secondary/60">
                                        Displaying {report.filteredOrders.length} order records for the period {dateLabel(generatedRange.from)} to {dateLabel(generatedRange.to)}.
                                    </p>

                                    <div className="flex items-center gap-2 text-[11px] font-semibold text-secondary/70">
                                        <FaReceipt size={12} />
                                        Order status audit
                                    </div>
                                </div>
                            </div>
                        </section>

                        {/* Footer */}
                        <footer className="flex flex-col gap-2 border-t border-tertiary/30 pt-5 text-[11px] text-secondary/60 sm:flex-row sm:items-center sm:justify-between">
                            <p>{appName} · Financial Report</p>

                            <p>
                                {dateLabel(generatedRange.from)} –{" "}
                                {dateLabel(generatedRange.to)}
                            </p>
                        </footer>
                    </div>
                </section>
            </div>

            {/* Print-only adjustments */}
            <style>{`
        @media print {
          @page {
            size: auto;
            margin: 12mm;
          }

          html,
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          aside,
          nav,
          .sidebar,
          #sidebar,
          .print\\:hidden {
            display: none !important;
          }

          main,
          .page-container {
            width: 100% !important;
            min-height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }

          main > div {
            max-width: none !important;
            margin: 0 !important;
          }

          button {
            display: none !important;
          }

          .shadow-sm,
          .shadow-md,
          .shadow-lg {
            box-shadow: none !important;
          }

          .overflow-x-auto {
            overflow: visible !important;
          }

          table {
            width: 100% !important;
          }

          thead {
            display: table-header-group;
          }

          tr {
            break-inside: avoid;
          }
        }
      `}</style>
        </main>
    );
}
