import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Download,
    RefreshCw,
    AlertCircle,
    PackageX,
    PackageCheck,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import CommonTable from '../../Shared/Pages/CommonTable';
import { downloadCsv } from '../../Shared/utils/csv';
import { formatCurrency } from '../../Shared/utils/formatters';

const functions = getFunctions(app, 'europe-west1');
const manageProductCallable = httpsCallable(functions, 'manageProduct');
const QUERY_LIMIT = 100;

const getStockStatus = (stock, productSKU) => {
    const quantity = Number(stock ?? 0);
    if (quantity <= 0) return 'Out of Stock';
    const threshold = Number(productSKU);
    if (
        productSKU !== '' &&
        productSKU !== null &&
        productSKU !== undefined &&
        Number.isFinite(threshold) &&
        quantity <= threshold
    ) {
        return 'Low Stock';
    }
    return 'In Stock';
};

export default function StockManagement() {
    const { showToast } = useToast();
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [activeFilter, setActiveFilter] = useState('All');
    const [updatingProductId, setUpdatingProductId] = useState(null);
    const [stockInputs, setStockInputs] = useState({});
    const [refreshKey, setRefreshKey] = useState(0);
    const [queryState, setQueryState] = useState({
        search: '',
        sortBy: 'stock',
        sortDirection: 'asc',
        page: 1,
        pageSize: 10,
    });
    const activeFetchIdRef = useRef(0);

    const handleQueryChange = useCallback((nextQuery) => {
        setQueryState((prev) => {
            if (
                prev.search === nextQuery.search &&
                prev.sortBy === nextQuery.sortBy &&
                prev.sortDirection === nextQuery.sortDirection &&
                prev.page === nextQuery.page &&
                prev.pageSize === nextQuery.pageSize
            ) {
                return prev;
            }
            return {
                search: nextQuery.search || '',
                sortBy: nextQuery.sortBy || 'stock',
                sortDirection: nextQuery.sortDirection || 'asc',
                page: nextQuery.page || 1,
                pageSize: nextQuery.pageSize || 10,
            };
        });
    }, []);

    useEffect(() => {
        const fetchId = ++activeFetchIdRef.current;
        const loadStockProducts = async () => {
            setLoading(true);
            try {
                const productsCol = collection(db, 'products');
                const search = queryState.search.trim();
                const sortField = queryState.sortBy || 'stock';
                const sortDir = queryState.sortDirection === 'desc' ? 'desc' : 'asc';
                let productList = [];

                if (search) {
                    const termLower = search.toLowerCase();
                    const termUpper = search.toUpperCase();

                    const searchQueries = [
                        query(
                            productsCol,
                            where('searchKey', '>=', termLower),
                            where('searchKey', '<=', `${termLower}\uf8ff`),
                            orderBy('searchKey'),
                            limit(QUERY_LIMIT)
                        ),
                        query(
                            productsCol,
                            where('productSKU', '>=', search),
                            where('productSKU', '<=', `${search}\uf8ff`),
                            orderBy('productSKU'),
                            limit(QUERY_LIMIT)
                        ),
                        query(
                            productsCol,
                            where('productId', '>=', termUpper),
                            where('productId', '<=', `${termUpper}\uf8ff`),
                            orderBy('productId'),
                            limit(QUERY_LIMIT)
                        ),
                        ...(/^\d+$/.test(search)
                            ? [
                                query(
                                    productsCol,
                                    where('productSKU', '==', Number(search)),
                                    limit(QUERY_LIMIT)
                                ),
                            ]
                            : []),
                    ];

                    const results = await Promise.allSettled(searchQueries.map((q) => getDocs(q)));
                    if (fetchId !== activeFetchIdRef.current) return;

                    const mergedMap = new Map();
                    results.forEach((result) => {
                        if (result.status === 'fulfilled') {
                            result.value.docs.forEach((docSnap) => {
                                if (!mergedMap.has(docSnap.id)) {
                                    mergedMap.set(docSnap.id, {
                                        id: docSnap.id,
                                        ...docSnap.data(),
                                    });
                                }
                            });
                        }
                    });
                    productList = Array.from(mergedMap.values());
                } else {
                    const constraints = [];
                    if (activeFilter === 'Out of Stock') {
                        constraints.push(where('stock', '<=', 0));
                        constraints.push(orderBy('stock', sortDir));
                    } else if (activeFilter === 'Low Stock' || activeFilter === 'In Stock') {
                        constraints.push(where('stock', '>', 0));
                        constraints.push(orderBy('stock', sortDir));
                    } else {
                        constraints.push(orderBy(sortField, sortDir));
                    }
                    constraints.push(limit(QUERY_LIMIT));

                    let snapshot;
                    try {
                        snapshot = await getDocs(query(productsCol, ...constraints));
                    } catch (err) {
                        console.warn('Ordered stock query failed, falling back:', err?.message || err);
                        snapshot = await getDocs(query(productsCol, limit(QUERY_LIMIT)));
                    }
                    if (fetchId !== activeFetchIdRef.current) return;

                    productList = snapshot.docs.map((docSnap) => ({
                        id: docSnap.id,
                        ...docSnap.data(),
                    }));
                }

                // Ensure consistent sorting on the queried results (especially for merged search queries or fallback)
                productList.sort((first, second) => {
                    if (sortField === 'stock' || sortField === 'mrp') {
                        const firstVal = Number(
                            sortField === 'mrp' ? (first.offerPrice || first.mrp || 0) : (first.stock ?? 0)
                        );
                        const secondVal = Number(
                            sortField === 'mrp' ? (second.offerPrice || second.mrp || 0) : (second.stock ?? 0)
                        );
                        return sortDir === 'asc' ? firstVal - secondVal : secondVal - firstVal;
                    }
                    const cmp = String(first[sortField] || '').localeCompare(
                        String(second[sortField] || ''),
                        undefined,
                        { numeric: true, sensitivity: 'base' }
                    );
                    return sortDir === 'asc' ? cmp : -cmp;
                });

                setProducts(productList);
            } catch (error) {
                if (fetchId !== activeFetchIdRef.current) return;
                console.error('Failed to load stock products:', error);
                showToast('Unable to load products for stock management.', 'error');
            } finally {
                if (fetchId === activeFetchIdRef.current) {
                    setLoading(false);
                }
            }
        };

        loadStockProducts();
    }, [activeFilter, queryState.search, queryState.sortBy, queryState.sortDirection, refreshKey, showToast]);

    const handleUpdateStock = async (product, newStock) => {
        if (!Number.isInteger(newStock) || newStock < 0) {
            showToast('Enter a valid stock quantity of 0 or more.', 'error');
            return;
        }

        setUpdatingProductId(product.id);
        try {
            const response = await manageProductCallable({
                action: 'edit',
                productDocId: product.id,
                fields: { stock: newStock },
            });
            if (!response.data?.success) {
                throw new Error(response.data?.message || response.data?.error || 'Unable to update product stock.');
            }
            showToast(response.data.message || 'Product stock updated successfully.', 'success');
        } catch (error) {
            console.error('Failed to update product stock:', error);
            showToast(error.message || 'Unable to update product stock.', 'error');
        } finally {
            setUpdatingProductId(null);
        }
    };

    const filteredProducts = useMemo(() => {
        const selectedStatus = {
            'Low Stock': 'Low Stock',
            'Out of Stock': 'Out of Stock',
            'In Stock': 'In Stock',
        }[activeFilter];

        if (!selectedStatus) return products;
        return products.filter(product => getStockStatus(product.stock, product.productSKU) === selectedStatus);
    }, [activeFilter, products]);

    const paginatedProducts = useMemo(() => {
        const start = (queryState.page - 1) * queryState.pageSize;
        return filteredProducts.slice(start, start + queryState.pageSize);
    }, [filteredProducts, queryState.page, queryState.pageSize]);

    const stats = [
        {
            title: 'Low Stock Products',
            value: products.filter(p => getStockStatus(p.stock, p.productSKU) === 'Low Stock').length,
            icon: AlertCircle,
            color: 'text-amber-500',
            bg: 'bg-amber-50',
            border: 'border-amber-200'
        },
        {
            title: 'Out of Stock',
            value: products.filter(p => getStockStatus(p.stock, p.productSKU) === 'Out of Stock').length,
            icon: PackageX,
            color: 'text-rose-500',
            bg: 'bg-rose-50',
            border: 'border-rose-200'
        },
        {
            title: 'In Stock',
            value: products.filter(p => getStockStatus(p.stock, p.productSKU) === 'In Stock').length,
            icon: PackageCheck,
            color: 'text-emerald-500',
            bg: 'bg-emerald-50',
            border: 'border-emerald-200'
        },
    ];

    return (
        <div className="min-h-screen bg-white pb-10 page-container">
            <div className="mx-auto max-w-7xl space-y-6">

                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className='items-start'>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Stock Management</h1>
                    </div>
                    <div className="flex gap-3">
                        <button className="flex items-center gap-2 rounded-lg bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-600 transition hover:bg-rose-100 border border-rose-200 shadow-sm focus:outline-none">
                            <Download size={16} />
                            Download CSV
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setLoading(true);
                                setRefreshKey(previous => previous + 1);
                            }}
                            className="flex items-center gap-2 rounded-lg bg-white border border-tertiary/60 px-4 py-2.5 text-sm font-bold text-gray-900 shadow-sm transition hover:bg-slate-50 focus:outline-none"
                        >
                            <RefreshCw size={16} className="text-secondary" />
                            Refresh
                        </button>
                    </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {stats.map((stat, idx) => (
                        <div key={idx} className={`flex items-center gap-4 rounded-xl border ${stat.border} bg-white p-5 shadow-sm`}>
                            <div className={`flex h-12 w-12 items-center justify-center rounded-full ${stat.bg} ${stat.color}`}>
                                <stat.icon size={24} />
                            </div>
                            <div>
                                <p className="text-sm font-bold text-gray-900">{stat.title}</p>
                                <p className={`text-2xl font-black mt-0.5 ${stat.color}`}>{stat.value}</p>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Filters & Export */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 rounded-xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                        {['All', 'Low Stock', 'Out of Stock', 'In Stock'].map(tab => (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveFilter(tab)}
                                aria-pressed={activeFilter === tab}
                                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${activeFilter === tab
                                        ? 'border border-tertiary/40 bg-white text-gray-900 shadow-sm'
                                        : 'text-secondary/70 hover:text-gray-900'
                                    }`}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => {
                                downloadCsv({
                                    filename: 'stock-inventory.csv',
                                    headers: ['Product', 'SKU', 'Category', 'Price (€)', 'Stock', 'Status'],
                                    rows: filteredProducts.map((p) => [
                                        p.productName || '',
                                        p.productSKU || '',
                                        p.category || '',
                                        Number(p.offerPrice || p.mrp || 0).toFixed(2),
                                        Number(p.stock ?? 0),
                                        getStockStatus(p.stock, p.productSKU),
                                    ]),
                                });
                                showToast(`Exported ${filteredProducts.length} stock records to CSV.`, 'success');
                            }}
                            className="inline-flex items-center gap-2 rounded-lg border border-tertiary/50 bg-slate-50 px-3.5 py-2 text-xs font-bold text-gray-800 transition hover:bg-slate-100"
                        >
                            <Download size={14} className="text-primary" />
                            Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={() => setRefreshKey((prev) => prev + 1)}
                            className="inline-flex items-center gap-2 rounded-lg border border-tertiary/50 bg-white px-3.5 py-2 text-xs font-bold text-gray-800 transition hover:bg-slate-50"
                        >
                            <RefreshCw size={14} className="text-secondary" />
                            Refresh
                        </button>
                    </div>
                </div>

                <CommonTable
                    title="Inventory"
                    subtitle="Products sorted by SKU. Update stock quantities and monitor availability."
                    columns={[
                        {
                            key: "productName",
                            header: "Product",
                            sortable: true,
                            render: (product) => (
                                <div className="flex items-center gap-3">
                                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-tertiary/40 bg-slate-100 shadow-sm">
                                        {product.thumbnail || product.images?.[0] ? (
                                            <img src={product.thumbnail || product.images[0]} alt={product.productName || 'Product'} className="h-full w-full object-cover" />
                                        ) : (
                                            <div className="flex h-full w-full items-center justify-center text-xs text-secondary/50">No image</div>
                                        )}
                                    </div>
                                    <div>
                                        <p className="text-sm font-bold text-gray-900">{product.productName || 'Unnamed product'}</p>
                                        <p className="mt-0.5 text-xs font-semibold text-secondary/70">SKU: <span className="text-gray-900">{product.productSKU || '—'}</span></p>
                                    </div>
                                </div>
                            ),
                        },
                        { key: "category", header: "Category", sortable: true },
                        {
                            key: "mrp",
                            header: "Price",
                            sortable: true,
                            render: (product) => formatCurrency(product.offerPrice || product.mrp || 0),
                        },
                        {
                            key: "stock",
                            header: "Current Stock",
                            sortable: true,
                            render: (product) => {
                                const status = getStockStatus(product.stock, product.productSKU);
                                const isOutOfStock = status === 'Out of Stock';
                                const isLowStock = status === 'Low Stock';

                                return (
                                    <div className="flex items-center gap-2.5">
                                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${isOutOfStock ? "border-rose-200 bg-rose-50 text-rose-600" :
                                                isLowStock ? "border-amber-200 bg-amber-50 text-amber-600" :
                                                    "border-emerald-200 bg-emerald-50 text-emerald-600"
                                            }`}>
                                            {status}
                                        </span>
                                        <span className="font-black text-gray-900">{Number(product.stock) || 0}</span>
                                    </div>
                                );
                            },
                        },
                    ]}
                    data={paginatedProducts}
                    total={filteredProducts.length}
                    loading={loading}
                    onQueryChange={handleQueryChange}
                    showRowNumbers={false}
                    rowKey="id"
                    searchPlaceholder="Search product, SKU, or category..."
                // actions={(product) => {
                //     const inputValue =
                //         stockInputs[product.id] !== undefined
                //             ? stockInputs[product.id]
                //             : String(product.stock ?? 0);
                //     return (
                //         <div className="inline-flex items-center justify-end gap-2">
                //             <input
                //                 type="number"
                //                 min="0"
                //                 step="1"
                //                 value={inputValue}
                //                 onChange={(e) =>
                //                     setStockInputs((prev) => ({
                //                         ...prev,
                //                         [product.id]: e.target.value,
                //                     }))
                //                 }
                //                 aria-label={`Set stock for ${product.productName || 'product'}`}
                //                 disabled={updatingProductId === product.id}
                //                 className="w-20 rounded-md border border-tertiary/60 bg-white px-2 py-1 text-center text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/20 shadow-inner"
                //             />
                //             <button
                //                 type="button"
                //                 disabled={updatingProductId === product.id}
                //                 onClick={() => {
                //                     if (inputValue !== "") {
                //                         handleUpdateStock(product, Number(inputValue));
                //                     }
                //                 }}
                //                 className="rounded-md bg-gray-900 px-3 py-1 text-xs font-bold text-white shadow-sm transition hover:bg-primary active:scale-95 focus:outline-none focus:ring-2 focus:ring-gray-900/40 disabled:cursor-wait disabled:opacity-50"
                //             >
                //                 {updatingProductId === product.id ? 'Saving' : 'Set'}
                //             </button>
                //         </div>
                //     );
                // }}
                />

            </div>
        </div>
    );
}
