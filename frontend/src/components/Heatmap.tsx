/** Year heatmap: 7 rows (Sun–Sat) by ~53 week columns, coloured by level 0–4. */
export function Heatmap({
  levels,
  firstWeekday,
  colors,
  cell = 4,
  gap = 1.5,
  square = true,
  className = "",
}: {
  levels: number[];
  firstWeekday: number;
  /** Five colours, level 0 to level 4. */
  colors: [string, string, string, string, string];
  cell?: number;
  gap?: number;
  square?: boolean;
  className?: string;
}) {
  const cols = Math.ceil((levels.length + firstWeekday) / 7);
  const w = cols * (cell + gap) - gap;
  const h = 7 * (cell + gap) - gap;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={className}
      preserveAspectRatio="none"
      role="img"
      aria-label="Submission activity across the year"
    >
      {levels.map((lv, i) => {
        const pos = i + firstWeekday;
        const x = Math.floor(pos / 7) * (cell + gap);
        const y = (pos % 7) * (cell + gap);
        return (
          <rect key={i} x={x} y={y} width={cell} height={cell} rx={square ? 0.6 : cell / 2} fill={colors[lv] ?? colors[0]} />
        );
      })}
    </svg>
  );
}

export const HEAT_GREEN: [string, string, string, string, string] = ["#1b2a1f", "#1f5c2e", "#2b8a3e", "#3ddc5a", "#9dff8f"];
export const HEAT_LIME: [string, string, string, string, string] = ["#1c1f12", "#4a5c14", "#7f9c1f", "#b6e22c", "#d4ff3a"];
export const heatInk = (base: string): [string, string, string, string, string] => [
  "rgba(0,0,0,0.12)", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.55)", "rgba(0,0,0,0.75)", base,
];
