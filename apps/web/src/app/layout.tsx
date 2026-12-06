import type { Metadata } from "next";
import "@fontsource-variable/inter";
import { GlassStyles } from "@/components/liquid-glass/glass-layer";
import "./globals.css";

export const metadata: Metadata = {
  title: "Voucha — Solana Smart-Money Veracity Agent & Copy-Trade Gate",
  description:
    "Separate real, copyable Solana DEX profit from fake screenshots, dev handoffs, wash loops, and uncopyable snipers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>
        <GlassStyles />
        {children}
      </body>
    </html>
  );
}
