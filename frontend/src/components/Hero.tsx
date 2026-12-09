"use client";
import Link from "next/link";
import { useState } from "react";
import { UsernameForm } from "./UsernameForm";

const GRID_LEVELS = [
  0, 3, 0, 1, 0, 1, 0,
  0, 3, 2, 1, 1, 3, 1,
  0, 0, 2, 4, 2, 2, 1,
  0, 3, 2, 2, 3, 2, 0,
  0, 1, 1, 3, 2, 4, 2,
];

const GRID_COLORS = [
  "#e6e3da",
  "#bbf7d0",
  "#86efac",
  "#22c55e",
  "#00c853",
];

export function Hero() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const past = year !== currentYear;
  return (
    <section className="mx-auto max-w-6xl px-5 pt-10 sm:pt-16 pb-10 sm:pb-14">
      <div className="grid lg:grid-cols-[1.15fr_0.85fr] items-center gap-10 lg:gap-12">
        <div className="min-w-0 w-full">
          <h1 className="font-display text-[52px] sm:text-[92px] leading-[0.9] tracking-[-0.04em]">
            Your year
            <br />
            in code.
          </h1>
          <p className="mt-5 sm:mt-6 max-w-lg text-base sm:text-lg leading-relaxed text-ink/70">
            Type a LeetCode username. We replay your {year} as a story: submissions, streaks, contests,
            languages. Then you get a card to share.
          </p>
          <div className="mt-6 sm:mt-7 max-w-[540px]">
            <UsernameForm year={year} currentYear={currentYear} />
          </div>
          <div className="mt-6 flex flex-wrap gap-x-6 sm:gap-x-8 gap-y-3 font-mono tracking-mono text-[11px] sm:text-xs font-semibold">
            <Link href="/demo" className="border-b-2 border-ink pb-1 hover:text-cobalt">WATCH A DEMO&nbsp; →</Link>
            <button type="button" onClick={() => setYear(past ? currentYear : currentYear - 1)} className="cursor-pointer border-b-2 border-ink pb-1 hover:text-cobalt">
              {past ? `BACK TO ${currentYear}` : `MISSED ${currentYear - 1}?`}&nbsp; →
            </button>
            <a href="https://leetcode.com/profile/" target="_blank" rel="noopener noreferrer" className="border-b-2 border-ink pb-1 hover:text-cobalt">
              FIND PROFILE&nbsp; ↗
            </a>
          </div>
        </div>

        <div className="hidden lg:block relative mx-auto w-full max-w-[380px]">
          <div className="grid grid-cols-7 gap-2.5">
            {GRID_LEVELS.map((lvl, idx) => (
              <div
                key={idx}
                className="aspect-square rounded-lg"
                style={{ backgroundColor: GRID_COLORS[lvl] }}
              />
            ))}
          </div>
          <div
            className="absolute -top-6 -right-4 rotate-6 rounded-2xl border-[3px] border-ink bg-lime px-5 py-3.5 font-display text-[34px] leading-none text-ink"
            style={{ boxShadow: "5px 5px 0 0 #0d0d0d" }}
          >
            {year}
          </div>
        </div>
      </div>
    </section>
  );
}
