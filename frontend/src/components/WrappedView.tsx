"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchWrapped } from "@/lib/api";
import type { Wrapped } from "@/lib/types";
import { StoryViewer } from "./StoryViewer";
import { CardStudio } from "./CardStudio";
import { CompareForm } from "./CompareForm";
import { Logo } from "./Logo";

type State =
  | { kind: "loading" }
  | { kind: "error"; status: number; message: string }
  | { kind: "ready"; w: Wrapped };

export function WrappedView({
  username,
  year,
  demo,
  startOnCard = false,
}: {
  username: string;
  year?: number;
  demo?: Wrapped;
  startOnCard?: boolean;
}) {
  const [state, setState] = useState<State>(demo ? { kind: "ready", w: demo } : { kind: "loading" });
  const [phase, setPhase] = useState<"story" | "card">(startOnCard ? "card" : "story");
  const [instructor, setInstructor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [shareUrl, setShareUrl] = useState("");
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const busyRetries = useRef(0);

  useEffect(() => {
    setShareUrl(window.location.href.split("#")[0].split("?")[0]);
    try {
      const saved = localStorage.getItem(`lcw-instructor:${username.toLowerCase()}`);
      if (saved) setInstructor(saved);
    } catch {}
  }, [username]);

  const updateInstructor = useCallback(
    (name: string | null) => {
      setInstructor(name);
      try {
        const key = `lcw-instructor:${username.toLowerCase()}`;
        if (name) localStorage.setItem(key, name);
        else localStorage.removeItem(key);
      } catch {}
    },
    [username],
  );

  useEffect(() => {
    if (demo) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ kind: "loading" });
    fetchWrapped(username, year, ctrl.signal)
      .then((w) => {
        busyRetries.current = 0;
        setBusyNote(null);
        setState({ kind: "ready", w });
      })
      .catch((e) => {
        if ((e as Error).name === "AbortError") return;
        const err = e instanceof ApiError ? e : new ApiError(0, "Something went wrong.");
        // Server queue is full ("busy"): wait and retry quietly, up to 3 times.
        // ("paused" means LeetCode asked us to slow down for minutes: show it, don't hammer.)
        if (err.code === "busy" && busyRetries.current < 3) {
          busyRetries.current += 1;
          setBusyNote("Lots of people are unwrapping right now. Hang tight…");
          timer = setTimeout(() => setAttempt((a) => a + 1), 5000 * busyRetries.current);
          return;
        }
        busyRetries.current = 0;
        setBusyNote(null);
        setState({ kind: "error", status: err.status, message: err.message });
      });
    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [username, year, demo, attempt]);

  const done = useCallback(() => setPhase("card"), []);

  if (state.kind === "loading") return <Loading year={year ?? new Date().getFullYear()} username={username} note={busyNote} />;
  if (state.kind === "error") return <ErrorView {...state} retry={() => setAttempt((a) => a + 1)} />;

  const w = state.w;
  return (
    <>
      {phase === "story" && <StoryViewer w={w} instructor={instructor} onSelectInstructor={updateInstructor} onDone={done} />}
      <main className="min-h-dvh">
        <header className="mx-auto max-w-6xl px-5 pt-8 flex items-center justify-between">
          <Logo />
          <Link href="/" className="font-mono tracking-mono text-sm">NEW →</Link>
        </header>
        <section className="mx-auto max-w-6xl px-5 py-12">
          <CardStudio w={w} shareUrl={shareUrl} instructor={instructor} onChangeInstructor={updateInstructor} onReplay={() => setPhase("story")} />
        </section>
        {!demo && (
          <section className="mx-auto max-w-6xl px-5 pb-20">
            <div className="border-t border-ink/15 pt-12">
              <p className="font-mono tracking-mono text-ink/60">HEAD TO HEAD</p>
              <p className="mt-2 text-xl text-ink/70">See how your {w.year} stacks up against a friend.</p>
              <div className="mt-6 max-w-3xl"><CompareForm defaultA={w.username} /></div>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function Loading({ year, username, note }: { year: number; username: string; note: string | null }) {
  return (
    <main className="fixed inset-0 bg-ink text-white grid place-items-center px-6" aria-busy>
      <div className="text-center">
        <div className="flex justify-center gap-1.5 mb-10">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="pulse-dot w-4 h-4 rounded-[3px] bg-lime" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </div>
        <p className="font-display text-4xl sm:text-5xl">Crunching your {year}…</p>
        <p className="font-mono mt-4 text-white/60">@{username}</p>
        {note && <p className="mt-6 text-lime">{note}</p>}
      </div>
    </main>
  );
}

function ErrorView({ status, message, retry }: { status: number; message: string; retry: () => void }) {
  const notFound = status === 404;
  return (
    <main className="min-h-dvh grid place-items-center px-6">
      <div className="max-w-lg text-center">
        <p className="font-display text-6xl">{notFound ? "Who?" : "Oops."}</p>
        <p className="mt-4 text-xl text-ink/70">{message}</p>
        {notFound && <p className="mt-2 text-ink/50">Check the spelling: it&apos;s the name in your leetcode.com/u/… link.</p>}
        <div className="mt-8 flex justify-center gap-3">
          {!notFound && status !== 400 && (
            <button onClick={retry} className="rounded-full bg-ink text-lime font-display px-6 py-3">Try again</button>
          )}
          <Link href="/" className="rounded-full border-[3px] border-ink font-display px-6 py-3">Back home</Link>
        </div>
      </div>
    </main>
  );
}
