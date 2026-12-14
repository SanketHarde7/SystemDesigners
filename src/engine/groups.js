import {
  CARD_WIDTH,
  CARD_HEIGHT,
  MIN_GAP_X,
  MIN_GAP_Y,
  getNodeBoundingBox,
  getIngressBoundingBox,
  boxesOverlap,
  findNonOverlappingPosition
} from './layout';
import { buildServiceNameMap } from './observability';
import { USER_NODE_ID } from './graph';

export const MAX_GROUP_SIZE = Infinity;

export function getGroupId(node) {
  return node?.groupId || node?.id || '';
}

export function getGroupSiblings(nodes = [], targetNodeId) {
  const target = nodes.find(n => n.id === targetNodeId) || null;
  if (!target) return { target: null, groupId: null, siblings: [] };
  const groupId = getGroupId(target);
  const siblings = nodes.filter(n => getGroupId(n) === groupId);
  return { target, groupId, siblings };
}

export function getGroupCountsMap(nodes = []) {
  const counts = {};
  (nodes || []).forEach(n => {
    const gid = getGroupId(n);
    counts[gid] = (counts[gid] || 0) + 1;
  });
  return counts;
}

/**
 * Migrates / expands saved designs or mission initialNodes containing `count > 1`
 * into separate 1-instance cards sharing a `groupId`, cloning wires and ensuring
 * zero overlapping cards on the canvas.
 */
export function expandNodesToCards(
  rawNodes = [],
  rawConnections = [],
  ingressPos = { x: 16, y: 185 }
) {
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    return { nodes: [], connections: [] };
  }

  const anyMultiCount = rawNodes.some(n => (n.count || 1) > 1);
  const idMap = {};
  const expandedNodes = [];
  const occupied = [getIngressBoundingBox(ingressPos)];
  const Y_STEP = CARD_HEIGHT + 64;

  // Preserve original X/Y on single-copy nodes first when no count>1 expansion shifts columns,
  // otherwise arrange group copies vertically cleanly without overlapping existing cards or HUD.
  rawNodes.forEach(raw => {
    const copies = Math.max(1, Math.round(raw.count || 1));
    const groupId = raw.groupId || raw.id;
    const copyIds = [];

    if (copies === 1 && !anyMultiCount) {
      const card = { ...raw, count: 1, groupId };
      const box = getNodeBoundingBox(card);
      const collides = occupied.some(b => boxesOverlap(box, b, MIN_GAP_X - 16, MIN_GAP_Y - 12));
      if (collides) {
        const freePos = findNonOverlappingPosition({
          weaponType: card.type,
          existingNodes: expandedNodes,
          ingressPos,
          preferredCenter: { x: (card.x ?? 245) + CARD_WIDTH / 2, y: (card.y ?? 185) + CARD_HEIGHT / 2 }
        });
        card.x = freePos.x;
        card.y = freePos.y;
      }
      occupied.push(getNodeBoundingBox(card));
      expandedNodes.push(card);
      copyIds.push(card.id);
      idMap[raw.id] = copyIds;
      return;
    }

    const rowsPerCol = 5;
    const visibleRows = Math.min(copies, rowsPerCol);
    const totalH = (visibleRows - 1) * Y_STEP;
    const baseCenterY = raw.y ?? 185;
    const startY = Math.max(95, Math.round(baseCenterY - totalH / 2));

    for (let i = 0; i < copies; i++) {
      const copyId = i === 0 ? raw.id : `${raw.id}__c${i + 1}`;
      const subColIdx = Math.floor(i / rowsPerCol);
      const rowIdx = i % rowsPerCol;
      let x = (raw.x ?? 245) + subColIdx * (CARD_WIDTH + 96);
      let y = startY + rowIdx * Y_STEP;

      const candidateBox = { x1: x, y1: y, x2: x + CARD_WIDTH, y2: y + CARD_HEIGHT };
      const hitsExisting = occupied.some(b =>
        boxesOverlap(candidateBox, b, MIN_GAP_X - 16, MIN_GAP_Y - 12)
      );
      if (hitsExisting) {
        const freePos = findNonOverlappingPosition({
          weaponType: raw.type,
          existingNodes: expandedNodes,
          ingressPos,
          preferredCenter: { x: x + CARD_WIDTH / 2, y: y + CARD_HEIGHT / 2 }
        });
        x = freePos.x;
        y = freePos.y;
      }

      const card = {
        ...raw,
        id: copyId,
        groupId,
        count: 1,
        x: Math.round(x),
        y: Math.round(y)
      };
      occupied.push(getNodeBoundingBox(card));
      expandedNodes.push(card);
      copyIds.push(copyId);
    }

    idMap[raw.id] = copyIds;
  });

  const expandedConns = [];
  const edgeSeen = new Set();
  (rawConnections || []).forEach(c => {
    const fromIds = c.from === USER_NODE_ID ? [USER_NODE_ID] : idMap[c.from] || [];
    const toIds = c.to === USER_NODE_ID ? [USER_NODE_ID] : idMap[c.to] || [];
    fromIds.forEach(fId => {
      toIds.forEach(tId => {
        if (fId === tId) return;
        const key = `${fId}->${tId}`;
        if (!edgeSeen.has(key)) {
          edgeSeen.add(key);
          expandedConns.push({ ...c, from: fId, to: tId });
        }
      });
    });
  });

  return { nodes: expandedNodes, connections: expandedConns };
}

