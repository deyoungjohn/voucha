"use client";

import React, { useLayoutEffect, useMemo, useRef, useState } from "react";

export interface MotionPaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
}

type PageToken = number | "ellipsis-left" | "ellipsis-right";

function buildPageTokens(current: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const tokens: PageToken[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(totalPages - 1, current + 1);

  if (left > 2) tokens.push("ellipsis-left");
  for (let p = left; p <= right; p += 1) tokens.push(p);
  if (right < totalPages - 1) tokens.push("ellipsis-right");
  tokens.push(totalPages);
  return tokens;
}

/**
 * Smooth spring-animated pagination bar inspired by BeUI Motion Pagination.
 * Measures the active page button and glides a spring pill indicator between pages.
 */
export function MotionPagination({
  currentPage,
  totalItems,
  pageSize = 10,
  onPageChange,
  ariaLabel = "Table pagination",
}: MotionPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const listRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [pill, setPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const tokens = useMemo(() => buildPageTokens(safePage, totalPages), [safePage, totalPages]);

  useLayoutEffect(() => {
    const activeBtn = btnRefs.current.get(safePage);
    if (!activeBtn || !listRef.current) return;
    setPill({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  }, [safePage, tokens]);

  if (totalItems <= pageSize) return null;

  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(totalItems, safePage * pageSize);

  return (
    <nav className="motion-pagination-bar" aria-label={ariaLabel}>
      <span className="motion-pagination-meta">
        Showing {startIdx}–{endIdx} of {totalItems}
      </span>

      <div className="motion-pagination-controls">
        <button
          type="button"
          className="motion-page-nav"
          aria-label="Previous page"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>

        <div ref={listRef} className="motion-page-track">
          {pill.ready && (
            <span
              aria-hidden
              className="motion-page-pill"
              style={{
                transform: `translate3d(${pill.left}px, 0, 0)`,
                width: `${pill.width}px`,
              }}
            />
          )}
          {tokens.map((tok) =>
            typeof tok === "number" ? (
              <button
                key={tok}
                ref={(el) => {
                  if (el) btnRefs.current.set(tok, el);
                  else btnRefs.current.delete(tok);
                }}
                type="button"
                aria-current={tok === safePage ? "page" : undefined}
                className={`motion-page-btn${tok === safePage ? " is-active" : ""}`}
                onClick={() => onPageChange(tok)}
              >
                {tok}
              </button>
            ) : (
              <span key={tok} className="motion-page-ellipsis" aria-hidden>
                …
              </span>
            ),
          )}
        </div>

        <button
          type="button"
          className="motion-page-nav"
          aria-label="Next page"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>
    </nav>
  );
}
