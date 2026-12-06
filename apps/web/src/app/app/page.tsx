import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { VouchaDashboard } from "@/components/VouchaDashboard";

export default function AppHomePage() {
  return (
    <>
      <AppPageHeader
        title="Check a Wallet"
        description="Paste any Solana wallet or upload a PnL screenshot to see if the profits are real and copyable."
        action={
          <Link href="/app/leaderboard" className="btn btn-sm">
            View Leaderboard
          </Link>
        }
      />
      <VouchaDashboard />
    </>
  );
}
