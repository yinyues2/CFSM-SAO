/**
 * Mathematical helpers and fleet marker aggregation for the 3D dot-matrix globe.
 * Geometry & spring primitives ported from Sa3ura/cfsm-theme-glyphscape (MIT License).
 */
import { getCountryCodeFromRegion } from "@/utils/geo";
import { resolveGlobePlace } from "@/utils/globePlaces";

export interface RegionMarker {
  lon: number;
  lat: number;
  count: number;
}

export interface GlobeMarkerNode {
  uuid: string;
  name: string;
  online: boolean | null;
}

export interface GlobeMarker extends RegionMarker {
  /** Stable location key (e.g. `CN:guangzhou`, `US:los-angeles`, `ES`). */
  key: string;
  /** ISO 3166-1 alpha-2 country/region code. */
  code: string;
  online: number;
  /** Individual servers mapped to this location (exact card display names). */
  nodes: GlobeMarkerNode[];
}

export interface GlobeArc {
  id: string;
  from: GlobeMarker;
  to: GlobeMarker;
  /** Great-circle angular separation in radians. */
  angle: number;
  /** Precomputed 3D points `[x0, y0, z0, x1, y1, z1, ...]` along the elevated geodesic arc. */
  points: Float32Array;
}

export interface Region {
  lon: number;
  lat: number;
  count: number;
}

export interface SpringState {
  value: number;
  velocity: number;
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Wrap any longitude in degrees into the half-open interval `[-180, 180)`. */
export function wrapLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * Signed shortest angular distance in degrees from `from` to `to`, within
 * `[-180, 180)`. Positive means turning east (`+lon`), negative means west.
 */
export function shortestArc(from: number, to: number): number {
  return wrapLon(to - from);
}

/**
 * Advance a critically damped harmonic spring (`zeta = 1`) over `dt` seconds
 * using its exact analytical solution. Frame-rate independent and overshoot-free
 * when starting from rest.
 */
export function springStep(
  value: number,
  velocity: number,
  target: number,
  omega: number,
  dt: number,
  angular = false,
): SpringState {
  if (dt <= 0 || omega <= 0) {
    return { value: angular ? wrapLon(value) : value, velocity };
  }
  const x0 = angular ? -shortestArc(value, target) : value - target;
  const delta = velocity + omega * x0;
  const decay = Math.exp(-omega * dt);
  const x1 = (x0 + delta * dt) * decay;
  const v1 = (velocity - omega * delta * dt) * decay;
  const next = target + x1;
  return {
    value: angular ? wrapLon(next) : next,
    velocity: v1,
  };
}

/**
 * Cluster fleet markers by longitudinal proximity (splitting gaps wider than
 * `60 deg` round the globe without splitting across the antimeridian), then
 * order regions monotonically eastward starting from the largest cluster.
 */
export function regionsOf(markers: readonly RegionMarker[]): Region[] {
  if (markers.length === 0) return [];
  const sorted = markers
    .map((m) => ({ lon: wrapLon(m.lon), lat: m.lat, count: Math.max(0, m.count) }))
    .sort((a, b) => a.lon - b.lon);

  let widest = -1;
  let at = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const next = sorted[(i + 1) % sorted.length]!;
    const gap =
      sorted.length === 1
        ? 360
        : (((next.lon - sorted[i]!.lon) % 360) + 360) % 360;
    if (gap > widest) {
      widest = gap;
      at = (i + 1) % sorted.length;
    }
  }

  const ring = [...sorted.slice(at), ...sorted.slice(0, at)];
  const groups: Array<typeof sorted> = [[ring[0]!]];
  for (let i = 1; i < ring.length; i += 1) {
    const gap = (((ring[i]!.lon - ring[i - 1]!.lon) % 360) + 360) % 360;
    if (gap > 60) groups.push([ring[i]!]);
    else groups[groups.length - 1]!.push(ring[i]!);
  }

  const regions: Region[] = groups.map((g) => {
    let sx = 0;
    let sy = 0;
    let lat = 0;
    let n = 0;
    for (const m of g) {
      const w = m.count > 0 ? m.count : 1;
      sx += Math.cos(m.lon * RAD) * w;
      sy += Math.sin(m.lon * RAD) * w;
      lat += m.lat * w;
      n += w;
    }
    const totalCount = g.reduce((sum, m) => sum + m.count, 0);
    return {
      lon: wrapLon(Math.atan2(sy, sx) * DEG),
      lat: clamp(lat / n, -25, 35),
      count: totalCount,
    };
  });

