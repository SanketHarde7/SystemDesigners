import { WEAPON_REGISTRY } from '../constants/weapons';
import {
  ROUTING_TYPES,
  COMPUTE_TYPES,
  STORAGE_TYPES,
  QUEUE_TYPE_SET,
  CHAOS_ELIGIBLE_TYPES,
  validateWiringRules,
  buildGraphTopology
} from './graph';
import {
  getTierData,
  getNodeCapacity,
  getEffectiveCapacity,
  splitAcrossTargets
} from './components';
import { computeStorageCapacities, finalizeStorageMetrics } from './storage';
import { computeQueueBatchAllocation, stepQueueNode } from './queue';
import { evaluateChaosSpof, computeLatencyMs, computeErrorRate, buildNodeStatusMap } from './metrics';
import { extractRetryPolicy, evaluateTimeoutAndRetries } from './retries';

/**
 * Pure discrete-time simulation step.
 * Given a previous simulation state (or null for live canvas steady-state projection),
 * topology + workload inputs, and timestep dt (seconds), returns `{ state, metrics }`.
 */
export function step(state = null, inputs = {}, dt = 1) {
  const {
    nodes = [],
    connections = [],
    targetRps = 0,
    trafficProfile,
    requiresStrongConsistency = false,
    chaosVictimId = null
  } = inputs;

  let totalCost = 0;
  let totalPower = 0;
  const spofWarnings = [];
  const configErrors = [];
  const queueAlerts = [];

  nodes.forEach(node => {
    const reg = WEAPON_REGISTRY[node.type];
    if (!reg) return;
    const tierData = getTierData(node);
    const count = node.count || 1;
    totalCost += Math.round(reg.cost * (tierData.costMult || 1) * count);
    totalPower += Math.round(reg.power * (tierData.powerMult || 1) * count);
  });

  const graph = buildGraphTopology(nodes, connections);
  const {
    nodeMap,
    outAdj,
    validEdges,
    isolatedNodes,
    wiredGroups,
    ingressRoots,
    reachableIds,
    topoOrder,
    hasCycle,
    canReachTypes
  } = graph;

  if (isolatedNodes.length > 0) {
    spofWarnings.push(
      `${isolatedNodes.length} component(s) are UNWIRED! Drag a wire from Right Dot → Left Dot (or click Auto-Wire) so traffic can flow.`
    );
  }

  if (wiredGroups.length > 1) {
    configErrors.push(
      `Disconnected Architecture: Found ${wiredGroups.length} isolated component groups with no network path between them. Traffic from the entry layer cannot reach other islands!`
    );
  }

  const connectedButUnreachable = nodes.filter(
    n =>
      !reachableIds.has(n.id) &&
      (outAdj[n.id].length > 0 || graph.inAdj[n.id].length > 0)
  );
  if (connectedButUnreachable.length > 0 && wiredGroups.length <= 1) {
    configErrors.push(
      `Unreachable Component(s): ${connectedButUnreachable.length} wired node(s) have no incoming directed path from your Internet entry point.`
    );
  }

  if (hasCycle) {
    configErrors.push(
      'Routing Loop Detected: Directed wires contain a cycle. Remove circular backward wires so requests flow forward.'
    );
  }

  validateWiringRules(validEdges, nodeMap).forEach(err => configErrors.push(err));

  const activeNodes = nodes.filter(n => reachableIds.has(n.id));
  const byType = {};
  activeNodes.forEach(n => {
    if (!byType[n.type]) byType[n.type] = [];
    byType[n.type].push(n);
  });

  const sameLayerCounts = {
    CDN: (byType['CDN'] || []).length,
    FIREWALL: (byType['FIREWALL'] || []).length,
    LOAD_BALANCER: (byType['LOAD_BALANCER'] || []).length + (byType['API_GATEWAY'] || []).length,
    API_GATEWAY: (byType['LOAD_BALANCER'] || []).length + (byType['API_GATEWAY'] || []).length,
    SERVER: (byType['SERVER'] || []).length + (byType['LAMBDA'] || []).length,
    LAMBDA: (byType['SERVER'] || []).length + (byType['LAMBDA'] || []).length,
    DATABASE: (byType['DATABASE'] || []).length + (byType['SHARD_DB'] || []).length,
    SHARD_DB: (byType['DATABASE'] || []).length + (byType['SHARD_DB'] || []).length,
    CACHE: (byType['CACHE'] || []).length,
    SEARCH_ENGINE: (byType['SEARCH_ENGINE'] || []).length,
    OBJECT_STORAGE: (byType['OBJECT_STORAGE'] || []).length,
    MESSAGE_QUEUE: (byType['MESSAGE_QUEUE'] || []).length
  };

  const routingNodes = [...(byType['LOAD_BALANCER'] || []), ...(byType['API_GATEWAY'] || [])];
  const computeNodes = [...(byType['SERVER'] || []), ...(byType['LAMBDA'] || [])];
  const storageNodes = [...(byType['DATABASE'] || []), ...(byType['SHARD_DB'] || [])];
  const staticHandlers = [...(byType['CDN'] || []), ...(byType['OBJECT_STORAGE'] || [])];
  const reachableSql = byType['DATABASE'] || [];
  const reachableShard = byType['SHARD_DB'] || [];

  const {
    sqlReadCapacity,
    sqlPrimaryWriteCapacity,
    shardReadCapacity,
    shardWriteCapacity,
    shardNodeCaps
  } = computeStorageCapacities({
    reachableSql,
    reachableShard,
    chaosVictimId,
    requiresStrongConsistency,
    configErrors
  });

  let lbEfficiencyMult = 1.12;
  let hasIpHash = false;
  routingNodes.forEach(lb => {
    const algo = lb.routingAlgo || 'LEAST_CONN';
    if (algo === 'LEAST_CONN') lbEfficiencyMult = Math.max(lbEfficiencyMult, 1.18);
    if (algo === 'IP_HASH') hasIpHash = true;
  });

  const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0.0, bot: 0.0 };
  const incomingRps = targetRps;
  const totalStatic = incomingRps * (profile.static || 0);
  const totalBot = incomingRps * (profile.bot || 0);
  const totalRead = incomingRps * (profile.read ?? 0.7);
  const totalWrite = incomingRps * (profile.write ?? 0.3);

  const nodeFlow = {};
  nodes.forEach(n => {
    nodeFlow[n.id] = {
      read: 0,
      write: 0,
      static: 0,
      bot: 0,
      edgeStaticRead: 0,
      workerWrite: 0,
      totalIn: 0
    };
  });

  const edgeTraffic = {};
  const addEdgeFlow = (from, to, flowObj, kind = 'HTTP') => {
    const key = `${from}->${to}`;
    const rps =
      (flowObj.read || 0) +
      (flowObj.write || 0) +
      (flowObj.static || 0) +
      (flowObj.bot || 0) +
      (flowObj.workerWrite || 0);
    if (!edgeTraffic[key]) {
      edgeTraffic[key] = { rps: 0, readRps: 0, writeRps: 0, staticRps: 0, botRps: 0, kind };
    }
    edgeTraffic[key].rps += rps;
    edgeTraffic[key].readRps += flowObj.read || 0;
    edgeTraffic[key].writeRps += (flowObj.write || 0) + (flowObj.workerWrite || 0);
    edgeTraffic[key].staticRps += flowObj.static || 0;
    edgeTraffic[key].botRps += flowObj.bot || 0;
    edgeTraffic[key].kind = kind;

    const target = nodeFlow[to];
    if (target) {
      target.read += flowObj.read || 0;
      target.write += flowObj.write || 0;
      target.static += flowObj.static || 0;
      target.bot += flowObj.bot || 0;
      target.edgeStaticRead += flowObj.edgeStaticRead || 0;
      target.workerWrite += flowObj.workerWrite || 0;
    }
  };

  const cdnRoots = ingressRoots.filter(id => nodeMap[id].type === 'CDN');
  const fwRoots = ingressRoots.filter(id => nodeMap[id].type === 'FIREWALL');

  if (cdnRoots.length > 0 && fwRoots.length > 0) {
    const edgeReadPortion = totalRead * 0.3;
    const dynamicReadPortion = totalRead - edgeReadPortion;
    cdnRoots.forEach(id => {
      nodeFlow[id].static += totalStatic / cdnRoots.length;
      nodeFlow[id].read += edgeReadPortion / cdnRoots.length;
      nodeFlow[id].edgeStaticRead += edgeReadPortion / cdnRoots.length;
    });
    fwRoots.forEach(id => {
      nodeFlow[id].read += dynamicReadPortion / fwRoots.length;
      nodeFlow[id].write += totalWrite / fwRoots.length;
      nodeFlow[id].bot += totalBot / fwRoots.length;
    });
  } else if (ingressRoots.length > 0) {
    const share = 1 / ingressRoots.length;
    ingressRoots.forEach(id => {
      nodeFlow[id].read += totalRead * share;
      nodeFlow[id].write += totalWrite * share;
      nodeFlow[id].static += totalStatic * share;
      nodeFlow[id].bot += totalBot * share;
    });
  }

  let botFiltered = 0;
  let staticOffloaded = 0;
  let writeBufferActive = false;
  let netIncomingRps = 0;
  let routingTrafficTotal = 0;
  let peakLbLoad = 0;
  let peakServerLoad = 0;
  let readsToDatabase = 0;
  let writesToDatabase = 0;
  let totalEffectiveComputeCapacity = 0;
  let effectiveCacheHitWeightedSum = 0;
  let totalReadIntoCacheOrCompute = 0;
  let queueBacklogPeak = 0;
  let totalDroppedWrites = 0;
  let anyQueueIngestOverload = false;
  let maxQueueIngestRatio = 0;
  let anySustainedQueueOverload = false;
  let maxEventualConsistencyLatencySave = 0;

  const perNodeLoadRatio = {};
  const nextQueueDepths = {};
  const nodeQueueMetrics = {};
  const nextTickStep = Math.max(0.1, dt);
  let anyComputeMissingStorage = false;
  const dbArrivals = {};

  const pools = {
    remainingSqlWritePool: sqlPrimaryWriteCapacity,
    remainingShardWritePool: {}
  };
  reachableShard.forEach(sdb => {
    pools.remainingShardWritePool[sdb.id] = shardNodeCaps[sdb.id]?.writeCap || 0;
  });
  let directSyncPoolDeducted = false;

  const deductDirectSyncWritesBeforeQueues = () => {
    if (directSyncPoolDeducted) return;
    directSyncPoolDeducted = true;
    reachableSql.forEach(db => {
      const flow = nodeFlow[db.id];
      const syncW = (flow?.write || 0) + (flow?.workerWrite || 0);
      pools.remainingSqlWritePool = Math.max(0, pools.remainingSqlWritePool - syncW);
    });
    reachableShard.forEach(sdb => {
      const flow = nodeFlow[sdb.id];
      const syncW = (flow?.write || 0) + (flow?.workerWrite || 0);
      pools.remainingShardWritePool[sdb.id] = Math.max(
        0,
        (pools.remainingShardWritePool[sdb.id] || 0) - syncW
      );
    });
  };

  let precomputedQueuePlan = {};

  for (let idx = 0; idx < topoOrder.length; idx++) {
    const id = topoOrder[idx];
    const node = nodeMap[id];
    const flow = nodeFlow[id];
    if (!node || !flow) continue;

    const totalIn = flow.read + flow.write + flow.static + flow.bot + flow.workerWrite;
    flow.totalIn = totalIn;
    const tierData = getTierData(node);
    const count = node.count || 1;
    const outTargets = (outAdj[id] || []).filter(t => reachableIds.has(t));

    if (node.type === 'CDN') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.CDN, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;

      const offloadRate = tierData.staticOffload || 0.75;
      const offStatic = flow.static * offloadRate;
      const remStatic = flow.static - offStatic;

      let offRead = 0;
      if (flow.edgeStaticRead > 0) {
        const directEdgeOffload = Math.min(flow.read, flow.edgeStaticRead) * offloadRate;
        const leftoverRead = Math.max(0, flow.read - flow.edgeStaticRead) * (offloadRate * 0.3);
        offRead = directEdgeOffload + leftoverRead;
      } else {
        offRead = flow.read * (offloadRate * 0.3);
      }
      const remRead = flow.read - offRead;
      staticOffloaded += offStatic + offRead;

      const originObjTargets = outTargets.filter(t => nodeMap[t].type === 'OBJECT_STORAGE');
      const forwardTargets = outTargets.filter(t => nodeMap[t].type !== 'OBJECT_STORAGE');

      if (originObjTargets.length > 0) {
        const splits = splitAcrossTargets(
          originObjTargets,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          false
        );
        splits.forEach(s => addEdgeFlow(id, s.id, { static: remStatic * s.share }, 'ORIGIN'));
      }

      const staticLeftForMain = originObjTargets.length > 0 ? 0 : remStatic;
      if (forwardTargets.length > 0) {
        const splits = splitAcrossTargets(
          forwardTargets,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        splits.forEach(s =>
          addEdgeFlow(
            id,
            s.id,
            {
              read: remRead * s.share,
              write: flow.write * s.share,
              static: staticLeftForMain * s.share,
              bot: flow.bot * s.share
            },
            'HTTP'
          )
        );
      } else {
        netIncomingRps += remRead + flow.write + staticLeftForMain + flow.bot;
      }
      continue;
    }

    if (node.type === 'FIREWALL') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.FIREWALL, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;

      const filterRate = tierData.botFilterRate || 0.75;
      const blockedBots = flow.bot * filterRate;
      const remBot = flow.bot - blockedBots;
      const blockedReads = flow.read * 0.08;
      const remRead = flow.read - blockedReads;
      botFiltered += blockedBots;

      if (outTargets.length > 0) {
        const splits = splitAcrossTargets(outTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        splits.forEach(s =>
          addEdgeFlow(
            id,
            s.id,
            {
              read: remRead * s.share,
              write: flow.write * s.share,
              static: flow.static * s.share,
              bot: remBot * s.share
            },
            'CLEAN'
          )
        );
      } else {
        netIncomingRps += remRead + flow.write + flow.static + remBot;
      }
      continue;
    }

    if (ROUTING_TYPES.has(node.type)) {
      const cap = getEffectiveCapacity(node, sameLayerCounts[node.type], chaosVictimId).rpsCap;
      const ratio = cap > 0 ? totalIn / cap : 999;
      perNodeLoadRatio[id] = ratio;
      peakLbLoad = Math.max(peakLbLoad, ratio);
      routingTrafficTotal += totalIn;

      const validForward = outTargets.filter(t => !STORAGE_TYPES.has(nodeMap[t].type));
      const useCapWeight = (node.routingAlgo || 'LEAST_CONN') === 'LEAST_CONN';
      const splits = splitAcrossTargets(
        validForward,
        nodeMap,
        sameLayerCounts,
        chaosVictimId,
        useCapWeight
      );
      splits.forEach(s =>
        addEdgeFlow(
          id,
          s.id,
          {
            read: flow.read * s.share,
            write: flow.write * s.share,
            static: flow.static * s.share,
            bot: flow.bot * s.share
          },
          'HTTP'
        )
      );
      continue;
    }

    if (COMPUTE_TYPES.has(node.type)) {
      const httpTotal = flow.read + flow.write + flow.static + flow.bot;
      netIncomingRps += httpTotal;

      const objTargets = outTargets.filter(t => nodeMap[t].type === 'OBJECT_STORAGE');
      const cacheTargets = outTargets.filter(
        t => nodeMap[t].type === 'CACHE' || nodeMap[t].type === 'SEARCH_ENGINE'
      );
      const queueTargets = outTargets.filter(t => nodeMap[t].type === 'MESSAGE_QUEUE');
      const dbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      const downstreamCompute = outTargets.filter(t => COMPUTE_TYPES.has(nodeMap[t].type));

      let objOffloadedHere = 0;
      if (objTargets.length > 0 && flow.static > 0) {
        let bestObjOffload = 0;
        objTargets.forEach(tid => {
          const ot = getTierData(nodeMap[tid]);
          bestObjOffload = Math.max(bestObjOffload, ot.staticOffload || 0.65);
        });
        objOffloadedHere = flow.static * bestObjOffload;
        staticOffloaded += objOffloadedHere;
        const splits = splitAcrossTargets(objTargets, nodeMap, sameLayerCounts, chaosVictimId, false);
        splits.forEach(s => addEdgeFlow(id, s.id, { static: flow.static * s.share }, 'STATIC'));
      }

      let localCacheHit = 0;
      let localWriteAmp = 1.0;
      if (cacheTargets.length > 0) {
        cacheTargets.forEach(cid => {
          const cNode = nodeMap[cid];
          const cTier = getTierData(cNode);
          const eviction = cNode.evictionPolicy || 'LRU';
          const strategy = cNode.cacheStrategy || 'CACHE_ASIDE';
          const countBonus = ((cNode.count || 1) - 1) * 0.05;
          let effectiveHit = Math.min(0.97, (cTier.hitRate || 0.65) + countBonus);

          if (eviction === 'NO_EVICTION' && incomingRps >= 3000) {
            effectiveHit = 0.25;
            configErrors.push(
              'Redis Cache OOM Error: Eviction Policy is set to "NO_EVICTION"! RAM filled up and new keys are rejected. Switch to LRU or LFU.'
            );
          } else if (eviction === 'LFU') {
            effectiveHit = Math.min(0.98, effectiveHit + 0.03);
          }

          if (strategy === 'WRITE_BACK') {
            localWriteAmp = 0.65;
            if (requiresStrongConsistency) {
              configErrors.push(
                'Data Loss Risk: Write-Back Cache buffers financial writes in volatile RAM! Switch Cache Strategy to Cache-Aside or Write-Through.'
              );
            }
          } else if (strategy === 'WRITE_THROUGH') {
            localWriteAmp = 1.08;
            effectiveHit = Math.min(0.98, effectiveHit + 0.04);
          }

          localCacheHit = 1 - (1 - localCacheHit) * (1 - effectiveHit);
        });

        const cSplits = splitAcrossTargets(cacheTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        cSplits.forEach(s => addEdgeFlow(id, s.id, { read: flow.read * s.share }, 'CACHE'));
      }

      if (flow.read > 0) {
        totalReadIntoCacheOrCompute += flow.read;
        effectiveCacheHitWeightedSum += flow.read * localCacheHit;
      }

      let statefulPenalty = 1.0;
      if (node.stateful && count > 1) {
        if (!hasIpHash) {
          statefulPenalty = 0.65;
          configErrors.push(
            'Session Broken: EC2 Cluster is STATEFUL with multiple replicas, but Load Balancer is not using IP-Hash! Switch EC2 to Stateless (recommended) or LB to IP-Hash.'
          );
        } else {
          statefulPenalty = 0.85;
        }
      }

      const baseCap = getEffectiveCapacity(node, sameLayerCounts[node.type], chaosVictimId).rpsCap;
      let effCap = baseCap * statefulPenalty;
      if (routingNodes.length > 0) {
        effCap *= lbEfficiencyMult;
      } else if (count > 1 || computeNodes.length > 1) {
        effCap *= 0.88;
      }
      if (localCacheHit > 0) {
        effCap *= 1 + localCacheHit * 0.25;
      }
      if (queueTargets.length > 0) {
        effCap *= 1.15;
      }

      const weightedBotCompute = flow.bot * 2.0;
      const computeWork = Math.max(0, totalIn - objOffloadedHere + (weightedBotCompute - flow.bot));
      totalEffectiveComputeCapacity += effCap;
      const ratio = effCap > 0 ? computeWork / effCap : 999;
      perNodeLoadRatio[id] = ratio;
      peakServerLoad = Math.max(peakServerLoad, ratio);

      const readMisses = flow.read * (1 - localCacheHit);
      const amplifiedWrites = flow.write * localWriteAmp + flow.workerWrite;
      const cachesWithDbPath = cacheTargets.filter(cid =>
        (outAdj[cid] || []).some(t => STORAGE_TYPES.has(nodeMap[t].type))
      );

      if (queueTargets.length > 0) {
        if (flow.write * localWriteAmp > 0) {
          const qSplits = splitAcrossTargets(
            queueTargets,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          qSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: flow.write * localWriteAmp * s.share }, 'ASYNC')
          );
        }

        if (flow.workerWrite > 0 && dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: flow.workerWrite * s.share }, 'DB')
          );
        }
      } else if (dbTargets.length > 0) {
        if (amplifiedWrites > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'DB')
          );
        }
      } else if (downstreamCompute.length > 0) {
        const mSplits = splitAcrossTargets(
          downstreamCompute,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        mSplits.forEach(s =>
          addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'RPC')
        );
      }

      const syncComputeTargets = downstreamCompute.filter(cid =>
        canReachTypes(cid, STORAGE_TYPES, QUEUE_TYPE_SET)
      );

      if (flow.read > 0 || readMisses > 0) {
        if (dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'DB_READ')
          );
        } else if (cachesWithDbPath.length > 0) {
          cachesWithDbPath.forEach(cid => {
            nodeFlow[cid].forwardReadMiss =
              (nodeFlow[cid].forwardReadMiss || 0) + readMisses / cachesWithDbPath.length;
          });
        } else if (syncComputeTargets.length > 0) {
          const rSplits = splitAcrossTargets(
            syncComputeTargets,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          rSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'RPC')
          );
        } else {
          anyComputeMissingStorage = true;
        }
      } else if (
        amplifiedWrites > 0 &&
        queueTargets.length === 0 &&
        dbTargets.length === 0 &&
        downstreamCompute.length === 0
      ) {
        anyComputeMissingStorage = true;
      }

      if (
        outTargets.length > 0 &&
        !canReachTypes(id, STORAGE_TYPES) &&
        !canReachTypes(id, new Set(['OBJECT_STORAGE', 'SEARCH_ENGINE']))
      ) {
        anyComputeMissingStorage = true;
      }
      continue;
    }

    if (node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts[node.type], chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? flow.read / cap : 1.0;

      const dbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      if (dbTargets.length > 0 && (flow.forwardReadMiss || 0) > 0) {
        const splits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        splits.forEach(s =>
          addEdgeFlow(id, s.id, { read: flow.forwardReadMiss * s.share }, 'CACHE_MISS')
        );
      }
      continue;
    }

    if (node.type === 'OBJECT_STORAGE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.OBJECT_STORAGE, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;
      continue;
    }

    if (node.type === 'MESSAGE_QUEUE') {
      writeBufferActive = true;
      if (!precomputedQueuePlan[id]) {
        deductDirectSyncWritesBeforeQueues();
        const batchQueues = [];
        for (let j = idx; j < topoOrder.length; j++) {
          const nid = topoOrder[j];
          if (nodeMap[nid]?.type !== 'MESSAGE_QUEUE') break;
          if (!precomputedQueuePlan[nid]) batchQueues.push(nid);
        }
        const batchResult = computeQueueBatchAllocation({
          batchQueues,
          nodeMap,
          nodeFlow,
          outAdj,
          reachableIds,
          sameLayerCounts,
          chaosVictimId,
          simState: state,
          dt: nextTickStep,
          pools
        });
        precomputedQueuePlan = { ...precomputedQueuePlan, ...batchResult };
      }

      const plan = precomputedQueuePlan[id];
      const qRes = stepQueueNode({
        id,
        plan,
        simState: state,
        dt: nextTickStep,
        requiresStrongConsistency,
        configErrors
      });

      maxQueueIngestRatio = Math.max(maxQueueIngestRatio, qRes.ingestRatio);
      if (qRes.ingestRatio > 1.05) anyQueueIngestOverload = true;
      if (qRes.sustainedOverload) anySustainedQueueOverload = true;
      totalDroppedWrites += qRes.overflowRate;
      if (qRes.alert) queueAlerts.push(qRes.alert);

      nextQueueDepths[id] = qRes.newBacklog;
      nodeQueueMetrics[id] = qRes.queueMetrics;
      queueBacklogPeak = Math.max(queueBacklogPeak, qRes.newBacklog);
      perNodeLoadRatio[id] = qRes.loadRatio;

      const workerTargets = outTargets.filter(t => COMPUTE_TYPES.has(nodeMap[t].type));
      const directDbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      if (workerTargets.length > 0) {
        const wSplits = splitAcrossTargets(
          workerTargets,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        wSplits.forEach(s =>
          addEdgeFlow(id, s.id, { workerWrite: qRes.drainedRate * s.share }, 'CONSUME')
        );
      } else if (directDbTargets.length > 0) {
        const dSplits = splitAcrossTargets(
          directDbTargets,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        dSplits.forEach(s =>
          addEdgeFlow(id, s.id, { write: qRes.drainedRate * s.share }, 'DB')
        );
      }
      continue;
    }

    if (STORAGE_TYPES.has(node.type)) {
      const incomingReads = flow.read;
      const incomingWrites = flow.write + flow.workerWrite;
      dbArrivals[id] = { read: incomingReads, write: incomingWrites };
      readsToDatabase += incomingReads;
      writesToDatabase += incomingWrites;
      if ((node.consistencyMode || 'STRONG') === 'EVENTUAL') {
        maxEventualConsistencyLatencySave = 4;
      }
    }
  }

  const { dbReadCapacity, dbWriteCapacity, replicationLagMs } = finalizeStorageMetrics({
    reachableSql,
    reachableShard,
    shardNodeCaps,
    dbArrivals,
    sqlReadCapacity,
    sqlPrimaryWriteCapacity,
    shardReadCapacity,
    shardWriteCapacity,
    perNodeLoadRatio
  });

  if (computeNodes.length === 0) {
    configErrors.push(
      'No Reachable Compute: Traffic from your entry point never reaches an EC2 Server or Serverless Lambda.'
    );
  }
  if (storageNodes.length === 0) {
    configErrors.push(
      'No Reachable Storage: Requests cannot reach a Database or Sharded DB along your wired path.'
    );
  } else if (anyComputeMissingStorage) {
    configErrors.push(
      'Broken Data Path: Compute node has no synchronous route for read misses (queues carry writes only) or writes to reach persistent Storage.'
    );
  }

  const cacheHitRate =
    totalReadIntoCacheOrCompute > 0
      ? effectiveCacheHitWeightedSum / totalReadIntoCacheOrCompute
      : 0;

  const baseServerLoad = computeNodes.length > 0 ? peakServerLoad : 999;
  const baseReadLoad = dbReadCapacity > 0 ? readsToDatabase / dbReadCapacity : 999;
  const baseWriteLoad = dbWriteCapacity > 0 ? writesToDatabase / dbWriteCapacity : 999;
  const baseDbLoad = storageNodes.length > 0 ? Math.max(baseReadLoad, baseWriteLoad) : 999;
  const lbLoad = routingNodes.length > 0 ? peakLbLoad : 0;

  const retryPolicy = extractRetryPolicy(activeNodes);
  const serverMaxConnections = computeNodes.reduce(
    (sum, n) =>
      sum + (getEffectiveCapacity(n, sameLayerCounts[n.type], chaosVictimId).maxConnections || 0),
    0
  );
  const dbTrafficShare =
    netIncomingRps > 0
      ? Math.min(1, (readsToDatabase + writesToDatabase) / netIncomingRps)
      : 1.0;
  const dbAttemptCap =
    storageNodes.length > 0 && baseDbLoad > 0 && baseDbLoad < 999 && netIncomingRps > 0
      ? netIncomingRps / baseDbLoad
      : dbReadCapacity + dbWriteCapacity;

  const retryOutcome =
    computeNodes.length > 0 && storageNodes.length > 0 && !anyComputeMissingStorage
      ? evaluateTimeoutAndRetries({
          prevState: state,
          policy: retryPolicy,
          userRps: netIncomingRps,
          writeRps: writesToDatabase,
          computeCap: totalEffectiveComputeCapacity,
          dbAttemptCap,
          maxConnections: serverMaxConnections,
          dbTrafficShare,
          faults: inputs.faults,
          dt: nextTickStep,
          requiresStrongConsistency
        })
      : evaluateTimeoutAndRetries({
          prevState: state,
          policy: retryPolicy,
          userRps: 0,
          writeRps: 0,
          computeCap: 1,
          dbAttemptCap: 1,
          maxConnections: serverMaxConnections || 1,
          dbTrafficShare: 1.0,
          faults: inputs.faults,
          dt: nextTickStep,
          requiresStrongConsistency
        });

  if (retryOutcome.active) {
    const dbScale = retryOutcome.effectiveDbRpsScale;
    const poolRatio = retryOutcome.connectionPoolLoad || 0;
    computeNodes.forEach(n => {
      if (perNodeLoadRatio[n.id] !== undefined) {
        perNodeLoadRatio[n.id] = Math.max(
          perNodeLoadRatio[n.id] * retryOutcome.effectiveComputeRpsScale,
          poolRatio
        );
      }
    });
    storageNodes.forEach(n => {
      if (perNodeLoadRatio[n.id] !== undefined) {
        perNodeLoadRatio[n.id] *= dbScale;
      }
    });
    const RETRY_SCALED_EDGE_KINDS = new Set(['DB', 'DB_READ', 'CACHE', 'CACHE_MISS', 'RPC']);
    const admittedRatio =
      netIncomingRps > 0
        ? Math.max(
            0,
            (netIncomingRps - (retryOutcome.shedRps || 0) - (retryOutcome.rejectedByBreakerRps || 0)) /
              netIncomingRps
          )
        : 1;
    Object.entries(edgeTraffic).forEach(([edgeKey, edge]) => {
      const [fromId, toId] = edgeKey.split('->');
      if (RETRY_SCALED_EDGE_KINDS.has(edge.kind)) {
        const prevRps = edge.rps || 0;
        const nextRps = prevRps * dbScale;
        edge.rps = nextRps;
        edge.readRps = (edge.readRps || 0) * dbScale;
        edge.writeRps = (edge.writeRps || 0) * dbScale;
        edge.attemptMultiplier = retryOutcome.attemptMultiplier;
        edge.retryRps =
          retryOutcome.attemptMultiplier > 1.05
            ? Math.max(0, Math.round(nextRps - prevRps * admittedRatio))
            : 0;
        edge.failedRps = Math.round(nextRps * (retryOutcome.attemptFailProb || 0));
        edge.circuitBreakerBlocked = retryOutcome.circuitBreakerState === 'OPEN';
        if (nodeFlow[toId]) {
          nodeFlow[toId].totalIn = Math.max(0, (nodeFlow[toId].totalIn || 0) + (nextRps - prevRps));
        }
      } else if (COMPUTE_TYPES.has(nodeMap[toId]?.type)) {
        edge.shedRps = retryOutcome.shedRps || 0;
        edge.rejectedByBreakerRps = retryOutcome.rejectedByBreakerRps || 0;
        edge.failedRps = retryOutcome.failedRps || 0;
      }
      if (COMPUTE_TYPES.has(nodeMap[fromId]?.type) && !RETRY_SCALED_EDGE_KINDS.has(edge.kind)) {
        edge.circuitBreakerBlocked = retryOutcome.circuitBreakerState === 'OPEN';
      }
    });
    retryOutcome.configErrors.forEach(err => configErrors.push(err));
  }

  const serverLoad =
    computeNodes.length > 0
      ? Math.max(
          baseServerLoad * retryOutcome.effectiveComputeRpsScale,
          retryOutcome.active ? retryOutcome.connectionPoolLoad || 0 : 0
        )
      : 999;
  const readLoad = baseReadLoad * retryOutcome.effectiveDbRpsScale;
  const writeLoad = baseWriteLoad * retryOutcome.effectiveDbRpsScale;
  const dbLoad = storageNodes.length > 0 ? Math.max(readLoad, writeLoad) : 999;

  const chaosSpofFailed = evaluateChaosSpof({
    chaosVictimId,
    reachableIds,
    nodeMap,
    routingNodes,
    computeNodes,
    reachableSql,
    reachableShard,
    cacheNodes: byType['CACHE'] || [],
    configErrors
  });

  const hasSPOF =
    computeNodes.length === 0 ||
    storageNodes.length === 0 ||
    isolatedNodes.length > 0 ||
    connectedButUnreachable.length > 0 ||
    wiredGroups.length > 1 ||
    anyComputeMissingStorage ||
    anyQueueIngestOverload ||
    anySustainedQueueOverload ||
    totalDroppedWrites > 0 ||
    chaosSpofFailed ||
    configErrors.length > 0;

  const baseLatencyMs = computeLatencyMs({
    serverLoad,
    dbLoad,
    maxQueueIngestRatio,
    cacheHitRate,
    hasStaticHandlers: staticHandlers.length > 0,
    hasCompute: computeNodes.length > 0,
    hasStorage: storageNodes.length > 0,
    anyComputeMissingStorage,
    eventualLatencySave: maxEventualConsistencyLatencySave
  });

  const latencyMs =
    !computeNodes.length || !storageNodes.length || anyComputeMissingStorage
      ? 999
      : retryOutcome.circuitBreakerState === 'OPEN'
        ? 8
        : retryOutcome.active
          ? Math.max(baseLatencyMs, retryOutcome.attemptLatencyMs)
          : baseLatencyMs;

  const baseErrorRate = computeErrorRate({
    targetRps,
    serverLoad,
    dbLoad,
    lbLoad,
    droppedWrites: totalDroppedWrites,
    hasCompute: computeNodes.length > 0,
    hasStorage: storageNodes.length > 0,
    anyComputeMissingStorage,
    wiredGroupCount: wiredGroups.length,
    hasCycle
  });

  const errorRate = retryOutcome.active
    ? Math.max(baseErrorRate, 1 - retryOutcome.successRate)
    : baseErrorRate;

  const nodeStatus = buildNodeStatusMap({
    nodes,
    reachableIds,
    perNodeLoadRatio,
    chaosVictimId,
    chaosSpofFailed,
    nodeQueueMetrics,
    nodeFlow,
    retryOutcome,
    errorRate
  });

  if (computeNodes.length === 0 && routingTrafficTotal > 0) {
    netIncomingRps = routingTrafficTotal;
  }

  const totalQueueBufferCapacity = Object.values(nodeQueueMetrics).reduce(
    (sum, q) => sum + (q.bufferCapacity || 0),
    0
  );

  const nextState = {
    queueDepths: nextQueueDepths,
    droppedWrites: totalDroppedWrites,
    replicationLagMs,
    elapsedSec: (state?.elapsedSec || 0) + nextTickStep,
    retryState: retryOutcome.nextRetryState
  };

  const hasBrokenPath = computeNodes.length === 0 || storageNodes.length === 0 || anyComputeMissingStorage;
  const successRate = hasBrokenPath
    ? 0
    : Number((1 - errorRate).toFixed(4));
  const goodput = Math.round(
    retryOutcome.active ? Math.min(retryOutcome.goodput, targetRps * successRate) : targetRps * successRate
  );

  return {
    state: nextState,
    metrics: {
      totalCost,
      totalPower,
      hasSPOF,
      hasBrokenPath,
      spofWarnings,
      configErrors,
      unconnectedCount: isolatedNodes.length + connectedButUnreachable.length,
      serverLoad,
      dbLoad,
      lbLoad,
      latencyMs,
      errorRate,
      successRate,
      goodput,
      failedRps: retryOutcome.active
        ? retryOutcome.failedRps ?? Math.max(0, Math.round(targetRps - goodput))
        : Math.max(0, Math.round(targetRps - goodput)),
      retryRps: retryOutcome.active ? retryOutcome.retryRps ?? 0 : 0,
      timeoutMs: retryOutcome.timeoutMs,
      maxRetries: retryOutcome.maxRetries,
      attemptMultiplier: retryOutcome.attemptMultiplier,
      totalAttemptsRps: retryOutcome.active
        ? retryOutcome.totalAttemptsRps
        : Math.round(netIncomingRps),
      timeoutRate: retryOutcome.timeoutRate,
      shedRps: retryOutcome.shedRps,
      rejectedByBreakerRps: retryOutcome.rejectedByBreakerRps,
      inFlightConnections: retryOutcome.inFlightConnections ?? Math.round(netIncomingRps * 0.03),
      maxConnections: retryOutcome.maxConnections ?? serverMaxConnections,
      connectionPoolLoad: retryOutcome.connectionPoolLoad ?? 0,
      poolExhausted: Boolean(retryOutcome.poolExhausted),
      duplicateCharges: retryOutcome.duplicateCharges,
      cumulativeDuplicateCharges: Math.round(
        retryOutcome.nextRetryState?.duplicateChargesTotal || 0
      ),
      circuitBreakerState: retryOutcome.circuitBreakerState,
      cacheHitRate,
      botFiltered,
      staticOffloaded,
      writeBufferActive,
      netIncomingRps,
      nodeStatus,
      edgeTraffic,
      queueAlerts,
      queueBacklogPeak: Math.round(queueBacklogPeak),
      totalQueueBufferCapacity: Math.round(totalQueueBufferCapacity),
      droppedWrites: Math.round(totalDroppedWrites),
      replicationLagMs,
      nextSimState: nextState
    }
  };
}

export function solveNetworkTopology({
  simState = null,
  dt = 1,
  ...rest
}) {
  return step(simState, rest, dt).metrics;
}

export { getNodeCapacity, CHAOS_ELIGIBLE_TYPES };
