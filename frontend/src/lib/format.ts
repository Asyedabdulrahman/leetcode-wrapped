import type { Wrapped } from "./types";

export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME ?? "leetwrapped.dev";

export const num = (n: number) => n.toLocaleString("en-US");

/** 1234 -> 1.2K, 1500000 -> 1.5M */
export function compact(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${+(n / 1_000).toFixed(1)}K`;
  return num(n);
}

export const shortDay = (d?: string | null) => (d ? d.slice(0, 3) : "—");

/** "Top 3.2%" from contest percentile, otherwise "#12,345" global rank. */
export function rankLabel(w: Wrapped): string {
  const p = w.contest?.topPercentage;
  if (p != null) return `Top ${p < 1 ? p.toFixed(1) : Math.round(p * 10) / 10}%`;
  if (w.ranking) return `#${compact(w.ranking)}`;
  return "Unranked";
}

export const hasTopPercent = (w: Wrapped) => w.contest?.topPercentage != null;

export const topLanguage = (w: Wrapped) => w.languages[0]?.name ?? "—";

/** Deterministic pick from a list, seeded by username, so a user's card colours are stable. */
export function pick<T>(seed: string, list: T[]): T {
  let h = 0;
  for (const c of seed.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

export const LANG_COLORS = ["#d4ff3a", "#ff4fa8", "#b9a4ff", "#ff7a1a", "#3b5bff", "#2ee07a"];
