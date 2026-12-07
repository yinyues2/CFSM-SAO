// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";

const lenisMocks = vi.hoisted(() => {
  const instances: Array<{
    options: Record<string, unknown>;
    raf: ReturnType<typeof vi.fn>;
    resize: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }> = [];

  class MockLenis {
    options: Record<string, unknown>;
    raf = vi.fn();
    resize = vi.fn();
    destroy = vi.fn();
    constructor(options: Record<string, unknown>) {
      this.options = options;
      instances.push(this);
    }
  }

  return { instances, MockLenis };
});

vi.mock("lenis", () => ({
  default: lenisMocks.MockLenis,
}));

import { useSmoothScroll } from "@/hooks/useSmoothScroll";
import { getActiveLenis } from "@/services/smoothScroll";

function SmoothScrollHost({ routeKey }: { routeKey?: string }) {
  useSmoothScroll(routeKey);
  return null;
}

describe("useSmoothScroll", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    lenisMocks.instances.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "",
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
    container.remove();
    vi.unstubAllGlobals();
  });

  it("mounts Lenis with respectReducedMotion=false even when reduced-motion and coarse-pointer match", () => {
    const root = createRoot(container);
    act(() => {
      root.render(<SmoothScrollHost routeKey="/" />);
    });

    expect(lenisMocks.instances).toHaveLength(1);
    const inst = lenisMocks.instances[0]!;
    expect(inst.options.smoothWheel).toBe(true);
    expect(inst.options.syncTouch).toBe(false);
    expect(inst.options.autoRaf).toBe(true);
    expect(inst.options.respectReducedMotion).toBe(false);
    expect(inst.options.lerp).toBe(0.06);
    expect(inst.options.wheelMultiplier).toBe(1.25);
    expect(getActiveLenis()).toBe(inst);

    act(() => {
      root.unmount();
    });
    expect(inst.destroy).toHaveBeenCalledTimes(1);
    expect(getActiveLenis()).toBeNull();
  });
});
