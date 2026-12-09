import { WrappedView } from "@/components/WrappedView";
import { DEMO_PROFILES } from "@/lib/demo";

export const metadata = {
  title: "Demo",
  description: "Watch an interactive LeetCode Wrapped story demo and preview all four shareable card styles.",
  alternates: { canonical: "/demo" },
};

export default function Demo() {
  const w = DEMO_PROFILES[0].w;
  return <WrappedView username={w.username} demo={w} />;
}
