import { WEAPON_REGISTRY } from '../constants/weapons';
import {
  USER_NODE_ID,
  ROUTING_TYPES,
  COMPUTE_TYPES,
  WORKER_TYPES,
  STORAGE_TYPES,
  QUEUE_TYPE_SET,
  FAST_DATA_TYPES,
  CHAOS_ELIGIBLE_TYPES,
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
import { buildNodeMetricsSnapshot } from './observability';
import { collapseGroupedNodes, expandSimulationResults } from './groups';

/**
 * Pure discrete-time simulation step.
 * Automatically collapses sibling UI cards sharing a `groupId` into logical counted nodes
 * before simulation and spreads results evenly back onto individual cards afterward.
 */
export function step(state = null, inputs = {}, dt = 1) {
  const rawNodes = inputs.nodes || [];
  const rawConnections = inputs.connections || [];
  const plan = collapseGroupedNodes(rawNodes, rawConnections);

  if (plan.isIdentity) {
    return runStepCore(state, inputs, dt);
  }

  const mappedChaosVictim = inputs.chaosVictimId
    ? plan.uiToLogicalId[inputs.chaosVictimId] || inputs.chaosVictimId
    : null;

  const coreResult = runStepCore(
    state,
    {
      ...inputs,
      nodes: plan.logicalNodes,
      connections: plan.logicalConnections,
      chaosVictimId: mappedChaosVictim
    },
    dt
  );

  return {
    state: coreResult.state,
    metrics: expandSimulationResults(coreResult.metrics, plan, rawNodes, rawConnections)
  };
}

function runStepCore(state = null, inputs = {}, dt = 1) {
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
    dagOutAdj,
    isolatedNodes,
    wiredGroups,
    ingressRoots,
    userConnectedIn,
    userConnectedOut,
    reachableIds,
    cycleNodeIds,
    cycleEdgeKeys,
    hasUpstreamRouting,
    hasUpstreamCompute,
    topoOrder,
    hasCycle,
    canReachTypes
  } = graph;

  const connectedButUnreachable = nodes.filter(
    n =>
      !reachableIds.has(n.id) &&
      (outAdj[n.id].length > 0 || graph.inAdj[n.id].length > 0)
  );

  const activeNodes = nodes.filter(n => reachableIds.has(n.id));
  const byType = {};
  activeNodes.forEach(n => {
    if (!byType[n.type]) byType[n.type] = [];
    byType[n.type].push(n);
  });

  const sameLayerCounts = {
    CDN: (byType['CDN'] || []).length,
    FIREWALL: (byType['FIREWALL'] || []).length,
    LOAD_BALANCER:
      (byType['LOAD_BALANCER'] || []).length +
      (byType['API_GATEWAY'] || []).length +
      (byType['REVERSE_PROXY'] || []).length,
    API_GATEWAY:
      (byType['LOAD_BALANCER'] || []).length +
      (byType['API_GATEWAY'] || []).length +
      (byType['REVERSE_PROXY'] || []).length,
    REVERSE_PROXY:
      (byType['LOAD_BALANCER'] || []).length +
      (byType['API_GATEWAY'] || []).length +
      (byType['REVERSE_PROXY'] || []).length,
    SERVER: (byType['SERVER'] || []).length + (byType['LAMBDA'] || []).length,
    LAMBDA: (byType['SERVER'] || []).length + (byType['LAMBDA'] || []).length,
    WORKER: (byType['WORKER'] || []).length,
    DATABASE: (byType['DATABASE'] || []).length + (byType['SHARD_DB'] || []).length,
    SHARD_DB: (byType['DATABASE'] || []).length + (byType['SHARD_DB'] || []).length,
    CACHE: (byType['CACHE'] || []).length,
    SEARCH_ENGINE: (byType['SEARCH_ENGINE'] || []).length,
    OBJECT_STORAGE: (byType['OBJECT_STORAGE'] || []).length,
    MESSAGE_QUEUE: (byType['MESSAGE_QUEUE'] || []).length
  };

  const routingNodes = [
    ...(byType['LOAD_BALANCER'] || []),
    ...(byType['API_GATEWAY'] || []),
    ...(byType['REVERSE_PROXY'] || [])
  ];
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
  const nodeOutFlow = {};
  const userIngressByNode = {};
  nodes.forEach(n => {
    nodeFlow[n.id] = {
      read: 0,
      write: 0,
      static: 0,
      bot: 0,
      edgeStaticRead: 0,
      workerWrite: 0,
      computedIn: 0,
      uncomputedIn: 0,
      totalIn: 0
    };
    nodeOutFlow[n.id] = 0;
  });

  const edgeTraffic = {};
  const addEdgeFlow = (from, to, flowObj, kind = 'HTTP', isComputed = false) => {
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
    nodeOutFlow[from] = (nodeOutFlow[from] || 0) + rps;

    const target = nodeFlow[to];
    if (target) {
      target.read += flowObj.read || 0;
      target.write += flowObj.write || 0;
      target.static += flowObj.static || 0;
      target.bot += flowObj.bot || 0;
      target.edgeStaticRead += flowObj.edgeStaticRead || 0;
      target.workerWrite += flowObj.workerWrite || 0;
      if (isComputed) target.computedIn += rps;
      else target.uncomputedIn += rps;
    }
  };

  const cdnRoots = ingressRoots.filter(id => nodeMap[id].type === 'CDN');
  const fwRoots = ingressRoots.filter(id => nodeMap[id].type === 'FIREWALL');
  const unevenComputeMap = {};
  const sessionBrokenNodes = new Set();
  const cacheOomNodes = new Set();
  const writeBackRiskNodes = new Set();
  const cacheMissNoOrigin = new Set();
  const cacheHitByNode = {};
  const cacheEvictionsByNode = {};
  const cacheStampedeByNode = {};
  const uncomputedProxyByNode = {};
  const uncomputedStorageByNode = {};
  const cycleDropByNode = {};
  const syncQueueWaitByNode = {};

  if (cdnRoots.length > 0 && fwRoots.length > 0) {
    const edgeReadPortion = totalRead * 0.3;
    const dynamicReadPortion = totalRead - edgeReadPortion;
    cdnRoots.forEach(id => {
      const staticAdd = totalStatic / cdnRoots.length;
      const readAdd = edgeReadPortion / cdnRoots.length;
      nodeFlow[id].static += staticAdd;
      nodeFlow[id].read += readAdd;
      nodeFlow[id].edgeStaticRead += readAdd;
      nodeFlow[id].uncomputedIn += staticAdd + readAdd;
      userIngressByNode[id] = (userIngressByNode[id] || 0) + staticAdd + readAdd;
      edgeTraffic[`${USER_NODE_ID}->${id}`] = {
        rps: staticAdd + readAdd,
        readRps: readAdd,
        writeRps: 0,
        staticRps: staticAdd,
        botRps: 0,
        kind: 'INGRESS'
      };
    });
    fwRoots.forEach(id => {
      const readAdd = dynamicReadPortion / fwRoots.length;
      const writeAdd = totalWrite / fwRoots.length;
      const botAdd = totalBot / fwRoots.length;
      nodeFlow[id].read += readAdd;
      nodeFlow[id].write += writeAdd;
      nodeFlow[id].bot += botAdd;
      nodeFlow[id].uncomputedIn += readAdd + writeAdd + botAdd;
      userIngressByNode[id] = (userIngressByNode[id] || 0) + readAdd + writeAdd + botAdd;
      edgeTraffic[`${USER_NODE_ID}->${id}`] = {
        rps: readAdd + writeAdd + botAdd,
        readRps: readAdd,
        writeRps: writeAdd,
        staticRps: 0,
        botRps: botAdd,
        kind: 'INGRESS'
      };
    });
  } else if (ingressRoots.length > 0) {
    const allComputeRoots =
      ingressRoots.length > 1 && ingressRoots.every(id => COMPUTE_TYPES.has(nodeMap[id].type));
    const orderedRoots = [...ingressRoots].sort();
    const rawWeights = allComputeRoots
      ? orderedRoots.map((_, i) => Math.pow(0.28, i))
      : orderedRoots.map(() => 1);
    const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
    orderedRoots.forEach((id, idx) => {
      const share = rawWeights[idx] / weightSum;
      const addTot = (totalRead + totalWrite + totalStatic + totalBot) * share;
      nodeFlow[id].read += totalRead * share;
      nodeFlow[id].write += totalWrite * share;
      nodeFlow[id].static += totalStatic * share;
      nodeFlow[id].bot += totalBot * share;
      nodeFlow[id].uncomputedIn += addTot;
      userIngressByNode[id] = (userIngressByNode[id] || 0) + addTot;
      edgeTraffic[`${USER_NODE_ID}->${id}`] = {
        rps: addTot,
        readRps: totalRead * share,
        writeRps: totalWrite * share,
        staticRps: totalStatic * share,
        botRps: totalBot * share,
        kind: 'INGRESS'
      };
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
  let syncWritesToDatabase = 0;
  let totalEffectiveComputeCapacity = 0;
  let effectiveCacheHitWeightedSum = 0;
  let totalReadIntoCacheOrCompute = 0;
  let stampedeLockLatencyMs = 0;
  const workingSetGb = Math.max(0, inputs.workingSetGb ?? inputs.faults?.workingSetGb ?? 0);
  const stampedeActive = Boolean(inputs.faults?.cacheStampede);
  const stampedeSpikeMult = Math.max(1, inputs.faults?.stampedeSpikeMult ?? 1.38);
  let queueBacklogPeak = 0;
  let totalDroppedWrites = 0;
  let anyQueueIngestOverload = false;
  let maxQueueIngestRatio = 0;
  let anySustainedQueueOverload = false;
  let maxEventualConsistencyLatencySave = 0;
  let uncomputedStorageHits = 0;
  let totalSyncQueueWaitMs = 0;
  let syncProxyHopMs = 0;
  let cycleDropRps = 0;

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
    const outTargets = dagOutAdj[id] || [];
    const nodeIsComputed = flow.computedIn > 0 && flow.computedIn >= flow.uncomputedIn;

    if (cycleNodeIds.has(id) && totalIn > 0) {
      const hasCyclicOut = (outAdj[id] || []).some(
        t => reachableIds.has(t) && cycleEdgeKeys.has(`${id}->${t}`)
      );
      if (hasCyclicOut) {
        cycleDropByNode[id] = totalIn;
        cycleDropRps += totalIn;
      }
    }

    if (node.type === 'CDN') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.CDN, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;

      const isBehindCompute = hasUpstreamCompute.has(id);
      const offloadRate = isBehindCompute ? 0.1 : tierData.staticOffload || 0.75;
      const offStatic = flow.static * offloadRate;
      const remStatic = flow.static - offStatic;

      let offRead = 0;
      if (!isBehindCompute && flow.edgeStaticRead > 0) {
        const directEdgeOffload = Math.min(flow.read, flow.edgeStaticRead) * offloadRate;
        const leftoverRead = Math.max(0, flow.read - flow.edgeStaticRead) * (offloadRate * 0.3);
        offRead = directEdgeOffload + leftoverRead;
      } else if (!isBehindCompute) {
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
        splits.forEach(s => addEdgeFlow(id, s.id, { static: remStatic * s.share }, 'ORIGIN', nodeIsComputed));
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
        splits.forEach(s => {
          const sent = {
            read: remRead * s.share,
            write: flow.write * s.share,
            static: staticLeftForMain * s.share,
            bot: flow.bot * s.share
          };
          addEdgeFlow(id, s.id, sent, 'HTTP', nodeIsComputed);
          const sentTotal = sent.read + sent.write + sent.static + sent.bot;
          if (!nodeIsComputed && STORAGE_TYPES.has(nodeMap[s.id].type)) {
            uncomputedProxyByNode[id] = (uncomputedProxyByNode[id] || 0) + sentTotal;
          }
        });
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
        splits.forEach(s => {
          const sent = {
            read: remRead * s.share,
            write: flow.write * s.share,
            static: flow.static * s.share,
            bot: remBot * s.share
          };
          addEdgeFlow(id, s.id, sent, 'CLEAN', nodeIsComputed);
          const sentTotal = sent.read + sent.write + sent.static + sent.bot;
          if (!nodeIsComputed && STORAGE_TYPES.has(nodeMap[s.id].type)) {
            uncomputedProxyByNode[id] = (uncomputedProxyByNode[id] || 0) + sentTotal;
          }
        });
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

      // Free routing forwards across ALL directed outgoing wires (no storage exclusion)
      const useCapWeight = (node.routingAlgo || 'LEAST_CONN') === 'LEAST_CONN';
      const splits = splitAcrossTargets(
        outTargets,
        nodeMap,
        sameLayerCounts,
        chaosVictimId,
        useCapWeight
      );
      if (hasUpstreamCompute.has(id) && totalIn > 0) {
        syncProxyHopMs = Math.max(syncProxyHopMs, 25);
      }
      splits.forEach(s => {
        const targetType = nodeMap[s.id]?.type;
        const edgeKind = STORAGE_TYPES.has(targetType) ? 'DIRECT_DB' : 'HTTP';
        const sent = {
          read: flow.read * s.share,
          write: flow.write * s.share,
          static: flow.static * s.share,
          bot: flow.bot * s.share
        };
        addEdgeFlow(id, s.id, sent, edgeKind, nodeIsComputed);
        const sentTotal = sent.read + sent.write + sent.static + sent.bot;
        if (!nodeIsComputed && STORAGE_TYPES.has(targetType)) {
          uncomputedProxyByNode[id] = (uncomputedProxyByNode[id] || 0) + sentTotal;
        }
      });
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
        splits.forEach(s => addEdgeFlow(id, s.id, { static: flow.static * s.share }, 'STATIC', true));
      }

      let localCacheHit = 0;
      let localWriteAmp = 1.0;
      let localStampedeMissMult = 1.0;
      if (cacheTargets.length > 0) {
        const cSplits = splitAcrossTargets(cacheTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        cacheTargets.forEach(cid => {
          const cNode = nodeMap[cid];
          const cTier = getTierData(cNode);
          const eviction = cNode.evictionPolicy || 'LRU';
          const strategy = cNode.cacheStrategy || 'CACHE_ASIDE';
          const protection = cNode.stampedeProtection || 'NONE';
          const countBonus = ((cNode.count || 1) - 1) * 0.05;
          let effectiveHit = Math.min(0.97, (cTier.hitRate || 0.65) + countBonus);

          let evictionPressure = 0;
          const cacheCap = getNodeCapacity(cNode.type, cNode.tier || 1, cNode.count || 1);
          const clusterRamGb = cacheCap.ramGb || 0;
          if (workingSetGb > 0 && clusterRamGb > 0 && clusterRamGb < workingSetGb) {
            const ramCoverage = Math.min(1, clusterRamGb / workingSetGb);
            const thrashExp = eviction === 'LFU' ? 0.72 : 0.85;
            const sizeFactor = Math.max(0.18, Math.pow(ramCoverage, thrashExp));
            effectiveHit *= sizeFactor;
            evictionPressure = Math.max(0, 1 - ramCoverage);
          }

          if (eviction === 'NO_EVICTION' && incomingRps >= 3000) {
            effectiveHit = 0.25;
            cacheOomNodes.add(cid);
          } else if (eviction === 'LFU') {
            effectiveHit = Math.min(0.98, effectiveHit + 0.03);
          }

          if (strategy === 'WRITE_BACK') {
            localWriteAmp = 0.65;
            if (requiresStrongConsistency) {
              writeBackRiskNodes.add(cid);
            }
          } else if (strategy === 'WRITE_THROUGH') {
            localWriteAmp = 1.08;
            effectiveHit = Math.min(0.98, effectiveHit + 0.04);
          }

          if (stampedeActive && flow.read > 0) {
            if (protection === 'NONE') {
              effectiveHit *= 0.12;
              localStampedeMissMult = Math.max(localStampedeMissMult, stampedeSpikeMult);
              cacheStampedeByNode[cid] = { spikeMult: stampedeSpikeMult, protection };
            } else if (protection === 'JITTER_TTL') {
              effectiveHit *= 0.9;
            } else if (protection === 'SINGLEFLIGHT') {
              effectiveHit *= 0.94;
              stampedeLockLatencyMs = Math.max(stampedeLockLatencyMs, 6);
            }
          }

          const shareEntry = cSplits.find(s => s.id === cid);
          const readsToThisCache = flow.read * (shareEntry?.share ?? 1 / cacheTargets.length);
          if (evictionPressure > 0 && readsToThisCache > 0 && eviction !== 'NO_EVICTION') {
            cacheEvictionsByNode[cid] =
              (cacheEvictionsByNode[cid] || 0) +
              Math.round(readsToThisCache * (1 - effectiveHit) * evictionPressure);
          }

          cacheHitByNode[cid] = Math.max(cacheHitByNode[cid] || 0, effectiveHit);
          localCacheHit = 1 - (1 - localCacheHit) * (1 - effectiveHit);
        });

        cSplits.forEach(s => addEdgeFlow(id, s.id, { read: flow.read * s.share }, 'CACHE', true));
      }

      if (flow.read > 0) {
        totalReadIntoCacheOrCompute += flow.read;
        effectiveCacheHitWeightedSum += flow.read * localCacheHit;
      }

      let statefulPenalty = 1.0;
      if (node.stateful && count > 1) {
        if (!hasIpHash) {
          statefulPenalty = 0.65;
          sessionBrokenNodes.add(id);
        } else {
          statefulPenalty = 0.85;
        }
      }

      const baseCap = getEffectiveCapacity(node, sameLayerCounts[node.type], chaosVictimId).rpsCap;
      let effCap = baseCap * statefulPenalty;
      const isLoadBalanced = hasUpstreamRouting.has(id);
      if (isLoadBalanced) {
        effCap *= lbEfficiencyMult;
      } else if (count > 1 || computeNodes.length > 1) {
        effCap *= count > 1 ? 0.68 : 0.85;
      }
      if (localCacheHit > 0) {
        effCap *= 1 + localCacheHit * 0.25;
      }
      if (queueTargets.length > 0 && flow.write > 0) {
        effCap *= 1.15;
      }

      const weightedBotCompute = flow.bot * 2.0;
      const computeWork = Math.max(0, totalIn - objOffloadedHere + (weightedBotCompute - flow.bot));
      totalEffectiveComputeCapacity += effCap;
      const ratio = effCap > 0 ? computeWork / effCap : 999;
      perNodeLoadRatio[id] = ratio;
      peakServerLoad = Math.max(peakServerLoad, ratio);

      // Track uneven load across compute instances when not fronted by an upstream Load Balancer
      if (!isLoadBalanced && (count > 1 || computeNodes.length > 1) && totalIn > 0) {
        if (count > 1) {
          const hotRatio = ratio / 0.68;
          const coldRatio = ratio * 0.36;
          const instanceLoadsPct = Array.from({ length: count }, (_, rIdx) =>
            Math.round((rIdx === 0 ? hotRatio : coldRatio) * 100)
          );
          const maxInstancePct = Math.max(...instanceLoadsPct);
          const minInstancePct = Math.min(...instanceLoadsPct);
          unevenComputeMap[id] = {
            skewPct: maxInstancePct - minInstancePct,
            maxInstancePct,
            minInstancePct,
            instanceLoadsPct
          };
        } else if (computeNodes.length > 1) {
          unevenComputeMap[id] = {
            skewPct: 45,
            maxInstancePct: Math.round(ratio * 100),
            minInstancePct: Math.round(ratio * 55),
            instanceLoadsPct: [Math.round(ratio * 100)]
          };
        }
      }

      const readMisses = flow.read * (1 - localCacheHit) * localStampedeMissMult;
      const amplifiedWrites = flow.write * localWriteAmp + flow.workerWrite;
      const cachesWithDbPath = cacheTargets.filter(cid =>
        (dagOutAdj[cid] || []).some(t => STORAGE_TYPES.has(nodeMap[t].type))
      );

      // Routing behind Compute: also handle compute forwarding to downstream Routing (LB placed after Server!)
      const downstreamRouters = outTargets.filter(t => ROUTING_TYPES.has(nodeMap[t].type));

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
            addEdgeFlow(id, s.id, { write: flow.write * localWriteAmp * s.share }, 'ASYNC', true)
          );
        }

        if (flow.workerWrite > 0 && dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { workerWrite: flow.workerWrite * s.share }, 'DB', true)
          );
        }
      } else if (dbTargets.length > 0) {
        if (amplifiedWrites > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'DB', true)
          );
        }
      } else if (cachesWithDbPath.length > 0) {
        if (amplifiedWrites > 0) {
          cachesWithDbPath.forEach(cid => {
            nodeFlow[cid].forwardWrite =
              (nodeFlow[cid].forwardWrite || 0) + amplifiedWrites / cachesWithDbPath.length;
          });
          const wSplits = splitAcrossTargets(
            cachesWithDbPath,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          wSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'CACHE', true)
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
          addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'RPC', true)
        );
      } else if (downstreamRouters.length > 0 && amplifiedWrites > 0) {
        const rSplits = splitAcrossTargets(
          downstreamRouters,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        rSplits.forEach(s =>
          addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'HTTP', true)
        );
      }

      const syncComputeTargets = downstreamCompute.filter(cid =>
        canReachTypes(cid, STORAGE_TYPES, QUEUE_TYPE_SET)
      );

      if (flow.read > 0 || readMisses > 0) {
        if (dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'DB_READ', true)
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
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'RPC', true)
          );
        } else if (queueTargets.length > 0 && canReachTypes(id, STORAGE_TYPES)) {
          // Queue placed directly on synchronous read path -> forwards reads cleanly at high blocking latency cost!
          const qSplits = splitAcrossTargets(
            queueTargets,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          qSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'SYNC_QUEUE', true)
          );
        } else if (downstreamRouters.length > 0) {
          const rSplits = splitAcrossTargets(
            downstreamRouters,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          rSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'HTTP', true)
          );
        } else {
          anyComputeMissingStorage = true;
          cacheTargets.forEach(cid => cacheMissNoOrigin.add(cid));
        }
      } else if (
        amplifiedWrites > 0 &&
        queueTargets.length === 0 &&
        dbTargets.length === 0 &&
        cachesWithDbPath.length === 0 &&
        downstreamCompute.length === 0 &&
        downstreamRouters.length === 0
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
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;

      if (!hasUpstreamCompute.has(id) && totalIn > 0) {
        // Cache placed before Compute or directly from Edge/LB: cannot answer application reads -> 0% hit rate
        cacheHitByNode[id] = 0;
        const splits = splitAcrossTargets(outTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        splits.forEach(s => {
          const targetType = nodeMap[s.id]?.type;
          const sent = {
            read: flow.read * s.share,
            write: flow.write * s.share,
            static: flow.static * s.share,
            bot: flow.bot * s.share
          };
          addEdgeFlow(id, s.id, sent, 'CACHE_BYPASS', false);
          if (STORAGE_TYPES.has(targetType)) {
            uncomputedProxyByNode[id] =
              (uncomputedProxyByNode[id] || 0) + sent.read + sent.write + sent.static + sent.bot;
          }
        });
        continue;
      }

      const dbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      if (dbTargets.length > 0 && ((flow.forwardReadMiss || 0) > 0 || (flow.forwardWrite || 0) > 0)) {
        const splits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        splits.forEach(s =>
          addEdgeFlow(
            id,
            s.id,
            {
              read: (flow.forwardReadMiss || 0) * s.share,
              write: (flow.forwardWrite || 0) * s.share
            },
            'CACHE_MISS',
            true
          )
        );
      }
      continue;
    }

    if (WORKER_TYPES.has(node.type)) {
      const cap = getEffectiveCapacity(node, sameLayerCounts.WORKER, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;

      const dbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      const asyncWork = flow.workerWrite || 0;
      const syncHttp = flow.read + flow.write + flow.static + flow.bot;
      if (syncHttp > 0) {
        netIncomingRps += syncHttp;
      }

      if (dbTargets.length > 0 && (asyncWork > 0 || flow.write > 0 || flow.read > 0)) {
        const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        dbSplits.forEach(s => {
          addEdgeFlow(
            id,
            s.id,
            {
              read: flow.read * s.share,
              write: flow.write * s.share,
              workerWrite: asyncWork * s.share
            },
            'DB',
            true
          );
        });
      } else if (totalIn > 0) {
        anyComputeMissingStorage = true;
      }
      continue;
    }

    if (node.type === 'OBJECT_STORAGE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.OBJECT_STORAGE, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;
      continue;
    }

    if (node.type === 'MESSAGE_QUEUE') {
      const hasComputeAhead = hasUpstreamCompute.has(id);
      const syncIn = flow.read + flow.static + flow.bot + (!hasComputeAhead ? flow.write : 0);

      if (syncIn > 0) {
        // Queue placed on a path requiring an immediate synchronous answer adds wait latency rather than offloading!
        const baseQCap = getEffectiveCapacity(node, sameLayerCounts.MESSAGE_QUEUE, chaosVictimId).rpsCap || 5000;
        const qWait = Math.round(420 + 180 * Math.min(3, totalIn / Math.max(1, baseQCap)));
        totalSyncQueueWaitMs = Math.max(totalSyncQueueWaitMs, qWait);
        syncQueueWaitByNode[id] = qWait;
        (graph.inAdj[id] || []).forEach(srcId => {
          if (COMPUTE_TYPES.has(nodeMap[srcId]?.type)) {
            syncQueueWaitByNode[srcId] = Math.max(syncQueueWaitByNode[srcId] || 0, qWait);
          }
        });

        const forwardTargets = outTargets.filter(
          t => STORAGE_TYPES.has(nodeMap[t].type) || COMPUTE_TYPES.has(nodeMap[t].type)
        );
        const effTargets = forwardTargets.length > 0 ? forwardTargets : outTargets;
        if (effTargets.length > 0) {
          const splits = splitAcrossTargets(effTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          splits.forEach(s => {
            addEdgeFlow(
              id,
              s.id,
              {
                read: flow.read * s.share,
                write: (!hasComputeAhead ? flow.write : 0) * s.share,
                static: flow.static * s.share,
                bot: flow.bot * s.share
              },
              'SYNC_QUEUE',
              hasComputeAhead
            );
          });
        }
        if (flow.write === 0 || !hasComputeAhead) {
          perNodeLoadRatio[id] = baseQCap > 0 ? totalIn / baseQCap : 1.0;
          continue;
        }
      }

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
          outAdj: dagOutAdj,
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

      const workerTargets = outTargets.filter(
        t => COMPUTE_TYPES.has(nodeMap[t].type) || WORKER_TYPES.has(nodeMap[t].type)
      );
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
          addEdgeFlow(id, s.id, { workerWrite: qRes.drainedRate * s.share }, 'CONSUME', true)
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
          addEdgeFlow(id, s.id, { write: qRes.drainedRate * s.share }, 'DB', true)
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
      syncWritesToDatabase += flow.write;
      if (flow.uncomputedIn > 0) {
        uncomputedStorageHits += flow.uncomputedIn;
        uncomputedStorageByNode[id] = (uncomputedStorageByNode[id] || 0) + flow.uncomputedIn;
      }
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
  const syncDbTraffic = readsToDatabase + syncWritesToDatabase;
  const dbTrafficShare =
    netIncomingRps > 0
      ? Math.min(1, syncDbTraffic / netIncomingRps)
      : 1.0;
  const syncWriteLoad =
    syncWritesToDatabase > 0
      ? (dbWriteCapacity > 0 ? writesToDatabase / dbWriteCapacity : 999)
      : 0;
  const syncDbLoad =
    storageNodes.length > 0 ? Math.max(baseReadLoad, syncWriteLoad) : 999;
  const dbAttemptCap =
    storageNodes.length > 0 && syncDbLoad > 0 && syncDbLoad < 999 && netIncomingRps > 0
      ? netIncomingRps / syncDbLoad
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
    const RETRY_SCALED_EDGE_KINDS = new Set(['DB', 'DB_READ', 'CACHE', 'CACHE_MISS', 'RPC', 'SYNC_QUEUE']);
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
    hasCycle ||
    anyComputeMissingStorage ||
    uncomputedStorageHits > 0 ||
    totalSyncQueueWaitMs > 0 ||
    sessionBrokenNodes.size > 0 ||
    cacheOomNodes.size > 0 ||
    writeBackRiskNodes.size > 0 ||
    anyQueueIngestOverload ||
    anySustainedQueueOverload ||
    totalDroppedWrites > 0 ||
    chaosSpofFailed ||
    configErrors.length > 0;

  const baseLatencyMs =
    computeLatencyMs({
      serverLoad,
      dbLoad,
      maxQueueIngestRatio,
      cacheHitRate,
      hasStaticHandlers: staticHandlers.length > 0,
      hasCompute: computeNodes.length > 0,
      hasStorage: storageNodes.length > 0,
      anyComputeMissingStorage,
      eventualLatencySave: maxEventualConsistencyLatencySave
    }) +
    totalSyncQueueWaitMs +
    syncProxyHopMs +
    stampedeLockLatencyMs;

  const hasBrokenPath =
    computeNodes.length === 0 ||
    storageNodes.length === 0 ||
    anyComputeMissingStorage ||
    uncomputedStorageHits >= Math.max(1, targetRps * 0.99) ||
    cycleDropRps >= Math.max(1, targetRps * 0.99);

  const rawSystemLatencyMs = retryOutcome.active
    ? Math.max(baseLatencyMs, retryOutcome.attemptLatencyMs + totalSyncQueueWaitMs)
    : baseLatencyMs;
  const callerTimeoutCapMs = retryOutcome.active
    ? retryOutcome.callerDeadlineMs ?? 2000
    : retryPolicy.hasExplicitTimeout
      ? Math.min(2500, retryPolicy.timeoutMs * (1 + Math.max(0, Math.min(3, retryPolicy.maxRetries || 0))))
      : 2000;

  const latencyMs = hasBrokenPath
    ? 999
    : retryOutcome.circuitBreakerState === 'OPEN'
      ? 8
      : Math.min(rawSystemLatencyMs, callerTimeoutCapMs);

  let baseErrorRate = computeErrorRate({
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

  if (uncomputedStorageHits > 0 && targetRps > 0) {
    baseErrorRate = Math.max(baseErrorRate, Math.min(1, uncomputedStorageHits / targetRps));
  }
  if (sessionBrokenNodes.size > 0) {
    baseErrorRate = Math.max(baseErrorRate, 0.25);
  }
  if (chaosSpofFailed) {
    baseErrorRate = Math.max(baseErrorRate, 0.75);
  }
  if (totalSyncQueueWaitMs >= 300) {
    baseErrorRate = Math.max(baseErrorRate, 0.28);
  }

  const errorRate = retryOutcome.active
    ? Math.max(baseErrorRate, 1 - retryOutcome.successRate)
    : baseErrorRate;

  const observabilitySignals = {
    nodeQueueMetrics,
    dbArrivals,
    unevenComputeMap,
    uncomputedProxyByNode,
    uncomputedStorageByNode,
    cycleDropByNode,
    syncQueueWaitByNode,
    sessionBrokenNodes,
    cacheOomNodes,
    writeBackRiskNodes,
    cacheMissNoOrigin,
    cacheEvictionsByNode,
    cacheStampedeByNode,
    chaosAffectedId: chaosVictimId
  };

  const nodeMetrics = buildNodeMetricsSnapshot({
    nodes,
    reachableIds,
    nodeFlow,
    nodeOutFlow,
    perNodeLoadRatio,
    nodeQueueMetrics,
    cacheHitByNode,
    cacheEvictionsByNode,
    cacheStampedeByNode,
    cacheMissNoOrigin,
    unevenComputeMap,
    uncomputedByNode: { ...uncomputedProxyByNode, ...uncomputedStorageByNode },
    syncQueueWaitByNode,
    cycleDropByNode,
    chaosVictimId,
    replicationLagMs,
    faults: inputs.faults,
    retryOutcome,
    systemLatencyMs: latencyMs
  });

  const nodeStatus = buildNodeStatusMap({
    nodes,
    reachableIds,
    inAdj: graph.inAdj,
    outAdj,
    userConnectedIn,
    userConnectedOut,
    perNodeLoadRatio,
    chaosVictimId,
    chaosSpofFailed,
    nodeQueueMetrics,
    nodeFlow,
    nodeMetrics,
    retryOutcome,
    errorRate,
    userIngressByNode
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
      hasCycle,
      uncomputedStorageHits,
      syncQueueWaitMs: totalSyncQueueWaitMs,
      spofWarnings,
      configErrors,
      unconnectedCount: isolatedNodes.length + connectedButUnreachable.length,
      ingressRoots,
      readsToDatabase: Math.round(readsToDatabase),
      writesToDatabase: Math.round(writesToDatabase),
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
      offeredRps: targetRps,
      netIncomingRps,
      nodeStatus,
      nodeMetrics,
      observabilitySignals,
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
