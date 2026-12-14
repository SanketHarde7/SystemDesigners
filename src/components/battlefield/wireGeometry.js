import { getCategoryToken, getComponentCategoryKey } from '../../constants/themeTokens';
import { USER_NODE_ID } from '../../engine/graph';

export const NODE_WIDTH = 192;
export const NODE_HEIGHT = 116;
export const INGRESS_WIDTH = 136;
export const INGRESS_HEIGHT = 112;
export const PORT_CENTER_Y = 58;

export const PORT_VECTORS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
};

export function getPortCoords(box, port = 'right', tipOffset = 0) {
  const vec = PORT_VECTORS[port] || PORT_VECTORS.right;
  const w = box.width ?? NODE_WIDTH;
  const h = box.height ?? NODE_HEIGHT;
  if (port === 'left') return { x: box.x - tipOffset, y: box.y + h / 2 };
  if (port === 'top') return { x: box.x + w / 2, y: box.y - tipOffset };
  if (port === 'bottom') return { x: box.x + w / 2, y: box.y + h + tipOffset };
  return { x: box.x + w + vec.x * tipOffset, y: box.y + h / 2 };
}

export function formatCompactRps(val) {
  if (!val || val <= 0) return '0/s';
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace('.0', '')}k/s`;
  }
  return `${Math.round(val)}/s`;
}

export function sampleCubicPoint(x1, y1, c1x, c1y, c2x, c2y, x2, y2, t) {
  const mt = 1 - t;
  const x = mt * mt * mt * x1 + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * x2;
  const y = mt * mt * mt * y1 + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * y2;
  return { x, y };
}

export function sampleCubicTangent(x1, y1, c1x, c1y, c2x, c2y, x2, y2, t) {
  const mt = 1 - t;
  const dx = 3 * mt * mt * (c1x - x1) + 6 * mt * t * (c2x - c1x) + 3 * t * t * (x2 - c2x);
  const dy = 3 * mt * mt * (c1y - y1) + 6 * mt * t * (c2y - c1y) + 3 * t * t * (y2 - c2y);
  const mag = Math.hypot(dx, dy) || 1;
  return { ux: dx / mag, uy: dy / mag };
}

export function pointHitsAnyBox(x, y, boxes = [], padX = 10, padY = 14) {
  return boxes.some(
    b => x >= b.x1 - padX && x <= b.x2 + padX && y >= b.y1 - padY && y <= b.y2 + padY
  );
}

/**
 * Computes stroke width scaled smoothly with wire RPS throughput.
 */
export function computeWireStrokeWidth(rps = 0, healthStatus = 'healthy') {
  if (healthStatus === 'zero' || rps <= 0) return 1.5;
  return Number(Math.min(4.8, Math.max(1.8, 1.4 + Math.log10(Math.max(10, rps)) * 0.76)).toFixed(2));
}

/**
 * Derives wire visual health status ('zero' | 'healthy' | 'pressure' | 'failing')
 * directly from real engine metrics. Preserves component category hue for healthy active paths.
 */
export function evaluateWireHealth({
  rps = 0,
  failedRps = 0,
  shedRps = 0,
  attemptMultiplier = 1,
  circuitBreakerBlocked = false,
  latencyMs = 0,
  kind = 'HTTP',
  sourceStatus = null,
  targetStatus = null,
  defaultColor = 'var(--cat-network)',
  defaultHex = '#2DD4BF',
  defaultMarker = 'arrow-network'
}) {
  if (circuitBreakerBlocked) {
    return {
      healthStatus: 'failing',
      errorPct: 100,
      color: '#D97706',
      hexColor: '#D97706',
      markerId: 'arrow-warn',
      isDashedZero: true
    };
  }

  if (rps <= 0 && shedRps <= 0) {
    return {
      healthStatus: 'zero',
      errorPct: 0,
      color: '#64748B',
      hexColor: '#64748B',
      markerId: 'arrow-zero',
      isDashedZero: true
    };
  }

  const edgeErrPct = rps > 0 ? Math.min(100, Math.round((failedRps / Math.max(1, rps)) * 100)) : 0;
  const targetErrPct = targetStatus?.errorRate ? Math.round(targetStatus.errorRate * 100) : 0;
  const errorPct = Math.max(edgeErrPct, targetErrPct);
  const targetLoad = targetStatus?.loadRatio ?? 0;

  if (errorPct >= 15 || targetStatus?.isDead || sourceStatus?.isDead || targetLoad > 1.15) {
    return {
      healthStatus: 'failing',
      errorPct,
      color: 'var(--status-danger)',
      hexColor: '#FB7185',
      markerId: 'arrow-rose',
      isDashedZero: false
    };
  }

  if (
    errorPct >= 2 ||
    attemptMultiplier > 1.15 ||
    targetLoad > 0.78 ||
    latencyMs > 120 ||
    shedRps > 0 ||
    kind === 'SYNC_QUEUE' ||
    kind === 'CACHE_BYPASS'
  ) {
    return {
      healthStatus: 'pressure',
      errorPct,
      color: 'var(--status-warn)',
      hexColor: '#FBBF24',
      markerId: 'arrow-warn',
      isDashedZero: false
    };
  }

  return {
    healthStatus: 'healthy',
    errorPct,
    color: defaultColor,
    hexColor: defaultHex,
    markerId: defaultMarker,
    isDashedZero: false
  };
}

/**
 * Computes a clean cubic Bezier curve between two ports with full control points
 * shared by both the SVG wire renderer and the single `<canvas>` particle layer.
 */
export function buildBezierWire(
  x1,
  y1,
  x2,
  y2,
  obstacleBoxes = [],
  fromSide = 'right',
  toSide = 'left'
) {
  const dxRaw = x2 - x1;
  const dist = Math.hypot(dxRaw, y2 - y1);
  if (fromSide === 'right' && toSide === 'left' && dxRaw >= 20) {
    const dx = Math.min(200, Math.max(45, dxRaw * 0.45));
    const c1x = x1 + dx;
    const c2x = x2 - dx;

    const tryCurve = offsetY => {
      const c1y = y1 + offsetY;
      const c2y = y2 + offsetY;
      const mid = sampleCubicPoint(x1, y1, c1x, c1y, c2x, c2y, x2, y2, 0.5);
      return {
        d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
        x1,
        y1,
        c1x,
        c1y,
        c2x,
        c2y,
        x2,
        y2,
        midX: mid.x,
        midY: mid.y
      };
    };

    const hitsObstacle = cand => {
      if (!obstacleBoxes || obstacleBoxes.length === 0) return false;
      for (const t of [0.22, 0.36, 0.5, 0.64, 0.78]) {
        const pt = sampleCubicPoint(x1, y1, c1x, cand.c1y, c2x, cand.c2y, x2, y2, t);
        if (pointHitsAnyBox(pt.x, pt.y, obstacleBoxes, 8, 12)) return true;
      }
      return false;
    };

    const straight = tryCurve(0);
    if (!hitsObstacle(straight)) return straight;

    for (const offsetY of [145, -165, 225, -245]) {
      const detour = tryCurve(offsetY);
      if (!hitsObstacle(detour)) return detour;
    }
    return tryCurve(145);
  }

  const horiz = Math.min(180, Math.max(68, dist * 0.35 + 40));
  const fromVec = PORT_VECTORS[fromSide] || PORT_VECTORS.right;
  const toVec = PORT_VECTORS[toSide] || PORT_VECTORS.left;
  const vertDiff = y2 - y1;
  const isHorizPair = (fromSide === 'left' || fromSide === 'right') && (toSide === 'left' || toSide === 'right');
  const sameVerticalLoop =
    isHorizPair && Math.abs(vertDiff) < 90 && (fromSide === toSide || dxRaw * fromVec.x < 20);
  const arcOffset = sameVerticalLoop ? (vertDiff >= 0 ? -90 : 90) : 0;
  const c1x = x1 + fromVec.x * horiz;
  const c1y = y1 + fromVec.y * horiz + arcOffset;
  const c2x = x2 + toVec.x * horiz;
  const c2y = y2 + toVec.y * horiz + arcOffset;
  const mid = sampleCubicPoint(x1, y1, c1x, c1y, c2x, c2y, x2, y2, 0.5);
  return {
    d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
    x1,
    y1,
    c1x,
    c1y,
    c2x,
    c2y,
    x2,
    y2,
    midX: mid.x,
    midY: mid.y
  };
}

/**
 * Shared graph edge resolver + telemetry computation for SVG wires & Canvas particles.
 */
export function buildRenderedEdgeSpecs({
  nodes = [],
  connections = [],
  ingressPos = { x: 16, y: 185 },
  metrics = null,
  trafficProfile = null
}) {
  const nodeMap = {};
  nodes.forEach(n => {
    nodeMap[n.id] = n;
  });

  const getEntityBox = id => {
    if (id === USER_NODE_ID) {
      return {
        id: USER_NODE_ID,
        type: 'USER',
        isIngress: true,
        x: ingressPos.x,
        y: ingressPos.y,
        width: INGRESS_WIDTH,
        height: INGRESS_HEIGHT
      };
    }
    const n = nodeMap[id];
    return n ? { ...n, width: NODE_WIDTH, height: NODE_HEIGHT } : null;
  };

  const hasExplicitUserWires = connections.some(
    c => c && (c.from === USER_NODE_ID || c.to === USER_NODE_ID)
  );
  const nodesWithIncoming = new Set(connections.map(c => c.to));
  let entryNodes = hasExplicitUserWires
    ? []
    : Array.isArray(metrics?.ingressRoots)
    ? metrics.ingressRoots.map(id => nodeMap[id]).filter(Boolean)
    : nodes.filter(n => !nodesWithIncoming.has(n.id));
  if (!hasExplicitUserWires && entryNodes.length === 0 && nodes.length > 0 && !metrics?.ingressRoots) {
    entryNodes = [nodes[0]];
  }

  const allObstacleBoxes = nodes.map(n => ({
    id: n.id,
    x1: n.x,
    y1: n.y,
    x2: n.x + NODE_WIDTH,
    y2: n.y + NODE_HEIGHT
  }));

  const finalizeEdgeMeta = ({
    label,
    rps,
    failedRps = 0,
    retryRps = 0,
    attemptMultiplier = 1,
    shedRps = 0,
    rejectedByBreakerRps = 0,
    circuitBreakerBlocked = false,
    latencyMs = 0,
    kind = 'HTTP',
    sourceStatus = null,
    targetStatus = null,
    defaultColor,
    defaultHex,
    defaultMarker
  }) => {
    const health = evaluateWireHealth({
      rps,
      failedRps,
      shedRps,
      attemptMultiplier,
      circuitBreakerBlocked,
      latencyMs,
      kind,
      sourceStatus,
      targetStatus,
      defaultColor,
      defaultHex,
      defaultMarker
    });
    const strokeWidth = computeWireStrokeWidth(rps, health.healthStatus);
    return {
      label,
      rps,
      failedRps,
      retryRps,
      attemptMultiplier,
      shedRps,
      rejectedByBreakerRps,
      circuitBreakerBlocked,
      latencyMs: Math.round(latencyMs),
      strokeWidth,
      ...health
    };
  };

  const getLinkTelemetry = (source, target) => {
    const edgeData = metrics?.edgeTraffic?.[`${source.id}->${target.id}`];
    const hasGraphMetrics = Boolean(metrics?.edgeTraffic);
    const netRps = metrics?.netIncomingRps || 1200;
    const hitRate = metrics?.cacheHitRate || 0;
    const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0, bot: 0 };
    const sourceStatus = metrics?.nodeStatus?.[source.id] || null;
    const targetStatus = metrics?.nodeStatus?.[target.id] || null;

    if (target.id === USER_NODE_ID) {
      return finalizeEdgeMeta({ label: '0/s', rps: 0 });
    }

    if (source.id === USER_NODE_ID) {
      const hasBots = (profile?.bot || 0) > 0;
      const targetCatKey = getComponentCategoryKey(target.type);
      const token = getCategoryToken(targetCatKey);
      const entryIngress =
        edgeData?.rps ?? targetStatus?.userIngressRps ?? metrics?.netIncomingRps ?? 0;
      const nodeLat = targetStatus?.p95Ms ?? metrics?.latencyMs ?? 18;
      const breakerBlocked =
        (target.type === 'SERVER' || target.type === 'LAMBDA') &&
        metrics?.circuitBreakerState === 'OPEN';
      return finalizeEdgeMeta({
        label: breakerBlocked ? '0/s breaker' : `${formatCompactRps(Math.round(entryIngress))}`,
        rps: entryIngress,
        failedRps: metrics?.failedRps || 0,
        shedRps: target.type === 'SERVER' || target.type === 'LAMBDA' ? metrics?.shedRps || 0 : 0,
        rejectedByBreakerRps: edgeData?.rejectedByBreakerRps || 0,
        circuitBreakerBlocked: breakerBlocked,
        latencyMs: nodeLat,
        sourceStatus,
        targetStatus,
        defaultColor: hasBots ? 'var(--status-danger)' : token.color,
        defaultHex: hasBots ? '#FB7185' : token.hex,
        defaultMarker: hasBots ? 'arrow-rose' : `arrow-${targetCatKey}`
      });
    }

    if (hasGraphMetrics && (!edgeData || edgeData.rps <= 0)) {
      if (edgeData?.circuitBreakerBlocked || metrics?.circuitBreakerState === 'OPEN') {
        return finalizeEdgeMeta({
          label: '0/s breaker',
          rps: 0,
          shedRps: edgeData?.shedRps || 0,
          circuitBreakerBlocked: true
        });
      }
      return finalizeEdgeMeta({
        label: '0/s',
        rps: 0,
        shedRps: edgeData?.shedRps || 0
      });
    }

    const rpsVal = edgeData?.rps ?? netRps;
    const linkLatencyMs = targetStatus?.p95Ms ?? targetStatus?.p50Ms ?? metrics?.latencyMs ?? 20;
    const baseInput = {
      rps: rpsVal,
      failedRps: edgeData?.failedRps || 0,
      retryRps: edgeData?.retryRps || 0,
      attemptMultiplier: edgeData?.attemptMultiplier || 1,
      shedRps: edgeData?.shedRps || 0,
      rejectedByBreakerRps: edgeData?.rejectedByBreakerRps || 0,
      circuitBreakerBlocked: Boolean(edgeData?.circuitBreakerBlocked),
      latencyMs: linkLatencyMs,
      kind: edgeData?.kind || 'HTTP',
      sourceStatus,
      targetStatus
    };

    if (edgeData?.kind === 'SYNC_QUEUE') {
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(Math.round(edgeData.rps))} sync`,
        defaultColor: 'var(--status-warn)',
        defaultHex: '#FBBF24',
        defaultMarker: 'arrow-warn'
      });
    }

    if (edgeData?.kind === 'CACHE_BYPASS') {
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(Math.round(edgeData.rps))} bypass`,
        defaultColor: 'var(--status-warn)',
        defaultHex: '#FBBF24',
        defaultMarker: 'arrow-warn'
      });
    }

    if (target.type === 'CACHE' || target.type === 'SEARCH_ENGINE') {
      const cacheRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.read || 0.7));
      const targetHit = targetStatus?.cacheHitRate ?? hitRate;
      const cat = getCategoryToken('cache');
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(cacheRps)} · ${Math.round(targetHit * 100)}% hit`,
        defaultColor: cat.color,
        defaultHex: cat.hex,
        defaultMarker: 'arrow-cache'
      });
    }

    if (target.type === 'MESSAGE_QUEUE' || source.type === 'MESSAGE_QUEUE') {
      const qRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.write || 0.3));
      const suffix = target.type === 'MESSAGE_QUEUE' ? 'enq' : 'drain';
      const cat = getCategoryToken('messaging');
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(qRps)} ${suffix}`,
        defaultColor: cat.color,
        defaultHex: cat.hex,
        defaultMarker: 'arrow-messaging'
      });
    }

    if (target.type === 'DATABASE' || target.type === 'SHARD_DB') {
      const readMissRps = netRps * (profile.read || 0.7) * (1 - hitRate);
      const writeRps = netRps * (profile.write || 0.3);
      const dbTotal = Math.round(edgeData ? edgeData.rps : readMissRps + writeRps);
      const cat = getCategoryToken('storage');
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(dbTotal)} db`,
        defaultColor: cat.color,
        defaultHex: cat.hex,
        defaultMarker: 'arrow-storage'
      });
    }

    if (source.type === 'CDN' || target.type === 'OBJECT_STORAGE') {
      const edgeRps = Math.round(edgeData ? edgeData.rps : metrics?.staticOffloaded || netRps * 0.25);
      const cat = getCategoryToken(target.type === 'OBJECT_STORAGE' ? 'storage' : 'network');
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(edgeRps)} edge`,
        defaultColor: cat.color,
        defaultHex: cat.hex,
        defaultMarker: target.type === 'OBJECT_STORAGE' ? 'arrow-storage' : 'arrow-network'
      });
    }

    if (source.type === 'FIREWALL') {
      const cleanRps = Math.round(edgeData ? edgeData.rps : netRps);
      const cat = getCategoryToken(target.type);
      return finalizeEdgeMeta({
        ...baseInput,
        label: `${formatCompactRps(cleanRps)} clean`,
        defaultColor: cat.color,
        defaultHex: cat.hex,
        defaultMarker: `arrow-${getComponentCategoryKey(target.type)}`
      });
    }

    const catKey = getComponentCategoryKey(target.type);
    const cat = getCategoryToken(catKey);
    return finalizeEdgeMeta({
      ...baseInput,
      label: formatCompactRps(Math.round(edgeData ? edgeData.rps : netRps)),
      defaultColor: cat.color,
      defaultHex: cat.hex,
      defaultMarker: `arrow-${catKey}`
    });
  };

  const ingressX = ingressPos.x + INGRESS_WIDTH;
  const ingressY = ingressPos.y + INGRESS_HEIGHT / 2;

  const implicitIngress = entryNodes.map((target, i) => {
    const x2 = target.x - 5;
    const y2 = target.y + PORT_CENTER_Y;
    const curve = buildBezierWire(ingressX, ingressY, x2, y2);
    const hasBots = (trafficProfile?.bot || 0) > 0;
    const targetCatKey = getComponentCategoryKey(target.type);
    const token = getCategoryToken(targetCatKey);
    const targetStatus = metrics?.nodeStatus?.[target.id] || null;
    const entryIngress = targetStatus?.userIngressRps ?? metrics?.netIncomingRps ?? 0;
    const latencyMs = targetStatus?.p95Ms ?? metrics?.latencyMs ?? 18;
    const breakerBlocked =
      (target.type === 'SERVER' || target.type === 'LAMBDA') &&
      metrics?.circuitBreakerState === 'OPEN';
    const telemetry = finalizeEdgeMeta({
      label: breakerBlocked ? '0/s breaker' : formatCompactRps(Math.round(entryIngress)),
      rps: entryIngress,
      failedRps: metrics?.failedRps || 0,
      shedRps: target.type === 'SERVER' || target.type === 'LAMBDA' ? metrics?.shedRps || 0 : 0,
      circuitBreakerBlocked: breakerBlocked,
      latencyMs,
      targetStatus,
      defaultColor: hasBots ? 'var(--status-danger)' : token.color,
      defaultHex: hasBots ? '#FB7185' : token.hex,
      defaultMarker: hasBots ? 'arrow-rose' : `arrow-${targetCatKey}`
    });

    return {
      key: `ing-${target.id}-${i}`,
      from: USER_NODE_ID,
      to: target.id,
      isImplicitIngress: true,
      curve,
      telemetry
    };
  });

  const explicitEdges = connections
    .map((conn, idx) => {
      const source = getEntityBox(conn.from);
      const target = getEntityBox(conn.to);
      if (!source || !target) return null;

      const fromPort = conn.fromPort || 'right';
      const toPort = conn.toPort || (target.x + target.width < source.x ? 'right' : 'left');
      const { x: x1, y: y1 } = getPortCoords(source, fromPort, 0);
      const { x: x2, y: y2 } = getPortCoords(target, toPort, 5);
      const obstacleBoxes =
        allObstacleBoxes.length <= 24
          ? allObstacleBoxes.filter(b => b.id !== source.id && b.id !== target.id)
          : [];
      const curve = buildBezierWire(x1, y1, x2, y2, obstacleBoxes, fromPort, toPort);
      const telemetry = getLinkTelemetry(source, target);

      return {
        key: `${conn.from}-${conn.to}-${idx}`,
        connIdx: idx,
        from: conn.from,
        to: conn.to,
        isImplicitIngress: false,
        curve,
        telemetry
      };
    })
    .filter(Boolean);

  return {
    nodeMap,
    allObstacleBoxes,
    implicitIngress,
    explicitEdges,
    allEdges: [...implicitIngress, ...explicitEdges]
  };
}
