import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { DevelopersView } from "@/components/app-shell/DevelopersView";

export default function DevelopersPage() {
  return (
    <>
      <AppPageHeader
        title="Developers & MCP"
        description="Connect AI agents via Model Context Protocol (voucha-mcp), call the x402 REST gate, or embed Solana Actions Blinks."
        action={
          <Link href="/docs" className="btn btn-sm">
            Full Reference Docs
          </Link>
        }
      />
      <DevelopersView />
    </>
  );
}