/**
 * Adds an unwired sibling card in the same `groupId` cleanly without card overlap
 * or automatic wire cloning. Budget is the only scaling limit.
 */
export function addGroupSibling({
  nodes = [],
  connections = [],
  targetNodeId,
  ingressPos = { x: 16, y: 185 },
  maxGroupSize = Infinity
}) {
  const { target, groupId, siblings } = getGroupSiblings(nodes, targetNodeId);
  if (!target) {
    return { ok: false, reason: 'NOT_FOUND', nodes, connections };
  }
  if (Number.isFinite(maxGroupSize) && siblings.length >= maxGroupSize) {
    return { ok: false, reason: 'MAX_GROUP_SIZE', nodes, connections };
  }

  const existingIds = new Set(nodes.map(n => n.id));
  let idx = siblings.length + 1;
  let siblingId = `${groupId}__c${idx}`;
  while (existingIds.has(siblingId)) {
    idx += 1;
    siblingId = `${groupId}__c${idx}`;
  }

  const anchor = siblings[siblings.length - 1] || target;
  const preferredPos = {
    x: anchor.x + CARD_WIDTH / 2,
    y: anchor.y + CARD_HEIGHT + 56 + CARD_HEIGHT / 2
  };
  const { x, y } = findNonOverlappingPosition({
    weaponType: target.type,
    existingNodes: nodes,
    ingressPos,
    preferredCenter: preferredPos
  });

  const siblingNode = {
    ...target,
    id: siblingId,
    groupId,
    count: 1,
    x,
    y
  };

  return {
    ok: true,
    siblingNode,
    nodes: [...nodes, siblingNode],
    connections: [...connections]
  };
}

/**
 * Removes the newest non-target sibling copy from a group (or keeps 1).
 */
export function removeGroupSibling({ nodes = [], connections = [], targetNodeId }) {
  const { target, siblings } = getGroupSiblings(nodes, targetNodeId);
  if (!target || siblings.length <= 1) {
    return { ok: false, removedId: null, nodes, connections };
  }
  const removable = siblings.filter(s => s.id !== targetNodeId);
  const victim = removable[removable.length - 1];
  if (!victim) return { ok: false, removedId: null, nodes, connections };

  return {
    ok: true,
    removedId: victim.id,
    nodes: nodes.filter(n => n.id !== victim.id),
    connections: connections.filter(c => c.from !== victim.id && c.to !== victim.id)
  };
}

function uniqueSorted(list = []) {
  return Array.from(new Set(list)).sort();
}

