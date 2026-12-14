import { PARTICLE_CAP_BY_MODE, normalizeAnimationMode } from '../../constants/motionTokens';
import { sampleCubicPoint } from './wireGeometry';

/**
 * Classifies active particle kinds on an edge directly from engine metrics.
 * Drives both canvas particle emission and accessible metadata attributes.
 */
export function describeEdgeDotKinds(telemetry = {}) {
  const kinds = [];
  if (telemetry?.circuitBreakerBlocked) {
    kinds.push('breaker-bounce');
    return kinds;
  }

  const rps = telemetry?.rps || 0;
  const shedRps = telemetry?.shedRps || 0;
  if (rps <= 0 && shedRps <= 0) return kinds;

  const failedRps = telemetry?.failedRps || 0;
  const failFraction = Math.min(1, failedRps / Math.max(1, rps));
  const attemptMult = telemetry?.attemptMultiplier || 1;

  if (failFraction < 0.95) kinds.push('request');
  if (failedRps > 0) kinds.push('failed');
  if (attemptMult > 1.05 || (telemetry?.retryRps || 0) > 0) kinds.push('retry');
  if (shedRps > 0) kinds.push('shed');
  return kinds;
}

/**
 * Distributes a strict particle budget across edges so dense 40+ card canvases
 * stay within the frame budget at 60fps across Full / Calm / Off modes.
 */
export function allocateEdgeParticleBudgets(edges = [], animationMode = 'full', isSiegeRunning = false) {
  const mode = normalizeAnimationMode(animationMode);
  const maxCap = PARTICLE_CAP_BY_MODE[mode] ?? PARTICLE_CAP_BY_MODE.full;
  if (maxCap <= 0 || edges.length === 0) return [];

  const activeSpecs = [];
  edges.forEach((edge, edgeIdx) => {
    const t = edge.telemetry || {};
    const kinds = describeEdgeDotKinds(t);
    if (kinds.length === 0) return;
    const weight = Math.max(0.25, Math.sqrt(Math.max(50, (t.rps || 0) + (t.shedRps || 0))) / 25);
    activeSpecs.push({ edgeIdx, edge, telemetry: t, kinds, weight });
  });

  if (activeSpecs.length === 0) return [];

  const totalWeight = activeSpecs.reduce((sum, s) => sum + s.weight, 0) || 1;
  const scaleFactor = Math.min(1, maxCap / Math.max(1, activeSpecs.length * 3.2));
  const rawMaxPerEdge = Math.max(1, Math.round((mode === 'calm' ? 2 : 5) * scaleFactor));

  let remaining = maxCap;
  return activeSpecs.map((spec, idx) => {
    if (remaining <= 0) return { ...spec, particles: [] };

    const share = spec.weight / totalWeight;
    const targetTotal = Math.max(
      1,
      Math.min(remaining, Math.min(rawMaxPerEdge, Math.round(share * maxCap)))
    );

    const particles = [];
    const { telemetry } = spec;
    if (telemetry.circuitBreakerBlocked) {
      particles.push({ kind: 'breaker-bounce', phase: 0.15 });
      remaining -= 1;
      return { ...spec, particles };
    }

    const rps = telemetry.rps || 0;
    const shedRps = telemetry.shedRps || 0;
    const failFraction = Math.min(1, (telemetry.failedRps || 0) / Math.max(1, rps));
    const retryCount =
      (telemetry.attemptMultiplier || 1) > 1.05
        ? Math.min(2, Math.max(1, Math.round(((telemetry.attemptMultiplier - 1) * targetTotal) / 2)))
        : 0;
    const shedCount = shedRps > 0 ? Math.min(1, targetTotal) : 0;
    const mainPool = Math.max(1, targetTotal - retryCount - shedCount);
    const failCount =
      (telemetry.failedRps || 0) > 0
        ? Math.min(mainPool, Math.max(1, Math.round(failFraction * mainPool)))
        : 0;
    const okCount = Math.max(0, mainPool - failCount);

    for (let i = 0; i < okCount; i++) {
      particles.push({ kind: 'request', phase: (i / Math.max(1, mainPool)) + idx * 0.13 });
    }
    for (let i = 0; i < failCount; i++) {
      particles.push({ kind: 'failed', phase: ((okCount + i) / Math.max(1, mainPool)) + idx * 0.13 });
    }
    for (let i = 0; i < retryCount; i++) {
      particles.push({ kind: 'retry', phase: (i / Math.max(1, retryCount)) + 0.37 });
    }
    for (let i = 0; i < shedCount; i++) {
      particles.push({ kind: 'shed', phase: 0.25 + i * 0.35 });
    }

    const capped = particles.slice(0, remaining);
    remaining -= capped.length;

    const latMs = telemetry.latencyMs ?? 20;
    const latencySpeed = Math.max(0.32, Math.min(1.6, 55 / Math.max(18, latMs)));
    const runMult = isSiegeRunning ? 1.25 : 1.0;

    return {
      ...spec,
      speedPerSec: Number((0.55 * latencySpeed * runMult).toFixed(3)),
      particles: capped
    };
  });
}

/**
 * Evaluates frame coordinates into a flat array without retaining garbage per tick,
 * supporting both real `<canvas>` 2D drawing and headless frame-time benchmarks.
 */
export function renderParticleFrame(ctx, budgets, elapsedSec, pan = { x: 0, y: 0 }, zoom = 1) {
  let drawn = 0;
  if (!ctx || !budgets || budgets.length === 0) return drawn;

  ctx.save();
  ctx.translate(pan.x, pan.y);
  ctx.scale(zoom, zoom);

  for (let b = 0; b < budgets.length; b++) {
    const spec = budgets[b];
    const c = spec.edge.curve;
    const baseHex = spec.edge.telemetry?.hexColor || '#2DD4BF';
    const speed = spec.speedPerSec || 0.55;

    for (let p = 0; p < spec.particles.length; p++) {
      const part = spec.particles[p];
      let t = (part.phase + elapsedSec * (part.kind === 'retry' ? speed * 1.2 : speed)) % 1;
      if (t < 0) t += 1;

      if (part.kind === 'breaker-bounce' || part.kind === 'shed') {
        const bx = c.x2 - 36 + Math.sin(t * Math.PI) * 18;
        const by = c.y2 + (part.kind === 'breaker-bounce' ? -Math.sin(t * Math.PI) * 20 : Math.sin(t * Math.PI) * 24);
        ctx.globalAlpha = 1 - t * 0.45;
        ctx.fillStyle = part.kind === 'breaker-bounce' ? '#D97706' : '#F59E0B';
        ctx.beginPath();
        ctx.arc(bx, by, 3.8, 0, Math.PI * 2);
        ctx.fill();
        drawn++;
        continue;
      }

      if (part.kind === 'failed') {
        // Failed requests stop mid-wire and fade cleanly as a crisp short spark
        const failT = Math.min(0.62, t * 0.85);
        const alpha = t < 0.68 ? Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.33)) : 0;
        if (alpha <= 0.02) continue;
        const pt = sampleCubicPoint(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, failT);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#FB7185';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        drawn++;
        continue;
      }

      const pt = sampleCubicPoint(
        c.x1,
        c.y1,
        c.c1x,
        c.c1y,
        c.c2x,
        c.c2y,
        c.x2,
        c.y2,
        part.kind === 'retry' ? 1 - t * 0.7 : t
      );
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = part.kind === 'retry' ? '#F97316' : baseHex;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, part.kind === 'retry' ? 3.8 : 3.6, 0, Math.PI * 2);
      ctx.fill();
      drawn++;
    }
  }

  ctx.restore();
  return drawn;
}
