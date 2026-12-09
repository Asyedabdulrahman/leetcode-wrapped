import { ImageResponse } from "next/og";

export const alt = "LeetCode Wrapped - Your year in code";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  const year = new Date().getFullYear();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#0d0d0d",
          color: "#ffffff",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "14px",
              background: "#d4ff3a",
              color: "#0d0d0d",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "28px",
              fontWeight: 900,
            }}
          >
            {"</>"}
          </div>
          <span style={{ fontSize: "32px", fontWeight: 800 }}>LeetCode Wrapped</span>
          <span
            style={{
              marginLeft: "auto",
              fontSize: "22px",
              color: "#d4ff3a",
              border: "2px solid rgba(212,255,58,0.4)",
              borderRadius: "999px",
              padding: "8px 20px",
            }}
          >
            {year} EDITION
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: "88px", fontWeight: 900, lineHeight: 0.95, letterSpacing: "-0.03em" }}>
            Your year in code.
          </div>
          <div style={{ fontSize: "30px", color: "rgba(255,255,255,0.72)", maxWidth: "900px" }}>
            Replay your LeetCode submissions, streaks, top languages, and contest rating as a story &amp; shareable card.
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "24px", color: "rgba(255,255,255,0.55)" }}>
          <span>leetwrapped.in</span>
          <span style={{ color: "#3ddc5a" }}>Unwrap yours free →</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
