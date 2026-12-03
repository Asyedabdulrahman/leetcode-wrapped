"use client";
import { ScaledCard, type CardStyle } from "./cards";
import { useElementWidth } from "@/hooks/useElementWidth";
import type { Wrapped } from "@/lib/types";

/** A card that fills its parent's width, keeping the 9:16 shape. */
export function AutoCard({ w, style, variant, max = 360 }: { w: Wrapped; style: CardStyle; variant?: number; max?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  return (
    <div ref={ref} className="w-full" style={{ maxWidth: max }}>
      {width > 0 && (
        <div className="rounded-[26px] offset-shadow" style={{ boxShadow: "8px 8px 0 0 #0d0d0d" }}>
          <ScaledCard w={w} style={style} variant={variant} width={Math.min(width, max)} />
        </div>
      )}
    </div>
  );
}
