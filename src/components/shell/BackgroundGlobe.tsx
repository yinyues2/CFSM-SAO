import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  getAllNodeMetaSnapshot,
  getNodeOnlineSummariesSnapshot,
  subscribeAllNodes,
  subscribeNodeOnlineSummaries,
} from "@/services/wsStore";
import { collectMatchingNodeUuids } from "@/utils/nodeIdentity";
import { LAND_BITS, LAND_H, LAND_W } from "@/utils/globeLand";
import {
  buildGlobeArcs,
  buildGlobeMarkers,
  latLonToVec,
  regionsOf,
  shortestArc,
  springStep,
  wrapLon,
  type GlobeArc,
  type GlobeMarker,
} from "@/utils/globeMath";

/**
 * Enlarged right-side interactive 3D dot-matrix globe.
 * Land projection & Natural Earth bitmask adapted from Sa3ura/cfsm-theme-glyphscape (MIT),
 * enhanced with sculpted 3D spherical lighting, atmospheric Fresnel glow, fine cartographic
 * graticule, elevated intercontinental great-circle data arcs, layered luminous beacons,
 * GPU-composited per-server floating callout pills, damped horizontal-only spin & glide,
 * dual-layer GPU-composited foreground elevation with 5s idle auto-fadeback, and 2s luminous boost.
 *
 * The background stage remains permanently at `z-index: -1` (never invalidating foreground card
 * `backdrop-filter` passes or triggering synchronous reflows), while a pixel-aligned `z-index: 150`
 * overlay crossfades purely on the GPU compositor via `opacity: 0 <-> 1`.
 *
 * Always animates while the tab is visible (so Windows performance presets or mobile
 * reduced-motion toggles never freeze the globe).
 *
 * Passively reads `wsStore` snapshots without calling `retainStore()` so private or
 * verification-gated routes never trigger unauthorized API/WS traffic.
 */

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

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

/** Fine angular spacing (degrees) on desktop vs lighter density on compact mobile viewports. */
const SPACING_DESKTOP = 1.85;
const SPACING_COMPACT = 2.35;
const COMPACT_GLOBE_THRESHOLD = 540;

let cachedLandDotsDesktop: Float32Array | null = null;
let cachedLandDotsCompact: Float32Array | null = null;

