import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  getAllNodeMetaSnapshot,
  getHomeNodeSummariesSnapshot,
  subscribeAllNodes,
  subscribeHomeNodeSummaries,
} from "@/services/wsStore";
import { collectMatchingNodeUuids } from "@/utils/nodeIdentity";
import { LAND_BITS, LAND_H, LAND_W } from "@/utils/globeLand";
import {
  buildGlobeMarkers,
  cruiseLat,
  regionsOf,
  shortestArc,
  springStep,
  wrapLon,
  type GlobeMarker,
  type Region,
} from "@/utils/globeMath";

/**
 * Enlarged right-side ambient 3D dot-matrix globe.
 * Rendering engine & Natural Earth dot-matrix land projection adapted from
 * Sa3ura/cfsm-theme-glyphscape (MIT License) to harmonize with CFSM-SAO's
 * light/dark appearance and color palettes.
 *
 * Passively reads `wsStore` snapshots without retaining the store so private
 * or verification-gated routes never trigger unauthorized API/WS traffic.
 */

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

let landBitmask: Uint8Array | null = null;
function isLand(lat: number, lon: number): number {
  landBitmask ??= Uint8Array.from(atob(LAND_BITS), (c) => c.charCodeAt(0));
  const i = clamp(
    Math.floor(((((lon + 180) % 360) + 360) % 360) * (LAND_W / 360)),
    0,
    LAND_W - 1,
  );
  const j = clamp(Math.floor((90 - lat) * (LAND_H / 180)), 0, LAND_H - 1);
  const k = j * LAND_W + i;
  return (landBitmask[k >> 3]! >> (7 - (k & 7))) & 1;
}

/** Degrees between neighbouring dots of land (hexagonal weave). */
const SPACING = 2.3;

let cachedLandDots: Float32Array | null = null;
function getLandDots(): Float32Array {
  if (cachedLandDots) return cachedLandDots;
  const out: number[] = [];
  let row = 0;
  for (let lat = -82; lat <= 82; lat += SPACING, row += 1) {
    const count = Math.max(1, Math.round((360 * Math.cos(lat * RAD)) / SPACING));
    for (let i = 0; i < count; i += 1) {
      const lon = -180 + ((i + (row % 2) * 0.5) * 360) / count;
      if (!isLand(lat, lon)) continue;
      out.push(
        Math.cos(lat * RAD) * Math.sin(lon * RAD),
        Math.sin(lat * RAD),
        Math.cos(lat * RAD) * Math.cos(lon * RAD),
      );
    }
  }
  cachedLandDots = new Float32Array(out);
  return cachedLandDots;
}

// Upper-left key light matching the page reading direction.
const LIGHT = (() => {
  const v = [-0.45, 0.5, 0.74] as const;
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n] as const;
})();

/** Gentle eastward rotation speed for an enlarged background sphere (deg/s). */
const CRUISE_SPEED = 6.5;
/** Critically damped spring frequency (rad/s) when smoothly turning toward updated fleet. */
const AIM_OMEGA = 4.2;

interface GlobeColors {
  sphere: string;
  land: string;
  rim: string;
  marker: string;
  offline: string;
  dark: boolean;
  palette: string;
}

function readGlobeColors(el: Element): GlobeColors {
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const root = document.documentElement;
  const dark = root.dataset.appearance === "dark";
  const palette =
    el.closest("[data-palette]")?.getAttribute("data-palette") ||
    root.dataset.palette ||
    "default";
  return {
    sphere: read("--globe-sphere", dark ? "#14171f" : "#e4e8ef"),
    land: read("--globe-land", dark ? "#cbd5e1" : "#334155"),
    rim: read("--globe-rim", dark ? "#f4f4f5" : "#18181b"),
    marker: read("--globe-marker", dark ? "#10b981" : "#059669"),
    offline: read("--globe-offline", dark ? "#6b7280" : "#71717a"),
    dark,
    palette,
  };
}

function markerPhase(code: string): number {
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return h / 997;
}

const EMPTY_MARKERS: GlobeMarker[] = [];

