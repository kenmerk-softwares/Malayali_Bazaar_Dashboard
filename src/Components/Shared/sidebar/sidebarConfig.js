/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Layers,
  Image,
  Users,
  FileText,
  Settings,
  FileBarChart,
  TrendingUp,
  Truck,
  ShieldCheck,
  FileCheck,
  UserCheck,
  Sliders,
  PlusCircle,
  Boxes,
  Tag,
  Award,
  Gift,
  BadgePercent,
  Building2,
  ReceiptText,
  PackageX,
  CreditCard,
  ArrowLeftRight,
  Wallet,
  Coins,
  Upload,
} from "lucide-react";

/**
 * Default sidebar behavior & appearance configuration.
 * User-level overrides are persisted in localStorage under `SIDEBAR_STORAGE_KEY`.
 */
export const SIDEBAR_STORAGE_KEY = "mb_sidebar_preferences_v1";

export const DEFAULT_SIDEBAR_CONFIG = {
  /** Keep sidebar pinned open on desktop (pushes main content) */
  pinned: false,
  /** Show a slim icon-only rail (w-16) on desktop when unpinned & closed */
  collapsedRail: false,
  /** Open sidebar when mouse pointer hits the left edge of the screen (desktop) */
  openOnEdgeHover: true,
  /** Close unpinned sidebar automatically when navigating to a route */
  closeOnNavigate: true,
  /** Auto-expand parent submenu containing the active route */
  autoExpandActiveMenu: true,
  /** Only keep one submenu expanded at a time */
  accordionMode: false,
  /** Show quick filter search input inside sidebar */
  showSearch: true,
  /** Show uppercase section headings (Main, Management, System) */
  showSectionTitles: true,
  /** Compact vertical padding for menu items */
  dense: false,
  /** Sidebar color theme: 'light' | 'dark' */
  theme: "light",
  /** Starred/favorite route paths pinned to top of sidebar */
  favorites: [],
  /** Sidebar width preset: 'compact' | 'default' | 'wide' */
  width: "default",
  /** Delay (ms) before opening on left-edge hover (prevents accidental triggers) */
  hoverOpenDelayMs: 120,
  /** Delay (ms) before closing after mouse leaves unpinned sidebar */
  hoverCloseDelayMs: 260,
  /** Width (px) of the left-edge hover zone */
  edgeTriggerWidthPx: 18,
  /** Enable Cmd/Ctrl + B keyboard shortcut to toggle sidebar */
  enableKeyboardShortcut: true,
};

export const SIDEBAR_WIDTH_OPTIONS = {
  compact: {
    label: "Compact",
    asideClass: "w-64",
    mainMarginClass: "lg:ml-64",
    headerLeftClass: "lg:w-[230px]",
  },
  default: {
    label: "Default",
    asideClass: "w-72",
    mainMarginClass: "lg:ml-72",
    headerLeftClass: "lg:w-[260px]",
  },
  wide: {
    label: "Wide",
    asideClass: "w-80",
    mainMarginClass: "lg:ml-80",
    headerLeftClass: "lg:w-[290px]",
  },
};

