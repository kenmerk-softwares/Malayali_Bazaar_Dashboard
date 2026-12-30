/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
    Bell,
    CalendarCheck,
    CheckCircle2,
    Clock,
    XCircle,
    MapPin,
    Phone,
    User,
    Check,
    CheckCheck,
    Inbox,
    X,
    ArrowRight,
    Loader2,
    RefreshCw,
} from "lucide-react";
import {
    collection,
    query,
    orderBy,
    limit,
    startAfter,
    where,
    getDocs,
    getCountFromServer,
    updateDoc,
    doc,
    writeBatch,
} from "firebase/firestore";
import { db } from "../../Config/Firebase";
import { useToast } from "../../Shared/hooks/ToastContext";
import { formatCurrency } from "../../Shared/utils/formatters";

const PAGE_SIZE = 20;

const getDate = (value) => {
    if (!value) return null;
    try {
        const date =
            typeof value?.toDate === "function"
                ? value.toDate()
                : value instanceof Date
                    ? value
                    : new Date(value);

        return Number.isNaN(date.getTime()) ? null : date;
    } catch {
        return null;
    }
};

const formatTimeAgo = (value) => {
    const date = getDate(value);
    if (!date) return "";

    const diffMs = Math.max(0, Date.now() - date.getTime());
    const minutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days < 7) return `${days}d ago`;

    return date.toLocaleDateString([], {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
};

const isUnreadNotification = (item = {}) =>
    item.status === "Unread" || (!item.status && item.read === false);

const getNotificationConfig = (notification) => {
    const title = notification?.title?.toLowerCase() || "";
    const type = notification?.type;

    if (title.includes("confirmed") || title.includes("received")) {
        return {
            icon: CalendarCheck,
            color: "text-green-600",
            bg: "bg-green-50",
        };
    }

    switch (type) {
        case "success":
            return {
                icon: CheckCircle2,
                color: "text-green-600",
                bg: "bg-green-50",
            };
        case "warning":
            return {
                icon: Clock,
                color: "text-amber-600",
                bg: "bg-amber-50",
            };
        case "danger":
            return {
                icon: XCircle,
                color: "text-red-600",
                bg: "bg-red-50",
            };
        default:
            return {
                icon: Bell,
                color: "text-primary",
                bg: "bg-primary/10",
            };
    }
};

const NotificationCard = ({ notification, onView, onMarkRead }) => {
    const config = getNotificationConfig(notification);
    const Icon = config.icon;
    const unread = isUnreadNotification(notification);

    return (
        <div
            onClick={onView}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onView();
                }
            }}
            className={`group rounded-xl border p-4 transition-all cursor-pointer hover:shadow-sm ${
                unread
                    ? "border-primary/30 bg-primary/[0.02]"
                    : "border-gray-200 bg-white hover:border-gray-300"
            }`}
        >
            <div className="flex items-start gap-3.5">
                <div
                    className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center ${config.bg}`}
                >
                    <Icon className={`w-4 h-4 ${config.color}`} />
                </div>

                <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm font-semibold text-gray-900 truncate">
                                {notification.title || "Notification"}
                            </h3>
                            {unread && (
                                <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                            )}
                        </div>

                        <span className="text-xs text-gray-400 whitespace-nowrap shrink-0">
                            {formatTimeAgo(notification.createdAt)}
                        </span>
                    </div>

                    <p className="text-xs text-gray-600 mt-1 line-clamp-2 leading-relaxed">
                        {notification.message || notification.body || "No message."}
                    </p>

                    {unread && (
                        <div className="mt-2.5 flex justify-end">
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onMarkRead();
                                }}
                                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                                <Check className="w-3.5 h-3.5" />
                                Mark read
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const NotificationDetailsModal = ({ notification, onClose, onOpenOrder }) => {
    if (!notification) return null;

    const config = getNotificationConfig(notification);
    const Icon = config.icon;
    const details = notification.details || {};
    const resolvedOrderId =
        notification.orderDocId ||
        notification.orderId ||
        details.orderDocId ||
        details.orderId;
    const displayCustomerName =
        details.customerName || details.userName || notification.customerName;
    const displayCustomerPhone =
        details.customerPhone || details.userPhone || notification.customerPhone;
    const displayTotal = details.totalAmount ?? notification.totalAmount;
    const displayStatus =
        details.status || notification.orderStatus || notification.type;

    return (
        <div
            className="fixed inset-0 z-[150] bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
                className="bg-white w-full max-w-lg rounded-2xl border border-gray-200 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <div className="flex items-center gap-3 min-w-0">
                        <div
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${config.bg}`}
                        >
                            <Icon className={`w-4 h-4 ${config.color}`} />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-gray-900 truncate">
                                {notification.title || "Notification Details"}
                            </h3>
                            <p className="text-xs text-gray-400">
                                {formatTimeAgo(notification.createdAt)}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition-colors"
                        aria-label="Close modal"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4">
                    <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                        {notification.message ||
                            notification.body ||
                            "No message available."}
                    </p>

                    {(resolvedOrderId || notification.details) && (
                        <div className="bg-gray-50 border border-gray-200/70 rounded-xl p-4 space-y-2.5 text-xs">
                            {resolvedOrderId && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500">Order</span>
                                    <span className="font-semibold text-gray-900">
                                        {notification.orderId || resolvedOrderId}
                                    </span>
                                </div>
                            )}

                            {displayCustomerName && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500">Customer</span>
                                    <span className="font-semibold text-gray-900 inline-flex items-center gap-1">
                                        <User className="w-3.5 h-3.5 text-primary" />
                                        {displayCustomerName}
                                    </span>
                                </div>
                            )}

                            {displayCustomerPhone && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500">Phone</span>
                                    <span className="font-semibold text-gray-900 inline-flex items-center gap-1">
                                        <Phone className="w-3.5 h-3.5 text-primary" />
                                        {displayCustomerPhone}
                                    </span>
                                </div>
                            )}

                            {displayTotal !== undefined && displayTotal !== null && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500">Total</span>
                                    <span className="font-semibold text-gray-900">
                                        {formatCurrency(displayTotal)}
                                    </span>
                                </div>
                            )}

                            {displayStatus && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500">Status</span>
                                    <span className="font-semibold text-gray-900">
                                        {displayStatus}
                                    </span>
                                </div>
                            )}

                            {details.deliveryAddress && (
                                <div className="flex justify-between gap-4">
                                    <span className="text-gray-500 shrink-0">Address</span>
                                    <span className="font-semibold text-gray-900 text-right inline-flex items-start gap-1">
                                        <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                                        {[
                                            details.deliveryAddress.addressLine,
                                            details.deliveryAddress.postalCode,
                                            details.deliveryAddress.city,
                                        ]
                                            .filter(Boolean)
                                            .join(", ")}
                                    </span>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="px-5 py-3.5 border-t border-gray-100 flex justify-end gap-2">
                    {resolvedOrderId && onOpenOrder && (
                        <button
                            type="button"
                            onClick={() => onOpenOrder(resolvedOrderId)}
                            className="inline-flex items-center gap-1.5 bg-gray-900 text-white rounded-xl py-2 px-4 text-xs font-semibold hover:bg-gray-800 transition-colors"
                        >
                            View Order
                            <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="bg-primary text-white rounded-xl py-2 px-4 text-xs font-semibold hover:opacity-90 transition-opacity"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
};

export const Notification = () => {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [notifications, setNotifications] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
    const [unreadCount, setUnreadCount] = useState(0);
    const [lastDoc, setLastDoc] = useState(null);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [selectedNotif, setSelectedNotif] = useState(null);
    const [filter, setFilter] = useState("All");
    const [updating, setUpdating] = useState(false);
    const [error, setError] = useState("");

    const fetchCounts = useCallback(async () => {
        try {
            const notifRef = collection(db, "admin_notification");
            const [totalSnap, unreadSnap] = await Promise.all([
                getCountFromServer(notifRef),
                getCountFromServer(query(notifRef, where("status", "==", "Unread"))),
            ]);

            setTotalCount(totalSnap.data().count);
            setUnreadCount(unreadSnap.data().count);
        } catch (err) {
            console.warn("getCountFromServer failed:", err);
        }
    }, []);

    const fetchInitial = useCallback(async () => {
        setLoading(true);
        setError("");

        try {
            const firstPageQuery = query(
                collection(db, "admin_notification"),
                orderBy("createdAt", "desc"),
                limit(PAGE_SIZE)
            );

            const [snapshot] = await Promise.all([
                getDocs(firstPageQuery),
                fetchCounts(),
            ]);

            const items = snapshot.docs.map((item) => ({
                id: item.id,
                ...item.data(),
            }));

            setNotifications(items);
            setLastDoc(snapshot.docs[snapshot.docs.length - 1] || null);
            setHasMore(snapshot.docs.length === PAGE_SIZE);
        } catch (err) {
            console.error("Error fetching notifications:", err);
            setError("Unable to load notifications. Please try again.");
        } finally {
            setLoading(false);
        }
    }, [fetchCounts]);

    useEffect(() => {
        fetchInitial();
    }, [fetchInitial]);

    const handleLoadMore = async () => {
        if (!lastDoc || loadingMore || !hasMore) return;

        setLoadingMore(true);
        try {
            const nextPageQuery = query(
                collection(db, "admin_notification"),
                orderBy("createdAt", "desc"),
                startAfter(lastDoc),
                limit(PAGE_SIZE)
            );

            const snapshot = await getDocs(nextPageQuery);
            const nextItems = snapshot.docs.map((item) => ({
                id: item.id,
                ...item.data(),
            }));

            setNotifications((prev) => {
                const seen = new Set(prev.map((item) => item.id));
                return [...prev, ...nextItems.filter((item) => !seen.has(item.id))];
            });
            setLastDoc(snapshot.docs[snapshot.docs.length - 1] || lastDoc);
            setHasMore(snapshot.docs.length === PAGE_SIZE);
        } catch (err) {
            console.error("Error loading more notifications:", err);
            showToast("Unable to load more notifications.", "error");
        } finally {
            setLoadingMore(false);
        }
    };

    const filteredNotifications = useMemo(() => {
        if (filter === "Unread") {
            return notifications.filter((item) => isUnreadNotification(item));
        }
        if (filter === "Read") {
            return notifications.filter((item) => !isUnreadNotification(item));
        }
        return notifications;
    }, [notifications, filter]);

    const handleMarkRead = async (id) => {
        try {
            await updateDoc(doc(db, "admin_notification", id), {
                status: "Read",
                read: true,
            });

            setNotifications((prev) =>
                prev.map((item) =>
                    item.id === id ? { ...item, status: "Read", read: true } : item
                )
            );
            setUnreadCount((prev) => Math.max(0, prev - 1));
        } catch (err) {
            console.error("Error marking notification as read:", err);
            showToast("Unable to update notification. Please try again.", "error");
        }
    };

    const handleMarkAllRead = async () => {
        if (unreadCount === 0 || updating) return;
        setUpdating(true);

        try {
            const unreadSnap = await getDocs(
                query(
                    collection(db, "admin_notification"),
                    where("status", "==", "Unread")
                )
            );

            const docsToUpdate = unreadSnap.docs;
            for (let i = 0; i < docsToUpdate.length; i += 500) {
                const batch = writeBatch(db);
                docsToUpdate.slice(i, i + 500).forEach((item) => {
                    batch.update(doc(db, "admin_notification", item.id), {
                        status: "Read",
                        read: true,
                    });
                });
                await batch.commit();
            }

            setNotifications((prev) =>
                prev.map((item) => ({ ...item, status: "Read", read: true }))
            );
            setUnreadCount(0);
        } catch (err) {
            console.error("Error marking all as read:", err);
            showToast("Unable to mark all notifications as read.", "error");
        } finally {
            setUpdating(false);
        }
    };

    const handleViewNotification = async (notification) => {
        setSelectedNotif(notification);
        if (isUnreadNotification(notification)) {
            await handleMarkRead(notification.id);
        }
    };

    if (loading) {
        return (
            <main className="min-h-[360px] flex items-center justify-center">
                <Loader2 className="w-7 h-7 text-primary animate-spin" />
            </main>
        );
    }

    return (
        <>
            <main className="min-h-screen bg-gray-50/40 px-4 py-6 sm:px-6">
                <div className="mx-auto max-w-4xl space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <h1 className="text-xl font-bold text-gray-900">
                                Notifications
                            </h1>
                            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">
                                {totalCount}
                            </span>
                            {unreadCount > 0 && (
                                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                                    {unreadCount} unread
                                </span>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center rounded-xl border border-gray-200 bg-white p-1">
                                {["All", "Unread", "Read"].map((item) => (
                                    <button
                                        key={item}
                                        type="button"
                                        onClick={() => setFilter(item)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                            filter === item
                                                ? "bg-primary text-white"
                                                : "text-gray-600 hover:text-gray-900"
                                        }`}
                                    >
                                        {item}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                onClick={fetchInitial}
                                className="p-2 rounded-xl border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                                aria-label="Refresh notifications"
                            >
                                <RefreshCw className="w-4 h-4" />
                            </button>

                            {unreadCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleMarkAllRead}
                                    disabled={updating}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                                >
                                    {updating ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                        <CheckCheck className="w-3.5 h-3.5" />
                                    )}
                                    Mark all read
                                </button>
                            )}
                        </div>
                    </div>

                    {error && (
                        <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-red-600 text-xs">
                            {error}
                        </div>
                    )}

                    {filteredNotifications.length === 0 ? (
                        <div className="bg-white border border-gray-200 rounded-xl py-12 px-6 text-center">
                            <Inbox className="w-8 h-8 text-gray-300 mx-auto mb-2.5" />
                            <p className="text-sm font-semibold text-gray-900">
                                No notifications
                            </p>
                            <p className="text-xs text-gray-500 mt-1">
                                {filter === "Unread"
                                    ? "You have no unread notifications."
                                    : filter === "Read"
                                        ? "You have no read notifications."
                                        : "Updates will appear here."}
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {filteredNotifications.map((notification) => (
                                <NotificationCard
                                    key={notification.id}
                                    notification={notification}
                                    onView={() => handleViewNotification(notification)}
                                    onMarkRead={() => handleMarkRead(notification.id)}
                                />
                            ))}
                        </div>
                    )}

                    <div className="flex flex-col items-center gap-3 pt-2">
                        {hasMore && (
                            <button
                                type="button"
                                onClick={handleLoadMore}
                                disabled={loadingMore}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                            >
                                {loadingMore && (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                )}
                                {loadingMore ? "Loading..." : "Load more"}
                            </button>
                        )}

                        {totalCount > 0 && (
                            <p className="text-xs text-gray-400">
                                Showing {notifications.length} of {totalCount} notifications
                            </p>
                        )}
                    </div>
                </div>
            </main>

            {selectedNotif && (
                <NotificationDetailsModal
                    notification={selectedNotif}
                    onClose={() => setSelectedNotif(null)}
                    onOpenOrder={(orderDocId) => {
                        setSelectedNotif(null);
                        navigate(`/orders/view/${encodeURIComponent(orderDocId)}`, {
                            state: { orderId: orderDocId },
                        });
                    }}
                />
            )}
        </>
    );
};

export default Notification;
