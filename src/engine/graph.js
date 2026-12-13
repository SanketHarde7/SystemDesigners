import { WEAPON_REGISTRY } from '../constants/weapons';

export const USER_NODE_ID = '__USERS__';

export const EDGE_TYPES = new Set(['CDN', 'FIREWALL']);
export const ROUTING_TYPES = new Set(['LOAD_BALANCER', 'API_GATEWAY', 'REVERSE_PROXY']);
export const COMPUTE_TYPES = new Set(['SERVER', 'LAMBDA']);
export const WORKER_TYPES = new Set(['WORKER']);
export const FAST_DATA_TYPES = new Set(['CACHE', 'SEARCH_ENGINE', 'OBJECT_STORAGE']);
export const STORAGE_TYPES = new Set(['DATABASE', 'SHARD_DB']);
export const QUEUE_TYPE_SET = new Set(['MESSAGE_QUEUE']);

export const PUBLIC_ENTRY_TYPES = new Set([
  'CDN',
  'FIREWALL',
  'LOAD_BALANCER',
  'API_GATEWAY',
  'REVERSE_PROXY',
  'SERVER',
  'LAMBDA'
]);

export const CHAOS_ELIGIBLE_TYPES = new Set([
  'SERVER',
  'LAMBDA',
  'WORKER',
  'LOAD_BALANCER',
  'API_GATEWAY',
  'REVERSE_PROXY',
  'DATABASE',
  'SHARD_DB',
  'CACHE',
  'MESSAGE_QUEUE'
]);

export function validateWiringRules() {
  // Phase A: Free wiring model accepts any directed wire; behaviour is derived from traffic routing.
  return [];
}

function computeCycleData(reachableIds, outAdj) {
  let indexCounter = 0;
  const indices = {};
  const lowlink = {};
  const onStack = new Set();
  const stack = [];
  const sccIdByNode = {};
  let sccCounter = 0;
  const cycleNodeIds = new Set();

  const sortedNodes = Array.from(reachableIds).sort();

  const strongConnect = v => {
    indices[v] = indexCounter;
    lowlink[v] = indexCounter;
    indexCounter += 1;
    stack.push(v);
    onStack.add(v);

    const neighbors = (outAdj[v] || []).filter(w => reachableIds.has(w));
    for (const w of neighbors) {
      if (indices[w] === undefined) {
        strongConnect(w);
        lowlink[v] = Math.min(lowlink[v], lowlink[w]);
      } else if (onStack.has(w)) {
        lowlink[v] = Math.min(lowlink[v], indices[w]);
      }
    }

    if (lowlink[v] === indices[v]) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        sccIdByNode[w] = sccCounter;
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) {
        comp.forEach(id => cycleNodeIds.add(id));
      }
      sccCounter += 1;
    }
  };

  sortedNodes.forEach(id => {
    if (indices[id] === undefined) strongConnect(id);
  });

  const cycleEdgeKeys = new Set();
  sortedNodes.forEach(u => {
    (outAdj[u] || []).forEach(v => {
      if (reachableIds.has(v) && sccIdByNode[u] === sccIdByNode[v]) {
        cycleEdgeKeys.add(`${u}->${v}`);
      }
    });
  });

  return { cycleNodeIds, cycleEdgeKeys, sccIdByNode };
}

