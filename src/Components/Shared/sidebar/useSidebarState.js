/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SIDEBAR_CONFIG,
  SIDEBAR_STORAGE_KEY,
  SIDEBAR_WIDTH_OPTIONS,
} from "./sidebarConfig";

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

function readStoredPreferences() {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SIDEBAR_CONFIG,
      ...parsed,
    };
  } catch {
    return DEFAULT_SIDEBAR_CONFIG;
  }
}

function getIsDesktop() {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

/**
 * Manages sidebar open/close, pin/unpin, left-edge mouse hover,
 * keyboard shortcuts, and persisted user preferences.
 */
export function useSidebarState({ pathname, menuItems }) {
  const [prefs, setPrefs] = useState(readStoredPreferences);
  const [isDesktop, setIsDesktop] = useState(getIsDesktop);
  const [isOpen, setIsOpen] = useState(() => getIsDesktop() && readStoredPreferences().pinned);
  const [openedByHover, setOpenedByHover] = useState(false);
  const [expandedMenus, setExpandedMenus] = useState({});

  const openTimerRef = useRef(null);
  const closeTimerRef = useRef(null);

  const clearHoverTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  // Persist preferences
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [prefs]);

  // Track desktop vs mobile breakpoint
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const media = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const onChange = (event) => {
      setIsDesktop(event.matches);
      if (event.matches && prefs.pinned) {
        setIsOpen(true);
      } else if (!event.matches) {
        setIsOpen(false);
        setOpenedByHover(false);
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [prefs.pinned]);

  // Cleanup timers on unmount
  useEffect(() => () => clearHoverTimers(), [clearHoverTimers]);

  // Auto-expand submenu containing the active route
  useEffect(() => {
    if (!prefs.autoExpandActiveMenu || !menuItems?.length) return;
    const activeParents = {};
    menuItems.forEach((section) => {
      section.items.forEach((item) => {
        if (item.subItems?.some((sub) => sub.path === pathname)) {
          activeParents[item.name] = true;
        }
      });
    });
    if (Object.keys(activeParents).length > 0) {
      setExpandedMenus((prev) => ({ ...prev, ...activeParents }));
    }
  }, [pathname, menuItems, prefs.autoExpandActiveMenu]);

  const isPinnedEffective = isDesktop && prefs.pinned;
  const isRailActive = isDesktop && prefs.collapsedRail && !isPinnedEffective;

  const openSidebar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsOpen(true);
  }, [clearHoverTimers]);

  const closeSidebar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsOpen(false);
  }, [clearHoverTimers]);

  const toggleSidebar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsOpen((prev) => {
      const next = !prev;
      if (!next && prefs.pinned && isDesktop) {
        setPrefs((p) => ({ ...p, pinned: false }));
      }
      return next;
    });
  }, [clearHoverTimers, isDesktop, prefs.pinned]);

  const togglePin = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setPrefs((prev) => {
      const nextPinned = !prev.pinned;
      if (nextPinned) {
        setIsOpen(true);
      }
      return { ...prev, pinned: nextPinned };
    });
  }, [clearHoverTimers]);

  const updatePref = useCallback((key, value) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "pinned" && value && getIsDesktop()) {
        setIsOpen(true);
        setOpenedByHover(false);
      }
      return next;
    });
  }, []);

  const toggleFavorite = useCallback((path) => {
    if (!path) return;
    setPrefs((prev) => {
      const current = Array.isArray(prev.favorites) ? prev.favorites : [];
      const exists = current.includes(path);
      return {
        ...prev,
        favorites: exists
          ? current.filter((p) => p !== path)
          : [...current, path],
      };
    });
  }, []);

  const resetPrefs = useCallback(() => {
    clearHoverTimers();
    setPrefs(DEFAULT_SIDEBAR_CONFIG);
    setIsOpen(isDesktop && DEFAULT_SIDEBAR_CONFIG.pinned);
    setOpenedByHover(false);
  }, [clearHoverTimers, isDesktop]);

  // Keyboard shortcuts: Escape closes unpinned sidebar, Cmd/Ctrl+B toggles
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && isOpen && !isPinnedEffective) {
        closeSidebar();
        return;
      }
      if (
        prefs.enableKeyboardShortcut &&
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "b"
      ) {
        // Avoid hijacking rich text / input shortcuts if user is typing in an editable field
        const tag = event.target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || event.target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        toggleSidebar();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    closeSidebar,
    isOpen,
    isPinnedEffective,
    prefs.enableKeyboardShortcut,
    toggleSidebar,
  ]);

  // Left-edge mouse pointer hover handlers
  const handleEdgeMouseEnter = useCallback(() => {
    if (!isDesktop || !prefs.openOnEdgeHover || prefs.pinned || isOpen) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      setOpenedByHover(true);
      setIsOpen(true);
    }, prefs.hoverOpenDelayMs);
  }, [isDesktop, isOpen, prefs.hoverOpenDelayMs, prefs.openOnEdgeHover, prefs.pinned]);

  const handleEdgeMouseLeave = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const handleSidebarMouseEnter = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (isRailActive && prefs.openOnEdgeHover && !isOpen && !openTimerRef.current) {
      openTimerRef.current = setTimeout(() => {
        openTimerRef.current = null;
        setOpenedByHover(true);
        setIsOpen(true);
      }, prefs.hoverOpenDelayMs);
    }
  }, [isOpen, isRailActive, prefs.hoverOpenDelayMs, prefs.openOnEdgeHover]);

  const handleSidebarMouseLeave = useCallback(() => {
    if (!isDesktop || isPinnedEffective || !isOpen || !openedByHover) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsOpen(false);
      setOpenedByHover(false);
    }, prefs.hoverCloseDelayMs);
  }, [isDesktop, isOpen, isPinnedEffective, openedByHover, prefs.hoverCloseDelayMs]);

  const handleNavigate = useCallback(() => {
    if (!isPinnedEffective && prefs.closeOnNavigate) {
      closeSidebar();
    }
  }, [closeSidebar, isPinnedEffective, prefs.closeOnNavigate]);

  const toggleSubMenu = useCallback(
    (menuName) => {
      setExpandedMenus((prev) => {
        const nextOpen = !prev[menuName];
        if (prefs.accordionMode && nextOpen) {
          return { [menuName]: true };
        }
        return {
          ...prev,
          [menuName]: nextOpen,
        };
      });
    },
    [prefs.accordionMode]
  );

  const widthConfig =
    SIDEBAR_WIDTH_OPTIONS[prefs.width] || SIDEBAR_WIDTH_OPTIONS.default;

  return {
    prefs,
    isDesktop,
    isOpen,
    isPinnedEffective,
    isRailActive,
    openedByHover,
    expandedMenus,
    widthConfig,
    openSidebar,
    closeSidebar,
    toggleSidebar,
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
  };
}
