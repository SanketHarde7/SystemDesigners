import React, { useEffect, useMemo, useRef } from 'react';
import { buildRenderedEdgeSpecs } from './wireGeometry';
import {
  allocateEdgeParticleBudgets,
  renderParticleFrame,
  renderSpikePulseFrame
} from './trafficParticleEngine';
import { normalizeAnimationMode } from '../../constants/motionTokens';

/**
 * Renders all continuous wire traffic dots and single-shot spike pulses on ONE HTML5 `<canvas>` layer
 * driven by a single `requestAnimationFrame` loop. Pauses automatically when
 * `document.hidden` is true or when `animationMode === 'off'`.
 */
export function TrafficCanvasOverlay({
  nodes = [],
  connections = [],
  ingressPos = { x: 16, y: 185 },
  pan = { x: 0, y: 0 },
  zoom = 1,
  metrics = null,
  trafficProfile = null,
  isSiegeRunning = false,
  spikePulseTrigger = 0,
  animationMode = 'full',
  containerSize = { width: 1200, height: 700 }
}) {
  const mode = normalizeAnimationMode(animationMode);
  const canvasRef = useRef(null);

  const edgeSpecs = useMemo(
    () =>
      buildRenderedEdgeSpecs({
        nodes,
        connections,
        ingressPos,
        metrics,
        trafficProfile
      }),
    [nodes, connections, ingressPos, metrics, trafficProfile]
  );

  const budgets = useMemo(
    () => allocateEdgeParticleBudgets(edgeSpecs.allEdges, mode, isSiegeRunning),
    [edgeSpecs.allEdges, mode, isSiegeRunning]
  );

  const latestRef = useRef({ budgets, allEdges: edgeSpecs.allEdges, pan, zoom, mode, containerSize });
  latestRef.current = { budgets, allEdges: edgeSpecs.allEdges, pan, zoom, mode, containerSize };
  const pulseStartRef = useRef(0);

  useEffect(() => {
    if (spikePulseTrigger > 0 && mode !== 'off') {
      pulseStartRef.current = performance.now();
    }
  }, [spikePulseTrigger, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return undefined;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = Math.max(1, Math.round(containerSize.width));
    const h = Math.max(1, Math.round(containerSize.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    if (mode === 'off') {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return undefined;
    }

    let rafId = null;
    const startMs = performance.now();
    const SPIKE_PULSE_DURATION_MS = 650;

    const frame = nowMs => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = null;
        return;
      }
      const { budgets: curBudgets, allEdges, pan: curPan, zoom: curZoom, containerSize: curSize } = latestRef.current;
      const cw = Math.max(1, Math.round(curSize.width));
      const ch = Math.max(1, Math.round(curSize.height));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      renderParticleFrame(ctx, curBudgets, (nowMs - startMs) / 1000, curPan, curZoom);
      if (pulseStartRef.current > 0) {
        const pulseProgress = (nowMs - pulseStartRef.current) / SPIKE_PULSE_DURATION_MS;
        if (pulseProgress >= 1) {
          pulseStartRef.current = 0;
        } else if (pulseProgress > 0) {
          renderSpikePulseFrame(ctx, allEdges, pulseProgress, curPan, curZoom);
        }
      }
      rafId = window.requestAnimationFrame(frame);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null && latestRef.current.mode !== 'off') {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    if (typeof document !== 'undefined' && !document.hidden) {
      rafId = window.requestAnimationFrame(frame);
    }
    document.addEventListener?.('visibilitychange', handleVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.removeEventListener?.('visibilitychange', handleVisibility);
    };
  }, [mode, containerSize.width, containerSize.height]);

  return (
    <canvas
      ref={canvasRef}
      data-traffic-canvas="true"
      data-animation-mode={mode}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-[4]"
    />
  );
}
