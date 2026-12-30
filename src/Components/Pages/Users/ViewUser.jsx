/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    ArrowLeft,
    User as UserIcon,
    ShoppingBag,
    Mail,
    Phone,
    MapPin,
    Clock,
    CreditCard,
    Euro,
    Package,
    CheckCircle2,
    Truck,
    Eye,
    Tag,
    Loader2,
    Copy,
    Check,
    TicketPercent,
    Wallet,
    ShieldAlert,
    ShieldCheck,
    Calendar,
    Smartphone,
    Search
} from 'lucide-react';
import UserWalletSection from './UserWalletSection';
import {
    collection,
    doc,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    updateDoc,
    where
} from 'firebase/firestore';
import { app, db } from '../../Config/Firebase';
import CommonTable from '../../Shared/Pages/CommonTable';
import { formatCurrency, formatNumber } from '../../Shared/utils/formatters';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';

const functions = getFunctions(app, 'europe-west1');
const manageSchemeCallable = httpsCallable(functions, 'manageScheme');
const manageDeliveryPlaceCallable = httpsCallable(functions, 'manageDeliveryPlace');

const ORDERS_BATCH = 50;

const parseDateObj = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === 'function') return value.toDate();
    if (value?.seconds != null) return new Date(value.seconds * 1000);
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

