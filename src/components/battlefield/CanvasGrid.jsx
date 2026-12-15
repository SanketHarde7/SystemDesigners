import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { ConnectionLines } from './ConnectionLines';
import { TrafficCanvasOverlay } from './TrafficCanvasOverlay';
import { TurretNode } from './TurretNode';
import { NodePortHandles, PORT_SIDES } from './NodePortHandles';
import { getPortCoords, NODE_WIDTH, NODE_HEIGHT, INGRESS_WIDTH, INGRESS_HEIGHT } from './wireGeometry';
import { USER_NODE_ID } from '../../engine/graph';
import { getGroupId } from '../../engine/groups';
import { MOTION_DURATIONS } from '../../constants/motionTokens';
import { getPresetDurations } from '../../constants/motion';
import { Presence, useListPresence } from '../shared/Presence';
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

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 2.5;

/**
 * Classifies overall edge vignette health tint cleanly ('calm' | 'pressure' | 'outage').
 */
export function deriveCanvasHealthTint(metrics = {}, activeAlerts = []) {
  const err = metrics?.errorRate || 0;
  const dbLoad = metrics?.dbLoad || 0;
  const srvLoad = metrics?.serverLoad || 0;
  const lat = metrics?.latencyMs || 0;

  if (metrics?.hasBrokenPath || metrics?.hasCycle || err >= 0.15) {
    return 'outage';
  }
  if (err > 0.01 || dbLoad > 0.8 || srvLoad > 0.8 || lat > 150 || (activeAlerts?.length || 0) > 0) {
    return 'pressure';
  }
  return 'calm';
}

