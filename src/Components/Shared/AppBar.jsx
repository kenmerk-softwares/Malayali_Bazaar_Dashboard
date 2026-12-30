/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { collection, limit, onSnapshot, query } from "firebase/firestore";
import { db } from "../Config/Firebase";
import { useUser } from "./hooks/UserContext";
import Sidebar from "./sidebar/Sidebar";
import { MENU_ITEMS, TOP_NAV_ITEMS } from "./sidebar/sidebarConfig";
import { useSidebarState } from "./sidebar/useSidebarState";
import TopBar from "./topbar/TopBar";
import { useTopBarState } from "./topbar/useTopBarState";
import CommandPaletteModal from "./topbar/CommandPaletteModal";
import AboutModal from "./ui/AboutModal";
import { LEGAL_INFO } from "./constants/legal";

function filterNavItems(items, hasPermission) {
  return items
    .map((item) => {
      if (item.subItems && item.subItems.length > 0) {
        const allowedSubItems = item.subItems.filter((subItem) =>
          hasPermission(subItem.path)
        );
        if (allowedSubItems.length > 0) {
          return { ...item, subItems: allowedSubItems };
        }
        if (item.path && hasPermission(item.path)) {
          return { ...item, subItems: [] };
        }
        return null;
      }
      return hasPermission(item.path) ? item : null;
    })
    .filter(Boolean);
}

function AppBar({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { adminUser, logout, hasPermission } = useUser();

  const [openTopDropdown, setOpenTopDropdown] = useState(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [topSettingsOpen, setTopSettingsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [recentNotifications, setRecentNotifications] = useState([]);

  const topNavRef = useRef(null);
  const profileRef = useRef(null);
  const topSettingsRef = useRef(null);
  const notifRef = useRef(null);

  useEffect(() => {
    setOpenTopDropdown(null);
    setProfileMenuOpen(false);
    setTopSettingsOpen(false);
    setNotifOpen(false);
    setCommandOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (topNavRef.current && !topNavRef.current.contains(event.target)) {
        setOpenTopDropdown(null);
      }
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
      if (
        topSettingsRef.current &&
        !topSettingsRef.current.contains(event.target)
      ) {
        setTopSettingsOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setOpenTopDropdown(null);
        setProfileMenuOpen(false);
        setTopSettingsOpen(false);
        setNotifOpen(false);
        setCommandOpen(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((prev) => !prev);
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
      setRecentNotifications([]);
      return undefined;
    }
    const q = query(collection(db, "admin_notification"), limit(25));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        let count = 0;
        const recent = [];
        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data() || {};
          const isUnread = data.status === "Unread" || data.read === false;
          if (isUnread) count += 1;
          if (recent.length < 6) {
            recent.push({
              id: docSnap.id,
              title: data.title || data.type || "Notification",
              message: data.message || data.body || "",
              isUnread,
            });
          }
        });
        setUnreadCount(count);
        setRecentNotifications(recent);
      },
      () => {
        setUnreadCount(0);
        setRecentNotifications([]);
      }
    );
    return () => unsubscribe();
  }, [adminUser]);

  const filteredMenuItems = useMemo(() => {
    return MENU_ITEMS.map((section) => ({
      ...section,
      items: filterNavItems(section.items, hasPermission),
    })).filter((section) => section.items.length > 0);
  }, [hasPermission]);

  const filteredTopNavItems = useMemo(
    () => filterNavItems(TOP_NAV_ITEMS, hasPermission),
    [hasPermission]
  );

  const sidebarState = useSidebarState({
    pathname: location.pathname,
    menuItems: filteredMenuItems,
  });

  const topBarState = useTopBarState({
    hasActivePopover: Boolean(
      openTopDropdown || profileMenuOpen || topSettingsOpen || notifOpen
    ),
  });

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/dashboard");
    }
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
      sidebarState.closeSidebar();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  const isPinnedLayout =
    sidebarState.isPinnedEffective && sidebarState.isOpen;

  let mainLeftMargin = "ml-0";
  if (isPinnedLayout) {
    mainLeftMargin = sidebarState.widthConfig.mainMarginClass;
  } else if (sidebarState.isRailActive) {
    mainLeftMargin = "lg:ml-16";
  }

  const mainTopPadding = topBarState.prefs.pinned
    ? topBarState.heightConfig.mainPaddingClass
    : "pt-0";

  return (
    <>
      <TopBar
        menuItems={filteredMenuItems}
        topNavItems={filteredTopNavItems}
        currentPath={location.pathname}
        isParentActive={isParentActive}
        sidebarState={sidebarState}
        topBarState={topBarState}
        adminUser={adminUser}
        unreadCount={unreadCount}
        recentNotifications={recentNotifications}
        onBack={handleBack}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenAbout={() => {
          setProfileMenuOpen(false);
          setAboutOpen(true);
        }}
        onViewAllNotifications={() => navigate("/notification")}
        onLogout={handleLogout}
        openTopDropdown={openTopDropdown}
        setOpenTopDropdown={setOpenTopDropdown}
        profileMenuOpen={profileMenuOpen}
        setProfileMenuOpen={setProfileMenuOpen}
        settingsOpen={topSettingsOpen}
        setSettingsOpen={setTopSettingsOpen}
        notifOpen={notifOpen}
        setNotifOpen={setNotifOpen}
        topNavRef={topNavRef}
        profileRef={profileRef}
        settingsRef={topSettingsRef}
        notifRef={notifRef}
      />

      <Sidebar
        menuItems={filteredMenuItems}
        currentPath={location.pathname}
        isParentActive={isParentActive}
        sidebarState={sidebarState}
        unreadCount={unreadCount}
      />

      <CommandPaletteModal
        isOpen={commandOpen}
        onClose={() => setCommandOpen(false)}
        menuItems={filteredMenuItems}
      />

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
      />

      <main
        className={`flex min-h-screen flex-col bg-white transition-all duration-300 ease-in-out ${mainLeftMargin} ${mainTopPadding}`}
      >
        <div className="flex-1">{children}</div>
        <footer className="border-t border-slate-200/80 bg-slate-50/70 px-6 py-4 text-center text-xs text-slate-500">
          <p className="font-medium text-slate-600">{LEGAL_INFO.copyright}</p>
          <p className="mt-0.5 text-slate-500">{LEGAL_INFO.ownershipLine}</p>
        </footer>
      </main>
    </>
  );
}

export default AppBar;
