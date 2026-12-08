import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { VouchaDashboard } from "@/components/VouchaDashboard";

export default function AppHomePage() {
  return (
    <>
      <AppPageHeader
        title="Voucha Agent"
        description="Autonomous Solana veracity agent—research any wallet or PnL screenshot via CoinGecko API, enforce copy-trade guardrails, and route bounded Jupiter quotes or block staged PnL."
        action={
          <Link href="/app/copy-gate" className="btn btn-sm">
            Copy-Trade Gate
          </Link>
        }
      />
      <VouchaDashboard />
    </>
  );
}
