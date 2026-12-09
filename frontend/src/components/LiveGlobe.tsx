"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "./Avatar";
import { COUNTRY_CENTERS, LAND_DOTS } from "@/lib/worldDots";
import type { SiteStats, WindowStats } from "@/lib/types";

type WindowKey = "live" | "today" | "week" | "month";

const WINDOW_LABELS: Record<WindowKey, { tab: string; kicker: string; noun: string }> = {
  live: { tab: "Live", kicker: "LIVE, RIGHT NOW", noun: "developers unwrapping" },
  today: { tab: "Today", kicker: "LAST 24 HOURS", noun: "visits today" },
  week: { tab: "7 days", kicker: "LAST 7 DAYS", noun: "visits this week" },
  month: { tab: "30 days", kicker: "LAST 30 DAYS", noun: "visits this month" },
};

function CountryFlag({ code, size = 18 }: { code: string; size?: number }) {
  if (!/^[A-Z]{2}$/.test(code)) return <span className="text-xs">🌐</span>;
  const h = Math.round(size * 0.72);
  return (
    <img
      src={`https://flagcdn.com/w40/${code.toLowerCase()}.png`}
      alt={code}
      width={size}
      height={h}
      loading="lazy"
      decoding="async"
      className="inline-block rounded-[2px] object-cover shrink-0"
      style={{ width: size, height: h }}
    />
  );
}

function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function timeAgo(ts: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/** Geographic (lat, lon) -> right-handed screen space (+X right, +Y up, +Z toward viewer). */
function latLonToVec(lat: number, lon: number): [number, number, number] {
  const la = (lat * Math.PI) / 180;
  const lo = (lon * Math.PI) / 180;
  return [
    Math.cos(la) * Math.sin(lo),
    Math.sin(la),
    Math.cos(la) * Math.cos(lo),
  ];
}

function normalizeDeg(deg: number): number {
  return (((deg + 180) % 360) + 360) % 360 - 180;
}

/** Zoom used when no country is focused; focusing a country may zoom further. */
const BASE_MAX_ZOOM = 1.35;
const MIN_ZOOM = 0.75;

/** Zoom at which a country (given its land dots) fills roughly 60% of the globe viewport. */
function focusZoomFor(dots: [number, number][]): number {
  if (dots.length === 0) return BASE_MAX_ZOOM;
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
  for (const [la, lo] of dots) {
    minLat = Math.min(minLat, la);
    maxLat = Math.max(maxLat, la);
    minLon = Math.min(minLon, lo);
    maxLon = Math.max(maxLon, lo);
  }
  const midLat = ((minLat + maxLat) / 2) * (Math.PI / 180);
  const spanDeg = Math.max(maxLat - minLat, (maxLon - minLon) * Math.cos(midLat), 4);
  const spanRad = (spanDeg * Math.PI) / 180;
  return Math.max(BASE_MAX_ZOOM, Math.min(6, 0.7 / (0.46 * spanRad)));
}

/**
 * Pick `n` land dots spread as far apart as possible (farthest-point sampling),
 * starting from the one nearest the country's center.
 */
function spreadDots(dots: [number, number][], n: number, center: [number, number]): [number, number][] {
  if (dots.length === 0 || n <= 0) return [];
  const xy = dots.map(([la, lo]) => [lo * Math.cos((la * Math.PI) / 180), la] as const);
  const cx = center[1] * Math.cos((center[0] * Math.PI) / 180);
  const cy = center[0];
  let first = 0;
  let bestD = Infinity;
  xy.forEach(([x, y], i) => {
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (d < bestD) {
      bestD = d;
      first = i;
    }
  });
  const minDist = xy.map(([x, y]) => (x - xy[first][0]) ** 2 + (y - xy[first][1]) ** 2);
  const picked = [first];
  while (picked.length < Math.min(n, dots.length)) {
    let far = -1;
    let farD = -1;
    for (let i = 0; i < minDist.length; i++) {
      if (minDist[i] > farD) {
        farD = minDist[i];
        far = i;
      }
    }
    if (farD <= 0) break;
    picked.push(far);
    for (let i = 0; i < minDist.length; i++) {
      const d = (xy[i][0] - xy[far][0]) ** 2 + (xy[i][1] - xy[far][1]) ** 2;
      if (d < minDist[i]) minDist[i] = d;
    }
  }
  return picked.map((i) => dots[i]);
}

type Member = NonNullable<SiteStats["recent"]>[number];

/**
 * `k` spread-out spots inside a country for avatar clusters: farthest-point spread,
 * pulled a quarter of the way toward the middle and snapped back onto real land.
 */
function clusterSpots(dots: [number, number][], k: number, center: [number, number]): [number, number][] {
  if (k <= 1 || dots.length < k) return [center];
  const lat0 = dots.reduce((a, d) => a + d[0], 0) / dots.length;
  const lon0 = dots.reduce((a, d) => a + d[1], 0) / dots.length;
  return spreadDots(dots, k, center).map(([la, lo]) => {
    const tLa = la + (lat0 - la) * 0.25;
    const tLo = lo + (lon0 - lo) * 0.25;
    let best = dots[0];
    let bestD = Infinity;
    for (const d of dots) {
      const dd = (d[0] - tLa) ** 2 + (d[1] - tLo) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = d;
      }
    }
    return best;
  });
}

