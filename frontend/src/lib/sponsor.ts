/**
 * The sponsored slide in the story (shown just before the power-level slide).
 * It only appears while `url` is set, so the CTA never points nowhere.
 */
export const SPONSOR = {
  /** Id used to count views and clicks (see /api/ad/{id}/report). */
  id: "vanakkam-dsa",
  name: "Vanakkam DSA",
  /** Path under /public (e.g. "/sponsors/vanakkam-dsa.png"); null shows a "VD" monogram. */
  logo: "/sponsors/vanakkam-dsa.jpg" as string | null,
  /** Where the CTA goes. Empty hides the slide. */
  url: "https://vanakkamdsa.com/?utm_source=leetwrapped&utm_medium=story_ad&utm_campaign=wrapped_2026",
  /** Brand colours (from vanakkamdsa.com): solid for small text, gradient for the big bits. */
  accent: "#7c5cf6",
  gradient: "linear-gradient(90deg, #8b5cf6 0%, #3b82f6 100%)",
  headline: "Master DSA in Tamil.",
  headlineAccent: "Crack product company interviews.",
  sub: "A mentor-led cohort by Hareesh Rajendran, LeetCode Knight.",
  cta: "Explore the course",
  /** How long the slide stays, and how long before "next" unlocks. */
  ms: 8000,
  lockMs: 3000,
};
