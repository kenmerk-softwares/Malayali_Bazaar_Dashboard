/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../../Config/Firebase";

const DEFAULT_APP_NAME = "AsianAvenue";

const CompanyInfoContext = createContext({
  appName: DEFAULT_APP_NAME,
  appInitials: "AA",
  companyInfo: null,
  loading: true,
});

export function getAppInitials(name) {
  const cleaned = String(name || "").trim();
  if (!cleaned) return "AA";

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildFaviconDataUrl(initials) {
  const safeInitials = escapeXml(initials || "MB");
  const fontSize = safeInitials.length > 2 ? 24 : 28;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#8115a2"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="-0.5">${safeInitials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function updateDocumentBranding(appName, appInitials) {
  if (typeof document === "undefined") return;

  document.title = `${appName} — Admin Dashboard`;

  const descriptionMeta = document.querySelector('meta[name="description"]');
  if (descriptionMeta) {
    descriptionMeta.setAttribute(
      "content",
      `${appName} administrative dashboard for orders, catalog, delivery, and customer ledger management.`
    );
  }

  const faviconUrl = buildFaviconDataUrl(appInitials);
  const iconLinks = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');

  if (iconLinks.length > 0) {
    iconLinks.forEach((link) => {
      link.setAttribute("type", "image/svg+xml");
      link.setAttribute("href", faviconUrl);
    });
  } else {
    const link = document.createElement("link");
    link.setAttribute("rel", "icon");
    link.setAttribute("type", "image/svg+xml");
    link.setAttribute("href", faviconUrl);
    document.head.appendChild(link);
  }
}

export function CompanyInfoProvider({ children }) {
  const [companyInfo, setCompanyInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const settingsRef = doc(db, "app_settings", "company_info");
    const unsubscribe = onSnapshot(
      settingsRef,
      (snapshot) => {
        setCompanyInfo(snapshot.exists() ? snapshot.data() || {} : {});
        setLoading(false);
      },
      (error) => {
        console.error("Error subscribing to company_info:", error);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, []);

  const appName = useMemo(() => {
    const raw = typeof companyInfo?.appName === "string" ? companyInfo.appName.trim() : "";
    return raw || DEFAULT_APP_NAME;
  }, [companyInfo]);

  const appInitials = useMemo(() => getAppInitials(appName), [appName]);

  useEffect(() => {
    updateDocumentBranding(appName, appInitials);
  }, [appName, appInitials]);

  const value = useMemo(
    () => ({
      appName,
      appInitials,
      companyInfo,
      loading,
    }),
    [appName, appInitials, companyInfo, loading]
  );

  return (
    <CompanyInfoContext.Provider value={value}>
      {children}
    </CompanyInfoContext.Provider>
  );
}

export function useCompanyInfo() {
  return useContext(CompanyInfoContext);
}
