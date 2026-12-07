// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as wsStore from "@/services/wsStore";
import {
  BackgroundGlobe,
  GLOBE_ELEVATE_IDLE_MS,
  GLOBE_GLOW_HOLD_MS,
  GLOBE_RESTORE_FADE_MS,
} from "../BackgroundGlobe";

function createMockCanvasContext() {
  const grad = { addColorStop: vi.fn() };
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    createRadialGradient: vi.fn(() => grad),
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
  };
}

describe("BackgroundGlobe animation lifecycle, dual-layer elevation, glow boost & touch interaction", () => {
  let container: HTMLDivElement;
  let rafQueue: Array<FrameRequestCallback>;
  let resizeCallback: ResizeObserverCallback | null;
  let mockCtx: ReturnType<typeof createMockCanvasContext>;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    rafQueue = [];
    resizeCallback = null;
    mockCtx = createMockCanvasContext();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    });

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => mockCtx as unknown as CanvasRenderingContext2D,
    );

    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    // Simulate Windows SPI_GETCLIENTAREAANIMATION=False / mobile Reduce Motion
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    queryClient.clear();
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setupMobileCanvas(canvas: HTMLCanvasElement) {
    Object.defineProperty(canvas, "clientWidth", { configurable: true, value: 520 });
    Object.defineProperty(canvas, "clientHeight", { configurable: true, value: 390 });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 100,
      width: 520,
      height: 390,
      right: 520,
      bottom: 490,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
    });
  }

  function dispatchPointer(
    target: EventTarget,
    type: string,
    props: { pointerId: number; pointerType: string; clientX: number; clientY: number; button?: number },
  ) {
    const ev = new Event(type, { bubbles: true }) as PointerEvent;
    Object.defineProperties(ev, {
      pointerId: { value: props.pointerId },
      pointerType: { value: props.pointerType },
      clientX: { value: props.clientX },
      clientY: { value: props.clientY },
      button: { value: props.button ?? 0 },
    });
    target.dispatchEvent(ev);
  }

  it("recovers from zero initial canvas layout and keeps animating even under prefers-reduced-motion", () => {
    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers={false} />
        </QueryClientProvider>,
      );
    });

    const canvas = container.querySelector(".sao-bg-globe-stage canvas") as HTMLCanvasElement;
    expect(canvas).toBeTruthy();
    expect(rafQueue).toHaveLength(0);

    setupMobileCanvas(canvas);
    expect(rafQueue.length).toBeGreaterThan(0);

    const nextFrame = rafQueue.shift()!;
    act(() => {
      nextFrame(performance.now() + 16.67);
    });
    expect(rafQueue.length).toBeGreaterThan(0);

    act(() => {
      root.unmount();
    });
  });

  it("prevents browser touch pan only on horizontal globe drag and yields on vertical scroll", () => {
    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers={false} />
        </QueryClientProvider>,
      );
    });

    const canvas = container.querySelector(".sao-bg-globe-stage canvas") as HTMLCanvasElement;
    setupMobileCanvas(canvas);

    // Globe center is gx = 0 + 520 - 195 = 325, gy = 100 + 195 = 295.
    const heroSubtitle = document.createElement("p");
    heroSubtitle.className = "mao-hero-subtitle";
    container.appendChild(heroSubtitle);

    dispatchPointer(heroSubtitle, "pointerdown", {
      pointerId: 1,
      pointerType: "touch",
      clientX: 320,
      clientY: 290,
    });

    const tMoveH = new Event("touchmove", { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(tMoveH, "touches", {
      value: [{ clientX: 290, clientY: 292 }],
    });
    window.dispatchEvent(tMoveH);
    expect(tMoveH.defaultPrevented).toBe(true);
    expect(document.documentElement.classList.contains("is-globe-dragging")).toBe(true);

    window.dispatchEvent(new Event("touchend"));
    expect(document.documentElement.classList.contains("is-globe-dragging")).toBe(false);

    // Vertical touch swipe must NOT call preventDefault so native page scrolling wins.
    dispatchPointer(heroSubtitle, "pointerdown", {
      pointerId: 2,
      pointerType: "touch",
      clientX: 320,
      clientY: 290,
    });

    const tMoveV = new Event("touchmove", { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(tMoveV, "touches", {
      value: [{ clientX: 322, clientY: 250 }],
    });
    window.dispatchEvent(tMoveV);
    expect(tMoveV.defaultPrevented).toBe(false);
    expect(document.documentElement.classList.contains("is-globe-dragging")).toBe(false);

    act(() => {
      root.unmount();
    });
  });

  it("crossfades top mirror overlay without moving background stage, holds 2s glow, and fades out after 5s idle", () => {
    vi.useFakeTimers();

    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers={false} />
        </QueryClientProvider>,
      );
    });

    const stage = container.querySelector(".sao-bg-globe-stage") as HTMLDivElement;
    const overlay = container.querySelector(".sao-bg-globe-overlay") as HTMLDivElement;
    const canvas = container.querySelector(".sao-bg-globe-stage canvas") as HTMLCanvasElement;
    setupMobileCanvas(canvas);

    const openArea = document.createElement("div");
    container.appendChild(openArea);

    // Simple click without horizontal drag must NOT elevate or boost glow.
    dispatchPointer(openArea, "pointerdown", { pointerId: 10, pointerType: "mouse", clientX: 325, clientY: 295 });
    dispatchPointer(window, "pointerup", { pointerId: 10, pointerType: "mouse", clientX: 325, clientY: 295 });
    expect(overlay.classList.contains("is-elevated")).toBe(false);
    expect(stage.classList.contains("is-glow-boosted")).toBe(false);

    // Horizontal drag fades in the top overlay while keeping background stage untouched.
    dispatchPointer(openArea, "pointerdown", { pointerId: 11, pointerType: "mouse", clientX: 325, clientY: 295 });
    dispatchPointer(window, "pointermove", { pointerId: 11, pointerType: "mouse", clientX: 290, clientY: 295 });
    expect(overlay.classList.contains("is-elevated")).toBe(true);
    expect(overlay.classList.contains("is-glow-boosted")).toBe(true);
    expect(stage.classList.contains("is-elevated")).toBe(false);
    expect(document.documentElement.classList.contains("is-globe-elevated")).toBe(true);

    // Release starts 2s glow hold and 5s idle elevation timer.
    dispatchPointer(window, "pointerup", { pointerId: 11, pointerType: "mouse", clientX: 290, clientY: 295 });

    act(() => {
      vi.advanceTimersByTime(GLOBE_GLOW_HOLD_MS - 100);
    });
    expect(overlay.classList.contains("is-glow-boosted")).toBe(true);
    expect(overlay.classList.contains("is-elevated")).toBe(true);

    // At 2s after release, strong glow recovers while overlay stays elevated.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(overlay.classList.contains("is-glow-boosted")).toBe(false);
    expect(overlay.classList.contains("is-elevated")).toBe(true);

    // Re-dragging at 3.5s (even over a server card!) resets the 5s countdown and re-ignites 2s glow.
    const card = document.createElement("div");
    card.className = "server-card";
    container.appendChild(card);

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    dispatchPointer(card, "pointerdown", { pointerId: 12, pointerType: "mouse", clientX: 325, clientY: 295 });
    dispatchPointer(window, "pointermove", { pointerId: 12, pointerType: "mouse", clientX: 360, clientY: 295 });
    expect(overlay.classList.contains("is-elevated")).toBe(true);
    expect(overlay.classList.contains("is-glow-boosted")).toBe(true);
    dispatchPointer(window, "pointerup", { pointerId: 12, pointerType: "mouse", clientX: 360, clientY: 295 });

    // After 4.9s idle, still elevated and not restoring yet.
    act(() => {
      vi.advanceTimersByTime(GLOBE_ELEVATE_IDLE_MS - 100);
    });
    expect(overlay.classList.contains("is-glow-boosted")).toBe(false);
    expect(overlay.classList.contains("is-elevated")).toBe(true);
    expect(overlay.classList.contains("is-restoring")).toBe(false);

    // At 5.0s idle, overlay smoothly fades 1 -> 0 while background stage remains visible underneath.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(overlay.classList.contains("is-elevated")).toBe(false);
    expect(overlay.classList.contains("is-restoring")).toBe(true);
    expect(document.documentElement.classList.contains("is-globe-elevated")).toBe(false);

    // After fade-out completes, restoring class clears cleanly and overlay backing store is released.
    const overlayCanvas = container.querySelector(
      ".sao-bg-globe-overlay canvas",
    ) as HTMLCanvasElement;
    act(() => {
      vi.advanceTimersByTime(GLOBE_RESTORE_FADE_MS);
    });
    expect(overlay.classList.contains("is-elevated")).toBe(false);
    expect(overlay.classList.contains("is-restoring")).toBe(false);
    expect(overlayCanvas.width).toBe(0);
    expect(overlayCanvas.height).toBe(0);

    act(() => {
      root.unmount();
    });
  });

  it("paces ambient cruise without double-sleeping on high-refresh displays and promotes instantly on drag", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers={false} />
        </QueryClientProvider>,
      );
    });

    const canvas = container.querySelector(".sao-bg-globe-stage canvas") as HTMLCanvasElement;
    setupMobileCanvas(canvas);

    // Exhaust the 2 warmup frames so ambient cruise enters timer-gated ~30fps mode.
    const t0 = performance.now();
    const f1 = rafQueue.shift()!;
    act(() => f1(t0 + 35));
    const f2 = rafQueue.shift()!;
    act(() => f2(t0 + 70));
    expect(rafQueue).toHaveLength(0);

    // Advance timer to wake the ambient timer (~27ms) -> queues a single rAF.
    act(() => {
      vi.advanceTimersByTime(28);
    });
    expect(rafQueue).toHaveLength(1);

    // Simulate a 240Hz VSync arriving slightly early (29ms < 31.5ms): remaining = 2.5ms <= 6ms,
    // so it must immediately schedule the next rAF rather than sleeping another ~27ms.
    const earlyFrame = rafQueue.shift()!;
    act(() => earlyFrame(t0 + 99));
    expect(rafQueue).toHaveLength(1);

    // Next VSync crosses the 31.5ms threshold and draws, then enters ambient sleep again.
    const onTimeFrame = rafQueue.shift()!;
    act(() => onTimeFrame(t0 + 103.5));
    expect(rafQueue).toHaveLength(0);

    // Starting a horizontal drag during ambient sleep must immediately promote to native-Hz rAF.
    const openArea = document.createElement("div");
    container.appendChild(openArea);
    dispatchPointer(openArea, "pointerdown", {
      pointerId: 21,
      pointerType: "mouse",
      clientX: 325,
      clientY: 295,
    });
    dispatchPointer(window, "pointermove", {
      pointerId: 21,
      pointerType: "mouse",
      clientX: 295,
      clientY: 295,
    });
    expect(rafQueue).toHaveLength(1);

    dispatchPointer(window, "pointerup", {
      pointerId: 21,
      pointerType: "mouse",
      clientX: 295,
      clientY: 295,
    });

    act(() => {
      root.unmount();
    });
  });

  it("subscribes only to online-status & meta slices instead of 1Hz home metric summaries", () => {
    const homeSubSpy = vi.spyOn(wsStore, "subscribeHomeNodeSummaries");
    const onlineSubSpy = vi.spyOn(wsStore, "subscribeNodeOnlineSummaries");
    const allNodesSubSpy = vi.spyOn(wsStore, "subscribeAllNodes");

    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers />
        </QueryClientProvider>,
      );
    });

    expect(homeSubSpy).not.toHaveBeenCalled();
    expect(onlineSubSpy).toHaveBeenCalledTimes(1);
    expect(allNodesSubSpy).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });
});
