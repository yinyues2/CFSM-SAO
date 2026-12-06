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
  buildGlobeArcs,
  buildGlobeMarkers,
  cruiseLat,
  latLonToVec,
  regionsOf,
  shortestArc,
  springStep,
  wrapLon,
  type GlobeArc,
  type GlobeMarker,
  type Region,
} from "@/utils/globeMath";

/**
 * Enlarged right-side ambient 3D dot-matrix globe.
 * Land projection & Natural Earth bitmask adapted from Sa3ura/cfsm-theme-glyphscape (MIT),
 * enhanced with sculpted 3D spherical lighting, atmospheric Fresnel glow, fine cartographic
 * graticule, elevated intercontinental great-circle data arcs, and layered luminous beacons.
 *
 * Passively reads `wsStore` snapshots without calling `retainStore()` so private or
 * verification-gated routes never trigger unauthorized API/WS traffic.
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

/** Fine angular spacing (degrees) for crisp high-density halftone land on an enlarged sphere. */
const SPACING = 1.85;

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

interface GraticuleLine {
  equator: boolean;
  points: Float32Array;
}

let cachedGraticule: GraticuleLine[] | null = null;
function getGraticuleLines(): readonly GraticuleLine[] {
  if (cachedGraticule) return cachedGraticule;
  const lines: GraticuleLine[] = [];

  // Parallels every 30° (-60..60)
  for (const lat of [-60, -30, 0, 30, 60]) {
    const pts: number[] = [];
    for (let lon = -180; lon <= 180; lon += 4) {
      const [x, y, z] = latLonToVec(lat, lon);
      pts.push(x, y, z);
    }
    lines.push({ equator: lat === 0, points: new Float32Array(pts) });
  }

  // Meridians every 30° (-180..150)
  for (let lon = -180; lon < 180; lon += 30) {
    const pts: number[] = [];
    for (let lat = -76; lat <= 76; lat += 4) {
      const [x, y, z] = latLonToVec(lat, lon);
      pts.push(x, y, z);
    }
    lines.push({ equator: false, points: new Float32Array(pts) });
  }

  cachedGraticule = lines;
  return cachedGraticule;
}

// Upper-left key light matching the page reading direction.
const LIGHT = (() => {
  const v = [-0.42, 0.48, 0.77] as const;
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n] as const;
})();

/** Calm eastward rotation speed for an enlarged ambient globe (deg/s). */
const CRUISE_SPEED = 6.0;
/** Critically damped spring frequency (rad/s) when smoothly turning toward updated fleet. */
const AIM_OMEGA = 4.0;

interface GlobeColors {
  sphereLit: string;
  sphereMid: string;
  sphereEdge: string;
  land: string;
  grid: string;
  rim: string;
  glow: string;
  marker: string;
  arc: string;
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
    sphereLit: read("--globe-sphere-lit", dark ? "#1c2333" : "rgba(255, 255, 255, 0.90)"),
    sphereMid: read("--globe-sphere-mid", dark ? "#111620" : "rgba(235, 240, 248, 0.72)"),
    sphereEdge: read("--globe-sphere-edge", dark ? "#0a0d14" : "rgba(214, 224, 238, 0.58)"),
    land: read("--globe-land", dark ? "#cbd5e1" : "#334155"),
    grid: read("--globe-grid", dark ? "rgba(203, 213, 225, 0.08)" : "rgba(51, 65, 85, 0.075)"),
    rim: read("--globe-rim", dark ? "rgba(226, 232, 240, 0.14)" : "rgba(15, 23, 42, 0.09)"),
    glow: read("--globe-glow", dark ? "rgba(16, 185, 129, 0.22)" : "rgba(16, 185, 129, 0.14)"),
    marker: read("--globe-marker", dark ? "#10b981" : "#059669"),
    arc: read("--globe-arc", dark ? "#10b981" : "#059669"),
    offline: read("--globe-offline", dark ? "#64748b" : "#94a3b8"),
    dark,
    palette,
  };
}

