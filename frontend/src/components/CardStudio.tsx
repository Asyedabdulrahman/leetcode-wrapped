"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toBlob } from "html-to-image";
import { Card, CARD_H, CARD_W, ScaledCard, VARIANT_COLORS, type CardStyle } from "./cards";
import { Confetti, Frame, ProgressBars } from "./Stage";
import { rankLabel } from "@/lib/format";
import { INSTRUCTORS } from "@/lib/instructors";
import type { Wrapped } from "@/lib/types";

const STYLES: CardStyle[] = ["bento", "og", "poster", "headline"];
const TRANSPARENT_PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export function CardStudio({
  w,
  shareUrl,
  instructor = null,
  onChangeInstructor,
  onReplay,
  onBack,
  vsHref = "/#compare",
}: {
  w: Wrapped;
  shareUrl: string;
  instructor?: string | null;
  onChangeInstructor?: (name: string | null) => void;
  onReplay?: () => void;
  /** "← Back": return to the story, or (when absent) go home. */
  onBack?: () => void;
  vsHref?: string;
}) {
  const [styleIdx, setStyleIdx] = useState(0);
  // Each style remembers its own colour while you swipe around.
  const [variants, setVariants] = useState<Record<CardStyle, number>>({ bento: 0, og: 0, poster: 0, headline: 0 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  const [box, setBox] = useState({ w: 380, h: 820 });

  const cardRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const drag = useRef<{ x: number; left: number; moved: number } | null>(null);
  const activeRef = useRef(0);

  const style = STYLES[styleIdx];
  const swatches = VARIANT_COLORS[style];
  const safeVariant = variants[style] % swatches.length;
  const setVariant = (v: number) => setVariants((m) => ({ ...m, [style]: v }));

  // Card size: as wide as the frame allows while leaving room for the controls.
  const slideW = Math.max(180, Math.min(box.w * 0.76, ((box.h - 318) * CARD_W) / CARD_H, CARD_W));
  const gap = 14;
  const step = slideW + gap;

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Celebrate on arrival.
  useEffect(() => {
    const t = setTimeout(() => setBurst((b) => b + 1), 250);
    return () => clearTimeout(t);
  }, []);

  /** Scale and fade cards by distance from the center, every scroll frame. */
  const paint = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const pos = track.scrollLeft / step;
    itemRefs.current.forEach((el, idx) => {
      if (!el) return;
      const d = Math.min(1, Math.abs(idx - pos));
      el.style.transform = `scale(${1 - d * 0.1})`;
      el.style.opacity = `${1 - d * 0.5}`;
    });
    const nearest = Math.max(0, Math.min(STYLES.length - 1, Math.round(pos)));
    if (nearest !== activeRef.current) {
      activeRef.current = nearest;
      setStyleIdx(nearest);
      setBurst((b) => b + 1);
    }
  }, [step]);

  useEffect(() => {
    paint();
  }, [paint, slideW]);

  const scrollToIdx = (idx: number) => {
    const next = Math.max(0, Math.min(STYLES.length - 1, idx));
    trackRef.current?.scrollTo({ left: next * step, behavior: "smooth" });
  };

  const shareText = `My ${w.year} on LeetCode: ${w.yearStats.submissions} submissions, ${w.yearStats.longestStreak}-day streak, ${w.solved.total} solved. ${rankLabel(w)}.${instructor ? ` Learned DSA from ${instructor}.` : ""}`;

  const render = async () => {
    if (!cardRef.current) throw new Error("no card");
    await document.fonts.ready;
    const blob = await toBlob(cardRef.current, {
      pixelRatio: 3, // 360×640 → 1080×1920
      cacheBust: true,
      imagePlaceholder: TRANSPARENT_PX,
      style: { transform: "none", position: "static", left: "auto", top: "auto" },
    });
    if (!blob) throw new Error("render failed");
    return blob;
  };

  const flash = (m: string) => {
    setNote(m);
    setTimeout(() => setNote(null), 2600);
  };

  const saveBlob = (blob: Blob, filename: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await render();
      saveBlob(blob, `leetcode-wrapped-${w.username}-${w.year}-${style}.png`);
      flash("Image saved!");
    } catch {
      flash("Couldn't create the image. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const instaStory = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await render();
      const filename = `leetcode-wrapped-${w.username}-${w.year}-${style}.png`;
      const file = new File([blob], filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        saveBlob(blob, filename);
        flash("1080×1920 PNG saved — open Instagram and add it to your Story!");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") flash("Couldn't share to Instagram. Try Save image instead.");
    } finally {
      setBusy(false);
    }
  };

  const nativeShare = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await render();
      const file = new File([blob], `leetcode-wrapped-${w.username}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: shareText, url: shareUrl });
      } else if (navigator.share) {
        await navigator.share({ text: shareText, url: shareUrl });
      } else {
        await copy();
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") flash("Sharing isn't available here. Use Save image instead.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      flash("Link copied");
    } catch {
      flash(shareUrl);
    }
  };

  const xUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
  const liUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;

  const edgePad = Math.max(0, (box.w - slideW) / 2);

  return (
    <>
      {/* Dedicated offscreen 1:1 export canvas so PNG export works identically on mobile and desktop */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden>
        <div ref={cardRef} style={{ width: CARD_W, height: CARD_H }}>
          <Card w={w} style={style} variant={safeVariant} instructor={instructor} rounded={false} />
        </div>
      </div>

      <div className="relative min-h-dvh bg-[#0b0b0b] flex items-center justify-center md:gap-7 select-none text-white">
        <ArrowBtn dir="prev" onClick={() => scrollToIdx(styleIdx - 1)} disabled={styleIdx === 0} />

        <Frame ref={frameRef} style={{ background: "#0d0d0d" }}>
          <ProgressBars count={8} index={8} progress={1} color="#ffffff" />
          <Confetti burst={burst} />

          <div className="absolute inset-0 flex flex-col pt-7 pb-4">
            <div className="px-4 flex items-center justify-between font-mono text-[10px] tracking-mono uppercase">
              {onBack ? (
                <button type="button" onClick={onBack} className="cursor-pointer text-white/85 hover:text-lime">← Back</button>
              ) : (
                <Link href="/" className="text-white/85 hover:text-lime">← Home</Link>
              )}
              <span className="text-white/55">Swipe for styles</span>
            </div>

            {/* Carousel: native scroll-snap (touch, trackpad) plus mouse drag. */}
            <div
              ref={trackRef}
              onScroll={() => requestAnimationFrame(paint)}
              onPointerDown={(e) => {
                if (e.pointerType !== "mouse" || !trackRef.current) return;
                drag.current = { x: e.clientX, left: trackRef.current.scrollLeft, moved: 0 };
                trackRef.current.style.scrollSnapType = "none";
                trackRef.current.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!drag.current || !trackRef.current) return;
                const dx = e.clientX - drag.current.x;
                drag.current.moved = Math.max(drag.current.moved, Math.abs(dx));
                trackRef.current.scrollLeft = drag.current.left - dx;
              }}
              onPointerUp={(e) => {
                const t = trackRef.current;
                const d = drag.current;
                drag.current = null;
                if (!t || !d) return;
                const dx = e.clientX - d.x;
                // A flick moves one card even if it didn't reach halfway.
                const from = Math.round(d.left / step);
                const target = Math.abs(dx) > 40 ? from + (dx < 0 ? 1 : -1) : Math.round(t.scrollLeft / step);
                scrollToIdx(target);
                setTimeout(() => { if (t) t.style.scrollSnapType = ""; }, 450);
              }}
              className="mt-3 flex-1 min-h-0 flex items-center overflow-x-auto overflow-y-hidden snap-x snap-mandatory no-scrollbar cursor-grab active:cursor-grabbing"
              style={{ gap, paddingInline: edgePad, scrollPaddingInline: edgePad }}
            >
              {STYLES.map((st, idx) => (
                <div
                  key={st}
                  ref={(el) => { itemRefs.current[idx] = el; }}
                  className="snap-center shrink-0 rounded-[18px] overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.5)] will-change-transform"
                  style={{ width: slideW, transition: "transform 80ms linear, opacity 80ms linear" }}
                  onClick={() => idx !== styleIdx && scrollToIdx(idx)}
                >
                  <ScaledCard
                    w={w}
                    width={slideW}
                    style={st}
                    variant={variants[st] % VARIANT_COLORS[st].length}
                    instructor={instructor}
                  />
                </div>
              ))}
            </div>

            <div className="px-4 flex flex-col items-center">
              <div className="mt-3 flex items-center gap-1.5">
                {STYLES.map((st, idx) => (
                  <button
                    key={st}
                    type="button"
                    aria-label={st}
                    onClick={() => scrollToIdx(idx)}
                    className={`cursor-pointer h-1.5 rounded-full transition-all duration-300 ${idx === styleIdx ? "w-5 bg-white" : "w-1.5 bg-white/30"}`}
                  />
                ))}
              </div>
              <p className="mt-1.5 font-mono text-[10px] tracking-mono uppercase text-white/70">{style}</p>

              <div className="mt-3 h-8 flex items-center justify-center gap-2.5">
                {swatches.map((hex, idx) => (
                  <button
                    key={hex + idx}
                    type="button"
                    aria-label={`Color ${idx + 1}`}
                    onClick={() => setVariant(idx)}
                    className={`cursor-pointer w-6 h-6 rounded-full border transition-all duration-200 hover:scale-110 active:scale-90 ${
                      safeVariant === idx ? "ring-2 ring-white ring-offset-2 ring-offset-[#0d0d0d] scale-110 border-white" : "border-white/25"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              {onChangeInstructor && (
                // w-max + mx-auto: centered when it fits, scrollable from the first chip when it doesn't.
                <div className="mt-2 w-full overflow-x-auto no-scrollbar">
                  <div className="w-max mx-auto flex items-center gap-1.5">
                  {INSTRUCTORS.slice(0, 4).map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      onClick={() => onChangeInstructor(instructor === inst.name ? null : inst.name)}
                      className={`cursor-pointer shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors ${
                        instructor === inst.name ? "border-lime bg-lime text-ink font-bold" : "border-white/20 text-white/75 hover:border-white/50"
                      }`}
                    >
                      {inst.name}
                    </button>
                  ))}
                  </div>
                </div>
              )}

              <div className="mt-3 w-full grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={nativeShare}
                  disabled={busy}
                  className="cursor-pointer rounded-full bg-lime text-ink font-display text-sm py-2.5 transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-60"
                >
                  {busy ? "Rendering…" : "Share"}
                </button>
                <button
                  type="button"
                  onClick={download}
                  disabled={busy}
                  className="cursor-pointer rounded-full border border-white/45 text-white font-display text-sm py-2.5 transition-transform hover:scale-[1.02] hover:border-white active:scale-95 disabled:opacity-60"
                >
                  {busy ? "Saving…" : "Save image"}
                </button>
              </div>

              <div className="mt-2 flex flex-wrap justify-center gap-1.5 text-[10px] font-mono">
                <button type="button" onClick={instaStory} disabled={busy} className="cursor-pointer rounded-full border border-white/15 px-2.5 py-0.5 text-white/75 hover:text-white">Insta Story</button>
                <a href={xUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/15 px-2.5 py-0.5 text-white/75 hover:text-white">Post on X</a>
                <a href={liUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/15 px-2.5 py-0.5 text-white/75 hover:text-white">LinkedIn</a>
                <button type="button" onClick={copy} className="cursor-pointer rounded-full border border-white/15 px-2.5 py-0.5 text-white/75 hover:text-white">Copy link</button>
              </div>

              <p aria-live="polite" className="mt-1 h-4 font-mono text-[10px] text-lime text-center">{note}</p>

              <div className="mt-1 w-full flex items-center justify-between font-mono text-[10px] tracking-mono uppercase text-white/60">
                {onReplay ? (
                  <button type="button" onClick={onReplay} className="cursor-pointer hover:text-white">↺ Replay</button>
                ) : <span />}
                <a href={vsHref} className="hover:text-white">VS a friend →</a>
                <Link href="/" className="text-lime">Make yours →</Link>
              </div>
            </div>
          </div>
        </Frame>

        <ArrowBtn dir="next" onClick={() => scrollToIdx(styleIdx + 1)} disabled={styleIdx === STYLES.length - 1} />
      </div>
    </>
  );
}

function ArrowBtn({ dir, onClick, disabled }: { dir: "prev" | "next"; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={dir === "prev" ? "Previous style" : "Next style"}
      onClick={onClick}
      disabled={disabled}
      className="hidden md:flex cursor-pointer w-12 h-12 shrink-0 rounded-full border border-white/40 text-white/90 items-center justify-center text-xl transition-all duration-200 hover:border-white hover:scale-105 active:scale-95 disabled:opacity-25 disabled:cursor-default disabled:hover:scale-100"
    >
      {dir === "prev" ? "←" : "→"}
    </button>
  );
}
