"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { GlassMenu } from "@/components/liquid-glass/GlassMenu";
import { usePrivyAvailable } from "@/components/PrivyClientProvider";
import { ShellIcon } from "./icons";
import { FOOTER_APP_NAV, MAIN_APP_NAV, type AppNavItem } from "./nav";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";

function looksLikeSolanaAddress(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value.trim());
}

function shortenAddress(addr: string, head = 4, tail = 4): string {
  if (!addr || addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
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

function PrivyWalletStatusCard({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { wallets: solWallets } = useSolanaWallets();
  const [copied, setCopied] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const externalSolWallet = solWallets.find(
    (w) => !w.standardWallet?.name?.toLowerCase().includes("privy"),
  );
  const activeSolWallet = externalSolWallet ?? solWallets[0];
  const walletName = activeSolWallet?.standardWallet?.name ?? null;
  const emailLabel = user?.email?.address ?? user?.google?.email ?? null;
  const walletAddr = activeSolWallet?.address ?? null;

  const isConnected = ready && authenticated;
  const dotColor = !ready
    ? "var(--warn)"
    : isConnected
      ? "var(--verified)"
      : "var(--ink-muted)";

  const pillTitle = !ready
    ? "Connecting..."
    : isConnected
      ? walletAddr
        ? shortenAddress(walletAddr, 4, 4)
        : emailLabel ?? "Wallet Connected"
      : "Connect Wallet";

  const pillSub = !ready
    ? "Checking session"
    : isConnected
      ? externalSolWallet && walletName
        ? `${walletName} · Solana`
        : emailLabel && walletAddr
          ? emailLabel
          : "Connected · Solana"
      : "Not connected";

  const handleCopy = () => {
    if (!walletAddr) return;
    void navigator.clipboard?.writeText(walletAddr);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleLogout = async (close: () => void) => {
    setLoggingOut(true);
    try {
      await logout();
      await fetch("/api/v1/agent/settings/privy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect" }),
      }).catch(() => undefined);
      close();
      onNavigate?.();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <GlassMenu
      placement="up-left"
      ariaLabel="Wallet connection and account menu"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={isConnected || !ready ? toggle : () => login()}
          aria-expanded={open}
          title={collapsed ? `${pillTitle} (${pillSub})` : undefined}
          className={`shell-account-btn ${collapsed ? "shell-account-btn-collapsed" : ""}`}
        >
          <span className="status-dot" style={{ background: dotColor, flexShrink: 0 }} />
          {!collapsed && (
            <>
              <span className="shell-account-meta">
                <span className="shell-account-title">{pillTitle}</span>
                <span className="shell-account-sub">{pillSub}</span>
              </span>
              <ShellIcon name="chevronUp" size={15} />
            </>
          )}
        </button>
      )}
    >
      {({ close }) => (
        <div>
          <div className="shell-popover-row">
            <span>Status</span>
            <span style={{ color: isConnected ? "#4ade80" : "var(--ink-secondary)", fontWeight: 500 }}>
              {isConnected ? "Connected" : "Disconnected"}
            </span>
          </div>
          {walletAddr && (
            <div className="shell-popover-row">
              <span>Wallet</span>
              <button
                type="button"
                onClick={handleCopy}
                className="mono"
                style={{
                  background: "none",
                  border: "none",
                  padding: 0,
                  color: "var(--ink)",
                  fontSize: "12px",
                  cursor: "pointer",
                  fontWeight: 500,
                }}
                title="Copy Solana address"
              >
                {copied ? "Copied!" : shortenAddress(walletAddr, 6, 4)}
              </button>
            </div>
          )}
          {emailLabel && (
            <div className="shell-popover-row">
              <span>Account</span>
              <span style={{ fontWeight: 500, maxWidth: "140px", overflow: "hidden", textOverflow: "ellipsis" }}>
                {emailLabel}
              </span>
            </div>
          )}
          <div className="shell-popover-row">
            <span>Data</span>
            <span style={{ fontWeight: 500 }}>CoinGecko API</span>
          </div>

          {!isConnected ? (
            <button
              type="button"
              onClick={() => {
                close();
                login();
              }}
              className="btn btn-primary btn-sm"
              style={{ width: "100%", marginTop: "10px" }}
            >
              Sign In / Connect Wallet
            </button>
          ) : (
            <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
              <Link
                href="/app/settings"
                onClick={() => {
                  close();
                  onNavigate?.();
                }}
                className="btn btn-sm"
                style={{ flex: 1 }}
              >
                Settings
              </Link>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleLogout(close)}
                className="btn btn-sm"
                style={{ flex: 1, color: "#f87171" }}
              >
                {loggingOut ? "..." : "Sign Out"}
              </button>
            </div>
          )}
        </div>
      )}
    </GlassMenu>
  );
}

function WalletStatusCard({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const privyAvailable = usePrivyAvailable();
  if (privyAvailable) {
    return <PrivyWalletStatusCard collapsed={collapsed} onNavigate={onNavigate} />;
  }

  return (
    <Link
      href="/app/settings"
      onClick={onNavigate}
      title={collapsed ? "Connect Wallet" : undefined}
      className={`shell-account-btn ${collapsed ? "shell-account-btn-collapsed" : ""}`}
      style={{ textDecoration: "none" }}
    >
      <span className="status-dot" style={{ background: "var(--ink-muted)", flexShrink: 0 }} />
      {!collapsed && (
        <>
          <span className="shell-account-meta">
            <span className="shell-account-title">Connect Wallet</span>
            <span className="shell-account-sub">Not connected</span>
          </span>
          <ShellIcon name="chevronUp" size={15} />
        </>
      )}
    </Link>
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
      {/* Brand header — icon followed by Voucha wordmark */}
      <div className={`shell-brand-row ${collapsed ? "shell-brand-row-collapsed" : ""}`}>
        <Link href="/" onClick={onNavigate} className="shell-brand-link" aria-label="Voucha Home">
          <span className="logo-tile">
            <img src="/voucha.svg" alt="" />
          </span>
          {!collapsed && <span className="shell-brand-name">Voucha</span>}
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
              ? "Press Enter to check this wallet."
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

      {/* Bottom Footer Nav & Wallet Connection Pill */}
      <div className="shell-sidebar-bottom">
        <SidebarNavList items={FOOTER_APP_NAV} collapsed={collapsed} onNavigate={onNavigate} />
        <WalletStatusCard collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function AppSidebar({ initialCollapsed }: { initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=${
        60 * 60 * 24 * 365
      }; SameSite=Lax`;
      return next;
    });
  };

  return (
    <aside className="shell-desktop-aside" aria-label="Primary application sidebar">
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
        <Link href="/" className="shell-brand-link" aria-label="Voucha Home">
          <span className="logo-tile">
            <img src="/voucha.svg" alt="" />
          </span>
          <span className="shell-brand-name">Voucha</span>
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
        <div
          className="shell-drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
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
