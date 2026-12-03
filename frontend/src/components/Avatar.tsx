/* eslint-disable @next/next/no-img-element */
import { pick } from "@/lib/format";

const BG = ["#d4ff3a", "#ff4fa8", "#c9b8ff", "#ff7a1a", "#3ddc5a", "#7fd3ff"];

/** LeetCode avatar, or a coloured initial when there is none. */
export function Avatar({ username, src, size = 40, rounded = "9999px", className = "" }: {
  username: string;
  src?: string | null;
  size?: number;
  rounded?: string;
  className?: string;
}) {
  const usable = src && !src.includes("default_avatar");
  if (usable) {
    return (
      <img
        src={src!}
        alt=""
        width={size}
        height={size}
        crossOrigin="anonymous"
        className={`object-cover shrink-0 ${className}`}
        style={{ width: size, height: size, borderRadius: rounded }}
      />
    );
  }
  return (
    <div
      aria-hidden
      className={`grid place-items-center shrink-0 font-display text-ink ${className}`}
      style={{ width: size, height: size, borderRadius: rounded, background: pick(username, BG), fontSize: size * 0.45 }}
    >
      {username.slice(0, 1).toUpperCase()}
    </div>
  );
}
