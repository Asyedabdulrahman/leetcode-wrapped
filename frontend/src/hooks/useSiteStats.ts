"use client";
import { useEffect, useState } from "react";
import { fetchStats } from "@/lib/api";
import type { SiteStats } from "@/lib/types";

/** Polls /api/stats every 20s while the tab is visible. */
export function useSiteStats() {
  const [stats, setStats] = useState<SiteStats | null>(null);
  useEffect(() => {
    let ctrl = new AbortController();
    const load = () => {
      if (document.hidden) return;
      ctrl.abort();
      ctrl = new AbortController();
      fetchStats(ctrl.signal).then(setStats).catch(() => {});
    };
    load();
    const id = setInterval(load, 20_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(id);
      ctrl.abort();
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  return stats;
}
