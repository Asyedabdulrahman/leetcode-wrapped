"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { USERNAME_RE, cleanUsername } from "@/lib/api";

const field =
  "min-w-0 w-full rounded-full border-[3px] border-ink bg-white px-4 sm:px-5 py-3 sm:py-4 font-mono text-base sm:text-lg outline-none placeholder:text-ink/35 focus:bg-lime/20";

export function CompareForm({ defaultA = "" }: { defaultA?: string }) {
  const router = useRouter();
  const [a, setA] = useState(defaultA);
  const [b, setB] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const ua = cleanUsername(a), ub = cleanUsername(b);
    if (!USERNAME_RE.test(ua) || !USERNAME_RE.test(ub)) return setError("Enter two valid usernames.");
    if (ua.toLowerCase() === ub.toLowerCase()) return setError("Pick two different people.");
    router.push(`/vs/${encodeURIComponent(ua)}/${encodeURIComponent(ub)}`);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col sm:flex-row gap-3 sm:items-center">
      <div className="flex items-center gap-3 flex-1">
        <input aria-label="Your username" value={a} onChange={(e) => setA(e.target.value)} placeholder="@ you" className={field} autoCapitalize="none" spellCheck={false} />
        <span className="font-mono text-lg">vs</span>
        <input aria-label="Friend's username" value={b} onChange={(e) => setB(e.target.value)} placeholder="@ a-friend" className={field} autoCapitalize="none" spellCheck={false} />
      </div>
      <button type="submit" className="rounded-full bg-ink text-lime font-display text-2xl px-8 py-4 whitespace-nowrap active:scale-95 transition-transform">
        Compare →
      </button>
      {error && <p role="alert" className="text-sm text-red-700 sm:basis-full">{error}</p>}
    </form>
  );
}
