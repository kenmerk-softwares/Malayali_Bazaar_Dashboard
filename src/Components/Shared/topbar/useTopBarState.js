/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_TOPBAR_CONFIG,
  TOPBAR_HEIGHT_OPTIONS,
  TOPBAR_STORAGE_KEY,
} from "./topbarConfig";

function readStoredPreferences() {
  try {
    const raw = window.localStorage.getItem(TOPBAR_STORAGE_KEY);
    if (!raw) return DEFAULT_TOPBAR_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_TOPBAR_CONFIG,
      ...parsed,
    };
  } catch {
    return DEFAULT_TOPBAR_CONFIG;
  }
}

/**
 * Manages top app bar visibility, pin/unpin, top-edge mouse hover,
 * keyboard shortcuts, and persisted user preferences.
 */
export function useTopBarState({ hasActivePopover = false } = {}) {
  const [prefs, setPrefs] = useState(readStoredPreferences);
  const [isVisible, setIsVisible] = useState(() => readStoredPreferences().pinned);
  const [openedByHover, setOpenedByHover] = useState(false);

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

  useEffect(() => {
    try {
      window.localStorage.setItem(TOPBAR_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [prefs]);

  useEffect(() => () => clearHoverTimers(), [clearHoverTimers]);

  const showTopBar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsVisible(true);
  }, [clearHoverTimers]);

  const hideTopBar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsVisible(false);
  }, [clearHoverTimers]);

  const toggleTopBar = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setIsVisible((prev) => {
      const next = !prev;
      if (!next && prefs.pinned) {
        setPrefs((p) => ({ ...p, pinned: false }));
      }
      return next;
    });
  }, [clearHoverTimers, prefs.pinned]);

  const togglePin = useCallback(() => {
    clearHoverTimers();
    setOpenedByHover(false);
    setPrefs((prev) => {
      const nextPinned = !prev.pinned;
      if (nextPinned) {
        setIsVisible(true);
      }
      return { ...prev, pinned: nextPinned };
    });
  }, [clearHoverTimers]);

  const updatePref = useCallback((key, value) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "pinned" && value) {
        setIsVisible(true);
        setOpenedByHover(false);
      }
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    clearHoverTimers();
    setPrefs(DEFAULT_TOPBAR_CONFIG);
    setIsVisible(DEFAULT_TOPBAR_CONFIG.pinned);
    setOpenedByHover(false);
  }, [clearHoverTimers]);

  // Keyboard shortcuts: Escape hides unpinned top bar, Alt+T toggles
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && isVisible && !prefs.pinned && !hasActivePopover) {
        hideTopBar();
        return;
      }
      if (
        prefs.enableKeyboardShortcut &&
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.key.toLowerCase() === "t"
      ) {
        const tag = event.target?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || event.target?.isContentEditable) {
          return;
        }
        event.preventDefault();
        toggleTopBar();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    hasActivePopover,
    hideTopBar,
    isVisible,
    prefs.enableKeyboardShortcut,
    prefs.pinned,
    toggleTopBar,
  ]);

  // Top-edge mouse pointer hover handlers
  const handleEdgeMouseEnter = useCallback(() => {
    if (!prefs.openOnEdgeHover || prefs.pinned || isVisible) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      setOpenedByHover(true);
      setIsVisible(true);
    }, prefs.hoverOpenDelayMs);
  }, [isVisible, prefs.hoverOpenDelayMs, prefs.openOnEdgeHover, prefs.pinned]);

  const handleEdgeMouseLeave = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const handleTopBarMouseEnter = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleTopBarMouseLeave = useCallback(() => {
    if (prefs.pinned || !isVisible || hasActivePopover) return;
    if (!openedByHover && !prefs.openOnEdgeHover) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsVisible(false);
      setOpenedByHover(false);
    }, prefs.hoverCloseDelayMs);
  }, [
    hasActivePopover,
    isVisible,
    openedByHover,
    prefs.hoverCloseDelayMs,
    prefs.openOnEdgeHover,
    prefs.pinned,
  ]);

  const heightConfig =
    TOPBAR_HEIGHT_OPTIONS[prefs.height] || TOPBAR_HEIGHT_OPTIONS.default;

  return {
    prefs,
    isVisible,
    openedByHover,
    heightConfig,
    showTopBar,
    hideTopBar,
    toggleTopBar,
    togglePin,
    updatePref,
    resetPrefs,
    handleEdgeMouseEnter,
    handleEdgeMouseLeave,
    handleTopBarMouseEnter,
    handleTopBarMouseLeave,
  };
}
