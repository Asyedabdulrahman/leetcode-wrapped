"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Children, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProgressBars, Stage } from "./Stage";
import { HEAT_LIME, Heatmap } from "./Heatmap";
import { useCountUp } from "@/hooks/useCountUp";
import { LANG_COLORS, compact, num, rankLabel } from "@/lib/format";
import { INSTRUCTORS } from "@/lib/instructors";
import { SPONSOR } from "@/lib/sponsor";
import { SponsorSlide } from "./SponsorSlide";
import type { Wrapped } from "@/lib/types";

const SLIDE_MS = 5200;
/** Opacity of each cell in the intro slide's little contribution grid. */
const INTRO_GRID = [
  0.1, 0.55, 0.18, 0.75, 0.1, 0.35, 0.18,
  0.35, 0.1, 0.75, 0.35, 0.55, 0.1, 0.75,
  0.18, 0.55, 0.1, 0.18, 0.75, 0.35, 0.1,
  0.55, 0.18, 0.35, 0.1, 0.35, 0.55, 0.18,
];
const MONTH_SHORT = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

interface SlideCtx {
  /** 0..1 through this slide's time. */
  progress: number;
  back: () => void;
}

interface Slide {
  key: string;
  bg: string;
  fg: string;
  render: (active: boolean, ctx: SlideCtx) => React.ReactNode;
  /** How long it stays (default SLIDE_MS). */
  ms?: number;
  /** "Next" is blocked for this long. */
  lockMs?: number;
  /** Renders its own full-height layout (no centering, no staggered reveal). */
  full?: boolean;
  /** Has its own buttons, so taps don't navigate. */
  interactive?: boolean;
  /** Forces how the following slide arrives (and where its sticker sits). */
  nextEntry?: Entry;
}

/** Side padding of a slide (px-7 on each side). */
const SLIDE_PAD = 56;

/**
 * Largest font size (up to `max` px) at which `text` fits the slide's text width.
 * Sized by its longest word (it may wrap between words); `em` is the display font's
 * average glyph width in ems, kept generous so wide words never spill past the edge.
 */
function fit(text: string, max: number, em = 0.7): string {
  const longest = Math.max(2, ...text.split(/\s+/).map((wd) => wd.length));
  return `min(${max}px, calc((100cqw - ${SLIDE_PAD}px) / ${(longest * em).toFixed(2)}))`;
}

