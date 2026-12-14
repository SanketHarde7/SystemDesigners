import { PARTICLE_CAP_BY_MODE, normalizeAnimationMode } from '../../constants/motionTokens';
import { sampleCubicPoint, sampleCubicTangent } from './wireGeometry';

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
 * Monotonic latency -> dot travel speed converter (high real latency slows request dots).
 */
export function computeWireSpeedFromLatency(latencyMs = 20) {
  const safeLat = Math.max(8, Number(latencyMs) || 20);
  return Number(Math.max(0.2, Math.min(1.45, 24 / (safeLat + 8))).toFixed(3));
}

/**
 * Distributes a strict particle budget across edges so dense 40+ card canvases
 * stay within the 60fps frame budget while density reflects real engine RPS.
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
    const activeFlow = Math.max(0, (t.rps || 0) + (t.shedRps || 0));
    const weight = Math.max(0.15, activeFlow / 1000);
    activeSpecs.push({ edgeIdx, edge, telemetry: t, kinds, weight, activeFlow });
  });

  if (activeSpecs.length === 0) return [];

  const baseDesired = activeSpecs.map(spec => {
    const f = spec.activeFlow;
    if (mode === 'calm') {
      return f >= 4000 ? 4 : f >= 1500 ? 3 : f >= 400 ? 2 : 1;
    }
    return f >= 5000 ? 8 : f >= 2500 ? 6 : f >= 1000 ? 4 : f >= 300 ? 2 : 1;
  });

  const sumDesired = baseDesired.reduce((sum, v) => sum + v, 0) || 1;
  const budgetScale = sumDesired > maxCap ? maxCap / sumDesired : 1;

  let remaining = maxCap;
  return activeSpecs.map((spec, idx) => {
    if (remaining <= 0) return { ...spec, speedPerSec: 0, particles: [] };

    const scaled = Math.round(baseDesired[idx] * budgetScale);
    const targetTotal = Math.max(1, Math.min(remaining, scaled));

    const particles = [];
    const { telemetry } = spec;
    if (telemetry.circuitBreakerBlocked) {
      particles.push({ kind: 'breaker-bounce', phase: 0.15 });
      remaining -= 1;
      return {
        ...spec,
        speedPerSec: computeWireSpeedFromLatency(telemetry.latencyMs ?? 20),
        particles
      };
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

    const latencySpeed = computeWireSpeedFromLatency(telemetry.latencyMs ?? 20);
    const runMult = isSiegeRunning ? 1.2 : 1.0;

    return {
      ...spec,
      speedPerSec: Number((latencySpeed * runMult).toFixed(3)),
      particles: capped
    };
  });
}

/**
 * Evaluates frame coordinates into a single canvas 2D context:
 * - normal requests move along curve at speed set by latency
 * - failed requests stop mid-wire and fade out as a short red spark
 * - retries bounce back upstream with a visible deflection arc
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
      let t = (part.phase + elapsedSec * (part.kind === 'retry' ? speed * 1.15 : speed)) % 1;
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
        // Failed request travels to ~mid-wire then fades out as a crisp short red spark
        if (t > 0.72) continue;
        const failT = Math.min(0.56, t * 0.9);
        const alpha = t < 0.36 ? 0.95 : Math.max(0, 1 - (t - 0.36) / 0.36);
        const pt = sampleCubicPoint(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, failT);
        const tan = sampleCubicTangent(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, failT);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#FB7185';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
        if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
          ctx.strokeStyle = '#FB7185';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(pt.x - tan.ux * 5, pt.y - tan.uy * 5);
          ctx.lineTo(pt.x + tan.ux * 4, pt.y + tan.uy * 4);
          ctx.stroke();
        }
        drawn++;
        continue;
      }

      if (part.kind === 'retry') {
        // Retries visibly bounce back from downstream target toward upstream sender
        const u = Math.max(0.12, 0.92 - t * 0.76);
        const pt = sampleCubicPoint(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, u);
        const bounceArcY = Math.sin(t * Math.PI) * -10;
        ctx.globalAlpha = Math.max(0.25, 0.95 - t * 0.55);
        ctx.fillStyle = '#F97316';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y + bounceArcY, 3.7, 0, Math.PI * 2);
        ctx.fill();
        drawn++;
        continue;
      }

      const pt = sampleCubicPoint(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, t);
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = baseHex;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.6, 0, Math.PI * 2);
      ctx.fill();
      drawn++;
    }
  }

  ctx.restore();
  return drawn;
}

/**
 * Renders ONE single-shot spike pulse along active edges when Traffic Spike is triggered.
 */
export function renderSpikePulseFrame(ctx, edges = [], progress = 0, pan = { x: 0, y: 0 }, zoom = 1) {
  let drawn = 0;
  if (!ctx || !edges || edges.length === 0 || progress <= 0 || progress >= 1) return drawn;

  ctx.save();
  ctx.translate(pan.x, pan.y);
  ctx.scale(zoom, zoom);

  const alpha = Math.max(0, Math.min(0.95, Math.sin(progress * Math.PI) * 1.1));
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (!edge?.telemetry || (edge.telemetry.rps || 0) <= 0) continue;
    const c = edge.curve;
    const pt = sampleCubicPoint(c.x1, c.y1, c.c1x, c.c1y, c.c2x, c.c2y, c.x2, c.y2, progress);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.4, 0, Math.PI * 2);
    ctx.fill();
    drawn++;
  }

  ctx.restore();
  return drawn;
}
