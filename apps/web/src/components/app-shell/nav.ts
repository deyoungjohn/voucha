import type { ShellIconName } from "./icons";

export interface AppNavItem {
  href: string;
  label: string;
  icon: ShellIconName;
  external?: boolean;
}

export const MAIN_APP_NAV: readonly AppNavItem[] = [
  { href: "/app", label: "Voucha Agent", icon: "bot" },
  { href: "/app/settings", label: "Agent Settings", icon: "settings" },
  { href: "/app/copy-gate", label: "Copy-Trade Gate", icon: "shield" },
  { href: "/app/leaderboard", label: "Monitored Wallets", icon: "leaderboard" },
  { href: "/app/attestations", label: "Onchain Proofs", icon: "terminal" },
  { href: "/app/developers", label: "MCP & x402 API", icon: "code" },
];

export const FOOTER_APP_NAV: readonly AppNavItem[] = [
  { href: "/user-guide", label: "User Guide", icon: "book" },
  { href: "/docs", label: "Docs", icon: "fileText" },
];