const formatDateTime = (value) => {
    const d = parseDateObj(value);
    if (!d) return '—';
    return d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

const normalizeStatus = (data = {}) => {
    if (data.isBlocked === true || String(data.status || '').toLowerCase() === 'blocked') {
        return 'Blocked';
    }
    if (data.isActive === false || String(data.status || '').toLowerCase() === 'inactive') {
        return 'Inactive';
    }
    return 'Active';
};

export default function ViewUser() {
    const location = useLocation();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const confirm = useConfirm();

    const [activeTab, setActiveTab] = useState('details');
    const [copiedUid, setCopiedUid] = useState(false);

    const passedCustomer = location.state?.customer || null;
    const queryUid = new URLSearchParams(location.search).get('uid');
    const userId = queryUid || passedCustomer?.uid || passedCustomer?.id || null;

    const [userDocLoaded, setUserDocLoaded] = useState(false);
    const [userDocData, setUserDocData] = useState(null);
    const [ledgerData, setLedgerData] = useState(null);
    const [savedAddresses, setSavedAddresses] = useState([]);
    const [orders, setOrders] = useState([]);
    const [orderLimit, setOrderLimit] = useState(ORDERS_BATCH);
    const [loadingOrders, setLoadingOrders] = useState(Boolean(userId));
    const [updatingStatus, setUpdatingStatus] = useState(false);

    // Promo code usage state
    const [userPromoDocs, setUserPromoDocs] = useState([]);
    const [legacyPromoDocs, setLegacyPromoDocs] = useState([]);
    const [matchedPromoCatalog, setMatchedPromoCatalog] = useState([]);
    const [loadingPromos, setLoadingPromos] = useState(Boolean(userId));

    // Subscribe to live users/{userId} document
    useEffect(() => {
        if (!userId) {
            setUserDocLoaded(true);
            return undefined;
        }

        const unsubscribe = onSnapshot(
            doc(db, 'users', userId),
            (docSnap) => {
                if (docSnap.exists()) {
                    setUserDocData({ id: docSnap.id, ...docSnap.data() });
                } else {
                    setUserDocData(null);
                }
                setUserDocLoaded(true);
            },
            (err) => {
                console.warn('Customer profile subscription warning:', err?.message || err);
                setUserDocLoaded(true);
            }
        );

        return unsubscribe;
    }, [userId]);

    // Subscribe to user_ledgers/{userId}
    useEffect(() => {
        if (!userId) return undefined;

        const unsubscribe = onSnapshot(
            doc(db, 'user_ledgers', userId),
            (docSnap) => {
                if (docSnap.exists()) {
                    setLedgerData(docSnap.data());
                } else {
                    setLedgerData(null);
                }
            },
            () => {}
        );

        return unsubscribe;
    }, [userId]);

    // Subscribe to users/{userId}/addresses subcollection if present
    useEffect(() => {
        if (!userId) return undefined;

        const unsubscribe = onSnapshot(
            query(collection(db, 'users', userId, 'addresses'), limit(20)),
            (snapshot) => {
                setSavedAddresses(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
            },
            () => {}
        );

        return unsubscribe;
    }, [userId]);

    // Subscribe to promo code usages (users/{userId}/promoCodes, used_promocodes, and promocodes where usersUsed contains userId)
    useEffect(() => {
        if (!userId) {
            setLoadingPromos(false);
            return undefined;
        }

        setLoadingPromos(true);
        const unsubPromoCodes = onSnapshot(
            query(collection(db, 'users', userId, 'promoCodes'), limit(100)),
            (snapshot) => {
                setUserPromoDocs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
                setLoadingPromos(false);
            },
            () => setLoadingPromos(false)
        );

        const unsubLegacy = onSnapshot(
            query(collection(db, 'users', userId, 'used_promocodes'), limit(100)),
            (snapshot) => {
                setLegacyPromoDocs(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
            },
            () => {}
        );

        const unsubCatalog = onSnapshot(
            query(collection(db, 'promocodes'), where('usersUsed', 'array-contains', userId), limit(100)),
            (snapshot) => {
                setMatchedPromoCatalog(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
            },
            () => {}
        );

        return () => {
            unsubPromoCodes();
            unsubLegacy();
            unsubCatalog();
        };
    }, [userId]);

    // Subscribe to customer orders (bounded)
    useEffect(() => {
        if (!userId) {
            setLoadingOrders(false);
            return undefined;
        }

        setLoadingOrders(true);
        let isMounted = true;
        let primaryUserUnsub = null;
        let fallbackUserUnsub = null;
        let primaryCustUnsub = null;
        let fallbackCustUnsub = null;
        let ordersByUser = [];
        let ordersByCustomer = [];

        const mergeAndSet = () => {
            if (!isMounted) return;
            const mergedMap = new Map();
            [...ordersByUser, ...ordersByCustomer].forEach((orderItem) => {
                mergedMap.set(orderItem.docId, orderItem);
            });
            const list = Array.from(mergedMap.values());
            list.sort((a, b) => {
                const msA = parseDateObj(a.createdAt || a.orderDate)?.getTime() || 0;
                const msB = parseDateObj(b.createdAt || b.orderDate)?.getTime() || 0;
                return msB - msA;
            });
            setOrders(list);
            setLoadingOrders(false);
        };

        const mapDocs = (snapshot) =>
            snapshot.docs.map((docSnap) => ({
                docId: docSnap.id,
                ...docSnap.data(),
            }));

        try {
            const orderedUserQuery = query(
                collection(db, 'orders'),
                where('userId', '==', userId),
                orderBy('createdAt', 'desc'),
                limit(orderLimit)
            );

            primaryUserUnsub = onSnapshot(
                orderedUserQuery,
                (snapshot) => {
                    ordersByUser = mapDocs(snapshot);
                    mergeAndSet();
                },
                (err) => {
                    console.warn('Customer orders (userId) ordered query failed, falling back:', err?.message || err);
                    if (typeof primaryUserUnsub === 'function') {
                        primaryUserUnsub();
                        primaryUserUnsub = null;
                    }
                    if (!isMounted) return;
                    fallbackUserUnsub = onSnapshot(
                        query(collection(db, 'orders'), where('userId', '==', userId), limit(orderLimit)),
                        (snapshot) => {
                            ordersByUser = mapDocs(snapshot);
                            mergeAndSet();
                        },
                        (fallbackErr) => {
                            console.error('Failed to load customer orders (userId):', fallbackErr);
                            if (isMounted) setLoadingOrders(false);
                        }
                    );
                }
            );

            const orderedCustomerQuery = query(
                collection(db, 'orders'),
                where('customerId', '==', userId),
                orderBy('createdAt', 'desc'),
                limit(orderLimit)
            );

            primaryCustUnsub = onSnapshot(
                orderedCustomerQuery,
                (snapshot) => {
                    ordersByCustomer = mapDocs(snapshot);
                    mergeAndSet();
                },
                (err) => {
                    console.warn('Customer orders (customerId) ordered query failed, falling back:', err?.message || err);
                    if (typeof primaryCustUnsub === 'function') {
                        primaryCustUnsub();
                        primaryCustUnsub = null;
                    }
                    if (!isMounted) return;
                    fallbackCustUnsub = onSnapshot(
                        query(collection(db, 'orders'), where('customerId', '==', userId), limit(orderLimit)),
                        (snapshot) => {
                            ordersByCustomer = mapDocs(snapshot);
                            mergeAndSet();
                        },
                        (fallbackErr) => {
                            console.warn('Customer orders (customerId) fallback warning:', fallbackErr?.message || fallbackErr);
                        }
                    );
                }
            );
        } catch (error) {
            console.error('Error loading customer orders:', error);
            setLoadingOrders(false);
        }

        return () => {
            isMounted = false;
            if (typeof primaryUserUnsub === 'function') primaryUserUnsub();
            if (typeof fallbackUserUnsub === 'function') fallbackUserUnsub();
            if (typeof primaryCustUnsub === 'function') primaryCustUnsub();
            if (typeof fallbackCustUnsub === 'function') fallbackCustUnsub();
        };
    }, [userId, orderLimit]);

    // Load schemes
    const [schemeLoading, setSchemeLoading] = useState(false);
    const [schemeOptions, setSchemeOptions] = useState([]);
    const [selectedSchemeId, setSelectedSchemeId] = useState('');
    const [savingScheme, setSavingScheme] = useState(false);

    // Load delivery places
    const [placeLoading, setPlaceLoading] = useState(false);
    const [placeOptions, setPlaceOptions] = useState([]);
    const [selectedPlaceId, setSelectedPlaceId] = useState('');
    const [placeSearch, setPlaceSearch] = useState('');
    const [syncSchemeOnPlaceSave, setSyncSchemeOnPlaceSave] = useState(false);
    const [savingPlace, setSavingPlace] = useState(false);

    const existingSchemeId = useMemo(() => {
        const raw = userDocData?.schemeId ?? passedCustomer?.schemeId ?? '';
        if (Array.isArray(raw)) return raw[0] || '';
        return raw || '';
    }, [userDocData?.schemeId, passedCustomer?.schemeId]);

    const existingPlaceId = useMemo(() => {
        return String(userDocData?.placeId ?? passedCustomer?.placeId ?? '').trim();
    }, [userDocData?.placeId, passedCustomer?.placeId]);

    useEffect(() => {
        setSelectedSchemeId(existingSchemeId);
    }, [existingSchemeId]);

    useEffect(() => {
        setSelectedPlaceId(existingPlaceId);
    }, [existingPlaceId]);

    useEffect(() => {
        let active = true;

        const loadSchemesAndPlaces = async () => {
            setSchemeLoading(true);
            setPlaceLoading(true);
            try {
                const [schemeRes, placeRes] = await Promise.all([
                    manageSchemeCallable({ action: 'list' }).catch((err) => ({ error: err })),
                    manageDeliveryPlaceCallable({ action: 'list' }).catch((err) => ({ error: err })),
                ]);

                if (!active) return;

                if (schemeRes?.data?.success) {
                    setSchemeOptions(Array.isArray(schemeRes.data.data) ? schemeRes.data.data : []);
                } else if (schemeRes?.error) {
                    console.error('Failed to load schemes:', schemeRes.error);
                    showToast(schemeRes.error.message || 'Unable to load schemes.', 'error');
                }

                if (placeRes?.data?.success) {
                    setPlaceOptions(Array.isArray(placeRes.data.data) ? placeRes.data.data : []);
                } else if (placeRes?.error) {
                    console.error('Failed to load delivery places:', placeRes.error);
                }
            } finally {
                if (active) {
                    setSchemeLoading(false);
                    setPlaceLoading(false);
                }
            }
        };

        loadSchemesAndPlaces();

        return () => {
            active = false;
        };
    }, [showToast]);

    const currentAssignedScheme = useMemo(
        () => schemeOptions.find((item) => (item.schemeId || item.id) === existingSchemeId) || null,
        [schemeOptions, existingSchemeId]
    );

    const currentAssignedPlace = useMemo(
        () => placeOptions.find((item) => (item.placeId || item.id) === existingPlaceId) || null,
        [placeOptions, existingPlaceId]
    );

    const handleAssignScheme = async (schemeIdToSave = selectedSchemeId) => {
        if (!userId) {
            showToast('User ID is missing.', 'error');
            return;
        }

        setSavingScheme(true);
        try {
            const nextSchemeId = schemeIdToSave || null;
            const matched = schemeOptions.find((s) => (s.schemeId || s.id) === nextSchemeId);
            const nextSchemeName = nextSchemeId ? (matched?.schemeName || '') : '';

            await updateDoc(doc(db, 'users', userId), {
                schemeId: nextSchemeId,
                schemeName: nextSchemeName,
                updatedAt: serverTimestamp(),
            });

            setSelectedSchemeId(nextSchemeId || '');
            showToast(
                nextSchemeId
                    ? 'Scheme assigned to user successfully.'
                    : 'Scheme removed from user successfully.',
                'success'
            );
        } catch (error) {
            console.error('Failed to assign scheme:', error);
            showToast(error.message || 'Failed to update user scheme.', 'error');
        } finally {
            setSavingScheme(false);
        }
    };

    const handleAssignPlace = async (placeIdToSave = selectedPlaceId) => {
        if (!userId) {
            showToast('User ID is missing.', 'error');
            return;
        }

        setSavingPlace(true);
        try {
            const nextPlaceId = String(placeIdToSave || '').trim();
            const matchedPlace = placeOptions.find((p) => (p.placeId || p.id) === nextPlaceId);

            const updatePayload = {
                placeId: nextPlaceId,
                placeName: nextPlaceId ? (matchedPlace?.city || matchedPlace?.placeName || '') : '',
                updatedAt: serverTimestamp(),
            };

            if (nextPlaceId && matchedPlace?.city) {
                updatePayload.city = matchedPlace.city;
            }

            if (nextPlaceId && syncSchemeOnPlaceSave && matchedPlace?.schemeId) {
                const matchedScheme = schemeOptions.find((s) => (s.schemeId || s.id) === matchedPlace.schemeId);
                updatePayload.schemeId = matchedPlace.schemeId;
                updatePayload.schemeName = matchedScheme?.schemeName || matchedPlace.schemeName || '';
            }

            await updateDoc(doc(db, 'users', userId), updatePayload);
            setSelectedPlaceId(nextPlaceId);

            showToast(
                nextPlaceId
                    ? 'Delivery place updated for user.'
                    : 'Assigned place removed from user.',
                'success'
            );
        } catch (error) {
            console.error('Failed to assign place:', error);
            showToast(error.message || 'Failed to update user place.', 'error');
        } finally {
            setSavingPlace(false);
        }
    };

    const handleStatusChange = async (nextStatus) => {
        if (!userId) return;
        const ok = await confirm({
            title: `${nextStatus === 'Blocked' ? 'Block' : nextStatus === 'Inactive' ? 'Deactivate' : 'Activate'} Customer`,
            message: `Are you sure you want to mark this customer as ${nextStatus}?`,
            confirmLabel: nextStatus === 'Blocked' ? 'Block Customer' : 'Confirm',
        });
        if (!ok) return;

        setUpdatingStatus(true);
        try {
            await updateDoc(doc(db, 'users', userId), {
                status: nextStatus,
                isActive: nextStatus === 'Active',
                isBlocked: nextStatus === 'Blocked',
                updatedAt: serverTimestamp(),
            });
            showToast(`Customer marked as ${nextStatus}.`, 'success');
        } catch (error) {
            console.error('Failed to update status:', error);
            showToast(error.message || 'Unable to update customer status.', 'error');
        } finally {
            setUpdatingStatus(false);
        }
    };

    const handleCopyUid = () => {
        if (!userId) return;
        navigator.clipboard?.writeText(userId);
        setCopiedUid(true);
        setTimeout(() => setCopiedUid(false), 1800);
    };

    const customer = useMemo(() => {
        if (!userId) return null;
        const base = userDocData || passedCustomer || {};
        const latestOrder = orders[0] || {};
        const address = base.deliveryAddress || base.address || latestOrder.deliveryAddress || null;

        return {
            id: userId,
            name: base.name || base.displayName || base.fullName || latestOrder.customerName || 'Unnamed Customer',
            email: base.email || latestOrder.customerEmail || '—',
            phone: base.phone || base.phoneNumber || base.mobile || ledgerData?.mobile || latestOrder.customerPhone || '—',
            status: userDocData ? normalizeStatus(userDocData) : (passedCustomer?.status || 'Active'),
            address,
            platform: base.platform || '—',
            city: base.city || currentAssignedPlace?.city || address?.city || '—',
            placeName: base.placeName || currentAssignedPlace?.city || currentAssignedPlace?.placeName || (existingPlaceId || 'No place assigned'),
            deliveryType: currentAssignedPlace?.deliveryType || '—',
            postalCode: currentAssignedPlace?.postalCode || address?.postalCode || address?.zip || '—',
            createdAt: base.createdAt || null,
            updatedAt: base.updatedAt || null,
            notes: base.notes || '',
        };
    }, [userId, userDocData, passedCustomer, ledgerData, orders, currentAssignedPlace, existingPlaceId]);

    const orderHistory = useMemo(() => {
        return orders.map((order) => {
            const d = parseDateObj(order.createdAt || order.orderDate);
            const itemsArr = Array.isArray(order.items) ? order.items : [];
            const itemSummary = itemsArr.length > 0
                ? `${itemsArr.length} ${itemsArr.length === 1 ? 'item' : 'items'} (${itemsArr.slice(0, 3).map((i) => i.productName || i.name || 'Item').join(', ')})`
                : `${order.totalItems || 0} items`;

            const discountVal = Number(order.discount ?? order.promoDiscount ?? 0);

            return {
                id: order.orderId || order.docId,
                docId: order.docId,
                date: d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
                time: d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—',
                items: itemSummary,
                paymentMethod: order.paymentMethod || 'Cash on Delivery',
                promoCode: order.promoCode || order.promoCodeDetails?.code || '',
                promoCodeId: order.promoCodeId || order.promoCodeDetails?.id || '',
                discountRaw: discountVal,
                discount: formatCurrency(discountVal),
                totalRaw: Number(order.totalAmount ?? order.total ?? 0),
                total: formatCurrency(order.totalAmount ?? order.total ?? 0),
                status: order.status || 'New',
                rawOrder: { id: order.docId, orderDocId: order.docId, ...order },
            };
        });
    }, [orders]);

    // Aggregate promo code usage from subcollections, catalog, user doc, and orders
    const promoUsageSummary = useMemo(() => {
        const promoOrders = orderHistory.filter((o) => Boolean(o.promoCode || o.promoCodeId || o.discountRaw > 0));
        const totalDiscountSaved = promoOrders.reduce((sum, o) => sum + o.discountRaw, 0);

        const byCodeMap = new Map();

        const upsertCode = (key, patch) => {
            const existing = byCodeMap.get(key) || {
                key,
                code: key,
                promoId: key,
                timesUsed: 0,
                usagePerUser: null,
                totalDiscount: 0,
                lastUsedAt: null,
                status: null,
            };
            byCodeMap.set(key, { ...existing, ...patch });
        };

        matchedPromoCatalog.forEach((p) => {
            const countFromCatalog = Number(p.usedBy?.[userId] ?? 0);
            const key = p.id;
            upsertCode(key, {
                promoId: p.id,
                code: p.code || p.id,
                timesUsed: countFromCatalog,
                usagePerUser: p.usagePerUser ?? null,
                status: p.status !== false ? 'Active' : 'Inactive',
                lastUsedAt: p.lastUsedAt || null,
            });
        });

        [...userPromoDocs, ...legacyPromoDocs].forEach((docItem) => {
            const key = docItem.promoDocId || docItem.promoCodeId || docItem.id;
            const prev = byCodeMap.get(key);
            const count = Math.max(Number(docItem.count ?? 0), prev?.timesUsed ?? 0);
            upsertCode(key, {
                promoId: key,
                code: docItem.code || prev?.code || key,
                timesUsed: count,
                lastUsedAt: docItem.updatedAt || prev?.lastUsedAt || null,
            });
        });

        const mapCounts = userDocData?.usedPromoCodesCount;
        if (mapCounts && typeof mapCounts === 'object') {
            Object.entries(mapCounts).forEach(([k, v]) => {
                const prev = byCodeMap.get(k);
                const count = Math.max(Number(v ?? 0), prev?.timesUsed ?? 0);
                if (count > 0) {
                    upsertCode(k, {
                        code: prev?.code || k,
                        timesUsed: count,
                    });
                }
            });
        }

        promoOrders.forEach((o) => {
            const key = o.promoCodeId || o.promoCode;
            if (!key) return;
            const prev = byCodeMap.get(key);
            upsertCode(key, {
                code: o.promoCode || prev?.code || key,
                timesUsed: Math.max(prev?.timesUsed ?? 0, 1),
                totalDiscount: (prev?.totalDiscount ?? 0) + o.discountRaw,
            });
        });

        const codeRows = Array.from(byCodeMap.values()).map((row) => ({
            ...row,
            lastUsedFormatted: formatDateTime(row.lastUsedAt),
            totalDiscountFormatted: formatCurrency(row.totalDiscount),
        }));

        return {
            promoOrders,
            totalDiscountSaved,
            codeRows,
        };
    }, [orderHistory, matchedPromoCatalog, userPromoDocs, legacyPromoDocs, userDocData?.usedPromoCodesCount, userId]);

    const filteredPlaces = useMemo(() => {
        const q = placeSearch.trim().toLowerCase();
        if (!q) return placeOptions;
        return placeOptions.filter((p) =>
            String(p.city || '').toLowerCase().includes(q) ||
            String(p.placeName || '').toLowerCase().includes(q) ||
            String(p.postalCode || '').toLowerCase().includes(q) ||
            String(p.state || '').toLowerCase().includes(q)
        );
    }, [placeOptions, placeSearch]);

    const totalOrdersCount = Math.max(Number(ledgerData?.orders ?? passedCustomer?.orders ?? 0), orderHistory.length);
    const totalSpendNum = Number(
        ledgerData?.recievableAmount ??
        orderHistory.reduce((sum, o) => sum + o.totalRaw, 0)
    );
    const avgOrderValue = totalOrdersCount > 0 ? totalSpendNum / totalOrdersCount : 0;

    const getStatusBadge = (status) => {
        switch (String(status || '').toLowerCase()) {
            case 'delivered':
            case 'completed':
                return 'bg-emerald-50 text-emerald-700 border-emerald-200';
            case 'processing':
                return 'bg-amber-50 text-amber-700 border-amber-200';
            case 'dispatch':
            case 'dispatched':
            case 'shipped':
                return 'bg-blue-50 text-blue-700 border-blue-200';
            case 'cancelled':
            case 'canceled':
                return 'bg-rose-50 text-rose-700 border-rose-200';
            default:
                return 'bg-slate-50 text-slate-700 border-slate-200';
        }
    };

    if (!customer) {
        return (
            <div className="min-h-screen bg-white p-8 flex flex-col items-center justify-center text-center space-y-4">
                <p className="text-lg font-bold text-gray-900">No customer selected</p>
                <p className="text-sm text-secondary">Select a customer from the Customers list to view their profile and orders.</p>
                <button
                    type="button"
                    onClick={() => navigate('/users')}
                    className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-secondary transition-colors"
                >
                    Back to Customers
                </button>
            </div>
        );
    }

    if (userDocLoaded && !userDocData && !passedCustomer && orders.length === 0) {
        return (
            <div className="min-h-screen bg-white p-8 flex flex-col items-center justify-center text-center space-y-4">
                <p className="text-lg font-bold text-gray-900">Customer not found</p>
                <p className="text-sm text-secondary">No customer record exists for ID <span className="font-mono font-semibold">{userId}</span>.</p>
                <button
                    type="button"
                    onClick={() => navigate('/users')}
                    className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-secondary transition-colors"
                >
                    Back to Customers
                </button>
            </div>
        );
    }

    const allAddresses = [
        ...savedAddresses.map((addr) => ({ ...addr, source: 'Saved Address' })),
        ...(Array.isArray(userDocData?.addresses) ? userDocData.addresses.map((addr, idx) => ({ id: `arr-${idx}`, ...addr, source: 'Saved Address' })) : []),
    ];

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="max-w-7xl mx-auto space-y-6">

                {/* Top Header with Back Navigation & Quick Actions */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className="p-2.5 bg-white border border-tertiary/60 rounded-xl text-secondary hover:bg-slate-50 hover:text-gray-900 transition-colors shadow-sm focus:outline-none"
                            title="Go Back"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                                    {customer.name}
                                </h1>
                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${customer.status === 'Active'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : customer.status === 'Inactive'
                                        ? 'bg-slate-100 text-slate-600 border-slate-200'
                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}>
                                    {customer.status}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-xs text-secondary/80">
                                <span className="font-mono">UID: {customer.id}</span>
                                <button
                                    type="button"
                                    onClick={handleCopyUid}
                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-100 text-secondary transition"
                                    title="Copy UID"
                                >
                                    {copiedUid ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        {customer.status !== 'Blocked' ? (
                            <button
                                type="button"
                                onClick={() => handleStatusChange('Blocked')}
                                disabled={updatingStatus}
                                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold hover:bg-rose-100 transition-colors disabled:opacity-50"
                            >
                                <ShieldAlert size={15} />
                                <span>Block</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => handleStatusChange('Active')}
                                disabled={updatingStatus}
                                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold hover:bg-emerald-100 transition-colors disabled:opacity-50"
                            >
                                <ShieldCheck size={15} />
                                <span>Unblock</span>
                            </button>
                        )}

                        {ledgerData && (
                            <button
                                type="button"
                                onClick={() => navigate(`/customer-ledger/view/${encodeURIComponent(userId)}`)}
                                className="flex items-center gap-2 px-4 py-2.5 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none"
                            >
                                <Wallet size={16} className="text-secondary" />
                                <span>View Ledger</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => navigate('/orders')}
                            className="flex items-center gap-2 px-4 py-2.5 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none"
                        >
                            <ShoppingBag size={16} className="text-secondary" />
                            <span>All Orders</span>
                        </button>
                    </div>
                </div>

                {/* Order Summary Stat Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-5 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <ShoppingBag size={24} />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-secondary uppercase tracking-wider">Total Orders</p>
                            <p className="text-2xl font-black text-gray-900 mt-0.5">{formatNumber(totalOrdersCount)}</p>
                            <p className="text-[11px] font-semibold text-blue-600 mt-0.5">Lifetime purchases</p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                            <Euro size={24} />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-secondary uppercase tracking-wider">Total Spend</p>
                            <p className="text-2xl font-black text-emerald-600 mt-0.5">{formatCurrency(totalSpendNum)}</p>
                            <p className="text-[11px] font-semibold text-emerald-600 mt-0.5">Gross revenue</p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                            <Package size={24} />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-secondary uppercase tracking-wider">Avg. Order Value</p>
                            <p className="text-2xl font-black text-gray-900 mt-0.5">{formatCurrency(avgOrderValue)}</p>
                            <p className="text-[11px] font-semibold text-purple-600 mt-0.5">Per transaction</p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-4">
                        <div className="h-12 w-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                            <TicketPercent size={24} />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-secondary uppercase tracking-wider">Promo Savings</p>
                            <p className="text-2xl font-black text-gray-900 mt-0.5">{formatCurrency(promoUsageSummary.totalDiscountSaved)}</p>
                            <p className="text-[11px] font-semibold text-amber-600 mt-0.5">
                                {promoUsageSummary.codeRows.length} {promoUsageSummary.codeRows.length === 1 ? 'code used' : 'codes used'}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Main Tabbed Card */}
                <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 overflow-hidden">

                    <div className="flex overflow-x-auto border-b border-tertiary/40 bg-slate-50/60">
                        <button
                            type="button"
                            onClick={() => setActiveTab('details')}
                            className={`flex items-center gap-2 whitespace-nowrap px-5 py-4 text-sm font-bold transition-all relative ${activeTab === 'details'
                                ? 'text-primary bg-white'
                                : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                }`}
                        >
                            <UserIcon size={17} />
                            <span>User Details & Address</span>
                            {activeTab === 'details' && (
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('orders')}
                            className={`flex items-center gap-2 whitespace-nowrap px-5 py-4 text-sm font-bold transition-all relative ${activeTab === 'orders'
                                ? 'text-primary bg-white'
                                : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                }`}
                        >
                            <ShoppingBag size={17} />
                            <span>Orders ({orderHistory.length})</span>
                            {activeTab === 'orders' && (
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('place')}
                            className={`flex items-center gap-2 whitespace-nowrap px-5 py-4 text-sm font-bold transition-all relative ${activeTab === 'place'
                                ? 'text-primary bg-white'
                                : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                }`}
                        >
                            <MapPin size={17} />
                            <span>Assign Place</span>
                            {activeTab === 'place' && (
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('scheme')}
                            className={`flex items-center gap-2 whitespace-nowrap px-5 py-4 text-sm font-bold transition-all relative ${activeTab === 'scheme'
                                ? 'text-primary bg-white'
                                : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                }`}
                        >
                            <Tag size={17} />
                            <span>Assign Scheme</span>
                            {activeTab === 'scheme' && (
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('promos')}
                            className={`flex items-center gap-2 whitespace-nowrap px-5 py-4 text-sm font-bold transition-all relative ${activeTab === 'promos'
                                ? 'text-primary bg-white'
                                : 'text-secondary/70 hover:text-gray-900 hover:bg-slate-50'
                                }`}
                        >
                            <TicketPercent size={17} />
                            <span>Promo Usage ({promoUsageSummary.codeRows.length})</span>
                            {activeTab === 'promos' && (
                                <span className="absolute bottom-0 left-0 w-full h-0.5 bg-primary rounded-t-full"></span>
                            )}
                        </button>
                    </div>

                    {/* TAB 1: DETAILS */}
                    {activeTab === 'details' && (
                        <div className="p-6 sm:p-8 space-y-8 animate-in fade-in duration-200">

                            <div>
                                <h3 className="text-base font-bold text-gray-900 border-b border-tertiary/30 pb-3 flex items-center gap-2">
                                    <UserIcon size={18} className="text-primary" />
                                    <span>Personal & Account Details</span>
                                </h3>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-5 text-left">
                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Email Address</p>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5 truncate">
                                            <Mail size={14} className="text-secondary shrink-0" />
                                            <span className="truncate">{customer.email}</span>
                                        </p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Phone Number</p>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                                            <Phone size={14} className="text-secondary shrink-0" />
                                            <span>{customer.phone}</span>
                                        </p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <div className="flex items-center justify-between">
                                            <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Assigned Place</p>
                                            <button
                                                type="button"
                                                onClick={() => setActiveTab('place')}
                                                className="text-[11px] font-bold text-primary hover:underline"
                                            >
                                                Change
                                            </button>
                                        </div>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                                            <MapPin size={14} className="text-secondary shrink-0" />
                                            <span className="truncate">
                                                {customer.placeName}
                                                {customer.postalCode !== '—' ? ` (${customer.postalCode})` : ''}
                                            </span>
                                        </p>
                                        {customer.deliveryType !== '—' && (
                                            <p className="text-[11px] font-semibold text-secondary/80 mt-1 uppercase">
                                                {customer.deliveryType === 'monthly_van' ? 'Monthly Van Route' : 'Normal Delivery'}
                                            </p>
                                        )}
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <div className="flex items-center justify-between">
                                            <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Current Scheme</p>
                                            <button
                                                type="button"
                                                onClick={() => setActiveTab('scheme')}
                                                className="text-[11px] font-bold text-primary hover:underline"
                                            >
                                                Change
                                            </button>
                                        </div>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                                            <Tag size={14} className="text-secondary shrink-0" />
                                            <span className="truncate">
                                                {existingSchemeId
                                                    ? (currentAssignedScheme?.schemeName || userDocData?.schemeName || (schemeLoading ? 'Loading...' : existingSchemeId))
                                                    : 'No scheme assigned'}
                                            </span>
                                        </p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">City</p>
                                        <p className="text-sm font-bold text-gray-900 mt-1">{customer.city}</p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Platform</p>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                                            <Smartphone size={14} className="text-secondary shrink-0" />
                                            <span>{customer.platform}</span>
                                        </p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Joined On</p>
                                        <p className="text-sm font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                                            <Calendar size={14} className="text-secondary shrink-0" />
                                            <span>{formatDateTime(customer.createdAt)}</span>
                                        </p>
                                    </div>

                                    <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                        <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Account Status</p>
                                        <div className="mt-1">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${customer.status === 'Active'
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : customer.status === 'Inactive'
                                                    ? 'bg-slate-100 text-slate-600 border-slate-200'
                                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                                }`}>
                                                {customer.status}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {customer.notes && (
                                    <div className="mt-4 p-4 rounded-xl border border-amber-200/70 bg-amber-50/50 text-sm text-gray-800">
                                        <span className="text-xs font-bold uppercase tracking-wider text-amber-700 block mb-1">Admin Notes</span>
                                        {customer.notes}
                                    </div>
                                )}
                            </div>

                            {/* Financial Ledger Snapshot */}
                            {ledgerData && (
                                <div>
                                    <h3 className="text-base font-bold text-gray-900 border-b border-tertiary/30 pb-3 flex items-center gap-2">
                                        <Wallet size={18} className="text-primary" />
                                        <span>Customer Ledger Summary</span>
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
                                        <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                            <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Total Receivable</p>
                                            <p className="text-lg font-black text-gray-900 mt-1">{formatCurrency(ledgerData.recievableAmount ?? 0)}</p>
                                        </div>
                                        <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                            <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Total Paid</p>
                                            <p className="text-lg font-black text-emerald-600 mt-1">{formatCurrency(ledgerData.paidAmount ?? 0)}</p>
                                        </div>
                                        <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/60">
                                            <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Outstanding Balance</p>
                                            <p className="text-lg font-black text-rose-600 mt-1">
                                                {formatCurrency(Math.max(0, Number(ledgerData.recievableAmount ?? 0) - Number(ledgerData.paidAmount ?? 0)))}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Super Coins Wallet */}
                            {customer?.id && (
                                <UserWalletSection userId={customer.id} />
                            )}

                            {/* Delivery & Saved Addresses */}
                            <div>
                                <h3 className="text-base font-bold text-gray-900 border-b border-tertiary/30 pb-3 flex items-center gap-2">
                                    <MapPin size={18} className="text-primary" />
                                    <span>Delivery & Saved Addresses</span>
                                </h3>

                                {customer.address || allAddresses.length > 0 ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
                                        {customer.address && (
                                            <div className="p-5 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex flex-col justify-between relative overflow-hidden">
                                                <div className="absolute top-0 right-0 bg-primary/10 text-primary text-[10px] font-black uppercase px-3 py-1 rounded-bl-xl tracking-wider">
                                                    Recent Order Address
                                                </div>

                                                <div className="space-y-3">
                                                    <div className="flex items-center gap-2">
                                                        <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                                                            <Truck size={18} />
                                                        </div>
                                                        <div>
                                                            <h4 className="text-sm font-bold text-gray-900">Delivery Address</h4>
                                                            <p className="text-xs text-secondary/70">Derived from customer profile / latest order</p>
                                                        </div>
                                                    </div>

                                                    <div className="text-sm text-gray-800 space-y-1 pl-1 pt-2">
                                                        <p className="font-bold text-gray-900">{customer.address.fullName || customer.name}</p>
                                                        <p className="text-secondary">
                                                            {customer.address.addressLine || customer.address.street || customer.address.addressLine1 || customer.address.line1 || '—'}
                                                        </p>
                                                        <p className="text-secondary">
                                                            {[customer.address.postalCode || customer.address.zip, customer.address.city, customer.address.state].filter(Boolean).join(', ') || '—'}
                                                        </p>
                                                        <p className="text-secondary font-semibold">{customer.address.country || 'Germany'}</p>
                                                    </div>
                                                </div>

                                                <div className="mt-5 pt-3 border-t border-tertiary/20 flex items-center justify-between text-xs text-secondary">
                                                    <span className="flex items-center gap-1 font-semibold text-emerald-600">
                                                        <CheckCircle2 size={13} /> Recorded on Order
                                                    </span>
                                                    <span className="font-medium">Phone: {customer.address.phone || customer.phone}</span>
                                                </div>
                                            </div>
                                        )}

                                        {allAddresses.map((addr) => (
                                            <div key={addr.id} className="p-5 rounded-2xl border border-tertiary/40 bg-slate-50/40 flex flex-col justify-between relative overflow-hidden">
                                                <div className="absolute top-0 right-0 bg-slate-200/80 text-gray-700 text-[10px] font-bold uppercase px-3 py-1 rounded-bl-xl tracking-wider">
                                                    {addr.isDefault ? 'Default Saved' : addr.source}
                                                </div>
                                                <div className="text-sm text-gray-800 space-y-1 pt-1">
                                                    <p className="font-bold text-gray-900">{addr.fullName || addr.name || customer.name}</p>
                                                    <p className="text-secondary">
                                                        {addr.addressLine || addr.street || addr.addressLine1 || addr.line1 || '—'}
                                                    </p>
                                                    <p className="text-secondary">
                                                        {[addr.postalCode || addr.zip, addr.city, addr.state].filter(Boolean).join(', ') || '—'}
                                                    </p>
                                                    <p className="text-secondary font-semibold">{addr.country || 'Germany'}</p>
                                                </div>
                                                <div className="mt-4 pt-2 border-t border-tertiary/20 text-xs text-secondary">
                                                    Phone: {addr.phone || addr.mobile || customer.phone}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="mt-5 rounded-xl border border-dashed border-tertiary/60 bg-slate-50/50 p-6 text-sm text-secondary">
                                        No delivery address recorded for this customer yet.
                                    </div>
                                )}
                            </div>

                        </div>
                    )}

                    {/* TAB 2: ORDERS */}
                    {activeTab === 'orders' && (
                        <div className="p-6 sm:p-8 space-y-6 animate-in fade-in duration-200">
                            <CommonTable
                                title="Order History"
                                subtitle={`Showing ${orderHistory.length} recent orders`}
                                loading={loadingOrders}
                                columns={[
                                    { key: "id", header: "Order ID", sortable: true, cellClassName: "font-mono font-bold text-primary" },
                                    {
                                        key: "date",
                                        header: "Date & Time",
                                        sortable: true,
                                        render: (order) => (
                                            <div className="text-xs">
                                                <p className="font-bold text-gray-900">{order.date}</p>
                                                <p className="mt-0.5 flex items-center gap-1 text-secondary/70">
                                                    <Clock size={11} /> {order.time}
                                                </p>
                                            </div>
                                        ),
                                    },
                                    {
                                        key: "items",
                                        header: "Purchased Items",
                                        render: (order) => <span title={order.items}>{order.items}</span>,
                                    },
                                    {
                                        key: "promoCode",
                                        header: "Promo",
                                        render: (order) => (
                                            order.promoCode ? (
                                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                                                    <TicketPercent size={11} />
                                                    {order.promoCode} (-{order.discount})
                                                </span>
                                            ) : (
                                                <span className="text-xs text-secondary/50">—</span>
                                            )
                                        ),
                                    },
                                    {
                                        key: "paymentMethod",
                                        header: "Payment Method",
                                        sortable: true,
                                        render: (order) => (
                                            <span className="flex items-center gap-1.5">
                                                <CreditCard size={13} className="text-secondary" />
                                                {order.paymentMethod}
                                            </span>
                                        ),
                                    },
                                    { key: "total", header: "Total Amount", align: "right", sortable: true, cellClassName: "font-bold text-gray-900" },
                                    {
                                        key: "status",
                                        header: "Status",
                                        sortable: true,
                                        align: "center",
                                        render: (order) => (
                                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStatusBadge(order.status)}`}>
                                                {order.status}
                                            </span>
                                        ),
                                    },
                                ]}
                                data={orderHistory}
                                total={orderHistory.length}
                                clientSide
                                showRowNumbers={false}
                                rowKey="docId"
                                searchPlaceholder="Search order history..."
                                emptyMessage="No orders found"
                                emptyDescription="This customer has not placed any orders yet."
                                actions={(order) => (
                                    <button
                                        type="button"
                                        onClick={() => navigate(`/orders/view/${encodeURIComponent(order.docId)}`, { state: { order: order.rawOrder, orderId: order.docId } })}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-1.5 text-xs font-bold text-secondary shadow-sm transition-colors hover:bg-white hover:text-primary"
                                        title="View Full Order"
                                    >
                                        <Eye size={13} />
                                        <span>View</span>
                                    </button>
                                )}
                            />

                            {orders.length >= orderLimit && (
                                <div className="flex justify-center">
                                    <button
                                        type="button"
                                        onClick={() => setOrderLimit((prev) => prev + ORDERS_BATCH)}
                                        className="rounded-xl border border-tertiary/60 bg-white px-5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50"
                                    >
                                        Load more orders ({orders.length} loaded)
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 3: ASSIGN PLACE */}
                    {activeTab === 'place' && (
                        <div className="p-6 sm:p-8 space-y-6 animate-in fade-in duration-200">
                            <div className="flex flex-col gap-3 border-b border-tertiary/30 pb-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                                        <MapPin size={18} className="text-primary" />
                                        <span>Assign Delivery Place</span>
                                    </h3>
                                    <p className="text-xs text-secondary mt-1">
                                        Determines the customer&apos;s delivery route (Normal vs Monthly Van) and optional default pricing scheme.
                                    </p>
                                </div>

                                {existingPlaceId && (
                                    <button
                                        type="button"
                                        onClick={() => handleAssignPlace('')}
                                        disabled={savingPlace}
                                        className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        Remove Assigned Place
                                    </button>
                                )}
                            </div>

                            <div className="rounded-xl border border-tertiary/40 bg-slate-50/70 p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">
                                        Current Assigned Place
                                    </p>
                                    <p className="mt-1 text-sm font-bold text-gray-900">
                                        {existingPlaceId
                                            ? `${currentAssignedPlace?.city || userDocData?.placeName || existingPlaceId}${currentAssignedPlace?.postalCode ? ` (${currentAssignedPlace.postalCode})` : ''}`
                                            : 'No place assigned'}
                                    </p>
                                </div>
                                {existingPlaceId && (
                                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                                        <CheckCircle2 size={14} />
                                        {currentAssignedPlace?.deliveryType === 'monthly_van' ? 'Monthly Van' : 'Normal Delivery'}
                                    </span>
                                )}
                            </div>

                            <div className="relative max-w-md">
                                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary/50 pointer-events-none" />
                                <input
                                    type="text"
                                    placeholder="Search places by city, postal code, or state..."
                                    value={placeSearch}
                                    onChange={(e) => setPlaceSearch(e.target.value)}
                                    className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-tertiary/60 bg-slate-50 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                                />
                            </div>

                            {placeLoading ? (
                                <div className="flex items-center justify-center gap-2 rounded-xl border border-tertiary/40 bg-slate-50/50 py-10 text-sm font-medium text-secondary">
                                    <Loader2 size={18} className="animate-spin text-primary" />
                                    <span>Loading delivery places...</span>
                                </div>
                            ) : filteredPlaces.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-tertiary/60 bg-slate-50/40 py-10 text-center">
                                    <p className="text-sm font-semibold text-gray-700">No delivery places found</p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                        {filteredPlaces.map((place) => {
                                            const id = place.placeId || place.id;
                                            const isSelected = selectedPlaceId === id;
                                            const isCurrentlySaved = existingPlaceId === id;

                                            return (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    onClick={() => setSelectedPlaceId(id)}
                                                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${isSelected
                                                        ? 'border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm'
                                                        : 'border-tertiary/50 bg-white hover:border-primary/40 hover:bg-slate-50/70'
                                                        }`}
                                                >
                                                    <div className="min-w-0 flex-1 space-y-1">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <p className="truncate text-sm font-bold text-gray-900">
                                                                {place.city || place.placeName || id}
                                                            </p>
                                                            {isCurrentlySaved && (
                                                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                                                    Current
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-secondary">
                                                            {[place.postalCode, place.stateCode || place.state].filter(Boolean).join(' • ') || '—'}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                                            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${place.deliveryType === 'monthly_van' ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700'}`}>
                                                                {place.deliveryType === 'monthly_van' ? 'Monthly Van' : 'Normal'}
                                                            </span>
                                                            {place.schemeName && (
                                                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-gray-700">
                                                                    Scheme: {place.schemeName}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <span
                                                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${isSelected
                                                            ? 'border-primary bg-primary text-white'
                                                            : 'border-gray-300 bg-white'
                                                            }`}
                                                    >
                                                        {isSelected && <CheckCircle2 size={13} />}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-tertiary/30 pt-4">
                                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={syncSchemeOnPlaceSave}
                                                onChange={(e) => setSyncSchemeOnPlaceSave(e.target.checked)}
                                                className="rounded border-tertiary/60 text-primary focus:ring-primary"
                                            />
                                            <span>Also update customer&apos;s scheme to this place&apos;s default scheme</span>
                                        </label>

                                        <button
                                            type="button"
                                            onClick={() => handleAssignPlace(selectedPlaceId)}
                                            disabled={savingPlace || !selectedPlaceId || selectedPlaceId === existingPlaceId}
                                            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {savingPlace && <Loader2 size={16} className="animate-spin" />}
                                            <span>{savingPlace ? 'Saving...' : existingPlaceId ? 'Update Place' : 'Assign Place'}</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 4: ASSIGN SCHEME */}
                    {activeTab === 'scheme' && (
                        <div className="p-6 sm:p-8 space-y-6 animate-in fade-in duration-200">
                            <div className="flex flex-col gap-3 border-b border-tertiary/30 pb-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                                        <Tag size={18} className="text-primary" />
                                        <span>Assign Pricing Scheme</span>
                                    </h3>
                                </div>

                                {existingSchemeId && (
                                    <button
                                        type="button"
                                        onClick={() => handleAssignScheme('')}
                                        disabled={savingScheme}
                                        className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        Remove Assigned Scheme
                                    </button>
                                )}
                            </div>

                            <div className="rounded-xl border border-tertiary/40 bg-slate-50/70 p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-wider text-secondary/70">
                                        Current Assigned Scheme
                                    </p>
                                    <p className="mt-1 text-sm font-bold text-gray-900">
                                        {existingSchemeId
                                            ? (currentAssignedScheme?.schemeName || userDocData?.schemeName || existingSchemeId)
                                            : 'No scheme assigned'}
                                    </p>
                                </div>
                                {existingSchemeId && (
                                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                                        <CheckCircle2 size={14} />
                                        Active Scheme
                                    </span>
                                )}
                            </div>

                            {/* Scheme Selection Grid */}
                            {schemeLoading ? (
                                <div className="flex items-center justify-center gap-2 rounded-xl border border-tertiary/40 bg-slate-50/50 py-10 text-sm font-medium text-secondary">
                                    <Loader2 size={18} className="animate-spin text-primary" />
                                    <span>Loading schemes...</span>
                                </div>
                            ) : schemeOptions.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-tertiary/60 bg-slate-50/40 py-10 text-center">
                                    <p className="text-sm font-semibold text-gray-700">No schemes available</p>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        {schemeOptions.map((scheme) => {
                                            const id = scheme.schemeId || scheme.id;
                                            const isSelected = selectedSchemeId === id;
                                            const isCurrentlySaved = existingSchemeId === id;

                                            return (
                                                <button
                                                    key={id}
                                                    type="button"
                                                    onClick={() => setSelectedSchemeId(id)}
                                                    className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-left transition-all ${isSelected
                                                            ? 'border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm'
                                                            : 'border-tertiary/50 bg-white hover:border-primary/40 hover:bg-slate-50/70'
                                                        }`}
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <p className="truncate text-sm font-bold text-gray-900">
                                                                {scheme.schemeName || 'Unnamed Scheme'}
                                                            </p>
                                                            {scheme.isDefault && (
                                                                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                                                                    Default
                                                                </span>
                                                            )}
                                                            {isCurrentlySaved && (
                                                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                                                    Current
                                                                </span>
                                                            )}
                                                        </div>
                                                        {scheme.description && (
                                                            <p className="mt-1 line-clamp-2 text-xs text-secondary/80">
                                                                {scheme.description}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <span
                                                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${isSelected
                                                                ? 'border-primary bg-primary text-white'
                                                                : 'border-gray-300 bg-white'
                                                            }`}
                                                    >
                                                        {isSelected && <CheckCircle2 size={13} />}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="flex items-center justify-end gap-3 border-t border-tertiary/30 pt-4">
                                        <button
                                            type="button"
                                            onClick={() => handleAssignScheme(selectedSchemeId)}
                                            disabled={savingScheme || !selectedSchemeId || selectedSchemeId === existingSchemeId}
                                            className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {savingScheme && <Loader2 size={16} className="animate-spin" />}
                                            <span>{savingScheme ? 'Saving...' : existingSchemeId ? 'Update Scheme' : 'Assign Scheme'}</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* TAB 5: PROMO CODE USAGES */}
                    {activeTab === 'promos' && (
                        <div className="p-6 sm:p-8 space-y-8 animate-in fade-in duration-200">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/70">
                                    <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Distinct Promo Codes</p>
                                    <p className="text-2xl font-black text-gray-900 mt-1">{formatNumber(promoUsageSummary.codeRows.length)}</p>
                                </div>
                                <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/70">
                                    <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Orders With Promo</p>
                                    <p className="text-2xl font-black text-gray-900 mt-1">{formatNumber(promoUsageSummary.promoOrders.length)}</p>
                                </div>
                                <div className="p-4 rounded-xl border border-tertiary/40 bg-slate-50/70">
                                    <p className="text-xs font-bold text-secondary/70 uppercase tracking-wider">Total Discount Saved</p>
                                    <p className="text-2xl font-black text-emerald-600 mt-1">{formatCurrency(promoUsageSummary.totalDiscountSaved)}</p>
                                </div>
                            </div>

                            <CommonTable
                                title="Promo Codes Used by Customer"
                                subtitle="Usage counts tracked across customer profile, promo catalog, and orders"
                                loading={loadingPromos}
                                columns={[
                                    {
                                        key: 'code',
                                        header: 'Promo Code',
                                        sortable: true,
                                        render: (row) => (
                                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-xs font-bold text-amber-800">
                                                <TicketPercent size={13} />
                                                {row.code}
                                            </span>
                                        ),
                                    },
                                    {
                                        key: 'timesUsed',
                                        header: 'Times Used',
                                        sortable: true,
                                        align: 'center',
                                        render: (row) => (
                                            <span className="font-bold text-gray-900">
                                                {formatNumber(row.timesUsed)}
                                                {row.usagePerUser ? ` / ${formatNumber(row.usagePerUser)}` : ''}
                                            </span>
                                        ),
                                    },
                                    {
                                        key: 'totalDiscount',
                                        header: 'Discount Saved (Orders)',
                                        sortable: true,
                                        align: 'right',
                                        render: (row) => <span className="font-semibold text-emerald-600">{row.totalDiscountFormatted}</span>,
                                    },
                                    {
                                        key: 'lastUsedFormatted',
                                        header: 'Last Used',
                                        render: (row) => <span className="text-xs text-secondary">{row.lastUsedFormatted}</span>,
                                    },
                                    {
                                        key: 'status',
                                        header: 'Catalog Status',
                                        align: 'center',
                                        render: (row) => (
                                            row.status ? (
                                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                                                    row.status === 'Active'
                                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                                        : 'border-slate-200 bg-slate-100 text-slate-600'
                                                }`}>
                                                    {row.status}
                                                </span>
                                            ) : (
                                                <span className="text-xs text-secondary/50">—</span>
                                            )
                                        ),
                                    },
                                ]}
                                data={promoUsageSummary.codeRows}
                                total={promoUsageSummary.codeRows.length}
                                clientSide
                                showSearch={false}
                                showRowNumbers={false}
                                rowKey="key"
                                emptyMessage="No promo codes used"
                                emptyDescription="This customer has not redeemed any promo codes yet."
                            />

                            {promoUsageSummary.promoOrders.length > 0 && (
                                <CommonTable
                                    title="Orders With Promo Applied"
                                    subtitle="Individual orders where a promo discount was applied"
                                    columns={[
                                        { key: 'id', header: 'Order ID', sortable: true, cellClassName: 'font-mono font-bold text-primary' },
                                        { key: 'date', header: 'Date', sortable: true },
                                        {
                                            key: 'promoCode',
                                            header: 'Promo Code',
                                            render: (order) => (
                                                <span className="font-mono text-xs font-bold text-amber-700">
                                                    {order.promoCode || order.promoCodeId || '—'}
                                                </span>
                                            ),
                                        },
                                        {
                                            key: 'discountRaw',
                                            header: 'Discount',
                                            align: 'right',
                                            render: (order) => <span className="font-bold text-emerald-600">-{order.discount}</span>,
                                        },
                                        { key: 'total', header: 'Order Total', align: 'right', cellClassName: 'font-bold text-gray-900' },
                                    ]}
                                    data={promoUsageSummary.promoOrders}
                                    total={promoUsageSummary.promoOrders.length}
                                    clientSide
                                    showSearch={false}
                                    showRowNumbers={false}
                                    rowKey="docId"
                                    actions={(order) => (
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/orders/view/${encodeURIComponent(order.docId)}`, { state: { order: order.rawOrder, orderId: order.docId } })}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-tertiary/40 bg-slate-50 px-3 py-1.5 text-xs font-bold text-secondary shadow-sm transition-colors hover:bg-white hover:text-primary"
                                        >
                                            <Eye size={13} />
                                            <span>View</span>
                                        </button>
                                    )}
                                />
                            )}
                        </div>
                    )}

                </div>

            </div>
        </div>
    );
}
