import type { CardProps, CardStyle } from "./shared";
import { OgCard } from "./OgCard";
import { PosterCard } from "./PosterCard";
import { HeadlineCard } from "./HeadlineCard";
import { BentoCard } from "./BentoCard";
import { CARD_H, CARD_W } from "./shared";

export * from "./shared";

const CARDS: Record<CardStyle, (p: CardProps) => React.ReactElement> = {
  og: OgCard,
  poster: PosterCard,
  headline: HeadlineCard,
  bento: BentoCard,
};

export function Card({ style, ...props }: CardProps & { style: CardStyle }) {
  const C = CARDS[style];
  return <C {...props} />;
}

/** Renders a card scaled to a given display width, keeping its 360×640 layout intact. */
export function ScaledCard({ width, style, ...props }: CardProps & { style: CardStyle; width: number }) {
  const s = width / CARD_W;
  return (
    <div style={{ width, height: CARD_H * s }} className="relative">
      <div style={{ transform: `scale(${s})`, transformOrigin: "top left", position: "absolute", inset: 0 }}>
        <Card style={style} {...props} />
      </div>
    </div>
  );
}
