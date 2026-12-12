import { WEAPON_REGISTRY } from '../constants/weapons';
import { COMPUTE_TYPES, WORKER_TYPES, STORAGE_TYPES } from './graph';
import {
  getNodeCapacity,
  getChaosSurvivalFactor,
  getEffectiveCapacity,
  splitAcrossTargets
} from './components';

export const DEFAULT_STEADY_PROJECTION_SEC = 15;

export function traceQueueDownstreamShares({
  queueId,
  nodeMap,
  outAdj,
  reachableIds,
  sameLayerCounts,
  chaosVictimId
}) {
  const outTargets = (outAdj[queueId] || []).filter(t => reachableIds.has(t));
  const workerShares = {};
  const shardShares = {};
  let sqlShare = 0;
  const seen = new Set([queueId]);

  const walk = (currId, weight) => {
    const currNode = nodeMap[currId];
    if (!currNode) return;
    const targets = (outAdj[currId] || []).filter(t => reachableIds.has(t));

    if (currId !== queueId && STORAGE_TYPES.has(currNode.type)) {
      if (currNode.type === 'DATABASE') {
        sqlShare += weight;
      } else {
        shardShares[currId] = (shardShares[currId] || 0) + weight;
      }
      return;
    }

    if (currId !== queueId && (COMPUTE_TYPES.has(currNode.type) || WORKER_TYPES.has(currNode.type))) {
      workerShares[currId] = (workerShares[currId] || 0) + weight;
    }

    const isConsumerType = t => COMPUTE_TYPES.has(t) || WORKER_TYPES.has(t);
    const validNext =
      currNode.type === 'MESSAGE_QUEUE'
        ? targets.filter(
            t => isConsumerType(nodeMap[t].type) || STORAGE_TYPES.has(nodeMap[t].type)
          )
        : targets.filter(
            t => STORAGE_TYPES.has(nodeMap[t].type) || isConsumerType(nodeMap[t].type)
          );

    const dbNext = validNext.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
    const compNext = validNext.filter(t => isConsumerType(nodeMap[t].type));
    const chosenNext =
      currNode.type === 'MESSAGE_QUEUE'
        ? compNext.length > 0
          ? compNext
          : dbNext
        : dbNext.length > 0
          ? dbNext
          : compNext;

    const splits = splitAcrossTargets(chosenNext, nodeMap, sameLayerCounts, chaosVictimId, true);
    splits.forEach(s => {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        walk(s.id, weight * s.share);
        seen.delete(s.id);
      }
    });
  };

  if (
    outTargets.some(
      t =>
        COMPUTE_TYPES.has(nodeMap[t].type) ||
        WORKER_TYPES.has(nodeMap[t].type) ||
        STORAGE_TYPES.has(nodeMap[t].type)
    )
  ) {
    walk(queueId, 1.0);
  }

  return { sqlShare, shardShares, workerShares };
}

