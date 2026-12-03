import type { Wrapped } from "./types";

/** Fictional example profiles for the landing-page gallery and the demo story. */
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 10000) / 10000;
  };
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

export function demoWrapped(
  username: string,
  opts: { year?: number; intensity?: number; langs: string[]; solved: [number, number, number]; rating?: number; top?: number; title: string; tagline: string },
): Wrapped {
  const year = opts.year ?? new Date().getFullYear();
  const r = rng(username);
  const start = new Date(Date.UTC(year, 0, 1));
  const days = (Date.UTC(year + 1, 0, 1) - start.getTime()) / 86400000;
  const daily: number[] = [];
  let active = false;
  for (let i = 0; i < days; i++) {
    active = r() < (active ? 0.9 : opts.intensity ?? 0.5);
    daily.push(active ? 1 + Math.floor(r() * 7) + (r() < 0.06 ? 12 : 0) : 0);
  }
  const monthly = Array(12).fill(0);
  const weekdays = Array(7).fill(0);
  let longest = 0, run = 0, best = 0, bestIdx = 0;
  daily.forEach((c, i) => {
    const d = new Date(start.getTime() + i * 86400000);
    monthly[d.getUTCMonth()] += c;
    weekdays[d.getUTCDay()] += c;
    run = c ? run + 1 : 0;
    longest = Math.max(longest, run);
    if (c > best) { best = c; bestIdx = i; }
  });
  const nz = daily.filter(Boolean).sort((a, b) => a - b);
  const q = (p: number) => nz[Math.round((nz.length - 1) * p)] ?? 0;
  const levels = daily.map((c) => (c === 0 ? 0 : c <= q(0.25) ? 1 : c <= q(0.5) ? 2 : c <= q(0.75) ? 3 : 4));
  const argmax = (a: number[]) => a.indexOf(Math.max(...a));
  const [easy, medium, hard] = opts.solved;
  const total = easy + medium + hard;
  let left = total;
  const langs = opts.langs.map((name, i) => {
    const n = i === opts.langs.length - 1 ? left : Math.round(left * (0.55 + r() * 0.25));
    left -= n;
    return { name, solved: n, percent: Math.round((n / total) * 1000) / 10 };
  });
  const bd = new Date(start.getTime() + bestIdx * 86400000);

  return {
    username,
    realName: null,
    avatar: null,
    year,
    generatedAt: 0,
    solved: { total, easy, medium, hard },
    yearStats: {
      submissions: daily.reduce((a, b) => a + b, 0),
      activeDays: daily.filter(Boolean).length,
      longestStreak: longest,
      bestMonth: { label: MONTHS[argmax(monthly)], count: Math.max(...monthly) },
      bestWeekday: { label: DAYS[argmax(weekdays)], count: Math.max(...weekdays) },
      bestDay: { label: bd.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }), count: best },
      monthly,
      weekdays,
      daily,
      levels,
      firstWeekday: start.getUTCDay(),
    },
    languages: langs,
    topics: [
      { name: "Array", solved: Math.round(total * 0.45) },
      { name: "Dynamic Programming", solved: Math.round(total * 0.22) },
      { name: "Hash Table", solved: Math.round(total * 0.2) },
      { name: "Graph", solved: Math.round(total * 0.12) },
    ],
    ranking: Math.round(5000 + r() * 40000),
    contest: opts.rating
      ? {
          rating: opts.rating,
          globalRanking: Math.round(r() * 20000),
          topPercentage: opts.top ?? 2,
          attended: 60,
          contestsThisYear: 31,
          bestRatingThisYear: opts.rating + 40,
          ratingChangeThisYear: 112,
          history: [],
        }
      : null,
    powerLevel: { title: opts.title, tagline: opts.tagline },
    activeYears: [year],
  };
}

export const DEMO_PROFILES = [
  { style: "og" as const, bio: "Daily problem, never missed", w: demoWrapped("byte_monk", { intensity: 0.75, langs: ["Python3", "C++", "Go"], solved: [412, 803, 221], rating: 2210, top: 1.2, title: "Contest Beast", tagline: "You show up on Saturday nights and win." }) },
  { style: "poster" as const, bio: "Grinding for interviews", w: demoWrapped("dp_dragon", { intensity: 0.55, langs: ["Java", "Kotlin", "SQL", "Python3"], solved: [260, 390, 95], rating: 1890, top: 6.4, title: "Pattern Seeker", tagline: "You see the trick before reading the constraints." }) },
  { style: "headline" as const, bio: "Hard problems only", w: demoWrapped("graph_guru", { intensity: 0.6, langs: ["C++", "Rust", "Python3"], solved: [150, 520, 310], rating: 2460, top: 0.3, title: "Grandmaster", tagline: "Contest rating most people only dream about." }) },
  { style: "bento" as const, bio: "Started this year", w: demoWrapped("algo_ada", { intensity: 0.4, langs: ["JavaScript", "TypeScript", "Python3"], solved: [180, 95, 12], title: "Rising Coder", tagline: "Three digits solved and climbing." }) },
];
