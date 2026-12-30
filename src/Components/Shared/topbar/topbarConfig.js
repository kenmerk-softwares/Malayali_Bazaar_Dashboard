/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/**
 * Default top app bar behavior & appearance configuration.
 * User-level overrides are persisted in localStorage under `TOPBAR_STORAGE_KEY`.
 */
export const TOPBAR_STORAGE_KEY = "mb_topbar_preferences_v1";

export const DEFAULT_TOPBAR_CONFIG = {
  /** Keep top bar pinned visible at the top */
  pinned: true,
  /** Open top bar when mouse pointer hits the top edge of the screen (when unpinned) */
  openOnEdgeHover: true,
  /** Show the Back button in the top navigation */
  showBackButton: true,
  /** Show quick navigation links (All Orders, Products, Users, etc.) */
  showNavLinks: true,
  /** Show active route breadcrumbs in the top bar */
  showBreadcrumbs: false,
  /** Show quick-jump command search button (Cmd/Ctrl + K) */
  showCommandSearch: true,
  /** Show notification bell button */
  showNotifications: true,
  /** Top bar height preset: 'compact' | 'default' | 'tall' */
  height: "default",
  /** Delay (ms) before opening on top-edge hover */
  hoverOpenDelayMs: 120,
  /** Delay (ms) before hiding after mouse leaves unpinned top bar */
  hoverCloseDelayMs: 300,
  /** Height (px) of the top-edge hover zone */
  edgeTriggerHeightPx: 16,
  /** Enable Alt + T keyboard shortcut to toggle top bar */
  enableKeyboardShortcut: true,
};

export const TOPBAR_HEIGHT_OPTIONS = {
  compact: {
    label: "Compact",
    heightClass: "h-14",
    mainPaddingClass: "pt-14",
  },
  default: {
    label: "Default",
    heightClass: "h-16",
    mainPaddingClass: "pt-16",
  },
  tall: {
    label: "Tall",
    heightClass: "h-20",
    mainPaddingClass: "pt-20",
  },
};
