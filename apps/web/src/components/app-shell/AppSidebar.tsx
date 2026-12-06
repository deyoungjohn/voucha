"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { ShellIcon } from "./icons";
import { FOOTER_APP_NAV, MAIN_APP_NAV, type AppNavItem } from "./nav";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";

function looksLikeSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

function SidebarNavList({
  items,
  collapsed,
  onNavigate,
  animate = false,
}: {
  items: readonly AppNavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
  animate?: boolean;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/app" ? pathname === "/app" : pathname.startsWith(href);

  return (
    <ul className="shell-nav-list">
      {items.map((item, idx) => {
        const active = isActive(item.href);
        return (
          <li
            key={item.href}
            className={animate ? "shell-row-in" : undefined}
            style={animate ? { animationDelay: `${idx * 28}ms` } : undefined}
          >
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? item.label : undefined}
              className={`shell-nav-link ${collapsed ? "shell-nav-link-collapsed" : ""} ${
                active ? "shell-nav-link-active" : ""
              }`}
            >
              <ShellIcon name={item.icon} size={17} />
              {collapsed ? (
                <span className="sr-only">{item.label}</span>
              ) : (
                <span className="shell-truncate">{item.label}</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function NetworkStatusCard({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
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

  return (
    <div ref={containerRef} className="shell-status-wrap">
      {open && (
        <div className="shell-popover-up" role="dialog" aria-label="Network and runtime info">
          <div className="shell-popover-row">
            <span>Network</span>
            <span className="mono" style={{ color: "#4ade80" }}>Solana Mainnet</span>
          </div>
          <div className="shell-popover-row">
            <span>Launchpads</span>
            <span className="mono">20 Indexed</span>
          </div>
          <div className="shell-popover-row">
            <span>x402 Gate</span>
            <span className="mono">$0.01 USDC</span>
          </div>
          <Link
            href="/app/developers"
            onClick={() => {
              setOpen(false);
              onNavigate?.();
            }}
            className="btn btn-sm"
            style={{ width: "100%", marginTop: "8px" }}
          >
            MCP &amp; API Reference
          </Link>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={collapsed ? "Solana Mainnet · 20 Launchpads" : undefined}
        className={`shell-account-btn ${collapsed ? "shell-account-btn-collapsed" : ""}`}
      >
        <span className="status-dot" style={{ background: "var(--verified)", flexShrink: 0 }} />
        {!collapsed && (
          <>
            <span className="shell-account-meta">
              <span className="shell-account-title">Solana Mainnet</span>
              <span className="shell-account-sub">CoinGecko · 20 DEXs</span>
            </span>
            <ShellIcon name="chevronUp" size={15} />
          </>
        )}
      </button>
    </div>
  );
}

function SidebarBody({
  collapsed,
  onToggle,
  onNavigate,
}: {
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const focusSearchRef = useRef(false);

  const term = query.trim().toLowerCase();
  const allNav = [...MAIN_APP_NAV, ...FOOTER_APP_NAV];
  const matches = term
    ? allNav.filter((item) => item.label.toLowerCase().includes(term))
    : MAIN_APP_NAV;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    if (looksLikeSolanaAddress(raw)) {
      router.push(`/app?wallet=${encodeURIComponent(raw)}`);
    } else if (matches.length > 0) {
      router.push(matches[0].href);
    } else {
      return;
    }
    setQuery("");
    onNavigate?.();
  };

  return (
    <div className="shell-sidebar-body">
      {/* Brand header — logo only (no wordmark) + collapse toggle */}
      <div className={`shell-brand-row ${collapsed ? "shell-brand-row-collapsed" : ""}`}>
        <Link href="/" onClick={onNavigate} className="logo-tile" aria-label="Voucha Landing">
          <img src="/voucha.svg" alt="Voucha" />
        </Link>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="shell-icon-btn"
          >
            <ShellIcon name="sidebar" size={16} />
          </button>
        )}
      </div>

      {/* Search bar (filters pages or jumps directly to wallet audit on Enter) */}
      {collapsed ? (
        <button
          type="button"
          onClick={() => {
            focusSearchRef.current = true;
            onToggle?.();
          }}
          aria-label="Search pages or wallet address"
          title="Search pages or wallet"
          className="shell-search-collapsed"
        >
          <ShellIcon name="search" size={17} />
        </button>
      ) : (
        <form role="search" onSubmit={handleSubmit} className="shell-search-form">
          <ShellIcon name="search" size={15} />
          <input
            ref={(input) => {
              if (input && focusSearchRef.current) {
                focusSearchRef.current = false;
                input.focus();
              }
            }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
            placeholder="Search pages or wallet..."
            aria-label="Search pages or Solana wallet"
            className="shell-search-input"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="shell-search-clear"
            >
              <ShellIcon name="close" size={12} />
            </button>
          )}
        </form>
      )}

      {/* Scrollable Main Navigation */}
      <div className="shell-nav-scroll">
        {matches.length === 0 ? (
          <p className="shell-empty-search">
            {looksLikeSolanaAddress(query)
              ? "Press Enter to audit this Solana wallet."
              : "No page matches your search."}
          </p>
        ) : (
          <SidebarNavList
            key={term}
            items={matches}
            collapsed={collapsed}
            onNavigate={onNavigate}
            animate={Boolean(term)}
          />
        )}
      </div>

      {/* Bottom Footer Nav & Network Card */}
      <div className="shell-sidebar-bottom">
        <SidebarNavList items={FOOTER_APP_NAV} collapsed={collapsed} onNavigate={onNavigate} />
        <NetworkStatusCard collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function AppSidebar({ initialCollapsed }: { initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <aside className="shell-desktop-aside">
      <div
        className={`shell-floating-sidebar ${
          collapsed ? "shell-floating-sidebar-collapsed" : ""
        }`}
      >
        <SidebarBody collapsed={collapsed} onToggle={toggle} />
      </div>
    </aside>
  );
}

export function MobileAppNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(min-width: 860px)");
    if (mq.matches) setOpen(false);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    mq.addEventListener("change", onChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="shell-mobile-bar-wrap">
      <div className="shell-mobile-bar">
        <Link href="/" className="logo-tile" aria-label="Voucha Home">
          <img src="/voucha.svg" alt="Voucha" />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="shell-icon-btn"
        >
          <ShellIcon name="menu" size={18} />
        </button>
      </div>

      {open && (
        <div className="shell-drawer-backdrop" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="shell-drawer-scrim" onClick={() => setOpen(false)} />
          <div className="shell-drawer-panel">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="shell-icon-btn shell-drawer-close"
            >
              <ShellIcon name="close" size={16} />
            </button>
            <SidebarBody collapsed={false} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
