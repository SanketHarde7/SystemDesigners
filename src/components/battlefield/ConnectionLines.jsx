import React from 'react';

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
function buildBezierWire(x1, y1, x2, y2, obstacleBoxes = []) {
  const dxRaw = x2 - x1;
  if (dxRaw >= 20) {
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

  // Adaptive loop-around when target is placed to the left or vertically aligned
  const horiz = Math.min(180, Math.max(70, Math.abs(dxRaw) * 0.45 + 60));
  const vertDiff = y2 - y1;
  const arcOffset = Math.abs(vertDiff) < 90 ? (vertDiff >= 0 ? -95 : 95) : 0;
  const c1x = x1 + horiz;
  const c1y = y1 + arcOffset;
  const c2x = x2 - horiz;
  const c2y = y2 + arcOffset;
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

  const nodesWithIncoming = new Set(connections.map(c => c.to));
  let entryNodes = Array.isArray(metrics?.ingressRoots)
    ? metrics.ingressRoots.map(id => nodeMap[id]).filter(Boolean)
    : nodes.filter(n => !nodesWithIncoming.has(n.id));
  if (entryNodes.length === 0 && nodes.length > 0 && !metrics?.ingressRoots) {
    entryNodes = [nodes[0]];
  }

  // Exact outer port coordinates for Users card (136x112) & TurretNode (192x116)
  const ingressX = ingressPos.x + 136;
  const ingressY = ingressPos.y + 56;
  const NODE_WIDTH = 192;
  const PORT_CENTER_Y = 58;

  const getLinkTelemetry = (source, target) => {
    const edgeData = metrics?.edgeTraffic?.[`${source.id}->${target.id}`];
    const hasGraphMetrics = Boolean(metrics?.edgeTraffic);
    const netRps = metrics?.netIncomingRps || 1200;
    const hitRate = metrics?.cacheHitRate || 0;
    const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0, bot: 0 };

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
        color: '#D97706',
        markerId: 'arrow-amber'
      };
    }

    if (edgeData?.kind === 'CACHE_BYPASS') {
      return {
        ...commonMeta,
        label: `${formatCompactRps(Math.round(edgeData.rps))} bypass`,
        color: '#D97706',
        markerId: 'arrow-amber'
      };
    }

    if (target.type === 'CACHE' || target.type === 'SEARCH_ENGINE') {
      const cacheRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.read || 0.7));
      const targetHit = metrics?.nodeStatus?.[target.id]?.cacheHitRate ?? hitRate;
      return {
        ...commonMeta,
        label: `${formatCompactRps(cacheRps)} · ${Math.round(targetHit * 100)}% hit`,
        color: '#D97706',
        markerId: 'arrow-amber'
      };
    }

    if (target.type === 'MESSAGE_QUEUE' || source.type === 'MESSAGE_QUEUE') {
      const qRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.write || 0.3));
      const suffix = target.type === 'MESSAGE_QUEUE' ? 'enq' : 'drain';
      return {
        ...commonMeta,
        label: `${formatCompactRps(qRps)} ${suffix}`,
        color: '#7C3AED',
        markerId: 'arrow-violet'
      };
    }

    if (target.type === 'DATABASE' || target.type === 'SHARD_DB') {
      const readMissRps = netRps * (profile.read || 0.7) * (1 - hitRate);
      const writeRps = netRps * (profile.write || 0.3);
      const dbTotal = Math.round(edgeData ? edgeData.rps : readMissRps + writeRps);
      return {
        ...commonMeta,
        label: `${formatCompactRps(dbTotal)} db`,
        color: '#2563EB',
        markerId: 'arrow-blue'
      };
    }

    if (source.type === 'CDN' || target.type === 'OBJECT_STORAGE') {
      const edgeRps = Math.round(edgeData ? edgeData.rps : metrics?.staticOffloaded || netRps * 0.25);
      return {
        ...commonMeta,
        label: `${formatCompactRps(edgeRps)} edge`,
        color: '#0284C7',
        markerId: 'arrow-sky'
      };
    }

    if (source.type === 'FIREWALL') {
      const cleanRps = Math.round(edgeData ? edgeData.rps : netRps);
      return {
        ...commonMeta,
        label: `${formatCompactRps(cleanRps)} clean`,
        color: '#059669',
        markerId: 'arrow-green'
      };
    }

    return {
      ...commonMeta,
      label: formatCompactRps(Math.round(edgeData ? edgeData.rps : netRps)),
      color: '#4F46E5',
      markerId: 'arrow-indigo'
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

    const baseDotsCount = failFraction >= 0.85 ? 2 : 3;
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
            fill={telemetry.color || '#2563EB'}
            stroke="#FFFFFF"
            strokeWidth="1"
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
            fill="#E11D48"
            stroke="#FFF1F2"
            strokeWidth="1.1"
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
            { id: 'arrow-indigo', color: '#4F46E5' },
            { id: 'arrow-amber', color: '#D97706' },
            { id: 'arrow-violet', color: '#7C3AED' },
            { id: 'arrow-blue', color: '#2563EB' },
            { id: 'arrow-sky', color: '#0284C7' },
            { id: 'arrow-green', color: '#059669' },
            { id: 'arrow-rose', color: '#E11D48' }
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
          const strokeColor = hasBots ? '#E11D48' : '#2563EB';
          const marker = hasBots ? 'url(#arrow-rose)' : 'url(#arrow-blue)';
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

        {/* 2. Component Data Pipelines (Zero-Reset CSS Flow + Exact Port Lock) */}
        {connections.map((conn, idx) => {
          const source = nodeMap[conn.from];
          const target = nodeMap[conn.to];
          if (!source || !target) return null;

          const x1 = source.x + NODE_WIDTH;
          const y1 = source.y + PORT_CENTER_Y;
          const x2 = target.x - 5;
          const y2 = target.y + PORT_CENTER_Y;

          const obstacleBoxes = nodes
            .filter(n => n.id !== source.id && n.id !== target.id)
            .map(n => ({ x1: n.x, y1: n.y, x2: n.x + NODE_WIDTH, y2: n.y + 116 }));
          const { d, midX, midY } = buildBezierWire(x1, y1, x2, y2, obstacleBoxes);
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
                    fill="#FAF8F4"
                    stroke={telemetry.color}
                    strokeWidth="1.4"
                    className="group-hover:stroke-rose-600 transition-colors"
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fill="#0F172A"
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

        {/* 3. Active Wire Dragging */}
        {showWires && activeWire && nodeMap[activeWire.fromId] && (
          <path
            d={
              buildBezierWire(
                nodeMap[activeWire.fromId].x + NODE_WIDTH,
                nodeMap[activeWire.fromId].y + PORT_CENTER_Y,
                activeWire.toX,
                activeWire.toY
              ).d
            }
            fill="none"
            stroke="#2563EB"
            strokeWidth="2.5"
            strokeDasharray="6 6"
            markerEnd="url(#arrow-blue)"
            className="animate-flow-fast"
          />
        )}
      </g>
    </svg>
  );
}
