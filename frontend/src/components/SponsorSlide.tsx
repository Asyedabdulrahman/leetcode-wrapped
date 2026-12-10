"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { SPONSOR } from "@/lib/sponsor";
import { trackAd } from "@/lib/api";

const EASE = [0.22, 1, 0.36, 1] as const;
const rise = (delay: number) => ({
  initial: { opacity: 0, y: 22, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  transition: { delay, duration: 0.6, ease: EASE },
});

/** The snippet typed into the code card, as [text, color class] tokens. */
const CODE: [string, string][] = [
  ["def ", "text-[#c2185b]"], ["two_sum", "text-[#2f3bff]"], ["(nums, target):\n", ""],
  ["    seen = {}\n", ""],
  ["    for ", "text-[#c2185b]"], ["i, n ", ""], ["in ", "text-[#c2185b]"], ["enumerate", "text-[#2f3bff]"], ["(nums):\n", ""],
  ["        if ", "text-[#c2185b]"], ["target - n ", ""], ["in ", "text-[#c2185b]"], ["seen:\n", ""],
  ["            return ", "text-[#c2185b]"], ["[seen[target - n], i]\n", ""],
  ["        seen[n] = i", ""],
];
const CODE_LEN = CODE.reduce((a, [t]) => a + t.length, 0);

/** Number of characters typed so far: starts after `startMs`, `cps` chars a second. */
function useTyped(startMs: number, cps: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let iv: ReturnType<typeof setInterval> | undefined;
    const t = setTimeout(() => {
      iv = setInterval(() => setN((v) => (v >= CODE_LEN ? v : v + 2)), 2000 / cps);
    }, startMs);
    return () => {
      clearTimeout(t);
      if (iv) clearInterval(iv);
    };
  }, [startMs, cps]);
  return Math.min(n, CODE_LEN);
}

function Code({ typed }: { typed: number }) {
  let left = typed;
  return (
    <>
      {CODE.map(([text, cls], i) => {
        if (left <= 0) return null;
        const part = text.slice(0, left);
        left -= text.length;
        return (
          <span key={i} className={cls}>
            {part}
          </span>
        );
      })}
    </>
  );
}

/**
 * Full-height sponsored slide: countdown + back, brand, headline, a code card that
 * types itself, and the CTA next to the "next slide" sticker (bottom right).
 */
export function SponsorSlide({ progress, onBack }: { progress: number; onBack: () => void }) {
  const typed = useTyped(900, 70);
  useEffect(() => trackAd(SPONSOR.id, "view"), []);
  const done = typed >= CODE_LEN;
  const secs = Math.max(1, Math.ceil((1 - progress) * (SPONSOR.ms / 1000)));

  return (
    <div
      className="relative h-full flex flex-col px-6 pt-[68px] pb-7 text-ink"
      style={{
        backgroundImage: "radial-gradient(rgba(13,13,13,0.10) 1px, transparent 1.3px)",
        backgroundSize: "14px 14px",
      }}
    >
      <motion.div {...rise(0.3)} className="flex items-center justify-between font-mono text-[10px] tracking-mono uppercase">
        <span className="flex items-center gap-2 text-ink/55">
          <span className="rounded-[4px] border border-ink/60 px-1.5 py-[1px] text-ink">Ad</span>
          Sponsored · {secs}s
        </span>
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto cursor-pointer rounded-full border border-ink/15 bg-white px-3 py-1 text-ink hover:border-ink/40"
        >
          ← Back
        </button>
      </motion.div>

      <motion.div {...rise(0.45)} className="mt-[min(48px,7cqh)] flex items-center gap-2.5">
        {SPONSOR.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={SPONSOR.logo} alt="" className="h-9 w-9 rounded-full object-cover shadow-[0_2px_8px_-2px_rgba(13,13,13,0.4)]" />
        ) : (
          <span
            className="flex h-8 w-8 items-center justify-center rounded-[8px] font-display text-[11px] text-white"
            style={{ background: SPONSOR.gradient }}
          >
            VD
          </span>
        )}
        <span className="text-[19px] font-semibold tracking-[-0.02em]">{SPONSOR.name}</span>
      </motion.div>

      <motion.h3
        {...rise(0.55)}
        className="mt-5 font-semibold tracking-[-0.035em] leading-[1.08]"
        style={{ fontSize: "min(31px, 8.4cqw)" }}
      >
        {SPONSOR.headline}{" "}
        <span
          className="bg-clip-text text-transparent [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
          style={{ backgroundImage: SPONSOR.gradient }}
        >
          {SPONSOR.headlineAccent}
        </span>
      </motion.h3>
      <motion.p {...rise(0.65)} className="mt-3 text-[15px] text-ink/55">
        {SPONSOR.sub}
      </motion.p>

      <motion.div {...rise(0.75)} className="mt-[min(32px,4.5cqh)] overflow-hidden rounded-[14px] border border-ink/10 bg-white shadow-[0_6px_24px_-10px_rgba(13,13,13,0.25)]">
        <div className="flex items-center justify-between gap-2 border-b border-ink/10 px-3.5 py-2.5 font-mono text-[11px] whitespace-nowrap">
          <span className="min-w-0 truncate">
            <span style={{ color: SPONSOR.accent }}>Python3</span> · two_sum.py
          </span>
          <span
            className={`shrink-0 rounded-[6px] px-2 py-0.5 text-[10px] transition-colors duration-300 ${
              done ? "bg-[#e7f8ec] text-[#16a34a]" : "bg-ink/5 text-ink/50"
            }`}
          >
            {done ? "Accepted · 0 ms" : "Running…"}
          </span>
        </div>
        <pre className="min-h-[118px] overflow-hidden whitespace-pre px-3.5 py-3 font-mono text-[min(11px,2.9cqw)] leading-[1.65] text-ink/80">
          <Code typed={typed} />
          <motion.span
            className="ml-[1px] inline-block h-[1.1em] w-[0.5em] translate-y-[2px] align-baseline"
            style={{ background: SPONSOR.accent, opacity: 0.35 }}
            animate={{ opacity: [0.35, 0, 0.35] }}
            transition={{ duration: 1, repeat: Infinity }}
          />
        </pre>
      </motion.div>

      <div className="flex-1" />

      <motion.a
        {...rise(0.9)}
        href={SPONSOR.url}
        onClick={() => trackAd(SPONSOR.id, "click")}
        target="_blank"
        rel="noopener sponsored"
        className="pointer-events-auto mr-[84px] flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-3.5 text-[min(15px,4.1cqw)] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(124,92,246,0.75)] transition-transform hover:-translate-y-0.5"
        style={{ background: SPONSOR.gradient }}
      >
        {SPONSOR.cta} <span aria-hidden>→</span>
      </motion.a>
    </div>
  );
}