export function computeQueueBatchAllocation({
  batchQueues,
  nodeMap,
  nodeFlow,
  outAdj,
  reachableIds,
  sameLayerCounts,
  chaosVictimId,
  simState,
  dt,
  pools
}) {
  const plans = batchQueues.map(qid => {
    const qNode = nodeMap[qid];
    const delivery = qNode.deliveryGuarantee || 'AT_LEAST_ONCE';
    const speedMult = delivery === 'AT_MOST_ONCE' ? 1.25 : 1.0;
    const base = getNodeCapacity('MESSAGE_QUEUE', qNode.tier || 1, qNode.count || 1);
    const chaosFactor = getChaosSurvivalFactor(qNode, sameLayerCounts.MESSAGE_QUEUE, chaosVictimId);
    const ingestCap = base.rps * speedMult * chaosFactor;
    const bufferCap = base.bufferCapacity * (chaosFactor < 0.8 ? chaosFactor : 1.0);
    const enqueueRate = nodeFlow[qid]?.write || 0;
    const prevDepth = simState?.queueDepths ? simState.queueDepths[qid] || 0 : 0;

    const shares = traceQueueDownstreamShares({
      queueId: qid,
      nodeMap,
      outAdj,
      reachableIds,
      sameLayerCounts,
      chaosVictimId
    });
    const storageShareTotal =
      shares.sqlShare + Object.values(shares.shardShares).reduce((a, b) => a + b, 0);
    const hasConsumerPath = storageShareTotal > 1e-6;

    const acceptRate = Math.min(enqueueRate, ingestCap);
    const availableRate = simState === null ? acceptRate : prevDepth / dt + acceptRate;
    const desired = hasConsumerPath ? Math.min(availableRate, ingestCap) : 0;

    return {
      qid,
      qNode,
      delivery,
      ingestCap,
      bufferCap,
      enqueueRate,
      prevDepth,
      shares,
      hasConsumerPath,
      desired,
      postWorkerCap: desired,
      allocatedDrainCap: desired
    };
  });

  // Share downstream Worker Compute capacity proportionally
  const workerTotalDemand = {};
  plans.forEach(p => {
    Object.entries(p.shares.workerShares).forEach(([wid, wShare]) => {
      workerTotalDemand[wid] = (workerTotalDemand[wid] || 0) + p.desired * wShare;
    });
  });
  const workerRemaining = {};
  Object.keys(workerTotalDemand).forEach(wid => {
    const wNode = nodeMap[wid];
    const wCap = getEffectiveCapacity(wNode, sameLayerCounts[wNode.type], chaosVictimId).rpsCap;
    const existingLoad = nodeFlow[wid]
      ? nodeFlow[wid].read +
        nodeFlow[wid].write +
        nodeFlow[wid].static +
        nodeFlow[wid].bot +
        nodeFlow[wid].workerWrite
      : 0;
    workerRemaining[wid] = Math.max(0, wCap - existingLoad);
  });

  plans.forEach(p => {
    let factor = 1.0;
    Object.entries(p.shares.workerShares).forEach(([wid, wShare]) => {
      if (wShare <= 0) return;
      const tot = workerTotalDemand[wid] || 0;
      const rem = workerRemaining[wid] || 0;
      if (tot > rem && tot > 0) {
        factor = Math.min(factor, rem / tot);
      }
    });
    p.postWorkerCap = p.desired * factor;
  });

  // Share SQL Primary & per-SHARD_DB remaining write pools proportionally by post-worker demand
  let totalSqlDemand = 0;
  const totalShardDemand = {};
  plans.forEach(p => {
    if (!p.hasConsumerPath) return;
    totalSqlDemand += p.postWorkerCap * p.shares.sqlShare;
    Object.entries(p.shares.shardShares).forEach(([sid, sShare]) => {
      totalShardDemand[sid] = (totalShardDemand[sid] || 0) + p.postWorkerCap * sShare;
    });
  });

  const sqlScale =
    totalSqlDemand > pools.remainingSqlWritePool && totalSqlDemand > 0
      ? pools.remainingSqlWritePool / totalSqlDemand
      : 1.0;

  const shardScale = {};
  Object.entries(totalShardDemand).forEach(([sid, dem]) => {
    const rem = pools.remainingShardWritePool[sid] || 0;
    shardScale[sid] = dem > rem && dem > 0 ? rem / dem : 1.0;
  });

  const result = {};
  plans.forEach(p => {
    if (!p.hasConsumerPath) {
      p.allocatedDrainCap = 0;
      result[p.qid] = p;
      return;
    }

    const storageTotalShare =
      p.shares.sqlShare + Object.values(p.shares.shardShares).reduce((a, b) => a + b, 0);
    let sinkScale = 1.0;
    if (p.shares.sqlShare > 0) {
      sinkScale = Math.min(sinkScale, sqlScale);
    }
    Object.entries(p.shares.shardShares).forEach(([sid, sShare]) => {
      if (sShare > 0) {
        sinkScale = Math.min(sinkScale, shardScale[sid] ?? 1.0);
      }
    });

    p.allocatedDrainCap = p.postWorkerCap * (storageTotalShare > 0 ? sinkScale : 0);
    result[p.qid] = p;
  });

  plans.forEach(p => {
    const drained = Math.min(p.postWorkerCap, p.allocatedDrainCap);
    pools.remainingSqlWritePool = Math.max(
      0,
      pools.remainingSqlWritePool - drained * p.shares.sqlShare
    );
    Object.entries(p.shares.shardShares).forEach(([sid, sShare]) => {
      pools.remainingShardWritePool[sid] = Math.max(
        0,
        (pools.remainingShardWritePool[sid] || 0) - drained * sShare
      );
    });
  });

  return result;
}

