import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://leetwrapped.in"),
  title: "LeetCode Wrapped — your year in code",
  description:
    "Type a LeetCode username. We replay your year as a story: submissions, streaks, contests, languages. Then you get a card to share.",
  openGraph: {
    title: "LeetCode Wrapped — your year in code",
    description: "Your year on LeetCode, replayed as a story with a card to share.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d0d0d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
