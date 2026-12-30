# AsianAvenue — Complete System Documentation

> **Company:** AsianAvenue &nbsp;|&nbsp; **Owner:** Anoop T Sunny &nbsp;|&nbsp; **Copyright:** © 2026 AsianAvenue. All Rights Reserved.  
> **Proprietary Notice:** Confidential proprietary documentation of AsianAvenue. See [LICENSE](../LICENSE).

Technical and architectural documentation for the **AsianAvenue** platform, covering the React Admin Dashboard, Firebase Cloud Functions v2 backend, Cloud Firestore Enterprise data model, Stripe & Super Coins Wallet integrations, FIFO inventory & procurement, notifications, security rules, and operational workflows.

---

## Table of Contents

1. [System Overview & Architecture](#1-system-overview--architecture)
2. [Technology Stack & Repository Structure](#2-technology-stack--repository-structure)
3. [Frontend Architecture (Admin Dashboard)](#3-frontend-architecture-admin-dashboard)
4. [Backend Architecture (Cloud Functions v2)](#4-backend-architecture-cloud-functions-v2)
5. [Core Business Workflows](#5-core-business-workflows)
6. [Firestore Data Model & Composite Indexes](#6-firestore-data-model--composite-indexes)
7. [Security Rules & Access Control](#7-security-rules--access-control)
8. [Local Development, Testing & Deployment](#8-local-development-testing--deployment)
9. [Related Documentation](#9-related-documentation)

---

## 1. System Overview & Architecture

**AsianAvenue** is a full-stack e-commerce and store operations platform built on **Firebase** and **React**. The repository houses:
- **Admin Dashboard (`src/`):** A role-based single-page application (SPA) for managing catalog, orders, payments, customers, ledgers, vendors, FIFO purchase batches, stock transfers, delivery zones, CMS content, Super Coins wallet settings, push notifications, reports, and audit logs.
- **Serverless Backend (`functions/`):** Firebase Cloud Functions v2 (Node.js 24, ES Modules) providing validated callable APIs, Stripe webhook & checkout reconciliation, Firestore Eventarc triggers (analytics, notifications, catalog impact, audit logging, wallet bonuses), and scheduled jobs.

### Regional & Platform Configuration
- **Firebase Project:** `malayali-bazaar` (Hosting site: `asianavenue-admin` in `firebase.json`)
- **Cloud Functions Region:** `europe-west1` (`maxInstances: 10`)
- **Firestore Database:** Named `"default"` Enterprise database (`getFirestore(app, "default")` / `getFirestore(undefined, "default")`)
- **Primary Currency & Locale:** EUR (`€`, `en-IE` formatting)

### High-Level Architecture

```mermaid
flowchart LR
    Admin["Admin Dashboard (React 19 SPA)"] -->|Auth & Realtime Reads| FirebaseAuth["Firebase Auth & Firestore ('default')"]
    Storefront["Storefront / Mobile Apps"] -->|Auth & Catalog Reads| FirebaseAuth
    Admin -->|Callable RPCs| Functions["Cloud Functions v2 (europe-west1)"]
    Storefront -->|placeOrder / Wallet / Search / Stripe| Functions
    Functions -->|Admin SDK| Firestore["Cloud Firestore ('default')"]
    Functions -->|Checkout & Webhooks| Stripe["Stripe API"]
    Stripe -->|Webhook POST| Functions
    Functions -->|Push Alerts| FCM["Firebase Cloud Messaging"]
    Functions -->|Order Emails| SMTP["Nodemailer SMTP"]
    Admin -->|Image Uploads < 50KB| Storage["Cloud Storage"]
```

---

## 2. Technology Stack & Repository Structure

### Frontend (`package.json`)
- **Framework:** React `19.3.0` (`react-scripts@5.0.1`)
- **Routing:** `react-router-dom@^7.18.4` with `React.lazy` route-level code splitting
- **Styling & UI:** Tailwind CSS `^3.4.19`, `lucide-react@^1.52.0`, `react-icons@^5.7.0`
- **Charts:** `recharts@^3.10.1`
- **Firebase SDK:** `firebase@^13.0.0`

### Backend (`functions/package.json`)
- **Runtime:** Node.js `24` (ES Modules, `"type": "module"`)
- **SDKs:** `firebase-functions@^7.0.0`, `firebase-admin@^13.6.0`
- **Validation:** `joi@^18.2.9`
- **Payments & Email:** `stripe@^23.3.0`, `nodemailer@^10.6.8`
- **Linting & Testing:** `eslint` (`eslint-config-google`), Node built-in test runner (`node --test test/*.test.mjs`)

### Repository Layout

```text
Malayali_Bazaar_Dashboard/
├── .firebaserc                      # Firebase project alias (malayali-bazaar)
├── firebase.json                    # Firestore, Storage, Hosting, Functions & Emulator config
├── firestore.rules                  # Cloud Firestore Security Rules
├── firestore.indexes.json           # 38 composite Firestore indexes
├── storage.rules                    # Cloud Storage Security Rules (<50KB image enforcement)
├── tailwind.config.js               # Tailwind theme configuration
├── package.json                     # Frontend dependencies & scripts
├── public/
│   ├── index.html
│   └── firebase-messaging-sw.js     # Background FCM service worker
├── docs/                            # System, admin, and wallet integration docs
├── src/
│   ├── App.js                       # Root context providers & router mount
│   ├── index.css                    # Global styles
│   └── Components/
│       ├── Config/                  # Firebase.js (DB: "default"), Messaging.js
│       ├── Routes/                  # Routes.jsx, RoutesConfig.js
│       ├── Shared/                  # AppBar, sidebar, topbar, hooks, ui, utils, Pages
│       └── Pages/                   # Feature modules (Auth, Dashboard, Orders, Products, etc.)
└── functions/
    ├── index.js                     # Exported Cloud Functions v2 entrypoints
    ├── shared/                      # config.js, callable.wrapper.js, storeControls.js, auditLog.js, logger.js, utils.js
    ├── scripts/                     # backfillAdminClaims.mjs, migrateDistributorBatches.mjs, seedExamplePurchaseBills.mjs
    └── src/                         # Domain modules (Admin, Analytics, Audit, Catalog, CustomerLedger, Delivery, Notification, Order, Payment, Product, ProductSearch, PromoCode, PurchaseBill, StockTransfer, User, Vendor, Wallet, WebsiteManagement)
```

---

## 3. Frontend Architecture (Admin Dashboard)

### 3.1 Context Providers & Bootstrap (`src/App.js`)
The application wraps `AppRoutes` in four ordered providers:
1. `ToastProvider` — Global toast notifications.
2. `ConfirmProvider` — Promise-based confirmation modal dialog (`ConfirmDialog.jsx`).
3. `CompanyInfoProvider` — Store/company metadata and branding.
4. `UserProvider` (`src/Components/Shared/hooks/UserContext.jsx`) — Listens to `onAuthStateChanged`, subscribes to `adminUsers/{uid}` and its linked `permissions/{permissionId}` (or role fallback), verifies active status, and exposes `user`, `adminUser`, `permissions`, `hasPermission(path)`, and `logout()`.

### 3.2 Routing, RBAC & Shell (`src/Components/Routes/Routes.jsx` & `AppBar.jsx`)
- **Authentication Gate (`ProtectedRoute`):** Redirects unauthenticated users to `/` (`Login`).
- **Permission Gate (`PermissionRoute`):** Evaluates `hasPermission(route.permissionPath || route.path)`. Unauthorized access renders `AccessDenied`.
- **Layout & Navigation (`AppBar.jsx`):**
  - Renders `Sidebar` and `TopBar` filtered dynamically by `hasPermission`.
  - Subscribes to `useFcmSubscription(user?.uid, "adminUsers")` for Web Push alerts and plays a Web Audio API chime + displays `ForegroundNotificationToast` on foreground messages.
  - Subscribes to `admin_notification` (limit 25) for the top bar notification bell and unread badge.
  - Global shortcuts: `Cmd/Ctrl + K` (Command Palette modal), `Cmd/Ctrl + B` (toggle sidebar), `Esc` (close popovers/modals).

### 3.3 Route Inventory (`src/Components/Routes/RoutesConfig.js`)
All 44 protected routes are lazy-loaded (`React.lazy`) with 5 parameterized aliases:

| Domain | Routes |
| :--- | :--- |
| **Overview & Analytics** | `/dashboard`, `/reports`, `/analytics` |
| **Orders & Payments** | `/orders`, `/orders/view`, `/orders/view/:id`, `/pending-payments` |
| **Wallet & Super Coins** | `/wallet-transactions`, `/admin/wallet-settings` |
| **Catalog & Pricing** | `/products`, `/products/add`, `/products/stock`, `/products/price-management`, `/products/bulk-upload`, `/products/category`, `/products/brand`, `/product/scheme`, `/promocode` |
| **Storefront & Delivery** | `/banner`, `/section`, `/section/view`, `/section/view/:id`, `/delivery-charges` |
| **Procurement & Inventory** | `/vendors`, `/vendors/view`, `/vendors/view/:id`, `/purchase-bills`, `/purchase-bills/add`, `/purchase-bills/view`, `/purchase-bills/view/:id`, `/purchase-bills/edit/:id`, `/batch-stock-out`, `/stock-transfers` |
| **Customers & Ledgers** | `/users`, `/users/view`, `/customer-ledger`, `/customer-ledger/view/:id` |
| **Website CMS** | `/footer`, `/privacy`, `/terms`, `/shipping`, `/common-section` |
| **Notifications** | `/notification`, `/send-notification`, `/notification-templates` |
| **Settings & Governance** | `/admin/users`, `/admin/settings`, `/admin/company-settings`, `/admin/logs` |

### 3.4 Shared UI & Utilities (`src/Components/Shared/`)
- **UI Components (`ui/`):** `PageHeader`, `StatCard`, `Modal`, `ConfirmDialog`, `StatusBadge`, `PolicyDocumentEditor`, `BulkUploadProgress`, `ForegroundNotificationToast`.
- **Tables:** `CommonTable.jsx` (searchable, sortable, paginated table).
- **Utilities (`utils/`):** `formatters.js` (EUR currency & `en-IE` date formatting), `csv.js` (UTF-8 BOM-safe CSV export), `staticDropdownCache.js`.

---

## 4. Backend Architecture (Cloud Functions v2)

All functions are exported from `functions/index.js`, configured with `setGlobalOptions({maxInstances: 10})`, and run in `europe-west1` against the `"default"` Firestore database.

### 4.1 Shared Infrastructure (`functions/shared/`)
- **`config.js`:** Initializes Firebase Admin once and exports `db = getFirestore(undefined, "default")` and `auth`.
- **`callable.wrapper.js`:** Wraps `onCall({region: "europe-west1"})` handlers. Enforces `req.auth`, normalizes `{success: true, ...}` responses, logs errors to Cloud Logging, and persists failed callable executions to `audit_logs`.
- **`utils.js`:** Provides `requireActiveAdmin(req)`, `getAction(req)`, `getFields(req)`, and Joi `validate(schema, data)` helpers.
- **`storeControls.js`:** Reads `app_settings/store_controls` (`acceptingOrders`, `closedMessage`, `onlinePaymentEnabled`, `codEnabled`, `promoCodeEnabled`).
- **`auditLog.js`:** Sanitizes metadata (redacting keys matching passwords/secrets/tokens/signatures, bounding payload to 8 KB), sets a 90-day `expiresAt` TTL, and filters out noisy updates (`fcmToken`, `updatedAt`, `lastLogin`, `lastActive`).

### 4.2 Exported Cloud Functions by Domain

#### Admin & User Management
- `manageAdmin` (Callable) — Admin account CRUD and `admin: true` custom claim sync.
- `managePermission` (Callable) — Role/permission matrix CRUD (`permissions` collection).
- `addNewUser` (Callable) — Customer profile creation (`users/{uid}`).
- `adminCreateCustomer` (Callable) — Admin-initiated customer creation.
- `updateProfile` (Callable) — Authenticated customer profile updates.

#### Orders & Checkout
- `placeOrder` (Callable) — Server-side order creation with store control checks, catalog pricing/scheme/tax computation, FIFO batch deduction, promo code validation, wallet coin locking/redemption, and post-order tasks (cart clearing, `admin_notification`).
- `validatePromoCode` / `checkPromocode` (Callables) — Promo code eligibility, date window, minimum order, and per-user usage validation.
- `updateOrderStatus` (Callable) — Admin-only order step/status & payment updates with atomic stock restoration on cancellation.
- `seedExampleOrders` (Callable) — Admin utility to seed sample orders.

#### Stripe Online Payments (`functions/src/Payment/`)
- `createStripeCheckoutSession` (Callable, `onCall`) — Validates checkout payload and creates a Stripe Checkout Session + `pending_checkouts` record.
- `stripeWebhook` (HTTP, `onRequest`) — Verifies `stripe-signature` against `req.rawBody` and delegates to `handleStripeWebhookEvent` with idempotency tracking in `payment_webhook_events`.
- `reconcilePendingCheckouts` (Scheduled, `every 15 minutes`) — Expires stale `pending_checkouts`, releases locked Super Coins, and retries failed webhook order creations.

#### Super Coins & Wallet (`functions/src/Wallet/`)
- `manageWalletSettings` (Callable) — Admin CRUD for `wallet_settings`.
- `getMyWallet` (Callable) — Returns authenticated user's wallet balance, locked coins, and recent `wallet_transactions`.
- `previewCoinRedemption` (Callable) — Calculates eligible Super Coin discount for a given order subtotal.
- `adminAdjustWallet` (Callable) — Admin manual credit/debit adjustment on a customer wallet.
- `onUserSignupBonusTrigger` (Firestore `onDocumentCreated` on `users/{userId}`) — Awards welcome Super Coins on user registration.

#### Catalog & Product Search (`functions/src/Catalog/`, `Product/`, `ProductSearch/`)
- `manageProduct` (Callable) — Product CRUD (`add`, `edit`, `delete`).
- `searchProducts` (Callable, `onCall`) — Paginated storefront product search supporting `search_text`, `categoryId`, `subCategoryId`, `productTypeId`, `brandId`, `minMrp`, `maxMrp`, and `startAfter` cursor (limit 50).
- `manageCategory`, `manageSubCategory`, `manageBrand`, `manageProductType`, `managePromoCode`, `manageBanner`, `manageSection`, `manageScheme` (Callables) — Active-admin-protected catalog CRUD.
- `onProductTypeStatusTrigger`, `onCategoryStatusTrigger`, `onSubCategoryStatusTrigger`, `onProductCatalogImpactTrigger` (Firestore `onDocumentWritten`) — Detect disabled/deleted/re-enabled catalog entities, compute impacted subcategories/products, and write `admin_notification` alerts.

#### Procurement, Vendors & Stock (`functions/src/Vendor/`, `PurchaseBill/`, `StockTransfer/`)
- `manageVendor` (Callable) — Vendor `list`, `get`, `create`, `update`, `toggleStatus`, `delete`, and `recordPayment` (`vendor_payments`).
- `managePurchaseBill` (Callable) — Purchase bill `list`, `get`, `create`, `update`, `delete` (updates FIFO stock batches and vendor payables).
- `manageStockTransfer` (Callable) — Store stock `transfer_in` / return (`list`, `get`, `create`, `delete`), updating product stock atomically.

#### Customer Ledger, Delivery & CMS
- `recordCustomerPayment` (Callable) — Records customer ledger payments (`user_ledgers`, `ledger_payments`) and settles linked order balances.
- `manageDeliveryPlace` (Callable) — Delivery postal code / zone CRUD.
- `manageDeliverySettings` (Callable) — Normal, monthly van, and courier/postal delivery configuration.
- `manageWebsiteManagement` (Callable) — Footer, Privacy Policy, Terms & Conditions, Shipping Policy, and Common Section CMS.

#### Notifications (`functions/src/Notification/`)
- `sendPushNotification` (Callable) — Targeted or cursor-paginated broadcast FCM delivery with stale token cleanup.
- `syncNotificationTopics` (Callable) — Syncs user FCM topic subscriptions.
- `onOrderNotificationTrigger` (`onDocumentWritten` on `orders/{orderId}`) — Sends order status push notifications and order confirmation emails (`email.service.js` via Nodemailer).
- `onUserWelcomeNotificationTrigger` (`onDocumentCreated` on `users/{userId}`) — Sends welcome notification to new users.
- `onPaymentDueReminderTrigger` (`onSchedule`) — Scheduled payment-due reminder job.
- `onProductAdminAlertTrigger` (`onDocumentWritten` on `products/{productId}`) — Low-stock / out-of-stock admin alerts.
- `onAdminNotificationPushTrigger` (`onDocumentCreated` on `admin_notification/{notifId}`) — Dispatches FCM push to active admins when an admin notification is created.

#### Analytics & Maintenance (`functions/src/Analytics/`)
- `onOrderAnalyticsTrigger`, `onProductAnalyticsTrigger`, `onUserAnalyticsTrigger`, `onPurchaseBillAnalyticsTrigger`, `onVendorAnalyticsTrigger` (`onDocumentWritten`) — Maintain real-time aggregates in `analytics/`, `analytics_time_series/`, `analytics_products/`, `analytics_vendors/`, and `analytics_purchase_bills/`.
- `migrateProductDistributorBatches`, `recalculateAnalytics`, `resetAllProductStocks`, `resetAllAnalyticsAndOrders` (Callables) — Admin data migration, analytics rebuild, and reset tools.

#### Audit Triggers (`functions/src/Audit/audit.triggers.js`)
- `onAdminUsersAuditTrigger` (`onDocumentWritten` on `adminUsers/{docId}`)
- `onPermissionsAuditTrigger` (`onDocumentWritten` on `permissions/{docId}`)
- `onWalletSettingsAuditTrigger` (`onDocumentWritten` on `wallet_settings/{docId}`)
- `onOrderStatusAuditTrigger` (`onDocumentUpdated` on `orders/{docId}`, fires only when `status` or `paymentStatus` changes)

---

## 5. Core Business Workflows

1. **Order Lifecycle:**
   - **5-Step Delivery Flow:** `New Order` (Step 1) → `Processing` (Step 2) → `Dispatch` (Step 3) → `Out of Delivery` (Step 4) → `Delivered` (Step 5), plus `Cancelled`.
   - **Payment States:** `Pending`, `Partial`, `Paid`, `Failed`, `Refunded`.
   - **Stock Integrity:** `placeOrder` deducts stock (and FIFO purchase batches when batch-managed); `updateOrderStatus` restores stock atomically if an order is cancelled.

2. **Stripe Online Checkout & Reconciliation:**
   - Client calls `createStripeCheckoutSession` → server creates a `pending_checkouts` document (locking any redeemed Super Coins) and returns a Stripe Checkout URL.
   - Stripe sends `checkout.session.completed` / `expired` to `stripeWebhook` → server idempotently records the event in `payment_webhook_events`, places the order, and commits/releases locked coins.
   - `reconcilePendingCheckouts` runs every 15 minutes as a safety net for missed webhooks or expired sessions.

3. **FIFO Inventory & Procurement:**
   - Purchase bills (`purchase_bills`) record vendor stock inflows with unit cost batches.
   - Orders and `batch_stock_outs` consume inventory in FIFO order, tracking accurate Cost of Goods Sold (COGS) and net profit in analytics.

4. **Super Coins & Wallet:**
   - Configurable earn rules, redemption caps, and signup/first-order bonuses in `wallet_settings`.
   - All balance mutations (`wallets/{userId}`) and ledger entries (`wallet_transactions/{txId}`) are performed exclusively by Cloud Functions Admin SDK transactions.

---

## 6. Firestore Data Model & Composite Indexes

### Collections Overview
- **Admin & Security:** `adminUsers/{uid}`, `permissions/{id}`, `audit_logs/{logId}`, `configurations/{id}`, `counters/{id}`, `app_settings/{id}`
- **Catalog & Storefront:** `products/{id}`, `category/{id}`, `subCategory/{id}`, `brand/{id}`, `productTypes/{id}`, `schemes/{id}`, `banners/{id}`, `sections/{id}`, `promocodes/{id}` (+ `usages/`), `websiteManagement/{id}`
- **Orders & Payments:** `orders/{orderId}`, `pending_checkouts/{checkoutId}`, `payment_webhook_events/{eventId}`, `cart/{userId}`
- **Customers & Ledgers:** `users/{userId}` (+ `used_promocodes/`, `notifications/`), `user_ledgers/{id}`, `ledger_payments/{id}`
- **Wallet:** `wallet_settings/{id}`, `wallets/{userId}`, `wallet_transactions/{txId}`
- **Procurement & Stock:** `vendors/{id}`, `vendor_payments/{id}`, `purchase_bills/{id}`, `stock_transfers/{id}`, `batch_stock_outs/{id}`
- **Delivery:** `delivery_settings/{id}`, `delivery_places/{id}`
- **Notifications:** `admin_notification/{id}`, `notification_templates/{id}`, `_notificationCampaigns/{id}`, `broadcast_notifications/{id}`
- **Analytics:** `analytics/{id}`, `analytics_time_series/{id}`, `analytics_products/{id}`, `analytics_vendors/{id}`, `analytics_purchase_bills/{id}`

### Composite Indexes (`firestore.indexes.json`)
The project defines **38 composite indexes** across:
- `orders` (14 indexes covering `userId`, `customerId`, `status`, `deliveryType`, `paymentStatus`, and `createdAt`)
- `products` (7 indexes covering `isActive`, `category`, `categoryId`, `subCategoryId`, `productTypeId`, `brandId`, and `order`)
- `wallet_transactions` (8 indexes covering `userId`, `type`, `isExpired`, `expiresAt`, and `createdAt`)
- `audit_logs` (4 indexes covering `collection`, `operation`, `level`, `actorId`, and `createdAt`)
- `pending_checkouts` (2 indexes covering `userId`, `checkoutStatus`, and `expiresAt`)
- `delivery_places`, `subCategory`, `broadcast_notifications`, and `stock_transfers` (1 index each)

---

## 7. Security Rules & Access Control

### Firestore Rules (`firestore.rules`)
- **`isAdmin()`:** Grants access if `adminUsers/{uid}` exists and is active (`status == 'active'` or no `status` field), or if `adminUsers/{uid}` does not exist and `request.auth.token.admin == true`.
- **Public Read / Admin Write:** Catalog collections (`products`, `category`, `subCategory`, `brand`, `productTypes`, `schemes`, `banners`, `sections`, `promocodes`), `delivery_settings`, `delivery_places`, `app_settings`, `websiteManagement`, `wallet_settings`.
- **User-Scoped Access:** `cart/{userId}`, `users/{userId}` (blocks client writes to `isActive`, `isBlocked`, `role`, `usedPromoCodesCount`, `promoCodeUsage`, `usedPromoCodes`, `lastPromoUsed`), `wallets/{userId}` (read-only), `wallet_transactions` (read own), `pending_checkouts` (read own), `orders` (read own; create/update/delete restricted to Admin/Functions).
- **Server-Only Writes (`allow write: if false`):** `pending_checkouts`, `payment_webhook_events`, `wallets`, `wallet_transactions`, `batch_stock_outs`, `audit_logs`.
- **Default Deny:** All unmatched paths deny both read and write.

### Cloud Storage Rules (`storage.rules`)
- Because Storage rules cannot query named Firestore databases (`"default"`), admin writes are authorized via the Firebase Auth custom claim `request.auth.token.admin == true`.
- Public reads and admin image uploads (`image/*`, size `> 0` and `< 50 KB`) are allowed on `products/`, `brands/`, `categories/`, `banners/`, and `footer/`. All other paths are denied.

---

## 8. Local Development, Testing & Deployment

### Prerequisites & Setup
```bash
npm install
npm --prefix functions install
```

### Local Development & Emulators
```bash
# Start React development server (http://localhost:3000)
npm start

# Start Firebase Emulator Suite
# Ports: Auth 9099, Functions 5001, Firestore 8080, Storage 9199, Hosting 5000, UI 4000
firebase emulators:start
```

### Linting, Testing & Build
```bash
# Lint Cloud Functions
npm --prefix functions run lint

# Run Cloud Functions unit tests
npm --prefix functions test

# Run Frontend unit tests
CI=true npm test -- --watchAll=false

# Build production React bundle (outputs to build/)
npm run build
```

### Deployment
```bash
# 1. Deploy Firestore indexes first
firebase deploy --only firestore:indexes

# 2. (If needed) Backfill admin: true custom claims for Storage & Rules
node functions/scripts/backfillAdminClaims.mjs

# 3. Build frontend and deploy rules, functions, and hosting
npm run build
firebase deploy --only firestore:rules,storage,functions,hosting
```

---

## 9. Related Documentation
- [Admin Dashboard User Guide](file:///Users/gospel/Documents/Malayali_Bazaar_Dashboard/docs/ADMIN_DASHBOARD_GUIDE.md) — Step-by-step operational manual for every dashboard screen.
- [Storefront Wallet Integration](file:///Users/gospel/Documents/Malayali_Bazaar_Dashboard/docs/storefront-wallet-integration.md) — Storefront integration guide for Super Coins & Wallet.
- [Wallet API Payloads](file:///Users/gospel/Documents/Malayali_Bazaar_Dashboard/docs/wallet-api-payloads.md) — Request/response schemas for wallet callables.
- [Wallet Settings Guide](file:///Users/gospel/Documents/Malayali_Bazaar_Dashboard/docs/wallet-settings-how-it-works.md) — Detailed explanation of Super Coins configuration and rules.
