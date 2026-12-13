import type { Metadata } from "next";
import { Barlow, Martian_Mono } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

// The font variables sit on <html>: the terminal tokens live on :root and read them from there.
// Barlow for words, Martian Mono for every figure, label and the ticker.
const barlow = Barlow({ variable: "--font-barlow", subsets: ["latin"], weight: ["400", "500", "600"], display: "swap" });
const martian = Martian_Mono({ variable: "--font-martian", subsets: ["latin"], display: "swap" });

const description = "Summarise a CSV export of events in your browser: events, value, segments and the trend for the last 24 hours, 7 or 30 days. Nothing is uploaded.";

export const metadata: Metadata = {
  title: "Signal Ledger | Bookchaowalit",
  description,
  keywords: ["analytics dashboard", "csv", "bookchaowalit"],
  authors: [{ name: "Bookchaowalit", url: "https://bookchaowalit.com" }],
  creator: "Bookchaowalit",
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  openGraph: { type: "website", locale: "en_US", url: "/", title: "Signal Ledger | Bookchaowalit", description, siteName: "Bookchaowalit" },
  twitter: { card: "summary_large_image", title: "Signal Ledger | Bookchaowalit", description },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${barlow.variable} ${martian.variable}`}>
      <body>{children}</body>
    </html>
  );
}
