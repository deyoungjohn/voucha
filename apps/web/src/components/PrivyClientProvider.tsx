"use client";

import React, { createContext, useContext } from "react";
import { PrivyProvider } from "@privy-io/react-auth";

const PrivyAvailabilityContext = createContext(false);

export function usePrivyAvailable(): boolean {
  return useContext(PrivyAvailabilityContext);
}

export function PrivyClientProvider({
  appId,
  children,
}: {
  appId?: string;
  children: React.ReactNode;
}) {
  const resolvedAppId = (appId ?? process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "").trim();

  if (!resolvedAppId) {
    return (
      <PrivyAvailabilityContext.Provider value={false}>
        {children}
      </PrivyAvailabilityContext.Provider>
    );
  }

  return (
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
  );
}