function buildCollapseKey(node, inAdj, outAdj, uiNodeMap) {
  const gid = getGroupId(node);
  const inGroups = uniqueSorted((inAdj[node.id] || []).map(srcId => getGroupId(uiNodeMap[srcId] || { id: srcId })));
  const outGroups = uniqueSorted((outAdj[node.id] || []).map(dstId => getGroupId(uiNodeMap[dstId] || { id: dstId })));
  return [
    gid,
    node.type,
    `t:${node.tier || 1}`,
    `st:${Boolean(node.stateful)}`,
    `ra:${node.routingAlgo || ''}`,
    `ev:${node.evictionPolicy || ''}`,
    `cs:${node.cacheStrategy || ''}`,
    `sp:${node.stampedeProtection || 'NONE'}`,
    `cm:${node.consistencyMode || ''}`,
    `dg:${node.deliveryGuarantee || ''}`,
    `to:${node.timeoutMs || 0}`,
    `mr:${node.maxRetries || 0}`,
    `bm:${node.backoffMode || ''}`,
    `rb:${node.retryBudgetPct || 0}`,
    `cb:${Boolean(node.circuitBreaker)}`,
    `ls:${Boolean(node.loadShedding)}`,
    `ik:${Boolean(node.idempotencyKey)}`,
    `in:${inGroups.join(',')}`,
    `out:${outGroups.join(',')}`
  ].join('|');
}

/**
 * Engine adapter (step 1): collapses UI sibling cards sharing groupId + config + neighbor groups
 * into a single logical node with `count = bucket.length`, preserving all existing engine semantics.
 */
export function collapseGroupedNodes(nodes = [], connections = []) {
  if (!Array.isArray(nodes) || nodes.length <= 1) {
    return {
      isIdentity: true,
      logicalNodes: nodes,
      logicalConnections: connections,
      uiToLogicalId: Object.fromEntries((nodes || []).map(n => [n.id, n.id])),
      logicalToUiIds: Object.fromEntries((nodes || []).map(n => [n.id, [n.id]])),
      edgeGroups: {}
    };
  }

  const groupCounts = getGroupCountsMap(nodes);
  const hasAnyMultiCardGroup = Object.values(groupCounts).some(c => c > 1);
  if (!hasAnyMultiCardGroup) {
    return {
      isIdentity: true,
      logicalNodes: nodes,
      logicalConnections: connections,
      uiToLogicalId: Object.fromEntries(nodes.map(n => [n.id, n.id])),
      logicalToUiIds: Object.fromEntries(nodes.map(n => [n.id, [n.id]])),
      edgeGroups: {}
    };
  }

  const uiNodeMap = {};
  const inAdj = {};
  const outAdj = {};
  nodes.forEach(n => {
    uiNodeMap[n.id] = n;
    inAdj[n.id] = [];
    outAdj[n.id] = [];
  });
  (connections || []).forEach(c => {
    if (c.from === USER_NODE_ID && uiNodeMap[c.to]) {
      inAdj[c.to].push(USER_NODE_ID);
      return;
    }
    if (c.to === USER_NODE_ID && uiNodeMap[c.from]) {
      outAdj[c.from].push(USER_NODE_ID);
      return;
    }
    if (uiNodeMap[c.from] && uiNodeMap[c.to]) {
      outAdj[c.from].push(c.to);
      inAdj[c.to].push(c.from);
    }
  });

  const buckets = new Map();
  nodes.forEach(n => {
    const key = buildCollapseKey(n, inAdj, outAdj, uiNodeMap);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(n);
  });

  if (buckets.size === nodes.length) {
    return {
      isIdentity: true,
      logicalNodes: nodes,
      logicalConnections: connections,
      uiToLogicalId: Object.fromEntries(nodes.map(n => [n.id, n.id])),
      logicalToUiIds: Object.fromEntries(nodes.map(n => [n.id, [n.id]])),
      edgeGroups: {}
    };
  }

  const logicalNodes = [];
  const uiToLogicalId = {};
  const logicalToUiIds = {};

  buckets.forEach(bucket => {
    const rep = bucket[0];
    const totalCount = bucket.reduce((s, c) => s + (c.count || 1), 0);
    logicalNodes.push({ ...rep, count: totalCount });
    logicalToUiIds[rep.id] = bucket.map(c => c.id);
    bucket.forEach(c => {
      uiToLogicalId[c.id] = rep.id;
    });
  });

  const logicalConnections = [];
  const logicalEdgeSeen = new Set();
  const edgeGroups = {};

  (connections || []).forEach(c => {
    const lFrom = c.from === USER_NODE_ID ? USER_NODE_ID : uiToLogicalId[c.from];
    const lTo = c.to === USER_NODE_ID ? USER_NODE_ID : uiToLogicalId[c.to];
    if (!lFrom || !lTo || lFrom === lTo) return;
    const lKey = `${lFrom}->${lTo}`;
    if (!edgeGroups[lKey]) edgeGroups[lKey] = [];
    edgeGroups[lKey].push(c);
    if (!logicalEdgeSeen.has(lKey)) {
      logicalEdgeSeen.add(lKey);
      logicalConnections.push({ from: lFrom, to: lTo });
    }
  });

  return {
    isIdentity: false,
    logicalNodes,
    logicalConnections,
    uiToLogicalId,
    logicalToUiIds,
    edgeGroups
  };
}

