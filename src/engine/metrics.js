import { WEAPON_REGISTRY } from '../constants/weapons';
import { ROUTING_TYPES, COMPUTE_TYPES, STORAGE_TYPES } from './graph';
import { getNodeCapacity } from './components';

export function evaluateChaosSpof({
  chaosVictimId,
  reachableIds,
  nodeMap,
  routingNodes,
  computeNodes,
  reachableSql,
  reachableShard,
  cacheNodes,
  configErrors
}) {
  let chaosSpofFailed = false;
  if (!chaosVictimId || !reachableIds.has(chaosVictimId)) return chaosSpofFailed;

  const victim = nodeMap[chaosVictimId];
  if (!victim) return chaosSpofFailed;

  if (ROUTING_TYPES.has(victim.type) && routingNodes.length === 1 && (victim.count || 1) === 1) {
    chaosSpofFailed = true;
    configErrors.push(
      `Single Point of Failure (SPOF): Your single 1x ${WEAPON_REGISTRY[victim.type].name} was terminated by Chaos Monkey! Scale Routing to 2x replicas.`
    );
  }
  if (victim.type === 'SERVER' && computeNodes.length === 1 && (victim.count || 1) === 1) {
    chaosSpofFailed = true;
    configErrors.push(
      'Single Point of Failure (SPOF): Your single 1x EC2 Server was terminated by Chaos Monkey! Scale Compute to 2x+ replicas.'
    );
  }
  if (
    victim.type === 'DATABASE' &&
    reachableSql.length === 1 &&
    reachableShard.length === 0 &&
    (victim.tier || 1) < 3 &&
    (victim.count || 1) < 2
  ) {
    chaosSpofFailed = true;
    configErrors.push(
      'Single Point of Failure (SPOF): Single-AZ SQL Database had no Multi-AZ standby during Chaos Monkey! Upgrade DB to Tier 3 (Multi-AZ) or add a standby replica.'
    );
  }
  if (
    victim.type === 'CACHE' &&
    cacheNodes.length === 1 &&
    (victim.tier || 1) < 2 &&
    (victim.count || 1) < 2
  ) {
    chaosSpofFailed = true;
    configErrors.push(
      'Single Point of Failure (SPOF): Standalone Tier-1 Redis Cache crashed during Chaos Monkey! Upgrade to Tier 2 (Redis Sentinel HA) or 2x replicas.'
    );
  }

  return chaosSpofFailed;
}

export function computeLatencyMs({
  serverLoad,
  dbLoad,
  maxQueueIngestRatio,
  cacheHitRate,
  hasStaticHandlers,
  hasCompute,
  hasStorage,
  anyComputeMissingStorage,
  eventualLatencySave
}) {
  if (!hasCompute || !hasStorage || anyComputeMissingStorage) {
    return 999;
  }

  let latencyMs = Math.max(5, 11 - eventualLatencySave);
  if (serverLoad < 0.75) {
    latencyMs += Math.round(serverLoad * 22);
  } else if (serverLoad <= 1.0) {
    latencyMs += Math.round(25 + (serverLoad - 0.75) * 140);
  } else {
    latencyMs += Math.round(80 + (serverLoad - 1.0) * 900);
  }

  if (dbLoad > 0.8) {
    latencyMs += Math.round((dbLoad - 0.8) * 380);
  }
  if (maxQueueIngestRatio > 1.0) {
    latencyMs += Math.round((maxQueueIngestRatio - 1.0) * 450);
  }
  if (cacheHitRate > 0) {
    latencyMs = Math.max(4, Math.round(latencyMs * (1 - cacheHitRate * 0.45)));
  }
  if (hasStaticHandlers) {
    latencyMs = Math.max(4, Math.round(latencyMs * 0.85));
  }

  return latencyMs;
}

