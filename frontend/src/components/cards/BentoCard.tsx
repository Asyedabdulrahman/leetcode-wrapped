import { Avatar } from "../Avatar";
import { HEAT_GREEN, Heatmap } from "../Heatmap";
import { LANG_COLORS, compact, num, rankLabel, shortDay } from "@/lib/format";
import { CardCanvas, CardFooter, type CardProps } from "./shared";

function Block({ bg, label, children, className = "", dark = false }: {
  bg: string; label: string; children: React.ReactNode; className?: string; dark?: boolean;
}) {
  return (
    <div className={`rounded-xl p-2.5 flex flex-col min-w-0 ${className}`} style={{ background: bg, color: dark ? "#fff" : "#0d0d0d" }}>
      <div className="font-mono text-[8px] tracking-[0.14em] uppercase opacity-80">{label}</div>
      {children}
    </div>
  );
}

/** Coloured bento blocks of different sizes, language bar and heatmap. */
export function BentoCard({ w }: CardProps) {
  const y = w.yearStats;
  const maxM = Math.max(1, ...y.monthly);
  const streakDots = Math.min(8, Math.max(1, Math.round(y.longestStreak / 12)));
  return (
    <CardCanvas bg="#0b0b0b" className="text-white">
      <div className="flex flex-col h-full p-4 gap-2">
        <div className="flex items-center gap-3">
          <Avatar username={w.username} src={w.avatar} size={56} rounded="12px" />
          <div className="min-w-0">
            <div className="font-display text-[28px] leading-none">My {w.year}</div>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="font-mono text-[10px] truncate">@{w.username}</span>
              <span className="rounded-full bg-white text-ink font-mono text-[8.5px] px-2 py-0.5 whitespace-nowrap">{rankLabel(w)}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[1.35fr_1fr] gap-2">
          <Block bg="#d4ff3a" label="Solved" className="h-[138px]">
            <div className="font-display text-[42px] leading-none mt-1">{num(w.solved.total)}</div>
            <div className="mt-auto flex items-end gap-[3px] h-8">
              {y.monthly.map((m, i) => (
                <div key={i} className="flex-1 rounded-[1.5px] bg-ink" style={{ height: `${Math.max(8, (m / maxM) * 100)}%`, opacity: 0.35 + (m / maxM) * 0.65 }} />
              ))}
            </div>
          </Block>
          <Block bg="#ff4fa8" label="Streak" className="h-[138px]">
            <div className="font-display text-[42px] leading-none mt-1">{y.longestStreak}</div>
            <div className="text-[10px] font-medium">days in a row</div>
            <div className="mt-auto flex gap-1">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className="w-2.5 h-2.5 rounded-[2px] bg-ink" style={{ opacity: i < streakDots ? 1 : 0.2 }} />
              ))}
            </div>
          </Block>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Block bg="#c9b8ff" label="Best month" className="h-[84px]">
            <div className="font-display text-[15px] mt-auto truncate">{y.bestMonth?.label ?? "—"}</div>
          </Block>
          <Block bg="#ff7a1a" label="Best day" className="h-[84px]">
            <div className="font-display text-[22px] mt-auto">{shortDay(y.bestWeekday?.label)}</div>
          </Block>
          <Block bg="#2f3bff" label={w.contest ? "Rating" : "Active days"} className="h-[84px]" dark>
            <div className="font-display text-[22px] mt-auto">
              {w.contest ? compact(Math.round(w.contest.rating)) : y.activeDays}
            </div>
          </Block>
        </div>

        <div className="rounded-xl border border-white/15 p-2.5">
          <div className="flex justify-between font-mono text-[8px] tracking-[0.14em] uppercase opacity-80">
            <span>Languages</span>
            <span className="font-display normal-case tracking-normal text-[11px]">{w.languages[0]?.name ?? ""}</span>
          </div>
          <div className="flex h-2 rounded-full overflow-hidden mt-2 bg-white/10">
            {w.languages.map((l, i) => (
              <div key={l.name} style={{ width: `${l.percent}%`, background: LANG_COLORS[i % LANG_COLORS.length] }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 text-[8.5px] font-mono">
            {w.languages.slice(0, 5).map((l, i) => (
              <span key={l.name} className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-[1px]" style={{ background: LANG_COLORS[i % LANG_COLORS.length] }} />
                {l.name} {Math.round(l.percent)}%
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/15 px-3 py-2 flex items-center justify-between">
          <span className="font-mono text-[8px] tracking-[0.14em] uppercase opacity-80">Power level</span>
          <span className="font-display text-[15px]">{w.powerLevel.title}</span>
        </div>

        <Heatmap levels={y.levels} firstWeekday={y.firstWeekday} colors={HEAT_GREEN} className="w-full h-[50px]" />

        <CardFooter year={w.year} />
      </div>
    </CardCanvas>
  );
}
