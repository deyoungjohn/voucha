import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { CopyGateView } from "@/components/app-shell/CopyGateView";

export default function CopyGatePage() {
  return (
    <>
      <AppPageHeader
        title="Copy-Trade Gate"
        description="Simulate pre-trade bot gating against GET /api/v1/gate/[wallet] with bounded Jupiter swap caps and copy-latency checks."
        action={
          <Link href="/app/developers" className="btn btn-sm">
            Bot Integration Docs
          </Link>
        }
      />
      <CopyGateView />
    </>
  );
}
