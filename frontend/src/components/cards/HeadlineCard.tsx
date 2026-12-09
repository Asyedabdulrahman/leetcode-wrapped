import { Avatar } from "../Avatar";
import { Heatmap } from "../Heatmap";
import { compact, hasTopPercent, num, rankLabel, topLanguage } from "@/lib/format";
import { CardCanvas, CardFooter, type CardProps } from "./shared";

const THEMES = [
  { bg: "#0b0b0b", accent: "#3ddc5a", fill: "#3ddc5a", fillText: "#0b0b0b", tile: "transparent", border: "#3ddc5a", heat: ["#14241a", "#1e5a2e", "#2a8f43", "#3ddc5a", "#9dff8f"] },
  { bg: "#2f3bff", accent: "#d4ff3a", fill: "#d4ff3a", fillText: "#0b0b0b", tile: "transparent", border: "rgba(255,255,255,0.55)", heat: ["#3a46ff", "#5a64ff", "#8c94ff", "#c3c8ff", "#d4ff3a"] },
] as const;

function Tile({ label, value, filled, t }: { label: string; value: string; filled?: boolean; t: (typeof THEMES)[number] }) {
  return (
    <div
      className="rounded-lg px-3 py-2.5 min-w-0"
      style={{ background: filled ? t.fill : t.tile, color: filled ? t.fillText : "#fff", border: `1.5px solid ${filled ? t.fill : t.border}` }}
    >
      <div className="font-mono text-[8px] tracking-[0.14em] uppercase opacity-75">{label}</div>
      <div className="font-display text-[17px] leading-tight mt-1 truncate">{value}</div>
    </div>
  );
}

/** "This year I made N submissions." with tiles underneath. */
export function HeadlineCard({ w, variant = 0, instructor, rounded = true }: CardProps) {
  const t = THEMES[variant % THEMES.length];
  const y = w.yearStats;
  const also = w.languages.slice(1, 5).map((l) => l.name).join(" · ");
  const rank = hasTopPercent(w) ? `${rankLabel(w)} of coders.` : w.ranking ? `Rank ${rankLabel(w)}.` : "";
  return (
    <CardCanvas bg={t.bg} className="text-white" rounded={rounded}>
      <div className="flex flex-col h-full p-5">
        <div className="flex items-center justify-between font-mono text-[10px]">
          <span className="flex items-center gap-2">
            <Avatar username={w.username} src={w.avatar} size={20} rounded="5px" />@{w.username}
          </span>
          <span>{w.year}</span>
        </div>

        <div className="mt-6 font-display text-[19px]">This year I made</div>
        <div className="font-display text-[78px] leading-[0.9] tracking-tight" style={{ color: t.accent }}>
          {num(y.submissions)}
        </div>
        <div className="font-display text-[22px] leading-[1.1] mt-1">
          submissions. {rank}
        </div>

        <div className="grid grid-cols-2 gap-2 mt-4">
          <Tile t={t} filled label="Streak" value={`${y.longestStreak} days`} />
          <Tile t={t} label="Solved" value={compact(w.solved.total)} />
          <Tile t={t} label="Best month" value={y.bestMonth?.label ?? "—"} />
          <Tile t={t} label="Best day" value={y.bestWeekday?.label ?? "—"} />
          <Tile t={t} label="Top language" value={topLanguage(w)} />
          <Tile t={t} filled label="Power level" value={w.powerLevel.title} />
        </div>

        {also && <div className="font-mono text-[8.5px] tracking-[0.12em] uppercase mt-3 opacity-80 truncate">Also: {also}</div>}

        <Heatmap
          levels={y.levels}
          firstWeekday={y.firstWeekday}
          colors={[...t.heat] as [string, string, string, string, string]}
          className="w-full h-[72px] mt-4"
        />

        <CardFooter year={w.year} instructor={instructor} />
      </div>
    </CardCanvas>
  );
}
