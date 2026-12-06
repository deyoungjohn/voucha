import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { LeaderboardView } from "@/components/app-shell/LeaderboardView";

export default function LeaderboardPage() {
  return (
    <>
      <AppPageHeader
        title="Leaderboard"
        description="Two-sided veracity index ranking copyable organic traders against transfer-seeded, wash-loop, and sniper wallets."
        action={
          <Link href="/app" className="btn btn-primary btn-sm">
            Audit New Wallet
          </Link>
        }
      />
      <LeaderboardView />
    </>
  );
}
