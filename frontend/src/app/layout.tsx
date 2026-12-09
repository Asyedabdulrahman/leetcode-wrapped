import type { Metadata, Viewport } from "next";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://leetwrapped.in";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "LeetCode Wrapped - Your Year in Code",
    template: "%s | LeetCode Wrapped",
  },
  description:
    "Type a LeetCode username or paste your profile URL. Replay your year in code as an interactive story—submissions, streaks, languages, contest rating—and export a 1080×1920 Wrapped card.",
  keywords: [
    "LeetCode Wrapped",
    "LeetCode Year in Review",
    "LeetCode Recap",
    "LeetCode Stats Card",
    "LeetCode 2026",
    "DSA Wrapped",
    "Coding Wrapped",
  ],
  authors: [{ name: "Syed Abdul Rahman", url: "https://syedportfoliio.vercel.app/" }],
  creator: "Syed Abdul Rahman",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    title: "LeetCode Wrapped - Your Year in Code",
    description:
      "Replay your year on LeetCode as an interactive story with streaks, languages, contest rating, and shareable 1080×1920 cards.",
    url: SITE_URL,
    siteName: "LeetCode Wrapped",
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "LeetCode Wrapped - Your Year in Code",
    description:
      "Type any LeetCode username and get your year in code as an interactive story & shareable 1080×1920 card.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d0d0d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "LeetCode Wrapped",
    url: SITE_URL,
    description:
      "Replay your LeetCode year in code as an interactive story with submissions, streaks, top languages, contest rating, and shareable 1080x1920 cards.",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    author: {
      "@type": "Person",
      name: "Syed Abdul Rahman",
      url: "https://syedportfoliio.vercel.app/",
    },
  };

  return (
    <html lang="en">
      <body className="min-h-dvh" suppressHydrationWarning>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        {children}
      </body>
    </html>
  );
}
