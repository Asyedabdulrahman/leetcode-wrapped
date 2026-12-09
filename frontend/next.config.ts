import type { NextConfig } from "next";

// Two ways to reach the Rust API:
// 1. NEXT_PUBLIC_API_URL set (e.g. Vercel): the browser calls the API directly. No rewrite.
// 2. Not set (local dev, or Docker behind Caddy): /api/* is same-origin; in dev and in
//    the Docker image, Next.js forwards it to API_URL.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8080";
const DIRECT = !!process.env.NEXT_PUBLIC_API_URL;

const nextConfig: NextConfig = {
  // deploy/deploy.ps1 builds each release into its own folder (.next-blue / .next-green)
  // so a build never touches the files the running site is serving.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  output: process.env.VERCEL ? undefined : "standalone",
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/instructors/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  async rewrites() {
    return DIRECT ? [] : [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
