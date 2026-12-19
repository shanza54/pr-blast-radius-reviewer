import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import "./globals.css";

const geistMono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-geist-mono",
  display: "swap",
  fallback: [
    "Geist Mono Variable",
    "ui-monospace",
    "SFMono-Regular",
    "SF Mono",
    "Menlo",
    "Consolas",
    "monospace",
  ],
});

export const metadata: Metadata = {
  title: "BlastRadius · PR Impact Workbench",
  description:
    "Archival-cartographic workbench that maps the downstream blast radius of a Pull Request before merge.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={geistMono.variable}>
      <body className="font-mono antialiased bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden selection:bg-[var(--bg-selected-row)] selection:text-[var(--ink-primary)]">
        {children}
      </body>
    </html>
  );
}
