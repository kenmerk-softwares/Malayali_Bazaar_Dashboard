/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Search, X } from "lucide-react";

function CommandPaletteModal({ isOpen, onClose, menuItems }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  const flatRoutes = useMemo(() => {
    const routes = [];
    menuItems.forEach((section) => {
      section.items.forEach((item) => {
        if (item.subItems?.length) {
          item.subItems.forEach((sub) => {
            if (sub.path) {
              routes.push({
                name: sub.name,
                path: sub.path,
                group: `${section.title} › ${item.name}`,
                icon: sub.icon || item.icon,
              });
            }
          });
        } else if (item.path) {
          routes.push({
            name: item.name,
            path: item.path,
            group: section.title,
            icon: item.icon,
          });
        }
      });
    });
    return routes;
  }, [menuItems]);

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flatRoutes;
    return flatRoutes.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q)
    );
  }, [flatRoutes, query]);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleSelect = (route) => {
    if (!route) return;
    navigate(route.path);
    onClose();
  };

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) =>
        filteredRoutes.length ? (prev + 1) % filteredRoutes.length : 0
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) =>
        filteredRoutes.length
          ? (prev - 1 + filteredRoutes.length) % filteredRoutes.length
          : 0
      );
      return;
    }
    if (event.key === "Enter" && filteredRoutes[selectedIndex]) {
      event.preventDefault();
      handleSelect(filteredRoutes[selectedIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 px-4 pt-20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <Search size={18} className="shrink-0 text-secondary/70" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page (e.g. Orders, Stock, Vendors)..."
            className="w-full font-inter text-[14px] text-gray-900 placeholder-gray-400 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick jump"
            className="rounded-lg p-1 text-gray-400 hover:bg-slate-100 hover:text-gray-700"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {filteredRoutes.length > 0 ? (
            filteredRoutes.map((route, idx) => {
              const Icon = route.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={`${route.path}-${route.name}`}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleSelect(route)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                    isSelected
                      ? "bg-tertiary/20 text-gray-900"
                      : "text-gray-700 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {Icon && (
                      <Icon
                        size={17}
                        className={`shrink-0 ${
                          isSelected ? "text-primary" : "text-secondary/70"
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-inter text-[13.5px] font-semibold">
                        {route.name}
                      </p>
                      <p className="truncate font-inter text-[11px] text-gray-400">
                        {route.group}
                      </p>
                    </div>
                  </div>
                  {isSelected && (
                    <CornerDownLeft
                      size={14}
                      className="shrink-0 text-primary"
                    />
                  )}
                </button>
              );
            })
          ) : (
            <p className="py-8 text-center font-inter text-[13px] text-gray-400">
              No matching pages found
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-gray-400">
          <span>↑↓ navigate · ↵ open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}

export default CommandPaletteModal;
