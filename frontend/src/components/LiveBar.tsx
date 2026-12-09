"use client";
import { useSiteStats } from "@/hooks/useSiteStats";
import { num } from "@/lib/format";

export function LiveBar() {
  const stats = useSiteStats();
  return (
    <div className="bg-ink text-white">
      <div className="mx-auto max-w-6xl px-4 sm:px-5 h-11 sm:h-12 flex items-center justify-between text-[13px] sm:text-[15px] gap-2">
        <span className="flex items-center gap-2 shrink-0">
          <span className="pulse-dot w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-mint shadow-[0_0_0_4px_rgba(61,220,90,0.18)]" />
          <span>
            <b className="text-lime font-medium">{stats ? num(Math.max(1, stats.activeNow)) : "—"}</b> unwrapping right now
          </span>
        </span>
        <span className="flex items-center gap-1.5 sm:gap-2 font-mono text-[10px] sm:text-[11px] text-white/60 tracking-mono uppercase truncate">
          <span className="hidden sm:inline">Built by Syed</span>
          <span className="hidden sm:inline">·</span>
          <a
            href="https://syedportfoliio.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/85 hover:text-lime underline underline-offset-4 shrink-0"
          >
            Portfolio ↗
          </a>
          <span>·</span>
          <a
            href="https://www.linkedin.com/in/syedabdulrahmana/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/85 hover:text-lime underline underline-offset-4 shrink-0"
          >
            LinkedIn ↗
          </a>
        </span>
      </div>
    </div>
  );
}
