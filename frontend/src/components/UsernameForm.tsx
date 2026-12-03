"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { USERNAME_RE, cleanUsername } from "@/lib/api";

export function UsernameForm({ year, currentYear }: { year: number; currentYear: number }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const u = cleanUsername(value);
    if (!USERNAME_RE.test(u)) {
      setError("Enter a valid LeetCode username (letters, numbers, _ - .).");
      return;
    }
    setError(null);
    setBusy(true);
    router.push(`/u/${encodeURIComponent(u)}${year !== currentYear ? `?year=${year}` : ""}`);
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="flex items-center rounded-full border-[3px] border-ink bg-white p-1.5 offset-shadow">
        <label htmlFor="username" className="sr-only">LeetCode username</label>
        <span className="pl-5 font-mono text-xl text-ink/40 select-none">@</span>
        <input
          id="username"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="leetcode-username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="flex-1 min-w-0 bg-transparent font-mono text-lg sm:text-xl px-1 py-3 outline-none placeholder:text-ink/35"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-full bg-ink text-lime font-display text-lg sm:text-2xl px-6 sm:px-9 py-3 sm:py-4 whitespace-nowrap transition-transform active:scale-95 disabled:opacity-70"
        >
          {busy ? "Unwrapping…" : "Unwrap →"}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 pl-4 text-sm text-red-700">{error}</p>}
      {year !== currentYear && <p className="mt-3 pl-4 font-mono text-sm">Unwrapping {year}</p>}
    </form>
  );
}