export function stepQueueNode({
  id,
  plan,
  simState,
  dt,
  requiresStrongConsistency,
  configErrors
}) {
  const {
    delivery,
    ingestCap,
    bufferCap,
    enqueueRate,
    prevDepth,
    hasConsumerPath,
    allocatedDrainCap
  } = plan;

  if (delivery === 'AT_MOST_ONCE' && requiresStrongConsistency) {
    configErrors.push(
      'Dropped Orders Detected: non-durable message delivery dropped in-flight writes during transactional checkout traffic.'
    );
  }

  const ingestRatio = ingestCap > 0 ? enqueueRate / ingestCap : 999;

  let drainedRate = 0;
  let newBacklog = 0;
  let rejectedAtIngest = 0;
  let bufferOverflowRate = 0;
  let overflowRate = 0;
  let sustainedOverload = false;
  const netDelta = enqueueRate - allocatedDrainCap;

  if (simState === null) {
    const horizon = DEFAULT_STEADY_PROJECTION_SEC;
    rejectedAtIngest = Math.max(0, enqueueRate - ingestCap);
    const acceptRate = Math.min(enqueueRate, ingestCap);
    const acceptDelta = acceptRate - allocatedDrainCap;

    if (enqueueRate <= allocatedDrainCap) {
      drainedRate = acceptRate;
      newBacklog = 0;
    } else {
      drainedRate = allocatedDrainCap;
      const projected = Math.max(0, acceptDelta) * horizon;
      if (projected > bufferCap) {
        bufferOverflowRate = (projected - bufferCap) / horizon;
        newBacklog = bufferCap;
      } else {
        newBacklog = projected;
      }
      overflowRate = rejectedAtIngest + bufferOverflowRate;
      sustainedOverload = true;

      if (rejectedAtIngest > 0 && bufferOverflowRate > 0) {
        configErrors.push(
          `Queue Ingest & Buffer Overflow: Incoming writes (${Math.round(enqueueRate)}/s) exceed ingest limit (${Math.round(ingestCap)}/s) AND backlog fills ${Math.round(bufferCap).toLocaleString()} buffer (drain ${Math.round(allocatedDrainCap)}/s).`
        );
      } else if (rejectedAtIngest > 0) {
        configErrors.push(
          `Queue Ingest Limit Exceeded: Incoming writes (${Math.round(enqueueRate)}/s) exceed broker ingest rate (${Math.round(ingestCap)}/s), rejecting ${Math.round(rejectedAtIngest)}/s.`
        );
      } else {
        const rate = Math.max(1, acceptRate - allocatedDrainCap);
        const timeToFull = Math.max(1, Math.round(bufferCap / rate));
        configErrors.push(
          `Sustained Queue Overload: Accepted writes (${Math.round(acceptRate)}/s) exceed shared drain rate (${Math.round(allocatedDrainCap)}/s). Backlog grows +${Math.round(rate)}/s and fills the ${Math.round(bufferCap).toLocaleString()} buffer in ~${timeToFull}s!`
        );
      }
    }
  } else {
    const acceptRate = Math.min(enqueueRate, ingestCap);
    rejectedAtIngest = Math.max(0, enqueueRate - ingestCap);
    const availableMessages = prevDepth + acceptRate * dt;
    const maxDrainMessages = allocatedDrainCap * dt;
    const drainedMessages = Math.min(availableMessages, maxDrainMessages);
    drainedRate = drainedMessages / dt;
    const rawBacklog = Math.max(0, availableMessages - drainedMessages);
    const bufferOverflowMsgs = Math.max(0, rawBacklog - bufferCap);
    bufferOverflowRate = bufferOverflowMsgs / dt;
    // Phase 0 fix: stored backlog peak never exceeds bufferCapacity; excess is accounted in bufferDropped/droppedWrites
    newBacklog = Math.min(rawBacklog, bufferCap);
    overflowRate = rejectedAtIngest + bufferOverflowRate;
  }

  const alertStatus =
    rejectedAtIngest > 0 && bufferOverflowRate > 0
      ? 'INGEST_AND_BUFFER_OVERFLOW'
      : bufferOverflowRate > 0
        ? 'BUFFER_OVERFLOW'
        : rejectedAtIngest > 0
          ? 'INGEST_REJECTED'
          : netDelta > 0
            ? 'ACCUMULATING'
            : newBacklog > 0 || prevDepth > 0
              ? 'DRAINING'
              : 'HEALTHY';

  const alert =
    alertStatus !== 'HEALTHY' || overflowRate > 0 || netDelta > 0 || newBacklog > 0
      ? {
          nodeId: id,
          queueName: WEAPON_REGISTRY.MESSAGE_QUEUE.name,
          status: alertStatus,
          backlog: Math.round(newBacklog),
          bufferCapacity: Math.round(bufferCap),
          enqueueRate: Math.round(enqueueRate),
          ingestCap: Math.round(ingestCap),
          drainRate: Math.round(allocatedDrainCap),
          ingestRejected: Math.round(rejectedAtIngest),
          bufferDropped: Math.round(bufferOverflowRate),
          droppedWrites: Math.round(overflowRate),
          growthRate: Math.round(netDelta)
        }
      : null;

  const bufferUtilization = bufferCap > 0 ? newBacklog / bufferCap : 1.0;
  const loadRatio = Math.max(ingestRatio, bufferUtilization, overflowRate > 0 ? 1.25 : 0);

  return {
    drainedRate,
    newBacklog,
    overflowRate,
    sustainedOverload,
    ingestRatio,
    alert,
    loadRatio,
    queueMetrics: {
      backlog: newBacklog,
      bufferCapacity: bufferCap,
      enqueueRate,
      ingestCap,
      drainRate: drainedRate,
      drainCap: allocatedDrainCap,
      ingestRejected: rejectedAtIngest,
      bufferDropped: bufferOverflowRate,
      droppedWrites: overflowRate,
      hasConsumerPath: Boolean(hasConsumerPath)
    }
  };
}
