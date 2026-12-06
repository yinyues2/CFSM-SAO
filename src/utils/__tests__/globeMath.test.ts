import { describe, expect, it } from "vitest";
import {
  buildGlobeArcs,
  buildGlobeMarkers,
  cruiseLat,
  nearestRegion,
  regionsOf,
  shortestArc,
  springStep,
  wrapLon,
} from "@/utils/globeMath";
import { resolveGlobePlace } from "@/utils/globePlaces";

describe("globeMath geometry and fleet clustering", () => {
  it("wraps longitudes strictly into [-180, 180) and guards non-finite inputs", () => {
    expect(wrapLon(0)).toBe(0);
    expect(wrapLon(-180)).toBe(-180);
    expect(wrapLon(180)).toBe(-180);
    expect(wrapLon(540)).toBe(-180);
    expect(wrapLon(-181)).toBe(179);
    expect(wrapLon(181)).toBe(-179);
    expect(wrapLon(Number.NaN)).toBe(0);
  });

  it("computes signed shortest angular arc including across antimeridian", () => {
    expect(shortestArc(170, -170)).toBe(20);
    expect(shortestArc(-170, 170)).toBe(-20);
    expect(shortestArc(-90, 170)).toBe(-100);
    expect(shortestArc(10, 90)).toBe(80);
  });

  it("advances critically damped spring frame-rate independently without overshoot", () => {
    const integrate = (steps: number, totalTime: number) => {
      let state = { value: 170, velocity: -8 };
      const dt = totalTime / steps;
      for (let i = 0; i < steps; i += 1) {
        state = springStep(state.value, state.velocity, -170, 4.2, dt, true);
      }
      return state;
    };
    const s60 = integrate(60, 0.75);
    const s120 = integrate(120, 0.75);
    expect(Math.abs(shortestArc(s60.value, s120.value))).toBeLessThan(1e-9);
    expect(Math.abs(s60.velocity - s120.velocity)).toBeLessThan(1e-9);

    let ease = { value: 0, velocity: 0 };
    for (let i = 0; i < 300; i += 1) {
      ease = springStep(ease.value, ease.velocity, 45, 4, 1 / 60, false);
      expect(ease.value).toBeLessThanOrEqual(45 + 1e-9);
    }
    expect(Math.abs(ease.value - 45)).toBeLessThan(1e-3);
  });

  it("clusters regions across antimeridian and orders eastward from largest cluster", () => {
    expect(regionsOf([])).toEqual([]);

    const dateline = regionsOf([
      { lon: 176, lat: 10, count: 2 },
      { lon: -176, lat: 10, count: 2 },
    ]);
    expect(dateline).toHaveLength(1);
    expect(Math.abs(dateline[0]!.lon)).toBeCloseTo(180, 9);

    const fleet = regionsOf([
      { lon: 10, lat: 50, count: 4 },
      { lon: 115, lat: 35, count: 10 },
      { lon: -95, lat: 38, count: 6 },
      { lon: 150, lat: -30, count: 2 },
    ]);
    expect(fleet).toHaveLength(3);
    expect(fleet[0]!.count).toBe(12);
    expect(nearestRegion(fleet, -100)).toBe(1);
    expect(nearestRegion(fleet, 15)).toBe(2);
    expect(nearestRegion(fleet, -175)).toBe(0);
  });

  it("computes smooth cruiseLat across antimeridian", () => {
    expect(cruiseLat([], 0)).toBe(20);
    expect(cruiseLat([{ lon: 100, lat: 28, count: 5 }], -60)).toBe(28);
    const northSouth = [
      { lon: 0, lat: 35, count: 6 },
      { lon: 180, lat: -25, count: 6 },
    ];
    expect(cruiseLat(northSouth, 0)).toBeGreaterThan(25);
    expect(cruiseLat(northSouth, 180)).toBeLessThan(-15);
    expect(Math.abs(cruiseLat(northSouth, 179.9) - cruiseLat(northSouth, -179.9))).toBeLessThan(0.01);
  });

  it("aggregates visible fleet nodes into globe markers and ignores unknown regions", () => {
    const markers = buildGlobeMarkers([
      { region: "🇯🇵", online: true },
      { region: "JP", online: false },
      { region: "US", online: true },
      { region: "美国", online: true },
      { region: "US", online: true },
      { region: "unknown-mars", online: true },
      { region: "", online: true },
    ]);
    expect(markers).toHaveLength(2);
    expect(markers[0]).toMatchObject({ code: "US", count: 3, online: 3 });
    expect(markers[1]).toMatchObject({ code: "JP", count: 2, online: 1 });
  });

  it("builds deterministic elevated geodesic arcs for online clusters within limits", () => {
    const markers = buildGlobeMarkers([
      { region: "US", online: true },
      { region: "US", online: true },
      { region: "JP", online: true },
      { region: "CN", online: true },
      { region: "DE", online: true },
      { region: "ES", online: true },
      { region: "KR", online: false },
    ]);
    const arcs = buildGlobeArcs(markers);
    expect(arcs.length).toBeGreaterThanOrEqual(4);
    expect(arcs.length).toBeLessThanOrEqual(6);
    for (const arc of arcs) {
      // Excluded offline KR
      expect(arc.from.code).not.toBe("KR");
      expect(arc.to.code).not.toBe("KR");
      // Midpoint is elevated above unit sphere (r > 1.04)
      const midIdx = Math.floor(arc.points.length / 6) * 3;
      const midRadius = Math.hypot(
        arc.points[midIdx]!,
        arc.points[midIdx + 1]!,
        arc.points[midIdx + 2]!,
      );
      expect(midRadius).toBeGreaterThan(1.04);
    }
  });

  it("resolves city, state, custom geo tags, and preserves exact card server names", () => {
    const gz = resolveGlobePlace("CN", "Aliyun - Guangzhou");
    expect(gz).toMatchObject({ key: "CN:guangzhou", code: "CN", precision: "city" });
    expect(gz!.lat).toBeCloseTo(23.13, 1);

    const la = resolveGlobePlace("US", "Los Angeles, California CN2");
    expect(la).toMatchObject({ key: "US:los-angeles", code: "US", precision: "city" });

    const ca = resolveGlobePlace("US", "California AT&T");
    expect(ca).toMatchObject({ key: "US:california", code: "US", precision: "state" });

    const es = resolveGlobePlace("ES", "Spain RYZEN");
    expect(es).toMatchObject({ key: "ES", code: "ES", precision: "country" });

    // Country consistency guard prevents cross-country city hijacking
    const guard = resolveGlobePlace("US", "Tokyo-style Proxy");
    expect(guard).toMatchObject({ key: "US", code: "US", precision: "country" });

    // Explicit geo:lat,lon override takes precedence
    const custom = resolveGlobePlace("US", "California AT&T", "home,geo:33.68,-117.83");
    expect(custom).toMatchObject({ precision: "custom", lat: 33.68, lon: -117.83 });

    const markers = buildGlobeMarkers([
      { uuid: "1", name: "Aliyun - Guangzhou", region: "CN", online: false },
      { uuid: "2", name: "Tencent - Guangzhou", region: "CN", online: true },
      { uuid: "3", name: "Los Angeles TRI", region: "US", online: true },
      { uuid: "4", name: "California AT&T", region: "US", online: true },
      { uuid: "5", name: "Tokyo Gen 2", region: "JP", online: true },
    ]);
    expect(markers).toHaveLength(4);
    const gzMarker = markers.find((m) => m.key === "CN:guangzhou");
    expect(gzMarker?.nodes.map((n) => n.name)).toEqual([
      "Tencent - Guangzhou",
      "Aliyun - Guangzhou",
    ]);
  });
});