  if (regions.length <= 1) return regions;

  let anchorIdx = 0;
  for (let i = 1; i < regions.length; i += 1) {
    if (regions[i]!.count > regions[anchorIdx]!.count) anchorIdx = i;
  }
  const anchorLon = regions[anchorIdx]!.lon;
  return regions.sort((a, b) => {
    const oa = (((a.lon - anchorLon) % 360) + 360) % 360;
    const ob = (((b.lon - anchorLon) % 360) + 360) % 360;
    return oa - ob;
  });
}

/** Return the index of the region closest in longitude to `lon`. */
export function nearestRegion(regions: readonly Region[], lon: number): number {
  if (regions.length === 0) return 0;
  let best = 0;
  let bestDist = Math.abs(shortestArc(lon, regions[0]!.lon));
  for (let i = 1; i < regions.length; i += 1) {
    const d = Math.abs(shortestArc(lon, regions[i]!.lon));
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * Smooth continuous target latitude for a globe facing `lon`: leans gently
 * towards whichever regional clusters lie on the front hemisphere while keeping
 * a baseline weight so cross-ocean transitions remain smooth.
 */
export function cruiseLat(regions: readonly Region[], lon: number): number {
  if (regions.length === 0) return 20;
  if (regions.length === 1) return regions[0]!.lat;
  let sum = 0;
  let weight = 0;
  for (const r of regions) {
    const front = Math.max(0, Math.cos(shortestArc(lon, r.lon) * RAD));
    const w = (0.08 + front * front) * Math.max(1, r.count);
    sum += r.lat * w;
    weight += w;
  }
  return weight > 0 ? clamp(sum / weight, -25, 35) : regions[0]!.lat;
}

/** Aggregate visible fleet nodes into precise city/state/country markers sorted by count desc. */
export function buildGlobeMarkers(
  nodes: ReadonlyArray<{
    uuid?: string;
    name?: string;
    region: string;
    tags?: string;
    public_remark?: string;
    online: boolean | null;
  }>,
): GlobeMarker[] {
  const byKey = new Map<string, GlobeMarker>();
  for (let idx = 0; idx < nodes.length; idx += 1) {
    const node = nodes[idx]!;
    const regionCode = getCountryCodeFromRegion(node.region) ?? "";
    const resolved = resolveGlobePlace(regionCode, node.name, node.tags, node.public_remark);
    if (!resolved) continue;
    const isOnline = node.online === true ? 1 : 0;
    const displayName = node.name?.trim() || "";
    const markerNode: GlobeMarkerNode | null = displayName
      ? {
          uuid: node.uuid || `${resolved.key}:${idx}`,
          name: displayName,
          online: node.online,
        }
      : null;

    const existing = byKey.get(resolved.key);
    if (existing) {
      existing.count += 1;
      existing.online += isOnline;
      if (markerNode) existing.nodes.push(markerNode);
    } else {
      byKey.set(resolved.key, {
        key: resolved.key,
        code: resolved.code,
        lat: resolved.lat,
        lon: resolved.lon,
        count: 1,
        online: isOnline,
        nodes: markerNode ? [markerNode] : [],
      });
    }
  }
  const markers = Array.from(byKey.values());
  for (const marker of markers) {
    // Keep online servers listed first while preserving stable dashboard order within each status.
    marker.nodes.sort((a, b) => Number(b.online === true) - Number(a.online === true));
  }
  return markers.sort(
    (left, right) => right.count - left.count || left.key.localeCompare(right.key),
  );
}

/** Convert geographic coordinates (degrees) to a unit 3D vector in Earth frame. */
export function latLonToVec(lat: number, lon: number): readonly [number, number, number] {
  const p = lat * RAD;
  const l = lon * RAD;
  return [Math.cos(p) * Math.sin(l), Math.sin(p), Math.cos(p) * Math.cos(l)];
}

/**
 * Sample an elevated great-circle geodesic arc between two unit vectors on the sphere.
 * Longer intercontinental hops arch smoothly higher above the surface.
 */
function sampleElevatedArc(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  angle: number,
  segments = 28,
): Float32Array {
  const sinTheta = Math.sin(angle);
  const peakAltitude = clamp(0.045 + (angle / Math.PI) * 0.15, 0.055, 0.165);
  const out = new Float32Array((segments + 1) * 3);

  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    let x: number;
    let y: number;
    let z: number;
    if (sinTheta > 1e-5) {
      const wa = Math.sin((1 - t) * angle) / sinTheta;
      const wb = Math.sin(t * angle) / sinTheta;
      x = a[0] * wa + b[0] * wb;
      y = a[1] * wa + b[1] * wb;
      z = a[2] * wa + b[2] * wb;
    } else {
      x = a[0] + (b[0] - a[0]) * t;
      y = a[1] + (b[1] - a[1]) * t;
      z = a[2] + (b[2] - a[2]) * t;
      const inv = 1 / (Math.hypot(x, y, z) || 1);
      x *= inv;
      y *= inv;
      z *= inv;
    }
    const lift = 1 + peakAltitude * Math.sin(Math.PI * t);
    out[i * 3] = x * lift;
    out[i * 3 + 1] = y * lift;
    out[i * 3 + 2] = z * lift;
  }

  return out;
}

const MAX_GLOBE_ARCS = 6;
const MIN_ARC_ANGLE_RAD = 12 * RAD;
const MAX_ARC_ANGLE_RAD = 138 * RAD;

/**
 * Build a deterministic, uncluttered set of inter-region great-circle arcs
 * connecting active online clusters (capped at MAX_GLOBE_ARCS).
 */
export function buildGlobeArcs(markers: readonly GlobeMarker[]): GlobeArc[] {
  const active = markers.filter((m) => m.online > 0).slice(0, 10);
  if (active.length < 2) return [];

  const vecs = active.map((m) => latLonToVec(m.lat, m.lon));
  interface Pair {
    i: number;
    j: number;
    angle: number;
    weight: number;
  }
  const pairs: Pair[] = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = vecs[i]!;
      const b = vecs[j]!;
      const dot = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
      const angle = Math.acos(dot);
      if (angle < MIN_ARC_ANGLE_RAD || angle > MAX_ARC_ANGLE_RAD) continue;
      pairs.push({
        i,
        j,
        angle,
        weight: active[i]!.count + active[j]!.count,
      });
    }
  }
  if (pairs.length === 0) return [];

  const chosen: Pair[] = [];
  const chosenKeys = new Set<string>();
  const degree = new Int32Array(active.length);

  const tryAdd = (pair: Pair): boolean => {
    const key = `${pair.i}:${pair.j}`;
    if (chosenKeys.has(key)) return false;
    if (chosen.length >= MAX_GLOBE_ARCS) return false;
    if (degree[pair.i]! >= 3 || degree[pair.j]! >= 3) return false;
    chosenKeys.add(key);
    chosen.push(pair);
    degree[pair.i]! += 1;
    degree[pair.j]! += 1;
    return true;
  };

  // Pass 1: give each region a clean neighbor link (Kruskal-like shortest first) for visual continuity.
  const byShortest = [...pairs].sort((a, b) => a.angle - b.angle);
  const parent = Array.from({ length: active.length }, (_, idx) => idx);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    return r;
  };
  for (const pair of byShortest) {
    const ri = find(pair.i);
    const rj = find(pair.j);
    if (ri !== rj && tryAdd(pair)) {
      parent[ri] = rj;
    }
  }

  // Pass 2: enrich with high-value intercontinental backbone arcs (45°–125°).
  const byBackbone = [...pairs]
    .filter((p) => p.angle >= 45 * RAD && p.angle <= 125 * RAD)
    .sort((a, b) => b.weight - a.weight || a.angle - b.angle);
  for (const pair of byBackbone) {
    if (chosen.length >= MAX_GLOBE_ARCS) break;
    tryAdd(pair);
  }

  return chosen.map((pair) => {
    const from = active[pair.i]!;
    const to = active[pair.j]!;
    return {
      id: `${from.key}-${to.key}`,
      from,
      to,
      angle: pair.angle,
      points: sampleElevatedArc(vecs[pair.i]!, vecs[pair.j]!, pair.angle),
    };
  });
}
