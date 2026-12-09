"use client";

import React, { Component, createContext, useContext } from "react";
import { PrivyProvider } from "@privy-io/react-auth";

const PrivyAvailabilityContext = createContext(false);

export function usePrivyAvailable(): boolean {
  return useContext(PrivyAvailabilityContext);
}

function isValidPrivyAppId(appId: string): boolean {
  const trimmed = appId.trim();
  if (!trimmed) return false;
  if (trimmed.includes("YOUR_") || trimmed.includes("<") || trimmed.includes(" ")) return false;
  return /^c[a-z0-9]{16,}$/i.test(trimmed);
}

class PrivyErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export function PrivyClientProvider({
  appId,
  children,
}: {
  appId?: string;
  children: React.ReactNode;
}) {
  const resolvedAppId = (appId ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "").trim();

  if (!isValidPrivyAppId(resolvedAppId)) {
    return (
      <PrivyAvailabilityContext.Provider value={false}>
        {children}
      </PrivyAvailabilityContext.Provider>
    );
  }

  return (
    <PrivyErrorBoundary
      fallback={
        <PrivyAvailabilityContext.Provider value={false}>
          {children}
        </PrivyAvailabilityContext.Provider>
      }
    >
      <PrivyAvailabilityContext.Provider value={true}>
        <PrivyProvider
          appId={resolvedAppId}
          config={{
            loginMethods: ["email", "google", "passkey", "wallet"],
            appearance: {
              theme: "dark",
              accentColor: "#6366f1",
              walletChainType: "solana-only",
              showWalletLoginFirst: false,
            },
            embeddedWallets: {
              solana: {
                createOnLogin: "all-users",
              },
            },
          }}
        >
          {children}
        </PrivyProvider>
      </PrivyAvailabilityContext.Provider>
    </PrivyErrorBoundary>
  );
}
