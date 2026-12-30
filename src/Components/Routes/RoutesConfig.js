/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import { lazy } from 'react';

const Dashboard = lazy(() => import('../Pages/Dashboard'));
const AdminUsers = lazy(() => import('../Pages/Settings/AdminUsers'));
const AdminSettings = lazy(() => import('../Pages/Settings/AdminSettings'));
const CompanySettings = lazy(() => import('../Pages/Settings/CompanySettings'));
const WalletSettings = lazy(() => import('../Pages/Settings/WalletSettings'));
const AuditLogs = lazy(() => import('../Pages/Settings/AuditLogs'));
const Orders = lazy(() => import('../Pages/Orders/Orders'));
const ViewOrder = lazy(() => import('../Pages/Orders/ViewOrder'));
const PendingPayments = lazy(() => import('../Pages/Payments/PendingPayments'));
const WalletTransactions = lazy(() => import('../Pages/Wallet/WalletTransactions'));
const Products = lazy(() => import('../Pages/Products/Products'));
const AddProduct = lazy(() => import('../Pages/Products/AddProduct'));
const StockManagement = lazy(() => import('../Pages/Products/StockManagement'));
const PriceManagement = lazy(() => import('../Pages/Products/PriceManagement'));
const Category = lazy(() => import('../Pages/Products/Category'));
const Brand = lazy(() => import('../Pages/Products/Brand'));
const BulkUpload = lazy(() => import('../Pages/Products/BulkUpload'));
const Section = lazy(() => import('../Pages/Section/Section'));
const ViewSection = lazy(() => import('../Pages/Section/ViewSection'));
const Banner = lazy(() => import('../Pages/Banner/Banner'));
const User = lazy(() => import('../Pages/Users/User'));
const ViewUser = lazy(() => import('../Pages/Users/ViewUser'));
const Footer = lazy(() => import('../Pages/SiteManagement/Footer'));
const PrivacyPolicy = lazy(() => import('../Pages/SiteManagement/PrivacyPolicy'));
const TermsCondition = lazy(() => import('../Pages/SiteManagement/TermsCondition'));
const ShippingPolicy = lazy(() => import('../Pages/SiteManagement/Shipping'));
const CommonSection = lazy(() => import('../Pages/SiteManagement/CommonSection'));
const Report = lazy(() => import('../Pages/Reports/Report'));
const Analytics = lazy(() => import('../Pages/Reports/Analytics'));
const UserLedger = lazy(() => import('../Pages/UserLedger/UserLedger'));
const ViewLedger = lazy(() => import('../Pages/UserLedger/ViewLedger'));
const DeliveryCharges = lazy(() => import('../Pages/DeliveryCharges/DeliveryCharges'));
const Notification = lazy(() => import('../Pages/Notifications/Notification'));
const SchemeManagement = lazy(() => import('../Pages/Products/Scheme'));
const SendNotification = lazy(() => import('../Pages/Notifications/SendNotification'));
const NotificationTemplates = lazy(() => import('../Pages/Notifications/NotificatoinTemplate'));
const PromoCode = lazy(() => import('../Pages/PromoCode/PromoCode'));
const Vendors = lazy(() => import('../Pages/Vendors/Vendors'));
const ViewVendor = lazy(() => import('../Pages/Vendors/ViewVendor'));
const PurchaseBills = lazy(() => import('../Pages/Purchases/PurchaseBills'));
const AddPurchaseBill = lazy(() => import('../Pages/Purchases/AddPurchaseBill'));
const ViewPurchaseBill = lazy(() => import('../Pages/Purchases/ViewPurchaseBill'));
const BatchStockOut = lazy(() => import('../Pages/Purchases/BatchStockOut'));
const StockTransfers = lazy(() => import('../Pages/Purchases/StockTransfers'));