export function CanvasGrid({
  mission,
  nodes,
  connections,
  ingressPos = { x: 16, y: 185 },
  onMoveIngress,
  selectedNodeId,
  selectedEdgeKey = null,
  onSelectNode,
  onSelectEdge = null,
  onDoubleClickNode,
  onOpenBehaviorTab = null,
  onDropWeapon = null,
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
  activeAlerts = [],
  onOpenObservability,
  fitTrigger = 0,
  viewportCenterRef,
  lastChangeDelta = null,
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
  animationMode = 'full',
  spikePulseTrigger = 0,
  newlyAddedNodeIds = null,
  creatingEdgeKey = null,
  defaultObjectiveOpen = false
}) {
  const { exitMs: itemExitMs } = getPresetDurations('card', animationMode);
  const renderedNodeEntries = useListPresence(nodes, n => n.id, itemExitMs, animationMode);
  const renderedConnEntries = useListPresence(connections, c => `${c.from}->${c.to}`, itemExitMs, animationMode);
  const renderedNodes = renderedNodeEntries.map(e => e.item);
  const renderedConnections = renderedConnEntries.map(e => e.item);
  const exitingNodeIds = new Set(renderedNodeEntries.filter(e => e.isExiting).map(e => e.key));
  const exitingEdgeKeys = new Set(renderedConnEntries.filter(e => e.isExiting).map(e => e.key));
  const creatingEdgeKeys = creatingEdgeKey ? new Set([creatingEdgeKey]) : null;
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
  const [draggingNodeId, setDraggingNodeId] = useState(null);
  const [draggingIngress, setDraggingIngress] = useState(false);
  const [justDroppedId, setJustDroppedId] = useState(null);
  const [hoveredEdgeState, setHoveredEdgeState] = useState(null);
  const hoveredEdgeKey = hoveredEdgeState?.key || null;
  const hoveredWireEndpoints = hoveredEdgeState
    ? new Set([hoveredEdgeState.from, hoveredEdgeState.to].filter(Boolean))
    : new Set();
  const [alertFocusNodeId, setAlertFocusNodeId] = useState(null);
  const dropSettleTimerRef = useRef(null);
  const prevAlertedNodesRef = useRef(new Set());
  const nearTargetPortRef = useRef(null);
  const [showHints, setShowHints] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);
  const [showObjective, setShowObjective] = useState(defaultObjectiveOpen);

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
      Math.max(0.15, Number(Math.min(availW / contentWidth, availH / contentHeight).toFixed(2)))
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
    setDraggingNodeId(node.id);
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
    setDraggingIngress(true);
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

  const handleStartWire = (fromId, e, fromPort = 'right') => {
    if (!containerRef.current) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    const wire = {
      fromId,
      fromPort,
      toX: pt.x,
      toY: pt.y
    };
    activeWireRef.current = wire;
    setActiveWire(wire);
  };

  const handleCompleteWire = (toId, toPort = null) => {
    const currentWire = activeWireRef.current;
    if (currentWire && currentWire.fromId !== toId && onAddConnection) {
      let resolvedToPort = toPort;
      if (!resolvedToPort && nearTargetPortRef.current?.nodeId === toId) {
        resolvedToPort = nearTargetPortRef.current.port;
      }
      if (!resolvedToPort) {
        const getCenter = id => {
          if (id === USER_NODE_ID) {
            return { x: ingressPos.x + 68, y: ingressPos.y + 56 };
          }
          const n = nodes.find(node => node.id === id);
          return n ? { x: n.x + 96, y: n.y + 58 } : null;
        };
        const srcC = getCenter(currentWire.fromId);
        const dstC = getCenter(toId);
        if (srcC && dstC) {
          const dx = dstC.x - srcC.x;
          const dy = dstC.y - srcC.y;
          if (Math.abs(dy) > Math.abs(dx) * 1.15) {
            resolvedToPort = dy >= 0 ? 'top' : 'bottom';
          } else {
            resolvedToPort = dx >= 0 ? 'left' : 'right';
          }
        } else {
          resolvedToPort = 'left';
        }
      }
      onAddConnection(currentWire.fromId, toId, currentWire.fromPort || 'right', resolvedToPort);
    }
    nearTargetPortRef.current = null;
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
      const droppedId = draggingNodeRef.current || (draggingIngressRef.current ? USER_NODE_ID : null);
      draggingNodeRef.current = null;
      draggingIngressRef.current = false;
      setDraggingNodeId(null);
      setDraggingIngress(false);
      if (droppedId) {
        setJustDroppedId(droppedId);
        if (dropSettleTimerRef.current) clearTimeout(dropSettleTimerRef.current);
        dropSettleTimerRef.current = setTimeout(() => {
          setJustDroppedId(null);
        }, MOTION_DURATIONS.short);
      }
      if (panningRef.current?.moved) {
        justPannedRef.current = true;
        setTimeout(() => {
          justPannedRef.current = false;
        }, 0);
      }
      panningRef.current = null;
      setIsPanDragging(false);
      if (activeWireRef.current) {
        if (nearTargetPortRef.current && nearTargetPortRef.current.nodeId !== activeWireRef.current.fromId && onAddConnection) {
          onAddConnection(
            activeWireRef.current.fromId,
            nearTargetPortRef.current.nodeId,
            activeWireRef.current.fromPort || 'right',
            nearTargetPortRef.current.port
          );
        }
        nearTargetPortRef.current = null;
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

  const nearTargetPort = useMemo(() => {
    if (!activeWire) return null;
    const candidates = [
      { id: USER_NODE_ID, x: ingressPos.x, y: ingressPos.y, width: INGRESS_WIDTH, height: INGRESS_HEIGHT },
      ...nodes.map(n => ({ id: n.id, x: n.x, y: n.y, width: NODE_WIDTH, height: NODE_HEIGHT }))
    ];
    let best = null;
    let bestDist = 42;
    candidates.forEach(box => {
      if (box.id === activeWire.fromId) return;
      PORT_SIDES.forEach(port => {
        const pt = getPortCoords(box, port, 0);
        const d = Math.hypot(activeWire.toX - pt.x, activeWire.toY - pt.y);
        if (d < bestDist) {
          bestDist = d;
          best = { nodeId: box.id, port };
        }
      });
    });
    return best;
  }, [activeWire, nodes, ingressPos]);
  nearTargetPortRef.current = nearTargetPort;

  const gridSpacing = Math.max(8, 24 * zoom);
  const deepGridSpacing = Math.max(24, 96 * zoom);
  const healthTint = deriveCanvasHealthTint(metrics, activeAlerts);
  const showDepthGrid = animationMode === 'full';

  // Softly focus on newly alerted node by temporarily dimming sibling cards (zero camera pan/zoom)
  useEffect(() => {
    const statusMap = metrics?.nodeStatus || {};
    const currentAlerted = new Set(
      nodes
        .filter(n => {
          const st = statusMap[n.id];
          return st && (st.isOverloaded || st.isDead || (st.errorRate || 0) >= 0.15);
        })
        .map(n => n.id)
    );
    const newlyAlerted = Array.from(currentAlerted).find(id => !prevAlertedNodesRef.current.has(id));
    prevAlertedNodesRef.current = currentAlerted;

    if (newlyAlerted && animationMode !== 'off') {
      setAlertFocusNodeId(newlyAlerted);
      const timer = setTimeout(() => setAlertFocusNodeId(null), MOTION_DURATIONS.xlong + 150);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [metrics?.nodeStatus, nodes, animationMode]);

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
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('application/x-arch-weapon')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const weaponId = e.dataTransfer?.getData('application/x-arch-weapon');
        if (!weaponId || !onDropWeapon || !containerRef.current) return;
        e.preventDefault();
        const rect = containerRef.current.getBoundingClientRect();
        const worldX = Math.round((e.clientX - rect.left - panRef.current.x) / zoomRef.current - 98);
        const worldY = Math.round((e.clientY - rect.top - panRef.current.y) / zoomRef.current - 58);
        onDropWeapon(weaponId, { x: worldX, y: worldY });
      }}
      onClick={() => {
        if (justPannedRef.current || isSpacePressedRef.current) return;
        onSelectNode(null);
        if (onSelectEdge) onSelectEdge(null);
        setShowAlerts(false);
        setShowObjective(false);
      }}
      style={{ background: 'var(--bg-canvas-gradient)' }}
      className={`relative flex-1 bg-[#0D1117] overflow-hidden select-none ${
        isPanDragging ? 'cursor-grabbing' : isSpacePanning ? 'cursor-grab' : 'cursor-default'
      }`}
    >
      {/* 0. Infinite Eraser.io Dot-Grid SVG Pattern + optional subtle pan-only depth layer (Full mode) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none z-0">
        <defs>
          {showDepthGrid && (
            <pattern
              id="deep-dot-grid"
              x={pan.x * 0.42}
              y={pan.y * 0.42}
              width={deepGridSpacing}
              height={deepGridSpacing}
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx={deepGridSpacing / 2}
                cy={deepGridSpacing / 2}
                r={Math.max(1, Math.min(2.4, 1.5 * zoom))}
                fill="rgba(148, 163, 184, 0.08)"
              />
            </pattern>
          )}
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
              fill="rgba(148, 163, 184, 0.1)"
            />
          </pattern>
          <pattern
            id="infinite-dot-grid-center"
            x={pan.x}
            y={pan.y}
            width={gridSpacing}
            height={gridSpacing}
            patternUnits="userSpaceOnUse"
          >
            <circle
              cx={gridSpacing / 2}
              cy={gridSpacing / 2}
              r={Math.max(0.85, Math.min(2.3, 1.35 * zoom))}
              fill="var(--bg-canvas-dot-center)"
            />
          </pattern>
          <radialGradient id="canvas-center-radial" cx="50%" cy="50%" r="54%">
            <stop offset="0%" stopColor="white" stopOpacity="1" />
            <stop offset="55%" stopColor="white" stopOpacity="0.4" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <mask id="canvas-center-dot-mask">
            <rect width="100%" height="100%" fill="url(#canvas-center-radial)" />
          </mask>
        </defs>
        {showDepthGrid && (
          <rect
            width="100%"
            height="100%"
            fill="url(#deep-dot-grid)"
            data-grid-depth="true"
          />
        )}
        <rect width="100%" height="100%" fill="url(#infinite-dot-grid)" />
        <rect
          width="100%"
          height="100%"
          fill="url(#infinite-dot-grid-center)"
          mask="url(#canvas-center-dot-mask)"
          data-canvas-center-grid="true"
        />
      </svg>

      {/* 0b. Background Health Edge Tint (screen edges only; static gradients changing slowly by opacity, zero loops) */}
      <div
        aria-hidden="true"
        data-health-edge-tint={healthTint}
        className="absolute inset-0 pointer-events-none z-[1]"
      >
        <div
          style={{
            opacity: healthTint === 'outage' ? 0.42 : 0,
            transition: 'opacity var(--motion-xlong) var(--ease-productive)',
            background: 'radial-gradient(circle at center, transparent 62%, rgba(244, 63, 94, 0.24) 100%)'
          }}
          className="absolute inset-0"
        />
        <div
          style={{
            opacity: healthTint === 'pressure' ? 0.36 : 0,
            transition: 'opacity var(--motion-xlong) var(--ease-productive)',
            background: 'radial-gradient(circle at center, transparent 64%, rgba(245, 158, 11, 0.20) 100%)'
          }}
          className="absolute inset-0"
        />
        <div
          style={{
            opacity: healthTint === 'calm' ? 0.28 : 0,
            transition: 'opacity var(--motion-xlong) var(--ease-productive)',
            background: 'radial-gradient(circle at center, transparent 66%, rgba(16, 185, 129, 0.14) 100%)'
          }}
          className="absolute inset-0"
        />
      </div>

      {/* 1. Full-Viewport Infinite Connections Layer (Wires underneath cards) */}
      <ConnectionLines
        nodes={renderedNodes}
        connections={renderedConnections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        isSiegeRunning={isSiegeRunning}
        activeWire={activeWire}
        onRemoveConnection={onRemoveConnection}
        selectedEdgeKey={selectedEdgeKey}
        onSelectEdge={onSelectEdge}
        exitingEdgeKeys={exitingEdgeKeys}
        creatingEdgeKeys={creatingEdgeKeys}
        metrics={metrics}
        trafficProfile={trafficProfile}
        hoveredEdgeKey={hoveredEdgeKey}
        onHoverEdge={(key, edgeObj) =>
          setHoveredEdgeState(key && edgeObj ? { key, from: edgeObj.from, to: edgeObj.to } : null)
        }
        renderLayer="wires"
      />

      {/* 1b. Single Hardware-Accelerated `<canvas>` Traffic Dot Layer (zero SVG DOM circles) */}
      <TrafficCanvasOverlay
        nodes={nodes}
        connections={connections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        metrics={metrics}
        trafficProfile={trafficProfile}
        isSiegeRunning={isSiegeRunning}
        spikePulseTrigger={spikePulseTrigger}
        animationMode={animationMode}
        containerSize={containerSize}
      />

      {/* 2. Origin-Anchored Infinite World Layer for Nodes & Users Card */}
      <div
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
          transformOrigin: '0 0'
        }}
        className="absolute top-0 left-0 w-0 h-0 overflow-visible pointer-events-none z-10"
      >
        {/* Draggable Traffic Origin Card ("Users") — 4-sided bidirectional handles + draggable body */}
        <div
          data-node-id={USER_NODE_ID}
          data-wire-endpoint-highlight={hoveredWireEndpoints.has(USER_NODE_ID) ? 'true' : 'false'}
          style={{
            left: `${ingressPos.x}px`,
            top: `${ingressPos.y}px`,
            width: '136px',
            height: '112px',
            background: 'var(--surface-gradient-card)',
            boxShadow: draggingIngress ? 'var(--shadow-card-drag)' : 'var(--shadow-card)'
          }}
          onMouseDown={handleIngressMouseDown}
          onMouseUp={(e) => {
            if (activeWire && activeWire.fromId !== USER_NODE_ID) {
              e.stopPropagation();
              handleCompleteWire(USER_NODE_ID);
            }
          }}
          onClick={(e) => e.stopPropagation()}
          className={`absolute pointer-events-auto p-2 rounded-xl border ${
            hoveredWireEndpoints.has(USER_NODE_ID) ? 'border-slate-300 ring-2 ring-slate-200/75' : 'border-[#39465A]'
          } flex flex-col justify-between ${
            draggingIngress
              ? 'card-dragging z-40'
              : justDroppedId === USER_NODE_ID
              ? 'card-settle z-20'
              : 'card-interactive z-10'
          } ${
            isSpacePanning
              ? 'cursor-grab'
              : activeWire && activeWire.fromId !== USER_NODE_ID
              ? 'cursor-pointer hover:ring-2 hover:ring-emerald-400'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <NodePortHandles
            nodeId={USER_NODE_ID}
            isSpacePanning={isSpacePanning}
            canAcceptWire={Boolean(activeWire && activeWire.fromId !== USER_NODE_ID)}
            nearPort={nearTargetPort?.nodeId === USER_NODE_ID ? nearTargetPort.port : null}
            accentColor="var(--cat-network)"
            onStartWire={handleStartWire}
            onCompleteWire={handleCompleteWire}
          />
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#10141B] border border-[#283140] flex items-center justify-center shrink-0">
              <Users className="w-3.5 h-3.5" style={{ color: 'var(--cat-network)' }} />
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-100 leading-none">Users</div>
              <div className="text-[10px] font-mono tabular-nums font-bold mt-0.5" style={{ color: 'var(--cat-network)' }}>
                {Math.round(metrics.offeredRps ?? metrics.netIncomingRps ?? 0).toLocaleString()}/s
              </div>
            </div>
          </div>
          <TrafficMixBar trafficProfile={trafficProfile} compact />
        </div>

        {/* Draggable Architecture Node Cards (keep removed cards briefly mounted while exiting) */}
        <div className="pointer-events-auto">
          {(() => {
            const counts = {};
            renderedNodes.forEach(n => {
              const gid = getGroupId(n);
              counts[gid] = (counts[gid] || 0) + 1;
            });
            const seen = {};
            return renderedNodes.map(node => {
              const gid = getGroupId(node);
              seen[gid] = (seen[gid] || 0) + 1;
              const isExitingCard = exitingNodeIds.has(node.id);
              const isEnteringCard = Boolean(newlyAddedNodeIds?.has(node.id)) && !isExitingCard;
              return (
                <TurretNode
                  key={node.id}
                  node={node}
                  groupCount={counts[gid] || 1}
                  groupIndex={seen[gid]}
                  isSelected={selectedNodeId === node.id && !isExitingCard}
                  isSpacePanning={isSpacePanning}
                  isDragging={draggingNodeId === node.id}
                  isJustDropped={justDroppedId === node.id}
                  isDimmedByAlert={Boolean(alertFocusNodeId && alertFocusNodeId !== node.id)}
                  isWireEndpointHighlight={hoveredWireEndpoints.has(node.id)}
                  isEntering={isEnteringCard}
                  isExiting={isExitingCard}
                  animationMode={animationMode}
                  flipQuickBar={node.y * zoom + pan.y < 95}
                  zoom={zoom}
                  onSelect={(e) => {
                    e.stopPropagation();
                    onSelectNode(node.id);
                  }}
                  onDoubleClick={(e) => {
                    if (e) e.stopPropagation();
                    if (onDoubleClickNode) onDoubleClickNode(node.id);
                  }}
                  onOpenBehaviorTab={onOpenBehaviorTab}
                  status={metrics.nodeStatus ? metrics.nodeStatus[node.id] : null}
                  onDragStart={(e) => handleNodeMouseDown(node, e)}
                  onStartWire={handleStartWire}
                  onCompleteWire={handleCompleteWire}
                  isWiring={Boolean(activeWire)}
                  isWireSource={activeWire?.fromId === node.id}
                  nearPort={nearTargetPort?.nodeId === node.id ? nearTargetPort.port : null}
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
        nodes={renderedNodes}
        connections={renderedConnections}
        ingressPos={ingressPos}
        pan={pan}
        zoom={zoom}
        isSiegeRunning={isSiegeRunning}
        activeWire={activeWire}
        onRemoveConnection={onRemoveConnection}
        selectedEdgeKey={selectedEdgeKey}
        onSelectEdge={onSelectEdge}
        exitingEdgeKeys={exitingEdgeKeys}
        creatingEdgeKeys={creatingEdgeKeys}
        metrics={metrics}
        trafficProfile={trafficProfile}
        hoveredEdgeKey={hoveredEdgeKey}
        onHoverEdge={(key, edgeObj) =>
          setHoveredEdgeState(key && edgeObj ? { key, from: edgeObj.from, to: edgeObj.to } : null)
        }
        renderLayer="labels"
      />

      {/* 3. Compact Layer 1 "Objective" Chip (expands on click) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute top-3 left-3.5 z-20 flex flex-col items-start gap-2 pointer-events-none"
      >
        <div className="pointer-events-auto flex flex-col gap-2 max-w-xl">
          {(() => {
            const isDegradedNow =
              activeAlerts.length > 0 ||
              metrics?.hasBrokenPath ||
              (metrics?.errorRate || 0) > 0.01 ||
              metrics?.hasSPOF ||
              (metrics?.latencyMs || 0) > (mission?.slos?.p99Ms ?? 180) ||
              (metrics?.attemptMultiplier || 1) > 1.15 ||
              (metrics?.timeoutRate || 0) > 0.02 ||
              (metrics?.connectionPoolLoad || 0) > 0.95;

            return (
              <>
                <button
                  type="button"
                  data-testid="objective-chip"
                  aria-expanded={showObjective}
                  onClick={() => setShowObjective(v => !v)}
                  title="Show or hide mission objective, target service goals, and scenario hints."
                  className="h-8 px-3 rounded-lg bg-[#141922] hover:bg-[#1A212D] border border-[#283140] hover:border-[#39465A] shadow-[var(--shadow-btn)] flex items-center gap-2 text-xs font-semibold text-slate-100 transition-colors"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isDegradedNow ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                  <span>Objective</span>
                  <ChevronRight
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-100 ${
                      showObjective ? 'rotate-90' : ''
                    }`}
                  />
                </button>

                <Presence show={showObjective} preset="popover" animationMode={animationMode}>
                  {({ style: objStyle, phase: objPhase, isExiting: objExiting }) => (
                    <div
                      data-testid="objective-popover"
                      data-presence-state={objPhase}
                      style={{ ...objStyle, pointerEvents: objExiting ? 'none' : undefined }}
                      className="p-3.5 rounded-xl bg-[#141922] border border-[#39465A] shadow-[var(--shadow-panel)] space-y-2.5 w-[380px] max-w-[calc(100vw-2rem)]"
                    >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                            mission?.mode === 'INCIDENT'
                              ? 'bg-rose-950/70 border-rose-500/50 text-rose-300'
                              : mission?.track === 'LEARN'
                              ? 'bg-teal-950/70 border-teal-500/50 text-teal-300'
                              : mission?.mode === 'SANDBOX_SCENARIO'
                              ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                              : 'cat-badge-storage'
                          }`}
                        >
                          {mission?.track === 'LEARN'
                            ? `Learn · Chapter ${mission.chapterOrder || 1} · Level ${mission.levelInChapter || 1}`
                            : mission?.mode === 'SANDBOX_SCENARIO'
                            ? 'Build From Scratch'
                            : mission?.concept || 'Scenario'}
                        </span>
                        {mission?.mode === 'INCIDENT' && (
                          <span
                            title="Remaining configuration or wiring edits allowed during this incident drill."
                            className="px-2 py-0.5 rounded-md bg-[#1A212D] border border-[#283140] font-mono text-[10px] font-semibold text-slate-300"
                          >
                            Actions left: {Math.max(0, (incidentMaxActions ?? mission?.maxActions ?? 4) - incidentActionsUsed)}/{incidentMaxActions ?? mission?.maxActions ?? 4}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowObjective(false)}
                        className="p-0.5 rounded hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
                        aria-label="Close Objective"
                        title="Close the objective card."
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <p className="text-xs text-slate-200 leading-relaxed font-medium">
                      {mission?.mode === 'INCIDENT'
                        ? (mission?.symptomTitle || mission?.objective)
                        : mission?.mode === 'SANDBOX_SCENARIO'
                        ? `${mission?.objective || ''} — Service goals (SLO): ${Math.round(((mission?.slos?.availability) ?? 0.98) * 100)}% availability, under ${mission?.slos?.p99Ms ?? 360} milliseconds for slowest 1% of requests (p99 latency), $${(mission?.budget ?? 3800).toLocaleString()} budget.`
                        : mission?.objective}
                    </p>

                    {lastChangeDelta && (
                      <div
                        key={lastChangeDelta.ts}
                        data-change-delta="true"
                        className={`px-2.5 py-1 rounded-md border font-mono text-[11px] font-semibold ${
                          lastChangeDelta.improved
                            ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#1A212D] border-[#39465A] text-amber-300'
                        }`}
                      >
                        {lastChangeDelta.label}: {lastChangeDelta.summary}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {mission?.mode === 'INCIDENT' && onOpenIncidentConsole && (
                        <button
                          type="button"
                          onClick={onOpenIncidentConsole}
                          className="px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border border-[#39465A] bg-[#1A212D] hover:bg-[#242D3B] text-slate-100"
                        >
                          <HelpCircle className="w-3 h-3" />
                          <span>Why?</span>
                        </button>
                      )}

                      {mission?.mode === 'SANDBOX_SCENARIO' ? (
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
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                            showHints
                              ? 'bg-amber-600 border-amber-500 text-white'
                              : 'bg-amber-950/50 border-amber-500/40 text-amber-300 hover:bg-amber-900/50'
                          }`}
                        >
                          <HelpCircle className="w-3 h-3" />
                          <span>
                            {scenarioRevealedHintsCount > 0
                              ? `Hints (${scenarioRevealedHintsCount})`
                              : `Hint (-${mission?.hintCost ?? 1} ★)`}
                          </span>
                        </button>
                      ) : mission?.guidance?.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowHints(v => !v)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                            showHints
                              ? 'bg-amber-600 border-amber-500 text-white'
                              : 'bg-amber-950/50 border-amber-500/40 text-amber-300 hover:bg-amber-900/50'
                          }`}
                        >
                          <HelpCircle className="w-3 h-3" />
                          <span>Hints</span>
                        </button>
                      )}

                      {isDegradedNow && onOpenObservability && (
                        <button
                          type="button"
                          onClick={() => onOpenObservability('logs')}
                          data-degraded-pill="true"
                          className="px-2.5 py-1 rounded-md bg-rose-950/70 hover:bg-rose-900/70 border border-rose-500/50 text-rose-200 text-[11px] font-semibold flex items-center gap-1"
                        >
                          <AlertTriangle className="w-3 h-3 text-rose-400" />
                          <span>Degraded · Inspect Logs</span>
                        </button>
                      )}
                    </div>

                    {mission?.mode === 'SANDBOX_SCENARIO' && Array.isArray(mission?.stages) && mission.stages.length > 0 && onSelectScenarioStage && (
                      <div
                        data-scenario-stages="true"
                        className="pt-2 border-t border-[#283140] flex flex-wrap items-center gap-1.5"
                      >
                        <span className="text-[10px] font-mono font-bold uppercase text-slate-400 mr-1">
                          Stage:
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
                              className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors flex items-center gap-1 ${
                                isActive
                                  ? 'bg-emerald-700 border-emerald-500 text-white'
                                  : 'bg-[#1A212D] border-[#283140] text-slate-300 hover:bg-[#242D3B]'
                              }`}
                            >
                              <span className="font-mono">{idx + 1}.</span>
                              <span>{shortLabel}</span>
                              <span className={`font-mono text-[10px] ${isActive ? 'text-emerald-100' : 'text-slate-400'}`}>
                                {Number(s.rps || 0).toLocaleString()}/s
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    </div>
                  )}
                </Presence>
              </>
            );
          })()}

          {mission?.mode === 'INCIDENT' && incidentReplayKeyframes.length > 0 && (
            <div
              data-incident-replay="true"
              className="px-3 py-2 rounded-xl bg-[#141922] border border-[#39465A] shadow-[var(--shadow-panel)] flex flex-wrap items-center gap-2.5"
            >
              {onToggleReplayPlay && (
                <button
                  type="button"
                  onClick={onToggleReplayPlay}
                  aria-label={isReplayPlaying ? 'Pause Replay' : 'Play Replay'}
                  className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] flex items-center gap-1 ${
                    isReplayPlaying
                      ? 'bg-amber-600 border-amber-500 text-white'
                      : 'bg-[#2563EB] border-[#3B82F6] text-white'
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
                        ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                        : 'bg-[#1A212D] border-[#283140] text-slate-300 hover:border-[#39465A]'
                    }`}
                  >
                    {kf.stepNum}. {kf.title}
                  </button>
                ))}
              </div>

              <span className="text-[11px] font-semibold text-slate-200" data-replay-caption="true">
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
            </div>
          )}

          {showHints && mission?.mode === 'SANDBOX_SCENARIO' && (
            <div data-scenario-hints="true" className="p-3.5 rounded-xl bg-[#1A212D] border border-[#39465A] shadow-[var(--shadow-panel)] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wide">
                  Paid Investigation Hints (-{mission?.hintCost ?? 1} ★ each)
                </span>
                <button
                  type="button"
                  onClick={() => setShowHints(false)}
                  className="text-slate-400 hover:text-slate-100"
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
                        <div key={i} className="flex items-start gap-2 text-xs text-slate-200">
                          <span className="w-4 h-4 rounded-full bg-amber-950 text-amber-300 border border-amber-500/40 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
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
                        className="px-2.5 py-1 rounded-lg bg-amber-950/70 hover:bg-amber-900/70 border border-amber-500/50 text-amber-300 text-[11px] font-bold"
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
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#39465A] shadow-[var(--shadow-panel)] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wide">
                  Step-by-Step Guide
                </span>
                <button
                  type="button"
                  onClick={() => setShowHints(false)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {mission.guidance.map((step, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-slate-200">
                    <span className="w-4 h-4 rounded-full bg-amber-950 text-amber-300 border border-amber-500/40 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span className="leading-snug">{step}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showAlerts && !onOpenObservability && activeAlerts.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-rose-500/60 shadow-[var(--shadow-panel)] space-y-2 max-w-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wide">
                  System Warnings
                </span>
                <button
                  type="button"
                  onClick={() => setShowAlerts(false)}
                  className="text-slate-400 hover:text-slate-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <ul className="space-y-1 text-xs text-rose-300">
                {activeAlerts.map((err, i) => (
                  <li key={i} className="flex items-start gap-1.5 leading-snug">
                    <ChevronRight className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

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
        className="hidden md:flex absolute bottom-3 left-3.5 z-20 items-center gap-2 px-3 py-1.5 rounded-xl bg-[#141922] border border-[#283140] shadow-[var(--shadow-btn)] text-[10px] font-mono text-slate-400"
      >
        <span className="font-bold text-[#2DD4BF]">Canvas:</span>
        <span>Wheel = Zoom · Drag / Space+Drag = Pan · Teaching model (not a benchmark)</span>
      </div>

      {/* 5. Bottom-Right Cursor/Center Zoom & Fit Controls */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onMouseDownCapture={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="absolute bottom-3 right-3.5 z-20 flex items-center gap-1 p-1 rounded-xl bg-[#141922] border border-[#283140] shadow-[var(--shadow-btn)]"
      >
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(zoomRef.current * 0.85, containerSize.width / 2, containerSize.height / 2)
          }
          className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-300"
          title="Zoom Out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(1, containerSize.width / 2, containerSize.height / 2)
          }
          className="px-1.5 text-[10px] font-mono font-semibold text-slate-200 min-w-[42px] text-center hover:text-[#60A5FA]"
          title="Reset to 100%"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() =>
            zoomAtPoint(zoomRef.current * 1.18, containerSize.width / 2, containerSize.height / 2)
          }
          className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-300"
          title="Zoom In"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <div className="w-[1px] h-4 bg-[#283140] mx-0.5" />
        <button
          type="button"
          onClick={fitToView}
          className="px-2 py-1 rounded-lg hover:bg-[#242D3B] text-[10px] font-mono font-bold text-[#2DD4BF] flex items-center gap-1"
          title="Fit Diagram to Screen"
        >
          <Maximize2 className="w-3 h-3" />
          <span>Fit</span>
        </button>
      </div>
    </div>
  );
}
