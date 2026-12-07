"use client";

import React, { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from "./glass-popup";

export interface GlassSelectOption {
  value: string;
  label: string;
  badge?: string;
  badgeTone?: "green" | "yellow" | "red";
}

export interface GlassSelectProps {
  label?: string;
  options: readonly GlassSelectOption[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

export function GlassSelect({
  label,
  options,
  value,
  onValueChange,
  placeholder = "Select...",
  ariaLabel,
}: GlassSelectProps) {
  const popup = useGlassPopup({ matchWidth: true });
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const listId = useId();

  const closeMenu = () => {
    if (!open || closing) return;
    setClosing(true);
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 220);
  };

  const openMenu = () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    setClosing(false);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, closing]);

  const activeOption = options.find((o) => o.value === value);

  return (
    <div ref={wrapRef} className="lg-select-wrap">
      {label && <span className="lg-select-label">{label}</span>}
      <button
        type="button"
        data-glass-host=""
        aria-haspopup="listbox"
        aria-expanded={open && !closing}
        aria-controls={listId}
        aria-label={ariaLabel ?? label ?? "Select option"}
        onClick={() => (open && !closing ? closeMenu() : openMenu())}
        className={`lg-select-trigger ${open && !closing ? "lg-select-trigger-open" : ""}`}
      >
        <GlassPopupAnchor popup={popup} />
        <span className="lg-select-value" style={{ position: "relative", zIndex: 2 }}>
          {activeOption?.label ?? placeholder}
        </span>
        <svg
          aria-hidden
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ position: "relative", zIndex: 2 }}
          className={`lg-select-chevron ${open && !closing ? "lg-select-chevron-open" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          data-glass-popup=""
          data-glass-skip=""
          data-open={closing ? undefined : ""}
          data-ending-style={closing ? "" : undefined}
          className="lg-select-menu"
        >
          <GlassPopupSurface popup={popup} />
          <div className="lg-select-list">
            {options.map((opt, idx) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  style={{ "--glass-i": idx } as CSSProperties}
                  onClick={() => {
                    onValueChange(opt.value);
                    closeMenu();
                  }}
                  className={`lg-select-item ${selected ? "lg-select-item-selected" : ""}`}
                >
                  <span className="lg-select-item-label">{opt.label}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                    {opt.badge && (
                      <span
                        className={`lg-opt-pill ${
                          opt.badgeTone === "green"
                            ? "lg-opt-pill-green"
                            : opt.badgeTone === "yellow"
                              ? "lg-opt-pill-yellow"
                              : "lg-opt-pill-red"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    )}
                    {selected && (
                      <svg
                        aria-hidden
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
