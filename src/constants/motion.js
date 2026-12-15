import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  ANIMATION_MODES,
  getMotionDurationMs,
  getExitDurationMs,
  normalizeAnimationMode
} from './motionTokens';

export {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  ANIMATION_MODES,
  getMotionDurationMs,
  getExitDurationMs,
  normalizeAnimationMode
};

/**
 * Shared transform + opacity animation presets aligned with motionTokens.
 * Exit transitions are strictly shorter than entrances and drop to 0ms in Off mode.
 */
export const MOTION_PRESETS = Object.freeze({
  card: {
    enterToken: 'medium',
    enterTransform: 'scale(1)',
    initialTransform: 'scale(0.96)',
    exitTransform: 'scale(0.95)',
    easing: MOTION_EASINGS.productive
  },
  panelRight: {
    enterToken: 'medium',
    enterTransform: 'translateX(0)',
    initialTransform: 'translateX(18px)',
    exitTransform: 'translateX(18px)',
    easing: MOTION_EASINGS.productive
  },
  flyoutLeft: {
    enterToken: 'short',
    enterTransform: 'translateX(0)',
    initialTransform: 'translateX(-8px)',
    exitTransform: 'translateX(-8px)',
    easing: MOTION_EASINGS.productive
  },
  dockDrawer: {
    enterToken: 'medium',
    enterTransform: 'translateY(0)',
    initialTransform: 'translateY(10px)',
    exitTransform: 'translateY(10px)',
    easing: MOTION_EASINGS.productive
  },
  popover: {
    enterToken: 'short',
    enterTransform: 'translateY(0)',
    initialTransform: 'translateY(-6px)',
    exitTransform: 'translateY(-4px)',
    easing: MOTION_EASINGS.productive
  },
  toolbar: {
    enterToken: 'short',
    enterTransform: 'translate(-50%, 0)',
    initialTransform: 'translate(-50%, 4px)',
    exitTransform: 'translate(-50%, 4px)',
    easing: MOTION_EASINGS.productive
  },
  modal: {
    enterToken: 'medium',
    enterTransform: 'translateY(0) scale(1)',
    initialTransform: 'translateY(6px) scale(0.97)',
    exitTransform: 'translateY(4px) scale(0.98)',
    easing: MOTION_EASINGS.productive
  },
  tabFade: {
    enterToken: 'short',
    enterTransform: 'none',
    initialTransform: 'none',
    exitTransform: 'none',
    easing: MOTION_EASINGS.productive
  }
});

export function getPresetDurations(presetName = 'popover', animationMode = ANIMATION_MODES.FULL) {
  const mode = normalizeAnimationMode(animationMode);
  const preset = MOTION_PRESETS[presetName] || MOTION_PRESETS.popover;
  const rawEnter = getMotionDurationMs(preset.enterToken, mode);
  // Calm preserves essential state transitions but trims extra travel subtly
  const enterMs = mode === ANIMATION_MODES.CALM ? Math.min(rawEnter, 160) : rawEnter;
  const exitMs = mode === ANIMATION_MODES.OFF ? 0 : Math.max(40, Math.min(enterMs - 40, getExitDurationMs(rawEnter, mode)));
  return { enterMs, exitMs: mode === ANIMATION_MODES.OFF ? 0 : exitMs };
}

export function getPresenceTransitionStyle(
  presetName = 'popover',
  phase = 'entered',
  animationMode = ANIMATION_MODES.FULL
) {
  const mode = normalizeAnimationMode(animationMode);
  const preset = MOTION_PRESETS[presetName] || MOTION_PRESETS.popover;
  const { enterMs, exitMs } = getPresetDurations(presetName, mode);

  if (mode === ANIMATION_MODES.OFF) {
    return {
      opacity: phase === 'exit' ? 0 : 1,
      transform: preset.enterTransform,
      transition: 'none'
    };
  }

  const dur = phase === 'exit' ? exitMs : enterMs;
  const transform =
    phase === 'enter'
      ? preset.initialTransform
      : phase === 'exit'
      ? preset.exitTransform
      : preset.enterTransform;

  return {
    opacity: phase === 'entered' ? 1 : 0,
    transform,
    transition: `opacity ${dur}ms ${preset.easing}, transform ${dur}ms ${preset.easing}`
  };
}