function Big({ value, active, size, className = "" }: { value: number; active: boolean; size: number; className?: string }) {
  const v = useCountUp(value, 1400, active);
  // Size from the final value so the number doesn't jump while it counts up.
  const fontSize = fit(num(value), size, 0.64);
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
      <h2 className="font-display mt-3 leading-[1.02]" style={{ fontSize: "min(34px, 9cqw)" }}>Who taught you DSA?</h2>
      <p className="mt-2 text-sm opacity-70">Pick one to feature on your final card.</p>
      <div className="mt-4 flex flex-col gap-1.5">
        {INSTRUCTORS.map((inst) => {
          const active = selected === inst.name;
          return (
            <button
              key={inst.id}
              type="button"
              onClick={() => onSelect(inst.name)}
              className={`cursor-pointer flex w-full items-center gap-3 rounded-xl border-2 border-ink px-2.5 py-1.5 text-left transition-transform hover:-translate-y-0.5 active:scale-95 ${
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
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-tight">{inst.name}</span>
                {inst.subtitle && <span className="block font-mono text-[10px] opacity-60 truncate">{inst.subtitle}</span>}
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
      key: "intro", bg: "#d4ff3a", fg: "#0d0d0d",
      render: () => (
        <>
          <p className="font-mono text-xs tracking-mono uppercase opacity-70">@{w.username}</p>
          <h2 className="font-display leading-[0.8] tracking-[-0.04em] mt-3" style={{ fontSize: fit("20", 320, 0.6) }}>
            {String(w.year).slice(0, 2)}
            <br />
            {String(w.year).slice(2)}
          </h2>
          <div className="mt-7 grid grid-cols-7 gap-1 w-[34cqw]">
            {INTRO_GRID.map((o, idx) => (
              <span key={idx} className="aspect-square rounded-[3px]" style={{ background: `rgba(13,13,13,${o})` }} />
            ))}
          </div>
          <p className="mt-6 font-display text-[min(26px,7cqw)] leading-[1.05]">Your year in<br />code is ready.</p>
          <p className="mt-3 font-mono text-[10px] tracking-mono uppercase opacity-60">Tap →</p>
        </>
      ),
    },
    {
      key: "subs", bg: "#f4f3ee", fg: "#0d0d0d",
      render: (a) => (
        <>
          <Kicker>This year you made</Kicker>
          <Big value={y.submissions} active={a} size={104} className="mt-4" />
          <p className="font-display text-[min(34px,calc((100cqw-56px)/9))] mt-2">submissions.</p>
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
          <p className="font-display text-[min(34px,calc((100cqw-56px)/9))] mt-2">days.</p>
          <motion.div initial={{ clipPath: "inset(0 100% 0 0)" }} animate={a ? { clipPath: "inset(0 0% 0 0)" } : {}} transition={{ duration: 1.8, ease: "easeOut" }} className="mt-10">
            <Heatmap levels={y.levels} firstWeekday={y.firstWeekday} colors={HEAT_LIME} className="w-full h-24" />
          </motion.div>
        </>
      ),
    },
    {
      key: "instructor", bg: "#f4f1ea", fg: "#0d0d0d", interactive: true,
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
          <p className="font-display text-[min(34px,calc((100cqw-56px)/9))] mt-2">days in a row.</p>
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
          <p className="font-display mt-4 leading-[0.95]" style={{ fontSize: fit(y.bestMonth?.label ?? "—", 60) }}>{y.bestMonth?.label ?? "—"}</p>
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
          <p className="font-display mt-4 text-lime leading-[0.95]" style={{ fontSize: fit(w.languages[0].name, 60) }}>{w.languages[0].name}</p>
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
          <div className="mt-6 flex flex-wrap gap-2.5">
            {w.topics.slice(0, 6).map((t, i) => (
              <motion.span key={t.name} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.1, type: "spring" }}
                className="max-w-full rounded-full border-2 border-ink bg-white px-4 py-2 font-display leading-tight" style={{ fontSize: i === 0 ? fit(t.name, 30) : i < 3 ? fit(t.name, 21) : fit(t.name, 16) }}>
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

  if (SPONSOR.url) {
    slides.push({
      key: "sponsor", bg: "#fbfbfa", fg: "#0d0d0d",
      ms: SPONSOR.ms, lockMs: SPONSOR.lockMs, full: true, interactive: true,
      nextEntry: { kind: "grow", corner: "br" },
      render: (_a, ctx) => <SponsorSlide progress={ctx.progress} onBack={ctx.back} />,
    });
  }

  slides.push({
    key: "power", bg: "#0d0d0d", fg: "#fff",
    render: () => (
      <>
        <Kicker>Your power level</Kicker>
        <motion.p initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", delay: 0.2 }} className="font-display mt-6 text-lime leading-[0.95]" style={{ fontSize: fit(w.powerLevel.title, 72) }}>
          {w.powerLevel.title}
        </motion.p>
        <p className="mt-6 text-2xl opacity-80">{w.powerLevel.tagline}</p>
        <p className="mt-12 font-mono tracking-mono text-sm opacity-60">TAP TO SEE YOUR CARD →</p>
      </>
    ),
  });
  return slides;
}

const EASE_WIPE = [0.76, 0, 0.24, 1] as const;
const EASE_SLIDE = [0.65, 0, 0.35, 1] as const;

type Corner = "br" | "tr" | "bl";
type Entry = { kind: "grow"; corner: Corner } | { kind: "slide"; from: "top" | "right" };

/**
 * How each slide arrives, in a repeating pattern: grow out of a corner sticker, or
 * slide in from the top / right. Slide 0 is the first screen and never "arrives".
 */
const ENTRIES: Entry[] = [
  { kind: "grow", corner: "br" },
  { kind: "slide", from: "top" },
  { kind: "grow", corner: "tr" },
  { kind: "slide", from: "right" },
  { kind: "grow", corner: "bl" },
  { kind: "slide", from: "top" },
  { kind: "grow", corner: "br" },
  { kind: "slide", from: "right" },
];
const entryFor = (idx: number): Entry => ENTRIES[(Math.max(1, idx) - 1) % ENTRIES.length];

/** Sticker placement (CSS) and the matching transform that shrinks a full slide onto it. */
const CORNERS: Record<Corner, { cls: string; x: string; y: string; rotate: number }> = {
  br: { cls: "bottom-7 right-6", x: "36%", y: "43%", rotate: -12 },
  tr: { cls: "top-20 right-6", x: "36%", y: "-36%", rotate: 10 },
  bl: { cls: "bottom-7 left-6", x: "-36%", y: "43%", rotate: 12 },
};

const FULL = { x: "0%", y: "0%", scale: 1, rotate: 0, borderRadius: 0, filter: "brightness(1)" };

/** Where a slide waits before it arrives (and returns to when you go back past it). */
function hiddenAt(e: Entry) {
  if (e.kind === "grow") {
    const c = CORNERS[e.corner];
    return { ...FULL, x: c.x, y: c.y, scale: 0.16, rotate: c.rotate, borderRadius: 120, transition: { duration: 0.6, ease: EASE_WIPE } };
  }
  return e.from === "top"
    ? { ...FULL, y: "-100%", transition: { duration: 0.65, ease: EASE_SLIDE } }
    : { ...FULL, x: "100%", transition: { duration: 0.65, ease: EASE_SLIDE } };
}

/** What a slide does while the next one arrives on top of it (moves aside, dims). */
function coveredBy(e: Entry) {
  const t = { duration: e.kind === "grow" ? 0.7 : 0.65, ease: e.kind === "grow" ? EASE_WIPE : EASE_SLIDE };
  if (e.kind === "grow") return { ...FULL, scale: 0.94, filter: "brightness(0.7)", transition: t };
  return e.from === "top"
    ? { ...FULL, y: "28%", filter: "brightness(0.6)", transition: t }
    : { ...FULL, x: "-28%", filter: "brightness(0.6)", transition: t };
}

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
  const slideMsRef = useRef(SLIDE_MS);
  const lockMsRef = useRef(0);

  const go = useCallback(
    (d: number) => {
      // Some slides (the sponsor) can't be skipped forward for their first seconds.
      if (d > 0 && elapsed.current < lockMsRef.current) return;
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
  slideMsRef.current = slides[i]?.ms ?? SLIDE_MS;
  lockMsRef.current = slides[i]?.lockMs ?? 0;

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
        setProgress(Math.min(1, elapsed.current / slideMsRef.current));
        if (elapsed.current >= slideMsRef.current) go(1);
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

  const own = slides[i - 1]?.nextEntry ?? entryFor(i);
  const after = s.nextEntry ?? entryFor(i + 1);
  const locked = !!s.lockMs && elapsed.current < s.lockMs;
  const ctx: SlideCtx = { progress, back: () => go(-1) };
  // The sticker previews the next slide, at the corner it will grow out of.
  const sticker = nextSlide && after.kind === "grow" ? CORNERS[after.corner] : null;

  // Each slide keeps these variants while it exits, so it knows how it arrived (to
  // reverse that when you go back) and how the next one covers it.
  const variants = {
    enter: (d: number) =>
      d > 0 ? (i === 0 ? { ...FULL, y: "100%", transition: { duration: 0.75, ease: EASE_WIPE } } : hiddenAt(own)) : coveredBy(after),
    center: { ...FULL, transition: { duration: own.kind === "grow" ? 0.7 : 0.65, ease: own.kind === "grow" ? EASE_WIPE : EASE_SLIDE } },
    exit: (d: number) => (d > 0 ? coveredBy(after) : hiddenAt(own)),
  };

  return (
    <Stage fixed onPrev={() => go(-1)} onNext={() => go(1)} prevDisabled={i === 0} nextDisabled={locked}>
      {/* initial: the first slide wipes in over the loading screen; not when starting at the end. */}
      <AnimatePresence initial={startAt === "first"} custom={dir}>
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
          {s.full ? (
            <div className="pointer-events-none relative h-full">{s.render(true, ctx)}</div>
          ) : (
          <div
            className={`pointer-events-none relative h-full px-7 ${sticker?.cls.startsWith("top") ? "pt-36" : "pt-16"} ${
              sticker && !sticker.cls.startsWith("top") ? "pb-24" : "pb-10"
            } flex flex-col overflow-hidden`}
          >
            <div className="my-auto w-full min-w-0">
              <Reveal node={s.render(true, ctx)} delay={dir > 0 ? 0.5 : 0.25} />
            </div>
          </div>
          )}

          {sticker && nextSlide && (
            <motion.div
              aria-hidden
              className={`pointer-events-none absolute ${sticker.cls} w-16 h-16 rounded-[14px] border-2`}
              style={{ background: nextSlide.bg, borderColor: s.fg, boxShadow: `4px 4px 0 0 ${s.fg === "#fff" ? "rgba(255,255,255,0.85)" : "#0d0d0d"}` }}
              initial={{ opacity: 0, scale: 0.4, rotate: sticker.rotate + 30 }}
              animate={{ opacity: 1, scale: 1, rotate: [sticker.rotate, sticker.rotate + 6, sticker.rotate], y: [0, -6, 0] }}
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
      {!s.interactive && (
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
