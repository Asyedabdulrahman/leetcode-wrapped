"use client";
import { motion } from "framer-motion";
import { forwardRef, useMemo } from "react";

/**
 * The phone-shaped "stage" shared by the story and the card picker.
 * Phones: the frame is the whole screen. Wider screens: a 9:19.5 frame centered on a
 * dark backdrop, with round arrow buttons outside it.
 */
export function Stage({
  children,
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  fixed = false,
  frameStyle,
}: {
  children: React.ReactNode;
  onPrev?: () => void;
  onNext?: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  /** Overlay the whole viewport (story) instead of sitting in the page (card picker). */
  fixed?: boolean;
  frameStyle?: React.CSSProperties;
}) {
  return (
    <div
      className={`${fixed ? "fixed inset-0 z-50" : "relative min-h-dvh"} bg-[#0b0b0b] flex items-center justify-center md:gap-7 select-none`}
    >
      {onPrev && <StageArrow dir="prev" onClick={onPrev} disabled={prevDisabled} />}
      <Frame style={frameStyle}>{children}</Frame>
      {onNext && <StageArrow dir="next" onClick={onNext} disabled={nextDisabled} />}
    </div>
  );
}

export const Frame = forwardRef<HTMLDivElement, { children: React.ReactNode; style?: React.CSSProperties }>(
  function Frame({ children, style }, ref) {
    return (
      <div
        ref={ref}
        // inline-size container: slide text scales with the frame width (cqw units).
        style={{ containerType: "inline-size", ...style }}
        className="relative w-full h-dvh overflow-hidden md:w-auto md:h-[min(92dvh,860px)] md:aspect-[9/19.5] md:rounded-[28px] md:border md:border-white/15 md:shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
      >
        {children}
      </div>
    );
  },
);

function StageArrow({ dir, onClick, disabled }: { dir: "prev" | "next"; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={dir === "prev" ? "Previous" : "Next"}
      onClick={onClick}
      disabled={disabled}
      className="hidden md:flex cursor-pointer w-12 h-12 shrink-0 rounded-full border border-white/40 text-white/90 items-center justify-center text-xl transition-all duration-200 hover:border-white hover:scale-105 active:scale-95 disabled:opacity-25 disabled:cursor-default disabled:hover:scale-100"
    >
      {dir === "prev" ? "←" : "→"}
    </button>
  );
}

/** Thin segmented progress bars at the top of the frame. */
export function ProgressBars({ count, index, progress, color }: { count: number; index: number; progress: number; color: string }) {
  return (
    <div className="absolute top-0 inset-x-0 z-30 px-3 pt-3 flex gap-1">
      {Array.from({ length: count }, (_, j) => (
        <div key={j} className="h-[3px] flex-1 rounded-full overflow-hidden" style={{ background: `color-mix(in srgb, ${color} 28%, transparent)` }}>
          <div className="h-full rounded-full" style={{ background: color, width: `${j < index ? 100 : j === index ? progress * 100 : 0}%` }} />
        </div>
      ))}
    </div>
  );
}

const CONFETTI_COLORS = ["#d4ff3a", "#3ddc5a", "#ff4fa8", "#2f3bff", "#ff7a1a", "#c9b8ff", "#ffffff"];

/** A short burst of falling confetti. Change `burst` to fire it again. */
export function Confetti({ burst, count = 34 }: { burst: number; count?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        // Deterministic per burst so renders are stable.
        const r = (n: number) => {
          const x = Math.sin((burst + 1) * 9301 + i * 49297 + n * 233) * 43758.5453;
          return x - Math.floor(x);
        };
        return {
          left: r(1) * 100,
          size: 5 + r(2) * 6,
          drift: (r(3) - 0.5) * 120,
          spin: (r(4) - 0.5) * 720,
          delay: r(5) * 0.35,
          duration: 1.5 + r(6) * 1.1,
          color: CONFETTI_COLORS[Math.floor(r(7) * CONFETTI_COLORS.length)],
          round: r(8) > 0.65,
        };
      }),
    [burst, count],
  );
  if (burst <= 0) return null;
  return (
    <div key={burst} className="pointer-events-none absolute inset-0 z-40 overflow-hidden" style={{ containerType: "size" }} aria-hidden>
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          className="absolute top-0 block"
          style={{ left: `${p.left}%`, width: p.size, height: p.size * (p.round ? 1 : 0.6), background: p.color, borderRadius: p.round ? 999 : 1 }}
          initial={{ y: -20, x: 0, rotate: 0, opacity: 1 }}
          animate={{ y: "105cqh", x: p.drift, rotate: p.spin, opacity: [1, 1, 0] }}
          transition={{ duration: p.duration, delay: p.delay, ease: [0.2, 0.6, 0.4, 1] }}
        />
      ))}
    </div>
  );
}
