/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router-dom";
import { FaArrowLeft } from "react-icons/fa";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Info,
  LogOut,
  Menu,
  MoreHorizontal,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { TOPBAR_HEIGHT_OPTIONS } from "./topbarConfig";
import { useCompanyInfo } from "../hooks/CompanyInfoContext";

function ToggleRow({ label, description, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition hover:bg-slate-100/80">
      <div className="min-w-0">
        <p className="font-inter text-[12.5px] font-semibold text-gray-800">
          {label}
        </p>
        {description && (
          <p className="font-inter text-[11px] text-gray-500">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked ? "bg-primary" : "bg-gray-300"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? "translate-x-4" : "translate-x-1"
          }`}
        />
      </button>
    </label>
  );
}

function findBreadcrumbs(menuItems, currentPath) {
  for (const section of menuItems || []) {
    for (const item of section.items || []) {
      if (item.path === currentPath) {
        return [section.title, item.name];
      }
      if (item.subItems?.length) {
        const sub = item.subItems.find((s) => s.path === currentPath);
        if (sub) {
          return [section.title, item.name, sub.name];
        }
      }
    }
  }
  return [];
}

function TopBar({
  menuItems,
  topNavItems,
  currentPath,
  isParentActive,
  sidebarState,
  topBarState,
  adminUser,
  unreadCount,
  recentNotifications = [],
  onBack,
  onOpenCommandPalette,
  onOpenAbout,
  onViewAllNotifications,
  onLogout,
  openTopDropdown,
  setOpenTopDropdown,
  profileMenuOpen,
  setProfileMenuOpen,
  settingsOpen,
  setSettingsOpen,
  notifOpen,
  setNotifOpen,
  topNavRef,
  profileRef,
  settingsRef,
  notifRef,
}) {
  const { appName, appInitials } = useCompanyInfo();
  const {
    prefs,
    isVisible,
    heightConfig,
    showTopBar,
    togglePin,
    updatePref,
    resetPrefs,
    handleEdgeMouseEnter,
    handleEdgeMouseLeave,
    handleTopBarMouseEnter,
    handleTopBarMouseLeave,
  } = topBarState;

  const isActive = (path) => Boolean(path && currentPath === path);
  const isPinnedLayout =
    sidebarState.isPinnedEffective && sidebarState.isOpen;

  const breadcrumbs = useMemo(
    () => (prefs.showBreadcrumbs ? findBreadcrumbs(menuItems, currentPath) : []),
    [currentPath, menuItems, prefs.showBreadcrumbs]
  );

  const [visibleNavCount, setVisibleNavCount] = useState(topNavItems.length);
  const backBtnMeasureRef = useRef(null);
  const moreBtnMeasureRef = useRef(null);
  const navMeasureRefs = useRef([]);

  const recalculateVisibleNav = useCallback(() => {
    const navEl = topNavRef.current;
    if (!navEl || !prefs.showNavLinks) {
      setVisibleNavCount(topNavItems.length);
      return;
    }

    const navWidth = navEl.clientWidth;
    if (navWidth <= 0) return;

    const gapPx = 4; // gap-1
    const backWidth =
      prefs.showBackButton && backBtnMeasureRef.current
        ? backBtnMeasureRef.current.offsetWidth + gapPx
        : 0;
    const moreWidth =
      (moreBtnMeasureRef.current
        ? moreBtnMeasureRef.current.offsetWidth
        : 88) + gapPx;

    const itemWidths = topNavItems.map(
      (_, idx) => navMeasureRefs.current[idx]?.offsetWidth || 0
    );

    const totalItemsWidth = itemWidths.reduce(
      (sum, w, idx) => sum + w + (idx > 0 ? gapPx : 0),
      0
    );

    const availableWidth = navWidth - backWidth - 8;
    if (totalItemsWidth <= availableWidth) {
      setVisibleNavCount((prev) =>
        prev === topNavItems.length ? prev : topNavItems.length
      );
      return;
    }

    const availableWithMore = availableWidth - moreWidth;
    let used = 0;
    let count = 0;
    for (let i = 0; i < itemWidths.length; i += 1) {
      const nextWidth = itemWidths[i] + (i > 0 ? gapPx : 0);
      if (used + nextWidth <= availableWithMore) {
        used += nextWidth;
        count += 1;
      } else {
        break;
      }
    }

    setVisibleNavCount((prev) => (prev === count ? prev : count));
  }, [prefs.showBackButton, prefs.showNavLinks, topNavItems, topNavRef]);

  useLayoutEffect(() => {
    recalculateVisibleNav();
    const navEl = topNavRef.current;
    if (!navEl || typeof ResizeObserver === "undefined") return undefined;

    const observer = new ResizeObserver(() => {
      recalculateVisibleNav();
    });
    observer.observe(navEl);
    return () => observer.disconnect();
  }, [recalculateVisibleNav, isPinnedLayout, sidebarState.widthConfig, topNavRef]);

  const visibleTopNavItems = useMemo(
    () => topNavItems.slice(0, visibleNavCount),
    [topNavItems, visibleNavCount]
  );
  const overflowTopNavItems = useMemo(
    () => topNavItems.slice(visibleNavCount),
    [topNavItems, visibleNavCount]
  );
  const hasOverflowNav = overflowTopNavItems.length > 0;
  const isOverflowActive = overflowTopNavItems.some((item) =>
    isParentActive(item)
  );

  return (
    <>
      {/* =====================================================
          TOP-EDGE HOVER TRIGGER & PULL TAB (WHEN UNPINNED & HIDDEN)
      ====================================================== */}
      {!prefs.pinned && !isVisible && (
        <div
          onMouseEnter={prefs.openOnEdgeHover ? handleEdgeMouseEnter : undefined}
          onMouseLeave={prefs.openOnEdgeHover ? handleEdgeMouseLeave : undefined}
          style={{ height: `${prefs.edgeTriggerHeightPx}px` }}
          className="fixed left-0 right-0 top-0 z-[55] flex justify-center"
        >
          <button
            type="button"
            onClick={showTopBar}
            title="Show top bar (Alt + T)"
            aria-label="Show top bar"
            className="flex h-6 items-center gap-1 rounded-b-lg border border-t-0 border-slate-200 bg-white/95 px-3 text-[11px] font-semibold text-secondary shadow-sm backdrop-blur transition hover:bg-primary hover:text-white"
          >
            <ChevronDown size={13} />
            <span>Menu</span>
          </button>
        </div>
      )}

      {/* =====================================================
          TOP APP BAR
      ====================================================== */}
      <header
        onMouseEnter={handleTopBarMouseEnter}
        onMouseLeave={handleTopBarMouseLeave}
        className={`fixed left-0 right-0 top-0 z-50 bg-white shadow-sm transition-transform duration-300 ease-in-out ${
          isVisible ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div
          className={`mx-auto flex items-center px-4 sm:px-6 lg:px-8 ${heightConfig.heightClass}`}
        >
          {/* LEFT SIDE */}
          <div
            className={`flex shrink-0 items-center gap-2 overflow-hidden transition-all duration-300 ease-in-out ${
              isPinnedLayout
                ? `${sidebarState.widthConfig.headerLeftClass} me-0`
                : "lg:w-[200px] me-4"
            }`}
          >
            <div className="flex flex-shrink-0 items-center">
              <NavLink to="/dashboard" className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-xs font-extrabold tracking-tight text-white shadow-sm">
                  {appInitials}
                </div>
                <span className="hidden truncate font-jakarta text-[17px] font-bold tracking-tight text-gray-900 sm:block">
                  {appName}
                </span>
              </NavLink>
            </div>

            <button
              type="button"
              onClick={sidebarState.toggleSidebar}
              title={sidebarState.isOpen ? "Close menu" : "Open menu"}
              aria-label={sidebarState.isOpen ? "Close menu" : "Open menu"}
              aria-expanded={sidebarState.isOpen}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition-all duration-200 hover:bg-tertiary/10 hover:text-gray-900"
            >
              <Menu size={22} />
            </button>
          </div>

          {/* TOP NAVIGATION */}
          <nav
            ref={topNavRef}
            className={`relative hidden min-w-0 flex-1 items-center gap-1 transition-all duration-300 ease-in-out lg:flex ${
              isPinnedLayout ? "ms-4 lg:ms-6" : "ms-4"
            }`}
          >
            {/* Hidden measurement strip so overflow calculation stays accurate */}
            <div
              aria-hidden="true"
              className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-1"
            >
              {prefs.showBackButton && (
                <span
                  ref={backBtnMeasureRef}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-medium"
                >
                  <FaArrowLeft size={13} />
                  <span>Back</span>
                </span>
              )}
              {prefs.showNavLinks &&
                topNavItems.map((item, idx) => (
                  <span
                    key={`measure-${item.name}`}
                    ref={(el) => {
                      navMeasureRefs.current[idx] = el;
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-inter text-[14px] font-semibold"
                  >
                    {item.icon && <item.icon size={17} className="shrink-0" />}
                    <span>{item.name}</span>
                    {item.subItems?.length > 0 && <ChevronDown size={15} />}
                  </span>
                ))}
              <span
                ref={moreBtnMeasureRef}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-inter text-[14px] font-semibold"
              >
                <MoreHorizontal size={17} />
                <span>More</span>
                <ChevronDown size={15} />
              </span>
            </div>

            {prefs.showBackButton && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                title="Go back"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-300"
              >
                <FaArrowLeft size={13} />
                <span>Back</span>
              </button>
            )}

            {prefs.showNavLinks &&
              visibleTopNavItems.map((item) => {
                const hasSubItems = item.subItems && item.subItems.length > 0;
                const active = isParentActive(item);

                if (hasSubItems) {
                  const dropdownOpen = openTopDropdown === item.name;
                  return (
                    <div key={item.name} className="group relative shrink-0">
                      <button
                        type="button"
                        aria-expanded={dropdownOpen}
                        aria-haspopup="true"
                        onClick={() =>
                          setOpenTopDropdown((prev) =>
                            prev === item.name ? null : item.name
                          )
                        }
                        className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-inter text-[14px] font-semibold transition-all duration-200 ${
                          active || dropdownOpen
                            ? "bg-tertiary/20 text-gray-900"
                            : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                        }`}
                      >
                        {item.icon && (
                          <item.icon size={17} className="shrink-0" />
                        )}
                        <span>{item.name}</span>
                        <ChevronDown
                          size={15}
                          className={`transition-transform duration-200 ${
                            dropdownOpen
                              ? "rotate-180"
                              : "group-hover:rotate-180"
                          }`}
                        />
                      </button>

                      <div className="absolute left-0 top-full h-2 w-full" />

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
                              `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[13.5px] transition-all duration-200 ${
                                navActive
                                  ? "bg-tertiary/20 font-bold text-gray-900"
                                  : "font-semibold text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                              }`
                            }
                          >
                            {subItem.icon ? (
                              <subItem.icon
                                size={14}
                                className={`shrink-0 ${
                                  isActive(subItem.path)
                                    ? "text-primary"
                                    : "text-secondary/70"
                                }`}
                              />
                            ) : (
                              <span
                                className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
                                  isActive(subItem.path)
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

                return (
                  <NavLink
                    key={item.name}
                    to={item.path}
                    className={({ isActive: navActive }) =>
                      `flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-inter text-[14px] font-semibold transition-all duration-200 ${
                        navActive
                          ? "bg-tertiary/20 text-gray-900"
                          : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                      }`
                    }
                  >
                    {item.icon && <item.icon size={17} className="shrink-0" />}
                    <span>{item.name}</span>
                  </NavLink>
                );
              })}

            {prefs.showNavLinks && hasOverflowNav && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={openTopDropdown === "__more__"}
                  aria-haspopup="true"
                  onClick={() =>
                    setOpenTopDropdown((prev) =>
                      prev === "__more__" ? null : "__more__"
                    )
                  }
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-inter text-[14px] font-semibold transition-all duration-200 ${
                    isOverflowActive || openTopDropdown === "__more__"
                      ? "bg-tertiary/20 text-gray-900"
                      : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                  }`}
                >
                  <MoreHorizontal size={17} className="shrink-0" />
                  <span>More</span>
                  <ChevronDown
                    size={15}
                    className={`transition-transform duration-200 ${
                      openTopDropdown === "__more__" ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {openTopDropdown === "__more__" && (
                  <div className="absolute left-0 top-[calc(100%+8px)] z-50 max-h-[70vh] w-60 overflow-y-auto rounded-xl border border-slate-100 bg-white p-1.5 shadow-xl">
                    {overflowTopNavItems.map((item) => {
                      const hasSubItems =
                        item.subItems && item.subItems.length > 0;
                      if (hasSubItems) {
                        return (
                          <div key={item.name} className="py-1">
                            <div className="flex items-center gap-2 px-3 py-1.5 font-inter text-[12px] font-bold uppercase tracking-wider text-secondary/70">
                              {item.icon && (
                                <item.icon size={14} className="shrink-0" />
                              )}
                              <span>{item.name}</span>
                            </div>
                            <div className="space-y-0.5 pl-2">
                              {item.subItems.map((subItem) => (
                                <NavLink
                                  key={subItem.name}
                                  to={subItem.path}
                                  className={({ isActive: navActive }) =>
                                    `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[13.5px] transition-all duration-200 ${
                                      navActive
                                        ? "bg-tertiary/20 font-bold text-gray-900"
                                        : "font-semibold text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                                    }`
                                  }
                                >
                                  {subItem.icon ? (
                                    <subItem.icon
                                      size={14}
                                      className={`shrink-0 ${
                                        isActive(subItem.path)
                                          ? "text-primary"
                                          : "text-secondary/70"
                                      }`}
                                    />
                                  ) : (
                                    <span
                                      className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
                                        isActive(subItem.path)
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

                      return (
                        <NavLink
                          key={item.name}
                          to={item.path}
                          className={({ isActive: navActive }) =>
                            `flex items-center gap-2.5 rounded-lg px-3 py-2 font-inter text-[13.5px] transition-all duration-200 ${
                              navActive
                                ? "bg-tertiary/20 font-bold text-gray-900"
                                : "font-semibold text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                            }`
                          }
                        >
                          {item.icon && (
                            <item.icon
                              size={15}
                              className={`shrink-0 ${
                                isActive(item.path)
                                  ? "text-primary"
                                  : "text-secondary/70"
                              }`}
                            />
                          )}
                          <span>{item.name}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {breadcrumbs.length > 0 && !hasOverflowNav && (
              <div className="ml-2 hidden min-w-0 items-center gap-1 truncate rounded-lg bg-slate-50 px-2.5 py-1 text-[12px] text-gray-500 xl:flex">
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb}>
                    {idx > 0 && (
                      <ChevronRight
                        size={12}
                        className="shrink-0 text-gray-400"
                      />
                    )}
                    <span
                      className={
                        idx === breadcrumbs.length - 1
                          ? "font-semibold text-gray-800"
                          : ""
                      }
                    >
                      {crumb}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </nav>

          {/* RIGHT SIDE */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
            {/* Quick Jump Command Search */}
            {prefs.showCommandSearch && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Quick jump (Cmd/Ctrl + K)"
                aria-label="Quick jump"
                className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 text-[12px] font-medium text-gray-500 transition hover:border-tertiary/50 hover:bg-white hover:text-gray-900"
              >
                <Search size={14} className="text-secondary/70" />
                <span className="hidden sm:inline">Quick jump</span>
                <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-gray-400 md:inline">
                  ⌘K
                </kbd>
              </button>
            )}

            {/* Pin / Unpin Top Bar */}
            <button
              type="button"
              onClick={togglePin}
              title={prefs.pinned ? "Unpin top bar" : "Pin top bar"}
              aria-label={prefs.pinned ? "Unpin top bar" : "Pin top bar"}
              aria-pressed={prefs.pinned}
              className={`hidden h-9 w-9 items-center justify-center rounded-lg transition sm:flex ${
                prefs.pinned
                  ? "bg-primary/10 text-primary hover:bg-primary/20"
                  : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
              }`}
            >
              {prefs.pinned ? <Pin size={16} /> : <PinOff size={16} />}
            </button>

            {/* Customize Top Bar */}
            <div ref={settingsRef} className="relative">
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                title="Customize top bar"
                aria-label="Customize top bar"
                aria-expanded={settingsOpen}
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${
                  settingsOpen
                    ? "bg-tertiary/20 text-gray-900"
                    : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                }`}
              >
                <SlidersHorizontal size={16} />
              </button>

              {settingsOpen && (
                <div className="absolute right-0 top-[calc(100%+10px)] z-50 max-h-[75vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                  <div className="mb-2 flex items-center justify-between px-2">
                    <span className="font-inter text-[11px] font-bold uppercase tracking-wider text-secondary/70">
                      Top Bar Settings
                    </span>
                    <button
                      type="button"
                      onClick={resetPrefs}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-inter text-[11px] font-semibold text-secondary hover:bg-tertiary/15 hover:text-gray-900"
                      title="Reset top bar preferences"
                    >
                      <RotateCcw size={11} />
                      <span>Reset</span>
                    </button>
                  </div>

                  <div className="space-y-1">
                    <ToggleRow
                      label="Pin top bar"
                      description="Keep bar visible at top"
                      checked={prefs.pinned}
                      onChange={(val) => updatePref("pinned", val)}
                    />
                    <ToggleRow
                      label="Open on edge hover"
                      description="Hover top edge to show/hide"
                      checked={prefs.openOnEdgeHover}
                      onChange={(val) => updatePref("openOnEdgeHover", val)}
                    />
                    <ToggleRow
                      label="Show Back button"
                      checked={prefs.showBackButton}
                      onChange={(val) => updatePref("showBackButton", val)}
                    />
                    <ToggleRow
                      label="Show quick nav links"
                      checked={prefs.showNavLinks}
                      onChange={(val) => updatePref("showNavLinks", val)}
                    />
                    <ToggleRow
                      label="Show breadcrumbs"
                      checked={prefs.showBreadcrumbs}
                      onChange={(val) => updatePref("showBreadcrumbs", val)}
                    />
                    <ToggleRow
                      label="Show quick jump (⌘K)"
                      checked={prefs.showCommandSearch}
                      onChange={(val) => updatePref("showCommandSearch", val)}
                    />
                    <ToggleRow
                      label="Show notifications"
                      checked={prefs.showNotifications}
                      onChange={(val) => updatePref("showNotifications", val)}
                    />
                  </div>

                  <div className="mt-2.5 px-2">
                    <p className="mb-1.5 font-inter text-[11.5px] font-semibold text-gray-700">
                      Top Bar Height
                    </p>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1">
                      {Object.entries(TOPBAR_HEIGHT_OPTIONS).map(
                        ([key, opt]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => updatePref("height", key)}
                            className={`rounded-md py-1 font-inter text-[11.5px] font-semibold transition ${
                              prefs.height === key
                                ? "bg-white text-gray-900 shadow-sm"
                                : "text-gray-600 hover:text-gray-900"
                            }`}
                          >
                            {opt.label}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="mt-3 space-y-2 px-2">
                    <div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-gray-600">Hover open delay</span>
                        <span className="font-mono text-primary">
                          {prefs.hoverOpenDelayMs}ms
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={500}
                        step={20}
                        value={prefs.hoverOpenDelayMs}
                        onChange={(e) =>
                          updatePref("hoverOpenDelayMs", Number(e.target.value))
                        }
                        className="mt-1 h-1.5 w-full cursor-pointer accent-primary"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-gray-600">Hover close delay</span>
                        <span className="font-mono text-primary">
                          {prefs.hoverCloseDelayMs}ms
                        </span>
                      </div>
                      <input
                        type="range"
                        min={100}
                        max={800}
                        step={20}
                        value={prefs.hoverCloseDelayMs}
                        onChange={(e) =>
                          updatePref(
                            "hoverCloseDelayMs",
                            Number(e.target.value)
                          )
                        }
                        className="mt-1 h-1.5 w-full cursor-pointer accent-primary"
                      />
                    </div>
                  </div>

                  {prefs.enableKeyboardShortcut && (
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 px-2 pt-2 text-[11px] text-gray-400">
                      <span>Toggle shortcut</span>
                      <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-gray-500">
                        Alt + T
                      </kbd>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Notification Preview Dropdown */}
            {prefs.showNotifications && (
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  title={
                    unreadCount > 0
                      ? `${unreadCount} unread notifications`
                      : "Notifications"
                  }
                  aria-label={
                    unreadCount > 0
                      ? `${unreadCount} unread notifications`
                      : "Notifications"
                  }
                  aria-expanded={notifOpen}
                  className="relative flex h-10 w-10 items-center justify-center rounded-lg text-secondary transition hover:bg-tertiary/10 hover:text-gray-900"
                >
                  <Bell size={20} />
                  {unreadCount > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-[calc(100%+10px)] z-50 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                      <span className="font-inter text-[12px] font-bold uppercase tracking-wider text-gray-700">
                        Notifications
                      </span>
                      {unreadCount > 0 && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600">
                          {unreadCount} unread
                        </span>
                      )}
                    </div>

                    <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
                      {recentNotifications.length > 0 ? (
                        recentNotifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onViewAllNotifications();
                            }}
                            className="flex w-full flex-col gap-0.5 px-3.5 py-2.5 text-left transition hover:bg-slate-50"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-inter text-[12.5px] font-semibold text-gray-900">
                                {n.title || "Notification"}
                              </span>
                              {n.isUnread && (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                              )}
                            </div>
                            {n.message && (
                              <p className="line-clamp-2 font-inter text-[11.5px] text-gray-500">
                                {n.message}
                              </p>
                            )}
                          </button>
                        ))
                      ) : (
                        <p className="px-4 py-6 text-center font-inter text-[12.5px] text-gray-400">
                          No recent notifications
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onViewAllNotifications();
                      }}
                      className="w-full border-t border-slate-100 bg-slate-50 py-2 text-center font-inter text-[12px] font-semibold text-primary transition hover:bg-slate-100"
                    >
                      View all notifications
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* PROFILE */}
            <div ref={profileRef} className="group relative">
              <button
                type="button"
                aria-expanded={profileMenuOpen}
                aria-haspopup="true"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-tertiary/10"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-tertiary/30 text-sm font-semibold text-gray-900">
                  {adminUser?.name
                    ? adminUser.name.charAt(0).toUpperCase()
                    : "A"}
                </div>

                <div className="hidden text-left xl:block">
                  <p className="font-inter text-[13px] font-semibold text-gray-900">
                    {adminUser?.name || "Admin"}
                  </p>
                  <p className="font-inter text-[11px] text-gray-500">
                    {adminUser?.role || "Administrator"}
                  </p>
                </div>

                <ChevronDown
                  size={16}
                  className={`text-tertiary transition-transform duration-200 ${
                    profileMenuOpen ? "rotate-180" : "group-hover:rotate-180"
                  }`}
                />
              </button>

              <div className="absolute right-0 top-full h-2 w-56" />

              <div
                className={`absolute right-0 top-[calc(100%+8px)] z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl transition-all duration-200 ${
                  profileMenuOpen
                    ? "visible translate-y-0 opacity-100"
                    : "invisible translate-y-1 opacity-0 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100"
                }`}
              >
                {onOpenAbout && (
                  <button
                    type="button"
                    onClick={onOpenAbout}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 font-inter text-[13px] font-medium text-gray-700 transition hover:bg-slate-100 hover:text-gray-900"
                  >
                    <Info size={18} />
                    <span>About</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 font-inter text-[13px] font-medium text-red-500 transition hover:bg-red-50 hover:text-red-600"
                >
                  <LogOut size={18} />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}

export default TopBar;
