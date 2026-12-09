import { ImageResponse } from "next/og";

export const alt = "LeetCode Wrapped Profile Card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const u = decodeURIComponent(username);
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
              width: "52px",
              height: "52px",
              borderRadius: "12px",
              background: "#d4ff3a",
              color: "#0d0d0d",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "26px",
              fontWeight: 900,
            }}
          >
            {"</>"}
          </div>
          <span style={{ fontSize: "28px", fontWeight: 800 }}>LeetCode Wrapped {year}</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ fontSize: "34px", color: "#d4ff3a", fontWeight: 700 }}>@{u}</div>
          <div style={{ fontSize: "76px", fontWeight: 900, lineHeight: 0.98, letterSpacing: "-0.03em" }}>
            Year in Code, Unwrapped.
          </div>
          <div style={{ fontSize: "28px", color: "rgba(255,255,255,0.68)" }}>
            Submissions · Streaks · Languages · Contest Rating
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "24px", color: "rgba(255,255,255,0.55)" }}>
          <span>leetwrapped.in/u/{u}</span>
          <span style={{ color: "#d4ff3a" }}>View card →</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
