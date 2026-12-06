import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { VouchaDashboard } from "@/components/VouchaDashboard";

export default function AppHomePage() {
  return (
    <>
      <AppPageHeader
        title="Audit Terminal"
        description="Verify any Solana wallet or uploaded PnL screenshot against Dual-Gate provenance (ORPR) and copyability latency."
        action={
          <>
            <Link href="/app/leaderboard" className="btn btn-sm">
              Open Leaderboard
            </Link>
            <Link href="/app/copy-gate" className="btn btn-primary btn-sm">
              Test Copy-Gate
            </Link>
          </>
        }
      />
      <VouchaDashboard />
    </>
  );
}
