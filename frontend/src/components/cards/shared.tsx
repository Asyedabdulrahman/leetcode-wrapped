import { SITE_NAME } from "@/lib/format";
import type { Wrapped } from "@/lib/types";

export const CARD_W = 360;
export const CARD_H = 640;

export type CardStyle = "og" | "poster" | "headline" | "bento";

export const STYLE_LABELS: Record<CardStyle, string> = {
  og: "OG style",
  poster: "Poster style",
  headline: "Headline style",
  bento: "Bento style",
};

/** Variants each style can be shown in; the user cycles through them with "Colour". */
export const VARIANTS: Record<CardStyle, number> = { og: 1, poster: 3, headline: 2, bento: 1 };

export interface CardProps {
  w: Wrapped;
  variant?: number;
}

/** Fixed 360×640 canvas (9:16). Export renders it at 3× = 1080×1920. */
export function CardCanvas({ children, bg, className = "" }: { children: React.ReactNode; bg: string; className?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-[26px] flex flex-col ${className}`}
      style={{ width: CARD_W, height: CARD_H, background: bg }}
    >
      {children}
    </div>
  );
}

export function CardFooter({ year, dark = true, mono = true }: { year: number; dark?: boolean; mono?: boolean }) {
  const c = dark ? "text-white/80" : "text-ink";
  return (
    <div className={`mt-auto flex items-center justify-between text-[10px] ${mono ? "font-mono" : ""} ${c}`}>
      <span className="flex items-center gap-1.5">
        <span className={`inline-block w-2 h-2 rounded-[2px] ${dark ? "bg-white" : "bg-ink"}`} />
        {SITE_NAME}
      </span>
      <span className="tracking-[0.12em] uppercase">Wrapped {year}</span>
    </div>
  );
}
