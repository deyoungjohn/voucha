import Link from "next/link";
import { AppPageHeader } from "@/components/app-shell/AppPageHeader";
import { AttestationsView } from "@/components/app-shell/AttestationsView";

export default function AttestationsPage() {
  return (
    <>
      <AppPageHeader
        title="Proofs & Blinks"
        description="Generate shareable Solana Blink proof cards and verify permanent onchain audit receipts."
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
