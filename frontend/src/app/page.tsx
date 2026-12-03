import { LiveBar } from "@/components/LiveBar";
import { Logo } from "@/components/Logo";
import { Hero } from "@/components/Hero";
import { WrappedCounter } from "@/components/AvatarStrip";
import { AutoCard } from "@/components/AutoCard";
import { CompareForm } from "@/components/CompareForm";
import { STYLE_LABELS } from "@/components/cards/shared";
import { DEMO_PROFILES } from "@/lib/demo";
import { Avatar } from "@/components/Avatar";

export default function Home() {
  const year = new Date().getFullYear();
  return (
    <main>
      <LiveBar />
      <header className="mx-auto max-w-6xl px-5 pt-8 flex items-center justify-between">
        <Logo />
        <nav className="flex items-center gap-6 font-mono tracking-mono text-sm">
          <a href="#examples" className="hidden sm:inline">EXAMPLES →</a>
          <a href="#compare" className="hidden sm:inline">COMPARE →</a>
          <span className="text-ink/50">{year}</span>
        </nav>
      </header>

      <Hero />

      <div className="mx-auto max-w-6xl px-5"><div className="border-t border-dashed border-ink/25" /></div>

      <section className="mx-auto max-w-6xl px-5 py-10 flex flex-wrap items-center gap-x-8 gap-y-3 text-lg text-ink/60">
        <span>Four card styles</span>
        <span className="font-display text-ink">OG</span>
        <span className="font-display text-ink">Poster</span>
        <span className="font-display text-ink">Headline</span>
        <span className="font-display text-ink">Bento</span>
      </section>

      <WrappedCounter />

      <section id="examples" className="mx-auto max-w-6xl px-5 py-20">
        <p className="font-mono tracking-mono text-sm text-ink/60">EXAMPLES</p>
        <h2 className="font-display text-4xl sm:text-5xl mt-2">Pick your style.</h2>
        <p className="mt-3 text-ink/60 text-lg">Example profiles below are fictional.</p>
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-x-5 sm:gap-x-8 gap-y-14">
          {DEMO_PROFILES.map(({ w, style, bio }) => (
            <div key={w.username}>
              <AutoCard w={w} style={style} />
              <div className="mt-6 flex items-start gap-3">
                <Avatar username={w.username} size={44} className="hidden sm:grid" />
                <div className="min-w-0">
                  <div className="font-display text-lg sm:text-2xl truncate">@{w.username}</div>
                  <div className="text-ink/60 sm:text-lg leading-snug">{bio}</div>
                  <span className="inline-block mt-3 rounded-full border-2 border-ink px-4 py-1.5 font-mono tracking-mono text-xs uppercase">
                    {STYLE_LABELS[style]}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5"><div className="border-t border-ink/15" /></div>

      <section id="compare" className="mx-auto max-w-6xl px-5 py-16">
        <p className="font-mono tracking-mono text-ink/60">HEAD TO HEAD</p>
        <p className="mt-3 text-xl sm:text-2xl text-ink/70 max-w-2xl">
          Put your {year} next to a friend&apos;s. Submissions, streaks, active days and contest rating.
        </p>
        <div className="mt-8 max-w-3xl"><CompareForm /></div>
      </section>

      <footer className="mx-auto max-w-6xl px-5 py-12 border-t border-ink/15 text-sm text-ink/55 flex flex-wrap gap-4 justify-between">
        <span>Built for the LeetCode community. Uses public profile data only.</span>
        <span>Not affiliated with or endorsed by LeetCode.</span>
      </footer>
    </main>
  );
}