/** Avatar positions inside one cluster, in units of the avatar radius (a small triangle). */
const CLUSTER_LAYOUT: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.8, 0], [0.8, 0]],
  3: [[-0.85, -0.5], [0.85, -0.5], [0, 0.75]],
};

/** Share of a focused country's recent profiles drawn on the globe (the side list shows all). */
const GLOBE_SHARE = 1 / 3;

export function LiveGlobe({ stats }: { stats: SiteStats | null }) {
  const router = useRouter();
  const [win, setWin] = useState<WindowKey>("live");
  const [mobileTab, setMobileTab] = useState<"countries" | "sources" | "devices" | "feed">("countries");
  const [zoom, setZoom] = useState(1);
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [hoveredInfo, setHoveredInfo] = useState<{ iso: string; x: number; y: number; username?: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotRef = useRef({ lon: -78.9, lat: 21.5 });
  const velRef = useRef({ lon: 0, lat: 0 });
  const zoomCurRef = useRef(1);
  const zoomTargetRef = useRef(1);
  const targetRef = useRef<{ lon: number; lat: number } | null>(null);
  const dragRef = useRef<{ down: boolean; x: number; y: number; moved: number; lastT: number }>({
    down: false,
    x: 0,
    y: 0,
    moved: 0,
    lastT: 0,
  });

  const visibleDotsRef = useRef<{ iso: string; x: number; y: number }[]>([]);
  const visiblePinsRef = useRef<{ iso: string; x: number; y: number; r: number; username?: string }[]>([]);
  const highlightIsoRef = useRef<string | null>(null);
  const selectedIsoRef = useRef<string | null>(null);
  const maxZoomRef = useRef(BASE_MAX_ZOOM);
  const spreadCacheRef = useRef<Map<string, [number, number][]>>(new Map());
  const flagImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const avatarImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const telemetry = stats?.telemetry;
  const activeWin: WindowStats = useMemo(() => {
    if (!telemetry) {
      return {
        total: stats?.activeNow ?? 1,
        countries: [],
        sources: [],
        devices: [],
      };
    }
    return telemetry[win];
  }, [telemetry, win, stats?.activeNow]);

  const countByIso = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of activeWin.countries) m.set(c.name, c.count);
    return m;
  }, [activeWin.countries]);

  const singleCountry = activeWin.countries.length === 1 ? activeWin.countries[0].name : null;

  const membersByIso = useMemo(() => {
    const m = new Map<string, NonNullable<SiteStats["recent"]>>();
    for (const u of stats?.recent ?? []) {
      const code = u.country ?? singleCountry;
      if (!code) continue;
      const list = m.get(code) ?? [];
      list.push(u);
      m.set(code, list);
    }
    return m;
  }, [stats?.recent, singleCountry]);

  const dotsByIso = useMemo(() => {
    const m = new Map<string, [number, number][]>();
    for (const [lat, lon, iso] of LAND_DOTS) {
      const list = m.get(iso) ?? [];
      list.push([lat, lon]);
      m.set(iso, list);
    }
    return m;
  }, []);

  const points = useMemo(
    () =>
      LAND_DOTS.map(([lat, lon, iso]) => {
        const [x, y, z] = latLonToVec(lat, lon);
        return { x, y, z, iso };
      }),
    [],
  );

  const graticule = useMemo(() => {
    const lines: [number, number, number][][] = [];
    for (let lat = -60; lat <= 60; lat += 30) {
      const ring: [number, number, number][] = [];
      for (let lon = -180; lon <= 180; lon += 6) ring.push(latLonToVec(lat, lon));
      lines.push(ring);
    }
    for (let lon = -180; lon < 180; lon += 30) {
      const meridian: [number, number, number][] = [];
      for (let lat = -84; lat <= 84; lat += 6) meridian.push(latLonToVec(lat, lon));
      lines.push(meridian);
    }
    return lines;
  }, []);

  const focusZoomByIso = useMemo(() => {
    const m = new Map<string, number>();
    for (const [iso, dots] of dotsByIso) m.set(iso, focusZoomFor(dots));
    return m;
  }, [dotsByIso]);

  zoomTargetRef.current = zoom;
  highlightIsoRef.current = hoveredInfo?.iso ?? selectedCountry;
  selectedIsoRef.current = selectedCountry;
  maxZoomRef.current = selectedCountry
    ? Math.max(BASE_MAX_ZOOM, focusZoomByIso.get(selectedCountry) ?? BASE_MAX_ZOOM)
    : BASE_MAX_ZOOM;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = canvas.clientWidth || 480;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      zoomCurRef.current += (zoomTargetRef.current - zoomCurRef.current) * 0.16;

      if (targetRef.current) {
        velRef.current = { lon: 0, lat: 0 };
        const dl = normalizeDeg(targetRef.current.lon - rotRef.current.lon);
        const da = targetRef.current.lat - rotRef.current.lat;
        rotRef.current.lon += dl * 0.14;
        rotRef.current.lat += da * 0.14;
        if (Math.abs(dl) < 0.2 && Math.abs(da) < 0.2) {
          rotRef.current = { ...targetRef.current };
          targetRef.current = null;
        }
      } else if (!dragRef.current.down) {
        if (Math.abs(velRef.current.lon) > 0.02 || Math.abs(velRef.current.lat) > 0.02) {
          rotRef.current.lon = normalizeDeg(rotRef.current.lon + velRef.current.lon);
          rotRef.current.lat = Math.max(-70, Math.min(70, rotRef.current.lat + velRef.current.lat));
          velRef.current.lon *= 0.93;
          velRef.current.lat *= 0.93;
        } else {
          velRef.current = { lon: 0, lat: 0 };
          if (!highlightIsoRef.current) {
            rotRef.current.lon = normalizeDeg(rotRef.current.lon - 0.1);
          }
        }
      }

      const cx = size / 2;
      const cy = size / 2;
      // At zoom 1 the globe nearly fills the (round) canvas and its glow just fits inside it.
      const radius = size * 0.46 * zoomCurRef.current;
      const glow = Math.min(radius * 1.08, size / 2);

      const grad = ctx.createRadialGradient(cx, cy, radius * 0.9, cx, cy, glow);
      grad.addColorStop(0, "rgba(34, 197, 94, 0.34)");
      grad.addColorStop(0.55, "rgba(34, 197, 94, 0.14)");
      grad.addColorStop(1, "rgba(13, 13, 13, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, glow, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.fillStyle = "#101211";
      ctx.shadowColor = "rgba(61, 220, 90, 0.7)";
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(74, 222, 128, 0.65)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      const lonRad = (rotRef.current.lon * Math.PI) / 180;
      const latRad = (rotRef.current.lat * Math.PI) / 180;
      const cosLon = Math.cos(lonRad), sinLon = Math.sin(lonRad);
      const cosLat = Math.cos(latRad), sinLat = Math.sin(latRad);

      const project = (vx: number, vy: number, vz: number) => {
        const x1 = vx * cosLon + vz * sinLon;
        const z1 = -vx * sinLon + vz * cosLon;
        const y2 = vy * cosLat - z1 * sinLat;
        const z2 = vy * sinLat + z1 * cosLat;
        return { px: cx + x1 * radius, py: cy - y2 * radius, pz: z2 };
      };

      ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
      ctx.lineWidth = 0.7;
      for (const curve of graticule) {
        ctx.beginPath();
        let pen = false;
        for (const [vx, vy, vz] of curve) {
          const { px, py, pz } = project(vx, vy, vz);
          if (pz > 0) {
            if (!pen) {
              ctx.moveTo(px, py);
              pen = true;
            } else {
              ctx.lineTo(px, py);
            }
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }

      const hi = highlightIsoRef.current;
      const sel = selectedIsoRef.current;
      const activeIsos = new Set(activeWin.countries.map((c) => c.name));
      const dotScale = Math.min(2.2, Math.max(1, 1 + (zoomCurRef.current - 1) * 0.45));
      const visDots: { iso: string; x: number; y: number }[] = [];
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const { px, py, pz } = project(p.x, p.y, p.z);
        if (pz < 0) continue;
        visDots.push({ iso: p.iso, x: px, y: py });
        const isHi = hi === p.iso;
        const isActive = activeIsos.has(p.iso);
        const alpha = 0.35 + pz * 0.65;
        ctx.fillStyle = isHi
          ? "#5cff7f"
          : isActive
            ? `rgba(61, 220, 90, ${(0.45 + pz * 0.5).toFixed(2)})`
            : `rgba(215, 220, 218, ${(alpha * 0.45).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, (isHi ? 1.85 : isActive ? 1.6 : 1.35) * dotScale, 0, Math.PI * 2);
        ctx.fill();
      }
      visibleDotsRef.current = visDots;

      const pins: { iso: string; x: number; y: number; r: number; username?: string }[] = [];

      const drawAvatar = (m: Member, px: number, py: number, pinR: number, ring: string, ringW: number) => {
        ctx.save();
        ctx.fillStyle = "#161a18";
        ctx.beginPath();
        ctx.arc(px, py, pinR, 0, Math.PI * 2);
        ctx.fill();
        ctx.clip();
        let img: HTMLImageElement | undefined;
        if (m.avatar) {
          img = avatarImagesRef.current.get(m.avatar);
          if (!img) {
            img = new Image();
            img.crossOrigin = "anonymous";
            img.src = m.avatar;
            avatarImagesRef.current.set(m.avatar, img);
          }
        }
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, px - pinR, py - pinR, pinR * 2, pinR * 2);
        } else {
          ctx.fillStyle = "#2f3bff";
          ctx.fillRect(px - pinR, py - pinR, pinR * 2, pinR * 2);
          ctx.fillStyle = "#fff";
          ctx.font = `bold ${Math.round(pinR * 0.9)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(m.username[0]?.toUpperCase() ?? "?", px, py + 0.5);
        }
        ctx.restore();
        ctx.strokeStyle = ring;
        ctx.lineWidth = ringW;
        ctx.beginPath();
        ctx.arc(px, py, pinR, 0, Math.PI * 2);
        ctx.stroke();
      };

      const drawBadge = (bx: number, by: number, text: string) => {
        const r = text.length > 2 ? 11.5 : 10;
        ctx.fillStyle = "#d4ff3a";
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#0d0d0d";
        ctx.stroke();
        ctx.fillStyle = "#0d0d0d";
        ctx.font = "bold 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, bx, by + 0.5);
      };

      for (const c of activeWin.countries) {
        const coords = COUNTRY_CENTERS[c.name];
        if (!coords) continue;
        const members = membersByIso.get(c.name) ?? [];
        const isSel = hi === c.name;

        if (members.length > 0 && sel === c.name) {
          // Focused: a third of the country's recent profiles, spread across its land.
          // Each one is clickable and opens that user's end card.
          const n = Math.max(1, Math.min(40, Math.ceil(members.length * GLOBE_SHARE)));
          const key = `${c.name}:${n}`;
          let spots = spreadCacheRef.current.get(key);
          if (!spots) {
            spots = spreadDots(dotsByIso.get(c.name) ?? [], n, coords);
            spreadCacheRef.current.set(key, spots);
          }
          const pinR = Math.min(11.5, 8 + zoomCurRef.current * 0.7);
          const placed: { x: number; y: number }[] = [];
          members.slice(0, n).forEach((m, idx) => {
            const [pLat, pLon] = spots![idx] ?? coords;
            const [vx, vy, vz] = latLonToVec(pLat, pLon);
            const { px, py, pz } = project(vx, vy, vz);
            if (pz <= 0.06) return;
            // Never let avatars overlap: skip one that would touch an already drawn one.
            if (placed.some((q) => Math.hypot(q.x - px, q.y - py) < pinR * 2 + 3)) return;
            placed.push({ x: px, y: py });
            pins.push({ iso: c.name, x: px, y: py, r: pinR + 2, username: m.username });
            drawAvatar(m, px, py, pinR, "#d4ff3a", 2);
          });
          continue;
        }

        if (members.length > 0) {
          // Not focused: a few small clusters spread across the country (2-3 avatars
          // each, "+N" for the rest of that cluster). Clicking one focuses the country.
          const pinR = 12.5 * Math.min(1.12, Math.max(0.9, Math.pow(zoomCurRef.current, 0.3)));
          // As many clusters as fit side by side on the country at this zoom (max 4).
          const fz = focusZoomByIso.get(c.name) ?? BASE_MAX_ZOOM;
          const spanPx = (0.7 / (0.46 * fz)) * radius;
          const k = Math.max(1, Math.min(4, members.length, Math.floor((spanPx / (3.4 * pinR)) ** 2 * 0.6)));
          const key = `cluster:${c.name}:${k}`;
          let spots = spreadCacheRef.current.get(key);
          if (!spots) {
            spots = clusterSpots(dotsByIso.get(c.name) ?? [], k, coords);
            spreadCacheRef.current.set(key, spots);
          }
          // Place clusters first; one that would touch an earlier one is merged into
          // it (its people count toward that cluster's "+N").
          const placed: { x: number; y: number; group: Member[]; extra: number }[] = [];
          spots.forEach((spot, j) => {
            const group = members.filter((_, idx) => idx % spots!.length === j);
            if (group.length === 0) return;
            const [vx, vy, vz] = latLonToVec(spot[0], spot[1]);
            const { px, py, pz } = project(vx, vy, vz);
            if (pz <= 0.06) return;
            const near = placed.find((q) => Math.hypot(q.x - px, q.y - py) < pinR * 4.2);
            if (near) near.extra += group.length;
            else placed.push({ x: px, y: py, group, extra: 0 });
          });
          for (const cl of placed) {
            const shown = cl.group.slice(0, 3);
            const layout = CLUSTER_LAYOUT[shown.length];
            shown.forEach((m, idx) => {
              const [ox, oy] = layout[idx];
              drawAvatar(m, cl.x + ox * pinR * 1.05, cl.y + oy * pinR * 1.05, pinR, isSel ? "#d4ff3a" : "#3ddc5a", 2);
            });
            const extra = cl.group.length - shown.length + cl.extra;
            if (extra > 0) drawBadge(cl.x + pinR * 0.95, cl.y + pinR * 2.05, `+${extra > 99 ? 99 : extra}`);
            pins.push({ iso: c.name, x: cl.x, y: cl.y + pinR * 0.3, r: pinR * 2.3 });
          }
          continue;
        }

        const [vx, vy, vz] = latLonToVec(coords[0], coords[1]);
        const { px, py, pz } = project(vx, vy, vz);
        if (pz <= 0.06) continue;

        pins.push({ iso: c.name, x: px, y: py, r: 16 });

        ctx.fillStyle = isSel ? "rgba(212, 255, 58, 0.35)" : "rgba(61, 220, 90, 0.25)";
        ctx.beginPath();
        ctx.arc(px, py, isSel ? 17 : 14, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.fillStyle = "#161a18";
        ctx.beginPath();
        ctx.arc(px, py, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.clip();

        if (/^[A-Z]{2}$/.test(c.name)) {
          let img = flagImagesRef.current.get(c.name);
          if (!img) {
            img = new Image();
            img.crossOrigin = "anonymous";
            img.src = `https://flagcdn.com/w40/${c.name.toLowerCase()}.png`;
            flagImagesRef.current.set(c.name, img);
          }
          if (img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, px - 13, py - 10, 26, 20);
          } else {
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 8px monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(c.name, px, py + 0.5);
          }
        }
        ctx.restore();

        ctx.strokeStyle = isSel ? "#d4ff3a" : "#3ddc5a";
        ctx.lineWidth = isSel ? 2.2 : 1.6;
        ctx.beginPath();
        ctx.arc(px, py, 10.5, 0, Math.PI * 2);
        ctx.stroke();

        if (c.count > 0) {
          const bx = px + 9;
          const by = py - 8;
          ctx.fillStyle = "#d4ff3a";
          ctx.beginPath();
          ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#0d0d0d";
          ctx.font = "bold 8px monospace";
          ctx.fillText(String(c.count), bx, by + 0.5);
        }
      }
      visiblePinsRef.current = pins;

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [points, graticule, activeWin.countries, membersByIso, dotsByIso, focusZoomByIso]);

  // Spread positions depend on the member list; drop them when it changes.
  useEffect(() => {
    spreadCacheRef.current.clear();
  }, [membersByIso]);

  // Non-passive wheel listener so trackpad/mouse scroll inside the globe zooms cleanly without scrolling the page
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const half = rect.width / 2;
      if (Math.hypot(mx - half, my - half) > rect.width * 0.5) return;
      e.preventDefault();
      setZoom((z) => Math.max(MIN_ZOOM, Math.min(maxZoomRef.current, +(z * Math.exp(-e.deltaY * 0.0015)).toFixed(3))));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const focusCountry = (code: string) => {
    setSelectedCountry(code);
    setHoveredInfo(null);
    setZoom(Math.max(BASE_MAX_ZOOM, focusZoomByIso.get(code) ?? BASE_MAX_ZOOM));
    const coords = COUNTRY_CENTERS[code];
    if (coords) {
      targetRef.current = { lon: -coords[1], lat: coords[0] };
    }
  };

  const clearFocus = () => {
    setSelectedCountry(null);
    setHoveredInfo(null);
    setZoom(1);
  };

  const hitTestGlobe = (mx: number, my: number): { iso: string; x: number; y: number; username?: string } | null => {
    for (let i = visiblePinsRef.current.length - 1; i >= 0; i--) {
      const p = visiblePinsRef.current[i];
      if (Math.hypot(p.x - mx, p.y - my) < p.r) return { iso: p.iso, x: p.x, y: p.y, username: p.username };
    }
    let best: { iso: string; x: number; y: number; dist: number } | null = null;
    for (const d of visibleDotsRef.current) {
      const dist = Math.hypot(d.x - mx, d.y - my);
      if (dist < 14 && (!best || dist < best.dist)) {
        best = { iso: d.iso, x: d.x, y: d.y, dist };
      }
    }
    return best ? { iso: best.iso, x: best.x, y: best.y } : null;
  };

  const tooltip = useMemo(() => {
    if (hoveredInfo) {
      return {
        iso: hoveredInfo.iso,
        username: hoveredInfo.username,
        count: countByIso.get(hoveredInfo.iso) ?? 0,
        x: hoveredInfo.x,
        y: hoveredInfo.y,
      };
    }
    // A focused country has its own panel; a pinned tooltip would cover its avatars.
    return null;
  }, [hoveredInfo, countByIso]);

  const countryMembers = useMemo(() => {
    if (!selectedCountry) return [];
    const list = membersByIso.get(selectedCountry) ?? [];
    return list;
  }, [selectedCountry, membersByIso]);

  const feed = telemetry?.feed ?? [];

  return (
    <div className="mx-auto max-w-6xl px-5 pb-20 pt-10 border-t border-white/10">
      {/* MOBILE HEADER (pills + live count above globe) */}
      <div className="lg:hidden mb-4">
        <div className="inline-flex rounded-full border border-white/15 bg-white/5 p-1 gap-1">
          {(Object.keys(WINDOW_LABELS) as WindowKey[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setWin(k)}
              className={`cursor-pointer rounded-full px-3 py-1.5 font-mono text-xs transition-colors ${
                win === k ? "bg-lime text-ink font-bold" : "text-white/70 hover:text-white"
              }`}
            >
              {WINDOW_LABELS[k].tab}
            </button>
          ))}
        </div>
        <p className="mt-4 font-mono text-[11px] tracking-mono text-lime">{WINDOW_LABELS[win].kicker}</p>
        <div className="mt-1.5 flex items-center gap-2.5">
          {win === "live" && <span className="pulse-dot w-2.5 h-2.5 rounded-full bg-mint shrink-0" />}
          <p className="font-display text-2xl leading-tight">
            {activeWin.total} {WINDOW_LABELS[win].noun}
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-[0.82fr_1.18fr] gap-8 lg:gap-10 items-center">
        <div className="hidden lg:block min-w-0">
          <div className="inline-flex rounded-full border border-white/15 bg-white/5 p-1 gap-1">
            {(Object.keys(WINDOW_LABELS) as WindowKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setWin(k)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 font-mono text-xs transition-colors ${
                  win === k ? "bg-lime text-ink font-bold" : "text-white/70 hover:text-white"
                }`}
              >
                {WINDOW_LABELS[k].tab}
              </button>
            ))}
          </div>

          <div className="mt-5 rounded-2xl border border-white/15 bg-white/[0.03] p-6">
            <p className="font-mono text-[11px] tracking-mono text-lime">{WINDOW_LABELS[win].kicker}</p>
            <div className="mt-2 flex items-center gap-3">
              {win === "live" && <span className="pulse-dot w-2.5 h-2.5 rounded-full bg-mint shrink-0" />}
              <p className="font-display text-2xl sm:text-3xl leading-tight">
                {activeWin.total} {WINDOW_LABELS[win].noun}
              </p>
            </div>

            {activeWin.countries.length > 0 && (
              <div className="mt-6">
                <p className="font-mono text-[10px] tracking-mono text-white/45 uppercase">Countries</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {activeWin.countries.slice(0, 8).map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => focusCountry(c.name)}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-xs flex items-center gap-1.5 transition-colors ${
                        selectedCountry === c.name
                          ? "border-lime bg-lime/15 text-lime"
                          : "border-white/15 bg-white/5 text-white/85 hover:border-white/35"
                      }`}
                    >
                      <CountryFlag code={c.name} size={16} />
                      <span>{countryName(c.name)}</span>
                      <span className="text-white/50">{c.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedCountry && (
              <div className="mt-5 pt-4 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[10px] tracking-mono text-lime uppercase flex items-center gap-1.5">
                    <CountryFlag code={selectedCountry} size={14} />
                    <span>{countryName(selectedCountry)} · Today</span>
                  </p>
                  <button
                    type="button"
                    onClick={clearFocus}
                    className="cursor-pointer font-mono text-[10px] text-white/45 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                {countryMembers.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                    {countryMembers.map((u) => (
                      <Link
                        key={u.username}
                        href={`/u/${encodeURIComponent(u.username)}?card=1`}
                        title={`@${u.username} — view card`}
                        className="group flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 pr-2.5 pl-1 py-0.5 hover:border-lime transition-colors"
                      >
                        <Avatar username={u.username} src={u.avatar} size={24} />
                        <span className="font-mono text-[10.5px] text-white/85 group-hover:text-lime truncate max-w-[96px]">
                          @{u.username}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 font-mono text-[11px] text-white/45">No profiles wrapped here today yet.</p>
                )}
              </div>
            )}

            {activeWin.sources.length > 0 && (
              <div className="mt-5">
                <p className="font-mono text-[10px] tracking-mono text-white/45 uppercase">Came From</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {activeWin.sources.map((s) => (
                    <span key={s.name} className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-xs text-white/85">
                      {s.name} <span className="text-white/50">{s.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {activeWin.devices.length > 0 && (
              <div className="mt-5">
                <p className="font-mono text-[10px] tracking-mono text-white/45 uppercase">Devices</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {activeWin.devices.map((d) => (
                    <span key={d.name} className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 font-mono text-xs text-white/85">
                      {d.name} <span className="text-white/50">{d.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {feed.length > 0 && (
            <div className="mt-3 space-y-2">
              {feed.slice(0, 2).map((ev, idx) => (
                <div key={`${ev.ts}-${idx}`} className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-2.5 flex items-center gap-3 text-xs">
                  <CountryFlag code={ev.country} size={18} />
                  <div className="min-w-0 flex-1">
                    <p className="text-white/85 truncate">
                      A visitor from <b>{countryName(ev.country)}</b> {ev.action} their wrapped
                    </p>
                    <p className="font-mono text-[10px] text-white/45">{timeAgo(ev.ts)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="relative flex flex-col items-center min-w-0">
          <div className="relative w-full max-w-[350px] sm:max-w-[600px] aspect-square">
            <canvas
              ref={canvasRef}
              className="w-full h-full rounded-full cursor-grab active:cursor-grabbing touch-none"
              onPointerDown={(e) => {
                targetRef.current = null;
                velRef.current = { lon: 0, lat: 0 };
                dragRef.current = { down: true, x: e.clientX, y: e.clientY, moved: 0, lastT: performance.now() };
              }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;

                if (dragRef.current.down) {
                  const dx = e.clientX - dragRef.current.x;
                  const dy = e.clientY - dragRef.current.y;
                  dragRef.current.x = e.clientX;
                  dragRef.current.y = e.clientY;
                  dragRef.current.moved += Math.hypot(dx, dy);
                  dragRef.current.lastT = performance.now();
                  const dLon = (dx * 0.42) / zoomCurRef.current;
                  const dLat = (dy * 0.35) / zoomCurRef.current;
                  rotRef.current.lon = normalizeDeg(rotRef.current.lon + dLon);
                  rotRef.current.lat = Math.max(-70, Math.min(70, rotRef.current.lat + dLat));
                  velRef.current = {
                    lon: Math.max(-6, Math.min(6, dLon)),
                    lat: Math.max(-4, Math.min(4, dLat)),
                  };
                  setHoveredInfo(null);
                  return;
                }

                const hit = hitTestGlobe(mx, my);
                setHoveredInfo(hit);
              }}
              onPointerUp={(e) => {
                const wasClick = dragRef.current.down && dragRef.current.moved < 6;
                const stale = performance.now() - dragRef.current.lastT > 80;
                dragRef.current.down = false;
                if (wasClick || stale) {
                  velRef.current = { lon: 0, lat: 0 };
                }
                if (wasClick) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const hit = hitTestGlobe(e.clientX - rect.left, e.clientY - rect.top);
                  if (hit?.username) router.push(`/u/${encodeURIComponent(hit.username)}?card=1`);
                  else if (hit && hit.iso !== selectedCountry) focusCountry(hit.iso);
                  else if (!hit) clearFocus();
                }
              }}
              onPointerLeave={() => {
                dragRef.current.down = false;
                setHoveredInfo(null);
              }}
            />

            {tooltip && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-xl border border-white/20 bg-ink/95 px-3 py-2 text-xs shadow-xl whitespace-nowrap"
                style={
                  tooltip.x !== null && tooltip.y !== null
                    ? { left: tooltip.x, top: Math.max(46, tooltip.y - 12) }
                    : { left: "50%", top: "44%" }
                }
              >
                <div className="flex items-center gap-2 font-medium text-white">
                  <CountryFlag code={tooltip.iso} size={16} />
                  <span>{tooltip.username ? `@${tooltip.username}` : countryName(tooltip.iso)}</span>
                </div>
                <div className={`mt-0.5 font-mono text-[11px] ${tooltip.username || tooltip.count > 0 ? "text-mint" : "text-white/50"}`}>
                  {tooltip.username
                    ? "Tap to view card →"
                    : tooltip.count > 0
                      ? `${tooltip.count} ${win === "live" ? "here now" : "visits"}`
                      : "Nobody here right now"}
                </div>
              </div>
            )}

            <div className="absolute -right-2 bottom-2 flex flex-col gap-2.5">
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => Math.min(maxZoomRef.current, +(z * 1.25).toFixed(3)))}
                className="cursor-pointer w-11 h-11 rounded-full border border-white/20 bg-[#111312] hover:bg-white/10 hover:border-white/40 text-lg text-white/90 transition-colors"
              >
                +
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => Math.max(MIN_ZOOM, +(z / 1.25).toFixed(3)))}
                className="cursor-pointer w-11 h-11 rounded-full border border-white/20 bg-[#111312] hover:bg-white/10 hover:border-white/40 text-lg text-white/90 transition-colors"
              >
                −
              </button>
              <button
                type="button"
                aria-label="Reset globe"
                onClick={() => {
                  clearFocus();
                  targetRef.current = { lon: -78.9, lat: 21.5 };
                }}
                className="cursor-pointer w-11 h-11 rounded-full border border-white/20 bg-[#111312] hover:bg-white/10 hover:border-white/40 text-lg text-white/90 transition-colors"
              >
                ↺
              </button>
            </div>
          </div>
          <p className="mt-2 font-mono text-[10px] tracking-mono text-white/40 uppercase">
            <span className="lg:hidden">Swipe to spin · +/− to zoom</span>
            <span className="hidden lg:inline">Drag to spin · ⌘/Ctrl + scroll to zoom</span>
          </p>

          {selectedCountry && (
            <div className="lg:hidden mt-4 w-full rounded-2xl border border-white/15 bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[10px] tracking-mono text-lime uppercase flex items-center gap-1.5">
                  <CountryFlag code={selectedCountry} size={14} />
                  <span>{countryName(selectedCountry)} · Today</span>
                </p>
                <button type="button" onClick={clearFocus} className="cursor-pointer font-mono text-xs text-white/45 hover:text-white">
                  ✕
                </button>
              </div>
              {countryMembers.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                  {countryMembers.map((u) => (
                    <Link
                      key={u.username}
                      href={`/u/${encodeURIComponent(u.username)}?card=1`}
                      className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 pr-2.5 pl-1 py-0.5"
                    >
                      <Avatar username={u.username} src={u.avatar} size={24} />
                      <span className="font-mono text-[10.5px] text-white/85 truncate max-w-[110px]">@{u.username}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="mt-2 font-mono text-[11px] text-white/45">No profiles wrapped here today yet.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MOBILE TABBED LIST (Countries | Sources | Devices | Feed) */}
      <div className="lg:hidden mt-8">
        <div className="grid grid-cols-4 border-b border-white/15 text-center font-mono text-xs">
          {(["countries", "sources", "devices", "feed"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMobileTab(tab)}
              className={`cursor-pointer pb-2.5 capitalize transition-colors border-b-2 ${
                mobileTab === tab ? "border-lime text-white font-bold" : "border-transparent text-white/50"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          {mobileTab === "countries" &&
            activeWin.countries.slice(0, 8).map((c, idx) => {
              const max = Math.max(1, activeWin.countries[0]?.count ?? 1);
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => focusCountry(c.name)}
                  className="w-full flex items-center gap-3 text-left text-sm py-1"
                >
                  <span className="w-4 font-mono text-xs text-white/40">{idx + 1}</span>
                  <CountryFlag code={c.name} size={18} />
                  <span className="flex-1 truncate text-white/90">{countryName(c.name)}</span>
                  <div className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-mint rounded-full" style={{ width: `${Math.max(10, (c.count / max) * 100)}%` }} />
                  </div>
                  <span className="w-8 text-right font-mono text-xs text-white/75">{c.count}</span>
                </button>
              );
            })}

          {mobileTab === "sources" &&
            activeWin.sources.map((s, idx) => {
              const max = Math.max(1, activeWin.sources[0]?.count ?? 1);
              return (
                <div key={s.name} className="flex items-center gap-3 text-sm py-1">
                  <span className="w-4 font-mono text-xs text-white/40">{idx + 1}</span>
                  <span className="flex-1 truncate text-white/90">{s.name}</span>
                  <div className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-mint rounded-full" style={{ width: `${Math.max(10, (s.count / max) * 100)}%` }} />
                  </div>
                  <span className="w-8 text-right font-mono text-xs text-white/75">{s.count}</span>
                </div>
              );
            })}

          {mobileTab === "devices" &&
            activeWin.devices.map((d, idx) => {
              const max = Math.max(1, activeWin.devices[0]?.count ?? 1);
              return (
                <div key={d.name} className="flex items-center gap-3 text-sm py-1">
                  <span className="w-4 font-mono text-xs text-white/40">{idx + 1}</span>
                  <span className="flex-1 truncate text-white/90">{d.name}</span>
                  <div className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-mint rounded-full" style={{ width: `${Math.max(10, (d.count / max) * 100)}%` }} />
                  </div>
                  <span className="w-8 text-right font-mono text-xs text-white/75">{d.count}</span>
                </div>
              );
            })}

          {mobileTab === "feed" &&
            feed.slice(0, 5).map((ev, idx) => (
              <div key={`${ev.ts}-${idx}`} className="rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 flex items-center gap-3 text-xs">
                <CountryFlag code={ev.country} size={18} />
                <div className="min-w-0 flex-1">
                  <p className="text-white/85 truncate">
                    A visitor from <b>{countryName(ev.country)}</b> {ev.action} their wrapped
                  </p>
                  <p className="font-mono text-[10px] text-white/45">{timeAgo(ev.ts)}</p>
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
