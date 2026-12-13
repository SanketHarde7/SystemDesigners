import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { ConnectionLines } from './ConnectionLines';
import { TurretNode } from './TurretNode';
import { getGroupId, MAX_GROUP_SIZE } from '../../engine/groups';
import { TrafficMixBar } from '../shared/VisualSymbols';
import {
  Users,
  HelpCircle,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
  ChevronRight,
  Crosshair,
  Play,
  Pause
} from 'lucide-react';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;

export function CanvasGrid({
  mission,
  nodes,
  connections,
  ingressPos = { x: 16, y: 185 },
  onMoveIngress,
  selectedNodeId,
  onSelectNode,
  onDoubleClickNode,
  metrics,
  trafficProfile,
  isSiegeRunning,
  onMoveNode,
  onAddConnection,
  onRemoveConnection,
  onUpgradeTier,
  onDowngradeTier,
  onUpdateCount,
  onDeleteNode,
  onAutoWire,
  activeAlerts = [],
  onOpenObservability,
  fitTrigger = 0,
  viewportCenterRef,
  onOpenIncidentConsole,
  incidentActionsUsed = 0,
  incidentMaxActions,
  incidentPredictionSelected = false,
  incidentRevealedHintsCount = 0,
  onRevealIncidentHint,
  incidentReplayKeyframes = [],
  incidentReplayIdx = 0,
  isReplayPlaying = false,
  onSelectReplayStep,
  onToggleReplayPlay,
  scenarioStageIdx = 0,
  onSelectScenarioStage = null,
  scenarioRevealedHintsCount = 0,
  onRevealScenarioHint = null,
}) {
  const containerRef = useRef(null);
  const draggingNodeRef = useRef(null);
  const draggingIngressRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const panningRef = useRef(null);
  const justPannedRef = useRef(false);
  const activeWireRef = useRef(null);
  const onMoveNodeRef = useRef(onMoveNode);
  const onMoveIngressRef = useRef(onMoveIngress);
  const isSpacePressedRef = useRef(false);

  const [activeWire, setActiveWire] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const [isPanDragging, setIsPanDragging] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 700 });
  const [showHints, setShowHints] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);

  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    onMoveNodeRef.current = onMoveNode;
  }, [onMoveNode]);

  useEffect(() => {
    onMoveIngressRef.current = onMoveIngress;
  }, [onMoveIngress]);

  // Keep viewport center world coords synced for spawning new components right in view
  useEffect(() => {
    if (!viewportCenterRef) return;
    viewportCenterRef.current = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      const w = rect?.width || containerSize.width;
      const h = rect?.height || containerSize.height;
      return {
        x: Math.round((w / 2 - panRef.current.x) / zoomRef.current),
        y: Math.round((h / 2 - panRef.current.y) / zoomRef.current)
      };
    };
  }, [viewportCenterRef, containerSize]);

  // Track container dimensions for accurate zoom & off-screen detection
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      setContainerSize({ width: r.width, height: r.height });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom anchored precisely around any screen point (cursor or viewport center)
  const zoomAtPoint = useCallback((targetZoom, anchorX, anchorY) => {
    const prevZoom = zoomRef.current;
    const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(targetZoom.toFixed(3))));
    if (clampedZoom === prevZoom) return;

    const ratio = clampedZoom / prevZoom;
    const nextPan = {
      x: anchorX - (anchorX - panRef.current.x) * ratio,
      y: anchorY - (anchorY - panRef.current.y) * ratio
    };

    zoomRef.current = clampedZoom;
    panRef.current = nextPan;
    setZoom(clampedZoom);
    setPan(nextPan);
  }, []);

  // True bounding-box fit supporting negative & infinite coordinates
  const fitToView = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const allBoxes = [
      { x1: ingressPos.x, y1: ingressPos.y, x2: ingressPos.x + 136, y2: ingressPos.y + 112 },
      ...nodes.map(n => ({ x1: n.x, y1: n.y, x2: n.x + 192, y2: n.y + 116 }))
    ];

    const minX = Math.min(...allBoxes.map(b => b.x1));
    const minY = Math.min(...allBoxes.map(b => b.y1));
    const maxX = Math.max(...allBoxes.map(b => b.x2));
    const maxY = Math.max(...allBoxes.map(b => b.y2));

    const contentWidth = Math.max(300, maxX - minX);
    const contentHeight = Math.max(200, maxY - minY);

    const availW = Math.max(200, rect.width - 120);
    const availH = Math.max(200, rect.height - 175);

    const nextZoom = Math.min(
      1.05,
      Math.max(0.25, Number(Math.min(availW / contentWidth, availH / contentHeight).toFixed(2)))
    );

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const nextPan = {
      x: Math.round(rect.width / 2 - centerX * nextZoom),
      y: Math.round(rect.height / 2 - centerY * nextZoom + 26)
    };

    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  }, [nodes, ingressPos]);

  useEffect(() => {
    setShowHints(false);
    setShowAlerts(false);
    const timer = setTimeout(() => fitToView(), 40);
    return () => clearTimeout(timer);
  }, [mission?.id, fitTrigger]);

  // Native non-passive wheel listener for smooth Eraser.io zoom & pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleNativeWheel = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();

      // Shift + Wheel pans smoothly
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const nextPan = {
          x: panRef.current.x - (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY),
          y: panRef.current.y
        };
        panRef.current = nextPan;
        setPan(nextPan);
        return;
      }

      // Mouse Wheel or Trackpad Pinch zooms directly toward cursor
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const sensitivity = e.ctrlKey || e.metaKey ? 0.01 : 0.0014;
      const factor = Math.exp(-e.deltaY * sensitivity);
      zoomAtPoint(zoomRef.current * factor, mouseX, mouseY);
    };

    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleNativeWheel);
  }, [zoomAtPoint]);

  // Spacebar pan mode (Eraser.io / Figma standard)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        isSpacePressedRef.current = true;
        setIsSpacePanning(true);
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        isSpacePressedRef.current = false;
        setIsSpacePanning(false);
      }
    };
    const onBlur = () => {
      isSpacePressedRef.current = false;
      setIsSpacePanning(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const toCanvasCoords = (clientX, clientY) => {
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: (clientX - rect.left - panRef.current.x) / zoomRef.current,
      y: (clientY - rect.top - panRef.current.y) / zoomRef.current
    };
  };

  const handleNodeMouseDown = (node, e) => {
    if (isSpacePressedRef.current || e.button === 1) return;
    e.stopPropagation();
    onSelectNode(node.id);
    if (!containerRef.current) return;

    const pt = toCanvasCoords(e.clientX, e.clientY);
    draggingNodeRef.current = node.id;
    dragOffsetRef.current = {
      x: pt.x - node.x,
      y: pt.y - node.y
    };
  };

  const handleIngressMouseDown = (e) => {
    if (isSpacePressedRef.current || e.button === 1) return;
    e.stopPropagation();
    if (!containerRef.current) return;

    const pt = toCanvasCoords(e.clientX, e.clientY);
    draggingIngressRef.current = true;
    dragOffsetRef.current = {
      x: pt.x - ingressPos.x,
      y: pt.y - ingressPos.y
    };
  };

  const handleCanvasMouseDown = (e) => {
    // Allow left-drag on empty canvas, Space+Left-drag anywhere, or Middle-mouse drag anywhere
    if (e.button === 0 || e.button === 1) {
      if (e.button === 1) e.preventDefault();
      panningRef.current = {
        startX: e.clientX - panRef.current.x,
        startY: e.clientY - panRef.current.y,
        moved: false
      };
      setIsPanDragging(true);
    }
  };

  const handleStartWire = (fromId, e) => {
    if (!containerRef.current) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    const wire = {
      fromId,
      toX: pt.x,
      toY: pt.y
    };
    activeWireRef.current = wire;
    setActiveWire(wire);
  };

  const handleCompleteWire = (toId) => {
    const currentWire = activeWireRef.current;
    if (currentWire && currentWire.fromId !== toId && onAddConnection) {
      onAddConnection(currentWire.fromId, toId);
    }
    activeWireRef.current = null;
    setActiveWire(null);
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!containerRef.current) return;

      // Unlimited node movement (-Infinity to +Infinity)
      if (draggingNodeRef.current && onMoveNodeRef.current) {
        const pt = toCanvasCoords(e.clientX, e.clientY);
        const newX = Math.round(pt.x - dragOffsetRef.current.x);
        const newY = Math.round(pt.y - dragOffsetRef.current.y);
        onMoveNodeRef.current(draggingNodeRef.current, newX, newY);
        return;
      }

      // Unlimited Users card movement
      if (draggingIngressRef.current && onMoveIngressRef.current) {
        const pt = toCanvasCoords(e.clientX, e.clientY);
        const newX = Math.round(pt.x - dragOffsetRef.current.x);
        const newY = Math.round(pt.y - dragOffsetRef.current.y);
        onMoveIngressRef.current(newX, newY);
        return;
      }

      if (panningRef.current) {
        const dx = e.clientX - panningRef.current.startX;
        const dy = e.clientY - panningRef.current.startY;
        if (Math.abs(dx - panRef.current.x) > 3 || Math.abs(dy - panRef.current.y) > 3) {
          panningRef.current.moved = true;
        }
        const nextPan = { x: dx, y: dy };
        panRef.current = nextPan;
        setPan(nextPan);
        return;
      }

      if (activeWireRef.current) {
        const pt = toCanvasCoords(e.clientX, e.clientY);
        const updated = {
          ...activeWireRef.current,
          toX: pt.x,
          toY: pt.y
        };
        activeWireRef.current = updated;
        setActiveWire(updated);
      }
    };

    const handleMouseUp = () => {
      draggingNodeRef.current = null;
      draggingIngressRef.current = false;
      if (panningRef.current?.moved) {
        justPannedRef.current = true;
        setTimeout(() => {
          justPannedRef.current = false;
        }, 0);
      }
      panningRef.current = null;
      setIsPanDragging(false);
      if (activeWireRef.current) {
        activeWireRef.current = null;
        setActiveWire(null);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Detect if user panned/zoomed completely away from diagram
  const isDiagramOffscreen = useMemo(() => {
    const boxes = [
      { x: ingressPos.x, y: ingressPos.y, w: 136, h: 112 },
      ...nodes.map(n => ({ x: n.x, y: n.y, w: 192, h: 116 }))
    ];
    return boxes.every(b => {
      const sx1 = b.x * zoom + pan.x;
      const sy1 = b.y * zoom + pan.y;
      const sx2 = (b.x + b.w) * zoom + pan.x;
      const sy2 = (b.y + b.h) * zoom + pan.y;
      return sx2 < 0 || sy2 < 0 || sx1 > containerSize.width || sy1 > containerSize.height;
    });
  }, [nodes, ingressPos, pan, zoom, containerSize]);

  const gridSpacing = Math.max(8, 24 * zoom);

  return (
    <div
      ref={containerRef}
      onMouseDownCapture={(e) => {
        if (isSpacePressedRef.current || e.button === 1) {
          handleCanvasMouseDown(e);
        }
      }}
      onMouseDown={(e) => {
        if (!isSpacePressedRef.current && e.button === 0) {
          handleCanvasMouseDown(e);
        }
      }}
      onClick={() => {
        if (justPannedRef.current || isSpacePressedRef.current) return;
        onSelectNode(null);
        setShowAlerts(false);
      }}
      className={`relative flex-1 bg-[#EDF1F7] overflow-hidden select-none ${
        isPanDragging ? 'cursor-grabbing' : isSpacePanning ? 'cursor-grab' : 'cursor-default'
      }`}
    >
      {/* 0. Infinite Eraser.io Dot-Grid SVG Pattern synchronized with Pan & Zoom */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none z-0">
        <defs>
          <pattern
            id="infinite-dot-grid"
            x={pan.x}
            y={pan.y}
            width={gridSpacing}
            height={gridSpacing}
            patternUnits="userSpaceOnUse"
          >
            <circle
              cx={gridSpacing / 2}
              cy={gridSpacing / 2}
              r={Math.max(0.75, Math.min(2.2, 1.25 * zoom))}
              fill="rgba(30, 58, 138, 0.18)"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#infinite-dot-grid)" />
      </svg>

      {/* 1. Full-Viewport Infinite Connections Layer (Wires underneath cards) */}
      <ConnectionLines
        nodes={nodes}
        connections={connections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        isSiegeRunning={isSiegeRunning}
        activeWire={activeWire}
        onRemoveConnection={onRemoveConnection}
        metrics={metrics}
        trafficProfile={trafficProfile}
        renderLayer="wires"
      />

      {/* 2. Origin-Anchored Infinite World Layer for Nodes & Users Card */}
      <div
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transformOrigin: '0 0'
        }}
        className="absolute top-0 left-0 w-0 h-0 overflow-visible pointer-events-none z-10"
      >
        {/* Draggable Traffic Origin Card ("Users") — ZERO transition-all so wire stays locked! */}
        <div
          style={{
            left: `${ingressPos.x}px`,
            top: `${ingressPos.y}px`,
            width: '136px',
            height: '112px'
          }}
          onMouseDown={handleIngressMouseDown}
          onClick={(e) => e.stopPropagation()}
          className={`absolute pointer-events-auto p-2 rounded-xl bg-[#FAF8F4] border-2 border-slate-800 shadow-[0_4px_0_#60A5FA] z-10 flex flex-col justify-between transition-colors ${
            isSpacePanning ? 'cursor-grab' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <span
            aria-hidden="true"
            className="absolute -right-[8px] top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-blue-600 border-2 border-slate-900"
          />
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-blue-100 border border-blue-300 flex items-center justify-center shrink-0">
              <Users className="w-3.5 h-3.5 text-blue-700" />
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-900 leading-none">Users</div>
              <div className="text-[10px] font-mono text-blue-700 font-bold mt-0.5">
                {metrics.netIncomingRps ? Math.round(metrics.netIncomingRps).toLocaleString() : 0}/s
              </div>
            </div>
          </div>
          <TrafficMixBar trafficProfile={trafficProfile} compact />
        </div>

        {/* Draggable Architecture Node Cards */}
        <div className="pointer-events-auto">
          {(() => {
            const counts = {};
            nodes.forEach(n => {
              const gid = getGroupId(n);
              counts[gid] = (counts[gid] || 0) + 1;
            });
            const seen = {};
            return nodes.map(node => {
              const gid = getGroupId(node);
              seen[gid] = (seen[gid] || 0) + 1;
              return (
                <TurretNode
                  key={node.id}
                  node={node}
                  groupCount={counts[gid] || 1}
                  groupIndex={seen[gid]}
                  maxGroupSize={MAX_GROUP_SIZE}
                  isSelected={selectedNodeId === node.id}
                  isSpacePanning={isSpacePanning}
                  flipQuickBar={node.y * zoom + pan.y < 95}
                  onSelect={(e) => {
                    e.stopPropagation();
                    onSelectNode(node.id);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (onDoubleClickNode) onDoubleClickNode(node.id);
                  }}
                  status={metrics.nodeStatus ? metrics.nodeStatus[node.id] : null}
                  onDragStart={(e) => handleNodeMouseDown(node, e)}
                  onStartWire={handleStartWire}
                  onCompleteWire={handleCompleteWire}
                  isWiring={Boolean(activeWire)}
                  isWireSource={activeWire?.fromId === node.id}
                  onUpgradeTier={onUpgradeTier}
                  onDowngradeTier={onDowngradeTier}
                  onUpdateCount={onUpdateCount}
                  onDeleteNode={onDeleteNode}
                />
              );
            });
          })()}
        </div>
      </div>

      {/* 2b. Wire Telemetry Labels Layer (Always above cards so labels never hide) */}
      <ConnectionLines
        nodes={nodes}
        connections={connections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        isSiegeRunning={isSiegeRunning}
        activeWire={activeWire}
        onRemoveConnection={onRemoveConnection}
        metrics={metrics}
        trafficProfile={trafficProfile}
        renderLayer="labels"
      />

      {/* 3. Top-Left Floating Mission Pill */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute top-3 left-3.5 right-3.5 z-20 flex flex-wrap items-start justify-between gap-2 pointer-events-none"
      >
        <div className="pointer-events-auto flex flex-col gap-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FAF8F4]/95 backdrop-blur-sm border-2 border-slate-800 shadow-[0_3px_0_#93C5FD]">
            <span
              className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                mission?.mode === 'INCIDENT'
                  ? 'bg-rose-100 border-rose-300 text-rose-800'
                  : mission?.mode === 'SANDBOX_SCENARIO'
                  ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                  : 'bg-blue-100 border-blue-300 text-blue-800'
              }`}
            >
              {mission?.mode === 'SANDBOX_SCENARIO' ? 'Build From Scratch' : mission?.concept}
            </span>
            <span className="text-xs text-slate-800 font-semibold truncate max-w-[340px]">
              {mission?.mode === 'INCIDENT'
                ? (mission?.symptomTitle || mission?.objective)
                : mission?.mode === 'SANDBOX_SCENARIO'
                ? `SLOs: ${Math.round(((mission?.slos?.availability) ?? 0.98) * 100)}% Avail · <=${mission?.slos?.p99Ms ?? 360}ms p99 · $${(mission?.budget ?? 3800).toLocaleString()} Budget`
                : mission?.objective}
            </span>

            {mission?.mode === 'INCIDENT' ? (
              <>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                    incidentActionsUsed >= (incidentMaxActions ?? mission?.maxActions ?? 4)
                      ? 'bg-rose-100 border-rose-300 text-rose-800'
                      : 'bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                  title="Topology and configuration edits allowed for this incident"
                >
                  Actions: {Math.max(0, (incidentMaxActions ?? mission?.maxActions ?? 4) - incidentActionsUsed)}/{incidentMaxActions ?? mission?.maxActions ?? 4}
                </span>
                {onOpenIncidentConsole && (
                  <button
                    type="button"
                    onClick={onOpenIncidentConsole}
                    className="px-2.5 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1 border border-slate-800 bg-white hover:bg-blue-50 text-slate-900 transition-colors"
                  >
                    <HelpCircle className="w-3 h-3 text-blue-600" />
                    <span>Why?</span>
                  </button>
                )}
              </>
            ) : mission?.mode === 'SANDBOX_SCENARIO' ? (
              <button
                type="button"
                data-scenario-hint-btn="true"
                onClick={() => {
                  const totalHints = (mission?.hints || mission?.progressiveHints || []).length;
                  if (scenarioRevealedHintsCount === 0 && totalHints > 0 && onRevealScenarioHint) {
                    onRevealScenarioHint();
                    setShowHints(true);
                  } else {
                    setShowHints(v => !v);
                  }
                }}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1 border transition-colors ${
                  showHints
                    ? 'bg-amber-500 border-amber-700 text-white'
                    : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <HelpCircle className="w-3 h-3" />
                <span>
                  {scenarioRevealedHintsCount > 0
                    ? `Hints (${scenarioRevealedHintsCount})`
                    : `Hint (-${mission?.hintCost ?? 1} ★)`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowHints(v => !v)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1 border transition-colors ${
                  showHints
                    ? 'bg-amber-500 border-amber-700 text-white'
                    : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <HelpCircle className="w-3 h-3" />
                <span>Hints</span>
              </button>
            )}

            {(activeAlerts.length > 0 ||
              (metrics?.errorRate || 0) > 0.01 ||
              metrics?.hasSPOF ||
              (metrics?.latencyMs || 0) > (mission?.slos?.p99Ms ?? 180) ||
              (metrics?.attemptMultiplier || 1) > 1.15 ||
              (metrics?.timeoutRate || 0) > 0.02 ||
              (metrics?.connectionPoolLoad || 0) > 0.95) && (
              <button
                type="button"
                onClick={() => {
                  if (onOpenObservability) onOpenObservability('logs');
                  else setShowAlerts(v => !v);
                }}
                data-degraded-pill="true"
                className="px-2 py-0.5 rounded-md bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-800 text-[11px] font-bold flex items-center gap-1 transition-colors"
              >
                <AlertTriangle className="w-3 h-3 text-rose-600" />
                <span>Degraded · Inspect Logs</span>
              </button>
            )}
          </div>

          {mission?.mode === 'SANDBOX_SCENARIO' && Array.isArray(mission?.stages) && mission.stages.length > 0 && onSelectScenarioStage && (
            <div
              data-scenario-stages="true"
              className="px-2.5 py-1.5 rounded-xl bg-[#FAF8F4]/95 backdrop-blur-sm border-2 border-slate-800 shadow-[0_3px_0_#93C5FD] flex flex-wrap items-center gap-1.5"
            >
              <span className="text-[10px] font-mono font-bold uppercase text-slate-500 mr-1">
                Preview Stage:
              </span>
              {mission.stages.map((s, idx) => {
                const isActive = idx === scenarioStageIdx;
                const shortLabel = (s.label || `Stage ${idx + 1}`).replace(/^Stage \d+:\s*/i, '');
                return (
                  <button
                    key={s.stage ?? idx}
                    type="button"
                    data-stage-btn={idx}
                    onClick={() => onSelectScenarioStage(idx)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors flex items-center gap-1 ${
                      isActive
                        ? 'bg-emerald-600 border-emerald-800 text-white shadow-sm'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-mono">{idx + 1}.</span>
                    <span>{shortLabel}</span>
                    <span className={`font-mono text-[10px] ${isActive ? 'text-emerald-100' : 'text-slate-500'}`}>
                      {Number(s.rps || 0).toLocaleString()}/s
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {mission?.mode === 'INCIDENT' && incidentReplayKeyframes.length > 0 && (
            <div
              data-incident-replay="true"
              className="px-3 py-2 rounded-xl bg-[#FAF8F4]/95 backdrop-blur-sm border-2 border-slate-800 shadow-[0_3px_0_#93C5FD] flex flex-wrap items-center gap-2.5"
            >
              {onToggleReplayPlay && (
                <button
                  type="button"
                  onClick={onToggleReplayPlay}
                  aria-label={isReplayPlaying ? 'Pause Replay' : 'Play Replay'}
                  className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] flex items-center gap-1 ${
                    isReplayPlaying
                      ? 'bg-amber-500 border-amber-700 text-white'
                      : 'bg-blue-600 border-blue-800 text-white'
                  }`}
                >
                  {isReplayPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
                  <span>{isReplayPlaying ? 'Pause' : 'Replay'}</span>
                </button>
              )}

              <div className="flex items-center gap-1">
                {incidentReplayKeyframes.map((kf, idx) => (
                  <button
                    key={kf.stepNum}
                    type="button"
                    onClick={() => onSelectReplayStep && onSelectReplayStep(idx)}
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold transition-colors ${
                      incidentReplayIdx === idx
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-700 hover:border-slate-500'
                    }`}
                  >
                    {kf.stepNum}. {kf.title}
                  </button>
                ))}
              </div>

              <span className="text-[11px] font-semibold text-slate-800" data-replay-caption="true">
                {incidentReplayIdx === 0
                  ? 'Normal traffic flows cleanly to the database.'
                  : incidentReplayIdx === 1
                    ? 'A 3-second database slowdown makes requests turn red.'
                    : incidentReplayIdx === 2
                      ? 'Failed requests spawn retry dots and crowd server slots.'
                      : (metrics?.dbLoad ?? 0) > 1.05
                        ? 'Even after the lag ends, retries keep the DB tank overflowing.'
                        : metrics?.circuitBreakerState === 'OPEN'
                          ? 'The open breaker switch lets the database tank drain.'
                          : metrics?.poolExhausted
                            ? 'Long waits exhausted every server connection slot.'
                            : (metrics?.successRate ?? 1) >= 0.85
                              ? 'Headroom plus controlled retries kept users served.'
                              : 'Watch wire dots, server slots, and DB tank above.'}
              </span>

              <div className="hidden sm:flex items-center gap-2 ml-auto text-[10px] font-mono text-slate-600">
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600" />Ok</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-600" />Fail</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500" />Retry</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />Shed</span>
              </div>
            </div>
          )}

          {showHints && mission?.mode === 'SANDBOX_SCENARIO' && (
            <div data-scenario-hints="true" className="p-3.5 rounded-xl bg-[#FAF8F4] border-2 border-slate-800 shadow-[0_4px_0_#FCD34D] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                  Paid Investigation Hints (-{mission?.hintCost ?? 1} ★ each)
                </span>
                <button
                  type="button"
                  onClick={() => setShowHints(false)}
                  className="text-slate-400 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {(() => {
                const allHints = mission?.hints || mission?.progressiveHints || [];
                const unlocked = allHints.slice(0, scenarioRevealedHintsCount);
                return (
                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      {unlocked.map((step, i) => (
                        <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                          <span className="w-4 h-4 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {i + 1}
                          </span>
                          <span className="leading-snug">{step}</span>
                        </div>
                      ))}
                    </div>
                    {scenarioRevealedHintsCount < allHints.length && onRevealScenarioHint && (
                      <button
                        type="button"
                        onClick={onRevealScenarioHint}
                        className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-900 text-[11px] font-bold"
                      >
                        Reveal Next Hint (-{mission?.hintCost ?? 1} ★)
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {showHints && mission?.mode !== 'INCIDENT' && mission?.mode !== 'SANDBOX_SCENARIO' && mission?.guidance && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border-2 border-slate-800 shadow-[0_4px_0_#FCD34D] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                  Step-by-Step Guide
                </span>
                <button
                  type="button"
                  onClick={() => setShowHints(false)}
                  className="text-slate-400 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {mission.guidance.map((step, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                    <span className="w-4 h-4 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span className="leading-snug">{step}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showAlerts && !onOpenObservability && activeAlerts.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border-2 border-rose-600 shadow-[0_4px_0_#FDA4AF] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wide">
                  Topology Warnings
                </span>
                <div className="flex items-center gap-2">
                  {onAutoWire && (
                    <button
                      type="button"
                      onClick={() => {
                        onAutoWire();
                        setShowAlerts(false);
                      }}
                      className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold"
                    >
                      Auto-Fix Wires
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAlerts(false)}
                    className="text-slate-400 hover:text-slate-800"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <ul className="space-y-1 text-xs text-rose-800">
                {activeAlerts.map((err, i) => (
                  <li key={i} className="flex items-start gap-1.5 leading-snug">
                    <ChevronRight className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* 2b. Wire Telemetry Labels Layer (Always above cards so labels never hide) */}
      <ConnectionLines
        nodes={nodes}
        connections={connections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        isSiegeRunning={isSiegeRunning}
        activeWire={activeWire}
        onRemoveConnection={onRemoveConnection}
        metrics={metrics}
        trafficProfile={trafficProfile}
        renderLayer="labels"
      />

      {/* Safety "Back to Diagram" Pill when user pans away into infinite space */}
      {isDiagramOffscreen && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onMouseDownCapture={(e) => e.stopPropagation()}
          className="absolute top-16 left-1/2 -translate-x-1/2 z-20"
        >
          <button
            type="button"
            onClick={fitToView}
            className="tactile-btn-blue px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 shadow-lg"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Back to Diagram</span>
          </button>
        </div>
      )}

      {/* 4. Bottom-Left Controls Hint */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="hidden md:flex absolute bottom-3 left-3.5 z-20 items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FAF8F4]/95 border border-slate-300 shadow-[0_2px_0_#CBD5E1] text-[10px] font-mono text-slate-600"
      >
        <span className="font-bold text-blue-700">Canvas:</span>
        <span>Wheel = Zoom · Drag / Space+Drag = Pan · Teaching model (not a benchmark)</span>
      </div>

      {/* 5. Bottom-Right Cursor/Center Zoom & Fit Controls */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-3 right-3.5 z-20 flex items-center gap-1 p-1 rounded-xl bg-[#FAF8F4]/95 border border-slate-300 shadow-[0_2px_0_#CBD5E1]"
      >
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(zoomRef.current * 0.85, containerSize.width / 2, containerSize.height / 2)
          }
          className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-700"
          title="Zoom Out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(1, containerSize.width / 2, containerSize.height / 2)
          }
          className="px-1.5 text-[10px] font-mono font-semibold text-slate-800 min-w-[42px] text-center hover:text-blue-700"
          title="Reset to 100%"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(zoomRef.current * 1.18, containerSize.width / 2, containerSize.height / 2)
          }
          className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-700"
          title="Zoom In"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <div className="w-[1px] h-4 bg-slate-300 mx-0.5" />
        <button
          type="button"
          onClick={fitToView}
          className="px-2 py-1 rounded-lg hover:bg-blue-100 text-[10px] font-mono font-bold text-blue-700 flex items-center gap-1"
          title="Fit Diagram to Screen"
        >
          <Maximize2 className="w-3 h-3" />
          <span>Fit</span>
        </button>
      </div>
    </div>
  );
}
