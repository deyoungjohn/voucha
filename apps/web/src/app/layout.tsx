import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Voucha — Solana Smart-Money Veracity Agent & Copy-Trade Gate",
  description:
    "Separate organic, copyable Solana DEX profit from transfer-seeded supply, dev handoffs, wash loops, and uncopyable snipers using CoinGecko Solana wallet endpoints.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
