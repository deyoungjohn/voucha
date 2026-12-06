import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { DevelopersView } from "@/components/app-shell/DevelopersView";

export default function DevelopersPage() {
  return (
    <>
      <AppPageHeader
        title="Developers & MCP"
        description="Plug Voucha into Claude, Cursor, or your own Solana copy-trading bot in under two minutes."
        action={
          <Link href="/docs" className="btn btn-sm">
            Full Docs
          </Link>
        }
      />
      <DevelopersView />
    </>
  );
}
