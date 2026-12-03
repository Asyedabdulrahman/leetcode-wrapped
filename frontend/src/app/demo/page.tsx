import { WrappedView } from "@/components/WrappedView";
import { DEMO_PROFILES } from "@/lib/demo";

export const metadata = { title: "Demo — LeetCode Wrapped" };

export default function Demo() {
  const w = DEMO_PROFILES[0].w;
  return <WrappedView username={w.username} demo={w} />;
}
