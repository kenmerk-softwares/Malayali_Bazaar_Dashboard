/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Search,
    Download,
    FilterX,
    Eye,
    Edit2,
    Trash2,
    X,
    UserCheck,
    Users,
    ShoppingBag,
    ChevronDown,
    ArrowUpDown,
    UserPlus,
    MapPin,
    Tag,
    Mail,
    Phone,
    Loader2
} from 'lucide-react';
import {
    collection,
    deleteDoc,
    doc,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    updateDoc
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db } from '../../Config/Firebase';
import CommonTable from '../../Shared/Pages/CommonTable';
import { useToast } from '../../Shared/hooks/ToastContext';
import { useConfirm } from '../../Shared/ui/ConfirmDialog';
import { formatCurrency, formatNumber } from '../../Shared/utils/formatters';

const PAGE_BATCH = 200;

const functions = getFunctions(app, 'europe-west1');
const manageSchemeCallable = httpsCallable(functions, 'manageScheme');
const manageDeliveryPlaceCallable = httpsCallable(functions, 'manageDeliveryPlace');
const adminCreateCustomerCallable = httpsCallable(functions, 'adminCreateCustomer');

const parseTimestampMs = (value) => {
    if (!value) return 0;
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    if (value?.seconds != null) return value.seconds * 1000;
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? 0 : ms;
};

