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
    <form onSubmit={submit} noValidate className="w-full min-w-0">
      <div className="flex items-center w-full min-w-0 rounded-full border-[3px] border-ink bg-white p-1 sm:p-1 offset-shadow">
        <label htmlFor="username" className="sr-only">LeetCode username</label>
        <span className="pl-3 sm:pl-5 font-mono text-base sm:text-lg text-ink/40 select-none shrink-0">@</span>
        <input
          id="username"
          size={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="leetcode-username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="flex-1 w-0 min-w-0 bg-transparent font-mono text-sm sm:text-base px-1.5 py-2.5 sm:py-2.5 outline-none placeholder:text-ink/35"
        />
        <button
          type="submit"
          disabled={busy}
          className="cursor-pointer shrink-0 rounded-full bg-ink text-lime font-display text-base sm:text-lg px-4 sm:px-6 py-2.5 sm:py-3 whitespace-nowrap transition-transform active:scale-95 disabled:opacity-70"
        >
          {busy ? "Unwrapping…" : (
            <>
              <span className="sm:hidden">Unwrap →</span>
              <span className="hidden sm:inline">Unwrap {year} →</span>
            </>
          )}
        </button>
      </div>
      {error && <p role="alert" className="mt-3 pl-4 text-sm text-red-700">{error}</p>}
      {year !== currentYear && <p className="mt-3 pl-4 font-mono text-sm">Unwrapping {year}</p>}
    </form>
  );
}
