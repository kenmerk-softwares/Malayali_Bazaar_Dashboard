import React, { useEffect, useMemo, useState } from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import {
    FaArrowDown,
    FaArrowUp,
    FaBox,
    FaCalendarAlt,
    FaChartLine,
    FaDownload,
    FaFileInvoiceDollar,
    FaHandHoldingUsd,
    FaIndustry,
    FaMoneyBillWave,
    FaReceipt,
    FaShoppingBag,
    FaTruck,
    FaWallet,
    FaWarehouse,
} from "react-icons/fa";
import { 
    doc, 
    collection, 
    limit,
    onSnapshot, 
    query, 
    orderBy 
} from "firebase/firestore";
import { db } from "../../Config/Firebase";
import { useCompanyInfo } from "../../Shared/hooks/CompanyInfoContext";
import { downloadCsv } from "../../Shared/utils/csv";
import { formatCurrency, formatNumber } from "../../Shared/utils/formatters";

// ── Helpers ───────────────────────────────────────────────────────
const currency = (v) =>
    formatCurrency(v, { maximumFractionDigits: 0 });

// ── Tooltip ───────────────────────────────────────────────────────
const ChartTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
            <p className="mb-2 border-b border-slate-100 pb-2 text-sm font-bold text-gray-900">{label}</p>
            {payload.map((e) => (
                <p key={e.dataKey} className="my-1 text-xs font-semibold" style={{ color: e.color }}>
                    {e.name}: {currency(e.value)}
                </p>
            ))}
        </div>
    );
};

// ── MetricCard ────────────────────────────────────────────────────
function MetricCard({ title, value, detail, trend, isUp, icon: Icon, iconBg, iconColor }) {
    return (
        <div className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-200 hover:border-indigo-200 hover:shadow-md">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
                    <h3 className="mt-2 text-2xl font-extrabold text-slate-900">{value}</h3>
                </div>
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
                    <Icon size={20} className={iconColor} />
                </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <span className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-xs font-bold ${isUp ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                    {isUp ? <FaArrowUp size={11} /> : <FaArrowDown size={11} />}
                    {trend}
                </span>
                <span className="text-[11px] text-slate-400">{detail}</span>
            </div>
        </div>
    );
}

// ── AnalyticsChart ────────────────────────────────────────────────
function AnalyticsChart({ title, subtitle, data, revColor, profColor }) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md sm:p-6">
            <div className="mb-5">
                <h2 className="text-base font-bold text-slate-900">{title}</h2>
                <p className="mt-1 text-xs text-slate-400">{subtitle}</p>
            </div>
            <div className="h-[280px] w-full">
                {data && data.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={4}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#f0f4f8" vertical={false} />
                            <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fill: "#94a3b8", fontSize: 12 }} dy={6} />
                            <YAxis
                                axisLine={false} tickLine={false}
                                tick={{ fill: "#cbd5e1", fontSize: 11 }}
                                tickFormatter={(v) => v >= 1000 ? `€${Math.round(v / 1000)}k` : `€${v}`}
                                width={54}
                            />
                            <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f8fafc", radius: 6 }} />
                            <Legend verticalAlign="bottom" height={32} iconType="circle" wrapperStyle={{ fontSize: "12px", color: "#64748b" }} />
                            <Bar dataKey="revenue" name="Revenue" fill={revColor} radius={[6, 6, 0, 0]} maxBarSize={28} />
                            <Bar dataKey="profit"  name="Profit"  fill={profColor} radius={[6, 6, 0, 0]} maxBarSize={28} />
                        </BarChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="flex h-full flex-col items-center justify-center text-center text-slate-400">
                        <FaChartLine size={28} className="text-slate-300" />
                        <p className="mt-2 text-xs font-medium">No performance data recorded for this timeframe</p>
                    </div>
                )}
            </div>
        </div>
    );
}

