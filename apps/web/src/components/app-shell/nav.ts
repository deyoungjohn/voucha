import type { ShellIconName } from "./icons";

export interface AppNavItem {
  href: string;
  label: string;
  icon: ShellIconName;
  external?: boolean;
}

export const MAIN_APP_NAV: readonly AppNavItem[] = [
  { href: "/app", label: "Audit Terminal", icon: "terminal" },
  { href: "/app/leaderboard", label: "Leaderboard", icon: "leaderboard" },
  { href: "/app/attestations", label: "Attestations & Blinks", icon: "shield" },
  { href: "/app/copy-gate", label: "Copy-Trade Gate", icon: "bot" },
  { href: "/app/developers", label: "Developers & MCP", icon: "code" },
];

export const FOOTER_APP_NAV: readonly AppNavItem[] = [
  { href: "/user-guide", label: "User Guide", icon: "book" },
  { href: "/docs", label: "Docs", icon: "fileText" },
];
