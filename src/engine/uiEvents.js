import { SOUND_MAP } from '../constants/sounds';

export const UI_EVENT_NAMES = Object.freeze([
  'tier_up',
  'wire_connected',
  'alert',
  'level_passed',
  'test_started',
  'unlock'
]);

const listeners = new Set();
let soundEnabled = false; // Muted by default

export function isSoundEnabled() {
  return soundEnabled;
}

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
  return soundEnabled;
}

export function subscribeUiEvent(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Emits a named UI event on the shared event bus and optionally plays the
 * configured file path from SOUND_MAP when sound is unmuted.
 */
export function emitUiEvent(name, detail = {}) {
  const payload = {
    name,
    detail,
    ts: Date.now()
  };

  listeners.forEach(fn => {
    try {
      fn(payload);
    } catch {}
  });

  if (!soundEnabled) return payload;
  const path = SOUND_MAP[name];
  if (typeof path === 'string' && path.trim().length > 0 && typeof Audio !== 'undefined') {
    try {
      const audio = new Audio(path);
      audio.volume = 0.35;
      audio.play().catch(() => {});
    } catch {}
  }
  return payload;
}
