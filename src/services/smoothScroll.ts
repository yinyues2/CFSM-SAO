import Lenis from "lenis";

let activeLenis: Lenis | null = null;

/** Smooth easeInOutQuart curve for programmatic scroll jumps. */
export function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

export function setActiveLenis(instance: Lenis | null): void {
  activeLenis = instance;
}

export function getActiveLenis(): Lenis | null {
  return activeLenis;
}

/**
 * Smoothly scroll a target element toward the viewport center.
 * Uses the active Lenis smooth-scroll instance when mounted,
 * falling back cleanly to native `scrollIntoView` on touch devices or reduced-motion mode.
 */
export function smoothScrollToElement(el: HTMLElement): void {
  if (activeLenis) {
    const offset = -Math.max(72, Math.round((window.innerHeight - el.offsetHeight) / 2));
    activeLenis.scrollTo(el, {
      offset,
      duration: 0.85,
      easing: easeInOutQuart,
    });
    return;
  }
  el.scrollIntoView({ behavior: "smooth", block: "center" });
}
