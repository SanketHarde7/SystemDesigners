import React, { useState, useEffect, useRef } from 'react';
import { ANIMATION_MODES, getPresetDurations, getPresenceTransitionStyle } from '../../constants/motion';

/**
 * Interruptible presence hook keeping an unmounting element mounted until its exit transition completes.
 * Drops exit wait to 0ms when Animation Mode is Off.
 */
export function usePresence(isOpen, presetName = 'popover', animationMode = ANIMATION_MODES.FULL) {
  const { exitMs } = getPresetDurations(presetName, animationMode);
  const [mounted, setMounted] = useState(Boolean(isOpen));
  const [phase, setPhase] = useState(isOpen ? 'entered' : 'exit');
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isOpen) {
      if (!mounted) {
        setMounted(true);
        if (animationMode === ANIMATION_MODES.OFF || exitMs === 0) {
          setPhase('entered');
        } else {
          setPhase('enter');
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setPhase('entered'));
          } else {
            setPhase('entered');
          }
        }
      } else {
        setPhase('entered');
      }
      return undefined;
    }

    if (!mounted) return undefined;

    if (animationMode === ANIMATION_MODES.OFF || exitMs <= 0) {
      setMounted(false);
      setPhase('exit');
      return undefined;
    }

    setPhase('exit');
    timerRef.current = setTimeout(() => {
      setMounted(false);
      timerRef.current = null;
    }, exitMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isOpen, exitMs, animationMode, mounted]);

  return {
    mounted,
    phase,
    isExiting: mounted && phase === 'exit',
    style: getPresenceTransitionStyle(presetName, phase, animationMode)
  };
}

/**
 * Tracks a list of keyed elements (e.g., canvas cards or wires) so removed items stay rendered
 * with `isExiting: true` for `exitMs` before cleanly unmounting (interruptible if restored/undone).
 */
export function useListPresence(items = [], getKey, exitMs = 160, animationMode = ANIMATION_MODES.FULL) {
  const [entries, setEntries] = useState(() =>
    items.map(item => ({ key: getKey(item), item, isExiting: false }))
  );
  const timersRef = useRef(new Map());

  useEffect(() => {
    const activeMap = new Map(items.map(item => [getKey(item), item]));

    setEntries(prev => {
      const nextList = [];
      const seenKeys = new Set();

      // Update live items in current order
      for (const item of items) {
        const key = getKey(item);
        seenKeys.add(key);
        if (timersRef.current.has(key)) {
          clearTimeout(timersRef.current.get(key));
          timersRef.current.delete(key);
        }
        nextList.push({ key, item, isExiting: false });
      }

      // Preserve removed items only during exit duration (unless Animation Mode Off)
      if (animationMode !== ANIMATION_MODES.OFF && exitMs > 0) {
        for (const oldEntry of prev) {
          if (!seenKeys.has(oldEntry.key)) {
            if (!timersRef.current.has(oldEntry.key)) {
              const tId = setTimeout(() => {
                timersRef.current.delete(oldEntry.key);
                setEntries(curr => curr.filter(e => e.key !== oldEntry.key || !e.isExiting));
              }, exitMs);
              timersRef.current.set(oldEntry.key, tId);
            }
            nextList.push({ ...oldEntry, isExiting: true });
          }
        }
      } else {
        for (const tId of timersRef.current.values()) clearTimeout(tId);
        timersRef.current.clear();
      }

      return nextList;
    });
  }, [items, exitMs, animationMode]);

  useEffect(() => {
    return () => {
      for (const tId of timersRef.current.values()) clearTimeout(tId);
      timersRef.current.clear();
    };
  }, []);

  return entries;
}

/**
 * Convenience wrapper keeping exiting UI regions mounted cleanly until exit finishes.
 */
export function Presence({
  show,
  preset = 'popover',
  animationMode = ANIMATION_MODES.FULL,
  className = '',
  children
}) {
  const { mounted, phase, isExiting, style } = usePresence(show, preset, animationMode);
  if (!mounted) return null;
  if (typeof children === 'function') {
    return children({ phase, isExiting, style });
  }
  return (
    <div
      data-presence-state={phase}
      style={{
        ...style,
        pointerEvents: isExiting ? 'none' : undefined
      }}
      className={className}
    >
      {children}
    </div>
  );
}
