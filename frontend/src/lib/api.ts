import type { SiteStats, Wrapped } from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { signal, headers: { Accept: "application/json" } });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  if (!res.ok) {
    let message = "Something went wrong. Try again.";
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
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

export const fetchStats = (signal?: AbortSignal) => get<SiteStats>("/api/stats", signal);

export const USERNAME_RE = /^@?[A-Za-z0-9_.-]{1,40}$/;
export const cleanUsername = (u: string) => u.trim().replace(/^@/, "");
