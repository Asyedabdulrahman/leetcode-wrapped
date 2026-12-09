import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-3">
      <span className="grid place-items-center w-8 h-8 rounded-[10px] bg-lime border-2 border-ink offset-shadow-sm" style={{ boxShadow: "3px 3px 0 0 #0d0d0d" }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#0d0d0d" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 7 3 12l5 5M16 7l5 5-5 5M13.5 4l-3 16" />
        </svg>
      </span>
      <span className="font-display text-base sm:text-xl tracking-tight whitespace-nowrap">LeetCode Wrapped</span>
    </Link>
  );
}
