import { Avatar } from "../Avatar";
import { HEAT_GREEN, HEAT_LIME, Heatmap } from "../Heatmap";
import { LANG_COLORS, SITE_NAME, compact, num, rankLabel, shortDay } from "@/lib/format";
import { CardCanvas, CardFooter, type CardProps } from "./shared";

const BENTO_THEMES = [
  {
    bg: "#0b0b0b",
    dark: true,
    solved: "#d4ff3a",
    streak: "#ff4fa8",
    stat3: "#2f3bff",
    stat3Dark: true,
    border: "border-white/15",
    badge: "bg-white text-ink",
    headerBorder: "border-white/20 text-white/75",
    heat: HEAT_GREEN,
  },
  {
    bg: "#2f3bff",
    dark: true,
    solved: "#ff4fa8",
    streak: "#f4f3ee",
    stat3: "#0b0b0b",
    stat3Dark: true,
    border: "border-white/25",
    badge: "bg-white text-cobalt",
    headerBorder: "border-white/30 text-white/85",
    heat: HEAT_LIME,
  },
  {
    bg: "#16a34a",
    dark: true,
    solved: "#d4ff3a",
    streak: "#f4f3ee",
    stat3: "#0b0b0b",
    stat3Dark: true,
    border: "border-white/25",
    badge: "bg-ink text-lime",
    headerBorder: "border-white/30 text-white/90",
    heat: HEAT_LIME,
  },
  {
    bg: "#f4f3ee",
    dark: false,
    solved: "#d4ff3a",
    streak: "#ff4fa8",
    stat3: "#0b0b0b",
    stat3Dark: true,
    border: "border-ink/20",
    badge: "bg-ink text-lime",
    headerBorder: "border-ink/25 text-ink/75",
    heat: HEAT_GREEN,
  },
  {
    bg: "#ff4fa8",
    dark: false,
    solved: "#d4ff3a",
    streak: "#f4f3ee",
    stat3: "#0b0b0b",
    stat3Dark: true,
    border: "border-ink/20",
    badge: "bg-ink text-white",
    headerBorder: "border-ink/25 text-ink/85",
    heat: HEAT_LIME,
  },
] as const;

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
export function BentoCard({ w, variant = 0, instructor, rounded = true }: CardProps) {
  const t = BENTO_THEMES[variant % BENTO_THEMES.length];
  const y = w.yearStats;
  const maxM = Math.max(1, ...y.monthly);
  const streakDots = Math.min(8, Math.max(1, Math.round(y.longestStreak / 12)));
  return (
    <CardCanvas bg={t.bg} className={t.dark ? "text-white" : "text-ink"} rounded={rounded}>
      <div className="flex flex-col h-full p-4 gap-2">
        <div className="flex items-center gap-3">
          <Avatar username={w.username} src={w.avatar} size={56} rounded="12px" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="font-display text-[28px] leading-none">My {w.year}</div>
              <span className={`mt-1 font-mono text-[9px] border rounded-full px-2 py-0.5 whitespace-nowrap ${t.headerBorder}`}>
                {SITE_NAME}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="font-mono text-[10px] truncate">@{w.username}</span>
              <span className={`rounded-full font-mono text-[8.5px] px-2 py-0.5 whitespace-nowrap ${t.badge}`}>{rankLabel(w)}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-[1.35fr_1fr] gap-2">
          <Block bg={t.solved} label="Solved" className="h-[138px]">
            <div className="font-display text-[42px] leading-none mt-1">{num(w.solved.total)}</div>
            <div className="mt-auto flex items-end gap-[3px] h-8">
              {y.monthly.map((m, i) => (
                <div key={i} className="flex-1 rounded-[1.5px] bg-ink" style={{ height: `${Math.max(8, (m / maxM) * 100)}%`, opacity: 0.35 + (m / maxM) * 0.65 }} />
              ))}
            </div>
          </Block>
          <Block bg={t.streak} label="Streak" className="h-[138px]">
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
          <Block bg={t.stat3} label={w.contest ? "Rating" : "Active days"} className="h-[84px]" dark={t.stat3Dark}>
            <div className="font-display text-[22px] mt-auto">
              {w.contest ? compact(Math.round(w.contest.rating)) : y.activeDays}
            </div>
          </Block>
        </div>

        <div className={`rounded-xl border p-2.5 ${t.border}`}>
          <div className="flex justify-between font-mono text-[8px] tracking-[0.14em] uppercase opacity-80">
            <span>Languages</span>
            <span className="font-display normal-case tracking-normal text-[11px]">{w.languages[0]?.name ?? ""}</span>
          </div>
          <div className={`flex h-2 rounded-full overflow-hidden mt-2 ${t.dark ? "bg-white/10" : "bg-ink/10"}`}>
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

        <div className={`rounded-xl border px-3 py-2 flex items-center justify-between ${t.border}`}>
          <span className="font-mono text-[8px] tracking-[0.14em] uppercase opacity-80">Power level</span>
          <span className="font-display text-[15px]">{w.powerLevel.title}</span>
        </div>

        <Heatmap levels={y.levels} firstWeekday={y.firstWeekday} colors={t.heat} className="w-full h-[50px]" />

        <CardFooter year={w.year} dark={t.dark} instructor={instructor} />
      </div>
    </CardCanvas>
  );
}
