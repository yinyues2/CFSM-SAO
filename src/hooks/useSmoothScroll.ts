import { useEffect } from "react";
import Lenis from "lenis";
import { getActiveLenis, setActiveLenis } from "@/services/smoothScroll";

/**
 * Enables silky damped vertical wheel scrolling via Lenis (matching domain.asrootu.si physics).
 * - Automatically bypassed on coarse-pointer touch devices (native momentum scroll stays pure)
 *   and under `prefers-reduced-motion: reduce`.
 * - Preserves native scrolling inside nested scrollable popovers/modals/tables (`allowNestedScroll`).
 * - Pauses its rAF loop while the browser tab is hidden.
 */
export function useSmoothScroll(routeKey?: string): void {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (typeof window.matchMedia !== "function" || typeof ResizeObserver === "undefined") return;

    const touchQuery = window.matchMedia("(hover: none), (pointer: coarse)");
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    let lenis: Lenis | null = null;
    let raf = 0;

    const stopRaf = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const tick = (time: number) => {
      raf = 0;
      if (!lenis || document.visibilityState === "hidden") return;
      lenis.raf(time);
      raf = requestAnimationFrame(tick);
    };

    const startRaf = () => {
      if (!lenis || raf || document.visibilityState === "hidden") return;
      raf = requestAnimationFrame(tick);
    };

    const teardown = () => {
      stopRaf();
      if (lenis) {
        lenis.destroy();
        lenis = null;
      }
      setActiveLenis(null);
    };

    const setup = () => {
      if (touchQuery.matches || reducedQuery.matches) {
        teardown();
        return;
      }
      if (lenis) return;

      lenis = new Lenis({
        orientation: "vertical",
        gestureOrientation: "vertical",
        lerp: 0.06,
        smoothWheel: true,
        wheelMultiplier: 1.25,
        syncTouch: false,
        autoResize: true,
        allowNestedScroll: true,
        autoRaf: false,
        prevent: (node) =>
          node.matches?.("select, textarea, .uplot, [data-lenis-prevent]") === true,
      });
      setActiveLenis(lenis);
      startRaf();
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopRaf();
      } else {
        startRaf();
      }
    };

    const onMediaChange = () => setup();

    setup();
    document.addEventListener("visibilitychange", onVisibility);
    touchQuery.addEventListener?.("change", onMediaChange);
    reducedQuery.addEventListener?.("change", onMediaChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      touchQuery.removeEventListener?.("change", onMediaChange);
      reducedQuery.removeEventListener?.("change", onMediaChange);
      teardown();
    };
  }, []);

  // Re-measure scrollable height cleanly after route transitions without firing global resize.
  useEffect(() => {
    if (!routeKey) return;
    const raf = requestAnimationFrame(() => {
      getActiveLenis()?.resize();
    });
    return () => cancelAnimationFrame(raf);
  }, [routeKey]);
}
