import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { LeaderboardView } from "@/components/app-shell/LeaderboardView";

export default function LeaderboardPage() {
  return (
    <>
      <AppPageHeader
        title="Leaderboard"
        description="See which Solana traders actually make copyable profits — and which ones are faking it."
        action={
          <Link href="/app" className="btn btn-primary btn-sm">
            Check a Wallet
          </Link>
        }
      />
      <LeaderboardView />
    </>
  );
}