export const BackgroundGlobe = memo(function BackgroundGlobe({
  showMarkers = true,
  loggedIn = false,
}: {
  showMarkers?: boolean;
  loggedIn?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { hiddenNodes } = useThemeSettings();

  // Passive read of wsStore snapshots — does NOT call retainStore().
  const summaries = useSyncExternalStore(
    subscribeHomeNodeSummaries,
    getHomeNodeSummariesSnapshot,
    getHomeNodeSummariesSnapshot,
  );
  const allMeta = useSyncExternalStore(
    subscribeAllNodes,
    getAllNodeMetaSnapshot,
    getAllNodeMetaSnapshot,
  );

  const hiddenUuids = useMemo(
    () => collectMatchingNodeUuids(allMeta, hiddenNodes),
    [allMeta, hiddenNodes],
  );

  const markers = useMemo(() => {
    if (!showMarkers || summaries.length === 0) return EMPTY_MARKERS;
    const visible = summaries.filter(
      (node) => (loggedIn || !node.hidden) && !hiddenUuids.has(node.uuid),
    );
    return buildGlobeMarkers(visible);
  }, [showMarkers, summaries, loggedIn, hiddenUuids]);

  const liveMarkersRef = useRef<GlobeMarker[]>(markers);
  liveMarkersRef.current = markers;

  const redrawRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    redrawRef.current?.();
  }, [markers]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const points = getLandDots();
    const reducedQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const isReduced = () => reducedQuery?.matches === true;

    const view = { lon: 112, lat: 24, size: 0, fleet: "" };
    let goal: { lon: number; lat: number; omega: number } | null = null;
    let regions: Region[] = [];
    let spin = { lon: 0, lat: 0 };
    let colors = readGlobeColors(canvas);
    let raf = 0;
    let last = performance.now();
    let inView = true;
    let pageVisible =
      typeof document === "undefined" || document.visibilityState !== "hidden";

    const BUCKETS = 16;
    const maxDots = points.length / 3;
    const bucketBuf = Array.from({ length: BUCKETS }, () => new Float32Array(maxDots * 3));
    const bucketLen = new Int32Array(BUCKETS);
    let cachedGrad: { key: string; halo: CanvasGradient; shade: CanvasGradient } | null = null;

    const syncFleet = () => {
      const current = liveMarkersRef.current;
      // Track fleet topology (code + count) only; online/offline flips recolor markers
      // without snapping the smoothly cruising globe back to the anchor cluster.
      const fleet = current.map((m) => `${m.code}:${m.count}`).join(",");
      if (fleet === view.fleet) return;
      if (current.length > 0) {
        regions = regionsOf(current);
        const primary = regions[0];
        if (primary) {
          if (!view.fleet || isReduced()) {
            view.lon = primary.lon;
            view.lat = primary.lat;
            goal = null;
          } else {
            goal = { lon: primary.lon, lat: primary.lat, omega: AIM_OMEGA };
          }
        }
      } else {
        regions = [];
        goal = null;
      }
      view.fleet = fleet;
    };

    const project = (lat: number, lon: number) => {
      const p = lat * RAD;
      const l = (lon - view.lon) * RAD;
      const x = Math.cos(p) * Math.sin(l);
      const y0 = Math.sin(p);
      const z0 = Math.cos(p) * Math.cos(l);
      const s = Math.sin(view.lat * RAD);
      const c = Math.cos(view.lat * RAD);
      return { x, y: y0 * c - z0 * s, z: y0 * s + z0 * c };
    };

    const drawCounts = (
      list: Array<{ count: number; x: number; y: number; bead: number; near: number }>,
      cx: number,
      cy: number,
      scale: number,
    ) => {
      if (list.length === 0) return;
      const px = Math.round(10.5 * scale);
      ctx.font = `650 ${px}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.lineWidth = Math.max(2.5, 2.5 * scale);
      type Box = { l: number; t: number; r: number; b: number };
      const taken: Box[] = list.map((m) => ({
        l: m.x - m.bead - 2,
        t: m.y - m.bead - 2,
        r: m.x + m.bead + 2,
        b: m.y + m.bead + 2,
      }));
      const isClear = (a: Box) =>
        taken.every((b) => a.r <= b.l || a.l >= b.r || a.b <= b.t || a.t >= b.b);

      for (const m of [...list].sort((a, b) => b.count - a.count)) {
        const text = String(m.count);
        const w = ctx.measureText(text).width;
        const h = px;
        const gap = m.bead + 4 * scale;
        const sides = m.x >= cx ? (["right", "left"] as const) : (["left", "right"] as const);
        const vertical = m.y >= cy ? (["below", "above"] as const) : (["above", "below"] as const);
        let placed: { box: Box; x: number; y: number } | null = null;
        for (const side of [...sides, ...vertical]) {
          const x =
            side === "right" ? m.x + gap : side === "left" ? m.x - gap - w : m.x - w / 2;
          const y =
            side === "above"
              ? m.y - gap - h / 2
              : side === "below"
                ? m.y + gap + h / 2
                : m.y;
          const box = { l: x - 1.5, t: y - h / 2, r: x + w + 1.5, b: y + h / 2 };
          const mx = (box.l + box.r) / 2;
          const my = (box.t + box.b) / 2;
          const own = Math.hypot(mx - m.x, my - m.y);
          const mine = list.every((o) => o === m || Math.hypot(mx - o.x, my - o.y) > own);
          if (mine && isClear(box)) {
            placed = { box, x, y };
            break;
          }
        }
        if (!placed) continue;
        taken.push(placed.box);
        ctx.globalAlpha = m.near * 0.9;
        ctx.strokeStyle = colors.sphere;
        ctx.strokeText(text, placed.x, placed.y);
        ctx.fillStyle = colors.rim;
        ctx.fillText(text, placed.x, placed.y);
      }
    };

    const draw = (now: number) => {
      const size = view.size;
      if (size < 40) return;
      const pad = Math.round(clamp(size * 0.032, 14, 28));
      const r = size / 2 - pad;
      const cx = size / 2;
      const cy = size / 2;
      const scale = clamp(size / 380, 0.85, 1.85);

      ctx.clearRect(0, 0, size, size);

      const gradKey = `${size}:${colors.dark ? 1 : 0}:${colors.palette}`;
      if (!cachedGrad || cachedGrad.key !== gradKey) {
        const haloColor = colors.dark
          ? "rgba(226, 232, 240, 0.075)"
          : "rgba(30, 41, 59, 0.065)";
        const halo = ctx.createRadialGradient(cx, cy, r * 0.95, cx, cy, r + pad);
        halo.addColorStop(0, haloColor);
        halo.addColorStop(1, "rgba(0, 0, 0, 0)");

        const shadeColor = colors.dark
          ? "rgba(0, 0, 0, 0.34)"
          : "rgba(15, 23, 42, 0.09)";
        const shade = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r);
        shade.addColorStop(0, "rgba(0, 0, 0, 0)");
        shade.addColorStop(1, shadeColor);
        cachedGrad = { key: gradKey, halo, shade };
      }

      ctx.fillStyle = cachedGrad.halo;
      ctx.fillRect(0, 0, size, size);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = colors.sphere;
      ctx.fill();
      ctx.fillStyle = cachedGrad.shade;
      ctx.fill();

      // Batched 16-opacity-bucket dot-matrix land rendering.
      const cl = Math.cos(view.lon * RAD);
      const sl = Math.sin(view.lon * RAD);
      const st = Math.sin(view.lat * RAD);
      const ct = Math.cos(view.lat * RAD);
      const dot = Math.max(1.0, r * SPACING * RAD * 0.33);
      bucketLen.fill(0);
      const baseAlpha = colors.dark ? 0.2 : 0.18;
      const litScale = colors.dark ? 0.56 : 0.52;

      for (let i = 0; i < points.length; i += 3) {
        const px = points[i]!;
        const py = points[i + 1]!;
        const pz = points[i + 2]!;
        const x = px * cl - pz * sl;
        const z1 = px * sl + pz * cl;
        const z = py * st + z1 * ct;
        if (z <= 0.02) continue;
        const y = py * ct - z1 * st;
        const lit = Math.max(0, x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2]);
        const rim = z < 0.35 ? (z / 0.35) ** 1.3 : 1;
        const alpha = clamp((baseAlpha + litScale * lit) * rim, 0, 0.999);
        const b = (alpha * BUCKETS) | 0;
        const idx = bucketLen[b]!;
        const buf = bucketBuf[b]!;
        buf[idx] = cx + x * r;
        buf[idx + 1] = cy - y * r;
        buf[idx + 2] = dot * (0.46 + 0.54 * z);
        bucketLen[b] = idx + 3;
      }

      ctx.fillStyle = colors.land;
      for (let b = 0; b < BUCKETS; b += 1) {
        const len = bucketLen[b]!;
        if (!len) continue;
        const buf = bucketBuf[b]!;
        ctx.globalAlpha = (b + 0.5) / BUCKETS;
        ctx.beginPath();
        for (let k = 0; k < len; k += 3) {
          const px = buf[k]!;
          const py = buf[k + 1]!;
          const pr = buf[k + 2]!;
          ctx.moveTo(px + pr, py);
          ctx.arc(px, py, pr, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Subtle rim stroke.
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = colors.rim;
      ctx.globalAlpha = colors.dark ? 0.16 : 0.13;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Fleet region beacons & pulsing rings.
      const currentMarkers = liveMarkersRef.current;
      const counts: Array<{ count: number; x: number; y: number; bead: number; near: number }> = [];
      const reduced = isReduced();
      for (const m of currentMarkers) {
        const p = project(m.lat, m.lon);
        if (p.z < 0.08) continue;
        const x = cx + p.x * r;
        const y = cy - p.y * r;
        const bead = (3.2 + Math.min(2.2, (m.count - 1) * 0.55)) * scale;
        const near = Math.min(1, p.z * 3.5);
        const color = m.online > 0 ? colors.marker : colors.offline;

        if (m.online > 0 && !reduced) {
          const t = (now / 2800 + markerPhase(m.code)) % 1;
          ctx.globalAlpha = (1 - t) * (1 - t) * 0.55 * near;
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.25, 1.15 * scale);
          ctx.beginPath();
          ctx.arc(x, y, bead + 1.5 * scale + t * 15 * scale, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = near * 0.95;
        ctx.fillStyle = colors.sphere;
        ctx.beginPath();
        ctx.arc(x, y, bead + 1.8 * scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, bead, 0, Math.PI * 2);
        ctx.fill();
        if (m.count > 1) counts.push({ count: m.count, x, y, bead, near });
      }
      drawCounts(counts, cx, cy, scale);
      ctx.globalAlpha = 1;
    };

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const canAnimate = () => inView && pageVisible && !isReduced();

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (!inView || !pageVisible || !view.size) return;

      syncFleet();

      if (goal) {
        const nextLon = springStep(view.lon, spin.lon, goal.lon, goal.omega, dt, true);
        const nextLat = springStep(view.lat, spin.lat, goal.lat, goal.omega, dt, false);
        view.lon = nextLon.value;
        view.lat = clamp(nextLat.value, -65, 65);
        spin = { lon: nextLon.velocity, lat: nextLat.velocity };
        if (
          Math.abs(shortestArc(view.lon, goal.lon)) < 0.15 &&
          Math.abs(goal.lat - view.lat) < 0.15 &&
          Math.hypot(spin.lon, spin.lat) < 0.35
        ) {
          view.lon = goal.lon;
          view.lat = goal.lat;
          spin = { lon: 0, lat: 0 };
          goal = null;
        }
      } else if (!isReduced()) {
        spin.lon += (CRUISE_SPEED - spin.lon) * (1 - Math.exp(-dt * 2.2));
        view.lon = wrapLon(view.lon + spin.lon * dt);
        const targetLat = cruiseLat(regions, view.lon);
        const nextLat = springStep(view.lat, spin.lat, targetLat, 1.3, dt, false);
        view.lat = clamp(nextLat.value, -65, 65);
        spin.lat = nextLat.velocity;
      }

      draw(now);

      if (canAnimate()) {
        raf = requestAnimationFrame(tick);
      }
    };

    const ensureRunning = () => {
      if (canAnimate()) {
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
        if (inView && pageVisible && view.size) {
          syncFleet();
          draw(performance.now());
        }
      }
    };

    const refreshTheme = () => {
      colors = readGlobeColors(canvas);
      cachedGrad = null;
      if (inView && pageVisible && view.size) {
        draw(performance.now());
      }
    };

    const resize = () => {
      const size = Math.floor(canvas.clientWidth);
      if (size < 40) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(size * dpr);
      const h = Math.round(size * dpr);
      if (view.size === size && canvas.width === w && canvas.height === h) return;
      view.size = size;
      canvas.width = w;
      canvas.height = h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedGrad = null;
      syncFleet();
      if (inView && pageVisible) draw(performance.now());
    };

    redrawRef.current = () => {
      syncFleet();
      if (inView && pageVisible && view.size) {
        draw(performance.now());
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener("resize", resize);

    const intersectionObserver =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry) return;
            inView = entry.isIntersecting;
            ensureRunning();
          })
        : null;
    intersectionObserver?.observe(canvas);

    const onVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      ensureRunning();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onReducedChange = () => {
      ensureRunning();
    };
    reducedQuery?.addEventListener?.("change", onReducedChange);

    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(refreshTheme)
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-appearance", "data-palette"],
    });
    const paletteHost = canvas.closest("[data-palette]");
    if (paletteHost && paletteHost !== document.documentElement) {
      themeObserver?.observe(paletteHost, {
        attributes: true,
        attributeFilter: ["data-palette"],
      });
    }

    resize();
    ensureRunning();

    return () => {
      redrawRef.current = null;
      stopLoop();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      themeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      reducedQuery?.removeEventListener?.("change", onReducedChange);
    };
  }, []);

  return (
    <div className="sao-bg-globe-stage" aria-hidden="true">
      <div className="sao-bg-globe-anchor">
        <canvas ref={canvasRef} className="sao-bg-globe-canvas" />
      </div>
    </div>
  );
});
