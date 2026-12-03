import type { NextConfig } from "next";

// All API calls go through /api/* on the same origin, proxied to the Rust service.
// In production you can instead route /api at the CDN / reverse proxy level.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:8080";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
