/**
 * Single JS Motion Token Source — synchronized with `src/styles/tokens.css`.
 * Two easing families:
 *  - productive: everyday UI transitions (hover, drag settle, bars, drawers)
 *  - expressive: strictly tier-up, level passed, and critical alerts (zero bounce)
 */

export const MOTION_DURATIONS = Object.freeze({
  fast: 70,
  quick: 110,
  short: 150,
  medium: 240,
  long: 400,
  xlong: 700
});

export const MOTION_EASINGS = Object.freeze({
  productive: 'cubic-bezier(0.2, 0, 0.38, 0.9)',
  expressive: 'cubic-bezier(0.22, 1, 0.36, 1)'
});

export const ANIMATION_MODES = Object.freeze({
  FULL: 'full',
  CALM: 'calm',
  OFF: 'off'
});

export const PARTICLE_CAP_BY_MODE = Object.freeze({
  full: 180,
  calm: 72,
  off: 0
});

export function normalizeAnimationMode(mode) {
  if (mode === ANIMATION_MODES.OFF) return ANIMATION_MODES.OFF;
  if (mode === ANIMATION_MODES.CALM) return ANIMATION_MODES.CALM;
  return ANIMATION_MODES.FULL;
}

export function getDefaultAnimationMode(prefersReducedMotion = false) {
  return prefersReducedMotion ? ANIMATION_MODES.CALM : ANIMATION_MODES.FULL;
}

export function getMotionDurationMs(token = 'medium', animationMode = ANIMATION_MODES.FULL) {
  if (animationMode === ANIMATION_MODES.OFF) return 0;
  return MOTION_DURATIONS[token] ?? MOTION_DURATIONS.medium;
}

/**
 * Ensures exit transitions are consistently 50–100ms shorter than entrances.
 */
export function getExitDurationMs(enterMs = MOTION_DURATIONS.medium, animationMode = ANIMATION_MODES.FULL) {
  if (animationMode === ANIMATION_MODES.OFF) return 0;
  return Math.max(0, enterMs - 80);
}
