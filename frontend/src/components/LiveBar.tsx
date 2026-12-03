"use client";
import { useSiteStats } from "@/hooks/useSiteStats";
import { num } from "@/lib/format";

export function LiveBar() {
  const stats = useSiteStats();
  return (
    <div className="bg-ink text-white">
      <div className="mx-auto max-w-6xl px-5 h-12 flex items-center justify-between text-[15px]">
        <span className="flex items-center gap-2.5">
          <span className="pulse-dot w-3 h-3 rounded-full bg-mint shadow-[0_0_0_4px_rgba(61,220,90,0.18)]" />
          <span>
            <b className="text-lime font-medium">{stats ? num(Math.max(1, stats.activeNow)) : "—"}</b> unwrapping right now
          </span>
        </span>
        <span className="hidden sm:block font-mono text-[11px] text-white/50 tracking-mono uppercase">Not affiliated with LeetCode</span>
      </div>
    </div>
  );
}
