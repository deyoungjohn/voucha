import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { CopyGateView } from "@/components/app-shell/CopyGateView";

export default function CopyGatePage() {
  return (
    <>
      <AppPageHeader
        title="Copy-Trade Gate"
        description="Test how Voucha automatically blocks fake-PnL wallets and fast snipers before your bot buys."
        action={
          <Link href="/app/developers" className="btn btn-sm">
            Bot Setup
          </Link>
        }
      />
      <CopyGateView />
    </>
  );
}
