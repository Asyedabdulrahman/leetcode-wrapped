"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, fetchCompare } from "@/lib/api";
import { num, rankLabel } from "@/lib/format";
import type { Wrapped } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Logo } from "./Logo";

const METRICS: { label: string; get: (w: Wrapped) => number | null; fmt?: (n: number) => string }[] = [
  { label: "Submissions", get: (w) => w.yearStats.submissions },
  { label: "Active days", get: (w) => w.yearStats.activeDays },
  { label: "Longest streak", get: (w) => w.yearStats.longestStreak, fmt: (n) => `${n} days` },
  { label: "Problems solved", get: (w) => w.solved.total },
  { label: "Hard solved", get: (w) => w.solved.hard },
  { label: "Contest rating", get: (w) => (w.contest ? Math.round(w.contest.rating) : null) },
];

export function CompareView({ a, b }: { a: string; b: string }) {
  const [data, setData] = useState<{ a: Wrapped; b: Wrapped } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchCompare(a, b, undefined, ctrl.signal)
      .then(setData)
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setError(e instanceof ApiError ? e.message : "Something went wrong.");
      });
    return () => ctrl.abort();
  }, [a, b]);

  let scoreA = 0, scoreB = 0;
  const rows = data
    ? METRICS.map((m) => {
        const va = m.get(data.a), vb = m.get(data.b);
        const win = va == null || vb == null || va === vb ? 0 : va > vb ? -1 : 1;
        if (win === -1) scoreA++;
        if (win === 1) scoreB++;
        return { ...m, va, vb, win };
      })
    : [];

  return (
    <main className="min-h-dvh">
      <header className="mx-auto max-w-4xl px-5 pt-8 flex items-center justify-between">
        <Logo />
        <Link href="/#compare" className="font-mono tracking-mono text-sm">NEW →</Link>
      </header>
      <section className="mx-auto max-w-4xl px-5 py-12">
        <p className="font-mono tracking-mono text-ink/60">HEAD TO HEAD · {data?.a.year ?? new Date().getFullYear()}</p>
        {error && <p className="mt-6 text-xl">{error}</p>}
        {!data && !error && <p className="mt-6 font-display text-4xl">Loading both…</p>}
        {data && (
          <>
            <div className="mt-8 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
              {[data.a, data.b].map((w, i) => (
                <Link key={w.username} href={`/u/${encodeURIComponent(w.username)}`} className={`flex flex-col items-center text-center gap-3 ${i === 1 ? "col-start-3" : ""}`}>
                  <Avatar username={w.username} src={w.avatar} size={84} rounded="20px" />
                  <span className="font-display text-xl sm:text-3xl break-all">@{w.username}</span>
                  <span className="font-mono text-sm text-ink/60">{rankLabel(w)} · {w.powerLevel.title}</span>
                </Link>
              )).reduce<React.ReactNode[]>((acc, el, i) => (i === 0 ? [el, <span key="vs" className="font-display text-5xl sm:text-7xl">{scoreA}–{scoreB}</span>] : [...acc, el]), [])}
            </div>
            <div className="mt-12 rounded-3xl border-[3px] border-ink bg-white overflow-hidden" style={{ boxShadow: "8px 8px 0 0 #0d0d0d" }}>
              {rows.map((r) => (
                <div key={r.label} className="grid grid-cols-[1fr_auto_1fr] items-center border-b-2 border-ink/10 last:border-0">
                  <div className={`px-5 py-5 text-right font-display text-2xl sm:text-4xl ${r.win === -1 ? "bg-lime" : ""}`}>{r.va == null ? "—" : (r.fmt ?? num)(r.va)}</div>
                  <div className="px-3 text-center font-mono tracking-mono text-[10px] sm:text-xs uppercase w-28 sm:w-40">{r.label}</div>
                  <div className={`px-5 py-5 font-display text-2xl sm:text-4xl ${r.win === 1 ? "bg-lime" : ""}`}>{r.vb == null ? "—" : (r.fmt ?? num)(r.vb)}</div>
                </div>
              ))}
            </div>
            <p className="mt-8 text-center font-display text-3xl">
              {scoreA === scoreB ? "Dead even." : `@${scoreA > scoreB ? data.a.username : data.b.username} takes it.`}
            </p>
          </>
        )}
      </section>
    </main>
  );
}