function divideScalar(val, divisor) {
  if (typeof val !== 'number' || Number.isNaN(val)) return val;
  return Math.round(val / Math.max(1, divisor));
}

/**
 * Engine adapter (step 2): expands logical group metrics, node statuses, ingress roots,
 * observability signals, and wire telemetry evenly across every sibling UI card.
 */
export function expandSimulationResults(
  metrics,
  plan,
  originalNodes = [],
  originalConnections = []
) {
  if (!metrics || !plan || plan.isIdentity) return metrics;

  const { logicalToUiIds, uiToLogicalId, edgeGroups } = plan;
  const serviceMap = buildServiceNameMap(originalNodes);

  const expandedNodeStatus = {};
  const expandedNodeMetrics = {};
  const rawNodeStatus = metrics.nodeStatus || {};
  const rawNodeMetrics = metrics.nodeMetrics || {};

  Object.entries(logicalToUiIds).forEach(([logicalId, uiIds]) => {
    const k = uiIds.length;
    const baseSt = rawNodeStatus[logicalId];
    const baseNm = rawNodeMetrics[logicalId];

    uiIds.forEach((uiId, cardIdx) => {
      const svcName = serviceMap[uiId] || baseNm?.service || uiId;

      if (baseSt) {
        const skewArr = baseSt.instanceLoadsPct;
        const perCardCpuPct =
          Array.isArray(skewArr) && skewArr.length === k ? skewArr[cardIdx] : baseSt.cpuPct;
        const perCardLoadRatio =
          Array.isArray(skewArr) && skewArr.length === k
            ? Number((perCardCpuPct / 100).toFixed(4))
            : baseSt.loadRatio;

        expandedNodeStatus[uiId] = {
          ...baseSt,
          loadRatio: perCardLoadRatio,
          cpuPct: perCardCpuPct,
          isOverloaded:
            baseSt.isUnconnected || perCardLoadRatio <= 0
              ? baseSt.isOverloaded
              : perCardLoadRatio > 1.05 || Boolean(baseSt.isOverloaded && !Array.isArray(skewArr)),
          incomingRps: divideScalar(baseSt.incomingRps, k),
          rpsIn: divideScalar(baseSt.rpsIn, k),
          rpsOut: divideScalar(baseSt.rpsOut, k),
          userIngressRps: divideScalar(baseSt.userIngressRps, k),
          shedRps: divideScalar(baseSt.shedRps, k),
          rejectedByBreakerRps: divideScalar(baseSt.rejectedByBreakerRps, k),
          maxConnections: divideScalar(baseSt.maxConnections, k),
          inFlightConnections: divideScalar(baseSt.inFlightConnections, k),
          queueBacklog: divideScalar(baseSt.queueBacklog, k),
          bufferCapacity: divideScalar(baseSt.bufferCapacity, k),
          queueDepth: divideScalar(baseSt.queueDepth, k)
        };
      }

      if (baseNm) {
        const skewArr = baseNm.instanceLoadsPct;
        const perCardCpuPct =
          Array.isArray(skewArr) && skewArr.length === k ? skewArr[cardIdx] : baseNm.cpuPct;
        const perCardSatPct =
          Array.isArray(skewArr) && skewArr.length === k
            ? Math.max(perCardCpuPct, baseNm.poolPct || 0)
            : baseNm.saturationPct;

        expandedNodeMetrics[uiId] = {
          ...baseNm,
          nodeId: uiId,
          service: svcName,
          rpsIn: divideScalar(baseNm.rpsIn, k),
          rpsOut: divideScalar(baseNm.rpsOut, k),
          queueDepth: divideScalar(baseNm.queueDepth, k),
          cpuPct: perCardCpuPct,
          saturationPct: perCardSatPct,
          replicaSkewPct: k > 1 && Array.isArray(skewArr) ? 0 : baseNm.replicaSkewPct,
          instanceLoadsPct: k > 1 && Array.isArray(skewArr) ? [perCardCpuPct] : baseNm.instanceLoadsPct
        };
      }
    });
  });

  const expandedIngressRoots = [];
  const rootSeen = new Set();
  (metrics.ingressRoots || []).forEach(lId => {
    const targets = logicalToUiIds[lId] || [lId];
    targets.forEach(tId => {
      if (!rootSeen.has(tId)) {
        rootSeen.add(tId);
        expandedIngressRoots.push(tId);
      }
    });
  });

  const expandedEdgeTraffic = {};
  const rawEdges = metrics.edgeTraffic || {};
  (originalConnections || []).forEach(c => {
    const lFrom = uiToLogicalId[c.from] || c.from;
    const lTo = uiToLogicalId[c.to] || c.to;
    const lKey = `${lFrom}->${lTo}`;
    const edgeData = rawEdges[lKey];
    const uiKey = `${c.from}->${c.to}`;
    if (!edgeData) return;

    const m = (edgeGroups[lKey] || []).length || 1;
    expandedEdgeTraffic[uiKey] = {
      ...edgeData,
      rps: edgeData.rps / m,
      readRps: (edgeData.readRps || 0) / m,
      writeRps: (edgeData.writeRps || 0) / m,
      staticRps: (edgeData.staticRps || 0) / m,
      botRps: (edgeData.botRps || 0) / m,
      retryRps: divideScalar(edgeData.retryRps || 0, m),
      failedRps: divideScalar(edgeData.failedRps || 0, m),
      shedRps: divideScalar(edgeData.shedRps || 0, m),
      rejectedByBreakerRps: divideScalar(edgeData.rejectedByBreakerRps || 0, m)
    };
  });

  const expandMapValues = (rawMap, divider) => {
    if (!rawMap) return {};
    const out = {};
    Object.entries(rawMap).forEach(([lId, val]) => {
      const uiIds = logicalToUiIds[lId] || [lId];
      uiIds.forEach(uiId => {
        out[uiId] = divider(val, uiIds.length);
      });
    });
    return out;
  };

  const expandSetIds = rawSet => {
    if (!rawSet) return new Set();
    const out = new Set();
    rawSet.forEach(lId => {
      (logicalToUiIds[lId] || [lId]).forEach(uiId => out.add(uiId));
    });
    return out;
  };

  const sig = metrics.observabilitySignals || {};
  const expandedSignals = {
    ...sig,
    nodeQueueMetrics: expandMapValues(sig.nodeQueueMetrics, (q, k) => ({
      ...q,
      backlog: divideScalar(q.backlog, k),
      bufferCapacity: divideScalar(q.bufferCapacity, k),
      enqueueRate: divideScalar(q.enqueueRate, k),
      drainRate: divideScalar(q.drainRate, k),
      droppedWrites: divideScalar(q.droppedWrites, k)
    })),
    dbArrivals: expandMapValues(sig.dbArrivals, (d, k) => ({
      read: (d.read || 0) / k,
      write: (d.write || 0) / k
    })),
    uncomputedProxyByNode: expandMapValues(sig.uncomputedProxyByNode, (v, k) => v / k),
    uncomputedStorageByNode: expandMapValues(sig.uncomputedStorageByNode, (v, k) => v / k),
    cycleDropByNode: expandMapValues(sig.cycleDropByNode, (v, k) => v / k),
    syncQueueWaitByNode: expandMapValues(sig.syncQueueWaitByNode, v => v),
    unevenComputeMap: expandMapValues(sig.unevenComputeMap, v => v),
    sessionBrokenNodes: expandSetIds(sig.sessionBrokenNodes),
    cacheOomNodes: expandSetIds(sig.cacheOomNodes),
    writeBackRiskNodes: expandSetIds(sig.writeBackRiskNodes),
    cacheMissNoOrigin: expandSetIds(sig.cacheMissNoOrigin),
    chaosAffectedId: sig.chaosAffectedId
      ? (logicalToUiIds[sig.chaosAffectedId]?.[0] || sig.chaosAffectedId)
      : null
  };

  return {
    ...metrics,
    ingressRoots: expandedIngressRoots,
    nodeStatus: expandedNodeStatus,
    nodeMetrics: expandedNodeMetrics,
    edgeTraffic: expandedEdgeTraffic,
    observabilitySignals: expandedSignals
  };
}
