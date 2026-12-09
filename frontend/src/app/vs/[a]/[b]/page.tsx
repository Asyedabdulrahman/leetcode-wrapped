import { CompareView } from "@/components/CompareView";

type Props = { params: Promise<{ a: string; b: string }> };

export async function generateMetadata({ params }: Props) {
  const { a, b } = await params;
  const ua = decodeURIComponent(a);
  const ub = decodeURIComponent(b);
  const title = `@${ua} vs @${ub}`;
  const description = `Head-to-head LeetCode comparison between @${ua} and @${ub}: submissions, streaks, solved problems, and contest rating.`;
  const canonical = `/vs/${encodeURIComponent(ua)}/${encodeURIComponent(ub)}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function Page({ params }: Props) {
  const { a, b } = await params;
  return <CompareView a={decodeURIComponent(a)} b={decodeURIComponent(b)} />;
}