const formatJoinedDate = (value) => {
    const ms = parseTimestampMs(value);
    if (!ms) return '—';
    return new Date(ms).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const normalizeCustomerStatus = (data = {}) => {
    if (data.isBlocked === true || String(data.status || '').toLowerCase() === 'blocked') {
        return 'Blocked';
    }
    if (data.isActive === false || String(data.status || '').toLowerCase() === 'inactive') {
        return 'Inactive';
    }
    return 'Active';
};

const escapeCsvValue = (value) => {
    const str = String(value ?? '');
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
};

const EMPTY_ADD_FORM = {
    authMethod: 'email',
    name: '',
    email: '',
    mobile: '',
    password: '',
    placeId: '',
    schemeId: '',
    city: '',
    status: 'Active',
    notes: '',
};

export default function User() {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const confirm = useConfirm();

    const [rawUsers, setRawUsers] = useState([]);
    const [ledgersByUid, setLedgersByUid] = useState({});
    const [overviewStats, setOverviewStats] = useState({ totalUsers: null, totalOrders: null });
    const [loading, setLoading] = useState(true);
    const [userLimit, setUserLimit] = useState(PAGE_BATCH);

    // Reference options (Schemes & Delivery Places)
    const [schemeOptions, setSchemeOptions] = useState([]);
    const [placeOptions, setPlaceOptions] = useState([]);
    const [optionsLoading, setOptionsLoading] = useState(false);

    // Filters state
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [placeFilter, setPlaceFilter] = useState('All');
    const [schemeFilter, setSchemeFilter] = useState('All');
    const [sortBy, setSortBy] = useState('default');

    // Add Modal state
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [creatingCustomer, setCreatingCustomer] = useState(false);
    const [addFormData, setAddFormData] = useState(EMPTY_ADD_FORM);

    // Edit Modal state
    const [editingCustomer, setEditingCustomer] = useState(null);
    const [savingEdit, setSavingEdit] = useState(false);
    const [deletingId, setDeletingId] = useState(null);

    const [formData, setFormData] = useState({
        name: '',
        email: '',
        phone: '',
        status: 'Active',
        city: '',
        placeId: '',
        schemeId: '',
        syncSchemeFromPlace: false,
    });

    // Load schemes and delivery places
    useEffect(() => {
        let active = true;
        const loadReferenceOptions = async () => {
            setOptionsLoading(true);
            try {
                const [schemesRes, placesRes] = await Promise.all([
                    manageSchemeCallable({ action: 'list' }).catch(() => null),
                    manageDeliveryPlaceCallable({ action: 'list' }).catch(() => null),
                ]);

                if (!active) return;

                if (schemesRes?.data?.success && Array.isArray(schemesRes.data.data)) {
                    setSchemeOptions(schemesRes.data.data);
                }
                if (placesRes?.data?.success && Array.isArray(placesRes.data.data)) {
                    setPlaceOptions(placesRes.data.data);
                }
            } finally {
                if (active) setOptionsLoading(false);
            }
        };

        loadReferenceOptions();
        return () => {
            active = false;
        };
    }, []);

    // Subscribe to Firestore users (bounded)
    useEffect(() => {
        setLoading(true);
        let isMounted = true;
        let primaryUnsub = null;
        let fallbackUnsub = null;

        const handleSnapshot = (snapshot) => {
            if (!isMounted) return;
            const list = snapshot.docs.map((docSnap) => ({
                id: docSnap.id,
                ...docSnap.data(),
            }));
            list.sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
            setRawUsers(list);
            setLoading(false);
        };

        try {
            const usersQuery = query(
                collection(db, 'users'),
                orderBy('createdAt', 'desc'),
                limit(userLimit)
            );
            primaryUnsub = onSnapshot(
                usersQuery,
                handleSnapshot,
                (err) => {
                    console.warn('Users ordered query failed, falling back:', err?.message || err);
                    if (typeof primaryUnsub === 'function') {
                        primaryUnsub();
                        primaryUnsub = null;
                    }
                    if (!isMounted) return;
                    fallbackUnsub = onSnapshot(
                        query(collection(db, 'users'), limit(userLimit)),
                        handleSnapshot,
                        (fallbackErr) => {
                            console.error('Failed to load users:', fallbackErr);
                            if (isMounted) {
                                setLoading(false);
                                showToast('Unable to load customers.', 'error');
                            }
                        }
                    );
                }
            );
        } catch (error) {
            console.error('Error listening to users:', error);
            setLoading(false);
        }

        return () => {
            isMounted = false;
            if (typeof primaryUnsub === 'function') primaryUnsub();
            if (typeof fallbackUnsub === 'function') fallbackUnsub();
        };
    }, [userLimit, showToast]);

    // Subscribe to customer ledgers for real order counts & spend totals
    useEffect(() => {
        const unsubscribe = onSnapshot(
            query(collection(db, 'user_ledgers'), limit(userLimit)),
            (snapshot) => {
                const map = {};
                snapshot.docs.forEach((docSnap) => {
                    map[docSnap.id] = docSnap.data();
                });
                setLedgersByUid(map);
            },
            (error) => {
                console.warn('User ledgers subscription warning:', error?.message || error);
            }
        );

        return unsubscribe;
    }, [userLimit]);

    // Subscribe to analytics/overview for global customer/order totals
    useEffect(() => {
        const unsubscribe = onSnapshot(
            doc(db, 'analytics', 'overview'),
            (docSnap) => {
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    setOverviewStats({
                        totalUsers: data.totalUsers ?? null,
                        totalOrders: data.totalOrders ?? null,
                    });
                }
            },
            () => {}
        );

        return unsubscribe;
    }, []);

    const schemeMap = useMemo(() => {
        const map = {};
        schemeOptions.forEach((s) => {
            const id = s.schemeId || s.id;
            if (id) map[id] = s;
        });
        return map;
    }, [schemeOptions]);

    const placeMap = useMemo(() => {
        const map = {};
        placeOptions.forEach((p) => {
            const id = p.placeId || p.id;
            if (id) map[id] = p;
        });
        return map;
    }, [placeOptions]);

    const customers = useMemo(() => {
        return rawUsers.map((user) => {
            const ledger = ledgersByUid[user.id] || {};
            const orderCount = Number(ledger.orders ?? user.ordersCount ?? user.totalOrders ?? 0);
            const totalSpentRaw = Number(ledger.recievableAmount ?? user.totalSpent ?? 0);
            const addressObj = user.address || user.deliveryAddress || {};
            const placeId = String(user.placeId || '').trim();
            const matchedPlace = placeMap[placeId];
            const placeName =
                user.placeName ||
                matchedPlace?.city ||
                matchedPlace?.placeName ||
                user.city ||
                addressObj.city ||
                '—';
            const rawSchemeId = Array.isArray(user.schemeId) ? (user.schemeId[0] || '') : (user.schemeId || '');
            const schemeId = String(rawSchemeId).trim();
            const matchedScheme = schemeMap[schemeId];
            const schemeName = user.schemeName || matchedScheme?.schemeName || (schemeId || '—');

            return {
                id: user.id,
                uid: user.uid || user.id,
                name: user.name || user.displayName || user.fullName || 'Unnamed Customer',
                email: user.email || '—',
                phone: user.phone || user.phoneNumber || user.mobile || ledger.mobile || '—',
                orders: orderCount,
                status: normalizeCustomerStatus(user),
                joined: formatJoinedDate(user.createdAt),
                totalSpentRaw,
                totalSpent: formatCurrency(totalSpentRaw),
                city: user.city || addressObj.city || matchedPlace?.city || '',
                placeId,
                placeName,
                schemeId,
                schemeName,
            };
        });
    }, [rawUsers, ledgersByUid, placeMap, schemeMap]);

    const handleDelete = async (id) => {
        const ok = await confirm({
            title: 'Delete Customer Record',
            message: 'Are you sure you want to delete this customer Firestore record? (Their order history and auth account will remain intact; consider blocking instead.)',
            confirmLabel: 'Delete',
        });
        if (!ok) return;
        setDeletingId(id);
        try {
            await deleteDoc(doc(db, 'users', id));
            showToast('Customer record deleted successfully.', 'success');
        } catch (error) {
            console.error('Failed to delete customer:', error);
            showToast(error?.message || 'Unable to delete customer.', 'error');
        } finally {
            setDeletingId(null);
        }
    };

    const handleOpenAdd = () => {
        const defaultScheme = schemeOptions.find((s) => s.isDefault && s.status !== false);
        setAddFormData({
            ...EMPTY_ADD_FORM,
            schemeId: defaultScheme ? (defaultScheme.schemeId || defaultScheme.id) : '',
        });
        setIsAddModalOpen(true);
    };

    const handleAddPlaceChange = (newPlaceId) => {
        const place = placeMap[newPlaceId];
        setAddFormData((prev) => ({
            ...prev,
            placeId: newPlaceId,
            city: place?.city || prev.city,
            schemeId: place?.schemeId || prev.schemeId,
        }));
    };

    const handleCreateCustomer = async (e) => {
        e.preventDefault();
        if (!addFormData.name.trim()) {
            showToast('Full name is required.', 'error');
            return;
        }
        if (addFormData.authMethod === 'email' && !addFormData.email.trim()) {
            showToast('Email address is required for email registration.', 'error');
            return;
        }
        if (addFormData.authMethod === 'mobile' && !addFormData.mobile.trim()) {
            showToast('Mobile number is required for mobile registration.', 'error');
            return;
        }

        setCreatingCustomer(true);
        try {
            const res = await adminCreateCustomerCallable({
                authMethod: addFormData.authMethod,
                name: addFormData.name.trim(),
                email: addFormData.email.trim(),
                mobile: addFormData.mobile.trim(),
                password: addFormData.password,
                placeId: addFormData.placeId,
                schemeId: addFormData.schemeId,
                city: addFormData.city.trim(),
                status: addFormData.status,
                notes: addFormData.notes.trim(),
            });

            if (!res.data?.success) {
                throw new Error(res.data?.error || res.data?.message || 'Failed to create customer.');
            }

            showToast('Customer account created successfully.', 'success');
            setIsAddModalOpen(false);
            setAddFormData(EMPTY_ADD_FORM);
        } catch (error) {
            console.error('Failed to create customer:', error);
            showToast(error?.message || 'Unable to create customer.', 'error');
        } finally {
            setCreatingCustomer(false);
        }
    };

    const handleOpenEdit = (customer) => {
        setEditingCustomer(customer);
        setFormData({
            name: customer.name === 'Unnamed Customer' ? '' : customer.name,
            email: customer.email === '—' ? '' : customer.email,
            phone: customer.phone === '—' ? '' : customer.phone,
            status: customer.status,
            city: customer.city || '',
            placeId: customer.placeId || '',
            schemeId: customer.schemeId || '',
            syncSchemeFromPlace: false,
        });
    };

    const handleEditPlaceChange = (newPlaceId) => {
        const place = placeMap[newPlaceId];
        setFormData((prev) => ({
            ...prev,
            placeId: newPlaceId,
            city: place?.city || prev.city,
            schemeId: prev.syncSchemeFromPlace && place?.schemeId ? place.schemeId : prev.schemeId,
        }));
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingCustomer) return;

        const cleanEmail = formData.email.trim();
        const cleanPhone = formData.phone.trim();
        if (!cleanEmail && !cleanPhone) {
            showToast('Provide at least an email address or a phone number.', 'error');
            return;
        }

        const selectedPlace = placeMap[formData.placeId];
        const selectedScheme = schemeMap[formData.schemeId];

        setSavingEdit(true);
        try {
            await updateDoc(doc(db, 'users', editingCustomer.id), {
                name: formData.name.trim(),
                email: cleanEmail,
                phone: cleanPhone,
                mobile: cleanPhone,
                city: formData.city.trim(),
                placeId: formData.placeId || '',
                placeName: selectedPlace ? (selectedPlace.city || selectedPlace.placeName || '') : (formData.placeId ? editingCustomer.placeName : ''),
                schemeId: formData.schemeId || null,
                schemeName: selectedScheme ? (selectedScheme.schemeName || '') : '',
                status: formData.status,
                isActive: formData.status === 'Active',
                isBlocked: formData.status === 'Blocked',
                updatedAt: serverTimestamp(),
            });
            showToast('Customer updated successfully.', 'success');
            setEditingCustomer(null);
        } catch (error) {
            console.error('Failed to update customer:', error);
            showToast(error?.message || 'Unable to update customer.', 'error');
        } finally {
            setSavingEdit(false);
        }
    };

    const handleResetFilters = () => {
        setSearchQuery('');
        setStatusFilter('All');
        setPlaceFilter('All');
        setSchemeFilter('All');
        setSortBy('default');
    };

    const filteredCustomers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return customers
            .filter((customer) => {
                const matchesSearch =
                    !q ||
                    customer.name.toLowerCase().includes(q) ||
                    customer.email.toLowerCase().includes(q) ||
                    customer.phone.toLowerCase().includes(q) ||
                    customer.placeName.toLowerCase().includes(q) ||
                    customer.schemeName.toLowerCase().includes(q) ||
                    customer.uid.toLowerCase().includes(q);

                const matchesStatus =
                    statusFilter === 'All' || customer.status.toLowerCase() === statusFilter.toLowerCase();

                const matchesPlace =
                    placeFilter === 'All' ||
                    (placeFilter === '__none__' ? !customer.placeId : customer.placeId === placeFilter);

                const matchesScheme =
                    schemeFilter === 'All' ||
                    (schemeFilter === '__none__' ? !customer.schemeId : customer.schemeId === schemeFilter);

                return matchesSearch && matchesStatus && matchesPlace && matchesScheme;
            })
            .sort((a, b) => {
                if (sortBy === 'orders-high') return b.orders - a.orders;
                if (sortBy === 'orders-low') return a.orders - b.orders;
                if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
                if (sortBy === 'name-desc') return b.name.localeCompare(a.name);
                return 0;
            });
    }, [customers, searchQuery, statusFilter, placeFilter, schemeFilter, sortBy]);

    const totalCustomers = overviewStats.totalUsers ?? customers.length;
    const activeCustomers = customers.filter((c) => c.status === 'Active').length;
    const totalOrders = overviewStats.totalOrders ?? customers.reduce((acc, c) => acc + c.orders, 0);

    const getAvatarBg = (name = '') => {
        const colors = [
            'bg-emerald-100 text-emerald-700',
            'bg-blue-100 text-blue-700',
            'bg-purple-100 text-purple-700',
            'bg-amber-100 text-amber-700',
            'bg-rose-100 text-rose-700',
            'bg-cyan-100 text-cyan-700'
        ];
        const code = name ? name.charCodeAt(0) : 0;
        return colors[code % colors.length];
    };

    const columns = [
        {
            key: 'name',
            header: 'Name',
            sortable: true,
            render: (customer) => {
                const initials = customer.name
                    .split(' ')
                    .filter(Boolean)
                    .map((part) => part[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase() || 'C';

                return (
                    <div className="flex items-center gap-3">
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold shadow-sm ${getAvatarBg(customer.name)}`}>
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <p className="line-clamp-1 text-sm font-bold text-gray-900">{customer.name}</p>
                            <p className="text-[11px] font-medium text-secondary/70">Joined {customer.joined}</p>
                        </div>
                    </div>
                );
            },
        },
        { key: 'phone', header: 'Phone', sortable: true },
        { key: 'email', header: 'Email', sortable: true },
        {
            key: 'placeName',
            header: 'Place',
            sortable: true,
            render: (customer) => (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-700">
                    {customer.placeName !== '—' && <MapPin size={12} className="text-secondary/70 shrink-0" />}
                    <span>{customer.placeName}</span>
                </span>
            ),
        },
        {
            key: 'schemeName',
            header: 'Scheme',
            sortable: true,
            render: (customer) => (
                customer.schemeId ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                        <Tag size={11} />
                        {customer.schemeName}
                    </span>
                ) : (
                    <span className="text-xs text-secondary/60">—</span>
                )
            ),
        },
        {
            key: 'orders',
            header: 'Orders',
            sortable: true,
            align: 'center',
            render: (customer) => formatNumber(customer.orders),
        },
        {
            key: 'totalSpentRaw',
            header: 'Total Spent',
            sortable: true,
            align: 'right',
            render: (customer) => <span className="font-semibold text-gray-900">{customer.totalSpent}</span>,
        },
        {
            key: 'status',
            header: 'Status',
            sortable: true,
            align: 'center',
            render: (customer) => (
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    customer.status === 'Active'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : customer.status === 'Inactive'
                            ? 'border-slate-200 bg-slate-100 text-slate-600'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}>
                    {customer.status}
                </span>
            ),
        },
    ];

    const handleExportCsv = () => {
        const headers = ['SL', 'UID', 'Name', 'Phone', 'Email', 'Place', 'City', 'Scheme', 'Orders', 'Total Spent', 'Status', 'Joined'];
        const rows = filteredCustomers.map((c, i) => [
            i + 1,
            c.uid,
            c.name,
            c.phone,
            c.email,
            c.placeName,
            c.city,
            c.schemeName,
            c.orders,
            c.totalSpent,
            c.status,
            c.joined,
        ].map(escapeCsvValue).join(','));

        const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
        const link = document.createElement('a');
        link.setAttribute('href', encodeURI(csvContent));
        link.setAttribute('download', 'customers_list.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const hasActiveFilters = Boolean(
        searchQuery || statusFilter !== 'All' || placeFilter !== 'All' || schemeFilter !== 'All' || sortBy !== 'default'
    );

    return (
        <div className="min-h-screen bg-white pb-12 page-container">
            <div className="max-w-7xl mx-auto space-y-6">

                {/* Header Section */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="text-left">
                        <h1 className="text-3xl font-bold bg-gradient-to-br from-gray-900 to-secondary text-transparent bg-clip-text">
                            Customer Info
                        </h1>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            disabled={filteredCustomers.length === 0}
                            className="flex items-center gap-2 px-4 py-2.5 bg-white border border-tertiary/60 text-gray-900 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors shadow-sm focus:outline-none disabled:opacity-50"
                        >
                            <Download size={16} className="text-secondary" />
                            <span>Export CSV</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleOpenAdd}
                            className="flex items-center gap-2 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-bold hover:bg-secondary transition-colors shadow-sm focus:outline-none"
                        >
                            <UserPlus size={16} />
                            <span>Add Customer</span>
                        </button>
                    </div>
                </div>

                {/* Stat Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="p-4 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-3.5">
                        <div className="h-11 w-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                            <Users size={22} />
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-secondary uppercase tracking-wider">Total Customers</p>
                            <p className="text-2xl font-black text-gray-900 mt-0.5">{formatNumber(totalCustomers)}</p>
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-3.5">
                        <div className="h-11 w-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <UserCheck size={22} />
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-secondary uppercase tracking-wider">Active Customers (Loaded)</p>
                            <p className="text-2xl font-black text-emerald-600 mt-0.5">{formatNumber(activeCustomers)}</p>
                        </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-tertiary/40 bg-white shadow-sm flex items-center gap-3.5">
                        <div className="h-11 w-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
                            <ShoppingBag size={22} />
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-secondary uppercase tracking-wider">Total Orders Placed</p>
                            <p className="text-2xl font-black text-gray-900 mt-0.5">{formatNumber(totalOrders)}</p>
                        </div>
                    </div>
                </div>

                {/* Filter & Search Toolbar */}
                <div className="bg-white rounded-2xl shadow-sm border border-tertiary/40 p-4 flex flex-col xl:flex-row justify-between items-stretch xl:items-center gap-4">
                    <div className="relative flex-1 max-w-lg">
                        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary/50 pointer-events-none" />
                        <input
                            type="text"
                            placeholder="Search by name, email, phone, place, scheme, or UID..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-tertiary/60 bg-slate-50 text-sm font-medium text-gray-900 outline-none transition-colors placeholder:text-secondary/50 focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10"
                        />
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative min-w-[130px]">
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="w-full appearance-none rounded-xl border border-tertiary/60 bg-slate-50 py-2.5 pl-3.5 pr-8 text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white cursor-pointer"
                            >
                                <option value="All">All Statuses</option>
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                                <option value="Blocked">Blocked</option>
                            </select>
                            <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary/70" />
                        </div>

                        <div className="relative min-w-[140px]">
                            <select
                                value={placeFilter}
                                onChange={(e) => setPlaceFilter(e.target.value)}
                                className="w-full appearance-none rounded-xl border border-tertiary/60 bg-slate-50 py-2.5 pl-3.5 pr-8 text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white cursor-pointer"
                            >
                                <option value="All">All Places</option>
                                <option value="__none__">No Place</option>
                                {placeOptions.map((place) => {
                                    const id = place.placeId || place.id;
                                    return (
                                        <option key={id} value={id}>
                                            {place.city || place.placeName || id}
                                            {place.postalCode ? ` (${place.postalCode})` : ''}
                                        </option>
                                    );
                                })}
                            </select>
                            <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary/70" />
                        </div>

                        <div className="relative min-w-[140px]">
                            <select
                                value={schemeFilter}
                                onChange={(e) => setSchemeFilter(e.target.value)}
                                className="w-full appearance-none rounded-xl border border-tertiary/60 bg-slate-50 py-2.5 pl-3.5 pr-8 text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white cursor-pointer"
                            >
                                <option value="All">All Schemes</option>
                                <option value="__none__">No Scheme</option>
                                {schemeOptions.map((scheme) => {
                                    const id = scheme.schemeId || scheme.id;
                                    return (
                                        <option key={id} value={id}>
                                            {scheme.schemeName || id}
                                        </option>
                                    );
                                })}
                            </select>
                            <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary/70" />
                        </div>

                        <div className="relative min-w-[150px]">
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value)}
                                className="w-full appearance-none rounded-xl border border-tertiary/60 bg-slate-50 py-2.5 pl-3.5 pr-8 text-xs font-bold text-gray-900 outline-none transition focus:border-primary focus:bg-white cursor-pointer"
                            >
                                <option value="default">Sort by: Recent</option>
                                <option value="orders-high">Orders: High to Low</option>
                                <option value="orders-low">Orders: Low to High</option>
                                <option value="name-asc">Name: A to Z</option>
                                <option value="name-desc">Name: Z to A</option>
                            </select>
                            <ArrowUpDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-secondary/70" />
                        </div>

                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors text-xs font-bold focus:outline-none"
                                title="Reset Filters"
                            >
                                <FilterX size={15} />
                                <span>Reset</span>
                            </button>
                        )}

                        <div className="text-xs font-bold text-secondary hidden sm:block pl-2 border-l border-tertiary/40">
                            {filteredCustomers.length} {filteredCustomers.length === 1 ? 'Customer' : 'Customers'}
                        </div>
                    </div>
                </div>

                <CommonTable
                    title="Customer List"
                    subtitle={`Showing ${formatNumber(filteredCustomers.length)} of ${formatNumber(rawUsers.length)} loaded customer records`}
                    columns={columns}
                    data={filteredCustomers}
                    total={filteredCustomers.length}
                    loading={loading}
                    clientSide
                    showSearch={false}
                    rowKey="id"
                    emptyMessage="No customers found"
                    emptyDescription="Try adjusting your search or filters."
                    actions={(customer) => (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate(`/users/view?uid=${encodeURIComponent(customer.id)}`, { state: { customer } })}
                                className="rounded-lg p-2 text-secondary transition hover:bg-primary/10 hover:text-primary"
                                title="View Customer Details"
                            >
                                <Eye size={15} />
                            </button>
                            <button
                                type="button"
                                onClick={() => handleOpenEdit(customer)}
                                className="rounded-lg p-2 text-secondary transition hover:bg-slate-100 hover:text-primary"
                                title="Edit Customer"
                            >
                                <Edit2 size={15} />
                            </button>
                            <button
                                type="button"
                                onClick={() => handleDelete(customer.id)}
                                disabled={deletingId === customer.id}
                                className="rounded-lg p-2 text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                                title="Delete Customer"
                            >
                                <Trash2 size={15} />
                            </button>
                        </>
                    )}
                />

                {rawUsers.length >= userLimit && (
                    <div className="flex justify-center">
                        <button
                            type="button"
                            onClick={() => setUserLimit((prev) => prev + PAGE_BATCH)}
                            className="rounded-xl border border-tertiary/60 bg-white px-5 py-2.5 text-sm font-semibold text-gray-900 shadow-sm transition hover:bg-slate-50"
                        >
                            Load more customers ({formatNumber(rawUsers.length)} loaded)
                        </button>
                    </div>
                )}

            </div>

            {/* Add New Customer Modal */}
            {isAddModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-200" onClick={() => !creatingCustomer && setIsAddModalOpen(false)}>
                    <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>

                        <div className="flex items-center justify-between border-b border-tertiary/30 px-6 py-4 bg-slate-50 sticky top-0 z-10">
                            <div className="flex items-center gap-2">
                                <UserPlus size={18} className="text-primary" />
                                <h2 className="text-lg font-bold text-gray-900">Add New Customer</h2>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsAddModalOpen(false)}
                                disabled={creatingCustomer}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-slate-200 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleCreateCustomer} className="p-6 space-y-4">
                            {/* Auth Method Toggle */}
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                    Registration Method
                                </label>
                                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-tertiary/40">
                                    <button
                                        type="button"
                                        onClick={() => setAddFormData((prev) => ({ ...prev, authMethod: 'email' }))}
                                        className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
                                            addFormData.authMethod === 'email'
                                                ? 'bg-white text-primary shadow-sm'
                                                : 'text-secondary hover:text-gray-900'
                                        }`}
                                    >
                                        <Mail size={14} />
                                        <span>With Email</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAddFormData((prev) => ({ ...prev, authMethod: 'mobile' }))}
                                        className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
                                            addFormData.authMethod === 'mobile'
                                                ? 'bg-white text-primary shadow-sm'
                                                : 'text-secondary hover:text-gray-900'
                                        }`}
                                    >
                                        <Phone size={14} />
                                        <span>With Mobile</span>
                                    </button>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                    Full Name <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    placeholder="e.g. Rahul Menon"
                                    value={addFormData.name}
                                    onChange={(e) => setAddFormData({ ...addFormData, name: e.target.value })}
                                    className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Email Address {addFormData.authMethod === 'email' && <span className="text-rose-500">*</span>}
                                    </label>
                                    <input
                                        type="email"
                                        required={addFormData.authMethod === 'email'}
                                        placeholder="customer@example.com"
                                        value={addFormData.email}
                                        onChange={(e) => setAddFormData({ ...addFormData, email: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Mobile Number {addFormData.authMethod === 'mobile' && <span className="text-rose-500">*</span>}
                                    </label>
                                    <input
                                        type="text"
                                        required={addFormData.authMethod === 'mobile'}
                                        placeholder="+491234567890"
                                        value={addFormData.mobile}
                                        onChange={(e) => setAddFormData({ ...addFormData, mobile: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                    {addFormData.authMethod === 'mobile' && (
                                        <p className="mt-1 text-[11px] text-secondary/70">Include country code (e.g. +49...) for SMS sign-in.</p>
                                    )}
                                </div>
                            </div>

                            {addFormData.authMethod === 'email' && (
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Password <span className="text-xs font-normal normal-case text-secondary/70">(optional, min 6 chars)</span>
                                    </label>
                                    <input
                                        type="password"
                                        minLength={6}
                                        placeholder="Leave blank to let user reset via email"
                                        value={addFormData.password}
                                        onChange={(e) => setAddFormData({ ...addFormData, password: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Delivery Place
                                    </label>
                                    <select
                                        value={addFormData.placeId}
                                        onChange={(e) => handleAddPlaceChange(e.target.value)}
                                        disabled={optionsLoading}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="">No place selected</option>
                                        {placeOptions.map((place) => {
                                            const id = place.placeId || place.id;
                                            return (
                                                <option key={id} value={id}>
                                                    {place.city || place.placeName || id}
                                                    {place.postalCode ? ` (${place.postalCode})` : ''}
                                                    {place.deliveryType === 'monthly_van' ? ' - Van' : ''}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Pricing Scheme
                                    </label>
                                    <select
                                        value={addFormData.schemeId}
                                        onChange={(e) => setAddFormData({ ...addFormData, schemeId: e.target.value })}
                                        disabled={optionsLoading}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="">Default / No scheme</option>
                                        {schemeOptions.map((scheme) => {
                                            const id = scheme.schemeId || scheme.id;
                                            return (
                                                <option key={id} value={id}>
                                                    {scheme.schemeName || id}
                                                    {scheme.isDefault ? ' (Default)' : ''}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        City
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Berlin"
                                        value={addFormData.city}
                                        onChange={(e) => setAddFormData({ ...addFormData, city: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Account Status
                                    </label>
                                    <select
                                        value={addFormData.status}
                                        onChange={(e) => setAddFormData({ ...addFormData, status: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="Active">Active</option>
                                        <option value="Inactive">Inactive</option>
                                        <option value="Blocked">Blocked</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                    Notes
                                </label>
                                <textarea
                                    rows={2}
                                    placeholder="Optional internal note about this customer..."
                                    value={addFormData.notes}
                                    onChange={(e) => setAddFormData({ ...addFormData, notes: e.target.value })}
                                    className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors resize-none"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-4 border-t border-tertiary/30">
                                <button
                                    type="button"
                                    onClick={() => setIsAddModalOpen(false)}
                                    disabled={creatingCustomer}
                                    className="rounded-xl px-4 py-2.5 text-sm font-bold text-gray-700 hover:bg-slate-100 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={creatingCustomer}
                                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-secondary transition-colors disabled:opacity-60"
                                >
                                    {creatingCustomer && <Loader2 size={15} className="animate-spin" />}
                                    <span>{creatingCustomer ? 'Creating...' : 'Create Customer'}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Edit Customer Modal */}
            {editingCustomer && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 backdrop-blur-sm p-4 animate-in fade-in duration-200" onClick={() => setEditingCustomer(null)}>
                    <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white shadow-2xl animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>

                        <div className="flex items-center justify-between border-b border-tertiary/30 px-6 py-4 bg-slate-50 sticky top-0 z-10">
                            <h2 className="text-lg font-bold text-gray-900">Edit Customer</h2>
                            <button
                                type="button"
                                onClick={() => setEditingCustomer(null)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-slate-200 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                    Full Name <span className="text-rose-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={formData.name}
                                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                    className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Email Address
                                    </label>
                                    <input
                                        type="email"
                                        value={formData.email}
                                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Phone / Mobile Number
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.phone}
                                        onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Delivery Place
                                    </label>
                                    <select
                                        value={formData.placeId}
                                        onChange={(e) => handleEditPlaceChange(e.target.value)}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="">No place assigned</option>
                                        {placeOptions.map((place) => {
                                            const id = place.placeId || place.id;
                                            return (
                                                <option key={id} value={id}>
                                                    {place.city || place.placeName || id}
                                                    {place.postalCode ? ` (${place.postalCode})` : ''}
                                                    {place.deliveryType === 'monthly_van' ? ' - Van' : ''}
                                                </option>
                                            );
                                        })}
                                    </select>
                                    <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-secondary cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={formData.syncSchemeFromPlace}
                                            onChange={(e) => setFormData((prev) => ({ ...prev, syncSchemeFromPlace: e.target.checked }))}
                                            className="rounded border-tertiary/60 text-primary focus:ring-primary"
                                        />
                                        <span>Auto-apply place's default scheme on change</span>
                                    </label>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Pricing Scheme
                                    </label>
                                    <select
                                        value={formData.schemeId}
                                        onChange={(e) => setFormData({ ...formData, schemeId: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="">No scheme assigned</option>
                                        {schemeOptions.map((scheme) => {
                                            const id = scheme.schemeId || scheme.id;
                                            return (
                                                <option key={id} value={id}>
                                                    {scheme.schemeName || id}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        City
                                    </label>
                                    <input
                                        type="text"
                                        placeholder="City"
                                        value={formData.city}
                                        onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-gray-900 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/10 transition-colors"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-secondary/80 mb-1.5">
                                        Status
                                    </label>
                                    <select
                                        value={formData.status}
                                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                        className="w-full rounded-xl border border-tertiary/60 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-gray-900 outline-none focus:border-primary focus:bg-white cursor-pointer"
                                    >
                                        <option value="Active">Active</option>
                                        <option value="Inactive">Inactive</option>
                                        <option value="Blocked">Blocked</option>
                                    </select>
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-4 border-t border-tertiary/30">
                                <button
                                    type="button"
                                    onClick={() => setEditingCustomer(null)}
                                    disabled={savingEdit}
                                    className="rounded-xl px-4 py-2.5 text-sm font-bold text-gray-700 hover:bg-slate-100 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEdit}
                                    className="rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-md hover:bg-secondary transition-colors disabled:opacity-60"
                                >
                                    {savingEdit ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

        </div>
    );
}
