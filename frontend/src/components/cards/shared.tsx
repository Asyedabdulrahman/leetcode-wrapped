import { SITE_NAME } from "@/lib/format";
import { INSTRUCTORS } from "@/lib/instructors";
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

/** Swatch colours for each style; the user picks or cycles through them. */
export const VARIANT_COLORS: Record<CardStyle, string[]> = {
  bento: ["#0b0b0b", "#2f3bff", "#16a34a", "#f4f3ee", "#ff4fa8"],
  og: ["#121715", "#171c36"],
  poster: ["#3ddc5a", "#ff4fa8", "#2f3bff"],
  headline: ["#0b0b0b", "#2f3bff"],
};

export const VARIANTS: Record<CardStyle, number> = {
  og: VARIANT_COLORS.og.length,
  poster: VARIANT_COLORS.poster.length,
  headline: VARIANT_COLORS.headline.length,
  bento: VARIANT_COLORS.bento.length,
};

export interface CardProps {
  w: Wrapped;
  variant?: number;
  instructor?: string | null;
  rounded?: boolean;
}

/** Fixed 360×640 canvas (9:16). Export renders it at 3× = 1080×1920. */
export function CardCanvas({
  children,
  bg,
  className = "",
  rounded = true,
}: {
  children: React.ReactNode;
  bg: string;
  className?: string;
  rounded?: boolean;
}) {
  return (
    <div
      className={`relative overflow-hidden ${rounded ? "rounded-[26px]" : ""} flex flex-col ${className}`}
      style={{ width: CARD_W, height: CARD_H, background: bg }}
    >
      {children}
    </div>
  );
}

export function CardFooter({
  year,
  dark = true,
  mono = true,
  instructor,
}: {
  year: number;
  dark?: boolean;
  mono?: boolean;
  instructor?: string | null;
}) {
  const c = dark ? "text-white/80" : "text-ink";
  const matched = instructor ? INSTRUCTORS.find((i) => i.name.toLowerCase() === instructor.toLowerCase()) : undefined;
  return (
    <div className="mt-auto">
      {instructor && (
        <div
          className={`mb-2.5 flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[10px] ${
            dark ? "bg-white/10 text-white" : "bg-ink/10 text-ink"
          }`}
        >
          <span
            className={`h-5 w-5 shrink-0 rounded-full overflow-hidden flex items-center justify-center font-display text-[10px] ${
              dark ? "bg-white/20 text-white" : "bg-ink/20 text-ink"
            }`}
          >
            {matched?.image ? (
              <img
                src={matched.image}
                alt={instructor}
                width={20}
                height={20}
                decoding="async"
                className="h-full w-full object-cover"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              />
            ) : (
              instructor[0]?.toUpperCase()
            )}
          </span>
          <span className="font-mono tracking-[0.04em] truncate">
            LEARNED FROM <b className="font-semibold">{instructor}</b>
          </span>
        </div>
      )}
      <div className={`flex items-center justify-between text-[10px] ${mono ? "font-mono" : ""} ${c}`}>
        <span className="flex items-center gap-1.5">
          <span className={`inline-block w-2 h-2 rounded-[2px] ${dark ? "bg-white" : "bg-ink"}`} />
          {SITE_NAME}
        </span>
        <span className="tracking-[0.12em] uppercase">LeetCode Wrapped {year}</span>
      </div>
    </div>
  );
}
