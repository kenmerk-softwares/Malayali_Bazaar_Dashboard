import React, { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { collection, limit, onSnapshot, query } from "firebase/firestore";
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
} from "lucide-react";
import { db } from "../Config/Firebase";
import { useUser } from "./hooks/UserContext";
import { FaArrowLeft } from "react-icons/fa";

const MENU_ITEMS = [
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

const TOP_NAV_ITEMS = [
  {
    name: "All Orders",
    path: "/orders",
    icon: ShoppingCart,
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

function AppBar({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { adminUser, logout, hasPermission } = useUser();

  const [expandedMenus, setExpandedMenus] = useState({});
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openTopDropdown, setOpenTopDropdown] = useState(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const topNavRef = useRef(null);
  const profileRef = useRef(null);

  useEffect(() => {
    setOpenTopDropdown(null);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (topNavRef.current && !topNavRef.current.contains(event.target)) {
        setOpenTopDropdown(null);
      }
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenTopDropdown(null);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!adminUser) {
      setUnreadCount(0);
      return undefined;
    }
    const q = query(collection(db, "admin_notification"), limit(25));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const count = snapshot.docs.reduce((acc, docSnap) => {
          const data = docSnap.data() || {};
          const isUnread = data.status === "Unread" || data.read === false;
          return acc + (isUnread ? 1 : 0);
        }, 0);
        setUnreadCount(count);
      },
      () => setUnreadCount(0)
    );
    return () => unsubscribe();
  }, [adminUser]);


  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/dashboard");
    }
  };
  const toggleSubMenu = (menuName) => {
    setExpandedMenus((prev) => ({
      ...prev,
      [menuName]: !prev[menuName],
    }));
  };

  const closeSidebar = () => {
    setSidebarOpen(false);
    setExpandedMenus({});
  };

  const isActive = (path) => {
    if (!path) return false;
    return location.pathname === path;
  };

  const isParentActive = (item) => {
    if (item.path && location.pathname === item.path) {
      return true;
    }

    if (item.subItems) {
      return item.subItems.some(
        (subItem) => location.pathname === subItem.path
      );
    }

    return false;
  };

  const handleLogout = async () => {
    try {
      if (logout) {
        await logout();
      }
      closeSidebar();
      navigate('/', { replace: true });
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  // Filter sidebar navigation items based on admin permissions
  const filteredMenuItems = useMemo(() => {
    return MENU_ITEMS
      .map((section) => {
        const filteredItems = section.items
          .map((item) => {
            if (item.subItems && item.subItems.length > 0) {
              const allowedSubItems = item.subItems.filter((subItem) =>
                hasPermission(subItem.path)
              );
              if (allowedSubItems.length > 0) {
                return {
                  ...item,
                  subItems: allowedSubItems,
                };
              }
              if (item.path && hasPermission(item.path)) {
                return {
                  ...item,
                  subItems: [],
                };
              }
              return null;
            }

            return hasPermission(item.path) ? item : null;
          })
          .filter(Boolean);

        return {
          ...section,
          items: filteredItems,
        };
      })
      .filter((section) => section.items.length > 0);
  }, [hasPermission]);

  // Filter top navigation items based on admin permissions
  const filteredTopNavItems = useMemo(() => {
    return TOP_NAV_ITEMS
      .map((item) => {
        if (item.subItems && item.subItems.length > 0) {
          const allowedSubItems = item.subItems.filter((subItem) =>
            hasPermission(subItem.path)
          );
          if (allowedSubItems.length > 0) {
            return {
              ...item,
              subItems: allowedSubItems,
            };
          }
          if (item.path && hasPermission(item.path)) {
            return {
              ...item,
              subItems: [],
            };
          }
          return null;
        }

        return hasPermission(item.path) ? item : null;
      })
      .filter(Boolean);
  }, [hasPermission]);
  return (
    <>
      {/* =====================================================
          TOP APP BAR
      ====================================================== */}
      <header className="fixed left-0 right-0 top-0 z-50 bg-white shadow-sm">

        <div className="mx-auto flex h-16 items-center px-4 sm:px-6 lg:px-8">

          {/* =================================================
              LEFT SIDE
          ================================================== */}
          <div className={`flex items-center gap-2 overflow-hidden transition-all duration-300 ease-in-out ${sidebarOpen ? "lg:w-[260px] me-0" : "lg:w-[200px] me-5"}`}>
            {/* Logo */}
            <div className="flex flex-shrink-0 items-center">
              <NavLink
                to="/dashboard"
                className="flex items-center gap-2.5"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-xs font-extrabold tracking-tight text-white shadow-sm">
                  MB
                </div>

                <span className="hidden truncate font-jakarta text-[17px] font-bold tracking-tight text-gray-900 sm:block">
                  Malayali Bazaar
                </span>
              </NavLink>
            </div>
            {/* Hamburger */}
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              title="Open menu"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition-all duration-200 hover:bg-tertiary/10 hover:text-gray-900"
            >
              <svg
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>
          </div>

          {/* =================================================
              TOP NAVIGATION
          ================================================== */}
          <nav
            ref={topNavRef}
            className={`hidden flex-1 items-center gap-1 lg:flex transition-all duration-300 ease-in-out ${sidebarOpen ? "ms-5 lg:ms-8" : "ms-5"}`}
          >
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              title="Go back"
              className={`inline-flex items-center justify-center gap-2
        rounded-lg border border-gray-200 bg-white px-3 py-2
        text-sm font-medium text-gray-700 shadow-sm
        transition hover:bg-gray-50 hover:text-gray-900
        focus:outline-none focus:ring-2 focus:ring-gray-300
        `}
            >
              <FaArrowLeft size={14} />
              <span>Back</span>
            </button>
            {filteredTopNavItems.map((item) => {
              const hasSubItems =
                item.subItems && item.subItems.length > 0;
              const active = isParentActive(item);
              if (hasSubItems) {
                const dropdownOpen = openTopDropdown === item.name;
                return (
                  <div
                    key={item.name}
                    className="group relative"
                  >

                    {/* Parent */}
                    <button
                      type="button"
                      aria-expanded={dropdownOpen}
                      aria-haspopup="true"
                      onClick={() =>
                        setOpenTopDropdown((prev) =>
                          prev === item.name ? null : item.name
                        )
                      }
                      className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 font-inter text-[15px] font-semibold transition-all duration-200 ${active || dropdownOpen
                        ? "bg-tertiary/20 text-gray-900"
                        : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                        }`}
                    >
                      {item.icon && <item.icon size={18} className="shrink-0" />}
                      <span>{item.name}</span>

                      <svg
                        className={`h-4 w-4 transition-transform duration-200 ${
                          dropdownOpen ? "rotate-180" : "group-hover:rotate-180"
                        }`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                    </button>

                    <div className="absolute left-0 top-full h-2 w-full" />

                    {/* Dropdown */}
                    <div
                      className={`absolute left-0 top-[calc(100%+8px)] z-50 w-56 overflow-hidden rounded-xl border border-slate-100 bg-white p-1.5 shadow-xl transition-all duration-200 ${
                        dropdownOpen
                          ? "visible translate-y-0 opacity-100"
                          : "invisible translate-y-1 opacity-0 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100"
                      }`}
                    >
                      {item.subItems.map((subItem) => (
                        <NavLink
                          key={subItem.name}
                          to={subItem.path}
                          className={({ isActive: navActive }) =>
                            `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[13.5px] transition-all duration-200 ${navActive
                              ? "bg-tertiary/20 font-bold text-gray-900"
                              : "font-semibold text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                            }`
                          }
                        >
                          {subItem.icon ? (
                            <subItem.icon size={14} className={`shrink-0 ${isActive(subItem.path) ? "text-primary" : "text-secondary/70"}`} />
                          ) : (
                            <span
                              className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${isActive(subItem.path)
                                ? "bg-primary"
                                : "bg-tertiary"
                                }`}
                            />
                          )}

                          <span>{subItem.name}</span>
                        </NavLink>
                      ))}
                    </div>
                  </div>
                );
              }

              /*
               * Normal top navigation item
               */
              return (
                <NavLink
                  key={item.name}
                  to={item.path}
                  className={({ isActive: navActive }) =>
                    `flex items-center gap-2 rounded-lg px-3 py-2 font-inter text-[16px] font-semibold transition-all duration-200 ${navActive
                      ? "bg-tertiary/20 text-gray-900"
                      : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                    }`
                  }
                >
                  {item.icon && <item.icon size={18} className="shrink-0" />}
                  <span>{item.name}</span>
                </NavLink>
              );
            })}
          </nav>

          {/* =================================================
              RIGHT SIDE
          ================================================== */}
          <div className="ml-auto flex items-center gap-2">

            {/* Notification */}
            <button
              type="button"
              onClick={() => navigate('/notification')}
              title={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
              aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
              className="relative flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition hover:bg-tertiary/10 hover:text-gray-900"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                />
              </svg>

              {unreadCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            {/* =================================================
              PROFILE
            ================================================== */}
            <div ref={profileRef} className="group relative">

              <button
                type="button"
                aria-expanded={profileMenuOpen}
                aria-haspopup="true"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-tertiary/10"
              >

                {/* Avatar */}
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-tertiary/30 text-sm font-semibold text-gray-900">
                  {adminUser?.name ? adminUser.name.charAt(0).toUpperCase() : "A"}
                </div>

                {/* User */}
                <div className="hidden text-left xl:block">
                  <p className="font-inter text-[13px] font-semibold text-gray-900">
                    {adminUser?.name || "Admin"}
                  </p>

                  <p className="font-inter text-[11px] text-gray-500">
                    {adminUser?.role || "Administrator"}
                  </p>
                </div>

                {/* Arrow */}
                <svg
                  className={`h-4 w-4 text-tertiary transition-transform duration-200 ${
                    profileMenuOpen ? "rotate-180" : "group-hover:rotate-180"
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </button>

              {/* Hover bridge */}
              <div className="absolute right-0 top-full h-2 w-56" />

              {/* Profile dropdown */}
              <div
                className={`absolute right-0 top-[calc(100%+8px)] z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl transition-all duration-200 ${
                  profileMenuOpen
                    ? "visible translate-y-0 opacity-100"
                    : "invisible translate-y-1 opacity-0 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100"
                }`}
              >
                {/* <NavLink
                  to="/profile"
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2 font-inter text-[13px] font-medium transition ${isActive
                      ? "bg-tertiary/10 text-gray-900"
                      : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                    }`
                  }
                >
                  <svg
                    className="h-5 w-5 text-tertiary"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.75 6.75a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z"
                    />

                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4.5 20.25a7.5 7.5 0 0115 0"
                    />
                  </svg>

                  <span>Profile</span>
                </NavLink> */}

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 font-inter text-[13px] font-medium text-red-500 transition hover:bg-red-50 hover:text-red-600"
                >
                  <svg
                    className="h-5 w-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6A2.25 2.25 0 005.25 5.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15"
                    />

                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M18 12H9m0 0l3-3m-3 3l3 3"
                    />
                  </svg>

                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>


      {/* =====================================================
          SIDEBAR OVERLAY (MOBILE ONLY)
      ====================================================== */}
      <div
        className={`fixed inset-0 z-[60] bg-black/30 lg:hidden transition-opacity duration-300 ${sidebarOpen
          ? "visible opacity-100"
          : "invisible opacity-0"
          }`}
        onClick={closeSidebar}
      />


      {/* =====================================================
          SIDEBAR
      ====================================================== */}
      <aside
        className={`fixed left-0 top-0 z-[70] h-screen w-72 bg-white shadow-2xl transition-transform duration-300 ease-in-out ${sidebarOpen
          ? "translate-x-0"
          : "-translate-x-full"
          }`}
      >

        {/* =================================================
            SIDEBAR HEADER
        ================================================== */}
        <div className="flex h-16 items-center justify-between px-4">

          <NavLink
            to="/dashboard"
            onClick={closeSidebar}
            className="flex items-center gap-2.5"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-xs font-extrabold tracking-tight text-white shadow-sm">
              MB
            </div>

            <span className="font-jakarta text-[17px] font-bold tracking-tight text-gray-900">
              Malayali Bazaar
            </span>
          </NavLink>

          {/* Close */}
          <button
            type="button"
            onClick={closeSidebar}
            title="Close menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-secondary transition hover:bg-tertiary/10 hover:text-gray-900"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>


        {/* =================================================
            SIDEBAR NAVIGATION
        ================================================== */}
        <nav className="h-[calc(100vh-4rem)] overflow-y-auto px-3 py-4">

          {filteredMenuItems.map((section) => (
            <div
              key={section.title}
              className="mb-5"
            >

              {/* Section title */}
              <p className="mb-2 px-3 font-inter text-[12px] font-bold uppercase tracking-wider text-secondary/60">
                {section.title}
              </p>

              <ul className="space-y-1">

                {section.items.map((item) => {
                  const hasSubItems =
                    item.subItems &&
                    item.subItems.length > 0;

                  const active = isParentActive(item);

                  const isExpanded =
                    expandedMenus[item.name];

                  /*
                   * ITEM WITH SUBMENU
                   */
                  if (hasSubItems) {
                    return (
                      <li key={item.name}>

                        <button
                          type="button"
                          onClick={() =>
                            toggleSubMenu(item.name)
                          }
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 font-inter text-[14px] font-semibold transition-all duration-200 ${active
                            ? "bg-tertiary/20 text-gray-900"
                            : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                            }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {item.icon && <item.icon size={19} className="shrink-0" />}
                            <span>{item.name}</span>
                          </div>

                          <svg
                            className={`h-4 w-4 transition-transform duration-200 ${isExpanded
                              ? "rotate-180"
                              : ""
                              }`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 9l-7 7-7-7"
                            />
                          </svg>
                        </button>

                        {/* Submenu */}
                        <div
                          className={`overflow-hidden transition-all duration-300 ${isExpanded
                            ? "mt-1 max-h-96 opacity-100"
                            : "max-h-0 opacity-0"
                            }`}
                        >
                          <div className="ml-3 space-y-1 pl-3">

                            {item.subItems.map(
                              (subItem) => (
                                <NavLink
                                  key={subItem.name}
                                  to={subItem.path}
                                  onClick={closeSidebar}
                                  className={({ isActive: subActive }) =>
                                    `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[13px] transition-all duration-200 ${subActive
                                      ? "bg-tertiary/20 font-bold text-gray-900"
                                      : "font-semibold text-secondary/80 hover:bg-tertiary/10 hover:text-gray-900"
                                    }`
                                  }
                                >
                                  {subItem.icon ? (
                                    <subItem.icon size={16} className={`shrink-0 ${isActive(subItem.path) ? "text-primary" : "text-secondary/70"}`} />
                                  ) : (
                                    <span
                                      className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${isActive(
                                        subItem.path
                                      )
                                        ? "bg-primary"
                                        : "bg-tertiary"
                                        }`}
                                    />
                                  )}

                                  <span>
                                    {subItem.name}
                                  </span>
                                </NavLink>
                              )
                            )}

                          </div>
                        </div>
                      </li>
                    );
                  }

                  /*
                   * NORMAL ITEM
                   */
                  return (
                    <li key={item.name}>

                      <NavLink
                        to={item.path}
                        onClick={closeSidebar}
                        className={({ isActive: navActive }) =>
                          `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[14px] font-semibold transition-all duration-200 ${navActive
                            ? "bg-tertiary/20 text-gray-900"
                            : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                          }`
                        }
                      >
                        {item.icon && <item.icon size={19} className="shrink-0" />}
                        <span>{item.name}</span>
                      </NavLink>

                    </li>
                  );
                })}

              </ul>
            </div>
          ))}

        </nav>
      </aside>

      {/* =====================================================
          MAIN CONTENT AREA
      ====================================================== */}
      <main
        className={`min-h-screen bg-white transition-all duration-300 ease-in-out ${sidebarOpen ? "lg:ml-72" : "ml-0"
          }`}
      >
        {children}
      </main>
    </>
  );
}

export default AppBar;

