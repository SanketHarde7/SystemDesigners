import { WEAPON_REGISTRY } from '../constants/weapons';
import { STORAGE_TYPES } from './graph';

export function getTierData(node) {
  const reg = WEAPON_REGISTRY[node.type];
  if (!reg) return {};
  return reg.tiers[(node.tier || 1) - 1] || reg.tiers[0] || {};
}

const SERVER_CONN_BY_TIER = { 1: 100, 2: 240, 3: 550 };
const LAMBDA_CONN_BY_TIER = { 1: 1000, 2: 5000, 3: 25000 };

/**
 * Single source of truth for component throughput capacity (used by engine & UI cards/inspectors).
 * - SQL DATABASE replicas scale READS + HA standby, while WRITES remain capped at 1x Primary.
 * - SHARD_DB scales both reads and writes horizontally by count.
 */
export function getNodeCapacity(
  type,
  tier = 1,
  count = 1,
  { consistencyMode = 'STRONG' } = {}
) {
  const reg = WEAPON_REGISTRY[type];
  if (!reg) return { rps: 0, readRps: 0, writeRps: 0, bufferCapacity: 0, maxConnections: 0 };

  const tierIdx = tier || 1;
  const tierData = reg.tiers[tierIdx - 1] || reg.tiers[0] || {};
  const units = Math.max(1, count || 1);
  const consWriteMult = consistencyMode === 'EVENTUAL' ? 1.35 : 1.0;

  if (type === 'DATABASE') {
    const readRps = (tierData.readRps || 1600) * units;
    const writeRps = Math.round((tierData.writeRps || 700) * consWriteMult);
    return { rps: readRps + writeRps, readRps, writeRps, bufferCapacity: 0 };
  }

  if (type === 'SHARD_DB') {
    const readRps = (tierData.readRps || 16000) * units;
    const writeRps = Math.round((tierData.writeRps || 6500) * units * consWriteMult);
    return { rps: readRps + writeRps, readRps, writeRps, bufferCapacity: 0 };
  }

  const rps = (tierData.rps || 1000) * units;
  const bufferCapacity = (tierData.bufferCapacity || 0) * units;
  const ramGb = tierData.ramGb ? Number((tierData.ramGb * units).toFixed(1)) : 0;
  const maxConnections =
    type === 'SERVER'
      ? (SERVER_CONN_BY_TIER[tierIdx] || 240) * units
      : type === 'LAMBDA'
        ? (LAMBDA_CONN_BY_TIER[tierIdx] || 1000) * units
        : 0;
  return {
    rps,
    readRps: 0,
    writeRps: 0,
    bufferCapacity,
    ...(ramGb > 0 ? { ramGb } : {}),
    ...(maxConnections > 0 ? { maxConnections } : {})
  };
}

export function getChaosSurvivalFactor(node, sameLayerNodeCount, chaosVictimId) {
  if (!chaosVictimId || node.id !== chaosVictimId) return 1.0;
  const count = node.count || 1;
  const tier = node.tier || 1;

  if (count >= 2) {
    return Math.min(0.95, Math.max(0.75, (count - 1) / count + 0.15));
  }
  if (sameLayerNodeCount >= 2) return 0.72;
  if (
    tier >= 3 ||
    node.type === 'SHARD_DB' ||
    node.type === 'CDN' ||
    node.type === 'OBJECT_STORAGE' ||
    node.type === 'LAMBDA'
  ) {
    return 0.9;
  }
  if (node.type === 'MESSAGE_QUEUE' && tier >= 2) return 0.9;
  if (node.type === 'CACHE' && tier >= 2) return 0.9;
  if (tier === 2) return 0.65;
  return 0.4;
}

export function getEffectiveCapacity(node, sameLayerCount, chaosVictimId) {
  const base = getNodeCapacity(node.type, node.tier || 1, node.count || 1, {
    consistencyMode: node.consistencyMode || 'STRONG'
  });
  const chaos = getChaosSurvivalFactor(node, sameLayerCount, chaosVictimId);

  if (STORAGE_TYPES.has(node.type)) {
    const readCap = base.readRps * chaos;
    const writeCap = base.writeRps * chaos;
    return { readCap, writeCap, rpsCap: readCap + writeCap, maxConnections: 0, chaos };
  }

  return {
    rpsCap: base.rps * chaos,
    maxConnections: (base.maxConnections || 0) * chaos,
    chaos
  };
}

export function splitAcrossTargets(
  targets,
  nodeMap,
  sameLayerCounts,
  chaosVictimId,
  useCapacityWeight
) {
  if (!targets || targets.length === 0) return [];
  if (targets.length === 1) return [{ id: targets[0], share: 1.0 }];

  if (useCapacityWeight) {
    const caps = targets.map(id => {
      const n = nodeMap[id];
      return Math.max(
        1,
        getEffectiveCapacity(n, sameLayerCounts[n.type] || 1, chaosVictimId).rpsCap
      );
    });
    const sumCap = caps.reduce((a, b) => a + b, 0);
    return targets.map((id, i) => ({ id, share: caps[i] / sumCap }));
  }

  const counts = targets.map(id => Math.max(1, nodeMap[id]?.count || 1));
  const sumCounts = counts.reduce((a, b) => a + b, 0);
  return targets.map((id, i) => ({ id, share: counts[i] / sumCounts }));
}
