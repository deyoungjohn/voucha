import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { AttestationsView } from "@/components/app-shell/AttestationsView";

export default function AttestationsPage() {
  return (
    <>
      <AppPageHeader
        title="Attestations & Blinks"
        description="Inspect deterministic 117-byte Solana Verdict PDAs, Memo v1 receipts, and shareable Solana Actions Blinks."
        action={
          <Link href="/actions.json" className="btn btn-sm">
            View actions.json
          </Link>
        }
      />
      <AttestationsView />
    </>
  );
}
