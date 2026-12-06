import Link from "next/link";
import React from "react";

interface ExternalShellProps {
  activePath: "/" | "/user-guide" | "/docs";
  hideFooter?: boolean;
  children: React.ReactNode;
}

export function ExternalShell({ activePath, hideFooter = false, children }: ExternalShellProps) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="site-header">
        <div className="container header-inner">
          <div className="header-left">
            <Link href="/" className="logo-tile" aria-label="Voucha Home">
              <img src="/voucha.svg" alt="Voucha" />
            </Link>
            <nav className="nav-links" aria-label="Main navigation">
              <Link
                href="/user-guide"
                className={`nav-link ${activePath === "/user-guide" ? "nav-link-active" : ""}`}
              >
                User Guide
              </Link>
              <Link
                href="/docs"
                className={`nav-link ${activePath === "/docs" ? "nav-link-active" : ""}`}
              >
                Docs
              </Link>
            </nav>
          </div>
          <div className="header-actions">
            <Link href="/app" className="btn btn-contrast btn-sm">
              Launch App
            </Link>
          </div>
        </div>
      </header>

      <main style={{ flex: 1 }}>{children}</main>

      {!hideFooter && (
        <footer className="site-footer">
          <div className="container">
            <div className="footer-grid">
              <div>
                <Link
                  href="/"
                  className="logo-tile"
                  aria-label="Voucha Home"
                  style={{ marginBottom: "14px" }}
                >
                  <img src="/voucha.svg" alt="Voucha" />
                </Link>
                <p style={{ fontSize: "13.5px", color: "var(--ink-secondary)", maxWidth: "36ch" }}>
                  Autonomous Solana smart-money veracity agent and copy-trade gate across
                  CoinGecko-indexed Solana launchpads.
                </p>
              </div>
              <div>
                <div className="footer-heading">Product</div>
                <ul className="footer-list">
                  <li>
                    <Link href="/app">Audit Terminal</Link>
                  </li>
                  <li>
                    <Link href="/user-guide">User Guide</Link>
                  </li>
                  <li>
                    <Link href="/docs">Documentation</Link>
                  </li>
                </ul>
              </div>
              <div>
                <div className="footer-heading">Protocols</div>
                <ul className="footer-list">
                  <li>
                    <Link href="/docs#mcp">MCP Server</Link>
                  </li>
                  <li>
                    <Link href="/docs#blinks">Solana Actions &amp; Blinks</Link>
                  </li>
                  <li>
                    <Link href="/docs#x402">Solana x402 Gate</Link>
                  </li>
                </ul>
              </div>
              <div>
                <div className="footer-heading">Endpoints</div>
                <ul className="footer-list">
                  <li>
                    <a href="/actions.json" target="_blank" rel="noreferrer">
                      actions.json
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://docs.coingecko.com/reference/onchain-wallets-overview"
                      target="_blank"
                      rel="noreferrer"
                    >
                      CoinGecko Wallet API
                    </a>
                  </li>
                </ul>
              </div>
            </div>

            <div className="footer-bottom">
              <span>Long Tail: a CoinGecko API Hackathon on Solana</span>
              <span>
                Market &amp; wallet data powered by{" "}
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  CoinGecko API
                </a>
              </span>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
