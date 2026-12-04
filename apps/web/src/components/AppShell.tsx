import Link from "next/link";
import React from "react";
import { ThemeToggle } from "./ThemeToggle";

interface AppShellProps {
  activePath: "/app";
  children: React.ReactNode;
}

/**
 * In-app shell for `/app` and future application routes.
 * Renders compact navigation with logo mark only (no wordmark), ThemeToggle, and NO site footer.
 */
export function AppShell({ activePath, children }: AppShellProps) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--screen)" }}>
      <header className="app-header">
        <div className="container header-inner">
          <div className="header-left">
            <Link href="/" className="logo-tile" aria-label="Back to landing page">
              <img src="/voucha.svg" alt="Voucha" />
            </Link>
            <nav className="nav-links" aria-label="Application navigation">
              <Link
                href="/app"
                className={`nav-link ${activePath === "/app" ? "nav-link-active" : ""}`}
              >
                Audit Terminal
              </Link>
            </nav>
          </div>
          <div className="header-actions">
            <Link href="/user-guide" className="nav-link">
              User Guide
            </Link>
            <Link href="/docs" className="nav-link">
              Docs
            </Link>
            <ThemeToggle variant="circle" start="top-right" />
          </div>
        </div>
      </header>

      <main className="app-screen">{children}</main>
    </div>
  );
}
