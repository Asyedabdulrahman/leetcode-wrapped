"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { toBlob } from "html-to-image";
import {
  Card,
  CARD_H,
  CARD_W,
  ScaledCard,
  STYLE_LABELS,
  VARIANT_COLORS,
  type CardStyle,
} from "./cards";
import { useElementWidth } from "@/hooks/useElementWidth";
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
}: {
  w: Wrapped;
  shareUrl: string;
  instructor?: string | null;
  onChangeInstructor?: (name: string | null) => void;
  onReplay?: () => void;
}) {
  const [styleIdx, setStyleIdx] = useState(0);
  const [variant, setVariant] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [dragX, setDragX] = useState(0);

  const cardRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const [boxRef, boxW] = useElementWidth<HTMLDivElement>();

  const style = STYLES[styleIdx];
  const swatches = VARIANT_COLORS[style];
  const safeVariant = variant % swatches.length;
  const width = Math.min(boxW || CARD_W, CARD_W);
  const scale = width / CARD_W;

  const selectStyle = (idx: number) => {
    const next = (idx + STYLES.length) % STYLES.length;
    setStyleIdx(next);
    setVariant(0);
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
  const btn = "cursor-pointer rounded-full border-[3px] border-ink px-5 py-3 font-display text-base active:scale-95 transition-transform disabled:opacity-60";

  const mobileCardW = 248;

  return (
    <>
      {/* Dedicated offscreen 1:1 export canvas so PNG export works identically on mobile and desktop */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden>
        <div ref={cardRef} style={{ width: CARD_W, height: CARD_H }}>
          <Card w={w} style={style} variant={safeVariant} instructor={instructor} rounded={false} />
        </div>
      </div>

      {/* MOBILE SWIPEABLE STUDIO */}
      <div className="md:hidden fixed inset-0 z-40 bg-ink text-white flex flex-col justify-between overflow-y-auto px-4 pt-3 pb-5 select-none">
        <div>
          <div className="flex gap-1.5">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="h-1 flex-1 rounded-full bg-white/85" />
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between font-mono text-[11px] tracking-mono uppercase">
            {onReplay ? (
              <button type="button" onClick={onReplay} className="cursor-pointer text-white/85 hover:text-lime">
                ← Back
              </button>
            ) : (
              <Link href="/" className="text-white/85 hover:text-lime">← Home</Link>
            )}
            <span className="text-white/55">Swipe for styles</span>
          </div>
        </div>

        {/* Horizontal Touch Carousel */}
        <div
          className="relative my-3 flex items-center justify-center overflow-hidden touch-pan-y"
          onPointerDown={(e) => {
            dragStart.current = { x: e.clientX, y: e.clientY, active: true };
            setDragX(0);
          }}
          onPointerMove={(e) => {
            if (!dragStart.current?.active) return;
            const dx = e.clientX - dragStart.current.x;
            setDragX(dx);
          }}
          onPointerUp={() => {
            if (!dragStart.current?.active) return;
            if (dragX < -45) selectStyle(styleIdx + 1);
            else if (dragX > 45) selectStyle(styleIdx - 1);
            dragStart.current = null;
            setDragX(0);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            setDragX(0);
          }}
        >
          <button
            type="button"
            aria-label="Previous style"
            onClick={() => selectStyle(styleIdx - 1)}
            className="cursor-pointer absolute left-0 z-10 w-8 h-8 rounded-full border border-white/25 bg-ink/80 flex items-center justify-center text-sm"
          >
            ←
          </button>

          <div
            className="flex items-center justify-center transition-transform duration-200 ease-out"
            style={{ transform: `translateX(${dragX * 0.45}px)` }}
          >
            <div className="rounded-[20px] overflow-hidden shadow-2xl border border-white/10">
              <ScaledCard w={w} width={mobileCardW} style={style} variant={safeVariant} instructor={instructor} />
            </div>
          </div>

          <button
            type="button"
            aria-label="Next style"
            onClick={() => selectStyle(styleIdx + 1)}
            className="cursor-pointer absolute right-0 z-10 w-8 h-8 rounded-full border border-white/25 bg-ink/80 flex items-center justify-center text-sm"
          >
            →
          </button>
        </div>

        {/* Controls */}
        <div className="flex flex-col items-center">
          <div className="flex items-center gap-1.5">
            {STYLES.map((s, idx) => (
              <button
                key={s}
                type="button"
                aria-label={STYLE_LABELS[s]}
                onClick={() => selectStyle(idx)}
                className={`cursor-pointer h-1.5 rounded-full transition-all ${
                  idx === styleIdx ? "w-5 bg-white" : "w-1.5 bg-white/30"
                }`}
              />
            ))}
          </div>
          <p className="mt-2 font-mono text-[11px] tracking-mono uppercase text-white/75">{style}</p>

          {/* Circular Color Swatches */}
          {swatches.length > 1 && (
            <div className="mt-3 flex items-center justify-center gap-3">
              {swatches.map((hex, idx) => (
                <button
                  key={hex + idx}
                  type="button"
                  aria-label={`Color ${idx + 1}`}
                  onClick={() => setVariant(idx)}
                  className={`cursor-pointer w-7 h-7 rounded-full border transition-transform active:scale-90 ${
                    safeVariant === idx ? "ring-2 ring-white ring-offset-2 ring-offset-ink scale-110 border-white" : "border-white/25"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}

          {/* Compact Mentor Switcher */}
          {onChangeInstructor && (
            <div className="mt-3 w-full flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {INSTRUCTORS.slice(0, 4).map((inst) => (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => onChangeInstructor(instructor === inst.name ? null : inst.name)}
                  className={`cursor-pointer shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] ${
                    instructor === inst.name ? "border-lime bg-lime text-ink font-bold" : "border-white/20 text-white/80"
                  }`}
                >
                  {inst.name}
                </button>
              ))}
              {instructor && (
                <button
                  type="button"
                  onClick={() => onChangeInstructor(null)}
                  className="cursor-pointer shrink-0 font-mono text-[10px] text-white/55 underline px-1"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {/* Primary Actions */}
          <div className="mt-3 w-full grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={nativeShare}
              disabled={busy}
              className="cursor-pointer rounded-full bg-lime text-ink font-display text-base py-3 active:scale-95 transition-transform disabled:opacity-60"
            >
              {busy ? "Rendering…" : "Share"}
            </button>
            <button
              type="button"
              onClick={download}
              disabled={busy}
              className="cursor-pointer rounded-full border-2 border-white/40 text-white font-display text-base py-3 active:scale-95 transition-transform disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save image"}
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap justify-center gap-2 text-[11px] font-mono">
            <button type="button" onClick={instaStory} disabled={busy} className="cursor-pointer rounded-full border border-white/20 px-3 py-1 text-white/85">
              Insta Story
            </button>
            <a href={xUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              Post on X
            </a>
            <a href={liUrl} target="_blank" rel="noopener noreferrer" className="rounded-full border border-white/20 px-3 py-1 text-white/85">
              LinkedIn
            </a>
            <button type="button" onClick={copy} className="cursor-pointer rounded-full border border-white/20 px-3 py-1 text-white/85">
              Copy link
            </button>
          </div>

          {note && <p aria-live="polite" className="mt-2 font-mono text-[11px] text-lime text-center">{note}</p>}

          <div className="mt-3 w-full flex items-center justify-between font-mono text-[10px] tracking-mono uppercase text-white/65">
            {onReplay ? (
              <button type="button" onClick={onReplay} className="cursor-pointer hover:text-white">↺ Replay</button>
            ) : <span />}
            <Link href="/#compare" className="hover:text-white">Compare →</Link>
            <Link href="/" className="text-lime">Make yours →</Link>
          </div>
        </div>
      </div>

      {/* DESKTOP STUDIO */}
      <div className="hidden md:grid lg:grid-cols-[auto_1fr] gap-10 items-start">
        <div ref={boxRef} className="w-full max-w-[360px] mx-auto relative">
          <div className="rounded-[26px] overflow-hidden" style={{ width, height: CARD_H * scale, boxShadow: "8px 8px 0 0 #0d0d0d" }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: CARD_W, height: CARD_H }}>
              <Card w={w} style={style} variant={safeVariant} instructor={instructor} rounded={false} />
            </div>
          </div>
        </div>

        <div>
          <p className="font-mono tracking-mono text-sm text-ink/60">YOUR CARD</p>
          <h2 className="font-display text-4xl sm:text-5xl mt-2 leading-tight">Pick a style. Share it.</h2>

          <div className="mt-8 flex flex-wrap items-center gap-3" role="tablist" aria-label="Card style">
            {STYLES.map((s, idx) => (
              <button
                key={s}
                role="tab"
                aria-selected={style === s}
                onClick={() => selectStyle(idx)}
                className={`cursor-pointer rounded-full border-2 border-ink px-4 py-2 font-mono tracking-mono text-xs uppercase ${style === s ? "bg-ink text-lime" : "bg-white"}`}
              >
                {STYLE_LABELS[s]}
              </button>
            ))}
          </div>

          {swatches.length > 1 && (
            <div className="mt-4 flex items-center gap-2.5">
              <span className="font-mono tracking-mono text-xs text-ink/60 uppercase mr-1">Colour:</span>
              {swatches.map((hex, idx) => (
                <button
                  key={hex + idx}
                  type="button"
                  aria-label={`Color ${idx + 1}`}
                  onClick={() => setVariant(idx)}
                  className={`cursor-pointer w-7 h-7 rounded-full border-2 border-ink transition-transform hover:scale-110 ${
                    safeVariant === idx ? "ring-2 ring-ink ring-offset-2 ring-offset-paper scale-110" : ""
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}

          {onChangeInstructor && (
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span className="font-mono tracking-mono text-xs text-ink/60 uppercase mr-1">DSA Mentor:</span>
              {INSTRUCTORS.slice(0, 4).map((inst) => (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => onChangeInstructor(instructor === inst.name ? null : inst.name)}
                  className={`cursor-pointer rounded-full border-2 border-ink px-3 py-1 font-mono text-xs ${
                    instructor === inst.name ? "bg-ink text-lime" : "bg-white"
                  }`}
                >
                  {inst.name}
                </button>
              ))}
              {instructor && (
                <button
                  type="button"
                  onClick={() => onChangeInstructor(null)}
                  className="cursor-pointer font-mono text-xs text-ink/55 underline ml-1"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          <div className="mt-8 flex flex-wrap gap-3">
            <button onClick={download} disabled={busy} className={`${btn} bg-ink text-lime`}>{busy ? "Rendering…" : "Download PNG ↓"}</button>
            <button onClick={nativeShare} disabled={busy} className={`${btn} bg-lime`}>Share</button>
            <a href={xUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-white`}>Post on X</a>
            <button onClick={instaStory} disabled={busy} className={`${btn} bg-white`}>Insta Story</button>
            <a href={liUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-white`}>LinkedIn</a>
            <button onClick={copy} className={`${btn} bg-white`}>Copy link</button>
          </div>
          <p aria-live="polite" className="mt-4 h-6 font-mono text-sm">{note}</p>

          {onReplay && (
            <button onClick={onReplay} className="cursor-pointer mt-2 font-mono tracking-mono text-sm border-b-2 border-ink pb-1">↺ REPLAY STORY</button>
          )}
          <p className="mt-8 text-sm text-ink/55 max-w-md">
            Images export at 1080×1920, the size for Instagram and WhatsApp stories. Data comes from your public
            LeetCode profile and is refreshed every few hours.
          </p>
        </div>
      </div>
    </>
  );
}
