"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, fetchWrapped } from "@/lib/api";
import type { Wrapped } from "@/lib/types";
import { StoryViewer } from "./StoryViewer";
import { CardStudio } from "./CardStudio";
import { CardView } from "./CardView";
import { CompareForm } from "./CompareForm";
import { Frame } from "./Stage";

const MIN_LOADING_MS = 3000;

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
  // "view": someone else's card opened from the home page, view only.
  const [phase, setPhase] = useState<"story" | "card" | "view">(startOnCard ? "view" : "story");
  const [storyStart, setStoryStart] = useState<"first" | "last">("first");
  // Arrived straight on the card (?card=1): "Back" goes home instead of into the story.
  const [cameFromStory, setCameFromStory] = useState(!startOnCard);
  const [instructor, setInstructor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [shareUrl, setShareUrl] = useState("");
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const busyRetries = useRef(0);
  // The loading screen always plays for at least MIN_LOADING_MS, even when the data is instant.
  const [minWaitDone, setMinWaitDone] = useState(false);

  useEffect(() => {
    setMinWaitDone(false);
    const t = setTimeout(() => setMinWaitDone(true), MIN_LOADING_MS);
    return () => clearTimeout(t);
  }, [username, year]);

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

  const done = useCallback(() => {
    setCameFromStory(true);
    setPhase("card");
    window.scrollTo(0, 0);
  }, []);
  const replay = useCallback(() => {
    setStoryStart("first");
    setPhase("story");
  }, []);
  const back = useCallback(() => {
    setStoryStart("last");
    setPhase("story");
  }, []);

  if (state.kind === "loading" || !minWaitDone) return <Loading year={year ?? new Date().getFullYear()} username={username} note={busyNote} />;
  if (state.kind === "error") return <ErrorView {...state} retry={() => setAttempt((a) => a + 1)} />;

  const w = state.w;
  if (phase === "view") return <CardView w={w} onWatchStory={replay} />;
  return (
    <>
      {phase === "story" && (
        <StoryViewer
          key={storyStart}
          w={w}
          instructor={instructor}
          onSelectInstructor={updateInstructor}
          onDone={done}
          startAt={storyStart}
        />
      )}
      <main className="min-h-dvh">
        <CardStudio
          w={w}
          shareUrl={shareUrl}
          instructor={instructor}
          onChangeInstructor={updateInstructor}
          onReplay={replay}
          onBack={cameFromStory ? back : undefined}
          vsHref={demo ? "/#compare" : "#vs"}
        />
        {!demo && (
          <section id="vs" className="mx-auto max-w-6xl px-5 py-20">
            <div>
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
    <main className="fixed inset-0 z-50 bg-[#0b0b0b] text-white flex items-center justify-center" aria-busy>
      <Frame style={{ background: "#0d0d0d" }}>
        <div className="absolute inset-0 px-7 flex flex-col justify-center">
          <div className="grid grid-cols-6 gap-1.5 w-40">
            {Array.from({ length: 24 }, (_, i) => (
              <span
                key={i}
                className="pulse-dot aspect-square rounded-[4px]"
                style={{ animationDelay: `${(i * 0.37) % 2.2}s`, background: ["#1f2a1f", "#3ddc5a", "#16a34a", "#d4ff3a"][(i * 7) % 4] }}
              />
            ))}
          </div>
          <p className="mt-10 font-mono text-[10px] tracking-mono text-lime uppercase">Fetching {year} · @{username}</p>
          <p className="mt-2 font-display text-[min(40px,10cqw)] leading-[1.02]">Crunching your {year}…</p>
          {note && <p className="mt-4 text-sm text-lime">{note}</p>}
        </div>
      </Frame>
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
