"use client";

import React, { useEffect } from "react";

export interface GlassModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: "default" | "compact";
  overlay?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function GlassModal({
  open,
  onClose,
  title,
  description,
  size = "default",
  overlay,
  children,
  footer,
}: GlassModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="lg-modal-portal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="lg-modal-backdrop" onClick={onClose} />
      <div
        className={`lg-glass-surface lg-modal-pane${
          size === "compact" ? " lg-modal-pane-compact" : ""
        }`}
      >
        <div className="lg-modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 className="lg-modal-title">{title}</h2>
            {description && <p className="lg-modal-desc">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shell-icon-btn"
          >
            <svg
              aria-hidden
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="lg-modal-body">{children}</div>

        {footer && <div className="lg-modal-footer">{footer}</div>}

        {overlay}
      </div>
    </div>
  );
}
