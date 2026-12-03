"use client";
import { useRef, useState } from "react";
import { toBlob } from "html-to-image";
import { Card, CARD_H, CARD_W, STYLE_LABELS, VARIANTS, type CardStyle } from "./cards";
import { useElementWidth } from "@/hooks/useElementWidth";
import { pick, rankLabel } from "@/lib/format";
import type { Wrapped } from "@/lib/types";

const STYLES: CardStyle[] = ["og", "poster", "headline", "bento"];
const TRANSPARENT_PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export function CardStudio({ w, shareUrl, onReplay }: { w: Wrapped; shareUrl: string; onReplay?: () => void }) {
  const [style, setStyle] = useState<CardStyle>(() => pick(w.username, STYLES));
  const [variant, setVariant] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [boxRef, boxW] = useElementWidth<HTMLDivElement>();
  const width = Math.min(boxW || CARD_W, CARD_W);
  const scale = width / CARD_W;

  const shareText = `My ${w.year} on LeetCode: ${w.yearStats.submissions} submissions, ${w.yearStats.longestStreak}-day streak, ${w.solved.total} solved. ${rankLabel(w)}.`;

  const render = async () => {
    if (!cardRef.current) throw new Error("no card");
    await document.fonts.ready;
    const blob = await toBlob(cardRef.current, {
      pixelRatio: 3, // 360×640 → 1080×1920
      cacheBust: true,
      imagePlaceholder: TRANSPARENT_PX, // if an avatar can't be loaded cross-origin
      style: { transform: "none" },
    });
    if (!blob) throw new Error("render failed");
    return blob;
  };

  const flash = (m: string) => {
    setNote(m);
    setTimeout(() => setNote(null), 2500);
  };

  const download = async () => {
    setBusy(true);
    try {
      const blob = await render();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `leetcode-wrapped-${w.username}-${w.year}-${style}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {
      flash("Couldn't create the image. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const nativeShare = async () => {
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
      if ((e as Error).name !== "AbortError") flash("Sharing isn't available here. Use download instead.");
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
  const btn = "rounded-full border-[3px] border-ink px-5 py-3 font-display text-base active:scale-95 transition-transform disabled:opacity-60";

  return (
    <div className="grid lg:grid-cols-[auto_1fr] gap-10 items-start">
      <div ref={boxRef} className="w-full max-w-[360px] mx-auto">
        <div className="rounded-[26px]" style={{ width, height: CARD_H * scale, boxShadow: "8px 8px 0 0 #0d0d0d" }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: CARD_W, height: CARD_H }}>
            <div ref={cardRef} style={{ width: CARD_W, height: CARD_H }}>
              <Card w={w} style={style} variant={variant} />
            </div>
          </div>
        </div>
      </div>

      <div>
        <p className="font-mono tracking-mono text-sm text-ink/60">YOUR CARD</p>
        <h2 className="font-display text-4xl sm:text-5xl mt-2 leading-tight">Pick a style. Share it.</h2>

        <div className="mt-8 flex flex-wrap gap-3" role="tablist" aria-label="Card style">
          {STYLES.map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={style === s}
              onClick={() => { setStyle(s); setVariant(0); }}
              className={`rounded-full border-2 border-ink px-4 py-2 font-mono tracking-mono text-xs uppercase ${style === s ? "bg-ink text-lime" : "bg-white"}`}
            >
              {STYLE_LABELS[s]}
            </button>
          ))}
          {VARIANTS[style] > 1 && (
            <button onClick={() => setVariant((v) => (v + 1) % VARIANTS[style])} className="rounded-full border-2 border-ink px-4 py-2 font-mono tracking-mono text-xs uppercase bg-lime">
              Colour ↻
            </button>
          )}
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={download} disabled={busy} className={`${btn} bg-ink text-lime`}>{busy ? "Rendering…" : "Download PNG ↓"}</button>
          <button onClick={nativeShare} disabled={busy} className={`${btn} bg-lime`}>Share</button>
          <a href={xUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-white`}>Post on X</a>
          <a href={liUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-white`}>LinkedIn</a>
          <button onClick={copy} className={`${btn} bg-white`}>Copy link</button>
        </div>
        <p aria-live="polite" className="mt-4 h-6 font-mono text-sm">{note}</p>

        {onReplay && (
          <button onClick={onReplay} className="mt-2 font-mono tracking-mono text-sm border-b-2 border-ink pb-1">↺ REPLAY STORY</button>
        )}
        <p className="mt-8 text-sm text-ink/55 max-w-md">
          Images export at 1080×1920, the size for Instagram and WhatsApp stories. Data comes from your public
          LeetCode profile and is refreshed every few hours.
        </p>
      </div>
    </div>
  );
}
