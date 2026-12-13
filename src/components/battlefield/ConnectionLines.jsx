import React from 'react';
import { getCategoryToken, getComponentCategoryKey } from '../../constants/themeTokens';
import { USER_NODE_ID } from '../../engine/graph';

const PORT_VECTORS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 }
};

function getPortCoords(box, port = 'right', tipOffset = 0) {
  const vec = PORT_VECTORS[port] || PORT_VECTORS.right;
  const w = box.width ?? 192;
  const h = box.height ?? 116;
  if (port === 'left') return { x: box.x - tipOffset, y: box.y + h / 2 };
  if (port === 'top') return { x: box.x + w / 2, y: box.y - tipOffset };
  if (port === 'bottom') return { x: box.x + w / 2, y: box.y + h + tipOffset };
  return { x: box.x + w + vec.x * tipOffset, y: box.y + h / 2 };
}

function formatCompactRps(val) {
  if (!val || val <= 0) return '0/s';
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace('.0', '')}k/s`;
  }
  return `${Math.round(val)}/s`;
}

function sampleCubicPoint(x1, y1, c1x, c1y, c2x, c2y, x2, y2, t) {
  const mt = 1 - t;
  const x = mt * mt * mt * x1 + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * x2;
  const y = mt * mt * mt * y1 + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * y2;
  return { x, y };
}

function pointHitsAnyBox(x, y, boxes = [], padX = 10, padY = 14) {
  return boxes.some(
    b => x >= b.x1 - padX && x <= b.x2 + padX && y >= b.y1 - padY && y <= b.y2 + padY
  );
}

/**
 * Computes a clean cubic Bezier curve between two ports,
 * including adaptive arching if the target is dragged to the left or another node card lies in between.
 */
function buildBezierWire(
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
        c1y,
        c2y,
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
    if (!hitsObstacle(straight)) {
      return { d: straight.d, midX: straight.midX, midY: straight.midY };
    }

    for (const offsetY of [145, -165, 225, -245]) {
      const detour = tryCurve(offsetY);
      if (!hitsObstacle(detour)) {
        return { d: detour.d, midX: detour.midX, midY: detour.midY };
      }
    }
    const fallback = tryCurve(145);
    return { d: fallback.d, midX: fallback.midX, midY: fallback.midY };
  }

  // Smooth curve supporting any 4-sided handle pair (left, right, top, bottom)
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
    midX: mid.x,
    midY: mid.y
  };
}

export function ConnectionLines({
  nodes,
  connections,
  ingressPos = { x: 16, y: 185 },
  pan = { x: 0, y: 0 },
  zoom = 1,
  isSiegeRunning,
  activeWire,
  onRemoveConnection,
  metrics,
  trafficProfile,
  renderLayer = 'all'
}) {
  const nodeMap = {};
  nodes.forEach(n => {
    nodeMap[n.id] = n;
  });

  const NODE_WIDTH = 192;
  const NODE_HEIGHT = 116;
  const INGRESS_WIDTH = 136;
  const INGRESS_HEIGHT = 112;
  const PORT_CENTER_Y = 58;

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

  // Exact outer port coordinates for Users card (136x112) & TurretNode (192x116)
  const ingressX = ingressPos.x + INGRESS_WIDTH;
  const ingressY = ingressPos.y + INGRESS_HEIGHT / 2;

  const getLinkTelemetry = (source, target) => {
    const edgeData = metrics?.edgeTraffic?.[`${source.id}->${target.id}`];
    const hasGraphMetrics = Boolean(metrics?.edgeTraffic);
    const netRps = metrics?.netIncomingRps || 1200;
    const hitRate = metrics?.cacheHitRate || 0;
    const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0, bot: 0 };

    if (target.id === USER_NODE_ID) {
      return {
        label: '0/s idle',
        color: '#E11D48',
        markerId: 'arrow-rose',
        rps: 0,
        failedRps: 0,
        retryRps: 0,
        attemptMultiplier: 1,
        shedRps: 0,
        circuitBreakerBlocked: false
      };
    }

    if (source.id === USER_NODE_ID) {
      const hasBots = (profile?.bot || 0) > 0;
      const targetCatKey = getComponentCategoryKey(target.type);
      const strokeColor = hasBots ? 'var(--status-danger)' : getCategoryToken(targetCatKey).color;
      const markerId = hasBots ? 'arrow-rose' : `arrow-${targetCatKey}`;
      const entryIngress =
        edgeData?.rps ?? metrics?.nodeStatus?.[target.id]?.userIngressRps ?? metrics?.netIncomingRps ?? 0;
      return {
        rps: entryIngress,
        failedRps: metrics?.failedRps || 0,
        retryRps: 0,
        attemptMultiplier: 1,
        shedRps: target.type === 'SERVER' || target.type === 'LAMBDA' ? metrics?.shedRps || 0 : 0,
        rejectedByBreakerRps: edgeData?.rejectedByBreakerRps || 0,
        circuitBreakerBlocked:
          (target.type === 'SERVER' || target.type === 'LAMBDA') &&
          metrics?.circuitBreakerState === 'OPEN',
        label: `${formatCompactRps(Math.round(entryIngress))}`,
        color: entryIngress <= 0 ? '#E11D48' : strokeColor,
        markerId: entryIngress <= 0 ? 'arrow-rose' : markerId
      };
    }

    if (hasGraphMetrics && (!edgeData || edgeData.rps <= 0)) {
      if (edgeData?.circuitBreakerBlocked || metrics?.circuitBreakerState === 'OPEN') {
        return {
          label: '0/s breaker',
          color: '#D97706',
          markerId: 'arrow-amber',
          rps: 0,
          failedRps: 0,
          retryRps: 0,
          attemptMultiplier: 1,
          shedRps: edgeData?.shedRps || 0,
          circuitBreakerBlocked: true
        };
      }
      return {
        label: '0/s idle',
        color: '#E11D48',
        markerId: 'arrow-rose',
        rps: 0,
        failedRps: 0,
        retryRps: 0,
        attemptMultiplier: 1,
        shedRps: edgeData?.shedRps || 0,
        circuitBreakerBlocked: false
      };
    }

    const commonMeta = {
      rps: edgeData?.rps ?? netRps,
      failedRps: edgeData?.failedRps || 0,
      retryRps: edgeData?.retryRps || 0,
      attemptMultiplier: edgeData?.attemptMultiplier || 1,
      shedRps: edgeData?.shedRps || 0,
      rejectedByBreakerRps: edgeData?.rejectedByBreakerRps || 0,
      circuitBreakerBlocked: Boolean(edgeData?.circuitBreakerBlocked)
    };

    if (edgeData?.kind === 'SYNC_QUEUE') {
      return {
        ...commonMeta,
        label: `${formatCompactRps(Math.round(edgeData.rps))} sync`,
        color: 'var(--status-warn)',
        markerId: 'arrow-warn'
      };
    }

    if (edgeData?.kind === 'CACHE_BYPASS') {
      return {
        ...commonMeta,
        label: `${formatCompactRps(Math.round(edgeData.rps))} bypass`,
        color: 'var(--status-warn)',
        markerId: 'arrow-warn'
      };
    }

    if (target.type === 'CACHE' || target.type === 'SEARCH_ENGINE') {
      const cacheRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.read || 0.7));
      const targetHit = metrics?.nodeStatus?.[target.id]?.cacheHitRate ?? hitRate;
      const cat = getCategoryToken('cache');
      return {
        ...commonMeta,
        label: `${formatCompactRps(cacheRps)} · ${Math.round(targetHit * 100)}% hit`,
        color: cat.color,
        markerId: 'arrow-cache'
      };
    }

    if (target.type === 'MESSAGE_QUEUE' || source.type === 'MESSAGE_QUEUE') {
      const qRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.write || 0.3));
      const suffix = target.type === 'MESSAGE_QUEUE' ? 'enq' : 'drain';
      const cat = getCategoryToken('messaging');
      return {
        ...commonMeta,
        label: `${formatCompactRps(qRps)} ${suffix}`,
        color: cat.color,
        markerId: 'arrow-messaging'
      };
    }

    if (target.type === 'DATABASE' || target.type === 'SHARD_DB') {
      const readMissRps = netRps * (profile.read || 0.7) * (1 - hitRate);
      const writeRps = netRps * (profile.write || 0.3);
      const dbTotal = Math.round(edgeData ? edgeData.rps : readMissRps + writeRps);
      const cat = getCategoryToken('storage');
      return {
        ...commonMeta,
        label: `${formatCompactRps(dbTotal)} db`,
        color: cat.color,
        markerId: 'arrow-storage'
      };
    }

    if (source.type === 'CDN' || target.type === 'OBJECT_STORAGE') {
      const edgeRps = Math.round(edgeData ? edgeData.rps : metrics?.staticOffloaded || netRps * 0.25);
      const cat = getCategoryToken(target.type === 'OBJECT_STORAGE' ? 'storage' : 'network');
      return {
        ...commonMeta,
        label: `${formatCompactRps(edgeRps)} edge`,
        color: cat.color,
        markerId: target.type === 'OBJECT_STORAGE' ? 'arrow-storage' : 'arrow-network'
      };
    }

    if (source.type === 'FIREWALL') {
      const cleanRps = Math.round(edgeData ? edgeData.rps : netRps);
      const cat = getCategoryToken(target.type);
      return {
        ...commonMeta,
        label: `${formatCompactRps(cleanRps)} clean`,
        color: cat.color,
        markerId: `arrow-${getComponentCategoryKey(target.type)}`
      };
    }

    const catKey = getComponentCategoryKey(target.type);
    const cat = getCategoryToken(catKey);
    return {
      ...commonMeta,
      label: formatCompactRps(Math.round(edgeData ? edgeData.rps : netRps)),
      color: cat.color,
      markerId: `arrow-${catKey}`
    };
  };

  // Renders real-engine-driven moving dots along Bezier paths (normal, failed red, retry spawns, shed bounces)
  const renderWireDots = ({ keyPrefix, pathD, x2, y2, telemetry, animSpeedFactor = 1 }) => {
    const rps = telemetry?.rps || 0;
    const failedRps = telemetry?.failedRps || 0;
    const attemptMult = telemetry?.attemptMultiplier || 1;
    const shedRps = telemetry?.shedRps || 0;
    const breakerBlocked = Boolean(telemetry?.circuitBreakerBlocked);
    const totalOffered = Math.max(1, rps + shedRps);
    const failFraction = Math.min(1, failedRps / Math.max(1, rps));

    if (breakerBlocked) {
      // Breaker open: traffic stops at entry switch and bounces back
      const rejPath = `M ${x2 - 42} ${y2} Q ${x2 - 14} ${y2} ${x2 - 26} ${y2 - 28}`;
      return (
        <g data-wire-breaker="OPEN">
          <circle r="4.4" fill="#D97706" stroke="#78350F" strokeWidth="1.2" data-dot-kind="breaker-bounce">
            <animateMotion dur="0.9s" begin="-0.35s" repeatCount="indefinite" path={rejPath} />
          </circle>
        </g>
      );
    }

    if (rps <= 0 && shedRps <= 0) return null;

    const baseDotsCount = connections.length > 24 ? 1 : failFraction >= 0.85 ? 2 : 3;
    const failDotsCount =
      failedRps > 0 ? Math.min(baseDotsCount, Math.max(1, Math.round(failFraction * baseDotsCount))) : 0;
    const okDotsCount = Math.max(0, baseDotsCount - failDotsCount);
    const retryDotsCount =
      attemptMult > 1.05 ? Math.min(6, Math.max(1, Math.round((attemptMult - 1) * 2))) : 0;
    const shedDotsCount =
      shedRps > 0 ? Math.min(3, Math.max(1, Math.round((shedRps / totalOffered) * 4))) : 0;

    const baseDur = Number((1.6 / animSpeedFactor).toFixed(2));
    const retryDur = Number((1.05 / animSpeedFactor).toFixed(2));
    const bouncePath = `M ${x2 - 48} ${y2} Q ${x2 - 12} ${y2} ${x2 - 28} ${y2 + 34}`;

    return (
      <g>
        {Array.from({ length: okDotsCount }).map((_, i) => (
          <circle
            key={`${keyPrefix}-ok-${i}`}
            r="4.2"
            fill={telemetry.color || 'var(--cat-network)'}
            stroke="#0D1117"
            strokeWidth="1.2"
            data-dot-kind="request"
          >
            <animateMotion
              dur={`${baseDur}s`}
              begin={`-${((i / Math.max(1, baseDotsCount)) * baseDur).toFixed(2)}s`}
              repeatCount="indefinite"
              path={pathD}
            />
          </circle>
        ))}
        {Array.from({ length: failDotsCount }).map((_, i) => (
          <circle
            key={`${keyPrefix}-fail-${i}`}
            r="4.8"
            fill="#FB7185"
            stroke="#0D1117"
            strokeWidth="1.2"
            data-dot-kind="failed"
          >
            <animateMotion
              dur={`${baseDur}s`}
              begin={`-${(((okDotsCount + i) / Math.max(1, baseDotsCount)) * baseDur).toFixed(2)}s`}
              repeatCount="indefinite"
              path={pathD}
            />
          </circle>
        ))}
        {Array.from({ length: retryDotsCount }).map((_, i) => (
          <circle
            key={`${keyPrefix}-retry-${i}`}
            r="4.4"
            fill="#F97316"
            stroke="#991B1B"
            strokeWidth="1.2"
            data-dot-kind="retry"
          >
            <animateMotion
              dur={`${retryDur}s`}
              begin={`-${((i / Math.max(1, retryDotsCount)) * retryDur).toFixed(2)}s`}
              repeatCount="indefinite"
              path={pathD}
            />
          </circle>
        ))}
        {Array.from({ length: shedDotsCount }).map((_, i) => (
          <circle
            key={`${keyPrefix}-shed-${i}`}
            r="4.2"
            fill="#F59E0B"
            stroke="#991B1B"
            strokeWidth="1.2"
            data-dot-kind="shed"
          >
            <animateMotion
              dur="0.85s"
              begin={`-${(i * 0.28).toFixed(2)}s`}
              repeatCount="indefinite"
              path={bouncePath}
            />
          </circle>
        ))}
      </g>
    );
  };

  const allObstacleBoxes = nodes.map(n => ({
    id: n.id,
    x1: n.x,
    y1: n.y,
    x2: n.x + NODE_WIDTH,
    y2: n.y + 116
  }));

  const cardBoxes = [
    { x1: ingressPos.x - 4, y1: ingressPos.y - 4, x2: ingressPos.x + 140, y2: ingressPos.y + 116 },
    ...nodes.map(n => ({ x1: n.x - 4, y1: n.y - 4, x2: n.x + NODE_WIDTH + 8, y2: n.y + 122 }))
  ];
  const placedLabels = [];
  const labelIntersects = (cx, cy, w, h, boxes) => {
    const l1 = cx - w / 2;
    const r1 = cx + w / 2;
    const t1 = cy - h / 2;
    const b1 = cy + h / 2;
    return boxes.some(b => !(r1 + 4 <= b.x1 || b.x2 + 4 <= l1 || b1 + 4 <= b.y1 || b.y2 + 4 <= t1));
  };
  const pickLabelPos = (midX, midY, pillW) => {
    const pillH = 18;
    const offsets = [
      [0, -21],
      [0, 21],
      [0, -39],
      [0, 39],
      [-28, -21],
      [28, -21],
      [-55, -24],
      [55, -24],
      [-55, 24],
      [55, 24],
      [0, -58],
      [0, 58]
    ];
    for (const [dx, dy] of offsets) {
      const cx = midX + dx;
      const cy = midY + dy;
      if (!labelIntersects(cx, cy, pillW, pillH, [...cardBoxes, ...placedLabels])) {
        placedLabels.push({ x1: cx - pillW / 2, y1: cy - pillH / 2, x2: cx + pillW / 2, y2: cy + pillH / 2 });
        return { labelX: cx, labelY: cy };
      }
    }
    return { labelX: midX, labelY: midY - 21 };
  };

  const showWires = renderLayer === 'all' || renderLayer === 'wires';
  const showLabels = renderLayer === 'all' || renderLayer === 'labels';
  const svgZClass = renderLayer === 'labels' ? 'z-[15]' : 'z-0';

  return (
    <svg className={`absolute inset-0 w-full h-full pointer-events-none ${svgZClass} overflow-hidden`}>
      {showWires && (
        <defs>
          {[
            { id: 'arrow-network', color: 'var(--cat-network)' },
            { id: 'arrow-compute', color: 'var(--cat-compute)' },
            { id: 'arrow-cache', color: 'var(--cat-cache)' },
            { id: 'arrow-messaging', color: 'var(--cat-messaging)' },
            { id: 'arrow-storage', color: 'var(--cat-storage)' },
            { id: 'arrow-warn', color: 'var(--status-warn)' },
            { id: 'arrow-rose', color: 'var(--status-danger)' }
          ].map(m => (
            <marker
              key={m.id}
              id={m.id}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={m.color} />
            </marker>
          ))}
        </defs>
      )}

      {/* Single world-transform group so wires never clip anywhere (-Infinity to +Infinity) */}
      <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
        {/* 1. Ingress-to-Entry Traffic Lines */}
        {showWires &&
          entryNodes.map((target, i) => {
          const x2 = target.x - 5;
          const y2 = target.y + PORT_CENTER_Y;
          const { d } = buildBezierWire(ingressX, ingressY, x2, y2);
          const hasBots = (trafficProfile?.bot || 0) > 0;
          const targetCatKey = getComponentCategoryKey(target.type);
          const strokeColor = hasBots ? 'var(--status-danger)' : getCategoryToken(targetCatKey).color;
          const marker = hasBots ? 'url(#arrow-rose)' : `url(#arrow-${targetCatKey})`;
          const entryIngress =
            metrics?.nodeStatus?.[target.id]?.userIngressRps ?? metrics?.netIncomingRps ?? 0;
          const entryTelemetry = {
            rps: entryIngress,
            failedRps: metrics?.failedRps || 0,
            attemptMultiplier: 1,
            shedRps: target.type === 'SERVER' || target.type === 'LAMBDA' ? metrics?.shedRps || 0 : 0,
            color: strokeColor,
            circuitBreakerBlocked:
              (target.type === 'SERVER' || target.type === 'LAMBDA') &&
              metrics?.circuitBreakerState === 'OPEN'
          };

          return (
            <g key={`ingress-wire-${target.id}-${i}`}>
              <path d={d} fill="none" stroke={strokeColor} strokeWidth="2.2" opacity="0.28" />
              <path
                d={d}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.2"
                strokeDasharray="6 6"
                markerEnd={marker}
                className={isSiegeRunning ? 'animate-flow-fast' : 'animate-flow-line'}
              />
              {renderWireDots({
                keyPrefix: `ing-${target.id}`,
                pathD: d,
                x2,
                y2,
                telemetry: entryTelemetry,
                animSpeedFactor: isSiegeRunning ? 1.4 : 1
              })}
            </g>
          );
        })}

        {/* 2. Component Data Pipelines (including explicit Users <-> card wires) */}
        {connections.map((conn, idx) => {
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
          const { d, midX, midY } = buildBezierWire(x1, y1, x2, y2, obstacleBoxes, fromPort, toPort);
          const telemetry = getLinkTelemetry(source, target);
          const pillWidth = Math.max(52, telemetry.label.length * 5.8 + 12);
          const { labelX, labelY } = showLabels ? pickLabelPos(midX, midY, pillWidth) : { labelX: midX, labelY: midY - 21 };

          return (
            <g
              key={`${conn.from}-${conn.to}-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                if (onRemoveConnection) onRemoveConnection(conn.from, conn.to);
              }}
              className="pointer-events-auto cursor-pointer group"
            >
              <title>Click connection to remove</title>
              {showWires && (
                <>
                  <path d={d} fill="none" stroke="transparent" strokeWidth="18" />

                  {/* Soft base rail */}
                  <path
                    d={d}
                    fill="none"
                    stroke={telemetry.color}
                    strokeWidth={isSiegeRunning ? '2.6' : '2.2'}
                    opacity="0.28"
                    className="group-hover:stroke-rose-500 transition-colors"
                  />

                  {/* Continuous non-resetting animated flow dashes */}
                  <path
                    d={d}
                    fill="none"
                    stroke={telemetry.color}
                    strokeWidth={isSiegeRunning ? '2.6' : '2.2'}
                    strokeDasharray="6 6"
                    markerEnd={`url(#${telemetry.markerId})`}
                    className={`${
                      isSiegeRunning ? 'animate-flow-fast' : 'animate-flow-line'
                    } group-hover:stroke-rose-600 transition-colors`}
                  />

                  {renderWireDots({
                    keyPrefix: `${conn.from}-${conn.to}`,
                    pathD: d,
                    x2,
                    y2,
                    telemetry,
                    animSpeedFactor: isSiegeRunning ? 1.4 : 1
                  })}
                </>
              )}

              {/* Crisp Telemetry Pill offset cleanly ABOVE the wire so dots and cards are never covered */}
              {showLabels && (
                <g
                  transform={`translate(${labelX}, ${labelY})`}
                  data-wire-label="true"
                  data-label-x={Math.round(labelX)}
                  data-label-y={Math.round(labelY)}
                  data-wire-mid-y={Math.round(midY)}
                >
                  <rect
                    x={-pillWidth / 2}
                    y="-9"
                    width={pillWidth}
                    height="18"
                    rx="5"
                    fill="#141922"
                    stroke={telemetry.color}
                    strokeWidth="1.4"
                    className="group-hover:stroke-rose-400 transition-colors"
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fill="#F1F5F9"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                  >
                    {telemetry.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* 3. Active Wire Dragging (works identically from Users and every component card) */}
        {showWires && activeWire && getEntityBox(activeWire.fromId) && (() => {
          const fromBox = getEntityBox(activeWire.fromId);
          const fromPort = activeWire.fromPort || 'right';
          const startPt = getPortCoords(fromBox, fromPort, 0);
          const hoverSide = activeWire.toX < fromBox.x ? 'right' : 'left';
          return (
            <path
              d={
                buildBezierWire(
                  startPt.x,
                  startPt.y,
                  activeWire.toX,
                  activeWire.toY,
                  [],
                  fromPort,
                  hoverSide
                ).d
              }
              fill="none"
              stroke="var(--cat-network)"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              markerEnd="url(#arrow-network)"
              className="animate-flow-fast"
            />
          );
        })()}
      </g>
    </svg>
  );
}
