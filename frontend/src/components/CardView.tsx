"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { CARD_H, CARD_W, ScaledCard } from "./cards";
import type { Wrapped } from "@/lib/types";

/**
 * Someone else's finished card, view only (opened from the home page avatars).
 * No style picker or share tools: just the card and a few ways onward.
 */
export function CardView({ w, onWatchStory }: { w: Wrapped; onWatchStory: () => void }) {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const fit = () => {
      // Fit the whole card on screen, leaving room for the buttons below it.
      const byHeight = ((window.innerHeight - 150) * CARD_W) / CARD_H;
      setWidth(Math.round(Math.max(240, Math.min(440, window.innerWidth - 32, byHeight))));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <main className="min-h-dvh bg-[#0b0b0b] text-white flex flex-col items-center justify-center px-4 py-6">
      {width > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-[18px] overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.6)]"
        >
          <ScaledCard w={w} width={width} style="bento" variant={0} instructor={null} />
        </motion.div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3" style={{ maxWidth: width || undefined }}>
        <button
          type="button"
          onClick={onWatchStory}
          className="cursor-pointer rounded-full border border-white/25 px-5 py-2.5 font-mono text-xs tracking-mono uppercase hover:border-white/60"
        >
          ▶ Watch their story
        </button>
        <Link
          href="/"
          className="rounded-full bg-lime text-ink px-5 py-2.5 font-mono text-xs tracking-mono uppercase hover:brightness-95"
        >
          Make yours →
        </Link>
      </div>
      <Link href={`/#compare`} className="mt-4 font-mono text-[11px] tracking-mono uppercase text-white/50 hover:text-white">
        VS @{w.username} →
      </Link>
    </main>
  );
}