export function buildGraphTopology(nodes, connections) {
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
  const userOutEdges = [];
  const userInEdges = [];
  const userEdgeSet = new Set();
  const userConnectedOut = new Set();
  const userConnectedIn = new Set();

  (connections || []).forEach(c => {
    if (!c || c.from === c.to) return;
    if (c.from === USER_NODE_ID && nodeMap[c.to]) {
      const uKey = `${USER_NODE_ID}->${c.to}`;
      if (!userEdgeSet.has(uKey)) {
        userEdgeSet.add(uKey);
        userOutEdges.push({ from: USER_NODE_ID, to: c.to, key: uKey });
        userConnectedOut.add(c.to);
      }
      return;
    }
    if (c.to === USER_NODE_ID && nodeMap[c.from]) {
      const uKey = `${c.from}->${USER_NODE_ID}`;
      if (!userEdgeSet.has(uKey)) {
        userEdgeSet.add(uKey);
        userInEdges.push({ from: c.from, to: USER_NODE_ID, key: uKey });
        userConnectedIn.add(c.from);
      }
      return;
    }
    if (!nodeMap[c.from] || !nodeMap[c.to]) return;
    const key = `${c.from}->${c.to}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    validEdges.push({ from: c.from, to: c.to, key });
    outAdj[c.from].push(c.to);
    inAdj[c.to].push(c.from);
    undirAdj[c.from].add(c.to);
    undirAdj[c.to].add(c.from);
  });

  const hasExplicitUserWires = userOutEdges.length > 0 || userInEdges.length > 0;
  // Treat nodes wired directly to/from Users as connected via the shared ingress origin
  if (hasExplicitUserWires) {
    const userNeighbors = Array.from(new Set([...userConnectedOut, ...userConnectedIn]));
    for (let i = 1; i < userNeighbors.length; i++) {
      undirAdj[userNeighbors[0]].add(userNeighbors[i]);
      undirAdj[userNeighbors[i]].add(userNeighbors[0]);
    }
  }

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

  const hasAnyWire = id =>
    outAdj[id].length > 0 ||
    inAdj[id].length > 0 ||
    userConnectedOut.has(id) ||
    userConnectedIn.has(id);

  const isolatedNodes =
    nodes.length <= 1
      ? []
      : nodes.filter(n => !hasAnyWire(n.id));

  const wiredGroups =
    nodes.length <= 1
      ? components.filter(c => c.length === 1)
      : components.filter(c => c.length >= 2 || (c.length === 1 && (userConnectedOut.has(c[0]) || userConnectedIn.has(c[0]))));

  const getEntryPriority = type => {
    if (EDGE_TYPES.has(type)) return 1;
    if (ROUTING_TYPES.has(type)) return 2;
    if (COMPUTE_TYPES.has(type)) return 3;
    return 9;
  };

  let primaryComp = wiredGroups[0] || components[0] || [];
  let bestScore = [99, 99, ''];

  (wiredGroups.length > 0 ? wiredGroups : components).forEach(comp => {
    const roots = hasExplicitUserWires
      ? comp.filter(id => userConnectedOut.has(id))
      : comp.filter(id => inAdj[id].length === 0 && PUBLIC_ENTRY_TYPES.has(nodeMap[id].type));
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

  if (hasExplicitUserWires) {
    ingressRoots = Array.from(userConnectedOut).filter(id => primarySet.has(id));
  } else if (entryCandidates.length > 0) {
    ingressRoots = entryCandidates;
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

  const { cycleNodeIds, cycleEdgeKeys } = computeCycleData(reachableIds, outAdj);
  if (hasExplicitUserWires) {
    userConnectedIn.forEach(u => {
      if (reachableIds.has(u)) {
        cycleNodeIds.add(u);
        cycleEdgeKeys.add(`${u}->${USER_NODE_ID}`);
      }
    });
  }
  const hasCycle = cycleNodeIds.size > 0;

  const dagOutAdj = {};
  reachableIds.forEach(id => {
    dagOutAdj[id] = (outAdj[id] || []).filter(
      v => reachableIds.has(v) && !cycleEdgeKeys.has(`${id}->${v}`)
    );
  });

  const isDownstreamOfQueue = new Set();
  const qMark = [];
  reachableIds.forEach(id => {
    if (nodeMap[id]?.type === 'MESSAGE_QUEUE') {
      (dagOutAdj[id] || []).forEach(nxt => {
        if (!isDownstreamOfQueue.has(nxt)) {
          isDownstreamOfQueue.add(nxt);
          qMark.push(nxt);
        }
      });
    }
  });
  while (qMark.length > 0) {
    const curr = qMark.shift();
    (dagOutAdj[curr] || []).forEach(nxt => {
      if (!isDownstreamOfQueue.has(nxt)) {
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
    dagOutAdj[u].forEach(v => {
      subInDegree[v] += 1;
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
    dagOutAdj[u].forEach(v => {
      subInDegree[v] -= 1;
      if (subInDegree[v] <= 0 && !inTopo.has(v)) {
        readyNodes.push(v);
      }
    });
  }

  reachableIds.forEach(id => {
    if (!inTopo.has(id)) topoOrder.push(id);
  });

  // Track which nodes genuinely sit behind a non-cyclic path through Routing (LB/GW) or Compute (Server/Lambda)
  const hasUpstreamRouting = new Set();
  const hasUpstreamCompute = new Set();
  topoOrder.forEach(u => {
    const uType = nodeMap[u]?.type;
    const passRouting = hasUpstreamRouting.has(u) || ROUTING_TYPES.has(uType);
    const passCompute = hasUpstreamCompute.has(u) || COMPUTE_TYPES.has(uType);
    if (!passRouting && !passCompute) return;
    // Storage terminates requests (does not act as upstream client into downstream hops)
    if (STORAGE_TYPES.has(uType)) return;
    (dagOutAdj[u] || []).forEach(v => {
      if (passRouting) hasUpstreamRouting.add(v);
      if (passCompute) hasUpstreamCompute.add(v);
    });
  });

  const canReachTypes = (startId, targetTypeSet, excludedTypeSet = null) => {
    const q = [startId];
    const seen = new Set([startId]);
    while (q.length > 0) {
      const curr = q.shift();
      const currType = nodeMap[curr]?.type;
      if (curr !== startId && excludedTypeSet?.has(currType)) continue;
      if (targetTypeSet.has(currType)) return true;
      for (const nxt of dagOutAdj[curr] || []) {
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
    dagOutAdj,
    inAdj,
    validEdges,
    components,
    isolatedNodes,
    wiredGroups,
    primarySet,
    ingressRoots,
    hasExplicitUserWires,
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
  };
}

export function buildAutoConnections(nodeList) {
  const newConns = [];
  const addEdge = (from, to) => {
    if (from !== to && !newConns.some(c => c.from === from && c.to === to)) {
      newConns.push({ from, to });
    }
  };

  const edgeNodes = nodeList.filter(n => n.type === 'CDN' || n.type === 'FIREWALL');
  const routingNodes = nodeList.filter(
    n => n.type === 'LOAD_BALANCER' || n.type === 'API_GATEWAY' || n.type === 'REVERSE_PROXY'
  );
  const computeNodes = nodeList.filter(n => n.type === 'SERVER' || n.type === 'LAMBDA');
  const workerNodes = nodeList.filter(n => n.type === 'WORKER');
  const fastDataNodes = nodeList.filter(
    n => n.type === 'CACHE' || n.type === 'SEARCH_ENGINE' || n.type === 'OBJECT_STORAGE'
  );
  const queueNodes = nodeList.filter(n => n.type === 'MESSAGE_QUEUE');
  const dbNodes = nodeList.filter(n => n.type === 'DATABASE' || n.type === 'SHARD_DB');

  if (routingNodes.length > 0) {
    edgeNodes.forEach(e => routingNodes.forEach(r => addEdge(e.id, r.id)));
    routingNodes.forEach(r => computeNodes.forEach(c => addEdge(r.id, c.id)));
  } else {
    edgeNodes.forEach(e => computeNodes.forEach(c => addEdge(e.id, c.id)));
  }

  computeNodes.forEach(s => {
    fastDataNodes.forEach(c => addEdge(s.id, c.id));
    dbNodes.forEach(d => addEdge(s.id, d.id));
    queueNodes.forEach(q => addEdge(s.id, q.id));
  });

  if (workerNodes.length > 0 && queueNodes.length > 0) {
    queueNodes.forEach(q => workerNodes.forEach(w => addEdge(q.id, w.id)));
    workerNodes.forEach(w => dbNodes.forEach(d => addEdge(w.id, d.id)));
  } else {
    queueNodes.forEach(q => dbNodes.forEach(d => addEdge(q.id, d.id)));
  }
  return newConns;
}
