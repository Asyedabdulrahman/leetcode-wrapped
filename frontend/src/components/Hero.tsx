"use client";
import Link from "next/link";
import { useState } from "react";
import { UsernameForm } from "./UsernameForm";

export function Hero() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const past = year !== currentYear;
  return (
    <section className="mx-auto max-w-6xl px-5 pt-14 pb-12">
      <h1 className="font-display text-[64px] sm:text-[112px] leading-[0.9] tracking-[-0.03em]">
        Your year
        <br />
        in code.
      </h1>
      <p className="mt-8 max-w-xl text-xl sm:text-2xl leading-relaxed text-ink/70">
        Type a LeetCode username. We replay your {year} as a story: submissions, streaks, contests,
        languages. Then you get a card to share.
      </p>
      <div className="mt-10 max-w-2xl">
        <UsernameForm year={year} currentYear={currentYear} />
      </div>
      <div className="mt-10 flex flex-wrap gap-x-10 gap-y-4 font-mono tracking-mono text-sm sm:text-base">
        <Link href="/demo" className="border-b-2 border-ink pb-1 hover:text-cobalt">WATCH A DEMO&nbsp; →</Link>
        <button type="button" onClick={() => setYear(past ? currentYear : currentYear - 1)} className="border-b-2 border-ink pb-1 hover:text-cobalt">
          {past ? `BACK TO ${currentYear}` : `MISSED ${currentYear - 1}?`}&nbsp; →
        </button>
      </div>
    </section>
  );
}
