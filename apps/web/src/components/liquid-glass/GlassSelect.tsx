"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface GlassSelectOption {
  value: string;
  label: string;
  hint?: string;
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
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  const activeOption = options.find((o) => o.value === value);

  return (
    <div ref={wrapRef} className="lg-select-wrap">
      {label && <span className="lg-select-label">{label}</span>}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel ?? label ?? "Select option"}
        onClick={() => setOpen((v) => !v)}
        className={`lg-select-trigger ${open ? "lg-select-trigger-open" : ""}`}
      >
        <span className="lg-select-value">{activeOption?.label ?? placeholder}</span>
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
          className={`lg-select-chevron ${open ? "lg-select-chevron-open" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <ul id={listId} role="listbox" className="lg-glass-surface lg-select-menu">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => {
                    onValueChange(opt.value);
                    setOpen(false);
                  }}
                  className={`lg-select-item ${selected ? "lg-select-item-selected" : ""}`}
                >
                  <span>{opt.label}</span>
                  {selected && (
                    <svg
                      aria-hidden
                      width="14"
                      height="14"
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
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
