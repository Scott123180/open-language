const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/** True when the learner's system asks for less motion (012 FR-072). */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION).matches
}

/** How code should scroll: smoothly, or at once with reduced motion. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}