export function computeErrorRate({
  targetRps,
  serverLoad,
  dbLoad,
  lbLoad,
  droppedWrites,
  hasCompute,
  hasStorage,
  anyComputeMissingStorage,
  wiredGroupCount,
  hasCycle
}) {
  if (targetRps <= 0) return 0;
  if (!hasCompute || !hasStorage || anyComputeMissingStorage || wiredGroupCount > 1 || hasCycle) {
    return 1.0;
  }

  let errorRatio = 0;
  if (serverLoad > 1.0) {
    errorRatio = Math.max(errorRatio, 1 - 1 / serverLoad);
  }
  if (dbLoad > 1.0) {
    errorRatio = Math.max(errorRatio, 1 - 1 / dbLoad);
  }
  if (lbLoad > 1.0) {
    errorRatio = Math.max(errorRatio, 1 - 1 / lbLoad);
  }
  if (droppedWrites > 0) {
    errorRatio = Math.max(errorRatio, Math.min(1, droppedWrites / targetRps));
  }

  return Math.min(1, Math.max(0, Number(errorRatio.toFixed(4))));
}

export function buildNodeStatusMap({
  nodes,
  reachableIds,
  perNodeLoadRatio,
  chaosVictimId,
  chaosSpofFailed,
  nodeQueueMetrics,
  nodeFlow,
  retryOutcome = null,
  errorRate = 0
}) {
  const computeCount = nodes.filter((n) => reachableIds.has(n.id) && COMPUTE_TYPES.has(n.type)).length || 1;
  const nodeStatus = {};
  nodes.forEach(node => {
    const isReachable = reachableIds.has(node.id);
    if (!isReachable) {
      nodeStatus[node.id] = {
        loadRatio: 0,
        isOverloaded: false,
        isDead: false,
        isUnconnected: true,
        incomingRps: 0
      };
      return;
    }

    const loadRatio = perNodeLoadRatio[node.id] ?? 0.35;
    const isAffectedByChaos =
      chaosVictimId === node.id && (node.count || 1) === 1 && (node.tier || 1) < 3;

    const qMeta = nodeQueueMetrics[node.id];
    const incomingRps = Math.round(nodeFlow[node.id]?.totalIn || 0);
    const isCompute = COMPUTE_TYPES.has(node.type);
    const isStorage = STORAGE_TYPES.has(node.type);
    const cap = isCompute
      ? getNodeCapacity(node.type, node.tier || 1, node.count || 1)
      : null;
    const nodeMaxConns = cap?.maxConnections || 0;
    const poolLoad = isCompute
      ? retryOutcome?.active
        ? retryOutcome.connectionPoolLoad || 0
        : nodeMaxConns > 0
          ? Number(((incomingRps * 0.03) / nodeMaxConns).toFixed(4))
          : 0
      : 0;
    const inFlightConns = isCompute
      ? Math.round(nodeMaxConns * poolLoad)
      : 0;

    nodeStatus[node.id] = {
      loadRatio: Math.max(0, Number(loadRatio.toFixed(4))),
      isOverloaded: loadRatio > 1.05 || (qMeta ? qMeta.droppedWrites > 0 : false),
      isDead: isAffectedByChaos && (loadRatio > 1.1 || chaosSpofFailed),
      isUnconnected: false,
      incomingRps,
      errorRate: Number((errorRate || 0).toFixed(4)),
      ...(isCompute
        ? {
            maxConnections: nodeMaxConns,
            inFlightConnections: inFlightConns,
            connectionPoolLoad: poolLoad,
            circuitBreakerEnabled: Boolean(node.circuitBreaker),
            circuitBreakerState: node.circuitBreaker
              ? retryOutcome?.circuitBreakerState || 'CLOSED'
              : 'NONE',
            loadSheddingEnabled: Boolean(node.loadShedding),
            shedRps: retryOutcome?.shedRps ? Math.round(retryOutcome.shedRps / computeCount) : 0,
            rejectedByBreakerRps: retryOutcome?.rejectedByBreakerRps
              ? Math.round(retryOutcome.rejectedByBreakerRps / computeCount)
              : 0,
            attemptMultiplier: retryOutcome?.attemptMultiplier ?? 1
          }
        : {}),
      ...(isStorage
        ? {
            isTankOverflowing: loadRatio > 1.0,
            overflowAmount: Math.max(0, Number((loadRatio - 1.0).toFixed(2)))
          }
        : {}),
      ...(qMeta
        ? {
            queueBacklog: Math.round(qMeta.backlog),
            bufferCapacity: Math.round(qMeta.bufferCapacity)
          }
        : {})
    };
  });

  return nodeStatus;
}
