import { getNodeCapacity } from '../../engine/components';

export function formatCompactCapValue(v) {
  if (!v || v <= 0) return '0';
  return v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(v)}`;
}

/**
 * Number of visual compute cores / routing blades per tier so tier-up exposes new hardware units.
 */
export function getCoreCountForTier(tier = 1) {
  if (tier >= 3) return 8;
  if (tier === 2) return 4;
  return 2;
}

export function getLitCoreCount(loadRatio = 0, totalCores = 2) {
  if (loadRatio <= 0) return 0;
  return Math.min(totalCores, Math.max(1, Math.round(loadRatio * totalCores)));
}

export function computeQueueBlockFill(queueBacklog = 0, bufferCapacity = 0, loadRatio = 0, totalBlocks = 6) {
  const ratio =
    bufferCapacity > 0
      ? Math.min(1, Math.max(0, queueBacklog / bufferCapacity))
      : Math.min(1, Math.max(0, loadRatio));
  if (ratio <= 0) return 0;
  return Math.min(totalBlocks, Math.max(1, Math.round(ratio * totalBlocks)));
}

export function interpolateCapacityValues(prevCap = {}, nextCap = {}, t = 1) {
  const clamped = Math.max(0, Math.min(1, t));
  const lerp = (a = 0, b = 0) => Math.round(a + (b - a) * clamped);
  return {
    rps: lerp(prevCap.rps, nextCap.rps),
    readRps: lerp(prevCap.readRps, nextCap.readRps),
    writeRps: lerp(prevCap.writeRps, nextCap.writeRps),
    ramGb: Number(((prevCap.ramGb || 0) + ((nextCap.ramGb || 0) - (prevCap.ramGb || 0)) * clamped).toFixed(1))
  };
}

export function computeCapacityDeltaLabel(type, prevTier, nextTier, count = 1, consistencyMode = 'STRONG') {
  if (nextTier <= prevTier) return '';
  const prevCap = getNodeCapacity(type, prevTier, count, { consistencyMode });
  const nextCap = getNodeCapacity(type, nextTier, count, { consistencyMode });

  if (nextCap.readRps > prevCap.readRps || nextCap.writeRps > prevCap.writeRps) {
    const dRead = Math.max(0, nextCap.readRps - prevCap.readRps);
    return `+${formatCompactCapValue(dRead)} R`;
  }
  const dRps = Math.max(0, nextCap.rps - prevCap.rps);
  return dRps > 0 ? `+${formatCompactCapValue(dRps)}/s` : '';
}
