import { WEAPON_REGISTRY } from '../constants/weapons';

const EDGE_TYPES = new Set(['CDN', 'FIREWALL']);
const ROUTING_TYPES = new Set(['LOAD_BALANCER', 'API_GATEWAY']);
const COMPUTE_TYPES = new Set(['SERVER', 'LAMBDA']);
const FAST_DATA_TYPES = new Set(['CACHE', 'SEARCH_ENGINE', 'OBJECT_STORAGE']);
const STORAGE_TYPES = new Set(['DATABASE', 'SHARD_DB']);
const QUEUE_TYPE_SET = new Set(['MESSAGE_QUEUE']);
const PUBLIC_ENTRY_TYPES = new Set([
  'CDN',
  'FIREWALL',
  'LOAD_BALANCER',
  'API_GATEWAY',
  'SERVER',
  'LAMBDA'
]);
const CHAOS_ELIGIBLE_TYPES = new Set([
  'SERVER',
  'LAMBDA',
  'LOAD_BALANCER',
  'API_GATEWAY',
  'DATABASE',
  'SHARD_DB',
  'CACHE',
  'MESSAGE_QUEUE'
]);

const DEFAULT_STEADY_PROJECTION_SEC = 15;

function getTierData(node) {
  const reg = WEAPON_REGISTRY[node.type];
  if (!reg) return {};
  return reg.tiers[(node.tier || 1) - 1] || reg.tiers[0] || {};
}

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
  if (!reg) return { rps: 0, readRps: 0, writeRps: 0, bufferCapacity: 0 };

  const tierData = reg.tiers[(tier || 1) - 1] || reg.tiers[0] || {};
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
  return { rps, readRps: 0, writeRps: 0, bufferCapacity };
}

