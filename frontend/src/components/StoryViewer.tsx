"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "./Avatar";
import { HEAT_LIME, Heatmap } from "./Heatmap";
import { useCountUp } from "@/hooks/useCountUp";
import { LANG_COLORS, compact, num, rankLabel } from "@/lib/format";
import { INSTRUCTORS } from "@/lib/instructors";
import type { Wrapped } from "@/lib/types";

const SLIDE_MS = 5200;
const MONTH_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

interface Slide {
  key: string;
  bg: string;
  fg: string;
  render: (active: boolean) => React.ReactNode;
}

function Big({ value, active, className = "" }: { value: number; active: boolean; className?: string }) {
  const v = useCountUp(value, 1400, active);
  return <div className={`font-display leading-[0.9] tracking-tight ${className}`}>{num(v)}</div>;
}

const Kicker = ({ children }: { children: React.ReactNode }) => (
  <p className="font-mono tracking-mono text-sm uppercase opacity-70">{children}</p>
);

function InstructorSlide({
  selected,
  onSelect,
  onSkip,
}: {
  selected: string | null;
  onSelect: (name: string) => void;
  onSkip: () => void;
}) {
  const [custom, setCustom] = useState("");
  return (
    <div
      className="pointer-events-auto"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      <Kicker>Quick question</Kicker>
      <h2 className="font-display text-4xl sm:text-5xl mt-3 leading-[1.02]">Who taught you DSA?</h2>
      <p className="mt-2 text-base opacity-70">Pick one to feature on your final card.</p>
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {INSTRUCTORS.map((inst) => {
          const active = selected === inst.name;
          return (
            <button
              key={inst.id}
              type="button"
              onClick={() => onSelect(inst.name)}
              className={`cursor-pointer flex items-center gap-3 rounded-2xl border-2 border-ink px-4 py-3 text-left transition-transform active:scale-95 ${
                active ? "bg-ink text-lime" : "bg-white text-ink"
              }`}
            >
              <span className="h-9 w-9 shrink-0 rounded-full bg-ink/10 overflow-hidden flex items-center justify-center font-display text-sm">
                {inst.image ? (
                  <img
                    src={inst.image}
                    alt={inst.name}
                    width={36}
                    height={36}
                    decoding="async"
                    className="h-full w-full object-cover"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                  />
                ) : (
                  inst.name[0]
                )}
              </span>
              <span className="min-w-0">
                <span className="block font-display text-base leading-tight truncate">{inst.name}</span>
                {inst.subtitle && <span className="block font-mono text-[11px] opacity-65 truncate">{inst.subtitle}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) onSelect(custom.trim());
        }}
      >
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Other instructor..."
          maxLength={40}
          className="flex-1 rounded-full border-2 border-ink bg-white px-4 py-2 text-sm text-ink placeholder:text-ink/50 focus:outline-none"
        />
        {custom.trim() && (
          <button type="submit" className="cursor-pointer rounded-full border-2 border-ink bg-ink text-lime px-4 py-2 font-mono text-xs uppercase">
            Use
          </button>
        )}
      </form>
      <button
        type="button"
        onClick={onSkip}
        className="cursor-pointer mt-5 font-mono tracking-mono text-xs uppercase opacity-70 hover:opacity-100"
      >
        Skip →
      </button>
    </div>
  );
}

function buildSlides(
  w: Wrapped,
  instructor: string | null,
  onPickInstructor: (name: string) => void,
  onSkipInstructor: () => void,
): Slide[] {
  const y = w.yearStats;
  const maxM = Math.max(1, ...y.monthly);
  const slides: Slide[] = [
    {
      key: "intro", bg: "#0d0d0d", fg: "#fff",
      render: () => (
        <>
          <Avatar username={w.username} src={w.avatar} size={88} rounded="20px" />
          <p className="font-mono mt-6 opacity-70">@{w.username}</p>
          <h2 className="font-display text-6xl sm:text-7xl leading-[0.95] mt-3">Your {w.year}<br />on LeetCode.</h2>
          <p className="mt-6 text-xl opacity-70">Let&apos;s replay it.</p>
        </>
      ),
    },
    {
      key: "subs", bg: "#d4ff3a", fg: "#0d0d0d",
      render: (a) => (
        <>
          <Kicker>This year you made</Kicker>
          <Big value={y.submissions} active={a} className="text-[96px] sm:text-[140px] mt-4" />
          <p className="font-display text-4xl mt-2">submissions.</p>
          <p className="mt-6 text-xl">That&apos;s about {Math.max(1, Math.round(y.submissions / 52))} a week.</p>
        </>
      ),
    },
    {
      key: "days", bg: "#0d0d0d", fg: "#fff",
      render: (a) => (
        <>
          <Kicker>You showed up on</Kicker>
          <Big value={y.activeDays} active={a} className="text-[96px] sm:text-[130px] mt-4 text-lime" />
          <p className="font-display text-4xl mt-2">days.</p>
          <motion.div initial={{ clipPath: "inset(0 100% 0 0)" }} animate={a ? { clipPath: "inset(0 0% 0 0)" } : {}} transition={{ duration: 1.8, ease: "easeOut" }} className="mt-10">
            <Heatmap levels={y.levels} firstWeekday={y.firstWeekday} colors={HEAT_LIME} className="w-full h-24" />
          </motion.div>
        </>
      ),
    },
    {
      key: "instructor", bg: "#f4f1ea", fg: "#0d0d0d",
      render: () => (
        <InstructorSlide selected={instructor} onSelect={onPickInstructor} onSkip={onSkipInstructor} />
      ),
    },
    {
      key: "streak", bg: "#ff4fa8", fg: "#0d0d0d",
      render: (a) => (
        <>
          <Kicker>Longest streak</Kicker>
          <Big value={y.longestStreak} active={a} className="text-[120px] sm:text-[170px] mt-4" />
          <p className="font-display text-4xl mt-2">days in a row.</p>
          <p className="mt-6 text-xl">
            {y.longestStreak >= 30 ? "Unshakeable." : y.longestStreak >= 7 ? "A solid habit." : "Every streak starts with day one."}
          </p>
        </>
      ),
    },
    {
      key: "peak", bg: "#2f3bff", fg: "#fff",
      render: (a) => (
        <>
          <Kicker>Your peak</Kicker>
          <p className="font-display text-6xl sm:text-7xl mt-4">{y.bestMonth?.label ?? "—"}</p>
          <p className="text-xl mt-2 opacity-80">{y.bestMonth ? `${num(y.bestMonth.count)} submissions` : "No activity yet"}</p>
          <div className="flex items-end gap-2 h-36 mt-8">
            {y.monthly.map((m, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                <motion.div
                  className="w-full rounded-md"
                  style={{ background: m === maxM ? "#d4ff3a" : "rgba(255,255,255,0.35)" }}
                  initial={{ height: 0 }}
                  animate={a ? { height: `${Math.max(3, (m / maxM) * 100)}%` } : {}}
                  transition={{ delay: i * 0.05, duration: 0.6 }}
                />
                <span className="font-mono text-xs opacity-70">{MONTH_SHORT[i]}</span>
              </div>
            ))}
          </div>
          {y.bestWeekday && <p className="mt-8 text-2xl">And {y.bestWeekday.label}s were your day.</p>}
        </>
      ),
    },
    {
      key: "solved", bg: "#f4f3ee", fg: "#0d0d0d",
      render: (a) => {
        const s = w.solved;
        const max = Math.max(1, s.easy, s.medium, s.hard);
        return (
          <>
            <Kicker>Problems solved, all time</Kicker>
            <Big value={s.total} active={a} className="text-[110px] sm:text-[150px] mt-4" />
            <div className="mt-8 space-y-4">
              {([["Easy", s.easy, "#3ddc5a"], ["Medium", s.medium, "#ff7a1a"], ["Hard", s.hard, "#ff4fa8"]] as const).map(([label, n, c], i) => (
                <div key={label}>
                  <div className="flex justify-between font-mono text-sm mb-1"><span>{label}</span><span>{num(n)}</span></div>
                  <div className="h-5 rounded-full bg-ink/10 overflow-hidden">
                    <motion.div className="h-full rounded-full border-2 border-ink" style={{ background: c }} initial={{ width: 0 }} animate={a ? { width: `${(n / max) * 100}%` } : {}} transition={{ delay: 0.3 + i * 0.15, duration: 0.8 }} />
                  </div>
                </div>
              ))}
            </div>
          </>
        );
      },
    },
  ];

  if (w.languages.length) {
    slides.push({
      key: "langs", bg: "#0d0d0d", fg: "#fff",
      render: () => (
        <>
          <Kicker>You think in</Kicker>
          <p className="font-display text-6xl sm:text-7xl mt-4 text-lime">{w.languages[0].name}</p>
          <ol className="mt-10 space-y-3">
            {w.languages.slice(0, 5).map((l, i) => (
              <motion.li key={l.name} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.12 }} className="flex items-center gap-4 text-2xl">
                <span className="font-mono text-base opacity-60 w-4">{i + 1}</span>
                <span className="w-3 h-3 rounded-sm" style={{ background: LANG_COLORS[i % LANG_COLORS.length] }} />
                <span className="font-display flex-1">{l.name}</span>
                <span className="font-mono text-base opacity-70">{Math.round(l.percent)}%</span>
              </motion.li>
            ))}
          </ol>
        </>
      ),
    });
  }

  if (w.topics.length) {
    slides.push({
      key: "topics", bg: "#c9b8ff", fg: "#0d0d0d",
      render: () => (
        <>
          <Kicker>Your favourite topics</Kicker>
          <div className="mt-8 flex flex-wrap gap-3">
            {w.topics.map((t, i) => (
              <motion.span key={t.name} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.1, type: "spring" }}
                className="rounded-full border-[3px] border-ink bg-white px-5 py-3 font-display" style={{ fontSize: i === 0 ? 34 : i < 3 ? 24 : 18 }}>
                {t.name} <span className="font-mono text-sm opacity-60">{num(t.solved)}</span>
              </motion.span>
            ))}
          </div>
        </>
      ),
    });
  }

  if (w.contest) {
    const c = w.contest;
    slides.push({
      key: "contest", bg: "#ff7a1a", fg: "#0d0d0d",
      render: (a) => (
        <>
          <Kicker>Contest rating</Kicker>
          <Big value={Math.round(c.rating)} active={a} className="text-[110px] sm:text-[150px] mt-4" />
          <div className="mt-6 space-y-2 text-xl">
            {c.topPercentage != null && <p><b>{rankLabel(w)}</b> of contest players</p>}
            <p>{c.contestsThisYear} contests this year{c.ratingChangeThisYear != null && <> · <b>{c.ratingChangeThisYear >= 0 ? "+" : ""}{Math.round(c.ratingChangeThisYear)}</b> rating</>}</p>
            {c.globalRanking != null && <p>Global contest rank #{compact(c.globalRanking)}</p>}
          </div>
        </>
      ),
    });
  }

  slides.push({
    key: "power", bg: "#0d0d0d", fg: "#fff",
    render: () => (
      <>
        <Kicker>Your power level</Kicker>
        <motion.p initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", delay: 0.2 }} className="font-display text-6xl sm:text-8xl mt-6 text-lime leading-[0.95]">
          {w.powerLevel.title}
        </motion.p>
        <p className="mt-6 text-2xl opacity-80">{w.powerLevel.tagline}</p>
        <p className="mt-12 font-mono tracking-mono text-sm opacity-60">TAP TO SEE YOUR CARD →</p>
      </>
    ),
  });
  return slides;
}

