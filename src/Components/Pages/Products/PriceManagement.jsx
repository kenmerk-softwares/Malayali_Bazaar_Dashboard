/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Search,
    X,
    RefreshCw,
    Download,
    Save,
    RotateCcw,
    Tag,
    Layers,
    CheckCircle2,
    LoaderCircle,
    ChevronDown,
    AlertTriangle,
} from 'lucide-react';
import {
    collection,
    getDocs,
    limit,
    orderBy,
    query,
    startAfter,
    where,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import { useToast } from '../../Shared/hooks/ToastContext';
import { downloadCsv } from '../../Shared/utils/csv';
import { formatCurrency } from '../../Shared/utils/formatters';

const PAGE_SIZE = 25;
const functions = getFunctions(app, 'europe-west1');
const manageProductCallable = httpsCallable(functions, 'manageProduct');
const manageSchemeCallable = httpsCallable(functions, 'manageScheme');

const toInputString = (value) => {
    if (value === null || value === undefined || value === '') return '';
    return String(value);
};

const toMillis = (dateVal) => {
    if (!dateVal) return 0;
    if (typeof dateVal.toMillis === 'function') return dateVal.toMillis();
    if (typeof dateVal.toDate === 'function') return dateVal.toDate().getTime();
    if (typeof dateVal._seconds === 'number') return dateVal._seconds * 1000;
    if (typeof dateVal.seconds === 'number') return dateVal.seconds * 1000;
    if (dateVal instanceof Date) return Number.isNaN(dateVal.getTime()) ? 0 : dateVal.getTime();
    if (typeof dateVal === 'number') return Number.isFinite(dateVal) ? dateVal : 0;
    const parsed = Date.parse(String(dateVal));
    return Number.isNaN(parsed) ? 0 : parsed;
};

const round2 = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

const getDistributorCostInfo = (product) => {
    const raw = product?.distributorPrice;

    if (Array.isArray(raw)) {
        const activeBatches = raw
            .filter((b) => b && Number(b.stock) > 0)
            .map((b) => ({
                date: b.date || null,
                price: Number(b.price ?? 0),
                purchaseId: String(b.purchaseId || ''),
                stock: Number(b.stock),
            }))
            .sort((a, b) => {
                const diff = toMillis(a.date) - toMillis(b.date);
                if (diff !== 0) return diff;
                return a.purchaseId.localeCompare(b.purchaseId);
            });

        if (activeBatches.length === 0) {
            return {
                isBatchArray: true,
                activeBatches: [],
                nextFifoCost: null,
                avgCost: null,
                batchCount: 0,
            };
        }

        const totalStock = activeBatches.reduce((sum, b) => sum + b.stock, 0);
        const totalValue = activeBatches.reduce((sum, b) => sum + b.stock * b.price, 0);

        return {
            isBatchArray: true,
            activeBatches,
            nextFifoCost: round2(activeBatches[0].price),
            avgCost: totalStock > 0 ? round2(totalValue / totalStock) : round2(activeBatches[0].price),
            batchCount: activeBatches.length,
        };
    }

    const legacyPrice =
        raw !== null && raw !== undefined && raw !== '' && Number.isFinite(Number(raw))
            ? round2(Number(raw))
            : null;

    return {
        isBatchArray: false,
        activeBatches: [],
        nextFifoCost: legacyPrice,
        avgCost: legacyPrice,
        batchCount: legacyPrice !== null ? 1 : 0,
    };
};

const getMarginInfo = (sellingPriceStr, cost) => {
    if (cost === null || cost === undefined) return null;
    if (sellingPriceStr === '' || sellingPriceStr === null || sellingPriceStr === undefined) return null;
    const selling = Number(sellingPriceStr);
    if (Number.isNaN(selling)) return null;

    const margin = round2(selling - cost);
    const marginPct = selling > 0 ? round2((margin / selling) * 100) : null;
    return {
        margin,
        marginPct,
        isBelowCost: selling < cost,
    };
};

const getProductPricingDraft = (product, schemesList) => {
    const schemePrices = {};
    const existingSchemes = Array.isArray(product.schemes) ? product.schemes : [];

    schemesList.forEach((scheme) => {
        const matched = existingSchemes.find((item) => item.schemeId === scheme.schemeId);
        schemePrices[scheme.schemeId] = matched ? toInputString(matched.offerPrice) : '';
    });

    return {
        mrp: toInputString(product.mrp),
        offerPrice: toInputString(product.offerPrice),
        schemePrices,
    };
};

export default function PriceManagement() {
    const { showToast } = useToast();

    const [products, setProducts] = useState([]);
    const [schemes, setSchemes] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [schemesLoading, setSchemesLoading] = useState(true);
    const [hasMore, setHasMore] = useState(false);
    const [lastDoc, setLastDoc] = useState(null);

    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [searchLimit, setSearchLimit] = useState(PAGE_SIZE);

    const [drafts, setDrafts] = useState({});
    const [savingIds, setSavingIds] = useState({});
    const [bulkSaving, setBulkSaving] = useState(false);

    const activeFetchIdRef = useRef(0);

    // Debounce search input for direct Firestore queries
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
            setSearchLimit(PAGE_SIZE);
        }, 350);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Fetch available schemes
    const fetchSchemes = useCallback(async () => {
        setSchemesLoading(true);
        try {
            const response = await manageSchemeCallable({ action: 'list' });
            if (!response.data?.success) {
                throw new Error(response.data?.message || 'Failed to load schemes.');
            }
            const schemeData = (response.data.data || []).map((scheme) => ({
                ...scheme,
                schemeId: scheme.schemeId || scheme.id,
            }));
            setSchemes(schemeData);
        } catch (error) {
            console.error('Failed to load schemes:', error);
            showToast(error.message || 'Unable to load schemes.', 'error');
        } finally {
            setSchemesLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        fetchSchemes();
    }, [fetchSchemes]);

    // Fetch products via direct Firestore queries (paginated list or direct search queries)
    const fetchProducts = useCallback(
        async ({ isLoadMore = false, cursor = null, currentSearch = '', currentSearchLimit = PAGE_SIZE } = {}) => {
            const fetchId = ++activeFetchIdRef.current;

            if (isLoadMore) {
                setLoadingMore(true);
            } else {
                setLoading(true);
            }

            try {
                const productsCol = collection(db, 'products');

                if (currentSearch) {
                    const termLower = currentSearch.toLowerCase();
                    const termUpper = currentSearch.toUpperCase();

                    const searchQueries = [
                        query(
                            productsCol,
                            where('searchKey', '>=', termLower),
                            where('searchKey', '<=', `${termLower}\uf8ff`),
                            orderBy('searchKey'),
                            limit(currentSearchLimit)
                        ),
                        query(
                            productsCol,
                            where('productSKU', '>=', currentSearch),
                            where('productSKU', '<=', `${currentSearch}\uf8ff`),
                            orderBy('productSKU'),
                            limit(currentSearchLimit)
                        ),
                        query(
                            productsCol,
                            where('productId', '>=', termUpper),
                            where('productId', '<=', `${termUpper}\uf8ff`),
                            orderBy('productId'),
                            limit(currentSearchLimit)
                        ),
                        ...(/^\d+$/.test(currentSearch)
                            ? [
                                query(
                                    productsCol,
                                    where('productSKU', '==', Number(currentSearch)),
                                    limit(currentSearchLimit)
                                ),
                            ]
                            : []),
                    ];

                    const results = await Promise.allSettled(searchQueries.map((q) => getDocs(q)));

                    if (fetchId !== activeFetchIdRef.current) return;

                    const mergedMap = new Map();
                    let anyHitLimit = false;

                    results.forEach((result) => {
                        if (result.status === 'fulfilled') {
                            if (result.value.docs.length >= currentSearchLimit) {
                                anyHitLimit = true;
                            }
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

                    const mergedList = Array.from(mergedMap.values());
                    setProducts(mergedList);
                    setLastDoc(null);
                    setHasMore(anyHitLimit);
                } else {
                    const baseConstraints = [orderBy('createdAt', 'desc')];
                    if (isLoadMore && cursor) {
                        baseConstraints.push(startAfter(cursor));
                    }
                    baseConstraints.push(limit(PAGE_SIZE));

                    let snapshot;
                    try {
                        snapshot = await getDocs(query(productsCol, ...baseConstraints));
                    } catch (err) {
                        console.warn('Ordered products query failed, falling back:', err?.message || err);
                        const fallbackConstraints = [];
                        if (isLoadMore && cursor) {
                            fallbackConstraints.push(startAfter(cursor));
                        }
                        fallbackConstraints.push(limit(PAGE_SIZE));
                        snapshot = await getDocs(query(productsCol, ...fallbackConstraints));
                    }

                    if (fetchId !== activeFetchIdRef.current) return;

                    const fetchedList = snapshot.docs.map((docSnap) => ({
                        id: docSnap.id,
                        ...docSnap.data(),
                    }));

                    const nextLastDoc = snapshot.docs[snapshot.docs.length - 1] || null;
                    setLastDoc(nextLastDoc);
                    setHasMore(snapshot.docs.length === PAGE_SIZE);

                    setProducts((prev) => {
                        if (!isLoadMore) return fetchedList;
                        const existingIds = new Set(prev.map((item) => item.id));
                        const uniqueNew = fetchedList.filter((item) => !existingIds.has(item.id));
                        return [...prev, ...uniqueNew];
                    });
                }
            } catch (error) {
                if (fetchId !== activeFetchIdRef.current) return;
                console.error('Failed to load products:', error);
                showToast(error.message || 'Unable to load products.', 'error');
            } finally {
                if (fetchId === activeFetchIdRef.current) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            }
        },
        [showToast]
    );

    useEffect(() => {
        fetchProducts({
            isLoadMore: false,
            cursor: null,
            currentSearch: debouncedSearch,
            currentSearchLimit: searchLimit,
        });
    }, [debouncedSearch, fetchProducts, searchLimit]);

    const handleLoadMore = () => {
        if (loadingMore || !hasMore) return;
        if (debouncedSearch) {
            const nextLimit = searchLimit + PAGE_SIZE;
            setSearchLimit(nextLimit);
            fetchProducts({
                isLoadMore: true,
                currentSearch: debouncedSearch,
                currentSearchLimit: nextLimit,
            });
        } else {
            fetchProducts({
                isLoadMore: true,
                cursor: lastDoc,
                currentSearch: '',
            });
        }
    };

    const handleRefresh = () => {
        setDrafts({});
        fetchSchemes();
        fetchProducts({
            isLoadMore: false,
            cursor: null,
            currentSearch: debouncedSearch,
            currentSearchLimit: searchLimit,
        });
    };

    const getRowDraft = useCallback(
        (product) => {
            const base = getProductPricingDraft(product, schemes);
            const override = drafts[product.id];
            if (!override) return base;
            return {
                mrp: override.mrp !== undefined ? override.mrp : base.mrp,
                offerPrice: override.offerPrice !== undefined ? override.offerPrice : base.offerPrice,
                schemePrices: {
                    ...base.schemePrices,
                    ...(override.schemePrices || {}),
                },
            };
        },
        [drafts, schemes]
    );

    const isRowDirty = useCallback(
        (product) => {
            const override = drafts[product.id];
            if (!override) return false;
            const base = getProductPricingDraft(product, schemes);
            const current = getRowDraft(product);

            if (
                current.mrp !== base.mrp ||
                current.offerPrice !== base.offerPrice
            ) {
                return true;
            }

            return schemes.some(
                (scheme) =>
                    (current.schemePrices[scheme.schemeId] ?? '') !==
                    (base.schemePrices[scheme.schemeId] ?? '')
            );
        },
        [drafts, getRowDraft, schemes]
    );

    const dirtyProducts = useMemo(
        () => products.filter((product) => isRowDirty(product)),
        [products, isRowDirty]
    );

    const updatePriceField = (productId, field, value) => {
        setDrafts((prev) => ({
            ...prev,
            [productId]: {
                ...(prev[productId] || {}),
                [field]: value,
            },
        }));
    };

    const updateSchemePriceField = (productId, schemeId, value) => {
        setDrafts((prev) => ({
            ...prev,
            [productId]: {
                ...(prev[productId] || {}),
                schemePrices: {
                    ...(prev[productId]?.schemePrices || {}),
                    [schemeId]: value,
                },
            },
        }));
    };

    const resetRowDraft = (productId) => {
        setDrafts((prev) => {
            const next = { ...prev };
            delete next[productId];
            return next;
        });
    };

    const buildUpdatedFields = (product) => {
        const draft = getRowDraft(product);

        if (draft.mrp === '' || Number.isNaN(Number(draft.mrp)) || Number(draft.mrp) < 0) {
            throw new Error(`Enter a valid MRP (>= 0) for "${product.productName}".`);
        }
        if (
            draft.offerPrice === '' ||
            Number.isNaN(Number(draft.offerPrice)) ||
            Number(draft.offerPrice) < 0
        ) {
            throw new Error(`Enter a valid Offer Price (>= 0) for "${product.productName}".`);
        }
        if (Number(draft.offerPrice) > Number(draft.mrp)) {
            throw new Error(`Offer Price cannot exceed MRP for "${product.productName}".`);
        }

        const existingSchemes = Array.isArray(product.schemes) ? product.schemes : [];
        const updatedSchemes = [];

        for (const existingScheme of existingSchemes) {
            const schemeMeta = schemes.find((s) => s.schemeId === existingScheme.schemeId);
            const schemeLabel = schemeMeta?.schemeName || existingScheme.schemeId;
            const rawVal = draft.schemePrices[existingScheme.schemeId];

            if (rawVal === '' || rawVal === undefined || rawVal === null || Number.isNaN(Number(rawVal)) || Number(rawVal) < 0) {
                throw new Error(
                    `Enter a valid ${schemeLabel} price (>= 0) for "${product.productName}".`
                );
            }
            if (Number(rawVal) > Number(draft.mrp)) {
                throw new Error(
                    `${schemeLabel} price cannot exceed MRP for "${product.productName}".`
                );
            }

            updatedSchemes.push({
                schemeId: existingScheme.schemeId,
                offerPrice: Number(rawVal),
            });
        }

        return {
            mrp: Number(draft.mrp),
            offerPrice: Number(draft.offerPrice),
            schemes: updatedSchemes,
        };
    };

    const saveSingleProduct = async (product, { silent = false } = {}) => {
        let fields;
        try {
            fields = buildUpdatedFields(product);
        } catch (validationError) {
            if (!silent) showToast(validationError.message, 'error');
            return { success: false, error: validationError.message };
        }

        setSavingIds((prev) => ({ ...prev, [product.id]: true }));
        try {
            const response = await manageProductCallable({
                action: 'edit',
                productDocId: product.id,
                fields,
            });
            if (!response.data?.success) {
                throw new Error(
                    response.data?.message ||
                    (Array.isArray(response.data?.error)
                        ? response.data.error.join(', ')
                        : response.data?.error) ||
                    'Unable to update product pricing.'
                );
            }

            setProducts((prev) =>
                prev.map((item) =>
                    item.id === product.id
                        ? {
                            ...item,
                            ...fields,
                            schemeIds: fields.schemes.map((s) => s.schemeId),
                        }
                        : item
                )
            );
            resetRowDraft(product.id);
            if (!silent) {
                showToast(`Updated pricing for "${product.productName}".`, 'success');
            }
            return { success: true };
        } catch (error) {
            console.error('Failed to update product pricing:', error);
            if (!silent) {
                showToast(error.message || 'Unable to update product pricing.', 'error');
            }
            return { success: false, error: error.message };
        } finally {
            setSavingIds((prev) => {
                const next = { ...prev };
                delete next[product.id];
                return next;
            });
        }
    };

    const handleSaveAllModified = async () => {
        if (dirtyProducts.length === 0 || bulkSaving) return;
        setBulkSaving(true);
        let successCount = 0;
        let failCount = 0;

        for (const product of dirtyProducts) {
            const result = await saveSingleProduct(product, { silent: true });
            if (result.success) {
                successCount += 1;
            } else {
                failCount += 1;
                showToast(result.error || `Failed to update ${product.productName}`, 'error');
            }
        }

        setBulkSaving(false);
        if (successCount > 0) {
            showToast(
                `Saved pricing for ${successCount} product${successCount > 1 ? 's' : ''}${failCount > 0 ? ` (${failCount} failed)` : '.'
                }`,
                failCount > 0 ? 'warning' : 'success'
            );
        }
    };

    const handleExportCsv = () => {
        const schemeHeaders = schemes.map((s) => `${s.schemeName} (€)`);
        downloadCsv({
            filename: 'product-price-management.csv',
            headers: [
                'Product Name',
                'Product ID',
                'SKU',
                'Category',
                'Brand',
                'Pack',
                'Stock',
                'Cost Mode',
                'Next FIFO Cost (€)',
                'Avg Cost (€)',
                'Active Batches',
                'MRP (€)',
                'Offer Price (€)',
                'Offer Margin (€)',
                ...schemeHeaders,
            ],
            rows: products.map((product) => {
                const draft = getRowDraft(product);
                const costInfo = getDistributorCostInfo(product);
                const offerMargin = getMarginInfo(draft.offerPrice, costInfo.nextFifoCost);
                return [
                    product.productName || '',
                    product.productId || '',
                    product.productSKU || '',
                    product.category || '',
                    product.brand || '',
                    `${product.quantity ?? ''}${product.unit ?? ''}`,
                    Number(product.stock ?? 0),
                    costInfo.isBatchArray ? 'FIFO Batches' : 'Legacy Scalar',
                    costInfo.nextFifoCost ?? '',
                    costInfo.avgCost ?? '',
                    costInfo.batchCount,
                    draft.mrp,
                    draft.offerPrice,
                    offerMargin ? offerMargin.margin : '',
                    ...schemes.map((s) => draft.schemePrices[s.schemeId] ?? ''),
                ];
            }),
        });
        showToast(`Exported ${products.length} product price records to CSV.`, 'success');
    };

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="mx-auto max-w-full space-y-6">
                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Product Price Management
                        </h1>
                        <p className="mt-1 text-sm text-secondary/70">
                            Update product MRP, offer price, and scheme pricing alongside live FIFO distributor costs.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {dirtyProducts.length > 0 && (
                            <button
                                type="button"
                                onClick={handleSaveAllModified}
                                disabled={bulkSaving}
                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                            >
                                {bulkSaving ? (
                                    <LoaderCircle size={16} className="animate-spin" />
                                ) : (
                                    <CheckCircle2 size={16} />
                                )}
                                Save All Modified ({dirtyProducts.length})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            disabled={products.length === 0}
                            className="inline-flex items-center gap-2 rounded-xl border border-tertiary/50 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-gray-900 transition hover:bg-slate-100 disabled:opacity-50"
                        >
                            <Download size={16} className="text-secondary" />
                            Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={loading}
                            className="inline-flex items-center gap-2 rounded-xl border border-tertiary/60 bg-white px-4 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
                        >
                            <RefreshCw size={16} className={`text-secondary ${loading ? 'animate-spin' : ''}`} />
                            Refresh
                        </button>
                    </div>
                </div>

                {/* Search & Info Bar */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-2xl border border-tertiary/40 bg-white p-4 shadow-sm">
                    <div className="relative w-full lg:max-w-md">
                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
                            <Search size={18} className="text-secondary/50" />
                        </div>
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search by product name, SKU, or product ID..."
                            className="block w-full rounded-xl border border-tertiary/60 bg-slate-50 py-2.5 pl-10 pr-9 text-sm font-medium text-gray-900 outline-none transition placeholder:text-secondary/50 hover:bg-white focus:border-tertiary focus:bg-white focus:ring-1 focus:ring-tertiary/40"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                                aria-label="Clear search"
                                className="absolute inset-y-0 right-0 flex items-center pr-3 text-secondary/60 hover:text-gray-900"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-secondary/80">
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-1.5">
                            <Layers size={14} className="text-primary" />
                            Loaded: <strong className="text-gray-900">{products.length}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-1.5">
                            <Tag size={14} className="text-primary" />
                            Active Schemes:{' '}
                            <strong className="text-gray-900">
                                {schemesLoading ? '...' : schemes.length}
                            </strong>
                        </span>
                        {debouncedSearch && (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-700">
                                Direct Query: &ldquo;{debouncedSearch}&rdquo;
                            </span>
                        )}
                    </div>
                </div>

                {/* Table */}
                <div className="overflow-hidden rounded-2xl border border-tertiary/40 bg-white shadow-sm">
                    <div className="relative w-full overflow-x-auto">
                        <table className="w-full min-w-max border-collapse text-left text-sm">
                            <thead>
                                <tr className="border-b border-tertiary/40 bg-slate-50/90">
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        Product
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        SKU / ID
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        Category / Brand
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        Pack & Stock
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        FIFO Cost (€)
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        MRP (€)
                                    </th>
                                    <th className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-secondary/80">
                                        Offer Price (€)
                                    </th>
                                    {schemes.map((scheme) => (
                                        <th
                                            key={scheme.schemeId}
                                            className="whitespace-nowrap px-4 py-3.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50/50"
                                        >
                                            {scheme.schemeName} (€)
                                        </th>
                                    ))}
                                    <th className="sticky right-0 whitespace-nowrap bg-slate-50/95 px-4 py-3.5 text-right text-[11px] font-bold uppercase tracking-wider text-secondary/80 shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">
                                        Action
                                    </th>
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-tertiary/30">
                                {loading ? (
                                    <tr>
                                        <td
                                            colSpan={8 + schemes.length}
                                            className="px-6 py-16 text-center text-sm text-secondary/70"
                                        >
                                            <div className="flex flex-col items-center justify-center gap-2">
                                                <LoaderCircle size={24} className="animate-spin text-primary" />
                                                <span>Loading products and pricing...</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : products.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan={8 + schemes.length}
                                            className="px-6 py-16 text-center text-sm text-secondary/70"
                                        >
                                            {debouncedSearch
                                                ? `No products found matching "${debouncedSearch}".`
                                                : 'No products found.'}
                                        </td>
                                    </tr>
                                ) : (
                                    products.map((product) => {
                                        const draft = getRowDraft(product);
                                        const dirty = isRowDirty(product);
                                        const isSaving = Boolean(savingIds[product.id]);
                                        const costInfo = getDistributorCostInfo(product);
                                        const offerMargin = getMarginInfo(draft.offerPrice, costInfo.nextFifoCost);
                                        const batchTooltip = costInfo.activeBatches
                                            .map(
                                                (b, idx) =>
                                                    `#${idx + 1}: ${b.stock} units @ ${formatCurrency(b.price)}${b.purchaseId ? ` (${b.purchaseId})` : ''}`
                                            )
                                            .join('\n');

                                        return (
                                            <tr
                                                key={product.id}
                                                className={`transition-colors ${dirty ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'
                                                    }`}
                                            >
                                                {/* Product */}
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-3 min-w-[220px] max-w-[280px]">
                                                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-tertiary/40 bg-slate-100">
                                                            {product.thumbnail || product.images?.[0] ? (
                                                                <img
                                                                    src={product.thumbnail || product.images[0]}
                                                                    alt={product.productName || 'Product'}
                                                                    className="h-full w-full object-cover"
                                                                />
                                                            ) : (
                                                                <div className="flex h-full w-full items-center justify-center text-[10px] text-secondary/50">
                                                                    No img
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <p
                                                                className="truncate text-sm font-bold text-gray-900"
                                                                title={product.productName}
                                                            >
                                                                {product.productName || 'Unnamed product'}
                                                            </p>
                                                            <div className="mt-0.5 flex items-center gap-1.5">
                                                                <span
                                                                    className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-bold ${product.productVisible === false
                                                                        ? 'bg-slate-100 text-slate-600'
                                                                        : 'bg-emerald-50 text-emerald-700'
                                                                        }`}
                                                                >
                                                                    {product.productVisible === false ? 'Hidden' : 'Visible'}
                                                                </span>
                                                                <span className="text-[11px] text-secondary/70">
                                                                    Base: {formatCurrency(product.offerPrice ?? product.mrp ?? 0)}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>

                                                {/* SKU / ID */}
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    <p className="text-xs font-bold text-gray-900">
                                                        {product.productSKU || '—'}
                                                    </p>
                                                    <p className="text-[11px] font-medium text-secondary/70">
                                                        ID: {product.productId || '—'}
                                                    </p>
                                                </td>

                                                {/* Category / Brand */}
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    <p className="text-xs font-semibold text-gray-900">
                                                        {product.category || '—'}
                                                    </p>
                                                    <p className="text-[11px] text-secondary/70">
                                                        {product.brand || '—'}
                                                    </p>
                                                </td>

                                                {/* Pack & Stock */}
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    <p className="text-xs font-semibold text-gray-900">
                                                        {product.quantity ?? '—'} {product.unit || ''}
                                                    </p>
                                                    <p
                                                        className={`text-[11px] font-bold ${Number(product.stock) <= 0
                                                            ? 'text-rose-600'
                                                            : Number(product.stock) <= 5
                                                                ? 'text-amber-600'
                                                                : 'text-emerald-600'
                                                            }`}
                                                    >
                                                        Stock: {Number(product.stock ?? 0)}
                                                    </p>
                                                </td>

                                                {/* FIFO Distributor Cost */}
                                                <td
                                                    className="whitespace-nowrap px-4 py-3"
                                                    title={batchTooltip || (costInfo.isBatchArray ? 'Managed via FIFO purchase batches' : 'Legacy distributor price')}
                                                >
                                                    {costInfo.nextFifoCost !== null ? (
                                                        <div>
                                                            <p className="text-xs font-bold text-gray-900">
                                                                {formatCurrency(costInfo.nextFifoCost)}
                                                            </p>
                                                            <p className="text-[11px] text-secondary/70">
                                                                {costInfo.isBatchArray ? (
                                                                    <>
                                                                        Avg: {formatCurrency(costInfo.avgCost)} · {costInfo.batchCount}{' '}
                                                                        {costInfo.batchCount === 1 ? 'batch' : 'batches'}
                                                                    </>
                                                                ) : (
                                                                    'Legacy cost'
                                                                )}
                                                            </p>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] font-medium text-secondary/50">
                                                            {costInfo.isBatchArray ? 'No active batch' : '—'}
                                                        </span>
                                                    )}
                                                </td>

                                                {/* MRP */}
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={draft.mrp}
                                                        disabled={isSaving || bulkSaving}
                                                        onChange={(e) =>
                                                            updatePriceField(product.id, 'mrp', e.target.value)
                                                        }
                                                        aria-label={`MRP for ${product.productName || 'product'}`}
                                                        className="w-24 rounded-lg border border-tertiary/60 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:ring-1 focus:ring-primary/20"
                                                    />
                                                </td>

                                                {/* Offer Price */}
                                                <td className="whitespace-nowrap px-4 py-3">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={draft.offerPrice}
                                                        disabled={isSaving || bulkSaving}
                                                        onChange={(e) =>
                                                            updatePriceField(product.id, 'offerPrice', e.target.value)
                                                        }
                                                        aria-label={`Offer Price for ${product.productName || 'product'}`}
                                                        className={`w-24 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-bold text-gray-900 outline-none transition ${offerMargin?.isBelowCost
                                                            ? 'border-rose-400 focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20'
                                                            : 'border-tertiary/60 focus:border-primary focus:ring-1 focus:ring-primary/20'
                                                            }`}
                                                    />
                                                    {offerMargin && (
                                                        <p
                                                            className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${offerMargin.isBelowCost
                                                                ? 'text-rose-600'
                                                                : 'text-emerald-600'
                                                                }`}
                                                        >
                                                            {offerMargin.isBelowCost && <AlertTriangle size={10} />}
                                                            {offerMargin.margin >= 0 ? '+' : ''}
                                                            {formatCurrency(offerMargin.margin)}
                                                            {offerMargin.marginPct !== null ? ` (${offerMargin.marginPct}%)` : ''}
                                                        </p>
                                                    )}
                                                </td>

                                                {/* Scheme Pricing Columns */}
                                                {schemes.map((scheme) => {
                                                    const isSchemeAdded =
                                                        Array.isArray(product.schemes) &&
                                                        product.schemes.some(
                                                            (item) => item.schemeId === scheme.schemeId
                                                        );
                                                    const schemeMargin = isSchemeAdded
                                                        ? getMarginInfo(draft.schemePrices[scheme.schemeId], costInfo.nextFifoCost)
                                                        : null;

                                                    return (
                                                        <td
                                                            key={scheme.schemeId}
                                                            className="whitespace-nowrap bg-indigo-50/20 px-4 py-3"
                                                        >
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                step="0.01"
                                                                placeholder={isSchemeAdded ? '0.00' : 'Not added'}
                                                                value={
                                                                    isSchemeAdded
                                                                        ? draft.schemePrices[scheme.schemeId] ?? ''
                                                                        : ''
                                                                }
                                                                disabled={!isSchemeAdded || isSaving || bulkSaving}
                                                                title={
                                                                    isSchemeAdded
                                                                        ? `Update ${scheme.schemeName} price`
                                                                        : `${scheme.schemeName} is not added to this product`
                                                                }
                                                                onChange={(e) => {
                                                                    if (!isSchemeAdded) return;
                                                                    updateSchemePriceField(
                                                                        product.id,
                                                                        scheme.schemeId,
                                                                        e.target.value
                                                                    );
                                                                }}
                                                                aria-label={`${scheme.schemeName} price for ${product.productName || 'product'
                                                                    }`}
                                                                className={`w-24 rounded-lg border px-2.5 py-1.5 text-xs outline-none transition ${isSchemeAdded
                                                                    ? schemeMargin?.isBelowCost
                                                                        ? 'border-rose-400 bg-white font-bold text-gray-900 focus:border-rose-500 focus:ring-1 focus:ring-rose-500/20'
                                                                        : 'border-indigo-200 bg-white font-bold text-gray-900 placeholder:font-normal placeholder:text-secondary/40 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20'
                                                                    : 'cursor-not-allowed border-slate-200 bg-slate-100 font-normal text-slate-400 placeholder:text-slate-400'
                                                                    }`}
                                                            />
                                                            {schemeMargin && (
                                                                <p
                                                                    className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${schemeMargin.isBelowCost
                                                                        ? 'text-rose-600'
                                                                        : 'text-emerald-600'
                                                                        }`}
                                                                >
                                                                    {schemeMargin.isBelowCost && <AlertTriangle size={10} />}
                                                                    {schemeMargin.margin >= 0 ? '+' : ''}
                                                                    {formatCurrency(schemeMargin.margin)}
                                                                    {schemeMargin.marginPct !== null ? ` (${schemeMargin.marginPct}%)` : ''}
                                                                </p>
                                                            )}
                                                        </td>
                                                    );
                                                })}

                                                {/* Actions */}
                                                <td className="sticky right-0 whitespace-nowrap bg-white/95 px-4 py-3 text-right shadow-[-6px_0_12px_-6px_rgba(0,0,0,0.08)]">
                                                    <div className="inline-flex items-center justify-end gap-1.5">
                                                        {dirty && (
                                                            <button
                                                                type="button"
                                                                onClick={() => resetRowDraft(product.id)}
                                                                disabled={isSaving || bulkSaving}
                                                                title="Reset changes"
                                                                className="rounded-lg border border-tertiary/50 bg-slate-50 p-1.5 text-secondary transition hover:bg-slate-100 hover:text-gray-900 disabled:opacity-50"
                                                            >
                                                                <RotateCcw size={14} />
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => saveSingleProduct(product)}
                                                            disabled={isSaving || bulkSaving || !dirty}
                                                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${dirty
                                                                ? 'bg-primary text-white shadow-sm hover:bg-secondary active:scale-95'
                                                                : 'bg-slate-100 text-secondary/60 cursor-not-allowed'
                                                                }`}
                                                        >
                                                            {isSaving ? (
                                                                <LoaderCircle size={13} className="animate-spin" />
                                                            ) : (
                                                                <Save size={13} />
                                                            )}
                                                            {isSaving ? 'Saving...' : 'Update'}
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Load More Footer */}
                    {!loading && hasMore && (
                        <div className="flex items-center justify-center border-t border-tertiary/30 bg-slate-50/50 px-4 py-4">
                            <button
                                type="button"
                                onClick={handleLoadMore}
                                disabled={loadingMore}
                                className="inline-flex items-center gap-2 rounded-xl border border-tertiary/60 bg-white px-5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
                            >
                                {loadingMore ? (
                                    <LoaderCircle size={16} className="animate-spin text-primary" />
                                ) : (
                                    <ChevronDown size={16} className="text-secondary" />
                                )}
                                {loadingMore
                                    ? 'Loading more products...'
                                    : `Load more products (${products.length} loaded)`}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