export const PROTECTED_ROUTES = [
  { path: '/dashboard', name: 'Dashboard', element: Dashboard },
  { path: '/admin/users', name: 'Admin Users', element: AdminUsers },
  { path: '/admin/settings', name: 'Admin Settings', element: AdminSettings },
  { path: '/admin/company-settings', name: 'Company & App Info', element: CompanySettings },
  { path: '/admin/wallet-settings', name: 'Super Coins & Wallet', element: WalletSettings },
  { path: '/admin/logs', name: 'Audit Logs', element: AuditLogs },
  { path: '/orders', name: 'Orders', element: Orders },
  { path: '/orders/view', name: 'View Order', element: ViewOrder },
  { path: '/pending-payments', name: 'Pending Payments', element: PendingPayments },
  { path: '/wallet-transactions', name: 'Wallet Transactions', element: WalletTransactions },
  { path: '/products', name: 'Products', element: Products },
  { path: '/products/add', name: 'Add Product', element: AddProduct },
  { path: '/products/stock', name: 'Stock Management', element: StockManagement },
  { path: '/products/price-management', name: 'Product Price Management', element: PriceManagement },
  { path: '/products/category', name: 'Category', element: Category },
  { path: '/products/brand', name: 'Brand', element: Brand },
  { path: '/products/bulk-upload', name: 'Bulk Upload', element: BulkUpload },
  { path: '/section', name: 'Section', element: Section },
  { path: '/section/view', name: 'View Section', element: ViewSection },
  { path: '/banner', name: 'Banner', element: Banner },
  { path: '/users', name: 'Users', element: User },
  { path: '/users/view', name: 'View User', element: ViewUser },
  { path: '/footer', name: 'Footer', element: Footer },
  { path: '/privacy', name: 'Privacy Policy', element: PrivacyPolicy },
  { path: '/terms', name: 'Terms and Conditions', element: TermsCondition },
  { path: '/shipping', name: 'Shipping Policy', element: ShippingPolicy },
  { path: '/common-section', name: 'Common Section', element: CommonSection },
  { path: '/reports', name: 'Reports', element: Report },
  { path: '/analytics', name: 'Analytics', element: Analytics },
  { path: '/customer-ledger', name: 'Customer Ledger', element: UserLedger },
  { path: '/customer-ledger/view/:id', name: 'View Ledger', element: ViewLedger },
  { path: '/delivery-charges', name: 'Delivery Charges', element: DeliveryCharges },
  { path: '/notification', name: 'Notification', element: Notification },
  { path: '/product/scheme', name: 'Scheme Management', element: SchemeManagement },
  { path: '/notification-templates', name: 'Notification Templates', element: NotificationTemplates },
  { path: '/send-notification', name: 'Send Notification', element: SendNotification },
  { path: '/promocode', name: 'Promocode', element: PromoCode },
  { path: '/vendors', name: 'Vendors', element: Vendors },
  { path: '/vendors/view', name: 'View Vendor', element: ViewVendor },
  { path: '/purchase-bills', name: 'Purchase Bills', element: PurchaseBills },
  { path: '/purchase-bills/add', name: 'Add Purchase Bill', element: AddPurchaseBill },
  { path: '/purchase-bills/view', name: 'View Purchase Bill', element: ViewPurchaseBill },
  { path: '/batch-stock-out', name: 'Batch Stock Out', element: BatchStockOut },
  { path: '/stock-transfers', name: 'Stock Transfers', element: StockTransfers },
];

export const ROUTE_ALIASES = [
  { path: '/orders/view/:id', permissionPath: '/orders/view', element: ViewOrder },
  { path: '/section/view/:id', permissionPath: '/section/view', element: ViewSection },
  { path: '/vendors/view/:id', permissionPath: '/vendors/view', element: ViewVendor },
  { path: '/purchase-bills/view/:id', permissionPath: '/purchase-bills/view', element: ViewPurchaseBill },
  { path: '/purchase-bills/edit/:id', permissionPath: '/purchase-bills/add', element: AddPurchaseBill },
];
