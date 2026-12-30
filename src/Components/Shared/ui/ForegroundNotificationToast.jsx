/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Package,
  ShoppingBag,
  X,
} from "lucide-react";

const AUTO_DISMISS_MS = 6500;

function getNotificationTheme(type = "GENERAL") {
  const normalized = String(type || "GENERAL").toUpperCase();

  if (
    normalized.includes("PAYMENT_") ||
    normalized.includes("ALERT") ||
    normalized.includes("WARNING") ||
    normalized.includes("ERROR") ||
    normalized.includes("CLAWBACK")
  ) {
    return {
      label: normalized.replace(/_/g, " "),
      Icon: AlertTriangle,
      iconBg: "bg-gradient-to-br from-amber-500 to-rose-600 shadow-rose-500/25",
      badgeClass: "bg-amber-50 text-amber-700 border-amber-200/80",
      dotClass: "bg-amber-400",
    };
  }

  if (normalized.includes("ORDER")) {
    return {
      label: normalized.replace(/_/g, " "),
      Icon: ShoppingBag,
      iconBg: "bg-gradient-to-br from-primary to-secondary shadow-primary/30",
      badgeClass: "bg-primary/10 text-primary border-tertiary/40",
      dotClass: "bg-tertiary",
    };
  }

  if (
    normalized.includes("CATALOG") ||
    normalized.includes("STOCK") ||
    normalized.includes("TRANSFER")
  ) {
    return {
      label: normalized.replace(/_/g, " "),
      Icon: Package,
      iconBg: "bg-gradient-to-br from-secondary to-primary shadow-secondary/30",
      badgeClass: "bg-primary/10 text-secondary border-tertiary/40",
      dotClass: "bg-tertiary",
    };
  }

  return {
    label: normalized === "GENERAL" ? "Notification" : normalized.replace(/_/g, " "),
    Icon: BellRing,
    iconBg: "bg-gradient-to-br from-primary to-secondary shadow-primary/30",
    badgeClass: "bg-primary/10 text-primary border-tertiary/40",
    dotClass: "bg-tertiary",
  };
}

function ForegroundNotificationToast({ message, onClose }) {
  const navigate = useNavigate();
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(100);
  const remainingRef = useRef(AUTO_DISMISS_MS);
  const lastTickRef = useRef(null);

  const theme = useMemo(
    () => getNotificationTheme(message?.type),
    [message?.type]
  );

  useEffect(() => {
    if (!message) return;

    remainingRef.current = AUTO_DISMISS_MS;
    lastTickRef.current = performance.now();
    setProgress(100);
    setIsPaused(false);
  }, [message]);

  useEffect(() => {
    if (!message || isPaused) {
      lastTickRef.current = null;
      return;
    }

    lastTickRef.current = performance.now();
    let frameId;

    const tick = (now) => {
      if (lastTickRef.current !== null) {
        const delta = now - lastTickRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - delta);
      }
      lastTickRef.current = now;

      const pct = (remainingRef.current / AUTO_DISMISS_MS) * 100;
      setProgress(pct);

      if (remainingRef.current <= 0) {
        onClose?.();
        return;
      }

      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      if (frameId) cancelAnimationFrame(frameId);
    };
  }, [message, isPaused, onClose]);

  if (!message) return null;

  const { Icon } = theme;
  const hasActionUrl = Boolean(message.url && message.url !== "/");

  const handleNavigate = () => {
    if (message.url) {
      navigate(message.url);
    }
    onClose?.();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="fixed right-4 top-20 z-[100] w-[calc(100vw-2rem)] max-w-[380px] animate-slideIn overflow-hidden rounded-2xl border border-tertiary/40 bg-white/95 shadow-[0_18px_42px_-12px_rgba(89,13,129,0.28)] backdrop-blur-md sm:right-6"
    >
      {/* Top branded gradient bar */}
      <div className="h-1 w-full bg-gradient-to-r from-primary via-secondary to-tertiary" />

      <div className="p-4">
        <div className="flex items-start gap-3.5">
          {/* Icon badge */}
          <div className="relative shrink-0">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md ${theme.iconBg}`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <span
              className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${theme.dotClass}`}
            />
          </div>

          {/* Content */}
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={`inline-flex max-w-[160px] truncate rounded-full border px-2 py-0.5 font-inter text-[10px] font-semibold uppercase tracking-wider ${theme.badgeClass}`}
                >
                  {theme.label}
                </span>
                <span className="font-inter text-[11px] font-medium text-slate-400">
                  Just now
                </span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Dismiss notification"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-primary/10 hover:text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h4 className="font-jakarta text-[14px] font-bold leading-snug text-slate-900">
              {message.title}
            </h4>

            {message.body && (
              <p className="mt-1 line-clamp-3 font-inter text-[12.5px] leading-relaxed text-slate-600">
                {message.body}
              </p>
            )}

            {/* Order chip & actions */}
            {(message.orderId || hasActionUrl) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                {message.orderId ? (
                  <span className="inline-flex items-center rounded-md border border-tertiary/35 bg-primary/5 px-2 py-0.5 font-inter text-[11px] font-semibold text-secondary">
                    #{message.orderId}
                  </span>
                ) : (
                  <span />
                )}

                {hasActionUrl && (
                  <button
                    type="button"
                    onClick={handleNavigate}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1 font-inter text-[11.5px] font-semibold text-primary transition hover:bg-primary hover:text-white"
                  >
                    View details
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Auto-dismiss progress bar */}
      <div className="h-[3px] w-full bg-slate-100">
        <div
          className="h-full bg-gradient-to-r from-primary via-secondary to-tertiary transition-[width] duration-75 ease-linear"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}

export default ForegroundNotificationToast;
