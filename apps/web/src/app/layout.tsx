import type { Metadata } from "next";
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
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
