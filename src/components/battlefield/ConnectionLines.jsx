import React, { useState } from 'react';
import {
  NODE_WIDTH,
  NODE_HEIGHT,
  INGRESS_WIDTH,
  INGRESS_HEIGHT,
  getPortCoords,
  buildBezierWire,
  buildRenderedEdgeSpecs,
  formatCompactRps
} from './wireGeometry';
import { describeEdgeDotKinds } from './trafficParticleEngine';
import { USER_NODE_ID } from '../../engine/graph';

export function ConnectionLines({
  nodes,
  connections,
  ingressPos = { x: 16, y: 185 },
  pan = { x: 0, y: 0 },
  zoom = 1,
  isSiegeRunning,
  activeWire,
  onRemoveConnection,
  selectedEdgeKey = null,
  onSelectEdge = null,
  exitingEdgeKeys = null,
  creatingEdgeKeys = null,
  metrics,
  trafficProfile,
  hoveredEdgeKey: controlledHoverKey = undefined,
  onHoverEdge = null,
  renderLayer = 'all'
}) {
  const [localHoverKey, setLocalHoverKey] = useState(null);
  const hoveredEdgeKey =
    controlledHoverKey !== undefined ? controlledHoverKey : localHoverKey;
  const setHover = (edgeKey, edgeObj = null) => {
    if (onHoverEdge) onHoverEdge(edgeKey, edgeObj);
    else setLocalHoverKey(edgeKey);
  };

  const { nodeMap, implicitIngress, explicitEdges } = buildRenderedEdgeSpecs({
    nodes,
    connections,
    ingressPos,
    metrics,
    trafficProfile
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

  const hoveredEdge =
    hoveredEdgeKey
      ? [...implicitIngress, ...explicitEdges].find(e => e.key === hoveredEdgeKey) || null
      : null;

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
            { id: 'arrow-rose', color: 'var(--status-danger)' },
            { id: 'arrow-zero', color: '#64748B' }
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

      <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
        {/* 1. Implicit Ingress Wires */}
        {showWires &&
          implicitIngress.map(edge => {
            const dotKinds = describeEdgeDotKinds(edge.telemetry);
            const isHovered = hoveredEdgeKey === edge.key;
            const isSelected = selectedEdgeKey === edge.key;
            const sw = edge.telemetry.strokeWidth || 2.2;
            const zeroFlow = Boolean(edge.telemetry.isDashedZero);
            return (
              <g
                key={edge.key}
                data-wire-edge={`${edge.from}->${edge.to}`}
                data-wire-hovered={isHovered ? 'true' : 'false'}
                data-wire-selected={isSelected ? 'true' : 'false'}
                data-wire-health={edge.telemetry.healthStatus}
                data-wire-width={sw}
                data-wire-breaker={edge.telemetry.circuitBreakerBlocked ? 'OPEN' : 'CLOSED'}
                data-dot-kinds={dotKinds.join(' ')}
                onMouseEnter={() => setHover(edge.key, edge)}
                onMouseLeave={() => setHover(null, null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onSelectEdge) {
                    onSelectEdge({
                      from: edge.from,
                      to: edge.to,
                      telemetry: edge.telemetry,
                      implicit: true
                    });
                  }
                }}
                className="pointer-events-auto cursor-pointer"
              >
                <path d={edge.curve.d} fill="none" stroke="transparent" strokeWidth="18" />
                {isSelected && (
                  <path
                    d={edge.curve.d}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth={sw + 4}
                    opacity="0.35"
                  />
                )}
                {!zeroFlow && (
                  <path
                    d={edge.curve.d}
                    fill="none"
                    stroke={edge.telemetry.color}
                    strokeWidth={sw + (isHovered ? 1.2 : 0)}
                    opacity={isHovered ? '0.52' : '0.26'}
                  />
                )}
                <path
                  d={edge.curve.d}
                  fill="none"
                  stroke={edge.telemetry.color}
                  strokeWidth={isSelected ? sw + 1.2 : isHovered ? sw + 1.8 : sw}
                  opacity={zeroFlow ? 0.45 : 1}
                  strokeDasharray={zeroFlow ? '5 5' : '6 6'}
                  markerEnd={`url(#${edge.telemetry.markerId})`}
                  className={zeroFlow ? '' : isSiegeRunning ? 'animate-flow-fast' : 'animate-flow-line'}
                />
              </g>
            );
          })}

        {/* 2. Component Data Pipelines */}
        {explicitEdges.map(edge => {
          const { curve, telemetry } = edge;
          const dotKinds = describeEdgeDotKinds(telemetry);
          const isHovered = hoveredEdgeKey === edge.key;
          const edgePairKey = `${edge.from}->${edge.to}`;
          const isSelected = selectedEdgeKey === edge.key || selectedEdgeKey === edgePairKey;
          const isExiting = Boolean(exitingEdgeKeys?.has(edgePairKey));
          const isCreating = Boolean(creatingEdgeKeys?.has(edgePairKey));
          const zeroFlow = Boolean(telemetry.isDashedZero);
          const sw = telemetry.strokeWidth || 2.2;
          const pillWidth = Math.max(52, telemetry.label.length * 5.8 + 12);
          const { labelX, labelY } = showLabels
            ? pickLabelPos(curve.midX, curve.midY, pillWidth)
            : { labelX: curve.midX, labelY: curve.midY - 21 };

          return (
            <g
              key={edge.key}
              data-wire-edge={edgePairKey}
              data-wire-hovered={isHovered ? 'true' : 'false'}
              data-wire-selected={isSelected ? 'true' : 'false'}
              data-wire-exiting={isExiting ? 'true' : 'false'}
              data-wire-creating={isCreating ? 'true' : 'false'}
              data-wire-health={telemetry.healthStatus}
              data-wire-width={sw}
              data-wire-breaker={telemetry.circuitBreakerBlocked ? 'OPEN' : 'CLOSED'}
              data-dot-kinds={dotKinds.join(' ')}
              onMouseEnter={() => !isExiting && setHover(edge.key, edge)}
              onMouseLeave={() => setHover(null, null)}
              onClick={(e) => {
                e.stopPropagation();
                if (isExiting) return;
                if (onSelectEdge) {
                  onSelectEdge({
                    from: edge.from,
                    to: edge.to,
                    telemetry,
                    implicit: false
                  });
                }
              }}
              className={`pointer-events-auto cursor-pointer group ${isExiting ? 'anim-wire-exit' : ''}`}
            >
              <title>
                {`${Math.round(telemetry.rps).toLocaleString()} requests per second · ${telemetry.latencyMs} milliseconds delay · ${telemetry.errorPct}% errors (click to select)`}
              </title>
              {showWires && (
                <>
                  <path d={curve.d} fill="none" stroke="transparent" strokeWidth="18" />

                  {isSelected && (
                    <path
                      d={curve.d}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth={sw + 4}
                      opacity="0.35"
                    />
                  )}

                  {!zeroFlow && (
                    <path
                      d={curve.d}
                      fill="none"
                      stroke={telemetry.color}
                      strokeWidth={sw + (isHovered ? 1.2 : 0)}
                      opacity={isHovered ? '0.52' : '0.26'}
                    />
                  )}

                  <path
                    d={curve.d}
                    fill="none"
                    stroke={telemetry.color}
                    strokeWidth={isSelected ? sw + 1.2 : isHovered ? sw + 1.8 : sw}
                    opacity={isExiting ? 0 : zeroFlow ? 0.45 : 1}
                    strokeDasharray={isCreating ? '240' : zeroFlow ? '5 5' : '6 6'}
                    markerEnd={`url(#${telemetry.markerId})`}
                    className={`${isCreating ? 'anim-wire-create ' : ''}${zeroFlow ? '' : isSiegeRunning ? 'animate-flow-fast' : 'animate-flow-line'}`}
                  />
                </>
              )}

              {showLabels && (
                <g
                  transform={`translate(${labelX}, ${labelY})`}
                  data-wire-label="true"
                  data-label-x={Math.round(labelX)}
                  data-label-y={Math.round(labelY)}
                  data-wire-mid-y={Math.round(curve.midY)}
                >
                  <rect
                    x={-pillWidth / 2}
                    y="-9"
                    width={pillWidth}
                    height="18"
                    rx="5"
                    fill="#141922"
                    stroke={isSelected ? '#E2E8F0' : telemetry.color}
                    strokeWidth={isSelected || isHovered ? '2' : '1.4'}
                  />
                  <text
                    x="0"
                    y="3"
                    textAnchor="middle"
                    fill={zeroFlow ? '#94A3B8' : '#F1F5F9'}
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

        {/* 2b. Lightweight Hover Tooltip showing exact RPS, Latency ms, and Error % */}
        {showLabels && hoveredEdge && (() => {
          const { curve, telemetry } = hoveredEdge;
          const text = `${formatCompactRps(telemetry.rps)} · ${telemetry.latencyMs} milliseconds · ${telemetry.errorPct}% errors`;
          const w = Math.max(150, text.length * 6.0 + 18);
          const tx = curve.midX;
          const ty = curve.midY - 46;
          return (
            <g
              transform={`translate(${tx}, ${ty})`}
              data-wire-tooltip="true"
              className="pointer-events-none"
            >
              <rect
                x={-w / 2}
                y="-11"
                width={w}
                height="22"
                rx="6"
                fill="#0D1117"
                stroke={telemetry.color}
                strokeWidth="1.4"
              />
              <text
                x="0"
                y="3"
                textAnchor="middle"
                fill="#F8FAFC"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="700"
              >
                {text}
              </text>
            </g>
          );
        })()}

        {/* 3. Active Wire Dragging */}
        {showWires && activeWire && getEntityBox(activeWire.fromId) && (() => {
          const fromBox = getEntityBox(activeWire.fromId);
          const fromPort = activeWire.fromPort || 'right';
          const startPt = getPortCoords(fromBox, fromPort, 0);
          const hoverSide = activeWire.toX < fromBox.x ? 'right' : 'left';
          const preview = buildBezierWire(
            startPt.x,
            startPt.y,
            activeWire.toX,
            activeWire.toY,
            [],
            fromPort,
            hoverSide
          );
          return (
            <path
              d={preview.d}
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
