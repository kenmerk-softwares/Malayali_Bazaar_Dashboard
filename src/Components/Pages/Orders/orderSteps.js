/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

export const DELIVERY_STEPS = [
    {
        step: 1,
        status: 'new',
        label: 'New Order',
        shortLabel: 'New',
        description: 'Order placed & awaiting processing',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        barClass: 'bg-amber-500',
    },
    {
        step: 2,
        status: 'processing',
        label: 'Processing',
        shortLabel: 'Processing',
        description: 'Packing & preparing items',
        badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
        barClass: 'bg-blue-500',
    },
    {
        step: 3,
        status: 'dispatch',
        label: 'Dispatch',
        shortLabel: 'Dispatch',
        description: 'Dispatched from hub',
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
        barClass: 'bg-purple-500',
    },
    {
        step: 4,
        status: 'outfordelivery',
        label: 'Out of Delivery',
        shortLabel: 'Out of Delivery',
        description: 'With delivery partner / van',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        barClass: 'bg-indigo-500',
    },
    {
        step: 5,
        status: 'delivered',
        label: 'Delivered',
        shortLabel: 'Delivered',
        description: 'Delivered to customer',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        barClass: 'bg-emerald-500',
    },
];

export const PAYMENT_STATUS_OPTIONS = ['Pending', 'Partial', 'Paid', 'Failed'];

export const getStatusKey = (status) => {
    const s = String(status || '').toLowerCase().trim();
    if (s === 'new' || s === 'pending' || s === 'created') return 'new';
    if (s === 'processing' || s === 'in progress') return 'processing';
    if (s === 'dispatch' || s === 'dispatched' || s === 'shipped') return 'dispatch';
    if (s === 'outfordelivery' || s === 'out of delivery' || s === 'out for delivery') return 'outfordelivery';
    if (s === 'delivered' || s === 'completed') return 'delivered';
    if (s === 'cancelled' || s === 'canceled') return 'cancelled';
    return s;
};

export const getDeliveryStepMeta = (status) => {
    const key = getStatusKey(status);
    return DELIVERY_STEPS.find((item) => item.status === key) || null;
};

export const getNextDeliveryStep = (status) => {
    const current = getDeliveryStepMeta(status);
    if (!current || current.step >= 5) return null;
    return DELIVERY_STEPS.find((item) => item.step === current.step + 1) || null;
};