function getChaosSurvivalFactor(node, sameLayerNodeCount, chaosVictimId) {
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

function validateWiringRules(edges, nodeMap) {
  const errors = [];
  const seenMsg = new Set();
  const pushUnique = msg => {
    if (!seenMsg.has(msg)) {
      seenMsg.add(msg);
      errors.push(msg);
    }
  };

  edges.forEach(({ from, to }) => {
    const src = nodeMap[from];
    const dst = nodeMap[to];
    if (!src || !dst) return;

    const srcName = WEAPON_REGISTRY[src.type]?.name || src.type;
    const dstName = WEAPON_REGISTRY[dst.type]?.name || dst.type;

    const srcIsEdgeOrRoute = EDGE_TYPES.has(src.type) || ROUTING_TYPES.has(src.type);
    const dstIsData =
      STORAGE_TYPES.has(dst.type) ||
      FAST_DATA_TYPES.has(dst.type) ||
      dst.type === 'MESSAGE_QUEUE';

    if (srcIsEdgeOrRoute && dstIsData && !(src.type === 'CDN' && dst.type === 'OBJECT_STORAGE')) {
      pushUnique(
        `Invalid Topology Wire: ${srcName} cannot talk directly to ${dstName} without a Compute layer (EC2 or Lambda) in between!`
      );
      return;
    }

    const isBackwards =
      (STORAGE_TYPES.has(src.type) &&
        (EDGE_TYPES.has(dst.type) || ROUTING_TYPES.has(dst.type) || COMPUTE_TYPES.has(dst.type))) ||
      (FAST_DATA_TYPES.has(src.type) &&
        (EDGE_TYPES.has(dst.type) || ROUTING_TYPES.has(dst.type) || COMPUTE_TYPES.has(dst.type))) ||
      (COMPUTE_TYPES.has(src.type) &&
        (EDGE_TYPES.has(dst.type) || dst.type === 'LOAD_BALANCER')) ||
      (src.type === 'MESSAGE_QUEUE' &&
        (EDGE_TYPES.has(dst.type) || ROUTING_TYPES.has(dst.type)));

    if (isBackwards) {
      pushUnique(
        `Reverse Data Flow: ${srcName} is wired backwards into ${dstName}. Cut the wire and connect Left-to-Right.`
      );
    }
  });

  return errors;
}

function buildGraphTopology(nodes, connections) {
  const nodeMap = {};
  const outAdj = {};
  const inAdj = {};
  const undirAdj = {};

  nodes.forEach(n => {
    nodeMap[n.id] = n;
    outAdj[n.id] = [];
    inAdj[n.id] = [];
    undirAdj[n.id] = new Set();
  });

  const edgeSet = new Set();
  const validEdges = [];
  (connections || []).forEach(c => {
    if (!c || c.from === c.to || !nodeMap[c.from] || !nodeMap[c.to]) return;
    const key = `${c.from}->${c.to}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    validEdges.push({ from: c.from, to: c.to, key });
    outAdj[c.from].push(c.to);
    inAdj[c.to].push(c.from);
    undirAdj[c.from].add(c.to);
    undirAdj[c.to].add(c.from);
  });

  const visited = new Set();
  const components = [];
  nodes.forEach(n => {
    if (visited.has(n.id)) return;
    const comp = [];
    const queue = [n.id];
    visited.add(n.id);
    while (queue.length > 0) {
      const curr = queue.shift();
      comp.push(curr);
      undirAdj[curr].forEach(nbr => {
        if (!visited.has(nbr)) {
          visited.add(nbr);
          queue.push(nbr);
        }
      });
    }
    components.push(comp);
  });

  const isolatedNodes =
    nodes.length <= 1
      ? []
      : nodes.filter(n => outAdj[n.id].length === 0 && inAdj[n.id].length === 0);

  const wiredGroups =
    nodes.length <= 1
      ? components.filter(c => c.length === 1)
      : components.filter(c => c.length >= 2);

  const getEntryPriority = type => {
    if (EDGE_TYPES.has(type)) return 1;
    if (ROUTING_TYPES.has(type)) return 2;
    if (COMPUTE_TYPES.has(type)) return 3;
    return 9;
  };

  let primaryComp = wiredGroups[0] || components[0] || [];
  let bestScore = [99, 99, ''];

  (wiredGroups.length > 0 ? wiredGroups : components).forEach(comp => {
    const roots = comp.filter(id => inAdj[id].length === 0 && PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
    const minPrio =
      roots.length > 0
        ? Math.min(...roots.map(id => getEntryPriority(nodeMap[id].type)))
        : 9;
    const minId = [...comp].sort()[0] || '';
    if (
      minPrio < bestScore[0] ||
      (minPrio === bestScore[0] && comp.length > bestScore[1]) ||
      (minPrio === bestScore[0] && comp.length === bestScore[1] && minId < bestScore[2])
    ) {
      bestScore = [minPrio, comp.length, minId];
      primaryComp = comp;
    }
  });

  const primarySet = new Set(primaryComp);
  const compZeroIn = primaryComp.filter(id => inAdj[id].length === 0);
  const entryCandidates = compZeroIn.filter(id => PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
  let ingressRoots = [];

  if (entryCandidates.length > 0) {
    const bestPrio = Math.min(...entryCandidates.map(id => getEntryPriority(nodeMap[id].type)));
    ingressRoots = entryCandidates.filter(id => getEntryPriority(nodeMap[id].type) === bestPrio);
  } else if (compZeroIn.length > 0) {
    const anyPublic = primaryComp.filter(id => PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
    ingressRoots = anyPublic.length > 0 ? [anyPublic[0]] : [compZeroIn[0]];
  } else if (primaryComp.length > 0) {
    const sorted = [...primaryComp].sort((a, b) => {
      const pa = getEntryPriority(nodeMap[a].type);
      const pb = getEntryPriority(nodeMap[b].type);
      return pa !== pb ? pa - pb : a.localeCompare(b);
    });
    ingressRoots = [sorted[0]];
  }

  const reachableIds = new Set();
  const bfsQueue = [...ingressRoots];
  ingressRoots.forEach(id => reachableIds.add(id));
  while (bfsQueue.length > 0) {
    const u = bfsQueue.shift();
    outAdj[u].forEach(v => {
      if (!reachableIds.has(v)) {
        reachableIds.add(v);
        bfsQueue.push(v);
      }
    });
  }

  // Mark nodes downstream of any MESSAGE_QUEUE so synchronous producers & direct DB writes settle first
  const isDownstreamOfQueue = new Set();
  const qMark = [];
  reachableIds.forEach(id => {
    if (nodeMap[id]?.type === 'MESSAGE_QUEUE') {
      (outAdj[id] || []).forEach(nxt => {
        if (reachableIds.has(nxt) && !isDownstreamOfQueue.has(nxt)) {
          isDownstreamOfQueue.add(nxt);
          qMark.push(nxt);
        }
      });
    }
  });
  while (qMark.length > 0) {
    const curr = qMark.shift();
    (outAdj[curr] || []).forEach(nxt => {
      if (reachableIds.has(nxt) && !isDownstreamOfQueue.has(nxt)) {
        isDownstreamOfQueue.add(nxt);
        qMark.push(nxt);
      }
    });
  }

  const subInDegree = {};
  reachableIds.forEach(id => {
    subInDegree[id] = 0;
  });
  reachableIds.forEach(u => {
    outAdj[u].forEach(v => {
      if (reachableIds.has(v)) subInDegree[v] += 1;
    });
  });

  const getTopoPriority = id => {
    const type = nodeMap[id]?.type;
    if (STORAGE_TYPES.has(type)) return 4;
    if (type === 'MESSAGE_QUEUE') return 2;
    if (isDownstreamOfQueue.has(id)) return 3;
    return 1;
  };

  const readyNodes = [];
  reachableIds.forEach(id => {
    if (subInDegree[id] === 0) readyNodes.push(id);
  });

  const topoOrder = [];
  const inTopo = new Set();
  while (readyNodes.length > 0) {
    readyNodes.sort((a, b) => {
      const pa = getTopoPriority(a);
      const pb = getTopoPriority(b);
      return pa !== pb ? pa - pb : a.localeCompare(b);
    });
    const u = readyNodes.shift();
    if (inTopo.has(u)) continue;
    inTopo.add(u);
    topoOrder.push(u);
    outAdj[u].forEach(v => {
      if (!reachableIds.has(v)) return;
      subInDegree[v] -= 1;
      if (subInDegree[v] <= 0 && !inTopo.has(v)) {
        readyNodes.push(v);
      }
    });
  }

  const hasCycle = topoOrder.length < reachableIds.size;
  if (hasCycle) {
    reachableIds.forEach(id => {
      if (!inTopo.has(id)) topoOrder.push(id);
    });
  }

  const canReachTypes = (startId, targetTypeSet, excludedTypeSet = null) => {
    const q = [startId];
    const seen = new Set([startId]);
    while (q.length > 0) {
      const curr = q.shift();
      const currType = nodeMap[curr]?.type;
      if (curr !== startId && excludedTypeSet?.has(currType)) continue;
      if (targetTypeSet.has(currType)) return true;
      for (const nxt of outAdj[curr] || []) {
        const nxtType = nodeMap[nxt]?.type;
        if (excludedTypeSet?.has(nxtType)) continue;
        if (!seen.has(nxt)) {
          seen.add(nxt);
          q.push(nxt);
        }
      }
    }
    return false;
  };

  return {
    nodeMap,
    outAdj,
    inAdj,
    validEdges,
    components,
    isolatedNodes,
    wiredGroups,
    primarySet,
    ingressRoots,
    reachableIds,
    topoOrder,
    hasCycle,
    canReachTypes
  };
}

function getEffectiveCapacity(node, sameLayerCount, chaosVictimId) {
  const base = getNodeCapacity(node.type, node.tier || 1, node.count || 1, {
    consistencyMode: node.consistencyMode || 'STRONG'
  });
  const chaos = getChaosSurvivalFactor(node, sameLayerCount, chaosVictimId);

  if (STORAGE_TYPES.has(node.type)) {
    const readCap = base.readRps * chaos;
    const writeCap = base.writeRps * chaos;
    return { readCap, writeCap, rpsCap: readCap + writeCap, chaos };
  }

  return { rpsCap: base.rps * chaos, chaos };
}

function splitAcrossTargets(targets, nodeMap, sameLayerCounts, chaosVictimId, useCapacityWeight) {
  if (!targets || targets.length === 0) return [];
  if (targets.length === 1) return [{ id: targets[0], share: 1.0 }];

  if (useCapacityWeight) {
    const caps = targets.map(id => {
      const n = nodeMap[id];
      return Math.max(1, getEffectiveCapacity(n, sameLayerCounts[n.type] || 1, chaosVictimId).rpsCap);
    });
    const sumCap = caps.reduce((a, b) => a + b, 0);
    return targets.map((id, i) => ({ id, share: caps[i] / sumCap }));
  }

  const share = 1 / targets.length;
  return targets.map(id => ({ id, share }));
}

/**
 * Discrete-time stateful network topology evaluator.
 * - Traverses actual directed edges from public ingress roots.
 * - Queues carry async writes only; sync reads require a direct or cache-backed path to storage.
 * - Multiple queues and sync writers share downstream DB write capacity proportionally.
 */
export function solveNetworkTopology({
  nodes,
  connections,
  targetRps,
  trafficProfile,
  requiresStrongConsistency = false,
  chaosVictimId = null,
  simState = null,
  dt = 1
}) {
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

  // Precompute storage capacities (shared SQL primary pool & per-SHARD_DB pools) BEFORE queue drain allocation
  let sqlReadCapacity = 0;
  let sqlPrimaryWriteCapacity = 0;
  let shardReadCapacity = 0;
  let shardWriteCapacity = 0;
  const shardNodeCaps = {};

  reachableSql.forEach(db => {
    const consistency = db.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Database is set to Eventual Consistency during a financial/inventory transaction flow! Switch Database to Strong ACID Consistency.'
      );
    }
    const base = getNodeCapacity('DATABASE', db.tier || 1, db.count || 1, { consistencyMode: consistency });
    const count = db.count || 1;
    const chaosRead = getChaosSurvivalFactor(db, reachableSql.length + reachableShard.length, chaosVictimId);
    sqlReadCapacity += base.readRps * chaosRead;

    const hasSqlStandby = count >= 2 || (db.tier || 1) >= 3 || reachableSql.length >= 2;
    const chaosWrite = chaosVictimId === db.id ? (hasSqlStandby ? 0.95 : 0.4) : 1.0;
    sqlPrimaryWriteCapacity = Math.max(sqlPrimaryWriteCapacity, base.writeRps * chaosWrite);
  });

  reachableShard.forEach(sdb => {
    const consistency = sdb.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Sharded DB is set to Eventual Consistency on a strict transactional mission! Switch to Strong Quorum Consistency.'
      );
    }
    const base = getNodeCapacity('SHARD_DB', sdb.tier || 1, sdb.count || 1, { consistencyMode: consistency });
    const chaos = getChaosSurvivalFactor(sdb, reachableSql.length + reachableShard.length, chaosVictimId);
    const rCap = base.readRps * chaos;
    const wCap = base.writeRps * chaos;
    shardReadCapacity += rCap;
    shardWriteCapacity += wCap;
    shardNodeCaps[sdb.id] = { readCap: rCap, writeCap: wCap };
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

  // Track shared pool remaining capacities across concurrent writers/queues
  let remainingSqlWritePool = sqlPrimaryWriteCapacity;
  const remainingShardWritePool = {};
  reachableShard.forEach(sdb => {
    remainingShardWritePool[sdb.id] = shardNodeCaps[sdb.id]?.writeCap || 0;
  });
  let directSyncPoolDeducted = false;

  const deductDirectSyncWritesBeforeQueues = () => {
    if (directSyncPoolDeducted) return;
    directSyncPoolDeducted = true;
    reachableSql.forEach(db => {
      const flow = nodeFlow[db.id];
      const syncW = (flow?.write || 0) + (flow?.workerWrite || 0);
      remainingSqlWritePool = Math.max(0, remainingSqlWritePool - syncW);
    });
    reachableShard.forEach(sdb => {
      const flow = nodeFlow[sdb.id];
      const syncW = (flow?.write || 0) + (flow?.workerWrite || 0);
      remainingShardWritePool[sdb.id] = Math.max(
        0,
        (remainingShardWritePool[sdb.id] || 0) - syncW
      );
    });
  };

  // Dry-run unit tracer from a queue node to find fractional shares landing on Workers, SQL Primary, and each SHARD_DB
  const traceQueueDownstreamShares = queueId => {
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

      if (currId !== queueId && COMPUTE_TYPES.has(currNode.type)) {
        workerShares[currId] = (workerShares[currId] || 0) + weight;
      }

      const validNext =
        currNode.type === 'MESSAGE_QUEUE'
          ? targets.filter(t => COMPUTE_TYPES.has(nodeMap[t].type) || STORAGE_TYPES.has(nodeMap[t].type))
          : targets.filter(t => STORAGE_TYPES.has(nodeMap[t].type) || COMPUTE_TYPES.has(nodeMap[t].type));

      const dbNext = validNext.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      const compNext = validNext.filter(t => COMPUTE_TYPES.has(nodeMap[t].type));
      const chosenNext = currNode.type === 'MESSAGE_QUEUE'
        ? (compNext.length > 0 ? compNext : dbNext)
        : (dbNext.length > 0 ? dbNext : compNext);

      const splits = splitAcrossTargets(chosenNext, nodeMap, sameLayerCounts, chaosVictimId, true);
      splits.forEach(s => {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          walk(s.id, weight * s.share);
          seen.delete(s.id);
        }
      });
    };

    if (outTargets.some(t => COMPUTE_TYPES.has(nodeMap[t].type) || STORAGE_TYPES.has(nodeMap[t].type))) {
      walk(queueId, 1.0);
    }

    return { sqlShare, shardShares, workerShares };
  };

  // Pre-compute queue batch allocation when the first MESSAGE_QUEUE in a wave is encountered
  const precomputedQueuePlan = {};
  const prepareQueueBatchPlan = startIdx => {
    deductDirectSyncWritesBeforeQueues();

    const batchQueues = [];
    for (let j = startIdx; j < topoOrder.length; j++) {
      const nid = topoOrder[j];
      if (nodeMap[nid]?.type !== 'MESSAGE_QUEUE') break;
      if (!precomputedQueuePlan[nid]) batchQueues.push(nid);
    }
    if (batchQueues.length === 0) return;

    const plans = batchQueues.map(qid => {
      const qNode = nodeMap[qid];
      const delivery = qNode.deliveryGuarantee || 'AT_LEAST_ONCE';
      const speedMult = delivery === 'AT_MOST_ONCE' ? 1.25 : 1.0;
      const base = getNodeCapacity('MESSAGE_QUEUE', qNode.tier || 1, qNode.count || 1);
      const chaosFactor = getChaosSurvivalFactor(qNode, sameLayerCounts.MESSAGE_QUEUE, chaosVictimId);
      const ingestCap = base.rps * speedMult * chaosFactor;
      const bufferCap = base.bufferCapacity * (chaosFactor < 0.8 ? chaosFactor : 1.0);
      const enqueueRate = nodeFlow[qid]?.write || 0;
      const prevDepth = simState?.queueDepths ? (simState.queueDepths[qid] || 0) : 0;

      const shares = traceQueueDownstreamShares(qid);
      const storageShareTotal =
        shares.sqlShare + Object.values(shares.shardShares).reduce((a, b) => a + b, 0);
      const hasConsumerPath = storageShareTotal > 1e-6;

      // Desired drain rate this tick (or steady rate when simState === null)
      const acceptRate = Math.min(enqueueRate, ingestCap);
      const availableRate = simState === null ? acceptRate : prevDepth / nextTickStep + acceptRate;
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

    // Step A: Share any downstream Worker Compute capacity proportionally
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
        ? nodeFlow[wid].read + nodeFlow[wid].write + nodeFlow[wid].static + nodeFlow[wid].bot + nodeFlow[wid].workerWrite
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

    // Step B: Share SQL Primary & per-SHARD_DB remaining write pools proportionally by post-worker demand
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
      totalSqlDemand > remainingSqlWritePool && totalSqlDemand > 0
        ? remainingSqlWritePool / totalSqlDemand
        : 1.0;

    const shardScale = {};
    Object.entries(totalShardDemand).forEach(([sid, dem]) => {
      const rem = remainingShardWritePool[sid] || 0;
      shardScale[sid] = dem > rem && dem > 0 ? rem / dem : 1.0;
    });

    plans.forEach(p => {
      if (!p.hasConsumerPath) {
        p.allocatedDrainCap = 0;
        precomputedQueuePlan[p.qid] = p;
        return;
      }

      // Compute weighted effective storage scale factor for this queue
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

      const fairAllocatedRate = p.postWorkerCap * (storageTotalShare > 0 ? sinkScale : 0);

      // In steady mode when under pool ceiling, drainCap for informational headroom can reflect uncontended share
      p.allocatedDrainCap = fairAllocatedRate;
      precomputedQueuePlan[p.qid] = p;
    });

    // Deduct consumed storage write pool from batch queues
    plans.forEach(p => {
      const drained = Math.min(p.postWorkerCap, p.allocatedDrainCap);
      remainingSqlWritePool = Math.max(0, remainingSqlWritePool - drained * p.shares.sqlShare);
      Object.entries(p.shares.shardShares).forEach(([sid, sShare]) => {
        remainingShardWritePool[sid] = Math.max(
          0,
          (remainingShardWritePool[sid] || 0) - drained * sShare
        );
      });
    });
  };

  // 5. Traverse DAG in topological order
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

    // --- EDGE: CDN ---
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

    // --- EDGE: FIREWALL ---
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

    // --- ROUTING: LOAD_BALANCER / API_GATEWAY ---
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

    // --- COMPUTE: SERVER / LAMBDA ---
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
      const ratio = effCap > 0 ? computeWork / effCap : 999;
      perNodeLoadRatio[id] = ratio;
      peakServerLoad = Math.max(peakServerLoad, ratio);

      const readMisses = flow.read * (1 - localCacheHit);
      const amplifiedWrites = flow.write * localWriteAmp + flow.workerWrite;
      const cachesWithDbPath = cacheTargets.filter(cid =>
        (outAdj[cid] || []).some(t => STORAGE_TYPES.has(nodeMap[t].type))
      );

      // Write Routing: async writes through Queues if wired, else sync writes to DB or downstream Compute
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
            addEdgeFlow(
              id,
              s.id,
              { write: flow.write * localWriteAmp * s.share },
              'ASYNC'
            )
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
          addEdgeFlow(
            id,
            s.id,
            { write: amplifiedWrites * s.share },
            'RPC'
          )
        );
      }

      // Sync Read Routing: ONLY via direct DB, Cache -> DB, or downstream Sync Compute (NEVER via MESSAGE_QUEUE!)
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

    // --- CACHE / SEARCH_ENGINE ---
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

    // --- OBJECT_STORAGE ---
    if (node.type === 'OBJECT_STORAGE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.OBJECT_STORAGE, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;
      continue;
    }

    // --- MESSAGE_QUEUE (Stateful Discrete-Time Buffer with Shared Sink Allocation) ---
    if (node.type === 'MESSAGE_QUEUE') {
      writeBufferActive = true;
      if (!precomputedQueuePlan[id]) {
        prepareQueueBatchPlan(idx);
      }
      const plan = precomputedQueuePlan[id];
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
          'Dropped Orders Detected: Message Queue is set to "At-Most-Once (Fire & Forget)" during a financial checkout sale! Switch to At-Least-Once + Idempotency.'
        );
      }

      if (!hasConsumerPath) {
        configErrors.push(
          `Unconsumed Queue: ${WEAPON_REGISTRY.MESSAGE_QUEUE.name} has no downstream Worker or Database consumer path!`
        );
      }

      const ingestRatio = ingestCap > 0 ? enqueueRate / ingestCap : 999;
      maxQueueIngestRatio = Math.max(maxQueueIngestRatio, ingestRatio);
      if (ingestRatio > 1.05) {
        anyQueueIngestOverload = true;
      }

      let drainedRate = 0;
      let newBacklog = 0;
      let rejectedAtIngest = 0;
      let bufferOverflowRate = 0;
      let overflowRate = 0;
      let peakInWindow = 0;
      const netDelta = enqueueRate - allocatedDrainCap;

      if (simState === null) {
        const horizon = DEFAULT_STEADY_PROJECTION_SEC;
        rejectedAtIngest = Math.max(0, enqueueRate - ingestCap);
        const acceptRate = Math.min(enqueueRate, ingestCap);
        const acceptDelta = acceptRate - allocatedDrainCap;

        if (enqueueRate <= allocatedDrainCap) {
          drainedRate = acceptRate;
          newBacklog = 0;
          peakInWindow = 0;
        } else {
          drainedRate = allocatedDrainCap;
          const projected = Math.max(0, acceptDelta) * horizon;
          peakInWindow = projected;
          if (projected > bufferCap) {
            bufferOverflowRate = (projected - bufferCap) / horizon;
            newBacklog = bufferCap;
          } else {
            newBacklog = projected;
          }
          overflowRate = rejectedAtIngest + bufferOverflowRate;
          anySustainedQueueOverload = true;
          if (simState === null) {
            if (rejectedAtIngest > 0 && bufferOverflowRate > 0) {
              configErrors.push(
                `Queue Ingest & Buffer Overflow: Incoming writes (${Math.round(enqueueRate)}/s) exceed ingest limit (${Math.round(ingestCap)}/s) AND backlog overflows ${Math.round(bufferCap).toLocaleString()} buffer (drain ${Math.round(allocatedDrainCap)}/s).`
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
        }
      } else {
        const acceptRate = Math.min(enqueueRate, ingestCap);
        rejectedAtIngest = Math.max(0, enqueueRate - ingestCap);
        const availableMessages = prevDepth + acceptRate * nextTickStep;
        const maxDrainMessages = allocatedDrainCap * nextTickStep;
        const drainedMessages = Math.min(availableMessages, maxDrainMessages);
        drainedRate = drainedMessages / nextTickStep;
        const rawBacklog = Math.max(0, availableMessages - drainedMessages);
        const bufferOverflowMsgs = Math.max(0, rawBacklog - bufferCap);
        bufferOverflowRate = bufferOverflowMsgs / nextTickStep;
        newBacklog = Math.min(rawBacklog, bufferCap);
        peakInWindow = rawBacklog;
        overflowRate = rejectedAtIngest + bufferOverflowRate;
      }

      if (overflowRate > 0) {
        totalDroppedWrites += overflowRate;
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

      if (alertStatus !== 'HEALTHY' || overflowRate > 0 || netDelta > 0 || newBacklog > 0) {
        queueAlerts.push({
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
        });
      }

      nextQueueDepths[id] = newBacklog;
      nodeQueueMetrics[id] = {
        backlog: newBacklog,
        bufferCapacity: bufferCap,
        enqueueRate,
        ingestCap,
        drainRate: drainedRate,
        drainCap: allocatedDrainCap,
        ingestRejected: rejectedAtIngest,
        bufferDropped: bufferOverflowRate,
        droppedWrites: overflowRate
      };
      queueBacklogPeak = Math.max(queueBacklogPeak, peakInWindow, newBacklog);

      const bufferUtilization = bufferCap > 0 ? peakInWindow / bufferCap : 1.0;
      perNodeLoadRatio[id] = Math.max(ingestRatio, bufferUtilization, overflowRate > 0 ? 1.25 : 0);

      // Forward async drained writes ONLY (never reads!) to downstream Worker(s) or DB(s)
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
          addEdgeFlow(id, s.id, { workerWrite: drainedRate * s.share }, 'CONSUME')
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
          addEdgeFlow(id, s.id, { write: drainedRate * s.share }, 'DB')
        );
      }
      continue;
    }

    // --- STORAGE: DATABASE / SHARD_DB ---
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

  let sqlWritesReceived = 0;
  let sqlReadsReceived = 0;
  reachableSql.forEach(db => {
    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    sqlReadsReceived += arr.read;
    sqlWritesReceived += arr.write;
  });

  reachableSql.forEach(db => {
    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    const rLoad = sqlReadCapacity > 0 ? sqlReadsReceived / sqlReadCapacity : 999;
    const wLoad = sqlPrimaryWriteCapacity > 0 ? arr.write / sqlPrimaryWriteCapacity : 999;
    perNodeLoadRatio[db.id] = Math.max(rLoad, wLoad);
  });

  reachableShard.forEach(sdb => {
    const caps = shardNodeCaps[sdb.id] || { readCap: 16000, writeCap: 6500 };
    const arr = dbArrivals[sdb.id] || { read: 0, write: 0 };
    perNodeLoadRatio[sdb.id] = Math.max(
      caps.readCap > 0 ? arr.read / caps.readCap : 999,
      caps.writeCap > 0 ? arr.write / caps.writeCap : 999
    );
  });

  const dbReadCapacity = sqlReadCapacity + shardReadCapacity;
  const dbWriteCapacity = sqlPrimaryWriteCapacity + shardWriteCapacity;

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

  const serverLoad = computeNodes.length > 0 ? peakServerLoad : 999;
  const readLoad = dbReadCapacity > 0 ? readsToDatabase / dbReadCapacity : 999;
  const writeLoad = dbWriteCapacity > 0 ? writesToDatabase / dbWriteCapacity : 999;
  const dbLoad = storageNodes.length > 0 ? Math.max(readLoad, writeLoad) : 999;
  const lbLoad = routingNodes.length > 0 ? peakLbLoad : 0;

  const hasMultiSqlReplicas = reachableSql.some(db => (db.count || 1) > 1);
  const sqlWriteRatio =
    sqlPrimaryWriteCapacity > 0 ? sqlWritesReceived / sqlPrimaryWriteCapacity : 0;
  const replicationLagMs = hasMultiSqlReplicas
    ? sqlWriteRatio < 0.7
      ? Math.round(sqlWriteRatio * 18)
      : Math.round(15 + Math.pow(Math.max(0, sqlWriteRatio - 0.7), 1.4) * 200)
    : 0;

  let chaosSpofFailed = false;
  if (chaosVictimId && reachableIds.has(chaosVictimId)) {
    const victim = nodeMap[chaosVictimId];
    if (victim) {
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
        (byType['CACHE'] || []).length === 1 &&
        (victim.tier || 1) < 2 &&
        (victim.count || 1) < 2
      ) {
        chaosSpofFailed = true;
        configErrors.push(
          'Single Point of Failure (SPOF): Standalone Tier-1 Redis Cache crashed during Chaos Monkey! Upgrade to Tier 2 (Redis Sentinel HA) or 2x replicas.'
        );
      }
    }
  }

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

  let latencyMs = Math.max(5, 11 - maxEventualConsistencyLatencySave);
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
  if (staticHandlers.length > 0) {
    latencyMs = Math.max(4, Math.round(latencyMs * 0.85));
  }
  if (computeNodes.length === 0 || storageNodes.length === 0 || anyComputeMissingStorage) {
    latencyMs = 999;
  }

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
    nodeStatus[node.id] = {
      loadRatio: Math.min(1.5, Math.max(0.08, loadRatio)),
      isOverloaded: loadRatio > 1.05 || (qMeta ? qMeta.droppedWrites > 0 : false),
      isDead: isAffectedByChaos && (loadRatio > 1.1 || chaosSpofFailed),
      isUnconnected: false,
      incomingRps: Math.round(nodeFlow[node.id]?.totalIn || 0),
      ...(qMeta ? { queueBacklog: Math.round(qMeta.backlog), bufferCapacity: Math.round(qMeta.bufferCapacity) } : {})
    };
  });

  if (computeNodes.length === 0 && routingTrafficTotal > 0) {
    netIncomingRps = routingTrafficTotal;
  }

  const totalQueueBufferCapacity = Object.values(nodeQueueMetrics).reduce(
    (sum, q) => sum + (q.bufferCapacity || 0),
    0
  );

  return {
    totalCost,
    totalPower,
    hasSPOF,
    spofWarnings,
    configErrors,
    unconnectedCount: isolatedNodes.length + connectedButUnreachable.length,
    serverLoad,
    dbLoad,
    lbLoad,
    latencyMs,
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
    nextSimState: {
      queueDepths: nextQueueDepths,
      droppedWrites: totalDroppedWrites,
      replicationLagMs,
      elapsedSec: (simState?.elapsedSec || 0) + nextTickStep
    }
  };
}

export { CHAOS_ELIGIBLE_TYPES };
