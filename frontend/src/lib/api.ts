import type { SiteStats, Wrapped } from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = "") {
    super(message);
  }
}

/**
 * Where the Rust API lives. Empty = same site (/api/..., e.g. behind Caddy or the dev proxy).
 * On Vercel set NEXT_PUBLIC_API_URL=https://api.leetwrapped.in so the browser calls the API
 * directly and the API sees each visitor's real IP.
 */
const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

/**
 * Counts a sponsored-slide view or click. Fire-and-forget: `keepalive` lets a click
 * still be sent while the link opens, and errors are ignored.
 */
export function trackAd(ad: string, kind: "view" | "click") {
  try {
    void fetch(`${API_BASE}/api/ad/${encodeURIComponent(ad)}/${kind}`, { keepalive: true }).catch(() => {});
  } catch {}
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, { signal, headers: { Accept: "application/json" } });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  if (!res.ok) {
    let message = "Something went wrong. Try again.";
    let code = "";
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
      if (body?.error) code = body.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, code);
  }
  return res.json() as Promise<T>;
}

const yearQ = (year?: number) => (year ? `?year=${year}` : "");

export const fetchWrapped = (username: string, year?: number, signal?: AbortSignal) =>
  get<Wrapped>(`/api/wrapped/${encodeURIComponent(username)}${yearQ(year)}`, signal);

export const fetchCompare = (a: string, b: string, year?: number, signal?: AbortSignal) =>
  get<{ a: Wrapped; b: Wrapped }>(
    `/api/compare/${encodeURIComponent(a)}/${encodeURIComponent(b)}${yearQ(year)}`,
    signal,
  );

export const fetchStats = (signal?: AbortSignal, src?: string) =>
  get<SiteStats>(src ? `/api/stats?src=${encodeURIComponent(src)}` : "/api/stats", signal);

export const USERNAME_RE = /^@?[A-Za-z0-9_.-]{1,40}$/;
export const cleanUsername = (u: string) => {
  const s = u.trim();
  const match = s.match(/leetcode\.com\/(?:u\/)?([^/?#]+)/i);
  if (match) return match[1].replace(/^@/, "");
  return s.replace(/^@/, "");
};
