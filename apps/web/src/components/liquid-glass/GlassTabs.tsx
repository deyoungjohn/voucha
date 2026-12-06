"use client";

import React from "react";

export interface GlassTabOption<T extends string> {
  value: T;
  label: React.ReactNode;
  dotColor?: string;
}

export function GlassTabs<T extends string>({
  options,
  value,
  onValueChange,
  ariaLabel,
}: {
  options: readonly GlassTabOption<T>[];
  value: T;
  onValueChange: (val: T) => void;
  ariaLabel: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="lg-tabs-rail">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onValueChange(opt.value)}
            className={`lg-tab-btn ${active ? "lg-tab-btn-active" : ""}`}
          >
            {opt.dotColor && (
              <span className="status-dot" style={{ background: opt.dotColor }} />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
