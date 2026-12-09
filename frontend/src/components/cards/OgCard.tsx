import { Avatar } from "../Avatar";
import { HEAT_GREEN, Heatmap } from "../Heatmap";
import { compact, num, rankLabel, topLanguage } from "@/lib/format";
import { CardCanvas, CardFooter, type CardProps } from "./shared";

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.05] px-3 py-3.5 min-w-0">
      <div className="flex items-center gap-1.5 text-[9.5px] text-white/55">
        <span className="w-1 h-1 rounded-full bg-mint" />
        {label}
      </div>
      <div className="mt-1.5 text-[19px] font-medium text-white truncate">{value}</div>
    </div>
  );
}

const OG_BGS = [
  "radial-gradient(120% 70% at 50% 0%, #1d2421 0%, #0c0f0e 55%, #090a0a 100%)",
  "radial-gradient(120% 70% at 50% 0%, #1e2447 0%, #0f1224 55%, #090b14 100%)",
];

/** Dark glass card with a grid of stat tiles. */
export function OgCard({ w, variant = 0, instructor, rounded = true }: CardProps) {
  const y = w.yearStats;
  const bg = OG_BGS[variant % OG_BGS.length];
  return (
    <CardCanvas bg={bg} rounded={rounded}>
      <div className="flex flex-col h-full p-5 gap-3.5">
        <div className="flex items-center gap-3">
          <Avatar username={w.username} src={w.avatar} size={38} />
          <div className="min-w-0">
            <div className="text-white text-[15px] font-medium truncate">@{w.username}</div>
            <div className="text-white/55 text-[11px]">{w.year} Year in Code</div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.05] p-3">
          <Heatmap levels={y.levels} firstWeekday={y.firstWeekday} colors={HEAT_GREEN} className="w-full h-[62px]" />
          <div className="mt-2 text-[9.5px] text-white/55">{compact(y.submissions)} submissions in {w.year}</div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Tile label="Global rank" value={rankLabel(w)} />
          <Tile label="Longest streak" value={`${y.longestStreak} days`} />
          <Tile label="Problems solved" value={num(w.solved.total)} />
          <Tile label="Most active month" value={y.bestMonth?.label ?? "—"} />
          <Tile label="Most active day" value={y.bestWeekday?.label ?? "—"} />
          <Tile label="Contest rating" value={w.contest ? num(Math.round(w.contest.rating)) : "—"} />
          <Tile label="Top language" value={topLanguage(w)} />
          <Tile label="Power level" value={w.powerLevel.title} />
        </div>

        <CardFooter year={w.year} mono={false} instructor={instructor} />
      </div>
    </CardCanvas>
  );
}
