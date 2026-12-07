import { useEffect } from "react";
import Lenis from "lenis";
import { getActiveLenis, setActiveLenis } from "@/services/smoothScroll";

/**
 * Enables silky damped vertical wheel scrolling via Lenis.
 * - Stays active across desktop browsers, hybrid touch laptops, and Windows performance presets
 *   (`respectReducedMotion: false`) so wheel smoothing never silently disables itself.
 * - Uses Lenis's built-in on-demand `autoRaf: true`, which automatically sleeps at 0 rAF/s when
 *   idle and wakes immediately on wheel / programmatic scrollTo without burning idle frames.
 * - Keeps native 60/120Hz OS touch momentum scrolling on mobile (`syncTouch: false`) while
 *   preserving smooth programmatic jumps (e.g. heatmap -> server card).
 * - Preserves native scrolling inside nested scrollable popovers/modals/tables (`allowNestedScroll`).
 */
export function useSmoothScroll(routeKey?: string): void {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (typeof ResizeObserver === "undefined") return;

    const lenis = new Lenis({
      orientation: "vertical",
      gestureOrientation: "vertical",
      lerp: 0.06,
      smoothWheel: true,
      wheelMultiplier: 1.25,
      syncTouch: false,
      autoResize: true,
      allowNestedScroll: true,
      autoRaf: true,
      respectReducedMotion: false,
      prevent: (node) =>
        node.matches?.("select, textarea, .uplot, [data-lenis-prevent]") === true,
    });
    setActiveLenis(lenis);

    return () => {
      lenis.destroy();
      setActiveLenis(null);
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
