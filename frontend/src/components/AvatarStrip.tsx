"use client";
import { Avatar } from "./Avatar";
import { LiveGlobe } from "./LiveGlobe";
import { useSiteStats } from "@/hooks/useSiteStats";
import { num } from "@/lib/format";

function fillStrip<T>(items: T[], minLen = 16): T[] {
  if (items.length === 0) return [];
  const out: T[] = [];
  while (out.length < minLen) out.push(...items);
  return [...out, ...out];
}

export function WrappedCounter() {
  const stats = useSiteStats();
  const recent = (stats?.recent ?? []).slice(0, 24);
  const half = Math.ceil(recent.length / 2);
  const row1 = fillStrip(recent.slice(0, half));
  const row2 = fillStrip(recent.length > 3 ? recent.slice(half) : recent);

  return (
    <section className="bg-ink text-white overflow-hidden">
      <div className="mx-auto max-w-6xl px-5 pt-20 pb-12">
        <p className="font-mono text-lime tracking-mono text-sm">SO FAR</p>
        <p className="font-display text-[64px] sm:text-[110px] leading-[0.95] mt-3">
          {stats ? `${num(stats.totalWrapped)}+` : "—"}
        </p>
        <p className="font-display text-2xl sm:text-3xl mt-3">developers wrapped their year in code</p>
      </div>
      {recent.length > 0 && (
        <div className="pb-12 space-y-4">
          <div className="overflow-hidden">
            <div className="marquee flex gap-4 w-max pr-4">
              {row1.map((u, i) => (
                <a key={i} href={`/u/${encodeURIComponent(u.username)}?card=1`} title={`@${u.username}`} className="shrink-0 rounded-full border-2 border-white/20 hover:border-lime">
                  <Avatar username={u.username} src={u.avatar} size={64} />
                </a>
              ))}
            </div>
          </div>
          <div className="overflow-hidden">
            <div className="marquee-reverse flex gap-4 w-max pr-4">
              {row2.map((u, i) => (
                <a key={i} href={`/u/${encodeURIComponent(u.username)}?card=1`} title={`@${u.username}`} className="shrink-0 rounded-full border-2 border-white/20 hover:border-lime">
                  <Avatar username={u.username} src={u.avatar} size={64} />
                </a>
              ))}
            </div>
          </div>
          <p className="mx-auto max-w-6xl px-5 pt-2 font-mono text-[11px] tracking-mono text-white/45 uppercase">
            The latest {recent.length} · Tap one to open their profile
          </p>
        </div>
      )}
      <LiveGlobe stats={stats} />
    </section>
  );
}
