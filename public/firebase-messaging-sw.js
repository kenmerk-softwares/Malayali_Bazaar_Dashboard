/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-env serviceworker */
/* eslint-disable no-restricted-globals */
/* global firebase */

const serviceWorkerScope = self;

importScripts(
    "https://www.gstatic.com/firebasejs/13.0.0/firebase-app-compat.js"
);

importScripts(
    "https://www.gstatic.com/firebasejs/13.0.0/firebase-messaging-compat.js"
);

firebase.initializeApp({
    apiKey: "AIzaSyCjYhjzAakevVHayfaoZz5RNTzCIY2ffZA",
    authDomain: "malayali-bazaar.firebaseapp.com",
    projectId: "malayali-bazaar",
    storageBucket: "malayali-bazaar.firebasestorage.app",
    messagingSenderId: "173521641394",
    appId: "1:173521641394:web:ef550238b527132091ceab"
});

const messaging = firebase.messaging();

// --------------------------------------------------
// BACKGROUND MESSAGE HANDLER
// --------------------------------------------------

messaging.onBackgroundMessage((payload) => {
    console.log(
        "[FCM Service Worker] Background message received:",
        payload
    );

    const data = payload.data || {};
    const notification = payload.notification || {};

    const title =
        data.title ||
        notification.title ||
        "AsianAvenue";

    const body =
        data.body ||
        notification.body ||
        "You have a new notification.";

    const orderId = data.orderId || data.bookingId || "";
    const formattedBody =
        orderId && !body.includes(orderId)
            ? `${body}\nOrder #${orderId}`
            : body;

    const options = {
        body: formattedBody,
        icon: data.icon || "/notification-icon.png",
        badge: "/notification-badge.png",
        image: data.image || notification.image || undefined,
        timestamp: Date.now(),
        vibrate: [120, 60, 120],
        requireInteraction: data.requireInteraction === "true",

        actions: [
            {
                action: "open",
                title: "View Details"
            },
            {
                action: "dismiss",
                title: "Dismiss"
            }
        ],

        data: {
            url: data.url || "/",
            notificationId: data.notificationId || "",
            type: data.type || "GENERAL",
            orderId
        },

        tag: data.notificationId || undefined,
        renotify: true,
        silent: false
    };

    return serviceWorkerScope.registration.showNotification(
        title,
        options
    );
});

// --------------------------------------------------
// NOTIFICATION CLICK HANDLER
// --------------------------------------------------

serviceWorkerScope.addEventListener("notificationclick", (event) => {

    event.notification.close();

    if (event.action === "dismiss") {
        return;
    }

    const notificationData = event.notification.data || {};

    const targetUrl = notificationData.url || "/";

    let url;

    try {
        url = new URL(
            targetUrl,
            serviceWorkerScope.location.origin
        );
    } catch (error) {
        console.error("[FCM] Invalid notification URL:", error);
        return;
    }
    if (url.origin !== serviceWorkerScope.location.origin) {
        console.warn("[FCM] External notification URL blocked.");
        return;
    }

    event.waitUntil(
        (async () => {

            const windowClients =
                await serviceWorkerScope.clients.matchAll({
                    type: "window",
                    includeUncontrolled: true
                });

            for (const client of windowClients) {

                if (
                    new URL(client.url).origin ===
                    serviceWorkerScope.location.origin
                ) {

                    await client.navigate(url.href);

                    await client.focus();

                    client.postMessage({
                        type: "FCM_NOTIFICATION_CLICK",
                        data: notificationData
                    });

                    return;
                }
            }

            await serviceWorkerScope.clients.openWindow(url.href);

        })()
    );
});
