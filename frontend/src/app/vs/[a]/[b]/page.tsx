import { CompareView } from "@/components/CompareView";

type Props = { params: Promise<{ a: string; b: string }> };

export async function generateMetadata({ params }: Props) {
  const { a, b } = await params;
  return { title: `@${decodeURIComponent(a)} vs @${decodeURIComponent(b)} — LeetCode Wrapped` };
}

export default async function Page({ params }: Props) {
  const { a, b } = await params;
  return <CompareView a={decodeURIComponent(a)} b={decodeURIComponent(b)} />;
}