export function StoryViewer({
  w,
  instructor,
  onSelectInstructor,
  onDone,
}: {
  w: Wrapped;
  instructor: string | null;
  onSelectInstructor: (name: string | null) => void;
  onDone: () => void;
}) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  const totalSlidesRef = useRef(0);
  const pauseAutoRef = useRef(false);

  const go = useCallback((d: number) => {
    setI((cur) => {
      const n = cur + d;
      if (n >= totalSlidesRef.current) {
        onDone();
        return cur;
      }
      return Math.max(0, n);
    });
    elapsed.current = 0;
    setProgress(0);
  }, [onDone]);

  const slides = useMemo(
    () =>
      buildSlides(
        w,
        instructor,
        (name) => {
          onSelectInstructor(name);
          go(1);
        },
        () => go(1),
      ),
    [w, instructor, onSelectInstructor, go],
  );
  totalSlidesRef.current = slides.length;
  pauseAutoRef.current = slides[i]?.key === "instructor";

  // Autoplay timer (pauses while the user holds the screen or the tab is hidden).
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = t - last;
      last = t;
      if (!paused && !document.hidden && !pauseAutoRef.current) {
        elapsed.current += dt;
        setProgress(Math.min(1, elapsed.current / SLIDE_MS));
        if (elapsed.current >= SLIDE_MS) go(1);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paused, go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onDone]);

  const s = slides[i];
  const downAt = useRef(0);

  return (
    <div className="fixed inset-0 z-50 select-none transition-colors duration-500" style={{ background: s.bg, color: s.fg }}>
      <div className="absolute top-0 inset-x-0 z-10 px-3 pt-3 flex gap-1.5 mx-auto max-w-xl">
        {slides.map((sl, j) => (
          <div key={sl.key} className="h-1 flex-1 rounded-full overflow-hidden" style={{ background: `color-mix(in srgb, ${s.fg} 25%, transparent)` }}>
            <div className="h-full" style={{ background: s.fg, width: `${j < i ? 100 : j === i ? progress * 100 : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="absolute top-6 inset-x-0 z-10 px-4 flex justify-between items-center mx-auto max-w-xl font-mono text-xs tracking-mono">
        <span className="opacity-70">LEETCODE WRAPPED {w.year}</span>
        <button onClick={onDone} className="rounded-full border-2 px-3 py-1.5" style={{ borderColor: s.fg }}>SKIP →</button>
      </div>

      <div
        className="absolute inset-0 cursor-pointer"
        onPointerDown={() => { downAt.current = Date.now(); setPaused(true); }}
        onPointerUp={(e) => {
          setPaused(false);
          if (Date.now() - downAt.current > 350) return; // long press = pause only
          const x = e.clientX / window.innerWidth;
          go(x < 0.3 ? -1 : 1);
        }}
        onPointerLeave={() => setPaused(false)}
      />

      <AnimatePresence mode="wait">
        <motion.div
          key={s.key}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -24 }}
          transition={{ duration: 0.35 }}
          className="pointer-events-none relative h-full mx-auto max-w-xl px-7 flex flex-col justify-center"
        >
          {s.render(true)}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
