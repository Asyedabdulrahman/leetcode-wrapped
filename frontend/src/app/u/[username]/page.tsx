import type { Metadata } from "next";
import { WrappedView } from "@/components/WrappedView";

type Props = { params: Promise<{ username: string }>; searchParams: Promise<{ year?: string; card?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const u = decodeURIComponent(username);
  const title = `@${u}'s LeetCode Wrapped`;
  const description = `See @${u}'s year on LeetCode: submissions, streaks, top languages, contest rating, and shareable Wrapped card.`;
  const canonical = `/u/${encodeURIComponent(u)}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: "profile",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function Page({ params, searchParams }: Props) {
  const { username } = await params;
  const { year, card } = await searchParams;
  const y = year && /^\d{4}$/.test(year) ? Number(year) : undefined;
  // ?card=1 (links from the live globe / latest strip) skips the story and opens the end card.
  return <WrappedView username={decodeURIComponent(username)} year={y} startOnCard={card === "1"} />;
}
