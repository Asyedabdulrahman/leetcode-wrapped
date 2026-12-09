"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Frame } from "./Stage";

/** What we're "doing", one after another; each line shows the next one under it. */
const STEPS = [
  "Stalking your LeetCode",
  "Counting your submissions",
  "Mining your streaks",
  "Judging your contest rating",
  "Measuring your TLE tolerance",
  "Wrapping it all up",
];
const STEP_MS = 1000;

const COLS = 6;
const ROWS = 5;
const CELLS = COLS * ROWS;
/** Grid geometry in cqw (% of the frame width), so the hopping square can tween. */
const GRID_W = 58;
const GAP = 1.6;
const CELL = (GRID_W - (COLS - 1) * GAP) / COLS;
/** Empty cell, then three greens from dim to bright. */
const LEVELS = ["#191a19", "#1f5a2e", "#2f9e4a", "#3ee55f"];

function randomGrid() {
  return Array.from({ length: CELLS }, () => {
    const r = Math.random();
    return r < 0.5 ? 0 : r < 0.68 ? 1 : r < 0.86 ? 2 : 3;
  });
}

/**
 * Shown while a profile loads: a contribution grid that keeps reshuffling with a lime
 * square hopping across it, a fake progress percentage, and status lines that roll up.
 */
export function LoadingScreen({ year, username, note }: { year: number; username: string; note: string | null }) {
  const [grid, setGrid] = useState<number[]>(() => Array(CELLS).fill(0));
  const [hop, setHop] = useState(9);
  const [step, setStep] = useState(0);
  const [pct, setPct] = useState(0);

  useEffect(() => {
    setGrid(randomGrid());
    const t0 = performance.now();
    const shuffle = setInterval(() => setGrid(randomGrid()), 420);
    const move = setInterval(() => setHop(Math.floor(Math.random() * CELLS)), 760);
    const roll = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), STEP_MS);
    // Eases toward 91% and waits there until the data arrives.
    const tick = setInterval(() => setPct(Math.round(91 * (1 - Math.exp(-(performance.now() - t0) / 1400)))), 80);
    return () => {
      clearInterval(shuffle);
      clearInterval(move);
      clearInterval(roll);
      clearInterval(tick);
    };
  }, []);

  const next = STEPS[step + 1];

  return (
    <main className="fixed inset-0 z-50 bg-[#0b0b0b] text-white flex items-center justify-center" aria-busy>
      <Frame style={{ background: "#0b0b0b" }}>
        <div className="absolute inset-0 px-7 flex flex-col">
          <div className="flex-1 flex items-end justify-center pb-[9cqh]">
            <div className="relative grid" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, width: `${GRID_W}cqw`, gap: `${GAP}cqw` }}>
              {grid.map((lvl, idx) => (
                <span
                  key={idx}
                  className="aspect-square rounded-[2.2cqw] transition-colors duration-300"
                  style={{ background: LEVELS[lvl] }}
                />
              ))}
              {/* The lime square hops to a random cell. */}
              <motion.span
                aria-hidden
                className="absolute aspect-square rounded-[2.2cqw] bg-lime"
                style={{ width: `${CELL}cqw`, boxShadow: "0.8cqw 0.8cqw 0 0 #f4f3ee" }}
                animate={{
                  left: `${(hop % COLS) * (CELL + GAP)}cqw`,
                  top: `${Math.floor(hop / COLS) * (CELL + GAP)}cqw`,
                rotate: [0, -8, 0],
                }}
                transition={{ type: "spring", stiffness: 380, damping: 22, rotate: { duration: 0.4 } }}
              />
            </div>
          </div>

          <div className="flex-1">
            <div className="flex items-center justify-between font-mono text-[10px] tracking-mono uppercase">
              <span className="flex items-center gap-2 text-[#3ee55f]">
                <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-[#3ee55f]" />
                Fetching {year} · {pct}%
              </span>
              <span className="text-white/50 normal-case truncate max-w-[45%]">@{username}</span>
            </div>

            {/* Status lines roll up: the old one leaves upward, the new one rises in. */}
            <div className="relative mt-3 h-[2.3em] overflow-hidden font-display leading-[1.02]" style={{ fontSize: "min(38px, 10cqw)" }}>
              <AnimatePresence initial={false}>
                <motion.p
                  key={step}
                  className="absolute inset-x-0 top-0"
                  initial={{ y: "100%", opacity: 0 }}
                  animate={{ y: "0%", opacity: 1 }}
                  exit={{ y: "-100%", opacity: 0 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                >
                  {STEPS[step]}…
                </motion.p>
              </AnimatePresence>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={step}
                className="mt-2 text-[15px] text-white/45"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                {next ? `Next up: ${next.charAt(0).toLowerCase()}${next.slice(1)}.` : "Almost there."}
              </motion.p>
            </AnimatePresence>
            {note && <p className="mt-4 text-sm text-lime">{note}</p>}
          </div>

          <div className="pb-6 flex items-center gap-2 font-mono text-[10px] tracking-mono uppercase text-white/80">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-white/85" />
            LeetCode Wrapped
          </div>
        </div>
      </Frame>
    </main>
  );
}
