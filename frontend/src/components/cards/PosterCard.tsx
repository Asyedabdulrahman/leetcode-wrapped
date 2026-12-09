import { Avatar } from "../Avatar";
import { Heatmap } from "../Heatmap";
import { compact, hasTopPercent, num, rankLabel } from "@/lib/format";
import { CardCanvas, CardFooter, type CardProps } from "./shared";

const BG = ["#3ddc5a", "#ff4fa8", "#2f3bff"];
const DOTS: [string, string, string, string, string] = [
  "rgba(0,0,0,0.10)", "rgba(0,0,0,0.32)", "rgba(0,0,0,0.52)", "rgba(0,0,0,0.72)", "rgba(0,0,0,0.92)",
];

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-end justify-between border-t-2 border-ink pt-2 pb-1">
      <span className="font-mono text-[9px] tracking-[0.14em] uppercase pb-2">{label}</span>
      <span className="font-display text-[50px] leading-none tracking-tight">{value}</span>
    </div>
  );
}

/** Bold single-colour poster with big right-aligned numbers. */
export function PosterCard({ w, variant = 0, instructor, rounded = true }: CardProps) {
  const y = w.yearStats;
  const bg = BG[variant % BG.length];
  const light = bg === "#2f3bff";
  return (
    <CardCanvas bg={bg} className={light ? "text-white" : "text-ink"} rounded={rounded}>
      <div className="flex flex-col h-full p-5 gap-3">
        <div className="flex items-center gap-3">
          <Avatar username={w.username} src={w.avatar} size={52} rounded="12px" />
          <div className="min-w-0 flex-1">
            <div className="font-display text-[26px] leading-none">My {w.year}</div>
            <div className="font-mono text-[10px] mt-1 truncate opacity-80">@{w.username}</div>
          </div>
          <span className="rounded-full bg-ink text-lime font-mono text-[9.5px] px-2.5 py-1 whitespace-nowrap">
            {hasTopPercent(w) ? rankLabel(w) : `Rank ${rankLabel(w)}`}
          </span>
        </div>

        <Heatmap
          levels={y.levels}
          firstWeekday={y.firstWeekday}
          colors={light ? ["rgba(255,255,255,0.12)", "rgba(255,255,255,0.3)", "rgba(255,255,255,0.5)", "rgba(255,255,255,0.72)", "#fff"] : DOTS}
          square={false}
          className="w-full h-[64px]"
        />

        <div className="grid grid-cols-2 gap-4 mt-1">
          <div>
            <div className="font-mono text-[8.5px] tracking-[0.14em] uppercase opacity-80 mb-1.5">Top languages</div>
            <ol className="space-y-1">
              {w.languages.slice(0, 5).map((l, i) => (
                <li key={l.name} className="flex gap-2 text-[12.5px] font-bold">
                  <span className="font-mono font-normal opacity-70 w-2">{i + 1}</span>
                  <span className="truncate">{l.name}</span>
                </li>
              ))}
              {w.languages.length === 0 && <li className="text-[12px]">—</li>}
            </ol>
          </div>
          <div>
            <div className="font-mono text-[8.5px] tracking-[0.14em] uppercase opacity-80 mb-1.5">Peak moments</div>
            <div className="text-[13px] font-bold">{y.bestMonth?.label ?? "—"}</div>
            <div className="text-[10px] opacity-80 mb-2">Best month</div>
            <div className="text-[13px] font-bold">{y.bestWeekday ? `${y.bestWeekday.label}s` : "—"}</div>
            <div className="text-[10px] opacity-80">Best day</div>
          </div>
        </div>

        <div className="mt-2">
          <Row label="Solved" value={num(w.solved.total)} />
          <Row label="Day streak" value={num(y.longestStreak)} />
          <Row label="Submissions" value={compact(y.submissions)} />
          <Row label="Active days" value={num(y.activeDays)} />
        </div>

        <CardFooter year={w.year} dark={light} instructor={instructor} />
      </div>
    </CardCanvas>
  );
}
