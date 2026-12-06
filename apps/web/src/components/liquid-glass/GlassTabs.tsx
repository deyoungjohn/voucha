"use client";

import React from "react";
import { GlassLens } from "./glass-lens";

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
    <div
      role="tablist"
      aria-label={ariaLabel}
      data-glass-host=""
      className="lg-tabs-rail"
    >
      <GlassLens value={value} />
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onValueChange(opt.value)}
            className={`lg-tab-btn ${selected ? "lg-tab-btn-active" : ""}`}
          >
            {selected && (
              <span aria-hidden="true" data-glass-highlight="" className="lg-tab-highlight" />
            )}
            <span className="lg-tab-content">
              {opt.dotColor && (
                <span className="status-dot" style={{ background: opt.dotColor }} />
              )}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
