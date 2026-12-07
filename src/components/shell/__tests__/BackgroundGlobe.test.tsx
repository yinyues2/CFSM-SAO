// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BackgroundGlobe } from "../BackgroundGlobe";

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

describe("BackgroundGlobe animation lifecycle & touch interaction", () => {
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
    queryClient.clear();
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("recovers from zero initial canvas layout and keeps animating even under prefers-reduced-motion", () => {
    const root = createRoot(container);
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <BackgroundGlobe showMarkers={false} />
        </QueryClientProvider>,
      );
    });

    const canvas = container.querySelector("canvas")!;
    expect(canvas).toBeTruthy();

    // Initially clientWidth/clientHeight are 0 in jsdom, so loop has not started yet.
    expect(rafQueue).toHaveLength(0);

    // Simulate stylesheet finishing layout and ResizeObserver reporting real mobile size.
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

    // ResizeObserver MUST start the rAF loop even though prefers-reduced-motion matches!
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

    const canvas = container.querySelector("canvas")!;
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

    // Globe center is gx = 0 + 520 - 195 = 325, gy = 100 + 195 = 295.
    const heroSubtitle = document.createElement("p");
    heroSubtitle.className = "mao-hero-subtitle";
    container.appendChild(heroSubtitle);

    // 1. Horizontal touch swipe over hero subtitle should lock into horizontal drag and call preventDefault.
    const pDownH = new Event("pointerdown", { bubbles: true }) as PointerEvent;
    Object.defineProperties(pDownH, {
      pointerId: { value: 1 },
      pointerType: { value: "touch" },
      clientX: { value: 320 },
      clientY: { value: 290 },
      button: { value: 0 },
    });
    heroSubtitle.dispatchEvent(pDownH);

    const tMoveH = new Event("touchmove", { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(tMoveH, "touches", {
      value: [{ clientX: 290, clientY: 292 }],
    });
    window.dispatchEvent(tMoveH);
    expect(tMoveH.defaultPrevented).toBe(true);
    expect(document.documentElement.classList.contains("is-globe-dragging")).toBe(true);

    window.dispatchEvent(new Event("touchend"));
    expect(document.documentElement.classList.contains("is-globe-dragging")).toBe(false);

    // 2. Vertical touch swipe must NOT call preventDefault so native page scrolling wins.
    const pDownV = new Event("pointerdown", { bubbles: true }) as PointerEvent;
    Object.defineProperties(pDownV, {
      pointerId: { value: 2 },
      pointerType: { value: "touch" },
      clientX: { value: 320 },
      clientY: { value: 290 },
      button: { value: 0 },
    });
    heroSubtitle.dispatchEvent(pDownV);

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
});
