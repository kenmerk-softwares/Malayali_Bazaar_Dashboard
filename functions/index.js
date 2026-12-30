/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {setGlobalOptions} from "firebase-functions";
import {
  manageAdmin,
  managePermission,
  addNewUser,
  adminCreateCustomer,
} from "./src/Admin/admin.temp.js";
import {
  manageProduct,
} from "./src/Product/product.callable.js";
import {
  searchProducts,
} from "./src/ProductSearch/productSearch.callable.js";
import {
  manageCategory,
  manageSubCategory,
  manageBrand,
  manageProductType,
  managePromoCode,
  manageBanner,
  manageSection,
  manageScheme,
} from "./src/Catalog/catalog.callable.js";
import {
  onProductTypeStatusTrigger,
  onCategoryStatusTrigger,
  onSubCategoryStatusTrigger,
  onProductCatalogImpactTrigger,
} from "./src/Catalog/catalog.triggers.js";
import {
  manageWebsiteManagement,
} from "./src/WebsiteManagement/webManage.callable.js";
import {
  onOrderAnalyticsTrigger,
  onProductAnalyticsTrigger,
  onUserAnalyticsTrigger,
  onPurchaseBillAnalyticsTrigger,
  onVendorAnalyticsTrigger,
} from "./src/Analytics/analytics.triggers.js";
import {
  migrateProductDistributorBatches,
  recalculateAnalytics,
  resetAllProductStocks,
  resetAllAnalyticsAndOrders,
} from "./src/Analytics/analytics.rebuild.js";
import {sendPushNotification,
  syncNotificationTopics,
} from "./src/Notification/notification.js";
import {
  onOrderNotificationTrigger,
  onUserWelcomeNotificationTrigger,
  onPaymentDueReminderTrigger,
  onProductAdminAlertTrigger,
  onAdminNotificationPushTrigger,
} from "./src/Notification/notification.triggers.js";
import {
  recordCustomerPayment,
} from "./src/CustomerLedger/customerLedger.callable.js";
import {
  manageDeliveryPlace,
} from "./src/Delivery/deliveryPlace.callable.js";
import {
  manageDeliverySettings,
} from "./src/Delivery/deliverySettings.callable.js";
import {
  placeOrder,
  validatePromoCode,
  updateOrderStatus,
  seedExampleOrders,
} from "./src/Order/order.callable.js";
import {
  onOrderCreatedInvoiceTrigger,
} from "./src/Order/invoice.triggers.js";
import {
  checkPromocode,
} from "./src/PromoCode/promocode.callable.js";
import {
  manageVendor,
} from "./src/Vendor/vendor.callable.js";
import {
  managePurchaseBill,
} from "./src/PurchaseBill/purchaseBill.callable.js";
import {
  manageStockTransfer,
} from "./src/StockTransfer/stockTransfer.callable.js";
import {
  createStripeCheckoutSession,
} from "./src/Payment/stripe.callable.js";
import {
  stripeWebhook,
} from "./src/Payment/stripe.webhook.js";
import {
  reconcilePendingCheckouts,
} from "./src/Payment/stripe.reconcile.js";
import {
  onAdminUsersAuditTrigger,
  onPermissionsAuditTrigger,
  onWalletSettingsAuditTrigger,
  onOrderStatusAuditTrigger,
} from "./src/Audit/audit.triggers.js";
import {
  updateProfile,
} from "./src/User/user.callable.js";
import {
  manageWalletSettings,
  getMyWallet,
  previewCoinRedemption,
  adminAdjustWallet,
} from "./src/Wallet/wallet.callable.js";
import {
  onUserSignupBonusTrigger,
} from "./src/Wallet/wallet.triggers.js";
setGlobalOptions({maxInstances: 10});

export {manageAdmin,
  managePermission,
  manageCategory,
  manageSubCategory,
  manageBrand,
  manageProduct,
  searchProducts,
  manageProductType,
  managePromoCode,
  manageBanner,
  manageSection,
  addNewUser,
  adminCreateCustomer,
  manageWebsiteManagement,
  manageScheme,
  onOrderAnalyticsTrigger,
  onProductAnalyticsTrigger,
  onUserAnalyticsTrigger,
  onPurchaseBillAnalyticsTrigger,
  onVendorAnalyticsTrigger,
  onProductTypeStatusTrigger,
  onCategoryStatusTrigger,
  onSubCategoryStatusTrigger,
  onProductCatalogImpactTrigger,
  sendPushNotification,
  syncNotificationTopics,
  onOrderNotificationTrigger,
  onUserWelcomeNotificationTrigger,
  onPaymentDueReminderTrigger,
  onProductAdminAlertTrigger,
  onAdminNotificationPushTrigger,
  recordCustomerPayment,
  manageDeliveryPlace,
  manageDeliverySettings,
  placeOrder,
  validatePromoCode,
  updateOrderStatus,
  onOrderCreatedInvoiceTrigger,
  checkPromocode,
  manageVendor,
  managePurchaseBill,
  manageStockTransfer,
  migrateProductDistributorBatches,
  recalculateAnalytics,
  resetAllProductStocks,
  resetAllAnalyticsAndOrders,
  seedExampleOrders,
  createStripeCheckoutSession,
  stripeWebhook,
  reconcilePendingCheckouts,
  onAdminUsersAuditTrigger,
  onPermissionsAuditTrigger,
  onWalletSettingsAuditTrigger,
  onOrderStatusAuditTrigger,
  updateProfile,
  manageWalletSettings,
  getMyWallet,
  previewCoinRedemption,
  adminAdjustWallet,
  onUserSignupBonusTrigger,
};
