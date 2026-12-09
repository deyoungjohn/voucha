"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  useDelegatedActions,
  usePrivy,
  useSolanaWallets,
  type WalletWithMetadata,
} from "@privy-io/react-auth";
import { GlassButton } from "@/components/liquid-glass/GlassButton";
import { usePrivyAvailable } from "@/components/PrivyClientProvider";

function shorten(addr: string, head = 6, tail = 4): string {
  if (!addr || addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function PrivyInnerControl({
  onSynced,
  onBanner,
}: {
  onSynced: () => Promise<void>;
  onBanner: (banner: { kind: "ok" | "err"; text: string }) => void;
}) {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { ready: solReady, wallets: solWallets, createWallet } = useSolanaWallets();
  const { delegateWallet, revokeWallets } = useDelegatedActions();
  const [busy, setBusy] = useState<string | null>(null);
  const lastSyncedAddr = useRef<string | null>(null);

  const embeddedSolWallet = solWallets.find((w) => w.walletClientType === "privy") ?? solWallets[0];
  const isDelegated = Boolean(
    user?.linkedAccounts?.find(
      (account): account is WalletWithMetadata =>
        account.type === "wallet" &&
        account.chainType === "solana" &&
        Boolean(account.delegated),
    ),
  );
  const emailLabel = user?.email?.address ?? user?.google?.email ?? null;

  // Auto-create embedded Solana wallet if authenticated via email/passkey and none exists yet
  useEffect(() => {
    if (!ready || !solReady || !authenticated) return;
    if (embeddedSolWallet?.address) {
      if (lastSyncedAddr.current !== `${embeddedSolWallet.address}:${isDelegated}`) {
        lastSyncedAddr.current = `${embeddedSolWallet.address}:${isDelegated}`;
        void fetch("/api/v1/agent/settings/privy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "link",
            privyWalletAddress: embeddedSolWallet.address,
            privyEmail: emailLabel,
            delegated: isDelegated,
          }),
        }).then(() => onSynced());
      }
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const created = await createWallet();
        if (!cancelled && created?.address) {
          await fetch("/api/v1/agent/settings/privy", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "link",
              privyWalletAddress: created.address,
              privyEmail: emailLabel,
              delegated: false,
            }),
          });
          await onSynced();
        }
      } catch {
        // User can manually trigger or use Isolated Session Vault
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, solReady, authenticated, embeddedSolWallet?.address, isDelegated, emailLabel, createWallet, onSynced]);

  const handleDelegate = async () => {
    if (!embeddedSolWallet?.address) return;
    setBusy("delegate");
    try {
      await delegateWallet({
        address: embeddedSolWallet.address,
        chainType: "solana",
      });
      await fetch("/api/v1/agent/settings/privy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delegate",
          privyWalletAddress: embeddedSolWallet.address,
          privyEmail: emailLabel,
          delegated: true,
        }),
      });
      await onSynced();
      onBanner({
        kind: "ok",
        text: `Approved Privy TEE delegation on ${shorten(embeddedSolWallet.address)}.`,
      });
    } catch (err) {
      onBanner({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : "Privy delegation modal was dismissed or requires Server Signers enabled in Privy Dashboard.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRevokePrivy = async () => {
    setBusy("revoke");
    try {
      await revokeWallets();
      await fetch("/api/v1/agent/settings/privy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke",
          privyWalletAddress: embeddedSolWallet?.address ?? null,
        }),
      });
      await onSynced();
      onBanner({
        kind: "ok",
        text: "Revoked Privy TEE delegation immediately.",
      });
    } catch (err) {
      onBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Could not revoke Privy delegation.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleLogout = async () => {
    setBusy("logout");
    try {
      await logout();
      await fetch("/api/v1/agent/settings/privy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect" }),
      });
      lastSyncedAddr.current = null;
      await onSynced();
    } finally {
      setBusy(null);
    }
  };

  if (!ready) {
    return (
      <GlassButton variant="primary" size="sm" disabled>
        Loading Privy...
      </GlassButton>
    );
  }

  if (!authenticated) {
    return (
      <GlassButton variant="primary" size="sm" onClick={() => login()}>
        Sign In with Email / Passkey
      </GlassButton>
    );
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
      <span className="settings-pill settings-pill-accent">
        {emailLabel ? `${emailLabel}` : "Privy Signed In"}
        {embeddedSolWallet?.address ? ` · ${shorten(embeddedSolWallet.address)}` : ""}
      </span>

      {embeddedSolWallet?.address && !isDelegated && (
        <GlassButton
          variant="primary"
          size="sm"
          disabled={busy !== null}
          onClick={handleDelegate}
        >
          {busy === "delegate" ? "Approving..." : "Approve Privy TEE Signer"}
        </GlassButton>
      )}

      {isDelegated && (
        <GlassButton
          variant="default"
          size="sm"
          disabled={busy !== null}
          onClick={handleRevokePrivy}
        >
          {busy === "revoke" ? "Revoking..." : "Revoke Privy TEE"}
        </GlassButton>
      )}

      <button
        type="button"
        className="settings-inline-btn"
        disabled={busy !== null}
        onClick={handleLogout}
      >
        Sign Out
      </button>
    </div>
  );
}

export function PrivyOnboardingControl({
  onSynced,
  onBanner,
  showUnavailableHint = false,
}: {
  onSynced: () => Promise<void>;
  onBanner: (banner: { kind: "ok" | "err"; text: string }) => void;
  showUnavailableHint?: boolean;
}) {
  const available = usePrivyAvailable();
  if (!available) {
    if (!showUnavailableHint) return null;
    return (
      <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <GlassButton variant="primary" size="sm" disabled>
          Sign In with Email / Passkey
        </GlassButton>
        <span style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
          Requires NEXT_PUBLIC_PRIVY_APP_ID on server
        </span>
      </div>
    );
  }
  return <PrivyInnerControl onSynced={onSynced} onBanner={onBanner} />;
}
