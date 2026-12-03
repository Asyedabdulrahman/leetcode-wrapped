"use client";
import { Avatar } from "./Avatar";
import { useSiteStats } from "@/hooks/useSiteStats";
import { num } from "@/lib/format";

export function WrappedCounter() {
  const stats = useSiteStats();
  const recent = stats?.recent ?? [];
  return (
    <section className="bg-ink text-white">
      <div className="mx-auto max-w-6xl px-5 py-20">
        <p className="font-mono text-lime tracking-mono text-sm">SO FAR</p>
        <p className="font-display text-[64px] sm:text-[110px] leading-[0.95] mt-3">
          {stats ? `${num(stats.totalWrapped)}+` : "—"}
        </p>
        <p className="font-display text-2xl sm:text-3xl mt-3">developers wrapped their year in code</p>
      </div>
      {recent.length > 0 && (
        <div className="overflow-hidden pb-14">
          <div className="marquee flex gap-4 w-max px-5">
            {[...recent, ...recent].map((u, i) => (
              <a key={i} href={`/u/${encodeURIComponent(u.username)}`} title={`@${u.username}`} className="rounded-full border-2 border-white/20 hover:border-lime">
                <Avatar username={u.username} src={u.avatar} size={64} />
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