export const MENU_ITEMS = [
  {
    title: "Main",
    items: [
      {
        name: "Dashboard",
        path: "/dashboard",
        icon: LayoutDashboard,
      },
      {
        name: "All Orders",
        path: "/orders",
        icon: ShoppingCart,
      },
      {
        name: "Pending Payments",
        path: "/pending-payments",
        icon: CreditCard,
      },
      {
        name: "Wallet Transactions",
        path: "/wallet-transactions",
        icon: Coins,
      },
    ],
  },
  {
    title: "Management",
    items: [
      {
        name: "Product",
        path: "/products",
        icon: Package,
        subItems: [
          {
            name: "View Products",
            path: "/products",
            icon: Boxes,
          },
          {
            name: "Add Products",
            path: "/products/add",
            icon: PlusCircle,
          },
          {
            name: "Stock Management",
            path: "/products/stock",
            icon: Layers,
          },
          {
            name: "Price Management",
            path: "/products/price-management",
            icon: BadgePercent,
          },
          {
            name: "Categories",
            path: "/products/category",
            icon: Tag,
          },
          {
            name: "Brands",
            path: "/products/brand",
            icon: Award,
          },
          {
            name: "Schemes",
            path: "/product/scheme",
            icon: Gift,
          },
          {
            name: "Bulk Upload",
            path: "/products/bulk-upload",
            icon: Upload,
          },
        ],
      },
      {
        name: "Promocode",
        path: "/promocode",
        icon: Layers,
      },
      {
        name: "Section Management",
        path: "/section",
        icon: Layers,
      },
      {
        name: "Banner",
        path: "/banner",
        icon: Image,
      },
      {
        name: "Users",
        path: "/users",
        icon: Users,
      },
      {
        name: "Customer Ledger",
        path: "/customer-ledger",
        icon: Layers,
      },
      {
        name: "Vendors",
        path: "/vendors",
        icon: Building2,
      },
      {
        name: "Purchase Bills",
        path: "/purchase-bills",
        icon: ReceiptText,
      },
      {
        name: "Batch Stock Out",
        path: "/batch-stock-out",
        icon: PackageX,
      },
      {
        name: "Stock Transfers",
        path: "/stock-transfers",
        icon: ArrowLeftRight,
      },
      {
        name: "Delivery Charges",
        path: "/delivery-charges",
        icon: Truck,
      },
      {
        name: "Website Management",
        icon: FileText,
        subItems: [
          {
            name: "Footer",
            path: "/footer",
            icon: Truck,
          },
          {
            name: "Privacy Policy",
            path: "/privacy",
            icon: ShieldCheck,
          },
          {
            name: "Term & Conditions",
            path: "/terms",
            icon: FileCheck,
          },
          {
            name: "Shipping Policy",
            path: "/shipping",
            icon: FileCheck,
          },
          {
            name: "Common Section",
            path: "/common-section",
            icon: FileCheck,
          },
        ],
      },
      {
        name: "Settings",
        icon: Settings,
        subItems: [
          {
            name: "Admin Users",
            path: "/admin/users",
            icon: UserCheck,
          },
          {
            name: "Admin Settings",
            path: "/admin/settings",
            icon: Sliders,
          },
          {
            name: "Company & App Info",
            path: "/admin/company-settings",
            icon: Building2,
          },
          {
            name: "Super Coins & Wallet",
            path: "/admin/wallet-settings",
            icon: Wallet,
          },
          {
            name: "Audit Logs",
            path: "/admin/logs",
            icon: FileText,
          },
        ],
      },
      {
        name: "Notifications",
        icon: Settings,
        subItems: [
          {
            name: "Notifications",
            path: "/notification",
            icon: UserCheck,
          },
          {
            name: "Notification Template",
            path: "/notification-templates",
            icon: Sliders,
          },
          {
            name: "Send Notification",
            path: "/send-notification",
            icon: Sliders,
          },
        ],
      },
    ],
  },
  {
    title: "System",
    items: [
      {
        name: "Reports",
        path: "/reports",
        icon: FileBarChart,
      },
      {
        name: "Analytics",
        path: "/analytics",
        icon: TrendingUp,
      },
    ],
  },
];

export const TOP_NAV_ITEMS = [
  {
    name: "All Orders",
    path: "/orders",
    icon: ShoppingCart,
  },
  {
    name: "Pending Payments",
    path: "/pending-payments",
    icon: CreditCard,
  },
  {
    name: "Products",
    path: "/products",
    icon: Package,
    subItems: [
      {
        name: "View Products",
        path: "/products",
        icon: Boxes,
      },
      {
        name: "Add Products",
        path: "/products/add",
        icon: PlusCircle,
      },
      {
        name: "Stock Management",
        path: "/products/stock",
        icon: Layers,
      },
      {
        name: "Categories",
        path: "/products/category",
        icon: Tag,
      },
      {
        name: "Brands",
        path: "/products/brand",
        icon: Award,
      },
      {
        name: "Schemes",
        path: "/product/scheme",
        icon: Gift,
      },
      {
        name: "Bulk Upload",
        path: "/products/bulk-upload",
        icon: Upload,
      },
    ],
  },
  {
    name: "Users",
    path: "/users",
    icon: Users,
  },
  {
    name: "Reports",
    path: "/reports",
    icon: FileBarChart,
  },
  {
    name: "Analytics",
    path: "/analytics",
    icon: TrendingUp,
  },
];