function stableHash(input: string): number {
  let h = 0;
  for (const ch of input) h = (h * 31 + ch.charCodeAt(0)) % 997;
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

  const arcs = useMemo<GlobeArc[]>(() => buildGlobeArcs(markers), [markers]);

  const liveDataRef = useRef<{ markers: GlobeMarker[]; arcs: GlobeArc[] }>({ markers, arcs });
  liveDataRef.current = { markers, arcs };

  const redrawRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    redrawRef.current?.();
  }, [markers, arcs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const points = getLandDots();
    const graticule = getGraticuleLines();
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
    // Reusable scratch buffers for arc projection (zero per-frame allocations).
    const MAX_ARC_PTS = 64;
    const arcProjX = new Float32Array(MAX_ARC_PTS);
    const arcProjY = new Float32Array(MAX_ARC_PTS);
    const arcVis = new Float32Array(MAX_ARC_PTS);

    interface CachedGradients {
      key: string;
      outerHalo: CanvasGradient;
      sphereBody: CanvasGradient;
      innerFresnel: CanvasGradient;
      innerSpec: CanvasGradient;
    }
    let cachedGrad: CachedGradients | null = null;

    const syncFleet = () => {
      const current = liveDataRef.current.markers;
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

    const draw = (now: number) => {
      const size = view.size;
      if (size < 40) return;
      // Leave ample room around the unit sphere for elevated geodesic arcs and atmospheric halo.
      const pad = Math.round(clamp(size * 0.095, 24, 78));
      const r = size / 2 - pad;
      const cx = size / 2;
      const cy = size / 2;
      const scale = clamp(r / 240, 0.72, 1.55);

      ctx.clearRect(0, 0, size, size);

      const gradKey = `${size}:${colors.dark ? 1 : 0}:${colors.palette}:${colors.glow}`;
      if (!cachedGrad || cachedGrad.key !== gradKey) {
        // 1. Soft accent-tinted atmospheric aura outside the sphere rim
        const outerHalo = ctx.createRadialGradient(cx, cy, r * 0.86, cx, cy, r + pad * 0.92);
        outerHalo.addColorStop(0, colors.glow);
        outerHalo.addColorStop(0.55, colors.dark ? "rgba(148, 163, 184, 0.045)" : "rgba(148, 163, 184, 0.04)");
        outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");

        // 2. Sculpted 3D sphere gradient lit from upper-left
        const lx = cx - r * 0.34;
        const ly = cy - r * 0.32;
        const sphereBody = ctx.createRadialGradient(lx, ly, r * 0.06, cx, cy, r * 1.04);
        sphereBody.addColorStop(0, colors.sphereLit);
        sphereBody.addColorStop(0.58, colors.sphereMid);
        sphereBody.addColorStop(1, colors.sphereEdge);

        // 3. Subtle Fresnel atmospheric limb sheen inside the sphere edge
        const innerFresnel = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
        innerFresnel.addColorStop(0, "rgba(0, 0, 0, 0)");
        innerFresnel.addColorStop(0.76, "rgba(0, 0, 0, 0)");
        innerFresnel.addColorStop(1, colors.glow);

        // 4. Delicate upper-left glass specular lift
        const innerSpec = ctx.createRadialGradient(
          cx - r * 0.42,
          cy - r * 0.40,
          r * 0.02,
          cx - r * 0.35,
          cy - r * 0.32,
          r * 0.68,
        );
        innerSpec.addColorStop(0, colors.dark ? "rgba(255, 255, 255, 0.055)" : "rgba(255, 255, 255, 0.55)");
        innerSpec.addColorStop(1, "rgba(255, 255, 255, 0)");

        cachedGrad = { key: gradKey, outerHalo, sphereBody, innerFresnel, innerSpec };
      }

      // Atmospheric aura
      ctx.fillStyle = cachedGrad.outerHalo;
      ctx.fillRect(0, 0, size, size);

      // Sphere volume
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = cachedGrad.sphereBody;
      ctx.fill();
      ctx.fillStyle = cachedGrad.innerSpec;
      ctx.fill();
      ctx.fillStyle = cachedGrad.innerFresnel;
      ctx.fill();

      // View rotation trigonometry
      const cl = Math.cos(view.lon * RAD);
      const sl = Math.sin(view.lon * RAD);
      const st = Math.sin(view.lat * RAD);
      const ct = Math.cos(view.lat * RAD);

      // Fine 3D cartographic graticule (2 batched draw calls: normal lines + equator)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
      ctx.clip();

      const drawGridGroup = (isEquator: boolean) => {
        ctx.beginPath();
        for (const line of graticule) {
          if (line.equator !== isEquator) continue;
          const pts = line.points;
          let penDown = false;
          for (let i = 0; i < pts.length; i += 3) {
            const px = pts[i]!;
            const py = pts[i + 1]!;
            const pz = pts[i + 2]!;
            const x = px * cl - pz * sl;
            const z1 = px * sl + pz * cl;
            const z = py * st + z1 * ct;
            if (z <= 0.02) {
              penDown = false;
              continue;
            }
            const y = py * ct - z1 * st;
            const sx = cx + x * r;
            const sy = cy - y * r;
            if (!penDown) {
              ctx.moveTo(sx, sy);
              penDown = true;
            } else {
              ctx.lineTo(sx, sy);
            }
          }
        }
        ctx.strokeStyle = colors.grid;
        ctx.globalAlpha = isEquator ? 1 : 0.65;
        ctx.lineWidth = isEquator ? 1.0 : 0.75;
        ctx.stroke();
      };
      drawGridGroup(false);
      drawGridGroup(true);
      ctx.restore();
      ctx.globalAlpha = 1;

      // High-density batched dot-matrix continents
      const dot = Math.max(0.85, r * SPACING * RAD * 0.3);
      bucketLen.fill(0);
      const baseAlpha = colors.dark ? 0.17 : 0.16;
      const litScale = colors.dark ? 0.62 : 0.52;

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
        const rim = z < 0.36 ? (z / 0.36) ** 1.35 : 1;
        const alpha = clamp((baseAlpha + litScale * lit) * rim, 0, 0.999);
        const b = (alpha * BUCKETS) | 0;
        const idx = bucketLen[b]!;
        const buf = bucketBuf[b]!;
        buf[idx] = cx + x * r;
        buf[idx + 1] = cy - y * r;
        buf[idx + 2] = dot * (0.44 + 0.56 * z);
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

      // Delicate sphere hairline rim
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = colors.rim;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Elevated intercontinental great-circle arcs + calm flowing data pulse
      const { markers: currentMarkers, arcs: currentArcs } = liveDataRef.current;
      const reduced = isReduced();
      if (currentArcs.length > 0) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const arc of currentArcs) {
          const pts = arc.points;
          const count = Math.min(pts.length / 3, MAX_ARC_PTS);

          let hasVisible = false;
          for (let i = 0; i < count; i += 1) {
            const px = pts[i * 3]!;
            const py = pts[i * 3 + 1]!;
            const pz = pts[i * 3 + 2]!;
            const x = px * cl - pz * sl;
            const z1 = px * sl + pz * cl;
            const z = py * st + z1 * ct;
            const y = py * ct - z1 * st;
            arcProjX[i] = cx + x * r;
            arcProjY[i] = cy - y * r;
            // Visible on front hemisphere OR when arching above the unit-sphere horizon rim.
            const radialSq = x * x + y * y;
            if (z >= 0) {
              arcVis[i] = clamp(0.45 + z * 0.95, 0.45, 1);
              hasVisible = true;
            } else if (radialSq > 1.0) {
              arcVis[i] = clamp((Math.sqrt(radialSq) - 1) * 7, 0, 0.85);
              if (arcVis[i]! > 0.02) hasVisible = true;
            } else {
              arcVis[i] = 0;
            }
          }
          if (!hasVisible) continue;

          // Base delicate geodesic path
          ctx.beginPath();
          let penDown = false;
          for (let i = 0; i < count; i += 1) {
            if (arcVis[i]! > 0.02) {
              if (!penDown) {
                ctx.moveTo(arcProjX[i]!, arcProjY[i]!);
                penDown = true;
              } else {
                ctx.lineTo(arcProjX[i]!, arcProjY[i]!);
              }
            } else {
              penDown = false;
            }
          }
          ctx.strokeStyle = colors.arc;
          ctx.globalAlpha = colors.dark ? 0.28 : 0.34;
          ctx.lineWidth = Math.max(1, (colors.dark ? 1.05 : 1.15) * scale);
          ctx.stroke();

          // Flowing packet comet along the arc
          if (!reduced && count >= 4) {
            const h = stableHash(arc.id);
            const period = 4600 + h * 2200;
            const headPos = ((now / period + h) % 1) * (count - 1);
            const tailSteps = 6;
            for (let s = 0; s < tailSteps; s += 1) {
              const segHead = headPos - s * 0.65;
              const segTail = segHead - 0.85;
              const i0 = Math.floor(segTail);
              const i1 = Math.ceil(segHead);
              if (i0 < 0 || i1 >= count) continue;
              const v = Math.min(arcVis[i0]!, arcVis[i1]!);
              if (v <= 0.04) continue;
              const f0 = segTail - i0;
              const j1 = Math.floor(segHead);
              const f1 = segHead - j1;
              const x0 = arcProjX[i0]! + (arcProjX[Math.min(i0 + 1, count - 1)]! - arcProjX[i0]!) * clamp(f0, 0, 1);
              const y0 = arcProjY[i0]! + (arcProjY[Math.min(i0 + 1, count - 1)]! - arcProjY[i0]!) * clamp(f0, 0, 1);
              const x1 = arcProjX[j1]! + (arcProjX[Math.min(j1 + 1, count - 1)]! - arcProjX[j1]!) * clamp(f1, 0, 1);
              const y1 = arcProjY[j1]! + (arcProjY[Math.min(j1 + 1, count - 1)]! - arcProjY[j1]!) * clamp(f1, 0, 1);
              const fade = (1 - s / tailSteps) ** 1.6;
              ctx.beginPath();
              ctx.moveTo(x0, y0);
              ctx.lineTo(x1, y1);
              ctx.strokeStyle = colors.arc;
              ctx.globalAlpha = fade * v * 0.82;
              ctx.lineWidth = (1.65 - s * 0.14) * scale;
              ctx.stroke();
            }

            // Pinpoint luminous head
            const hi = Math.floor(headPos);
            const hf = headPos - hi;
            const hiNext = Math.min(hi + 1, count - 1);
            const hv = arcVis[hi]! * (1 - hf) + arcVis[hiNext]! * hf;
            if (hv > 0.08) {
              const hx = arcProjX[hi]! + (arcProjX[hiNext]! - arcProjX[hi]!) * hf;
              const hy = arcProjY[hi]! + (arcProjY[hiNext]! - arcProjY[hi]!) * hf;
              ctx.globalAlpha = hv * (colors.dark ? 0.92 : 0.85);
              ctx.fillStyle = colors.dark ? "#ffffff" : colors.arc;
              ctx.beginPath();
              ctx.arc(hx, hy, 1.75 * scale, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      // Layered luminous fleet beacons (clean visual density — no floating numeric clutter)
      for (const m of currentMarkers) {
        const p = latLonToVec(m.lat, m.lon);
        const x = p[0] * cl - p[2] * sl;
        const z1 = p[0] * sl + p[2] * cl;
        const z = p[1] * st + z1 * ct;
        if (z < 0.06) continue;
        const y = p[1] * ct - z1 * st;
        const sx = cx + x * r;
        const sy = cy - y * r;

        const density = Math.min(1, (m.count - 1) / 4);
        const bead = (2.8 + density * 1.9) * scale;
        const near = Math.min(1, z * 3.4);
        const color = m.online > 0 ? colors.marker : colors.offline;

        if (m.online > 0) {
          // Soft stationary bloom halo around the beacon
          const bloomR = bead * (3.6 + density * 0.9);
          const bloom = ctx.createRadialGradient(sx, sy, bead * 0.2, sx, sy, bloomR);
          bloom.addColorStop(0, color);
          bloom.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.globalAlpha = near * (colors.dark ? 0.34 : 0.30);
          ctx.fillStyle = bloom;
          ctx.beginPath();
          ctx.arc(sx, sy, bloomR, 0, Math.PI * 2);
          ctx.fill();

          // Calm staggered double pulse wave
          if (!reduced) {
            const basePhase = stableHash(m.code);
            for (let wave = 0; wave < 2; wave += 1) {
              const t = (now / 3200 + basePhase + wave * 0.5) % 1;
              ctx.globalAlpha = (1 - t) * (1 - t) * (colors.dark ? 0.44 : 0.38) * near;
              ctx.strokeStyle = color;
              ctx.lineWidth = Math.max(1, 1.05 * scale);
              ctx.beginPath();
              ctx.arc(sx, sy, bead + (1.4 + t * (14 + density * 5)) * scale, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }

        // Core beacon + subtle crisp white optical center
        ctx.globalAlpha = near * 0.96;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, bead, 0, Math.PI * 2);
        ctx.fill();

        if (m.online > 0) {
          ctx.globalAlpha = near * (colors.dark ? 0.88 : 0.92);
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1.1, bead * 0.38), 0, Math.PI * 2);
          ctx.fill();
        }
      }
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
