import { cookies } from "next/headers";
import type { Metadata } from "next";
import { AppSidebar, MobileAppNav } from "@/components/app-shell/AppSidebar";
import { SIDEBAR_COOKIE } from "@/components/app-shell/sidebar-cookie";

export const metadata: Metadata = {
  title: "Voucha — Solana Veracity Terminal",
  description:
    "Audit Solana wallet PnL provenance, verify screenshots, inspect onchain attestations, and gate copy-trade bots.",
};

export default function AppSectionLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = cookies();
  const initialCollapsed = cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed";

  return (
    <div className="shell-root">
      <AppSidebar initialCollapsed={initialCollapsed} />
      <div className="shell-main-col">
        <MobileAppNav />
        <div className="shell-content-frame">
          <main className="shell-main">{children}</main>
        </div>
      </div>
    </div>
  );
}
