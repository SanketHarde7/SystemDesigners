import React from 'react';

function formatCompactRps(val) {
  if (!val || val <= 0) return '0/s';
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace('.0', '')}k/s`;
  }
  return `${Math.round(val)}/s`;
}

/**
 * Computes a clean cubic Bezier curve between two ports,
 * including adaptive arcing if the target is dragged to the left of the source.
 */
function buildBezierWire(x1, y1, x2, y2) {
  const dxRaw = x2 - x1;
  if (dxRaw >= 20) {
    const dx = Math.min(200, Math.max(45, dxRaw * 0.45));
    const c1x = x1 + dx;
    const c1y = y1;
    const c2x = x2 - dx;
    const c2y = y2;
    return {
      d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
      midX: 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2,
      midY: 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2
    };
  }

  // Adaptive loop-around when target is placed to the left or vertically aligned
  const horiz = Math.min(180, Math.max(70, Math.abs(dxRaw) * 0.45 + 60));
  const vertDiff = y2 - y1;
  const arcOffset = Math.abs(vertDiff) < 90 ? (vertDiff >= 0 ? -95 : 95) : 0;
  const c1x = x1 + horiz;
  const c1y = y1 + arcOffset;
  const c2x = x2 - horiz;
  const c2y = y2 + arcOffset;
  return {
    d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
    midX: 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2,
    midY: 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2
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
  let entryNodes = nodes.filter(n => !nodesWithIncoming.has(n.id));
  if (entryNodes.length === 0 && nodes.length > 0) {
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
      if (metrics?.circuitBreakerState === 'OPEN') {
        return {
          label: '0/s breaker',
          color: '#D97706',
          markerId: 'arrow-amber'
        };
      }
      return {
        label: '0/s idle',
        color: '#E11D48',
        markerId: 'arrow-rose'
      };
    }

    if (target.type === 'CACHE' || target.type === 'SEARCH_ENGINE') {
      const cacheRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.read || 0.7));
      return {
        label: `${formatCompactRps(cacheRps)} · ${Math.round(hitRate * 100)}% hit`,
        color: '#D97706',
        markerId: 'arrow-amber'
      };
    }

    if (target.type === 'MESSAGE_QUEUE' || source.type === 'MESSAGE_QUEUE') {
      const qRps = Math.round(edgeData ? edgeData.rps : netRps * (profile.write || 0.3));
      const suffix = target.type === 'MESSAGE_QUEUE' ? 'enq' : 'drain';
      return {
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
        label: `${formatCompactRps(dbTotal)} db`,
        color: '#2563EB',
        markerId: 'arrow-blue'
      };
    }

    if (source.type === 'CDN' || target.type === 'OBJECT_STORAGE') {
      const edgeRps = Math.round(edgeData ? edgeData.rps : metrics?.staticOffloaded || netRps * 0.25);
      return {
        label: `${formatCompactRps(edgeRps)} edge`,
        color: '#0284C7',
        markerId: 'arrow-sky'
      };
    }

    if (source.type === 'FIREWALL') {
      const cleanRps = Math.round(edgeData ? edgeData.rps : netRps);
      return {
        label: `${formatCompactRps(cleanRps)} clean`,
        color: '#059669',
        markerId: 'arrow-green'
      };
    }

    return {
      label: formatCompactRps(Math.round(edgeData ? edgeData.rps : netRps)),
      color: '#4F46E5',
      markerId: 'arrow-indigo'
    };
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

          const { d, midX, midY } = buildBezierWire(x1, y1, x2, y2);
          const telemetry = getLinkTelemetry(source, target);
          const pillWidth = Math.max(54, telemetry.label.length * 6 + 14);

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
                </>
              )}

              {/* Crisp Telemetry Pill centered accurately on the Bezier curve */}
              {showLabels && (
                <g transform={`translate(${midX}, ${midY})`}>
                  <rect
                    x={-pillWidth / 2}
                    y="-10"
                    width={pillWidth}
                    height="20"
                    rx="6"
                    fill="#FAF8F4"
                    stroke={telemetry.color}
                    strokeWidth="1.5"
                    className="group-hover:stroke-rose-600 transition-colors"
                  />
                  <text
                    x="0"
                    y="3.5"
                    textAnchor="middle"
                    fill="#0F172A"
                    fontSize="9.5"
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
