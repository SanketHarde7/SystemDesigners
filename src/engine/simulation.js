import { WEAPON_REGISTRY } from '../constants/weapons';

const EDGE_TYPES = new Set(['CDN', 'FIREWALL']);
const ROUTING_TYPES = new Set(['LOAD_BALANCER', 'API_GATEWAY']);
const COMPUTE_TYPES = new Set(['SERVER', 'LAMBDA']);
const FAST_DATA_TYPES = new Set(['CACHE', 'SEARCH_ENGINE', 'OBJECT_STORAGE']);
const STORAGE_TYPES = new Set(['DATABASE', 'SHARD_DB']);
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

    // Edge/Routing directly bypassing Compute into DB/Cache/Queue (except CDN -> Object Storage origin pull)
    if (srcIsEdgeOrRoute && dstIsData && !(src.type === 'CDN' && dst.type === 'OBJECT_STORAGE')) {
      pushUnique(
        `Invalid Topology Wire: ${srcName} cannot talk directly to ${dstName} without a Compute layer (EC2 or Lambda) in between!`
      );
      return;
    }

    // Backwards wiring rules (note: MESSAGE_QUEUE -> SERVER/LAMBDA is explicitly valid consumer pattern!)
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

  // Undirected connected components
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

  // Determine stage rank of root entry points to choose primary ingress component deterministically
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

  // Select ingress roots inside primaryComp
  const primarySet = new Set(primaryComp);
  const compZeroIn = primaryComp.filter(id => inAdj[id].length === 0);
  const entryCandidates = compZeroIn.filter(id => PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
  let ingressRoots = [];

  if (entryCandidates.length > 0) {
    const bestPrio = Math.min(...entryCandidates.map(id => getEntryPriority(nodeMap[id].type)));
    ingressRoots = entryCandidates.filter(id => getEntryPriority(nodeMap[id].type) === bestPrio);
  } else if (compZeroIn.length > 0) {
    // Edge case: e.g. only DB on board or cycle; pick public entry node or zero-in root
    const anyPublic = primaryComp.filter(id => PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
    ingressRoots = anyPublic.length > 0 ? [anyPublic[0]] : [compZeroIn[0]];
  } else if (primaryComp.length > 0) {
    // Directed cycle with no inDegree===0 root: pick frontmost public node deterministically
    const sorted = [...primaryComp].sort((a, b) => {
      const pa = getEntryPriority(nodeMap[a].type);
      const pb = getEntryPriority(nodeMap[b].type);
      return pa !== pb ? pa - pb : a.localeCompare(b);
    });
    ingressRoots = [sorted[0]];
  }

  // Directed reachability from ingressRoots + topological ordering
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

  // Topological order over reachable subgraph using Kahn's algorithm (cycle-safe)
  const subInDegree = {};
  reachableIds.forEach(id => {
    subInDegree[id] = 0;
  });
  reachableIds.forEach(u => {
    outAdj[u].forEach(v => {
      if (reachableIds.has(v)) subInDegree[v] += 1;
    });
  });

  const topoQueue = [...ingressRoots].filter(id => subInDegree[id] === 0);
  reachableIds.forEach(id => {
    if (subInDegree[id] === 0 && !topoQueue.includes(id)) topoQueue.push(id);
  });

  const topoOrder = [];
  const inTopo = new Set();
  while (topoQueue.length > 0) {
    const u = topoQueue.shift();
    if (inTopo.has(u)) continue;
    inTopo.add(u);
    topoOrder.push(u);
    outAdj[u].forEach(v => {
      if (!reachableIds.has(v)) return;
      subInDegree[v] -= 1;
      if (subInDegree[v] <= 0 && !inTopo.has(v)) {
        topoQueue.push(v);
      }
    });
  }

  const hasCycle = topoOrder.length < reachableIds.size;
  if (hasCycle) {
    reachableIds.forEach(id => {
      if (!inTopo.has(id)) topoOrder.push(id);
    });
  }

  // Also precompute reverse reachability: which nodes can reach storage or compute
  const canReachTypes = (startId, targetTypeSet) => {
    const q = [startId];
    const seen = new Set([startId]);
    while (q.length > 0) {
      const curr = q.shift();
      if (targetTypeSet.has(nodeMap[curr]?.type)) return true;
      for (const nxt of outAdj[curr] || []) {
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
  const tierData = getTierData(node);
  const count = node.count || 1;
  const chaos = getChaosSurvivalFactor(node, sameLayerCount, chaosVictimId);

  if (STORAGE_TYPES.has(node.type)) {
    const consistency = node.consistencyMode || 'STRONG';
    const consWriteMult = consistency === 'EVENTUAL' ? 1.35 : 1.0;
    const readCap = (tierData.readRps || 1600) * count * chaos;
    // CRITICAL REAL-WORLD PHYSICS:
    // SQL Primary-Replica replicas scale READS + failover, NOT writes (single Primary Master)!
    // Only SHARD_DB scales write throughput horizontally across shards!
    const writeCap =
      node.type === 'DATABASE'
        ? (tierData.writeRps || 700) * consWriteMult * chaos
        : (tierData.writeRps || 6500) * count * consWriteMult * chaos;
    return { readCap, writeCap, rpsCap: readCap + writeCap, chaos };
  }

  const baseRps = tierData.rps || 1000;
  return { rpsCap: baseRps * count * chaos, chaos };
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
 * - Flags disconnected islands, unreachable components, and missing compute/storage paths.
 * - Enforces single-Primary SQL write limits vs multi-shard SHARD_DB write scaling.
 * - Simulates dt=1s Message Queue backlogs & buffer overflow dynamically (or projects sustained steady-state over 15s when simState === null).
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

  // 1. Hardware Cost & Power across ALL placed nodes on canvas
  nodes.forEach(node => {
    const reg = WEAPON_REGISTRY[node.type];
    if (!reg) return;
    const tierData = getTierData(node);
    const count = node.count || 1;
    totalCost += Math.round(reg.cost * (tierData.costMult || 1) * count);
    totalPower += Math.round(reg.power * (tierData.powerMult || 1) * count);
  });

  // 2. Build Graph & Detect Unwired / Disconnected Islands / Unreachable Nodes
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

  // 3. Validate Edge Anti-Patterns
  validateWiringRules(validEdges, nodeMap).forEach(err => configErrors.push(err));

  // Group reachable nodes by type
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

  // Global LB/Routing flags from reachable routing nodes
  const routingNodes = [...(byType['LOAD_BALANCER'] || []), ...(byType['API_GATEWAY'] || [])];
  const computeNodes = [...(byType['SERVER'] || []), ...(byType['LAMBDA'] || [])];
  const storageNodes = [...(byType['DATABASE'] || []), ...(byType['SHARD_DB'] || [])];
  const staticHandlers = [...(byType['CDN'] || []), ...(byType['OBJECT_STORAGE'] || [])];

  let lbEfficiencyMult = 1.12;
  let hasIpHash = false;
  let totalLbCount = 0;
  routingNodes.forEach(lb => {
    const algo = lb.routingAlgo || 'LEAST_CONN';
    if (algo === 'LEAST_CONN') lbEfficiencyMult = Math.max(lbEfficiencyMult, 1.18);
    if (algo === 'IP_HASH') hasIpHash = true;
    totalLbCount += lb.count || 1;
  });

  // 4. Initialize Traffic Injection into Ingress Roots
  const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0.0, bot: 0.0 };
  const incomingRps = targetRps;
  const totalStatic = incomingRps * (profile.static || 0);
  const totalBot = incomingRps * (profile.bot || 0);
  const totalRead = incomingRps * (profile.read ?? 0.7);
  const totalWrite = incomingRps * (profile.write ?? 0.3);

  // Track flow per node & per edge
  const nodeFlow = {};
  nodes.forEach(n => {
    nodeFlow[n.id] = {
      read: 0,
      write: 0,
      static: 0,
      bot: 0,
      edgeStaticRead: 0, // fraction of read eligible for edge static offload when split between parallel CDN & WAF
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

  // Inject traffic cleanly into ingressRoots (supporting parallel CDN + FIREWALL like Mission 8)
  const cdnRoots = ingressRoots.filter(id => nodeMap[id].type === 'CDN');
  const fwRoots = ingressRoots.filter(id => nodeMap[id].type === 'FIREWALL');

  if (cdnRoots.length > 0 && fwRoots.length > 0) {
    // Edge PoPs handle static assets + edge-cacheable read segment (30%); WAF inspects dynamic API + bots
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

  // Helper: estimate SQL primary vs SHARD_DB write headroom reachable downstream of a queue node
  const computeSubtreeStorageWriteCap = startId => {
    const seen = new Set([startId]);
    const q = [startId];
    let maxSqlWrite = 0;
    let totalShardWrite = 0;
    while (q.length > 0) {
      const curr = q.shift();
      const node = nodeMap[curr];
      if (node && STORAGE_TYPES.has(node.type)) {
        const cap = getEffectiveCapacity(node, sameLayerCounts[node.type] || 1, chaosVictimId);
        if (node.type === 'DATABASE') {
          maxSqlWrite = Math.max(maxSqlWrite, cap.writeCap);
        } else {
          totalShardWrite += cap.writeCap;
        }
      }
      (outAdj[curr] || []).forEach(nxt => {
        if (!seen.has(nxt)) {
          seen.add(nxt);
          q.push(nxt);
        }
      });
    }
    return maxSqlWrite + totalShardWrite;
  };

  // Accumulators for global summary telemetry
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

  // Track which reads/writes reached storage vs stalled
  let anyComputeMissingStorage = false;
  const computeReadArrivals = {};
  const dbArrivals = {}; // nodeId -> { read, write }

  // 5. Traverse DAG in topological order
  topoOrder.forEach(id => {
    const node = nodeMap[id];
    const flow = nodeFlow[id];
    if (!node || !flow) return;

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

      // Forward origin traffic to non-ObjectStorage targets, or static misses to ObjectStorage if present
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
        splits.forEach(s =>
          addEdgeFlow(id, s.id, { static: remStatic * s.share }, 'ORIGIN')
        );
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
      return;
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
      return;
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
      return;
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

      // Handle Object Storage offload attached directly to Compute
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
        splits.forEach(s =>
          addEdgeFlow(id, s.id, { static: flow.static * s.share }, 'STATIC')
        );
      }

      // Compute cache hit & write amplification from reachable downstream Caches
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
        cSplits.forEach(s =>
          addEdgeFlow(id, s.id, { read: flow.read * s.share }, 'CACHE')
        );
      }

      if (flow.read > 0) {
        totalReadIntoCacheOrCompute += flow.read;
        effectiveCacheHitWeightedSum += flow.read * localCacheHit;
      }

      // Stateful compute penalty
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

      // Unblocked L7 bot/credential-stuffing requests trigger expensive uncached auth/DB paths (2x compute cost)
      const weightedBotCompute = flow.bot * 2.0;
      const computeWork = Math.max(0, totalIn - objOffloadedHere + (weightedBotCompute - flow.bot));
      const ratio = effCap > 0 ? computeWork / effCap : 999;
      perNodeLoadRatio[id] = ratio;
      peakServerLoad = Math.max(peakServerLoad, ratio);

      // Compute downstream forwarding: read misses & writes
      const readMisses = flow.read * (1 - localCacheHit);
      const amplifiedWrites = flow.write * localWriteAmp + flow.workerWrite;
      computeReadArrivals[id] = readMisses;

      // Check Cache -> Storage read-through wiring
      const cachesWithDbPath = cacheTargets.filter(cid =>
        (outAdj[cid] || []).some(t => STORAGE_TYPES.has(nodeMap[t].type))
      );

      // Direct storage targets vs queued storage targets
      if (queueTargets.length > 0) {
        // Async writes flow into MESSAGE_QUEUE(s)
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

        // If Worker write also exists on this node (mixed node), forward to direct DB
        if (flow.workerWrite > 0 && dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: flow.workerWrite * s.share }, 'DB')
          );
        }
      } else if (dbTargets.length > 0) {
        // Synchronous writes straight to DB
        if (amplifiedWrites > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { write: amplifiedWrites * s.share }, 'DB')
          );
        }
      } else if (downstreamCompute.length > 0) {
        // Microservice hop compute -> compute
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
            {
              read: readMisses * s.share,
              write: amplifiedWrites * s.share
            },
            'RPC'
          )
        );
      }

      // Route synchronous read misses cleanly:
      if (readMisses > 0) {
        if (dbTargets.length > 0) {
          const dbSplits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
          dbSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'DB_READ')
          );
        } else if (cachesWithDbPath.length > 0) {
          // Read-through cache: already sent flow.read to cache; tag cache to forward misses!
          cachesWithDbPath.forEach(cid => {
            nodeFlow[cid].forwardReadMiss = (nodeFlow[cid].forwardReadMiss || 0) + readMisses / cachesWithDbPath.length;
          });
        } else if (queueTargets.length > 0 && queueTargets.some(qid => canReachTypes(qid, STORAGE_TYPES))) {
          // Auto-wire fallback (e.g. Mission 8 initialConnections `srv-1 -> queue-1 -> shard-1`):
          // sync read misses pass through topology to storage downstream without queuing in async write buffer
          const reachingQueues = queueTargets.filter(qid => canReachTypes(qid, STORAGE_TYPES));
          const qSplits = splitAcrossTargets(
            reachingQueues,
            nodeMap,
            sameLayerCounts,
            chaosVictimId,
            true
          );
          qSplits.forEach(s =>
            addEdgeFlow(id, s.id, { read: readMisses * s.share }, 'ASYNC_AND_READ')
          );
        } else if (downstreamCompute.length === 0) {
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
      } else if (
        queueTargets.length === 0 &&
        dbTargets.length === 0 &&
        downstreamCompute.length === 0 &&
        cachesWithDbPath.length === 0 &&
        (flow.read > 0 || flow.write > 0)
      ) {
        anyComputeMissingStorage = true;
      }
      return;
    }

    // --- CACHE / SEARCH_ENGINE ---
    if (node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts[node.type], chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? flow.read / cap : 1.0;

      const dbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      if (dbTargets.length > 0 && (flow.forwardReadMiss || 0) > 0) {
        const splits = splitAcrossTargets(dbTargets, nodeMap, sameLayerCounts, chaosVictimId, true);
        splits.forEach(s =>
          addEdgeFlow(
            id,
            s.id,
            { read: flow.forwardReadMiss * s.share },
            'CACHE_MISS'
          )
        );
      }
      return;
    }

    // --- OBJECT_STORAGE ---
    if (node.type === 'OBJECT_STORAGE') {
      const cap = getEffectiveCapacity(node, sameLayerCounts.OBJECT_STORAGE, chaosVictimId).rpsCap;
      perNodeLoadRatio[id] = cap > 0 ? totalIn / cap : 1.0;
      return;
    }

    // --- MESSAGE_QUEUE (Stateful Discrete-Time Buffer!) ---
    if (node.type === 'MESSAGE_QUEUE') {
      writeBufferActive = true;
      const delivery = node.deliveryGuarantee || 'AT_LEAST_ONCE';
      const speedMult = delivery === 'AT_MOST_ONCE' ? 1.25 : 1.0;

      if (delivery === 'AT_MOST_ONCE' && requiresStrongConsistency) {
        configErrors.push(
          'Dropped Orders Detected: Message Queue is set to "At-Most-Once (Fire & Forget)" during a financial checkout sale! Switch to At-Least-Once + Idempotency.'
        );
      }

      const chaosFactor = getChaosSurvivalFactor(node, sameLayerCounts.MESSAGE_QUEUE, chaosVictimId);
      const ingestCap = (tierData.rps || 5000) * count * speedMult * chaosFactor;
      const bufferCap = (tierData.bufferCapacity || 6000) * count * (chaosFactor < 0.8 ? chaosFactor : 1.0);
      const enqueueRate = flow.write;

      const workerTargets = outTargets.filter(t => COMPUTE_TYPES.has(nodeMap[t].type));
      const directDbTargets = outTargets.filter(t => STORAGE_TYPES.has(nodeMap[t].type));
      const consumerTargets = [...workerTargets, ...directDbTargets];

      let workerCap = Infinity;
      if (workerTargets.length > 0) {
        workerCap = workerTargets.reduce((sum, wid) => {
          const wNode = nodeMap[wid];
          return sum + getEffectiveCapacity(wNode, sameLayerCounts[wNode.type], chaosVictimId).rpsCap;
        }, 0);
      }

      const downstreamDbWriteCap = computeSubtreeStorageWriteCap(id);
      const hasConsumerPath = consumerTargets.length > 0 && downstreamDbWriteCap > 0;
      const drainCap = hasConsumerPath
        ? Math.min(ingestCap, workerCap, downstreamDbWriteCap)
        : 0;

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

      let prevDepth = simState?.queueDepths ? (simState.queueDepths[id] || 0) : 0;
      let drainedRate = 0;
      let newBacklog = 0;
      let overflowRate = 0;
      let peakInWindow = 0;
      const netDelta = enqueueRate - drainCap;

      if (simState === null) {
        // Live canvas steady-state projection (15s window) so sustained overload is caught immediately
        const horizon = DEFAULT_STEADY_PROJECTION_SEC;
        if (enqueueRate <= drainCap) {
          drainedRate = Math.min(enqueueRate, ingestCap);
          newBacklog = 0;
          peakInWindow = 0;
        } else {
          // Under sustained overload (enqueue > downstream drain), backlog grows by netDelta/sec!
          drainedRate = Math.min(drainCap, ingestCap);
          const projected = netDelta * horizon;
          peakInWindow = projected;
          if (projected > bufferCap) {
            overflowRate = (projected - bufferCap) / horizon;
            newBacklog = bufferCap;
          } else {
            newBacklog = projected;
          }
          anySustainedQueueOverload = true;
          const timeToFull = netDelta > 0 ? Math.max(1, Math.round(bufferCap / netDelta)) : 1;
          configErrors.push(
            `Sustained Queue Overload: Incoming writes (${Math.round(enqueueRate)}/s) exceed downstream DB/Worker drain rate (${Math.round(drainCap)}/s). Backlog grows +${Math.round(netDelta)}/s and overflows the ${Math.round(bufferCap).toLocaleString()} buffer in ~${timeToFull}s!`
          );
        }
      } else {
        // Explicit discrete time step: backlog(t + dt) = max(0, backlog(t) + (enqueue - drainCap) * dt)
        const acceptRate = Math.min(enqueueRate, ingestCap);
        const rejectedAtIngest = Math.max(0, enqueueRate - ingestCap);
        const availableMessages = prevDepth + acceptRate * nextTickStep;
        const maxDrainMessages = drainCap * nextTickStep;
        const drainedMessages = Math.min(availableMessages, maxDrainMessages);
        drainedRate = drainedMessages / nextTickStep;
        const rawBacklog = Math.max(0, availableMessages - drainedMessages);
        const bufferOverflowMsgs = Math.max(0, rawBacklog - bufferCap);
        newBacklog = Math.min(rawBacklog, bufferCap);
        peakInWindow = rawBacklog;
        overflowRate = rejectedAtIngest + bufferOverflowMsgs / nextTickStep;
      }

      if (overflowRate > 0) {
        totalDroppedWrites += overflowRate;
        queueAlerts.push({
          nodeId: id,
          status: 'OVERFLOW',
          backlog: Math.round(newBacklog),
          bufferCapacity: Math.round(bufferCap),
          enqueueRate: Math.round(enqueueRate),
          drainRate: Math.round(drainCap),
          droppedWrites: Math.round(overflowRate),
          growthRate: Math.round(netDelta)
        });
        if (simState !== null) {
          configErrors.push(
            `Queue Buffer Overflow: ${Math.round(newBacklog).toLocaleString()}/${Math.round(bufferCap).toLocaleString()} messages queued, dropping ${Math.round(overflowRate)} writes/s! Upgrade Queue tier or increase DB/Worker drain throughput.`
          );
        }
      } else if (netDelta > 0 || newBacklog > 0) {
        queueAlerts.push({
          nodeId: id,
          status: netDelta > 0 ? 'ACCUMULATING' : 'DRAINING',
          backlog: Math.round(newBacklog),
          bufferCapacity: Math.round(bufferCap),
          enqueueRate: Math.round(enqueueRate),
          drainRate: Math.round(drainCap),
          droppedWrites: 0,
          growthRate: Math.round(netDelta)
        });
      }

      nextQueueDepths[id] = newBacklog;
      nodeQueueMetrics[id] = {
        backlog: newBacklog,
        bufferCapacity: bufferCap,
        enqueueRate,
        drainRate: drainedRate,
        drainCap,
        droppedWrites: overflowRate
      };
      queueBacklogPeak = Math.max(queueBacklogPeak, peakInWindow, newBacklog);

      const bufferUtilization = bufferCap > 0 ? peakInWindow / bufferCap : 1.0;
      perNodeLoadRatio[id] = Math.max(ingestRatio, bufferUtilization, overflowRate > 0 ? 1.25 : 0);

      // Forward drained writes to Worker Compute (preferred if present) else direct DB,
      // and pass any fallback synchronous reads straight to DB path
      if (workerTargets.length > 0) {
        const wSplits = splitAcrossTargets(
          workerTargets,
          nodeMap,
          sameLayerCounts,
          chaosVictimId,
          true
        );
        wSplits.forEach(s =>
          addEdgeFlow(
            id,
            s.id,
            { workerWrite: drainedRate * s.share, read: flow.read * s.share },
            'CONSUME'
          )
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
          addEdgeFlow(
            id,
            s.id,
            { write: drainedRate * s.share, read: flow.read * s.share },
            'DB'
          )
        );
      }
      return;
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
  });

  // 6. Compute Reachable Storage Capacity (SQL 1x Primary vs SHARD_DB Horizontal Shards)
  let sqlReadCapacity = 0;
  let sqlPrimaryWriteCapacity = 0;
  let sqlReadsReceived = 0;
  let sqlWritesReceived = 0;

  let shardReadCapacity = 0;
  let shardWriteCapacity = 0;
  let shardReadsReceived = 0;
  let shardWritesReceived = 0;

  const reachableSql = byType['DATABASE'] || [];
  const reachableShard = byType['SHARD_DB'] || [];

  reachableSql.forEach(db => {
    const tierData = getTierData(db);
    const count = db.count || 1;
    const consistency = db.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Database is set to Eventual Consistency during a financial/inventory transaction flow! Switch Database to Strong ACID Consistency.'
      );
    }
    const consWriteMult = consistency === 'EVENTUAL' ? 1.35 : 1.0;

    // Reads scale by replica count (with chaos degradation if single node)
    const chaosRead = getChaosSurvivalFactor(db, reachableSql.length + reachableShard.length, chaosVictimId);
    sqlReadCapacity += (tierData.readRps || 1600) * count * chaosRead;

    // Writes go through SINGLE Primary Master (NEVER multiplied by SQL replica `count`!)
    // If count >= 2 or tier >= 3 or another SQL node exists, failover standby preserves primary write survival under chaos
    const hasSqlStandby = count >= 2 || (db.tier || 1) >= 3 || reachableSql.length >= 2;
    const chaosWrite =
      chaosVictimId === db.id ? (hasSqlStandby ? 0.95 : 0.4) : 1.0;
    const nodePrimaryWrite = (tierData.writeRps || 700) * consWriteMult * chaosWrite;
    sqlPrimaryWriteCapacity = Math.max(sqlPrimaryWriteCapacity, nodePrimaryWrite);

    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    sqlReadsReceived += arr.read;
    sqlWritesReceived += arr.write;
  });

  reachableShard.forEach(sdb => {
    const tierData = getTierData(sdb);
    const count = sdb.count || 1;
    const consistency = sdb.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Sharded DB is set to Eventual Consistency on a strict transactional mission! Switch to Strong Quorum Consistency.'
      );
    }
    const consWriteMult = consistency === 'EVENTUAL' ? 1.35 : 1.0;
    const chaos = getChaosSurvivalFactor(sdb, reachableSql.length + reachableShard.length, chaosVictimId);

    shardReadCapacity += (tierData.readRps || 16000) * count * chaos;
    shardWriteCapacity += (tierData.writeRps || 6500) * count * consWriteMult * chaos;

    const arr = dbArrivals[sdb.id] || { read: 0, write: 0 };
    shardReadsReceived += arr.read;
    shardWritesReceived += arr.write;
  });

  const dbReadCapacity = sqlReadCapacity + shardReadCapacity;
  const dbWriteCapacity = sqlPrimaryWriteCapacity + shardWriteCapacity;

  // Per-storage load ratio
  reachableSql.forEach(db => {
    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    const rLoad = sqlReadCapacity > 0 ? sqlReadsReceived / sqlReadCapacity : 999;
    const wLoad = sqlPrimaryWriteCapacity > 0 ? arr.write / sqlPrimaryWriteCapacity : 999;
    perNodeLoadRatio[db.id] = Math.max(rLoad, wLoad);
  });
  reachableShard.forEach(sdb => {
    const tierData = getTierData(sdb);
    const count = sdb.count || 1;
    const chaos = getChaosSurvivalFactor(sdb, reachableSql.length + reachableShard.length, chaosVictimId);
    const consWriteMult = (sdb.consistencyMode || 'STRONG') === 'EVENTUAL' ? 1.35 : 1.0;
    const sReadCap = (tierData.readRps || 16000) * count * chaos;
    const sWriteCap = (tierData.writeRps || 6500) * count * consWriteMult * chaos;
    const arr = dbArrivals[sdb.id] || { read: 0, write: 0 };
    perNodeLoadRatio[sdb.id] = Math.max(
      sReadCap > 0 ? arr.read / sReadCap : 999,
      sWriteCap > 0 ? arr.write / sWriteCap : 999
    );
  });

  // 7. Missing Compute or Storage Reachability Errors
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
      'Broken Data Path: Compute node has no wired route for read misses or writes to reach persistent Storage.'
    );
  }

  // 8. Global Load Ratios
  const cacheHitRate =
    totalReadIntoCacheOrCompute > 0
      ? effectiveCacheHitWeightedSum / totalReadIntoCacheOrCompute
      : 0;

  const serverLoad = computeNodes.length > 0 ? peakServerLoad : 999;
  const readLoad = dbReadCapacity > 0 ? readsToDatabase / dbReadCapacity : 999;
  const writeLoad = dbWriteCapacity > 0 ? writesToDatabase / dbWriteCapacity : 999;
  const dbLoad = storageNodes.length > 0 ? Math.max(readLoad, writeLoad) : 999;
  const lbLoad = routingNodes.length > 0 ? peakLbLoad : 0;

  // Replication lag on multi-replica SQL setups under high primary write utilization
  const hasMultiSqlReplicas = reachableSql.some(db => (db.count || 1) > 1);
  const sqlWriteRatio =
    sqlPrimaryWriteCapacity > 0 ? sqlWritesReceived / sqlPrimaryWriteCapacity : 0;
  const replicationLagMs = hasMultiSqlReplicas
    ? sqlWriteRatio < 0.7
      ? Math.round(sqlWriteRatio * 18)
      : Math.round(15 + Math.pow(Math.max(0, sqlWriteRatio - 0.7), 1.4) * 200)
    : 0;

  // 9. Chaos Monkey SPOF Checks (Covers LB/APIGW, Single Non-HA Compute, Single-AZ DB, Standalone Cache)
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

  // 10. M/M/1 Queueing Latency Curve + Queue Ingest Saturation Penalty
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

  // 11. Per-Node Status Map (preserving UI contract + adding per-node queue & RPS telemetry)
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

  // Keep netIncomingRps meaningful when edge only terminates cleanly
  if (computeNodes.length === 0 && routingTrafficTotal > 0) {
    netIncomingRps = routingTrafficTotal;
  }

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