// ── Main component ────────────────────────────────────────────────
export default function Analytics() {
    const { appName } = useCompanyInfo();
    const [period, setPeriod] = useState("6months");

    // Live Firestore data states
    const [overviewData, setOverviewData] = useState(null);
    const [weeklyData, setWeeklyData] = useState([]);
    const [monthlyData, setMonthlyData] = useState([]);
    const [productsData, setProductsData] = useState([]);
    const [vendorsData, setVendorsData] = useState([]);
    const [billsData, setBillsData] = useState([]);

    // 1. Fetch overview document from /analytics/overview
    useEffect(() => {
        const unsubscribe = onSnapshot(
            doc(db, "analytics", "overview"),
            (docSnap) => {
                if (docSnap.exists()) {
                    setOverviewData(docSnap.data());
                }
            },
            (error) => {
                console.warn("Analytics overview subscription error:", error.message);
            }
        );
        return () => unsubscribe();
    }, []);

    // 4. Fetch vendor/distributor analytics from /analytics_vendors
    useEffect(() => {
        const vendorsQuery = query(
            collection(db, "analytics_vendors"),
            orderBy("realizedProfit", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            vendorsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        name: data.name || data.companyName || docSnap.id,
                        companyName: data.companyName || "",
                        billCount: Number(data.billCount || 0),
                        totalPurchases: Number(data.totalPurchases || 0),
                        totalPaid: Number(data.totalPaid || 0),
                        balanceDue: Number(data.balanceDue || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setVendorsData(list);
            },
            (error) => {
                console.warn("Analytics vendors query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 5. Fetch purchase bill ROI analytics from /analytics_purchase_bills
    useEffect(() => {
        const billsQuery = query(
            collection(db, "analytics_purchase_bills"),
            orderBy("updatedAt", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            billsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        billNo: data.billNo || docSnap.id,
                        vendorName: data.vendorName || "—",
                        totalAmount: Number(data.totalAmount || 0),
                        purchasedUnits: Number(data.purchasedUnits || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setBillsData(list);
            },
            (error) => {
                console.warn("Analytics purchase bills query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 2. Fetch daily & monthly time-series from /analytics_time_series (bounded)
    useEffect(() => {
        const unsubscribe = onSnapshot(
            query(collection(db, "analytics_time_series"), limit(60)),
            (snapshot) => {
                if (!snapshot.empty) {
                    const daily = [];
                    const monthly = [];

                    snapshot.docs.forEach((docSnap) => {
                        const data = docSnap.data();
                        const id = docSnap.id;

                        if (id.startsWith("daily_") || data.date) {
                            daily.push({
                                id,
                                date: data.date || id.replace("daily_", ""),
                                time: data.dayOfWeek || (data.date ? new Date(data.date).toLocaleDateString("en-US", { weekday: "short" }) : "Day"),
                                revenue: Number(data.revenue || 0),
                                profit: Number(data.profit || 0),
                                orders: Number(data.orders || 0),
                            });
                        } else if (id.startsWith("monthly_") || data.month) {
                            monthly.push({
                                id,
                                month: data.month || id.replace("monthly_", ""),
                                time: data.time || (data.month ? new Date(`${data.month}-01`).toLocaleString("en-US", { month: "short" }) : "Month"),
                                revenue: Number(data.revenue || 0),
                                profit: Number(data.profit || 0),
                                orders: Number(data.orders || 0),
                            });
                        }
                    });

                    if (daily.length > 0) {
                        daily.sort((a, b) => a.date.localeCompare(b.date));
                        setWeeklyData(daily.slice(-7));
                    }

                    if (monthly.length > 0) {
                        monthly.sort((a, b) => a.month.localeCompare(b.month));
                        setMonthlyData(monthly);
                    }
                }
            },
            (error) => {
                console.warn("Analytics time-series subscription warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 4. Fetch vendor/distributor analytics from /analytics_vendors
    useEffect(() => {
        const vendorsQuery = query(
            collection(db, "analytics_vendors"),
            orderBy("realizedProfit", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            vendorsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        name: data.name || data.companyName || docSnap.id,
                        companyName: data.companyName || "",
                        billCount: Number(data.billCount || 0),
                        totalPurchases: Number(data.totalPurchases || 0),
                        totalPaid: Number(data.totalPaid || 0),
                        balanceDue: Number(data.balanceDue || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setVendorsData(list);
            },
            (error) => {
                console.warn("Analytics vendors query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 5. Fetch purchase bill ROI analytics from /analytics_purchase_bills
    useEffect(() => {
        const billsQuery = query(
            collection(db, "analytics_purchase_bills"),
            orderBy("updatedAt", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            billsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        billNo: data.billNo || docSnap.id,
                        vendorName: data.vendorName || "—",
                        totalAmount: Number(data.totalAmount || 0),
                        purchasedUnits: Number(data.purchasedUnits || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setBillsData(list);
            },
            (error) => {
                console.warn("Analytics purchase bills query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 3. Fetch product-wise sales analytics from /analytics_products (bounded)
    useEffect(() => {
        const productsQuery = query(
            collection(db, "analytics_products"),
            orderBy("revenue", "desc"),
            limit(100)
        );

        const unsubscribe = onSnapshot(
            productsQuery,
            (snapshot) => {
                if (!snapshot.empty) {
                    const list = snapshot.docs.map((docSnap) => {
                        const data = docSnap.data();
                        return {
                            id: docSnap.id,
                            name: data.productName || data.name || docSnap.id,
                            sku: data.sku || "",
                            unit: data.unit || "",
                            image: data.image || data.thumbnail || "",
                            quantity: Number(data.quantity || 0),
                            revenue: Number(data.revenue || 0),
                            costOfGoods: Number(data.costOfGoods || 0),
                            profit: Number(data.profit || 0),
                            currentStock: Number(data.currentStock || 0),
                            nextFifoCost: Number(data.nextFifoCost || 0),
                            weightedAvgCost: Number(data.weightedAvgCost || 0),
                            inventoryCostValue: Number(data.inventoryCostValue || 0),
                            batchCount: Number(data.batchCount || 0),
                        };
                    });
                    setProductsData(list);
                } else {
                    setProductsData([]);
                }
            },
            (error) => {
                console.warn("Analytics products query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 4. Fetch vendor/distributor analytics from /analytics_vendors
    useEffect(() => {
        const vendorsQuery = query(
            collection(db, "analytics_vendors"),
            orderBy("realizedProfit", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            vendorsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        name: data.name || data.companyName || docSnap.id,
                        companyName: data.companyName || "",
                        billCount: Number(data.billCount || 0),
                        totalPurchases: Number(data.totalPurchases || 0),
                        totalPaid: Number(data.totalPaid || 0),
                        balanceDue: Number(data.balanceDue || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setVendorsData(list);
            },
            (error) => {
                console.warn("Analytics vendors query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    // 5. Fetch purchase bill ROI analytics from /analytics_purchase_bills
    useEffect(() => {
        const billsQuery = query(
            collection(db, "analytics_purchase_bills"),
            orderBy("updatedAt", "desc"),
            limit(50)
        );

        const unsubscribe = onSnapshot(
            billsQuery,
            (snapshot) => {
                const list = snapshot.docs.map((docSnap) => {
                    const data = docSnap.data();
                    return {
                        id: docSnap.id,
                        billNo: data.billNo || docSnap.id,
                        vendorName: data.vendorName || "—",
                        totalAmount: Number(data.totalAmount || 0),
                        purchasedUnits: Number(data.purchasedUnits || 0),
                        unitsSold: Number(data.unitsSold || 0),
                        realizedRevenue: Number(data.realizedRevenue || 0),
                        realizedCogs: Number(data.realizedCogs || 0),
                        realizedProfit: Number(data.realizedProfit || 0),
                    };
                });
                setBillsData(list);
            },
            (error) => {
                console.warn("Analytics purchase bills query warning:", error.message);
            }
        );

        return () => unsubscribe();
    }, []);

    const visibleMonthly = useMemo(() => {
        if (period === "3months") return monthlyData.slice(-3);
        if (period === "1month")  return monthlyData.slice(-1);
        return monthlyData;
    }, [period, monthlyData]);

    const totals = useMemo(() => {
        const periodRevenue = visibleMonthly.reduce((s, i) => s + i.revenue, 0);
        const periodProfit = visibleMonthly.reduce((s, i) => s + i.profit, 0);
        const periodOrders = visibleMonthly.reduce((s, i) => s + i.orders, 0);
        const totalUnits = productsData.reduce((s, i) => s + i.quantity, 0);
        const totalCogs = productsData.reduce((s, i) => s + (i.costOfGoods || 0), 0);

        return {
            revenue: periodRevenue || overviewData?.totalRevenue || 0,
            profit: periodProfit || overviewData?.netProfit || overviewData?.totalProfit || 0,
            orders: periodOrders || overviewData?.totalOrders || 0,
            quantity: totalUnits || overviewData?.itemsSold || 0,
            grossSubtotal: overviewData?.grossSubtotal || (periodRevenue || overviewData?.totalRevenue || 0),
            taxCollected: overviewData?.taxCollected || 0,
            deliveryCharges: overviewData?.deliveryCharges || 0,
            discounts: overviewData?.discounts || 0,
            costOfGoods: totalCogs || overviewData?.costOfGoods || 0,
            totalPaid: overviewData?.totalPaid ?? 0,
            totalReceivables: overviewData?.totalReceivables || 0,
        };
    }, [visibleMonthly, productsData, overviewData]);

    const totalProductRevenue = useMemo(() => {
        const sum = productsData.reduce((s, i) => s + i.revenue, 0);
        return sum > 0 ? sum : 0;
    }, [productsData]);

    const exportCsv = () => {
        downloadCsv([
            [`${appName} - Analytics & Financial Report`, period],
            [],
            ["Executive Financial Summary", "Value (€)"],
            ["Total Sales Revenue", totals.revenue],
            ["Gross Subtotal", totals.grossSubtotal],
            ["Cost of Goods Sold (COGS)", totals.costOfGoods],
            ["Net Profit", totals.profit],
            ["Tax Collected", totals.taxCollected],
            ["Delivery Charges Collected", totals.deliveryCharges],
            ["Discounts Applied", totals.discounts],
            ["Total Paid Amount", totals.totalPaid],
            ["Outstanding Receivables", totals.totalReceivables],
            ["Total Orders Processed", totals.orders],
            ["Total Units Sold", totals.quantity],
            [],
            ["Monthly Performance", "Revenue", "Profit", "Orders"],
            ...visibleMonthly.map((i) => [i.time, i.revenue, i.profit, i.orders]),
            [],
            ["Product Name", "SKU", "Unit", "Qty Sold", "Total Revenue", "Cost of Goods", "Net Profit", "Margin %", "Avg Price"],
            ...productsData.map((i) => {
                const margin = i.revenue > 0 ? ((i.profit / i.revenue) * 100).toFixed(1) : "0.0";
                const avgPrice = i.quantity ? (i.revenue / i.quantity).toFixed(2) : "0.00";
                return [
                    i.name,
                    i.sku,
                    i.unit,
                    i.quantity,
                    i.revenue,
                    i.costOfGoods,
                    i.profit,
                    `${margin}%`,
                    avgPrice,
                ];
            }),
            [],
            ["Distributor / Vendor", "Bills", "Purchases", "Paid", "Balance Due", "Units Sold", "Realized Revenue", "Realized COGS", "Realized Profit"],
            ...vendorsData.map((v) => [
                v.name,
                v.billCount,
                v.totalPurchases,
                v.totalPaid,
                v.balanceDue,
                v.unitsSold,
                v.realizedRevenue,
                v.realizedCogs,
                v.realizedProfit,
            ]),
            [],
            ["Purchase Bill", "Vendor", "Bill Total", "Units Purchased", "Units Sold", "Realized Revenue", "Realized COGS", "Realized Profit"],
            ...billsData.map((b) => [
                b.billNo,
                b.vendorName,
                b.totalAmount,
                b.purchasedUnits,
                b.unitsSold,
                b.realizedRevenue,
                b.realizedCogs,
                b.realizedProfit,
            ]),
        ], `analytics-report-${period}.csv`);
    };

    const trends = overviewData?.trends || {
        revenueGrowth: "+0.0%",
        profitGrowth: "+0.0%",
        orderGrowth: "+0.0%",
        unitsGrowth: "+0.0%",
    };

    const metrics = [
        { 
            title: "Total Revenue",  
            value: currency(totals.revenue),                   
            trend: trends.revenueGrowth || "+0.0%", 
            isUp: !(trends.revenueGrowth || "").startsWith("-"),  
            detail: "vs last period", 
            icon: FaWallet,      
            iconBg: "bg-indigo-50",   
            iconColor: "text-indigo-600"  
        },
        { 
            title: "Net Profit",     
            value: currency(totals.profit),                    
            trend: trends.profitGrowth || "+0.0%",  
            isUp: !(trends.profitGrowth || "").startsWith("-"),  
            detail: "vs last period", 
            icon: FaChartLine,   
            iconBg: "bg-emerald-50",  
            iconColor: "text-emerald-600" 
        },
        { 
            title: "Total Orders",   
            value: formatNumber(totals.orders),      
            trend: trends.orderGrowth || "+0.0%",  
            isUp: !(trends.orderGrowth || "").startsWith("-"),  
            detail: "vs last period", 
            icon: FaShoppingBag, 
            iconBg: "bg-violet-50",   
            iconColor: "text-violet-600"  
        },
        { 
            title: "Units Sold",     
            value: formatNumber(totals.quantity),    
            trend: trends.unitsGrowth || "+0.0%",  
            isUp: !(trends.unitsGrowth || "").startsWith("-"), 
            detail: "vs last period", 
            icon: FaBox,         
            iconBg: "bg-amber-50",    
            iconColor: "text-amber-600"   
        },
    ];

    const financialCards = [
        {
            title: "Gross Subtotal",
            value: currency(totals.grossSubtotal),
            description: "Product merchandise volume",
            icon: FaReceipt,
            color: "text-slate-700",
            bg: "bg-slate-100",
        },
        {
            title: "Cost of Goods (COGS)",
            value: currency(totals.costOfGoods),
            description: "Total inventory wholesale costs",
            icon: FaMoneyBillWave,
            color: "text-rose-600",
            bg: "bg-rose-50",
        },
        {
            title: "Tax Collected",
            value: currency(totals.taxCollected),
            description: "Standard VAT collected",
            icon: FaReceipt,
            color: "text-indigo-600",
            bg: "bg-indigo-50",
        },
        {
            title: "Delivery Charges",
            value: currency(totals.deliveryCharges),
            description: "Shipping fees collected",
            icon: FaTruck,
            color: "text-sky-600",
            bg: "bg-sky-50",
        },
        {
            title: "Paid Amount Collected",
            value: currency(totals.totalPaid),
            description: "Settled payments received",
            icon: FaWallet,
            color: "text-emerald-600",
            bg: "bg-emerald-50",
        },
        {
            title: "Outstanding Receivables",
            value: currency(totals.totalReceivables),
            description: "Credit / COD pending balance",
            icon: FaHandHoldingUsd,
            color: totals.totalReceivables > 0 ? "text-amber-600" : "text-slate-500",
            bg: totals.totalReceivables > 0 ? "bg-amber-50" : "bg-slate-100",
        },
    ];

    return (
        <main className="page-container min-h-screen bg-slate-50/40 pb-12">
            <div className="mx-auto max-w-7xl space-y-7">

                {/* ── Header ── */}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h1 className="bg-gradient-to-br from-gray-900 to-secondary bg-clip-text text-3xl font-bold tracking-tight text-transparent">
                            Analytics Overview
                        </h1>
                        <p className="mt-1 text-xs text-secondary/70">
                            Aggregated weekly, monthly, product revenue, and financial metrics from orders
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        {/* Period selector */}
                        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm">
                            <FaCalendarAlt size={13} className="text-indigo-500" />
                            <span>Period</span>
                            <select
                                value={period}
                                onChange={(e) => setPeriod(e.target.value)}
                                className="bg-transparent font-semibold text-slate-800 outline-none cursor-pointer"
                            >
                                <option value="1month">This month</option>
                                <option value="3months">Last 3 months</option>
                                <option value="6months">Last 6 months</option>
                            </select>
                        </label>
                        <button
                            type="button"
                            onClick={exportCsv}
                            className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 active:scale-95"
                        >
                            <FaDownload size={14} /> Export CSV
                        </button>
                    </div>
                </div>

                {/* ── Primary KPI cards ── */}
                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {metrics.map((m) => <MetricCard key={m.title} {...m} />)}
                </section>

                {/* ── Charts ── */}
                <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                    <AnalyticsChart
                        title="Weekly Performance"
                        subtitle="Daily revenue and profit for the current week"
                        data={weeklyData}
                        revColor="#6366f1"
                        profColor="#10b981"
                    />
                    <AnalyticsChart
                        title="Monthly Performance"
                        subtitle="Revenue and profit over the selected period"
                        data={visibleMonthly}
                        revColor="#8b5cf6"
                        profColor="#06b6d4"
                    />
                </section>

                {/* ── Financial & Operations Breakdown ── */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-5">
                        <h2 className="text-base font-bold text-slate-900">Financial & Ledger Breakdown</h2>
                        <p className="mt-0.5 text-xs text-slate-400">
                            Subtotals, taxes, logistics, and receivables derived from processed orders
                        </p>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {financialCards.map((card) => {
                            const CardIcon = card.icon;
                            return (
                                <div
                                    key={card.title}
                                    className="flex items-start gap-4 rounded-xl border border-slate-100 bg-slate-50/60 p-4 transition hover:bg-white hover:shadow-sm"
                                >
                                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.bg}`}>
                                        <CardIcon size={18} className={card.color} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                            {card.title}
                                        </p>
                                        <p className="mt-1 text-xl font-extrabold text-slate-900">
                                            {card.value}
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-slate-400">
                                            {card.description}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* ── Distributor, Inventory & FIFO Batch Intelligence ── */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Distributor, Inventory &amp; FIFO Batch Intelligence</h2>
                            <p className="mt-0.5 text-xs text-slate-400">
                                Real-time stock valuation, batch aging, supplier spend, and vendor payables
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="flex items-start gap-3.5 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50">
                                <FaWarehouse size={18} className="text-indigo-600" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Inventory at Cost</p>
                                <p className="mt-1 text-xl font-extrabold text-slate-900">{currency(overviewData?.inventoryCostValue || 0)}</p>
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                    Retail value: {currency(overviewData?.inventoryRetailValue || 0)}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-start gap-3.5 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50">
                                <FaChartLine size={18} className="text-emerald-600" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Product Gross Profit</p>
                                <p className="mt-1 text-xl font-extrabold text-emerald-600">{currency(overviewData?.productGrossProfit || 0)}</p>
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                    Item sales minus FIFO COGS
                                </p>
                            </div>
                        </div>

                        <div className="flex items-start gap-3.5 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50">
                                <FaFileInvoiceDollar size={18} className="text-violet-600" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Purchase Spend</p>
                                <p className="mt-1 text-xl font-extrabold text-slate-900">{currency(overviewData?.totalPurchaseSpend || 0)}</p>
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                    Across {formatNumber(overviewData?.totalPurchaseBills || 0)} purchase bills
                                </p>
                            </div>
                        </div>

                        <div className="flex items-start gap-3.5 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50">
                                <FaIndustry size={18} className="text-amber-600" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Vendor Payables Due</p>
                                <p className="mt-1 text-xl font-extrabold text-amber-600">{currency(overviewData?.totalVendorPayables || 0)}</p>
                                <p className="mt-0.5 text-[11px] text-slate-400">
                                    {formatNumber(overviewData?.totalVendors || 0)} vendors • {currency(overviewData?.totalVendorPaid || 0)} paid
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Inventory Batch Aging */}
                    {overviewData?.agingBuckets && (
                        <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50/50 p-4">
                            <div className="mb-3 flex items-center justify-between">
                                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Unsold Inventory Batch Aging (At Cost)</p>
                                <span className="text-[11px] text-slate-400">Updated on analytics rebuild</span>
                            </div>
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                                {[
                                    { label: "0 – 30 Days", val: overviewData.agingBuckets.days0to30 || 0, color: "text-emerald-600" },
                                    { label: "31 – 60 Days", val: overviewData.agingBuckets.days31to60 || 0, color: "text-sky-600" },
                                    { label: "61 – 90 Days", val: overviewData.agingBuckets.days61to90 || 0, color: "text-amber-600" },
                                    { label: "90+ Days", val: overviewData.agingBuckets.days90plus || 0, color: "text-rose-600" },
                                ].map((b) => (
                                    <div key={b.label} className="rounded-lg border border-slate-200/70 bg-white p-3">
                                        <p className="text-[11px] font-semibold text-slate-500">{b.label}</p>
                                        <p className={`mt-1 text-base font-extrabold ${b.color}`}>{currency(b.val)}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </section>

                {/* ── Distributor / Vendor Profitability ── */}
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Distributor Profitability &amp; Payables</h2>
                            <p className="mt-0.5 text-xs text-slate-400">Realized profit attributed to each vendor via FIFO batch consumption</p>
                        </div>
                        <span className="inline-flex w-fit rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
                            {vendorsData.length} distributors
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[820px] text-left text-sm">
                            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                <tr>
                                    <th className="px-5 py-4">Distributor</th>
                                    <th className="px-4 py-4 text-right">Bills</th>
                                    <th className="px-4 py-4 text-right">Purchases</th>
                                    <th className="px-4 py-4 text-right">Balance Due</th>
                                    <th className="px-4 py-4 text-right">Units Sold</th>
                                    <th className="px-4 py-4 text-right">Realized Rev</th>
                                    <th className="px-4 py-4 text-right">Realized COGS</th>
                                    <th className="px-5 py-4 text-right">Realized Profit</th>
                                </tr>
                            </thead>
                            <tbody>
                                {vendorsData.length > 0 ? (
                                    vendorsData.map((v) => {
                                        const margin = v.realizedRevenue > 0
                                            ? ((v.realizedProfit / v.realizedRevenue) * 100).toFixed(1)
                                            : "0.0";
                                        return (
                                            <tr key={v.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/60">
                                                <td className="px-5 py-4">
                                                    <span className="font-semibold text-slate-900 block">{v.name}</span>
                                                    {v.companyName && <span className="text-[11px] text-slate-400">{v.companyName}</span>}
                                                </td>
                                                <td className="px-4 py-4 text-right font-medium text-slate-600">{formatNumber(v.billCount)}</td>
                                                <td className="px-4 py-4 text-right font-semibold text-slate-800">{currency(v.totalPurchases)}</td>
                                                <td className="px-4 py-4 text-right font-semibold text-amber-600">{currency(v.balanceDue)}</td>
                                                <td className="px-4 py-4 text-right font-medium text-slate-600">{formatNumber(v.unitsSold)}</td>
                                                <td className="px-4 py-4 text-right font-bold text-slate-900">{currency(v.realizedRevenue)}</td>
                                                <td className="px-4 py-4 text-right font-medium text-rose-600">{currency(v.realizedCogs)}</td>
                                                <td className="px-5 py-4 text-right">
                                                    <span className="font-bold text-emerald-600 block">{currency(v.realizedProfit)}</span>
                                                    <span className="text-[10px] text-slate-400">{margin}% margin</span>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-400">
                                            No distributor analytics recorded yet
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* ── Purchase Bill ROI & Depletion ── */}
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Purchase Bill ROI &amp; Batch Depletion</h2>
                            <p className="mt-0.5 text-xs text-slate-400">How much of each purchase bill has been sold and its realized profit</p>
                        </div>
                        <span className="inline-flex w-fit rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700">
                            {billsData.length} bills
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[780px] text-left text-sm">
                            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                <tr>
                                    <th className="px-5 py-4">Bill No</th>
                                    <th className="px-4 py-4">Distributor</th>
                                    <th className="px-4 py-4 text-right">Bill Total</th>
                                    <th className="px-4 py-4 text-right">Depletion</th>
                                    <th className="px-4 py-4 text-right">Realized Rev</th>
                                    <th className="px-4 py-4 text-right">Realized COGS</th>
                                    <th className="px-5 py-4 text-right">Realized Profit</th>
                                </tr>
                            </thead>
                            <tbody>
                                {billsData.length > 0 ? (
                                    billsData.map((b) => {
                                        const soldPct = b.purchasedUnits > 0
                                            ? Math.min(100, Math.round((b.unitsSold / b.purchasedUnits) * 100))
                                            : 0;
                                        const roi = b.realizedCogs > 0
                                            ? ((b.realizedProfit / b.realizedCogs) * 100).toFixed(1)
                                            : "0.0";
                                        return (
                                            <tr key={b.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/60">
                                                <td className="px-5 py-4 font-semibold text-slate-900">{b.billNo}</td>
                                                <td className="px-4 py-4 text-slate-600">{b.vendorName}</td>
                                                <td className="px-4 py-4 text-right font-semibold text-slate-800">{currency(b.totalAmount)}</td>
                                                <td className="px-4 py-4 text-right">
                                                    <div className="inline-flex min-w-[90px] flex-col items-end gap-1">
                                                        <span className="text-xs font-semibold text-slate-700">
                                                            {formatNumber(b.unitsSold)} / {formatNumber(b.purchasedUnits)} ({soldPct}%)
                                                        </span>
                                                        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                                                            <span className="block h-full rounded-full bg-violet-500" style={{ width: `${soldPct}%` }} />
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-4 text-right font-bold text-slate-900">{currency(b.realizedRevenue)}</td>
                                                <td className="px-4 py-4 text-right font-medium text-rose-600">{currency(b.realizedCogs)}</td>
                                                <td className="px-5 py-4 text-right">
                                                    <span className="font-bold text-emerald-600 block">{currency(b.realizedProfit)}</span>
                                                    <span className="text-[10px] text-slate-400">{roi}% ROI</span>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-400">
                                            No purchase bill analytics recorded yet
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* ── Product-wise Sales Table ── */}
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                        <div>
                            <h2 className="text-base font-bold text-slate-900">Product-wise Sales & Profitability</h2>
                            <p className="mt-0.5 text-xs text-slate-400">Detailed volume, cost of goods, and net margin per product</p>
                        </div>
                        <span className="inline-flex w-fit rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700">
                            {productsData.length} products
                        </span>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] text-left text-sm">
                            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                <tr>
                                    <th className="px-5 py-4">Product</th>
                                    <th className="px-4 py-4 text-right">Qty Sold</th>
                                    <th className="px-4 py-4 text-right">Revenue</th>
                                    <th className="px-4 py-4 text-right">COGS</th>
                                    <th className="px-4 py-4 text-right">Net Profit</th>
                                    <th className="px-4 py-4 text-right">Avg Price</th>
                                    <th className="px-5 py-4 text-right">Revenue Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                {productsData.length > 0 ? (
                                    productsData.map((item) => {
                                        const share = totalProductRevenue > 0
                                            ? ((item.revenue / totalProductRevenue) * 100).toFixed(1)
                                            : "0.0";
                                        const margin = item.revenue > 0
                                            ? ((item.profit / item.revenue) * 100).toFixed(1)
                                            : "0.0";
                                        return (
                                            <tr key={item.id || item.name} className="border-t border-slate-100 transition-colors hover:bg-slate-50/60">
                                                <td className="px-5 py-4">
                                                    <div className="flex items-center gap-3">
                                                        {item.image ? (
                                                            <img
                                                                src={item.image}
                                                                alt={item.name}
                                                                className="h-10 w-10 shrink-0 rounded-lg object-cover border border-slate-200"
                                                                onError={(e) => {
                                                                    e.currentTarget.style.display = "none";
                                                                }}
                                                            />
                                                        ) : (
                                                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                                                                <FaBox size={16} />
                                                            </div>
                                                        )}
                                                        <div>
                                                            <span className="font-semibold text-slate-900 block">{item.name}</span>
                                                            {(item.sku || item.unit) && (
                                                                <span className="text-[10px] text-slate-400">
                                                                    {[item.sku ? `SKU: ${item.sku}` : null, item.unit].filter(Boolean).join(" • ")}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-4 text-right font-medium text-slate-600">
                                                    {formatNumber(item.quantity)}
                                                </td>
                                                <td className="px-4 py-4 text-right font-bold text-slate-900">
                                                    {currency(item.revenue)}
                                                </td>
                                                <td className="px-4 py-4 text-right font-medium text-rose-600">
                                                    <span className="block">{currency(item.costOfGoods)}</span>
                                                    {item.nextFifoCost > 0 && (
                                                        <span className="text-[10px] text-slate-400">
                                                            Next FIFO: {formatCurrency(item.nextFifoCost)}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-4 text-right">
                                                    <span className="font-bold text-emerald-600 block">
                                                        {currency(item.profit)}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400">
                                                        {margin}% margin
                                                    </span>
                                                </td>
                                                <td className="px-4 py-4 text-right font-medium text-slate-500">
                                                    {currency(item.quantity ? item.revenue / item.quantity : 0)}
                                                </td>
                                                <td className="px-5 py-4 text-right">
                                                    <div className="inline-flex min-w-[80px] flex-col items-end gap-1.5">
                                                        <span className="text-xs font-bold text-indigo-600">{share}%</span>
                                                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                                            <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(Math.max(Number(share), 0), 100)}%` }} />
                                                        </span>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td colSpan={7} className="px-5 py-12 text-center text-xs text-slate-400">
                                            No product sales data recorded yet
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                            {productsData.length > 0 && (
                                <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                                    <tr>
                                        <td className="px-5 py-4 font-bold text-slate-900">Total</td>
                                        <td className="px-4 py-4 text-right font-bold text-slate-900">{formatNumber(totals.quantity)}</td>
                                        <td className="px-4 py-4 text-right font-bold text-slate-900">{currency(totalProductRevenue)}</td>
                                        <td className="px-4 py-4 text-right font-bold text-rose-600">{currency(totals.costOfGoods)}</td>
                                        <td className="px-4 py-4 text-right font-bold text-emerald-600">{currency(totals.profit)}</td>
                                        <td className="px-4 py-4 text-right font-semibold text-slate-400">—</td>
                                        <td className="px-5 py-4 text-right font-bold text-slate-900">100%</td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                </section>
            </div>
        </main>
    );
}
