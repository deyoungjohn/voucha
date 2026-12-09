"use client";

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type VouchaTraceKind =
  | "thinking"
  | "search"
  | "read"
  | "run"
  | "message"
  | "warn"
  | "blocked";

export interface VouchaActivityItem {
  id: string;
  kind: VouchaTraceKind;
  label: string;
  detail: string;
  meta?: string;
}

export interface AgentActivityProps {
  items: VouchaActivityItem[];
  status: "working" | "complete";
  durationSec?: number;
  activeLabel?: string;
  defaultOpen?: boolean;
  collapseOnComplete?: boolean;
  maxHeight?: number;
}

function formatDuration(sec: number): string {
  const safe = Math.max(0.1, sec);
  if (safe < 10) return `${safe.toFixed(1)}s`;
  const rounded = Math.round(safe);
  if (rounded < 60) return `${rounded}s`;
  const mins = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}

/**
 * BeUI-inspired Agent Activity disclosure & live trace stream
 * (modeled after beui.dev/components/agents/agent-activity).
 */
export function AgentActivity({
  items,
  status,
  durationSec = 0,
  activeLabel = "Running the agent trace…",
  defaultOpen = true,
  collapseOnComplete = false,
  maxHeight = 260,
}: AgentActivityProps) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const contentId = `${baseId}-content`;
  const contentRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const prevStatusRef = useRef(status);

  const [open, setOpen] = useState<boolean>(defaultOpen);
  const [contentHeight, setContentHeight] = useState<number>(0);

  useEffect(() => {
    if (prevStatusRef.current === "working" && status === "complete") {
      if (collapseOnComplete) setOpen(false);
    }
    prevStatusRef.current = status;
  }, [status, collapseOnComplete]);

  useLayoutEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    const measure = () => setContentHeight(node.scrollHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [items.length]);

  const working = status === "working";
  const expanded = working || open;
  const capped = contentHeight > maxHeight;
  const viewportHeight = expanded
    ? Math.min(Math.max(contentHeight, working ? 120 : 0), maxHeight)
    : 0;

  const reasoningCount = items.filter(
    (i) => i.kind === "thinking" || i.kind === "message",
  ).length;
  const toolCount = Math.max(0, items.length - reasoningCount);

  const summaryText =
    toolCount > 0
      ? `${toolCount} tool ${toolCount === 1 ? "call" : "calls"} · ${reasoningCount} reasoning ${reasoningCount === 1 ? "step" : "steps"}${durationSec > 0 ? ` · ${formatDuration(durationSec)}` : ""}`
      : `Completed ${items.length} ${items.length === 1 ? "step" : "steps"}${durationSec > 0 ? ` · ${formatDuration(durationSec)}` : ""}`;

  const maskImage =
    capped && expanded
      ? working
        ? "linear-gradient(to bottom, transparent, black 12px)"
        : "linear-gradient(to bottom, transparent, black 10px, black calc(100% - 10px), transparent)"
      : undefined;

  return (
    <div
      className="beui-activity"
      data-state={working ? "working" : expanded ? "open" : "closed"}
      aria-busy={working}
    >
      {working ? (
        <div id={triggerId} role="status" className="beui-activity-trigger beui-activity-working">
          <span className="beui-pulse-dot" aria-hidden="true" />
          <span className="beui-shimmer-text">{activeLabel}</span>
        </div>
      ) : (
        <button
          id={triggerId}
          type="button"
          className="beui-activity-trigger beui-activity-btn"
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next) {
              requestAnimationFrame(() => viewportRef.current?.scrollTo({ top: 0 }));
            }
          }}
        >
          <span className="beui-summary-text">{summaryText}</span>
          <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
            className={`beui-chevron ${expanded ? "is-open" : ""}`}
          >
            <path d="M4.25 6.25L8 10l3.75-3.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      <div
        id={contentId}
        role="region"
        aria-labelledby={triggerId}
        className="beui-disclosure"
        style={{ height: `${viewportHeight}px`, opacity: expanded ? 1 : 0 }}
      >
        <div
          ref={viewportRef}
          className={`beui-viewport ${capped && expanded && !working ? "is-scrollable" : ""}`}
          style={{
            height: `${viewportHeight}px`,
            maskImage,
            WebkitMaskImage: maskImage,
          }}
        >
          <div ref={contentRef} role="list" className="beui-list">
            {items.map((item, idx) => (
              <div
                key={item.id}
                role="listitem"
                className={`beui-row beui-row-${item.kind}`}
                style={{ animationDelay: `${Math.min(idx * 45, 240)}ms` }}
              >
                <div className="beui-row-body">
                  <div className="beui-row-head">
                    <span className="beui-row-label">{item.label}</span>
                    {item.meta && <span className="beui-row-meta">{item.meta}</span>}
                  </div>
                  <div className="beui-row-detail">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