function buildLandDots(spacing: number): Float32Array {
  const out: number[] = [];
  let row = 0;
  for (let lat = -82; lat <= 82; lat += spacing, row += 1) {
    const count = Math.max(1, Math.round((360 * Math.cos(lat * RAD)) / spacing));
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
  return new Float32Array(out);
}

function getLandDots(compact: boolean): Float32Array {
  if (compact) {
    cachedLandDotsCompact ??= buildLandDots(SPACING_COMPACT);
    return cachedLandDotsCompact;
  }
  cachedLandDotsDesktop ??= buildLandDots(SPACING_DESKTOP);
  return cachedLandDotsDesktop;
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

/** Serene eastward rotation speed for an enlarged ambient globe (deg/s). */
const CRUISE_SPEED = 3.2;
/** Critically damped spring frequency (rad/s) when smoothly turning toward updated fleet. */
const AIM_OMEGA = 4.0;
/** Gentle northern orbital framing offset so Northern-Hemisphere hubs sit cleanly below the hero card. */
const ORBITAL_LAT_OFFSET = 19;
/** Weighted damped follow during horizontal drag. */
const DRAG_DAMP = 0.32;
/** Silky long-tail inertia glide damping after pointer release. */
const GLIDE_DAMP = 0.06;
/** Velocity projection horizon in ms for release inertia. */
const GLIDE_PROJECTION_MS = 260;
/** Cap angular flick projection so extreme drags remain poised. */
const MAX_GLIDE_DEG = 220;
/** Max rows per beacon before collapsing into `+N 更多`. */
const MAX_CALLOUT_ROWS = 6;
/** Idle time after drag release before elevated overlay smoothly fades back out. */
export const GLOBE_ELEVATE_IDLE_MS = 5000;
/** GPU opacity fade-out duration (ms) on the top overlay before halting mirror blits. */
export const GLOBE_RESTORE_FADE_MS = 1400;
/** Prolonged strong-glow duration (ms) after drag release before easing back to resting glow. */
export const GLOBE_GLOW_HOLD_MS = 2000;
/**
 * Ambient background cruise frame interval (~30fps, clean divisor on 60/120Hz displays).
 * At 3.2°/s cruise speed the globe shifts < 0.7 CSS px per 33ms step, visually identical to 60fps
 * while drastically cutting GPU rasterization and backdrop-filter invalidations on high-refresh
 * displays. Any active drag, inertia glide, glow boost, spring aim, or foreground elevation runs
 * uncapped at full native display refresh rate.
 */
const AMBIENT_FRAME_INTERVAL_MS = 31.5;

/**
 * Top-level UI controls that always keep native pointer/touch behavior even while the globe
 * overlay is elevated on top of dashboard cards.
 */
const NON_DRAG_ELEVATED_SELECTOR = [
  "a",
  "button",
  "input",
  "textarea",
  "select",
  "option",
  "label",
  "summary",
  "[role='button']",
  "[role='tab']",
  "[role='menuitem']",
  "[role='dialog']",
  "[aria-modal='true']",
  "[contenteditable='true']",
  "[data-no-globe-drag]",
  ".mao-top-nav-bar",
  ".floating-controls",
  ".ping-line-menu",
  ".home-sort-modal",
  ".draggable-cost-ball",
].join(",");

/**
 * Foreground controls, cards, charts, modals, and interactive containers that must keep
 * native pointer/touch behavior when the globe rests in the background layer.
 */
const NON_DRAG_INTERACTIVE_SELECTOR = [
  NON_DRAG_ELEVATED_SELECTOR,
  ".server-card",
  ".compact-node-card",
  ".mini-node-card",
  ".node-list-view",
  ".node-list-row",
  ".mao-stat-card",
  ".mao-cluster-tilted-card",
  ".mao-hero-side",
  ".mao-badge",
  ".home-group-tabs",
  ".home-region-chip",
  ".cluster-heatmap",
  ".site-footer",
  ".access-error-card",
  ".theme-topbar",
  ".setting-card",
  ".setting-mode-card",
  ".surface-inset",
  ".instance-chart-stage",
  ".instance-chart-controls",
  ".assets-hero",
  ".assets-table-wrap",
  "canvas:not(.sao-bg-globe-canvas)",
  ".mao-realtime-chart-canvas-wrap",
  ".uplot",
  ".u-over",
  ".u-wrap",
].join(",");

/**
 * Non-interactive display headings: preserve mouse text selection on desktop while letting
 * horizontal touch swipes on compact mobile screens spin the exposed background globe.
 */
const NON_DRAG_MOUSE_TEXT_SELECTOR = [
  ".mao-hero-greeting",
  ".mao-hero-subtitle",
  ".mao-section-title-wrap",
].join(",");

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
    grid: read("--globe-grid", dark ? "rgba(203, 213, 225, 0.115)" : "rgba(51, 65, 85, 0.11)"),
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

/**
 * Compute a single steady orbital latitude for the fleet so the globe rotates strictly
 * horizontally around a rock-steady axis without nodding vertically while cruising.
 */
function steadyFleetLat(markers: readonly GlobeMarker[]): number {
  if (markers.length === 0) return 50;
  let latSum = 0;
  let weightSum = 0;
  for (const m of markers) {
    const w = Math.max(1, m.count);
    latSum += m.lat * w;
    weightSum += w;
  }
  const avg = weightSum > 0 ? latSum / weightSum : 32;
  return clamp(avg + ORBITAL_LAT_OFFSET, -15, 56);
}

interface PreparedMarker {
  marker: GlobeMarker;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
}

interface PreparedArc {
  arc: GlobeArc;
  phase: number;
  period: number;
}

interface ProjectedBeacon {
  marker: GlobeMarker;
  sx: number;
  sy: number;
  z: number;
  bead: number;
  color: string;
}

interface CalloutLayoutItem {
  beacon: ProjectedBeacon;
  el: HTMLDivElement;
  w: number;
  h: number;
  isMulti: boolean;
  baseX: number;
  baseY: number;
  sepY: number;
}

const EMPTY_MARKERS: GlobeMarker[] = [];

function GlobeCalloutsList({
  markers,
  elsRef,
}: {
  markers: readonly GlobeMarker[];
  elsRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
}) {
  return (
    <div className="sao-bg-globe-callouts">
      {markers.map((marker) => {
        const overflow =
          marker.nodes.length > MAX_CALLOUT_ROWS
            ? marker.nodes.length - (MAX_CALLOUT_ROWS - 1)
            : 0;
        const shown =
          overflow > 0 ? marker.nodes.slice(0, MAX_CALLOUT_ROWS - 1) : marker.nodes;
        const rowCount = shown.length + (overflow > 0 ? 1 : 0);
        return (
          <div
            key={marker.key}
            ref={(el) => {
              if (el) elsRef.current.set(marker.key, el);
              else elsRef.current.delete(marker.key);
            }}
            className={`sao-globe-callout${rowCount > 1 ? " is-multi" : ""}`}
          >
            {shown.map((node) => (
              <div
                key={node.uuid}
                className={`sao-globe-pill${node.online === true ? " is-online" : " is-offline"}`}
              >
                <span className="sao-globe-pill-dot" />
                <span className="sao-globe-pill-name">{node.name}</span>
              </div>
            ))}
            {overflow > 0 && (
              <div className="sao-globe-pill is-overflow">
                <span className="sao-globe-pill-name">+{overflow} 更多</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export const BackgroundGlobe = memo(function BackgroundGlobe({
  showMarkers = true,
  loggedIn = false,
}: {
  showMarkers?: boolean;
  loggedIn?: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const calloutElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const overlayCalloutElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const calloutDimsRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const { hiddenNodes } = useThemeSettings();

  // Passive read of wsStore snapshots — does NOT call retainStore().
  // Subscribe only to metadata & online-status slices so 1Hz CPU/RAM/bandwidth WS ticks never
  // re-render the globe, recompute markers/arcs, or force callout layout reads.
  const onlineSummaries = useSyncExternalStore(
    subscribeNodeOnlineSummaries,
    getNodeOnlineSummariesSnapshot,
    getNodeOnlineSummariesSnapshot,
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
    if (!showMarkers || allMeta.length === 0) return EMPTY_MARKERS;
    const onlineByUuid = new Map(onlineSummaries.map((item) => [item.uuid, item.online]));
    const visible = allMeta
      .filter((meta) => (loggedIn || !meta.hidden) && !hiddenUuids.has(meta.uuid))
      .map((meta) => ({
        uuid: meta.uuid,
        name: meta.name.trim() || meta.uuid,
        region: String(meta.region || "").trim(),
        tags: meta.tags,
        public_remark: meta.public_remark,
        online: onlineByUuid.get(meta.uuid) ?? null,
      }));
    return buildGlobeMarkers(visible);
  }, [showMarkers, allMeta, onlineSummaries, loggedIn, hiddenUuids]);

  const arcs = useMemo<GlobeArc[]>(() => buildGlobeArcs(markers), [markers]);

  const preparedMarkers = useMemo<PreparedMarker[]>(
    () =>
      markers.map((marker) => {
        const [vx, vy, vz] = latLonToVec(marker.lat, marker.lon);
        return { marker, vx, vy, vz, phase: stableHash(marker.key) };
      }),
    [markers],
  );

  const preparedArcs = useMemo<PreparedArc[]>(
    () =>
      arcs.map((arc) => {
        const phase = stableHash(arc.id);
        return { arc, phase, period: 4600 + phase * 2200 };
      }),
    [arcs],
  );

  const liveDataRef = useRef<{
    markers: GlobeMarker[];
    preparedMarkers: PreparedMarker[];
    preparedArcs: PreparedArc[];
  }>({ markers, preparedMarkers, preparedArcs });
  liveDataRef.current = { markers, preparedMarkers, preparedArcs };

  const redrawRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    // Cache each DOM callout stack's box size ONCE on fleet updates (zero layout reads per rAF).
    const dims = calloutDimsRef.current;
    dims.clear();
    for (const [key, el] of calloutElsRef.current.entries()) {
      dims.set(key, { w: el.offsetWidth || 120, h: el.offsetHeight || 20 });
    }
    redrawRef.current?.();
  }, [markers, arcs]);

  useEffect(() => {
    const stage = stageRef.current;
    const overlay = overlayRef.current;
    const canvas = canvasRef.current;
    const overlayCanvas = overlayCanvasRef.current;
    if (!stage || !overlay || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const overlayCtx = overlayCanvas?.getContext("2d") ?? null;

    const graticule = getGraticuleLines();

    const view = { lon: 126, lat: 50, size: 0, width: 0, dpr: 1, fleet: "" };
    let goal: { lon: number; lat: number; omega: number } | null = null;
    let steadyLat = 50;
    let spin = { lon: 0, lat: 0 };
    let colors = readGlobeColors(canvas);
    let raf = 0;
    let ambientTimer = 0;
    let ambientWarmupFrames = 0;
    let last = performance.now();
    let pageVisible =
      typeof document === "undefined" || document.visibilityState !== "hidden";

    // Style write cache per callout element to avoid redundant DOM style reads/writes per frame.
    const calloutStyleCache = new WeakMap<
      HTMLDivElement,
      { transform: string; opacity: string; zIndex: string }
    >();
    const applyCalloutStyle = (
      el: HTMLDivElement,
      transform: string,
      opacity: string,
      zIndex: string,
    ) => {
      let cached = calloutStyleCache.get(el);
      if (!cached) {
        cached = { transform: "", opacity: "", zIndex: "" };
        calloutStyleCache.set(el, cached);
      }
      if (cached.transform !== transform) {
        el.style.transform = transform;
        cached.transform = transform;
      }
      if (cached.opacity !== opacity) {
        el.style.opacity = opacity;
        cached.opacity = opacity;
      }
      if (cached.zIndex !== zIndex) {
        el.style.zIndex = zIndex;
        cached.zIndex = zIndex;
      }
    };
    const hideCalloutEl = (el: HTMLDivElement) => {
      let cached = calloutStyleCache.get(el);
      if (!cached) {
        cached = { transform: "", opacity: "", zIndex: "" };
        calloutStyleCache.set(el, cached);
      }
      if (cached.opacity !== "0") {
        el.style.opacity = "0";
        cached.opacity = "0";
      }
    };

    // Dual-layer GPU-composited elevation & prolonged luminous boost state (zero React re-renders,
    // zero forced reflows, zero z-index swaps on the resting background stage).
    let elevState: "resting" | "elevated" | "restoring" = "resting";
    let overlayActive = false;
    let elevateIdleTimer = 0;
    let restoreFadeTimer = 0;

    let glowTarget = 0;
    let glowBoost = 0;
    let glowHoldTimer = 0;

    const clearElevateTimers = () => {
      if (elevateIdleTimer) {
        window.clearTimeout(elevateIdleTimer);
        elevateIdleTimer = 0;
      }
      if (restoreFadeTimer) {
        window.clearTimeout(restoreFadeTimer);
        restoreFadeTimer = 0;
      }
    };

    const clearGlowTimer = () => {
      if (glowHoldTimer) {
        window.clearTimeout(glowHoldTimer);
        glowHoldTimer = 0;
      }
    };

    const syncOverlayCalloutsSnapshot = () => {
      const srcEls = calloutElsRef.current;
      const dstEls = overlayCalloutElsRef.current;
      for (const [key, dst] of dstEls.entries()) {
        const src = srcEls.get(key);
        if (!src) continue;
        const srcCached = calloutStyleCache.get(src);
        const transform = srcCached ? srcCached.transform : src.style.transform;
        const opacity = srcCached ? srcCached.opacity : src.style.opacity;
        const zIndex = srcCached ? srcCached.zIndex : src.style.zIndex;
        applyCalloutStyle(dst, transform, opacity, zIndex);
      }
    };

    const blitOverlayCanvas = () => {
      if (!overlayCanvas || !overlayCtx || canvas.width <= 0 || canvas.height <= 0) return;
      if (overlayCanvas.width !== canvas.width || overlayCanvas.height !== canvas.height) {
        overlayCanvas.width = canvas.width;
        overlayCanvas.height = canvas.height;
      }
      overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
      overlayCtx.globalCompositeOperation = "copy";
      overlayCtx.drawImage(canvas, 0, 0);
      overlayCtx.globalCompositeOperation = "source-over";
    };

    const igniteStrongGlow = () => {
      clearGlowTimer();
      glowTarget = 1;
      stage.classList.add("is-glow-boosted");
      overlay.classList.add("is-glow-boosted");
    };

    const scheduleGlowRecovery = () => {
      clearGlowTimer();
      glowHoldTimer = window.setTimeout(() => {
        glowHoldTimer = 0;
        glowTarget = 0;
        stage.classList.remove("is-glow-boosted");
        overlay.classList.remove("is-glow-boosted");
      }, GLOBE_GLOW_HOLD_MS);
    };

    const enterElevatedLayer = () => {
      clearElevateTimers();
      const wasInactive = !overlayActive;
      overlayActive = true;
      elevState = "elevated";
      if (wasInactive) {
        // Populate mirror canvas & callout transforms BEFORE raising opacity so frame 0 is crisp.
        blitOverlayCanvas();
        syncOverlayCalloutsSnapshot();
      }
      overlay.classList.remove("is-restoring");
      overlay.classList.add("is-elevated");
      document.documentElement.classList.add("is-globe-elevated");
    };

    const scheduleElevateRestore = () => {
      clearElevateTimers();
      if (elevState === "resting") return;
      elevateIdleTimer = window.setTimeout(() => {
        elevateIdleTimer = 0;
        if (elevState !== "elevated") return;
        elevState = "restoring";
        // Pure GPU opacity 1 -> 0 fade on the overlay while the resting background globe stays
        // permanently at z-index: -1 underneath — zero blink, zero disappearance, zero reflow!
        overlay.classList.remove("is-elevated");
        overlay.classList.add("is-restoring");
        document.documentElement.classList.remove("is-globe-elevated");

        restoreFadeTimer = window.setTimeout(() => {
          restoreFadeTimer = 0;
          elevState = "resting";
          overlayActive = false;
          overlay.classList.remove("is-restoring");
          if (overlayCanvas) {
            overlayCanvas.width = 0;
            overlayCanvas.height = 0;
          }
        }, GLOBE_RESTORE_FADE_MS);
      }, GLOBE_ELEVATE_IDLE_MS);
    };

    // Horizontal-only drag & inertia glide state (unwrapped continuous longitude avoids ±180° seams).
    const drag = {
      pointerId: -1,
      pointerType: "",
      down: false,
      active: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastT: 0,
      velPxPerMs: 0,
      anchorLon: 0,
      dragCurLon: 0,
      dragToLon: 0,
      glideActive: false,
      glideCurLon: 0,
      glideToLon: 0,
      degPerPx: 0.15,
      suppressClickUntil: 0,
    };

    let hoveringGlobe = false;
    const setGlobeHover = (next: boolean) => {
      if (hoveringGlobe === next) return;
      hoveringGlobe = next;
      document.documentElement.classList.toggle("is-globe-hover", next);
    };
    const setGlobeDraggingClass = (active: boolean) => {
      document.documentElement.classList.toggle("is-globe-dragging", active);
      if (active) setGlobeHover(false);
    };

    // Cached layout geometry so hit-testing avoids layout thrashing per frame.
    let cachedRect = { left: 0, top: 0, width: 0, height: 0 };
    const refreshCanvasRect = () => {
      const r = canvas.getBoundingClientRect();
      cachedRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    };

    const measureCalloutDims = () => {
      const dims = calloutDimsRef.current;
      dims.clear();
      for (const [key, el] of calloutElsRef.current.entries()) {
        dims.set(key, { w: el.offsetWidth || 120, h: el.offsetHeight || 20 });
      }
    };

    const getSphereRadius = (size: number) => {
      const pad = Math.round(clamp(size * 0.095, 24, 78));
      return { pad, r: size / 2 - pad };
    };

    const isInsideGlobeDisk = (clientX: number, clientY: number): { hit: boolean; r: number } => {
      const size = cachedRect.height || view.size;
      const w = cachedRect.width || view.width || size;
      if (size < 40) return { hit: false, r: 200 };
      const { r } = getSphereRadius(size);
      const gx = cachedRect.left + w - size / 2;
      const gy = cachedRect.top + size / 2;
      const dist = Math.hypot(clientX - gx, clientY - gy);
      return { hit: dist <= r * 1.08, r };
    };

    const isBlockedTarget = (target: EventTarget | null, pointerType: string): boolean => {
      if (!(target instanceof Element)) return true;
      // When elevated on top of cards, allow dragging anywhere on the globe disk except top-level UI controls.
      if (elevState !== "resting") {
        return target.closest(NON_DRAG_ELEVATED_SELECTOR) !== null;
      }
      if (target.closest(NON_DRAG_INTERACTIVE_SELECTOR) !== null) return true;
      if (pointerType !== "touch" && target.closest(NON_DRAG_MOUSE_TEXT_SELECTOR) !== null) {
        return true;
      }
      return false;
    };

    const BUCKETS = 16;
    let bucketCapacity = 0;
    let bucketBuf: Float32Array[] = [];
    const bucketLen = new Int32Array(BUCKETS);
    const ensureBucketCapacity = (dotCount: number) => {
      if (dotCount <= bucketCapacity) return;
      bucketCapacity = dotCount;
      bucketBuf = Array.from({ length: BUCKETS }, () => new Float32Array(dotCount * 3));
    };

    // Reusable scratch buffers for arc projection (zero per-frame allocations).
    const MAX_ARC_PTS = 64;
    const arcProjX = new Float32Array(MAX_ARC_PTS);
    const arcProjY = new Float32Array(MAX_ARC_PTS);
    const arcVis = new Float32Array(MAX_ARC_PTS);

    // Pre-rendered offscreen radial glow sprites keyed by color (zero per-frame gradient allocs).
    const bloomSpriteCache = new Map<string, HTMLCanvasElement>();
    const getBloomSprite = (color: string): HTMLCanvasElement | null => {
      const cached = bloomSpriteCache.get(color);
      if (cached) return cached;
      if (typeof document === "undefined") return null;
      const spr = document.createElement("canvas");
      const dim = 64;
      spr.width = dim;
      spr.height = dim;
      const sctx = spr.getContext("2d");
      if (!sctx || sctx === ctx) return null;
      const half = dim / 2;
      const grad = sctx.createRadialGradient(half, half, half * 0.06, half, half, half);
      grad.addColorStop(0, color);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, dim, dim);
      bloomSpriteCache.set(color, spr);
      return spr;
    };

    // Pre-baked static sphere & full-boost backdrop canvases so 4-6 full-size radial gradients
    // are never re-rasterized on every frame; rebuilt only on resize or theme/palette change.
    // Baking fullBoostCanvas with boostCorona strictly UNDERNEATH sphereBody preserves the exact
    // dark sphere interior and lush outer corona halo (zero green wash over the globe disk).
    interface CachedSphereBackdrop {
      key: string;
      baseCanvas: HTMLCanvasElement;
      fullBoostCanvas: HTMLCanvasElement | null;
    }
    let cachedBackdrop: CachedSphereBackdrop | null = null;
    const disposeBackdrop = () => {
      if (!cachedBackdrop) return;
      cachedBackdrop.baseCanvas.width = 0;
      cachedBackdrop.baseCanvas.height = 0;
      if (cachedBackdrop.fullBoostCanvas) {
        cachedBackdrop.fullBoostCanvas.width = 0;
        cachedBackdrop.fullBoostCanvas.height = 0;
      }
      cachedBackdrop = null;
    };

    const paintSphereBackdrop = (
      bctx: CanvasRenderingContext2D,
      size: number,
      cx: number,
      cy: number,
      r: number,
      pad: number,
      boosted: boolean,
    ) => {
      const outerHalo = bctx.createRadialGradient(cx, cy, r * 0.86, cx, cy, r + pad * 0.92);
      outerHalo.addColorStop(0, colors.glow);
      outerHalo.addColorStop(
        0.55,
        colors.dark ? "rgba(148, 163, 184, 0.045)" : "rgba(148, 163, 184, 0.04)",
      );
      outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");

      const sphereBody = bctx.createRadialGradient(
        cx - r * 0.34,
        cy - r * 0.32,
        r * 0.06,
        cx,
        cy,
        r * 1.04,
      );
      sphereBody.addColorStop(0, colors.sphereLit);
      sphereBody.addColorStop(0.58, colors.sphereMid);
      sphereBody.addColorStop(1, colors.sphereEdge);

      const innerFresnel = bctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
      innerFresnel.addColorStop(0, "rgba(0, 0, 0, 0)");
      innerFresnel.addColorStop(0.76, "rgba(0, 0, 0, 0)");
      innerFresnel.addColorStop(1, colors.glow);

      const innerSpec = bctx.createRadialGradient(
        cx - r * 0.42,
        cy - r * 0.4,
        r * 0.02,
        cx - r * 0.35,
        cy - r * 0.32,
        r * 0.68,
      );
      innerSpec.addColorStop(
        0,
        colors.dark ? "rgba(255, 255, 255, 0.055)" : "rgba(255, 255, 255, 0.55)",
      );
      innerSpec.addColorStop(1, "rgba(255, 255, 255, 0)");

      bctx.fillStyle = outerHalo;
      bctx.fillRect(cx - size / 2, 0, size, size);

      if (boosted) {
        const boostCorona = bctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r + pad * 1.02);
        boostCorona.addColorStop(0, colors.marker);
        boostCorona.addColorStop(0.42, colors.glow);
        boostCorona.addColorStop(1, "rgba(0, 0, 0, 0)");
        bctx.save();
        bctx.globalAlpha = colors.dark ? 0.44 : 0.28;
        bctx.fillStyle = boostCorona;
        bctx.fillRect(cx - size / 2, 0, size, size);
        bctx.restore();
      }

      bctx.beginPath();
      bctx.arc(cx, cy, r, 0, Math.PI * 2);
      bctx.fillStyle = sphereBody;
      bctx.fill();
      bctx.fillStyle = innerSpec;
      bctx.fill();
      bctx.fillStyle = innerFresnel;
      bctx.fill();

      if (boosted) {
        const boostFresnel = bctx.createRadialGradient(cx, cy, r * 0.56, cx, cy, r);
        boostFresnel.addColorStop(0, "rgba(0, 0, 0, 0)");
        boostFresnel.addColorStop(0.68, "rgba(0, 0, 0, 0)");
        boostFresnel.addColorStop(1, colors.marker);
        bctx.save();
        bctx.globalAlpha = colors.dark ? 0.38 : 0.24;
        bctx.fillStyle = boostFresnel;
        bctx.fill();
        bctx.globalAlpha = colors.dark ? 0.72 : 0.45;
        bctx.fillStyle = innerSpec;
        bctx.fill();
        bctx.restore();
      }
    };

    const ensureSphereBackdrop = (
      key: string,
      canvasW: number,
      size: number,
      dpr: number,
      cx: number,
      cy: number,
      r: number,
      pad: number,
      needBoost: boolean,
    ): CachedSphereBackdrop | null => {
      if (typeof document === "undefined") return null;
      const pixW = Math.round(canvasW * dpr);
      const pixH = Math.round(size * dpr);
      if (pixW <= 0 || pixH <= 0) return null;

      if (!cachedBackdrop || cachedBackdrop.key !== key) {
        disposeBackdrop();
        const baseCanvas = document.createElement("canvas");
        baseCanvas.width = pixW;
        baseCanvas.height = pixH;
        const bctx = baseCanvas.getContext("2d");
        if (!bctx || bctx === ctx) return null;
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        paintSphereBackdrop(bctx, size, cx, cy, r, pad, false);
        cachedBackdrop = { key, baseCanvas, fullBoostCanvas: null };
      }

      if (needBoost && !cachedBackdrop.fullBoostCanvas) {
        const fullBoostCanvas = document.createElement("canvas");
        fullBoostCanvas.width = pixW;
        fullBoostCanvas.height = pixH;
        const gctx = fullBoostCanvas.getContext("2d");
        if (gctx && gctx !== ctx) {
          gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          paintSphereBackdrop(gctx, size, cx, cy, r, pad, true);
          cachedBackdrop.fullBoostCanvas = fullBoostCanvas;
        }
      }

      return cachedBackdrop;
    };

    // Persistent per-marker smoothed vertical separation offset (exact non-overshooting Gauss-Seidel).
    const calloutSepY = new Map<string, number>();

    interface CachedGradients {
      key: string;
      outerHalo: CanvasGradient;
      boostCorona: CanvasGradient;
      sphereBody: CanvasGradient;
      innerFresnel: CanvasGradient;
      boostFresnel: CanvasGradient;
      innerSpec: CanvasGradient;
    }
    let cachedGrad: CachedGradients | null = null;

    const syncFleet = () => {
      const current = liveDataRef.current.markers;
      // Track fleet location topology only; online/offline flips recolor markers without snapping.
      const fleet = current.map((m) => `${m.key}:${m.count}`).join(",");
      if (fleet === view.fleet) return;
      if (current.length > 0) {
        const regions = regionsOf(current);
        steadyLat = steadyFleetLat(current);
        const primary = regions[0];
        if (primary) {
          if (!view.fleet) {
            if (!drag.active && !drag.glideActive) {
              view.lon = primary.lon;
              view.lat = steadyLat;
            }
            goal = null;
          } else if (!drag.active && !drag.glideActive) {
            goal = { lon: primary.lon, lat: steadyLat, omega: AIM_OMEGA };
          }
        }
      } else {
        goal = null;
      }
      view.fleet = fleet;
    };

    const positionCallouts = (
      beacons: readonly ProjectedBeacon[],
      scale: number,
      dt: number,
      glow: number,
    ) => {
      const els = calloutElsRef.current;
      const overlayEls = overlayActive ? overlayCalloutElsRef.current : null;
      const dims = calloutDimsRef.current;
      const stemX = clamp(16 * scale, 14, 21);

      const items: CalloutLayoutItem[] = [];
      const visibleKeys = new Set<string>();

      for (const b of beacons) {
        if (b.z <= 0.01 || b.marker.nodes.length === 0) continue;
        const el = els.get(b.marker.key);
        if (!el) continue;
        let dim = dims.get(b.marker.key);
        if (!dim) {
          dim = { w: el.offsetWidth || 120, h: el.offsetHeight || 20 };
          dims.set(b.marker.key, dim);
        }
        visibleKeys.add(b.marker.key);
        const baseX = b.sx - stemX - dim.w;
        const baseY = b.sy - dim.h / 2;
        items.push({
          beacon: b,
          el,
          w: dim.w,
          h: dim.h,
          isMulti: b.marker.nodes.length > 1,
          baseX,
          baseY,
          sepY: 0,
        });
      }

      // Hide callouts on the back hemisphere cleanly without reflow.
      for (const [key, el] of els.entries()) {
        if (!visibleKeys.has(key)) {
          hideCalloutEl(el);
          const oel = overlayEls?.get(key);
          if (oel) hideCalloutEl(oel);
          calloutSepY.delete(key);
        }
      }

      if (items.length === 0) return;

      // Frame-invariant geographic ordering (northernmost first) so markers never swap priority.
      items.sort(
        (a, b) =>
          b.beacon.marker.lat - a.beacon.marker.lat ||
          a.beacon.marker.key.localeCompare(b.beacon.marker.key),
      );

      // Continuous non-overshooting symmetric vertical separation (0.50 exact half-overlap).
      const marginX = 10;
      const marginY = 8;
      for (let iter = 0; iter < 4; iter += 1) {
        for (let i = 0; i < items.length; i += 1) {
          const a = items[i]!;
          for (let j = i + 1; j < items.length; j += 1) {
            const b = items[j]!;
            const xOverlapPx =
              Math.min(a.baseX + a.w + marginX, b.baseX + b.w + marginX) -
              Math.max(a.baseX, b.baseX);
            if (xOverlapPx <= 0) continue;
            const blend = smoothstep(0, 22, xOverlapPx);
            if (blend <= 0) continue;

            const ay1 = a.baseY + a.sepY;
            const ay2 = ay1 + a.h;
            const by1 = b.baseY + b.sepY;
            const by2 = by1 + b.h;
            const overlapY = Math.min(ay2 + marginY, by2 + marginY) - Math.max(ay1, by1);
            if (overlapY > 0) {
              const push = overlapY * 0.5 * blend;
              a.sepY -= push;
              b.sepY += push;
            }
          }
        }
      }

      const damp = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (const item of items) {
        const b = item.beacon;
        // Gradual limb fade starting right at the horizon (z = 0.01 -> 0.26) so pills pre-render
        // before gliding into view with zero pop-in.
        const vis = smoothstep(0.01, 0.26, b.z);
        const prevSep = calloutSepY.get(b.marker.key);
        const smoothSep =
          prevSep === undefined ? item.sepY : prevSep + (item.sepY - prevSep) * damp;
        calloutSepY.set(b.marker.key, smoothSep);

        const drawX = item.baseX;
        const drawY = item.baseY + smoothSep;

        // GPU subpixel-composited transform (0.1px quantization + coarse 8-band z-index avoids
        // unnecessary style mutations and Layerize stacking rebuilds on every frame).
        const qx = Math.round(drawX * 10) / 10;
        const qy = Math.round(drawY * 10) / 10;
        const nextTransform = `translate3d(${qx}px, ${qy}px, 0)`;
        const nextOpacity = vis >= 0.999 ? "1" : vis <= 0.001 ? "0" : vis.toFixed(3);
        const nextZ = String(Math.round(b.z * 8));

        applyCalloutStyle(item.el, nextTransform, nextOpacity, nextZ);

        const oel = overlayEls?.get(b.marker.key);
        if (oel) {
          applyCalloutStyle(oel, nextTransform, nextOpacity, nextZ);
        }

        if (vis <= 0.01) continue;

        // Crisp hairline leader line from beacon rim to callout right spine.
        const railX = drawX + item.w - (item.isMulti ? 2 : 0);
        const stackMidY = drawY + item.h / 2;
        const elbowX = railX + 6;
        const dirX = elbowX - b.sx;
        const dirY = stackMidY - b.sy;
        const len = Math.hypot(dirX, dirY) || 1;
        const startX = b.sx + (dirX / len) * (b.bead + 2.5);
        const startY = b.sy + (dirY / len) * (b.bead + 2.5);

        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(elbowX, stackMidY);
        ctx.lineTo(railX, stackMidY);
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = vis * clamp((colors.dark ? 0.56 : 0.48) + glow * 0.3, 0, 1);
        ctx.lineWidth = 1 + glow * 0.35;
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const draw = (now: number, dt = 0.016) => {
      const size = view.size;
      const canvasW = view.width || size;
      if (size < 40) return;
      // Leave ample room around the unit sphere for elevated geodesic arcs, halo, and left callouts.
      const { pad, r } = getSphereRadius(size);
      const cx = canvasW - size / 2;
      const cy = size / 2;
      const scale = clamp(r / 240, 0.72, 1.55);
      const compact = size <= COMPACT_GLOBE_THRESHOLD;
      const spacing = compact ? SPACING_COMPACT : SPACING_DESKTOP;
      const points = getLandDots(compact);
      ensureBucketCapacity(points.length / 3);
      const glow = glowBoost;

      const gradKey = `${canvasW}:${size}:${view.dpr}:${colors.dark ? 1 : 0}:${colors.palette}:${colors.sphereLit}:${colors.sphereMid}:${colors.sphereEdge}:${colors.rim}:${colors.glow}:${colors.marker}`;
      const backdrop = ensureSphereBackdrop(
        gradKey,
        canvasW,
        size,
        view.dpr,
        cx,
        cy,
        r,
        pad,
        glow > 0.005,
      );

      if (backdrop) {
        // 1:1 physical-pixel GPU blit replaces clearRect + 4-6 full-canvas radial gradients
        // with zero bilinear resampling. Resting (glow=0) and full boost (glow=1) are single
        // GPU copy blits; attack/cooldown crossfades via exact premultiplied linear blend so the
        // sphere interior always stays crisp & dark while only the outer corona & Fresnel rim glow.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (glow <= 0.005 || !backdrop.fullBoostCanvas) {
          ctx.globalCompositeOperation = "copy";
          ctx.drawImage(backdrop.baseCanvas, 0, 0);
          ctx.globalCompositeOperation = "source-over";
        } else if (glow >= 0.995) {
          ctx.globalCompositeOperation = "copy";
          ctx.drawImage(backdrop.fullBoostCanvas, 0, 0);
          ctx.globalCompositeOperation = "source-over";
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = 1 - glow;
          ctx.drawImage(backdrop.baseCanvas, 0, 0);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = glow;
          ctx.drawImage(backdrop.fullBoostCanvas, 0, 0);
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = 1;
        }
        ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      } else {
        ctx.clearRect(0, 0, canvasW, size);
        // Fallback path (e.g. jsdom mock context)
        if (!cachedGrad || cachedGrad.key !== gradKey) {
          const outerHalo = ctx.createRadialGradient(cx, cy, r * 0.86, cx, cy, r + pad * 0.92);
          outerHalo.addColorStop(0, colors.glow);
          outerHalo.addColorStop(0.55, colors.dark ? "rgba(148, 163, 184, 0.045)" : "rgba(148, 163, 184, 0.04)");
          outerHalo.addColorStop(1, "rgba(0, 0, 0, 0)");

          const boostCorona = ctx.createRadialGradient(cx, cy, r * 0.78, cx, cy, r + pad * 1.02);
          boostCorona.addColorStop(0, colors.marker);
          boostCorona.addColorStop(0.42, colors.glow);
          boostCorona.addColorStop(1, "rgba(0, 0, 0, 0)");

          const lx = cx - r * 0.34;
          const ly = cy - r * 0.32;
          const sphereBody = ctx.createRadialGradient(lx, ly, r * 0.06, cx, cy, r * 1.04);
          sphereBody.addColorStop(0, colors.sphereLit);
          sphereBody.addColorStop(0.58, colors.sphereMid);
          sphereBody.addColorStop(1, colors.sphereEdge);

          const innerFresnel = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
          innerFresnel.addColorStop(0, "rgba(0, 0, 0, 0)");
          innerFresnel.addColorStop(0.76, "rgba(0, 0, 0, 0)");
          innerFresnel.addColorStop(1, colors.glow);

          const boostFresnel = ctx.createRadialGradient(cx, cy, r * 0.56, cx, cy, r);
          boostFresnel.addColorStop(0, "rgba(0, 0, 0, 0)");
          boostFresnel.addColorStop(0.68, "rgba(0, 0, 0, 0)");
          boostFresnel.addColorStop(1, colors.marker);

          const innerSpec = ctx.createRadialGradient(
            cx - r * 0.42,
            cy - r * 0.4,
            r * 0.02,
            cx - r * 0.35,
            cy - r * 0.32,
            r * 0.68,
          );
          innerSpec.addColorStop(0, colors.dark ? "rgba(255, 255, 255, 0.055)" : "rgba(255, 255, 255, 0.55)");
          innerSpec.addColorStop(1, "rgba(255, 255, 255, 0)");

          cachedGrad = {
            key: gradKey,
            outerHalo,
            boostCorona,
            sphereBody,
            innerFresnel,
            boostFresnel,
            innerSpec,
          };
        }

        ctx.fillStyle = cachedGrad.outerHalo;
        ctx.fillRect(cx - size / 2, 0, size, size);

        if (glow > 0.005) {
          ctx.save();
          ctx.globalAlpha = glow * (colors.dark ? 0.44 : 0.28);
          ctx.fillStyle = cachedGrad.boostCorona;
          ctx.fillRect(cx - size / 2, 0, size, size);
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = cachedGrad.sphereBody;
        ctx.fill();
        ctx.fillStyle = cachedGrad.innerSpec;
        ctx.fill();
        ctx.fillStyle = cachedGrad.innerFresnel;
        ctx.fill();

        if (glow > 0.005) {
          ctx.save();
          ctx.globalAlpha = glow * (colors.dark ? 0.38 : 0.24);
          ctx.fillStyle = cachedGrad.boostFresnel;
          ctx.fill();
          ctx.globalAlpha = glow * (colors.dark ? 0.72 : 0.45);
          ctx.fillStyle = cachedGrad.innerSpec;
          ctx.fill();
          ctx.restore();
        }
      }

      // View rotation trigonometry
      const cl = Math.cos(view.lon * RAD);
      const sl = Math.sin(view.lon * RAD);
      const st = Math.sin(view.lat * RAD);
      const ct = Math.cos(view.lat * RAD);

      // Fine 3D cartographic graticule (2 batched draw calls: normal lines + equator).
      // Every plotted vertex has z > 0.02 => x^2 + y^2 < 0.9996, so chords lie strictly inside the
      // sphere disk without needing an expensive full-canvas circular ctx.clip() mask pass.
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
        ctx.globalAlpha = clamp((isEquator ? 1 : 0.65) * (1 + glow * 0.45), 0, 1);
        ctx.lineWidth = (isEquator ? 1.0 : 0.75) * (1 + glow * 0.18);
        ctx.stroke();
      };
      drawGridGroup(false);
      drawGridGroup(true);
      ctx.globalAlpha = 1;

      // High-density batched dot-matrix continents
      const dot = Math.max(0.85, r * spacing * RAD * 0.3);
      bucketLen.fill(0);
      const baseAlpha = (colors.dark ? 0.17 : 0.16) + glow * 0.09;
      const litScale = (colors.dark ? 0.62 : 0.52) + glow * 0.28;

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

      // Delicate sphere hairline rim + luminous energized limb ring during glow boost
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = colors.rim;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      if (glow > 0.005) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = colors.marker;
        ctx.globalAlpha = glow * (colors.dark ? 0.56 : 0.36);
        ctx.lineWidth = 1.1 + glow * 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // Elevated intercontinental great-circle arcs + calm flowing data pulse
      const { preparedMarkers: currentMarkers, preparedArcs: currentArcs } = liveDataRef.current;
      if (currentArcs.length > 0) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const { arc, phase: h, period } of currentArcs) {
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
          ctx.globalAlpha = clamp((colors.dark ? 0.28 : 0.34) + glow * 0.26, 0, 0.9);
          ctx.lineWidth = Math.max(1, (colors.dark ? 1.05 : 1.15) * (1 + glow * 0.28) * scale);
          ctx.stroke();

          // Flowing packet comet along the arc
          if (count >= 4) {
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
              ctx.globalAlpha = clamp(fade * v * (0.82 + glow * 0.35), 0, 1);
              ctx.lineWidth = (1.65 - s * 0.14) * (1 + glow * 0.36) * scale;
              ctx.stroke();
            }

            // Pinpoint luminous head + energized bloom halo during glow boost
            const hi = Math.floor(headPos);
            const hf = headPos - hi;
            const hiNext = Math.min(hi + 1, count - 1);
            const hv = arcVis[hi]! * (1 - hf) + arcVis[hiNext]! * hf;
            if (hv > 0.08) {
              const hx = arcProjX[hi]! + (arcProjX[hiNext]! - arcProjX[hi]!) * hf;
              const hy = arcProjY[hi]! + (arcProjY[hiNext]! - arcProjY[hi]!) * hf;
              if (glow > 0.04) {
                const headSpr = getBloomSprite(colors.arc);
                if (headSpr) {
                  const hr = (5.5 + glow * 6.5) * scale;
                  ctx.globalAlpha = hv * glow * (colors.dark ? 0.65 : 0.48);
                  ctx.drawImage(headSpr, hx - hr, hy - hr, hr * 2, hr * 2);
                }
              }
              ctx.globalAlpha = clamp(hv * ((colors.dark ? 0.92 : 0.85) + glow * 0.15), 0, 1);
              ctx.fillStyle = colors.dark ? "#ffffff" : colors.arc;
              ctx.beginPath();
              ctx.arc(hx, hy, (1.75 + glow * 0.55) * scale, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.globalAlpha = 1;
      }

      // Layered luminous fleet beacons + collect front-facing beacons for GPU-composited callouts
      const projectedBeacons: ProjectedBeacon[] = [];
      for (const { marker: m, vx, vy, vz, phase: basePhase } of currentMarkers) {
        const x = vx * cl - vz * sl;
        const z1 = vx * sl + vz * cl;
        const z = vy * st + z1 * ct;
        if (z < 0.01) continue;
        const y = vy * ct - z1 * st;
        const sx = cx + x * r;
        const sy = cy - y * r;

        const density = Math.min(1, (m.count - 1) / 4);
        const bead = (2.8 + density * 1.9) * scale;
        const near = smoothstep(0.01, 0.26, z);
        const color = m.online > 0 ? colors.marker : colors.offline;

        if (m.online > 0) {
          // Soft stationary bloom halo around the beacon (cached offscreen sprite, intensifies on drag)
          const bloomR = bead * (3.6 + density * 0.9) * (1 + glow * 0.62);
          ctx.globalAlpha = clamp(
            near * ((colors.dark ? 0.34 : 0.3) + glow * (colors.dark ? 0.44 : 0.34)),
            0,
            0.92,
          );
          const sprite = getBloomSprite(color);
          if (sprite) {
            ctx.drawImage(sprite, sx - bloomR, sy - bloomR, bloomR * 2, bloomR * 2);
          } else {
            const bloom = ctx.createRadialGradient(sx, sy, bead * 0.2, sx, sy, bloomR);
            bloom.addColorStop(0, color);
            bloom.addColorStop(1, "rgba(0, 0, 0, 0)");
            ctx.fillStyle = bloom;
            ctx.beginPath();
            ctx.arc(sx, sy, bloomR, 0, Math.PI * 2);
            ctx.fill();
          }

          // Calm staggered double pulse wave (brightens & expands slightly during glow boost)
          for (let wave = 0; wave < 2; wave += 1) {
            const t = (now / 3200 + basePhase + wave * 0.5) % 1;
            ctx.globalAlpha =
              (1 - t) * (1 - t) * ((colors.dark ? 0.44 : 0.38) + glow * 0.36) * near;
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, (1.05 + glow * 0.55) * scale);
            ctx.beginPath();
            ctx.arc(
              sx,
              sy,
              bead + (1.4 + t * (14 + density * 5 + glow * 4.5)) * scale,
              0,
              Math.PI * 2,
            );
            ctx.stroke();
          }
        }

        // Core beacon + subtle crisp white optical center
        ctx.globalAlpha = near * 0.96;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, bead * (1 + glow * 0.1), 0, Math.PI * 2);
        ctx.fill();

        if (m.online > 0) {
          ctx.globalAlpha = clamp(near * ((colors.dark ? 0.88 : 0.92) + glow * 0.1), 0, 1);
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(1.1, bead * (0.38 + glow * 0.14)), 0, Math.PI * 2);
          ctx.fill();
        }

        projectedBeacons.push({ marker: m, sx, sy, z, bead, color });
      }
      ctx.globalAlpha = 1;

      // Update GPU-composited server callout positions + leader lines
      positionCallouts(projectedBeacons, scale, dt, glow);

      // Single fast GPU blit into top mirror canvas ONLY while overlay is active/fading.
      if (overlayActive) {
        blitOverlayCanvas();
      }
    };

    const stopLoop = () => {
      if (ambientTimer) {
        window.clearTimeout(ambientTimer);
        ambientTimer = 0;
      }
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const canAnimate = () => pageVisible && view.size >= 40;

    const isInteractiveMode = () =>
      drag.active ||
      drag.glideActive ||
      goal !== null ||
      overlayActive ||
      glowTarget > 0 ||
      glowBoost > 0.002 ||
      Math.abs(steadyLat - view.lat) > 0.05;

    const scheduleNextFrame = (refNow = performance.now()) => {
      if (!canAnimate()) return;
      if (isInteractiveMode() || ambientWarmupFrames < 2) {
        if (!raf) raf = requestAnimationFrame(tick);
        return;
      }
      // During passive 3.2°/s ambient cruise, sleep only for the remaining budget until just
      // before the next ~30fps frame so 120-240Hz displays neither wake on skipped VSyncs nor
      // double-sleep if a timer callback lands slightly before the interval boundary.
      if (ambientTimer || raf) return;
      const remaining = AMBIENT_FRAME_INTERVAL_MS - (refNow - last);
      if (remaining <= 6) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const waitMs = Math.max(4, Math.floor(remaining - 4));
      ambientTimer = window.setTimeout(() => {
        ambientTimer = 0;
        if (canAnimate() && !raf) {
          raf = requestAnimationFrame(tick);
        }
      }, waitMs);
    };

    const tick = (now: number) => {
      raf = 0;
      if (!canAnimate()) return;

      const interactive = isInteractiveMode();
      const elapsedMs = now - last;
      if (!interactive && elapsedMs >= 0 && elapsedMs < AMBIENT_FRAME_INTERVAL_MS) {
        if (ambientWarmupFrames < 2) {
          ambientWarmupFrames += 1;
          if (canAnimate()) raf = requestAnimationFrame(tick);
        } else {
          scheduleNextFrame(now);
        }
        return;
      }

      const dt = Math.min(0.06, Math.max(0, elapsedMs / 1000));
      last = now;
      if (!interactive && ambientWarmupFrames < 2) {
        ambientWarmupFrames += 1;
      }

      syncFleet();

      // Smooth frame-rate-independent glow attack (fast) and post-2s cool-down (gentle).
      const glowRate = glowTarget > glowBoost ? 9.5 : 2.6;
      glowBoost += (glowTarget - glowBoost) * (1 - Math.exp(-dt * glowRate));
      if (glowTarget === 0 && glowBoost < 0.002) glowBoost = 0;

      const f = Math.min(dt * 1000, 64) / 16.667;
      if (drag.active) {
        // Weighted damped horizontal-only tracking (latitude strictly locked)
        const prevLon = drag.dragCurLon;
        drag.dragCurLon += (drag.dragToLon - drag.dragCurLon) * (1 - Math.pow(1 - DRAG_DAMP, f));
        if (Math.abs(drag.dragToLon - drag.dragCurLon) < 0.02) {
          drag.dragCurLon = drag.dragToLon;
        }
        view.lon = wrapLon(drag.dragCurLon);
        spin.lon = dt > 0 ? (drag.dragCurLon - prevLon) / dt : 0;
        spin.lat = 0;
      } else if (drag.glideActive) {
        // Silky long-tail horizontal inertia glide after release
        const prevLon = drag.glideCurLon;
        drag.glideCurLon += (drag.glideToLon - drag.glideCurLon) * (1 - Math.pow(1 - GLIDE_DAMP, f));
        const instSpeed = dt > 0 ? (drag.glideCurLon - prevLon) / dt : 0;
        view.lon = wrapLon(drag.glideCurLon);
        spin.lon = instSpeed;
        spin.lat = 0;
        if (
          Math.abs(drag.glideToLon - drag.glideCurLon) < 0.12 ||
          Math.abs(instSpeed) < 0.5
        ) {
          drag.glideActive = false;
        }
      } else if (goal) {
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
      } else {
        // Pure horizontal ambient drift around steady fleet latitude (zero vertical bobbing).
        spin.lon += (CRUISE_SPEED - spin.lon) * (1 - Math.exp(-dt * 2.2));
        view.lon = wrapLon(view.lon + spin.lon * dt);
        if (Math.abs(steadyLat - view.lat) > 0.05) {
          const nextLat = springStep(view.lat, spin.lat, steadyLat, 1.8, dt, false);
          view.lat = clamp(nextLat.value, -65, 65);
          spin.lat = nextLat.velocity;
        } else {
          view.lat = steadyLat;
          spin.lat = 0;
        }
      }

      draw(now, dt);

      scheduleNextFrame(now);
    };

    const ensureRunning = () => {
      if (canAnimate()) {
        if (isInteractiveMode() && ambientTimer) {
          // Immediately promote from ambient sleep to native refresh-rate rAF on interaction.
          window.clearTimeout(ambientTimer);
          ambientTimer = 0;
        }
        if (!raf && !ambientTimer) {
          last = performance.now();
          raf = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    // Horizontal-only globe pointer & touch interaction (strictly ignores vertical tilt)
    const activateHorizontalDrag = (clientX: number) => {
      drag.active = true;
      drag.startX = clientX;
      drag.lastX = clientX;
      drag.lastT = performance.now();
      drag.anchorLon = view.lon;
      drag.dragCurLon = view.lon;
      drag.dragToLon = view.lon;
      setGlobeDraggingClass(true);
      enterElevatedLayer();
      igniteStrongGlow();
      window.getSelection?.()?.removeAllRanges?.();
      ensureRunning();
    };

    const updateHorizontalDrag = (clientX: number) => {
      const now = performance.now();
      const dxStep = clientX - drag.lastX;
      if (dxStep !== 0) {
        const dtMs = Math.max(1, now - drag.lastT);
        if (dtMs > 120) {
          drag.velPxPerMs = 0;
        } else {
          drag.velPxPerMs = drag.velPxPerMs * 0.7 + (dxStep / dtMs) * 0.3;
        }
        drag.lastX = clientX;
        drag.lastT = now;
      }
      // Strictly horizontal: only delta X adjusts longitude; vertical movement is ignored.
      drag.dragToLon = drag.anchorLon - (clientX - drag.startX) * drag.degPerPx;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (drag.down || !pageVisible) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (isBlockedTarget(e.target, e.pointerType)) return;
      refreshCanvasRect();
      const { hit, r } = isInsideGlobeDisk(e.clientX, e.clientY);
      if (!hit) return;

      // Catch spinning globe cleanly at its current visual angle (zero snap-jump).
      drag.glideActive = false;
      goal = null;
      drag.pointerId = e.pointerId;
      drag.pointerType = e.pointerType;
      drag.down = true;
      drag.active = false;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      drag.lastX = e.clientX;
      drag.lastT = performance.now();
      drag.velPxPerMs = 0;
      drag.degPerPx = ((180 / Math.PI) / Math.max(120, r)) * 1.08;
      drag.anchorLon = view.lon;
      drag.dragCurLon = view.lon;
      drag.dragToLon = view.lon;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag.down) {
        if (e.pointerType === "mouse" && pageVisible) {
          // Fast arithmetic disk check BEFORE expensive DOM .closest(...) traversal.
          const hit =
            isInsideGlobeDisk(e.clientX, e.clientY).hit && !isBlockedTarget(e.target, "mouse");
          setGlobeHover(hit);
        }
        return;
      }
      if (e.pointerId !== drag.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;

      if (!drag.active) {
        if (drag.pointerType === "touch") {
          if (Math.hypot(dx, dy) < 6) return;
          if (Math.abs(dy) >= Math.abs(dx) * 0.8) {
            drag.down = false;
            drag.pointerId = -1;
            return;
          }
          if (Math.abs(dx) <= Math.abs(dy) * 1.25) return;
        } else {
          if (Math.abs(dy) > 12 && Math.abs(dx) <= 4) {
            drag.down = false;
            drag.pointerId = -1;
            return;
          }
          if (Math.abs(dx) <= 4) return;
        }

        // Lock into horizontal drag starting cleanly from activation point (zero threshold jump)
        activateHorizontalDrag(e.clientX);
      }

      updateHorizontalDrag(e.clientX);
    };

    const endDrag = (e?: Event) => {
      if (!drag.down) return;
      if (e instanceof PointerEvent && e.pointerId !== drag.pointerId) return;
      const wasActive = drag.active;
      drag.down = false;
      drag.active = false;
      drag.pointerId = -1;
      setGlobeDraggingClass(false);

      if (wasActive) {
        drag.suppressClickUntil = performance.now() + 90;
        const idleMs = performance.now() - drag.lastT;
        const releaseVel = idleMs > 90 ? 0 : drag.velPxPerMs;
        const projectedDeg = clamp(
          -releaseVel * GLIDE_PROJECTION_MS * drag.degPerPx,
          -MAX_GLIDE_DEG,
          MAX_GLIDE_DEG,
        );
        drag.glideCurLon = drag.dragCurLon;
        drag.glideToLon = drag.dragToLon + projectedDeg;
        drag.glideActive = Math.abs(drag.glideToLon - drag.glideCurLon) > 0.08;
        scheduleGlowRecovery();
        scheduleElevateRestore();
        ensureRunning();
      }
    };

    // Non-passive touchmove only prevents browser pan/cancel AFTER horizontal spin intent locks in;
    // vertical swipes and pinch-zoom immediately yield to native mobile scrolling.
    const onTouchMove = (e: TouchEvent) => {
      if (!drag.down || drag.pointerType !== "touch") return;
      if (e.touches.length !== 1) {
        endDrag();
        return;
      }
      const touch = e.touches[0]!;
      if (!drag.active) {
        const dx = touch.clientX - drag.startX;
        const dy = touch.clientY - drag.startY;
        if (Math.hypot(dx, dy) < 6) return;
        if (Math.abs(dy) >= Math.abs(dx) * 0.8) {
          drag.down = false;
          drag.pointerId = -1;
          return;
        }
        if (Math.abs(dx) <= Math.abs(dy) * 1.25) return;
        activateHorizontalDrag(touch.clientX);
      }
      if (e.cancelable) e.preventDefault();
      updateHorizontalDrag(touch.clientX);
    };

    const onTouchEnd = () => {
      if (drag.down && drag.pointerType === "touch") {
        endDrag();
      }
    };

    const onMouseLeaveRoot = () => {
      setGlobeHover(false);
      endDrag();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < drag.suppressClickUntil) {
        e.stopPropagation();
        e.preventDefault();
      }
    };

    const refreshTheme = () => {
      colors = readGlobeColors(canvas);
      cachedGrad = null;
      disposeBackdrop();
      if (canAnimate()) {
        draw(performance.now(), 0);
        ensureRunning();
      }
    };

    const resize = () => {
      refreshCanvasRect();
      measureCalloutDims();
      const size = Math.floor(canvas.clientHeight);
      const cssW = Math.floor(canvas.clientWidth);
      if (size < 40 || cssW < 40) return;
      const maxDpr = size <= COMPACT_GLOBE_THRESHOLD ? 1.5 : 2;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const w = Math.round(cssW * dpr);
      const h = Math.round(size * dpr);
      const sizeChanged =
        view.size !== size || view.width !== cssW || view.dpr !== dpr || canvas.width !== w || canvas.height !== h;
      if (sizeChanged) {
        view.size = size;
        view.width = cssW;
        view.dpr = dpr;
        canvas.width = w;
        canvas.height = h;
        if (overlayCanvas && overlayActive) {
          overlayCanvas.width = w;
          overlayCanvas.height = h;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cachedGrad = null;
        disposeBackdrop();
        syncFleet();
        if (pageVisible) draw(performance.now(), 0);
      }
      ensureRunning();
    };

    redrawRef.current = () => {
      syncFleet();
      if (canAnimate()) {
        draw(performance.now(), 0);
        ensureRunning();
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener("resize", resize);
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("blur", onMouseLeaveRoot);
    document.documentElement.addEventListener("mouseleave", onMouseLeaveRoot);
    document.addEventListener("click", onClickCapture, true);

    const onVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      if (!pageVisible) endDrag();
      ensureRunning();
    };
    document.addEventListener("visibilitychange", onVisibility);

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

    let disposed = false;
    document.fonts?.ready?.then(() => {
      if (disposed) return;
      measureCalloutDims();
      if (canAnimate()) {
        draw(performance.now(), 0);
        ensureRunning();
      }
    });

    return () => {
      disposed = true;
      redrawRef.current = null;
      stopLoop();
      clearElevateTimers();
      clearGlowTimer();
      disposeBackdrop();
      if (overlayCanvas) {
        overlayCanvas.width = 0;
        overlayCanvas.height = 0;
      }
      for (const spr of bloomSpriteCache.values()) {
        spr.width = 0;
        spr.height = 0;
      }
      bloomSpriteCache.clear();
      setGlobeHover(false);
      setGlobeDraggingClass(false);
      document.documentElement.classList.remove("is-globe-elevated");
      stage.classList.remove("is-glow-boosted");
      overlay.classList.remove("is-elevated", "is-restoring", "is-glow-boosted");
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("blur", onMouseLeaveRoot);
      document.documentElement.removeEventListener("mouseleave", onMouseLeaveRoot);
      document.removeEventListener("click", onClickCapture, true);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <>
      <div ref={stageRef} className="sao-bg-globe-stage" aria-hidden="true">
        <div className="sao-bg-globe-anchor">
          <canvas ref={canvasRef} className="sao-bg-globe-canvas" />
          <GlobeCalloutsList markers={markers} elsRef={calloutElsRef} />
        </div>
      </div>
      <div ref={overlayRef} className="sao-bg-globe-overlay" aria-hidden="true">
        <div className="sao-bg-globe-anchor">
          <canvas ref={overlayCanvasRef} className="sao-bg-globe-canvas" />
          <GlobeCalloutsList markers={markers} elsRef={overlayCalloutElsRef} />
        </div>
      </div>
    </>
  );
});
