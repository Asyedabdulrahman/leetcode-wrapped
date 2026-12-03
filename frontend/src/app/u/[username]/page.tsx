import type { Metadata } from "next";
import { WrappedView } from "@/components/WrappedView";

type Props = { params: Promise<{ username: string }>; searchParams: Promise<{ year?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const u = decodeURIComponent(username);
  return {
    title: `@${u} — LeetCode Wrapped`,
    description: `@${u}'s year on LeetCode, replayed as a story.`,
  };
}

export default async function Page({ params, searchParams }: Props) {
  const { username } = await params;
  const { year } = await searchParams;
  const y = year && /^\d{4}$/.test(year) ? Number(year) : undefined;
  return <WrappedView username={decodeURIComponent(username)} year={y} />;
}
