/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  ChevronDown,
  ChevronRight,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { SIDEBAR_WIDTH_OPTIONS } from "./sidebarConfig";
import { useCompanyInfo } from "../hooks/CompanyInfoContext";

function ToggleRow({ label, description, checked, onChange, isDark }) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition ${
        isDark ? "hover:bg-slate-800" : "hover:bg-slate-100/80"
      }`}
    >
      <div className="min-w-0">
        <p
          className={`font-inter text-[12.5px] font-semibold ${
            isDark ? "text-slate-100" : "text-gray-800"
          }`}
        >
          {label}
        </p>
        {description && (
          <p
            className={`font-inter text-[11px] ${
              isDark ? "text-slate-400" : "text-gray-500"
            }`}
          >
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
          checked
            ? "bg-primary"
            : isDark
            ? "bg-slate-700"
            : "bg-gray-300"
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

function Sidebar({
  menuItems,
  currentPath,
  isParentActive,
  sidebarState,
  unreadCount = 0,
}) {
  const { appName, appInitials } = useCompanyInfo();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const {
    prefs,
    isOpen,
    isPinnedEffective,
    isRailActive,
    expandedMenus,
    widthConfig,
    openSidebar,
    closeSidebar,
    togglePin,
    toggleFavorite,
    updatePref,
    resetPrefs,
    toggleSubMenu,
    handleNavigate,
    handleEdgeMouseEnter,
    handleEdgeMouseLeave,
    handleSidebarMouseEnter,
    handleSidebarMouseLeave,
  } = sidebarState;

  const isDark = prefs.theme === "dark";
  const isRailCollapsed = isRailActive && !isOpen;
  const isActive = (path) => Boolean(path && currentPath === path);
  const favoritesSet = useMemo(
    () => new Set(Array.isArray(prefs.favorites) ? prefs.favorites : []),
    [prefs.favorites]
  );

  // Flatten all leaf routes to resolve favorite items
  const favoriteItems = useMemo(() => {
    if (!favoritesSet.size) return [];
    const items = [];
    menuItems.forEach((section) => {
      section.items.forEach((item) => {
        if (item.subItems?.length) {
          item.subItems.forEach((sub) => {
            if (favoritesSet.has(sub.path)) items.push(sub);
          });
        } else if (item.path && favoritesSet.has(item.path)) {
          items.push(item);
        }
      });
    });
    return items;
  }, [favoritesSet, menuItems]);

  // Filter menu items when searching
  const visibleMenuItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return menuItems;
    return menuItems
      .map((section) => {
        const filtered = section.items
          .map((item) => {
            const parentMatches = item.name.toLowerCase().includes(q);
            if (item.subItems?.length) {
              if (parentMatches) return item;
              const matchingSubs = item.subItems.filter((sub) =>
                sub.name.toLowerCase().includes(q)
              );
              return matchingSubs.length > 0
                ? { ...item, subItems: matchingSubs }
                : null;
            }
            return parentMatches ? item : null;
          })
          .filter(Boolean);
        return { ...section, items: filtered };
      })
      .filter((section) => section.items.length > 0);
  }, [menuItems, searchQuery]);

  const itemPadding = prefs.dense ? "py-1.5" : "py-2";

  return (
    <>
      {/* =====================================================
          LEFT-EDGE HOVER TRIGGER & PULL TAB (UNPINNED & CLOSED, NO RAIL)
      ====================================================== */}
      {!isPinnedEffective && !isOpen && !isRailActive && (
        <div
          onMouseEnter={prefs.openOnEdgeHover ? handleEdgeMouseEnter : undefined}
          onMouseLeave={prefs.openOnEdgeHover ? handleEdgeMouseLeave : undefined}
          style={{ width: `${prefs.edgeTriggerWidthPx}px` }}
          className="fixed bottom-0 left-0 top-16 z-[65] hidden items-center lg:flex"
        >
          <button
            type="button"
            onClick={openSidebar}
            title="Open sidebar (Cmd/Ctrl + B)"
            aria-label="Open sidebar"
            className="flex h-14 w-5 items-center justify-center rounded-r-lg border border-l-0 border-slate-200 bg-white/95 text-secondary shadow-sm backdrop-blur transition hover:w-6 hover:bg-primary hover:text-white"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}

      {/* =====================================================
          SIDEBAR OVERLAY (MOBILE ONLY)
      ====================================================== */}
      <div
        className={`fixed inset-0 z-[60] bg-black/30 transition-opacity duration-300 lg:hidden ${
          isOpen ? "visible opacity-100" : "invisible opacity-0"
        }`}
        onClick={closeSidebar}
      />

      {/* =====================================================
          SIDEBAR DRAWER / COLLAPSED RAIL
      ====================================================== */}
      <aside
        onMouseEnter={handleSidebarMouseEnter}
        onMouseLeave={handleSidebarMouseLeave}
        className={`fixed left-0 top-0 z-[70] flex h-screen flex-col border-r transition-all duration-300 ease-in-out ${
          isDark
            ? "border-slate-800 bg-slate-900 text-slate-100"
            : "border-slate-200/80 bg-white text-gray-900"
        } ${isRailCollapsed ? "w-16" : widthConfig.asideClass} ${
          isPinnedEffective ? "shadow-sm" : "shadow-2xl"
        } ${
          isOpen || isRailCollapsed ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* =================================================
            SIDEBAR HEADER
        ================================================== */}
        <div
          className={`flex h-16 shrink-0 items-center justify-between border-b px-3 ${
            isDark ? "border-slate-800" : "border-slate-100"
          }`}
        >
          <NavLink
            to="/dashboard"
            onClick={handleNavigate}
            className={`flex min-w-0 items-center gap-2.5 ${
              isRailCollapsed ? "mx-auto" : "px-1"
            }`}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-xs font-extrabold tracking-tight text-white shadow-sm">
              {appInitials}
            </div>
            {!isRailCollapsed && (
              <span
                className={`truncate font-jakarta text-[17px] font-bold tracking-tight ${
                  isDark ? "text-white" : "text-gray-900"
                }`}
              >
                {appName}
              </span>
            )}
          </NavLink>

          {!isRailCollapsed && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={togglePin}
                title={prefs.pinned ? "Unpin sidebar" : "Pin sidebar open"}
                aria-label={prefs.pinned ? "Unpin sidebar" : "Pin sidebar open"}
                aria-pressed={prefs.pinned}
                className={`hidden h-8 w-8 items-center justify-center rounded-lg transition lg:flex ${
                  prefs.pinned
                    ? "bg-primary/15 text-primary hover:bg-primary/25"
                    : isDark
                    ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                    : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                }`}
              >
                {prefs.pinned ? <Pin size={16} /> : <PinOff size={16} />}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                title="Customize sidebar"
                aria-label="Customize sidebar"
                aria-expanded={settingsOpen}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  settingsOpen
                    ? isDark
                      ? "bg-slate-800 text-white"
                      : "bg-tertiary/20 text-gray-900"
                    : isDark
                    ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                    : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                }`}
              >
                <SlidersHorizontal size={16} />
              </button>

              {!isPinnedEffective && (
                <button
                  type="button"
                  onClick={closeSidebar}
                  title="Close menu"
                  aria-label="Close menu"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                    isDark
                      ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                      : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                  }`}
                >
                  <X size={18} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* =================================================
            SIDEBAR CUSTOMIZATION PANEL
        ================================================== */}
        {settingsOpen && !isRailCollapsed && (
          <div
            className={`max-h-[55vh] shrink-0 overflow-y-auto border-b px-3 py-3 ${
              isDark
                ? "border-slate-800 bg-slate-950/60"
                : "border-slate-200 bg-slate-50/90"
            }`}
          >
            <div className="mb-2 flex items-center justify-between px-2">
              <span
                className={`font-inter text-[11px] font-bold uppercase tracking-wider ${
                  isDark ? "text-slate-400" : "text-secondary/70"
                }`}
              >
                Sidebar Settings
              </span>
              <button
                type="button"
                onClick={resetPrefs}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-inter text-[11px] font-semibold ${
                  isDark
                    ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                    : "text-secondary hover:bg-tertiary/15 hover:text-gray-900"
                }`}
                title="Reset sidebar preferences"
              >
                <RotateCcw size={11} />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-1">
              <ToggleRow
                isDark={isDark}
                label="Pin sidebar"
                description="Keep open & push content"
                checked={prefs.pinned}
                onChange={(val) => updatePref("pinned", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Collapsed icon rail"
                description="Keep slim icon bar when unpinned"
                checked={prefs.collapsedRail}
                onChange={(val) => updatePref("collapsedRail", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Open on edge hover"
                description="Hover left edge or rail to expand"
                checked={prefs.openOnEdgeHover}
                onChange={(val) => updatePref("openOnEdgeHover", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Close on link click"
                description="When sidebar is unpinned"
                checked={prefs.closeOnNavigate}
                onChange={(val) => updatePref("closeOnNavigate", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Single-accordion menus"
                description="Close other submenus on expand"
                checked={prefs.accordionMode}
                onChange={(val) => updatePref("accordionMode", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Auto-expand active"
                checked={prefs.autoExpandActiveMenu}
                onChange={(val) => updatePref("autoExpandActiveMenu", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Show quick search"
                checked={prefs.showSearch}
                onChange={(val) => updatePref("showSearch", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Show section titles"
                checked={prefs.showSectionTitles}
                onChange={(val) => updatePref("showSectionTitles", val)}
              />
              <ToggleRow
                isDark={isDark}
                label="Compact density"
                checked={prefs.dense}
                onChange={(val) => updatePref("dense", val)}
              />
            </div>

            {/* Theme selector */}
            <div className="mt-2.5 px-2">
              <p
                className={`mb-1.5 font-inter text-[11.5px] font-semibold ${
                  isDark ? "text-slate-300" : "text-gray-700"
                }`}
              >
                Theme
              </p>
              <div
                className={`grid grid-cols-2 gap-1 rounded-lg p-1 ${
                  isDark ? "bg-slate-800" : "bg-slate-200/70"
                }`}
              >
                {["light", "dark"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updatePref("theme", t)}
                    className={`rounded-md py-1 font-inter text-[11.5px] font-semibold capitalize transition ${
                      prefs.theme === t
                        ? isDark
                          ? "bg-slate-700 text-white shadow-sm"
                          : "bg-white text-gray-900 shadow-sm"
                        : isDark
                        ? "text-slate-400 hover:text-white"
                        : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Width selector */}
            <div className="mt-2.5 px-2">
              <p
                className={`mb-1.5 font-inter text-[11.5px] font-semibold ${
                  isDark ? "text-slate-300" : "text-gray-700"
                }`}
              >
                Sidebar Width
              </p>
              <div
                className={`grid grid-cols-3 gap-1 rounded-lg p-1 ${
                  isDark ? "bg-slate-800" : "bg-slate-200/70"
                }`}
              >
                {Object.entries(SIDEBAR_WIDTH_OPTIONS).map(([key, opt]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updatePref("width", key)}
                    className={`rounded-md py-1 font-inter text-[11.5px] font-semibold transition ${
                      prefs.width === key
                        ? isDark
                          ? "bg-slate-700 text-white shadow-sm"
                          : "bg-white text-gray-900 shadow-sm"
                        : isDark
                        ? "text-slate-400 hover:text-white"
                        : "text-gray-600 hover:text-gray-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hover Timing Sliders */}
            <div className="mt-3 space-y-2 px-2">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className={isDark ? "text-slate-300" : "text-gray-600"}>
                    Hover open delay
                  </span>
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
                  <span className={isDark ? "text-slate-300" : "text-gray-600"}>
                    Hover close delay
                  </span>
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
                    updatePref("hoverCloseDelayMs", Number(e.target.value))
                  }
                  className="mt-1 h-1.5 w-full cursor-pointer accent-primary"
                />
              </div>
            </div>
          </div>
        )}

        {/* =================================================
            SIDEBAR QUICK SEARCH
        ================================================== */}
        {prefs.showSearch && !isRailCollapsed && (
          <div className="shrink-0 px-3 pt-3">
            <div className="relative">
              <Search
                size={14}
                className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${
                  isDark ? "text-slate-400" : "text-gray-400"
                }`}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter menu..."
                aria-label="Filter sidebar menu"
                className={`w-full rounded-lg border py-1.5 pl-8 pr-7 font-inter text-[12.5px] outline-none transition ${
                  isDark
                    ? "border-slate-700 bg-slate-800/80 text-slate-100 placeholder-slate-400 focus:border-primary"
                    : "border-slate-200 bg-slate-50 text-gray-800 placeholder-gray-400 focus:border-primary focus:bg-white"
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* =================================================
            SIDEBAR NAVIGATION
        ================================================== */}
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {/* COLLAPSED ICON RAIL VIEW */}
          {isRailCollapsed ? (
            <ul className="space-y-1.5">
              {menuItems.flatMap((section) =>
                section.items.map((item) => {
                  const targetPath =
                    item.path || item.subItems?.[0]?.path || "/dashboard";
                  const active = isParentActive(item);
                  return (
                    <li key={item.name}>
                      <NavLink
                        to={targetPath}
                        title={item.name}
                        className={`flex h-10 w-10 items-center justify-center rounded-lg transition ${
                          active
                            ? "bg-primary/15 text-primary"
                            : isDark
                            ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                            : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                        }`}
                      >
                        {item.icon && <item.icon size={19} />}
                      </NavLink>
                    </li>
                  );
                })
              )}
            </ul>
          ) : (
            <>
              {/* FAVORITES SECTION */}
              {favoriteItems.length > 0 && !searchQuery && (
                <div className="mb-5">
                  {prefs.showSectionTitles && (
                    <p
                      className={`mb-2 px-3 font-inter text-[11px] font-bold uppercase tracking-wider ${
                        isDark ? "text-amber-400/80" : "text-amber-600/80"
                      }`}
                    >
                      Favorites
                    </p>
                  )}
                  <ul className="space-y-1">
                    {favoriteItems.map((fav) => (
                      <li key={`fav-${fav.path}`} className="group relative">
                        <NavLink
                          to={fav.path}
                          onClick={handleNavigate}
                          className={({ isActive: navActive }) =>
                            `flex items-center justify-between gap-2 rounded-lg px-3 ${itemPadding} font-inter text-[13.5px] font-semibold transition-all duration-200 ${
                              navActive
                                ? isDark
                                  ? "bg-primary/20 text-white"
                                  : "bg-tertiary/20 text-gray-900"
                                : isDark
                                ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                                : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                            }`
                          }
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {fav.icon && (
                              <fav.icon size={17} className="shrink-0" />
                            )}
                            <span className="truncate">{fav.name}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleFavorite(fav.path);
                            }}
                            title="Remove from favorites"
                            className="text-amber-400 opacity-80 hover:opacity-100"
                          >
                            <Star size={13} fill="currentColor" />
                          </button>
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* MAIN SECTIONS */}
              {visibleMenuItems.map((section) => (
                <div key={section.title} className="mb-5">
                  {prefs.showSectionTitles && (
                    <p
                      className={`mb-2 px-3 font-inter text-[12px] font-bold uppercase tracking-wider ${
                        isDark ? "text-slate-400" : "text-secondary/60"
                      }`}
                    >
                      {section.title}
                    </p>
                  )}

                  <ul className="space-y-1">
                    {section.items.map((item) => {
                      const hasSubItems =
                        item.subItems && item.subItems.length > 0;
                      const active = isParentActive(item);
                      const isExpanded =
                        Boolean(searchQuery.trim()) ||
                        Boolean(expandedMenus[item.name]);
                      const showNotifBadge =
                        item.name === "Notifications" && unreadCount > 0;

                      if (hasSubItems) {
                        return (
                          <li key={item.name}>
                            <button
                              type="button"
                              onClick={() => toggleSubMenu(item.name)}
                              className={`flex w-full items-center justify-between rounded-lg px-3 ${itemPadding} font-inter text-[14px] font-semibold transition-all duration-200 ${
                                active
                                  ? isDark
                                    ? "bg-primary/20 text-white"
                                    : "bg-tertiary/20 text-gray-900"
                                  : isDark
                                  ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                                  : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                {item.icon && (
                                  <item.icon size={19} className="shrink-0" />
                                )}
                                <span>{item.name}</span>
                              </div>

                              <div className="flex items-center gap-1.5">
                                {showNotifBadge && (
                                  <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                                    {unreadCount > 9 ? "9+" : unreadCount}
                                  </span>
                                )}
                                <ChevronDown
                                  size={16}
                                  className={`transition-transform duration-200 ${
                                    isExpanded ? "rotate-180" : ""
                                  }`}
                                />
                              </div>
                            </button>

                            <div
                              className={`overflow-hidden transition-all duration-300 ${
                                isExpanded
                                  ? "mt-1 max-h-96 opacity-100"
                                  : "max-h-0 opacity-0"
                              }`}
                            >
                              <div className="ml-3 space-y-1 pl-3">
                                {item.subItems.map((subItem) => {
                                  const isFav = favoritesSet.has(subItem.path);
                                  return (
                                    <NavLink
                                      key={subItem.name}
                                      to={subItem.path}
                                      onClick={handleNavigate}
                                      className={({ isActive: subActive }) =>
                                        `group flex items-center justify-between gap-2 rounded-lg px-3 ${itemPadding} font-inter text-[13px] transition-all duration-200 ${
                                          subActive
                                            ? isDark
                                              ? "bg-primary/20 font-bold text-white"
                                              : "bg-tertiary/20 font-bold text-gray-900"
                                            : isDark
                                            ? "font-semibold text-slate-300/90 hover:bg-slate-800 hover:text-white"
                                            : "font-semibold text-secondary/80 hover:bg-tertiary/10 hover:text-gray-900"
                                        }`
                                      }
                                    >
                                      <div className="flex min-w-0 items-center gap-2.5">
                                        {subItem.icon ? (
                                          <subItem.icon
                                            size={16}
                                            className={`shrink-0 ${
                                              isActive(subItem.path)
                                                ? "text-primary"
                                                : isDark
                                                ? "text-slate-400"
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
                                        <span className="truncate">
                                          {subItem.name}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          toggleFavorite(subItem.path);
                                        }}
                                        title={
                                          isFav
                                            ? "Remove from favorites"
                                            : "Pin to favorites"
                                        }
                                        className={`shrink-0 transition ${
                                          isFav
                                            ? "text-amber-400 opacity-100"
                                            : "text-gray-400 opacity-0 group-hover:opacity-100 hover:text-amber-400"
                                        }`}
                                      >
                                        <Star
                                          size={13}
                                          fill={isFav ? "currentColor" : "none"}
                                        />
                                      </button>
                                    </NavLink>
                                  );
                                })}
                              </div>
                            </div>
                          </li>
                        );
                      }

                      const isFav = favoritesSet.has(item.path);
                      return (
                        <li key={item.name}>
                          <NavLink
                            to={item.path}
                            onClick={handleNavigate}
                            className={({ isActive: navActive }) =>
                              `group flex items-center justify-between gap-2 rounded-lg px-3 ${itemPadding} font-inter text-[14px] font-semibold transition-all duration-200 ${
                                navActive
                                  ? isDark
                                    ? "bg-primary/20 text-white"
                                    : "bg-tertiary/20 text-gray-900"
                                  : isDark
                                  ? "text-slate-300 hover:bg-slate-800 hover:text-white"
                                  : "text-secondary hover:bg-tertiary/10 hover:text-gray-900"
                              }`
                            }
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {item.icon && (
                                <item.icon size={19} className="shrink-0" />
                              )}
                              <span className="truncate">{item.name}</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                toggleFavorite(item.path);
                              }}
                              title={
                                isFav
                                  ? "Remove from favorites"
                                  : "Pin to favorites"
                              }
                              className={`shrink-0 transition ${
                                isFav
                                  ? "text-amber-400 opacity-100"
                                  : "text-gray-400 opacity-0 group-hover:opacity-100 hover:text-amber-400"
                              }`}
                            >
                              <Star
                                size={13}
                                fill={isFav ? "currentColor" : "none"}
                              />
                            </button>
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}

              {visibleMenuItems.length === 0 && (
                <p
                  className={`px-3 py-6 text-center font-inter text-[12.5px] ${
                    isDark ? "text-slate-400" : "text-gray-400"
                  }`}
                >
                  No menu items match &ldquo;{searchQuery}&rdquo;
                </p>
              )}
            </>
          )}
        </nav>

        {/* Subtle footer hint */}
        {prefs.enableKeyboardShortcut && !isRailCollapsed && (
          <div
            className={`hidden shrink-0 items-center justify-between border-t px-4 py-2 text-[11px] lg:flex ${
              isDark
                ? "border-slate-800 text-slate-400"
                : "border-slate-100 text-gray-400"
            }`}
          >
            <span>{isPinnedEffective ? "Pinned" : "Auto-hide"}</span>
            <kbd
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                isDark
                  ? "border-slate-700 bg-slate-800 text-slate-300"
                  : "border-slate-200 bg-slate-50 text-gray-500"
              }`}
            >
              ⌘/Ctrl + B
            </kbd>
          </div>
        )}
      </aside>
    </>
  );
}

export default Sidebar;
