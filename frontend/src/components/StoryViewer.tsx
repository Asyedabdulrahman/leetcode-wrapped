"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Children, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "./Avatar";
import { ProgressBars, Stage } from "./Stage";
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

function Big({ value, active, size, className = "" }: { value: number; active: boolean; size: number; className?: string }) {
  const v = useCountUp(value, 1400, active);
  const chars = Math.max(2, num(value).length);
  // Never wider than the frame: shrink long numbers (cqw = % of the frame width).
  const fontSize = `min(${size}px, ${Math.floor(150 / chars)}cqw)`;
  return <div className={`font-display leading-[0.9] tracking-tight ${className}`} style={{ fontSize }}>{num(v)}</div>;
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
      <h2 className="font-display text-[min(42px,10.5cqw)] mt-3 leading-[1.02]">Who taught you DSA?</h2>
      <p className="mt-2 text-sm opacity-70">Pick one to feature on your final card.</p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        {INSTRUCTORS.map((inst) => {
          const active = selected === inst.name;
          return (
            <button
              key={inst.id}
              type="button"
              onClick={() => onSelect(inst.name)}
              className={`cursor-pointer flex items-center gap-2 rounded-xl border-2 border-ink px-2 py-2 text-left transition-transform hover:-translate-y-0.5 active:scale-95 ${
                active ? "bg-ink text-lime" : "bg-white text-ink"
              }`}
            >
              <span className="h-7 w-7 shrink-0 rounded-full bg-ink/10 overflow-hidden flex items-center justify-center font-display text-sm">
                {inst.image ? (
                  <img
                    src={inst.image}
                    alt={inst.name}
                    width={28}
                    height={28}
                    decoding="async"
                    className="h-full w-full object-cover"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                  />
                ) : (
                  inst.name[0]
                )}
              </span>
              <span className="min-w-0">
                <span className="block font-display text-[13px] leading-tight truncate">{inst.name}</span>
                {inst.subtitle && <span className="block font-mono text-[9px] opacity-65 truncate">{inst.subtitle}</span>}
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
        className="cursor-pointer mt-4 font-mono tracking-mono text-xs uppercase opacity-70 hover:opacity-100"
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
          <h2 className="font-display text-[min(60px,15cqw)] leading-[0.95] mt-3">Your {w.year}<br />on LeetCode.</h2>
          <p className="mt-6 text-xl opacity-70">Let&apos;s replay it.</p>
        </>
      ),
    },
    {
      key: "subs", bg: "#d4ff3a", fg: "#0d0d0d",
      render: (a) => (
        <>
          <Kicker>This year you made</Kicker>
          <Big value={y.submissions} active={a} size={104} className="mt-4" />
          <p className="font-display text-[min(36px,9cqw)] mt-2">submissions.</p>
          <p className="mt-6 text-xl">That&apos;s about {Math.max(1, Math.round(y.submissions / 52))} a week.</p>
        </>
      ),
    },
    {
      key: "days", bg: "#0d0d0d", fg: "#fff",
      render: (a) => (
        <>
          <Kicker>You showed up on</Kicker>
          <Big value={y.activeDays} active={a} size={104} className="mt-4 text-lime" />
          <p className="font-display text-[min(36px,9cqw)] mt-2">days.</p>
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
          <Big value={y.longestStreak} active={a} size={130} className="mt-4" />
          <p className="font-display text-[min(36px,9cqw)] mt-2">days in a row.</p>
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
          <p className="font-display text-[min(60px,15cqw)] mt-4">{y.bestMonth?.label ?? "—"}</p>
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
            <Big value={s.total} active={a} size={112} className="mt-4" />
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
          <p className="font-display text-[min(60px,15cqw)] mt-4 text-lime">{w.languages[0].name}</p>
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
          <Big value={Math.round(c.rating)} active={a} size={112} className="mt-4" />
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
        <motion.p initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", delay: 0.2 }} className="font-display text-[min(72px,17cqw)] mt-6 text-lime leading-[0.95]">
          {w.powerLevel.title}
        </motion.p>
        <p className="mt-6 text-2xl opacity-80">{w.powerLevel.tagline}</p>
        <p className="mt-12 font-mono tracking-mono text-sm opacity-60">TAP TO SEE YOUR CARD →</p>
      </>
    ),
  });
  return slides;
}

/** Where the "next slide" sticker sits; the next slide grows out of it. */
const STICKER = { x: "36%", y: "40%", scale: 0.16, rotate: -12 };
const EASE_WIPE = [0.76, 0, 0.24, 1] as const;

/** Reveal each top-level element of a slide one after another (fade, rise, unblur). */
function Reveal({ node, delay }: { node: React.ReactNode; delay: number }) {
  const el = node as React.ReactElement<{ children?: React.ReactNode }> | null;
  const kids = el && typeof el === "object" && "type" in el && el.type === Fragment ? Children.toArray(el.props.children) : [node];
  return (
    <>
      {kids.map((k, idx) => (
        <motion.div
          key={idx}
          initial={{ opacity: 0, y: 26, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={{ delay: delay + idx * 0.11, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        >
          {k}
        </motion.div>
      ))}
    </>
  );
}

export function StoryViewer({
  w,
  instructor,
  onSelectInstructor,
  onDone,
  startAt = "first",
}: {
  w: Wrapped;
  instructor: string | null;
  onSelectInstructor: (name: string | null) => void;
  onDone: () => void;
  startAt?: "first" | "last";
}) {
  const [[i, dir], setPos] = useState<[number, number]>([0, 1]);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  const totalSlidesRef = useRef(0);
  const pauseAutoRef = useRef(false);
  const lastNav = useRef(0);

  const go = useCallback(
    (d: number) => {
      // Ignore taps while a transition is still running.
      const now = performance.now();
      if (now - lastNav.current < 420) return;
      lastNav.current = now;
      setPos(([cur]) => {
        const n = cur + d;
        if (n >= totalSlidesRef.current) {
          onDone();
          return [cur, d];
        }
        return [Math.max(0, n), d];
      });
      elapsed.current = 0;
      setProgress(0);
    },
    [onDone],
  );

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

  useEffect(() => {
    if (startAt === "last") setPos([totalSlidesRef.current - 1, -1]);
  }, [startAt]);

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
  const nextSlide = slides[i + 1];
  const downAt = useRef(0);

  const variants = {
    // Forward: the new slide grows out of the sticker. Back: it is already underneath.
    enter: (d: number) => (d > 0 ? { ...STICKER, borderRadius: 120 } : { x: 0, y: 0, scale: 1, rotate: 0, borderRadius: 0 }),
    center: { x: 0, y: 0, scale: 1, rotate: 0, borderRadius: 0, filter: "brightness(1)", transition: { duration: 0.7, ease: EASE_WIPE } },
    // Forward: recede and dim while it is covered (it must animate *something*, or
    // framer-motion finishes the exit instantly and the slide vanishes). Back: shrink
    // back into the sticker.
    exit: (d: number) =>
      d > 0
        ? { scale: 0.94, filter: "brightness(0.7)", transition: { duration: 0.7, ease: EASE_WIPE } }
        : { ...STICKER, borderRadius: 120, transition: { duration: 0.6, ease: EASE_WIPE } },
  };

  return (
    <Stage fixed onPrev={() => go(-1)} onNext={() => go(1)} prevDisabled={i === 0}>
      <AnimatePresence initial={false} custom={dir}>
        <motion.div
          key={s.key}
          custom={dir}
          variants={variants}
          initial="enter"
          animate="center"
          exit="exit"
          className="absolute inset-0 overflow-hidden"
          style={{ background: s.bg, color: s.fg, zIndex: i + 1 }}
        >
          <div className="pointer-events-none relative h-full px-7 flex flex-col justify-center">
            <Reveal node={s.render(true)} delay={dir > 0 ? 0.5 : 0.25} />
          </div>

          {nextSlide && (
            <motion.div
              aria-hidden
              className="pointer-events-none absolute bottom-7 right-6 w-16 h-16 rounded-[14px] border-2"
              style={{ background: nextSlide.bg, borderColor: s.fg, boxShadow: `4px 4px 0 0 ${s.fg === "#fff" ? "rgba(255,255,255,0.85)" : "#0d0d0d"}` }}
              initial={{ opacity: 0, scale: 0.4, rotate: 20 }}
              animate={{ opacity: 1, scale: 1, rotate: [-12, -6, -12], y: [0, -6, 0] }}
              transition={{
                opacity: { delay: 0.9, duration: 0.3 },
                scale: { delay: 0.9, type: "spring", stiffness: 260, damping: 16 },
                rotate: { delay: 1.2, duration: 3.2, repeat: Infinity, ease: "easeInOut" },
                y: { delay: 1.2, duration: 3.2, repeat: Infinity, ease: "easeInOut" },
              }}
            />
          )}
        </motion.div>
      </AnimatePresence>

      <ProgressBars count={slides.length} index={i} progress={progress} color={s.fg} />
      <div className="absolute top-7 inset-x-0 z-30 px-4 flex justify-between items-center font-mono text-[10px] tracking-mono" style={{ color: s.fg }}>
        <span className="opacity-75">LEETCODE WRAPPED {w.year}</span>
        <button onClick={onDone} className="cursor-pointer rounded-full border px-3 py-1" style={{ borderColor: s.fg }}>SKIP →</button>
      </div>

      {/* Tap zones: left third goes back, the rest goes forward; holding pauses. */}
      {s.key !== "instructor" && (
        <div
          className="absolute inset-0 top-14 z-20 cursor-pointer"
          onPointerDown={() => { downAt.current = Date.now(); setPaused(true); }}
          onPointerUp={(e) => {
            setPaused(false);
            if (Date.now() - downAt.current > 350) return; // long press = pause only
            const r = e.currentTarget.getBoundingClientRect();
            go((e.clientX - r.left) / r.width < 0.3 ? -1 : 1);
          }}
          onPointerLeave={() => setPaused(false)}
        />
      )}
    </Stage>
  );
}
