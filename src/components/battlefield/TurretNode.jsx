import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Unplug,
  Trash2,
  ChevronUp,
  ChevronDown,
  Plus,
  Minus,
  Sliders
} from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { getComponentMeta, STAGE_MAP } from '../../constants/architectureSymbols';
import { getNodeCapacity } from '../../engine/simulation';
import { MOTION_DURATIONS } from '../../constants/motionTokens';
import {
  formatCompactCapValue,
  getCoreCountForTier,
  getLitCoreCount,
  computeQueueBlockFill,
  interpolateCapacityValues,
  computeCapacityDeltaLabel
} from './cardVisuals';
import { ComponentIcon, TierStrengthBars } from '../shared/VisualSymbols';
import { NodePortHandles } from './NodePortHandles';
import { Presence } from '../shared/Presence';
import { getPresetDurations } from '../../constants/motion';

export function TurretNode({
  node,
  isSelected,
  isSpacePanning,
  isDragging = false,
  isJustDropped = false,
  isDimmedByAlert = false,
  isWireEndpointHighlight = false,
  forceShowHoverTooltip = false,
  isEntering = false,
  isExiting = false,
  animationMode = 'full',
  tierUpgradeDeltaPreview = null,
  flipQuickBar = false,
  zoom = 1,
  groupCount = 1,
  groupIndex = 1,
  onSelect,
  onDoubleClick,
  onOpenBehaviorTab = null,
  status,
  onDragStart,
  onStartWire,
  onCompleteWire,
  isWiring,
  isWireSource,
  nearPort = null,
  onUpgradeTier,
  onDowngradeTier,
  onUpdateCount,
  onDeleteNode
}) {
  const [isCardHovered, setIsCardHovered] = useState(false);
  const [isCardFocused, setIsCardFocused] = useState(false);
  const [portsVisible, setPortsVisible] = useState(() => !isEntering || animationMode === 'off');

  useEffect(() => {
    if (!isEntering || animationMode === 'off') {
      setPortsVisible(true);
      return undefined;
    }
    setPortsVisible(false);
    const { enterMs } = getPresetDurations('card', animationMode);
    const timer = setTimeout(() => setPortsVisible(true), enterMs);
    return () => clearTimeout(timer);
  }, [isEntering, animationMode]);

  const showDetails = Boolean(isSelected || zoom >= 1.15);
  const showHoverSummary = Boolean(!isDragging && !isWiring && !isExiting && (forceShowHoverTooltip || isCardHovered || isCardFocused));
  const reg = WEAPON_REGISTRY[node.type];
  if (!reg) return null;

  const meta = getComponentMeta(node.type);
  const stage = STAGE_MAP[meta.stage];
  const currentTier = node.tier || 1;
  const maxTier = reg.tiers.length;
  const tierData = reg.tiers[currentTier - 1] || reg.tiers[0];
  const count = node.count || 1;

  const loadRatio = status ? status.loadRatio : 0;
  const isOverloaded = status ? status.isOverloaded : false;
  const isDead = status ? status.isDead : false;
  const isUnconnected = status ? status.isUnconnected : false;
  const hasWire = status ? Boolean(status.hasWire) : false;
  const isStateful = node.stateful !== undefined ? node.stateful : reg.stateType === 'STATEFUL';
  const errorRate = status?.errorRate ?? 0;
  const isFailing = isDead || (!isUnconnected && errorRate >= 0.45);
  const consistencyMode = node.consistencyMode || 'STRONG';

  const nodeCap = getNodeCapacity(node.type, currentTier, count, { consistencyMode });
  const prevTierRef = useRef(currentTier);
  const wasDegradedRef = useRef(isOverloaded || isFailing);

  const [displayCap, setDisplayCap] = useState(nodeCap);
  const [tierDeltaLabel, setTierDeltaLabel] = useState(tierUpgradeDeltaPreview || '');
  const [isTierUpActive, setIsTierUpActive] = useState(Boolean(tierUpgradeDeltaPreview));
  const [isRecovering, setIsRecovering] = useState(false);

  useEffect(() => {
    const prevTier = prevTierRef.current;
    prevTierRef.current = currentTier;

    if (currentTier <= prevTier) {
      setDisplayCap(nodeCap);
      return undefined;
    }

    const prevCap = getNodeCapacity(node.type, prevTier, count, { consistencyMode });
    const deltaText = computeCapacityDeltaLabel(node.type, prevTier, currentTier, count, consistencyMode);
    setTierDeltaLabel(deltaText);
    setIsTierUpActive(true);

    const clearTimer = setTimeout(() => {
      setIsTierUpActive(false);
    }, MOTION_DURATIONS.long);

    if (animationMode === 'off' || typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setDisplayCap(nodeCap);
      return () => clearTimeout(clearTimer);
    }

    const startMs = performance.now();
    const countDur = Math.min(380, MOTION_DURATIONS.long);
    let rafId = null;

    const tickCount = nowMs => {
      const elapsed = nowMs - startMs;
      const p = Math.min(1, elapsed / countDur);
      const easedP = 1 - Math.pow(1 - p, 2);
      setDisplayCap(interpolateCapacityValues(prevCap, nodeCap, easedP));
      if (p < 1) {
        rafId = window.requestAnimationFrame(tickCount);
      }
    };
    rafId = window.requestAnimationFrame(tickCount);

    return () => {
      clearTimeout(clearTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [currentTier, node.type, count, consistencyMode, animationMode]);

  useEffect(() => {
    const currentlyDegraded = isOverloaded || isFailing;
    const wasDegraded = wasDegradedRef.current;
    wasDegradedRef.current = currentlyDegraded;
    if (wasDegraded && !currentlyDegraded && !isUnconnected) {
      setIsRecovering(true);
      const timer = setTimeout(() => setIsRecovering(false), MOTION_DURATIONS.short);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isOverloaded, isFailing, isUnconnected]);

  const loadPct = Math.round(loadRatio * 100);
  const statusDot = isUnconnected
    ? 'bg-amber-400'
    : isOverloaded
    ? 'bg-rose-400'
    : loadRatio > 0.78
    ? 'bg-amber-400'
    : 'bg-emerald-400';

  const statusText = isUnconnected
    ? (hasWire ? 'Off Route 0%' : 'Not Wired')
    : isOverloaded
    ? `Overload ${loadPct}%`
    : loadRatio > 0.78
    ? `Busy ${loadPct}%`
    : `Healthy ${loadPct}%`;

  const statusTextClass = isUnconnected
    ? 'text-amber-300'
    : isOverloaded
    ? 'text-rose-300'
    : loadRatio > 0.78
    ? 'text-amber-300'
    : 'text-emerald-300';

  const barColor = isUnconnected
    ? 'bg-amber-400'
    : isOverloaded
    ? 'bg-rose-500'
    : loadRatio > 0.78
    ? 'bg-amber-400'
    : 'bg-emerald-400';

  const formatCompactCap = formatCompactCapValue;
  const activeCap = isTierUpActive ? displayCap : nodeCap;
  const totalRps = tierData.writeRps
    ? `${formatCompactCap(activeCap.readRps)} reads · ${formatCompactCap(activeCap.writeRps)} writes`
    : tierData.ramGb
    ? `${formatCompactCap(activeCap.rps)}/second · ${tierData.ramGb} gigabytes`
    : activeCap.rps
    ? `${formatCompactCap(activeCap.rps)}/second`
    : '';

  const showQuickBarBelow = flipQuickBar;
  const canAcceptWire = isWiring && !isWireSource;

  const cardShadow = isDragging
    ? 'var(--shadow-card-drag)'
    : isSelected
    ? `0 4px 0 ${meta.shadowColor}, 0 8px 20px rgba(3, 6, 12, 0.52)`
    : isUnconnected
    ? '0 3px 0 #78350F'
    : isOverloaded
    ? '0 3px 0 #881337'
    : `0 3px 0 ${meta.shadowColor}, 0 6px 14px rgba(3, 6, 12, 0.42)`;

  const cardBackground = isOverloaded
    ? 'linear-gradient(180deg, #28141A 0%, #1B0F14 100%)'
    : isUnconnected
    ? 'linear-gradient(180deg, #241D12 0%, #18140E 100%)'
    : 'var(--surface-gradient-card)';

  const cardStyleClass = isSelected
    ? 'border-2 z-20'
    : isUnconnected
    ? 'border-2 border-dashed border-amber-500/80'
    : isOverloaded
    ? 'bg-hazard-stripes border-2 border-rose-500/85'
    : 'border-2 border-[#334054] hover:border-[#4A5B75]';

  return (
    <div
      data-node-id={node.id}
      data-group-id={node.groupId || node.id}
      data-category={meta.category}
      data-tier-level={currentTier}
      data-wire-endpoint-highlight={isWireEndpointHighlight ? 'true' : 'false'}
      tabIndex={0}
      aria-label={`${meta.shortName} Tier ${currentTier}, ${statusText}`}
      onMouseEnter={() => setIsCardHovered(true)}
      onMouseLeave={() => setIsCardHovered(false)}
      onFocus={(e) => {
        if (e.target === e.currentTarget) setIsCardFocused(true);
      }}
      onBlur={() => setIsCardFocused(false)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect && onSelect(e);
        }
      }}
      onClick={(e) => {
        if (isSpacePanning) return;
        onSelect(e);
      }}
      onDoubleClick={(e) => {
        if (isSpacePanning) return;
        onDoubleClick(e);
      }}
      onMouseDown={(e) => {
        if (isSpacePanning || e.button === 1) return;
        onDragStart(e);
      }}
      onMouseUp={(e) => {
        if (canAcceptWire) {
          e.stopPropagation();
          onCompleteWire(node.id);
        }
      }}
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
        width: '192px',
        height: '116px',
        background: cardBackground,
        boxShadow: cardShadow,
        opacity: isDead ? 0.45 : isDimmedByAlert ? 0.48 : isFailing ? 0.65 : 1,
        borderTopColor: isSelected ? meta.accent : undefined,
        borderRightColor: isSelected ? meta.accent : undefined,
        borderBottomColor: isSelected ? meta.accent : undefined,
        borderLeftColor: isSelected
          ? meta.accent
          : !isOverloaded && !isUnconnected
          ? meta.accent
          : undefined
      }}
      data-recovering={isRecovering ? 'true' : 'false'}
      data-failing={isFailing ? 'true' : 'false'}
      data-alert-dimmed={isDimmedByAlert ? 'true' : 'false'}
      data-card-exiting={isExiting ? 'true' : 'false'}
      // IMPORTANT: Never use transition-all on positionable nodes; animating left/top causes wire lag during drag!
      className={`absolute rounded-xl select-none p-2.5 flex flex-col justify-between ${
        isExiting
          ? 'anim-card-exit z-10'
          : isEntering
          ? 'anim-card-enter card-interactive z-20'
          : isDragging
          ? 'card-dragging z-40'
          : isJustDropped || isRecovering
          ? 'card-settle z-20'
          : 'card-interactive z-10'
      } ${
        isWiring && canAcceptWire
          ? 'cursor-pointer hover:ring-2 hover:ring-emerald-400'
          : isSelected
          ? 'ring-2 ring-slate-200/75'
          : isWireEndpointHighlight
          ? 'ring-2 ring-slate-200/70'
          : isSpacePanning
          ? 'cursor-grab'
          : 'cursor-grab active:cursor-grabbing'
      } ${cardStyleClass} ${
        currentTier === 3 ? 'border-l-[5px] border-[2px]' : 'border-l-[4px]'
      } ${isDead ? 'grayscale border-dashed border-rose-500' : ''}`}
    >
      {/* Part 3 Hover Summary Tooltip (Health, Load %, Requests/s) */}
      {showHoverSummary && (
        <div
          data-card-hover-tooltip="true"
          className={`anim-popover pointer-events-none absolute left-1/2 -translate-x-1/2 ${
            isSelected && !showQuickBarBelow ? '-bottom-9' : '-top-9'
          } px-2.5 py-1 rounded-lg bg-[#0D1117] border border-[#39465A] shadow-[var(--shadow-btn)] font-mono text-[10px] text-slate-200 whitespace-nowrap z-40 flex items-center gap-2 tabular-nums`}
        >
          <span className={statusTextClass}>{statusText}</span>
          <span className="text-slate-600">·</span>
          <span>Load {loadPct}%</span>
          <span className="text-slate-600">·</span>
          <span>{Math.round(status?.incomingRps || 0).toLocaleString()} requests/second</span>
        </div>
      )}
      {/* Overload subtle slow shimmer (no flash; paused cleanly in Calm/Off via ambient-motion) */}
      {isOverloaded && !isDead && !isUnconnected && animationMode !== 'off' && (
        <div
          aria-hidden="true"
          data-overload-shimmer="true"
          className="absolute inset-0 rounded-[10px] overflow-hidden pointer-events-none z-0"
        >
          <div
            className="w-1/2 h-full card-overload-shimmer ambient-motion"
            style={{ background: 'linear-gradient(90deg, transparent, rgba(251, 113, 133, 0.25), transparent)' }}
          />
        </div>
      )}

      {/* Tier Upgrade: Category Ring & Floating +Capacity within long token (400ms) */}
      {isTierUpActive && animationMode !== 'off' && (
        <>
          <div
            aria-hidden="true"
            data-tier-up-ring="true"
            style={{ borderColor: meta.accent }}
            className="absolute -inset-1 rounded-[14px] border-2 pointer-events-none z-30 tier-up-ring"
          />
          {tierDeltaLabel && (
            <div
              data-tier-up-float="true"
              style={{ color: meta.accent, backgroundColor: '#10141B', borderColor: meta.accent }}
              className="absolute -top-3 right-2 px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-extrabold pointer-events-none z-30 tier-up-float"
            >
              {tierDeltaLabel}
            </div>
          )}
        </>
      )}
      {currentTier >= 2 && (
        <div
          aria-hidden="true"
          style={{
            background:
              currentTier === 3
                ? `linear-gradient(90deg, ${meta.iconBg}, transparent)`
                : `linear-gradient(90deg, ${meta.iconBg}, transparent 75%)`
          }}
          className="absolute inset-x-0 top-0 h-2 rounded-t-[10px] pointer-events-none"
        />
      )}

      {/* Tactile Floating Quick-Action Bar */}
      {/* Compact Layer 2 Floating Micro Toolbar: Tier, Behavior, Delete (fade+rise Presence) */}
      <Presence show={isSelected && !isExiting} preset="toolbar" animationMode={animationMode}>
        {({ style: tbStyle, phase: tbPhase }) => (
          <div
            data-testid="card-floating-toolbar"
            data-presence-state={tbPhase}
            style={tbStyle}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute ${
              showQuickBarBelow ? '-bottom-11' : '-top-11'
            } left-1/2 bg-[#1A212D] border border-[#39465A] shadow-[var(--shadow-panel)] rounded-lg px-1.5 py-1 flex items-center gap-1 z-30 whitespace-nowrap`}
          >
            <button
              type="button"
              disabled={currentTier <= 1}
              onClick={() => onDowngradeTier && onDowngradeTier(node.id)}
              title="Decrease Tier"
              aria-label="Decrease Tier"
              className="px-1.5 py-0.5 rounded bg-[#242D3B] hover:bg-[#2F3A4C] disabled:opacity-30 text-[10px] font-mono font-bold text-slate-100 flex items-center"
            >
              <ChevronDown className="w-3 h-3" />
            </button>
            <span className="text-[10px] font-mono font-bold text-slate-100 px-1 tabular-nums">
              T{currentTier}
            </span>
            <button
              type="button"
              disabled={currentTier >= maxTier}
              onClick={() => onUpgradeTier && onUpgradeTier(node.id)}
              title="Increase Tier"
              aria-label="Increase Tier"
              className="px-1.5 py-0.5 rounded bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-30 text-[10px] font-mono font-bold text-white flex items-center"
            >
              <ChevronUp className="w-3 h-3" />
            </button>

            <div className="w-[1px] h-3.5 bg-[#283140] mx-0.5" />

            <button
              type="button"
              data-testid="card-toolbar-behavior"
              onClick={() => {
                if (onOpenBehaviorTab) onOpenBehaviorTab(node.id);
                else if (onDoubleClick) onDoubleClick();
              }}
              title="Open Behavior settings"
              className="px-2 py-0.5 rounded bg-[#242D3B] hover:bg-[#2F3A4C] text-slate-100 text-[10px] font-semibold flex items-center gap-1"
            >
              <Sliders className="w-3 h-3 text-slate-300" />
              <span>Behavior</span>
            </button>

            <button
              type="button"
              data-testid="card-toolbar-delete"
              onClick={() => onDeleteNode && onDeleteNode(node.id)}
              title="Delete Card (Del)"
              aria-label="Delete Card"
              className="p-1 rounded bg-rose-950/70 hover:bg-rose-700 text-rose-300 hover:text-white transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </Presence>

      {/* 4-sided Bidirectional Port Handles (appear after card settles) */}
      <NodePortHandles
        nodeId={node.id}
        isSpacePanning={isSpacePanning}
        canAcceptWire={canAcceptWire}
        nearPort={nearPort}
        accentColor={meta.accent}
        visible={portsVisible}
        onStartWire={onStartWire}
        onCompleteWire={onCompleteWire}
      />

      {/* Top Row: Name + Tier (Minimal on Rest Card, Rich on Semantic Zoom / Select) */}
      <div className="flex items-start justify-between gap-2 relative z-[1]" data-detail-level={showDetails ? 'detailed' : 'summary'}>
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${
              currentTier === 3
                ? `ring-1 ${!isUnconnected && loadRatio > 0 ? 'animate-tier-ultra' : ''}`
                : currentTier === 2
                  ? `${!isUnconnected && loadRatio > 0 ? 'animate-tier-pro' : ''}`
                  : ''
            }`}
            style={{
              backgroundColor: meta.iconBg,
              borderColor: currentTier >= 2 ? meta.accent : meta.iconBorder
            }}
          >
            <ComponentIcon iconName={reg.icon} color={meta.accent} className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-slate-100 leading-tight line-clamp-2" title={meta.shortName}>
              {meta.shortName}
            </div>
            {showDetails ? (
              <div className="text-[10px] text-slate-400 truncate mt-0.5">
                {meta.tierNames[currentTier - 1] || tierData.name}
              </div>
            ) : (
              <div data-cap-readout="true" className="text-[9.5px] font-mono text-slate-300 font-semibold leading-tight mt-0.5 tabular-nums">
                {totalRps}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <div className="flex items-center gap-1">
            <span
              data-card-tier-badge="true"
              style={{
                backgroundColor: currentTier === 3 ? meta.accent : meta.iconBg,
                borderColor: currentTier === 3 ? meta.accent : meta.iconBorder,
                color: currentTier === 3 ? '#0D1117' : meta.accent
              }}
              className="px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold leading-none tabular-nums"
            >
              T{currentTier}
            </span>
            {showDetails && groupCount > 1 && (
              <span
                data-instance-badge="true"
                className="px-1 py-0.5 rounded border border-[#39465A] bg-[#10141B] font-mono text-[8.5px] font-bold text-slate-200 leading-none"
              >
                #{groupIndex} ({groupCount}x)
              </span>
            )}
          </div>
          {showDetails && (
            <TierStrengthBars tier={currentTier} maxTier={maxTier} activeColor={meta.accent} />
          )}
        </div>
      </div>

      {!showDetails ? (
        /* Layer 1 Summary Card Footer: One Health Bar ONLY */
        <div className="pt-1.5 border-t border-[#283140] relative z-[1]">
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className={`font-semibold flex items-center gap-1.5 truncate transition-health ${statusTextClass}`}>
              {isUnconnected ? (
                <>
                  <Unplug className="w-3 h-3 shrink-0" />
                  <span className="truncate">{statusText}</span>
                </>
              ) : (
                <>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-health ${statusDot}`} />
                  <span className="truncate">{statusText}</span>
                </>
              )}
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#10141B] border border-[#283140] rounded-full overflow-hidden">
            <div
              className={`w-full h-full rounded-full scale-bar-fill ${barColor}`}
              style={{
                transform: `scaleX(${isUnconnected ? 1 : Math.max(0, Math.min(1, loadPct / 100))})`
              }}
            />
          </div>
        </div>
      ) : node.type === 'DATABASE' || node.type === 'SHARD_DB' ? (
        <div className="flex items-stretch justify-between gap-2 pt-1 border-t border-[#283140] flex-1 min-h-0">
          <div className="flex flex-col justify-between min-w-0 flex-1 py-0.5">
            <div data-cap-readout="true" className="text-[10px] font-mono text-slate-200 font-bold truncate">{totalRps}</div>
            <div className="flex items-center gap-1">
              {node.consistencyMode === 'EVENTUAL' ? (
                <span className="px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-500/40 text-[9px] font-bold">
                  Eventual
                </span>
              ) : (
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${meta.badgeClass}`}>
                  {meta.categoryLabel}
                </span>
              )}
            </div>
            <span className={`text-[10px] font-bold flex items-center gap-1 truncate transition-health ${statusTextClass}`}>
              {isUnconnected ? (
                <>
                  <Unplug className="w-3 h-3 shrink-0" />
                  <span className="truncate">{statusText}</span>
                </>
              ) : (
                <>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 transition-health ${statusDot}`} />
                  <span className="truncate">{statusText}</span>
                </>
              )}
            </span>
          </div>

          <div className="shrink-0 flex items-center justify-center">
            {(() => {
              const tankFillMax = 38;
              const rawFill = isUnconnected ? 0 : Math.min(1, loadRatio);
              const fillH = isUnconnected ? 0 : Math.max(4, Math.round(rawFill * tankFillMax));
              const isOverflow = !isUnconnected && loadRatio > 1.0;
              const liquidColor = isOverflow
                ? 'var(--status-danger)'
                : loadRatio > 0.78
                  ? 'var(--status-warn)'
                  : meta.accent;
              return (
                <svg
                  width="64"
                  height="54"
                  viewBox="0 0 64 54"
                  data-db-tank="true"
                  data-db-overflow={isOverflow ? 'true' : 'false'}
                  data-db-fill-pct={Math.round(rawFill * 100)}
                  aria-label="Database Tank"
                >
                  {/* Tank cylinder */}
                  <rect
                    x="10"
                    y="8"
                    width="44"
                    height="42"
                    rx="6"
                    fill="#10141B"
                    stroke={isOverflow ? '#FB7185' : '#475569'}
                    strokeWidth="1.8"
                  />
                  {/* Liquid fill strictly scaled via transform scaleY */}
                  {rawFill > 0 && (
                    <rect
                      x="12"
                      y="10"
                      width="40"
                      height="38"
                      rx="4"
                      fill={liquidColor}
                      opacity="0.92"
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'center bottom',
                        transform: `scaleY(${Math.max(0.08, rawFill).toFixed(3)})`,
                        transition: 'transform var(--motion-medium) var(--ease-productive), fill var(--motion-medium) var(--ease-productive)'
                      }}
                    />
                  )}
                  {/* Top wave & rim */}
                  <ellipse cx="32" cy="8" rx="22" ry="3.2" fill={isOverflow ? '#FB7185' : '#1E2633'} stroke={isOverflow ? '#FB7185' : '#475569'} strokeWidth="1.5" />
                  {/* Gauge markings */}
                  <line x1="13" y1="29" x2="21" y2="29" stroke="#64748B" strokeWidth="1" strokeDasharray="2 2" />
                  <line x1="43" y1="16" x2="51" y2="16" stroke={isOverflow ? '#FFF1F2' : '#94A3B8'} strokeWidth="1" />
                  {/* Overflow streams & droplets */}
                  {isOverflow && (
                    <>
                      <path d="M 10 9 Q 4 12 4 24" fill="none" stroke="#FB7185" strokeWidth="3" strokeLinecap="round" />
                      <path d="M 54 9 Q 60 12 60 26" fill="none" stroke="#FB7185" strokeWidth="3" strokeLinecap="round" />
                      <circle cx="4" cy="31" r="2.4" fill="#FB7185" />
                      <circle cx="5" cy="40" r="2.0" fill="#FB7185" />
                      <circle cx="60" cy="33" r="2.4" fill="#FB7185" />
                      <circle cx="59" cy="42" r="2.0" fill="#FB7185" />
                    </>
                  )}
                </svg>
              );
            })()}
          </div>
        </div>
      ) : (
        <>
          {/* Middle Row: Capacity + Core / Rotor / State Indicators */}
          <div className="flex items-center justify-between gap-1 text-[10px] font-mono relative z-[1]">
            <span data-cap-readout="true" className="text-slate-200 font-bold truncate">{totalRps}</span>
            <div className="flex items-center gap-1">
              {(node.type === 'SERVER' || node.type === 'LAMBDA' || node.type === 'WORKER') && (() => {
                const totalCores = getCoreCountForTier(currentTier);
                const litCores = isUnconnected ? 0 : getLitCoreCount(loadRatio, totalCores);
                const activeColor = isOverloaded ? '#FB7185' : meta.accent;
                return (
                  <div
                    data-server-cores="true"
                    data-total-cores={totalCores}
                    data-lit-cores={litCores}
                    className="flex items-center gap-[2px] px-1 py-0.5 rounded bg-[#10141B] border border-[#283140]"
                    title={`${litCores}/${totalCores} compute cores active`}
                  >
                    {Array.from({ length: totalCores }).map((_, idx) => {
                      const lit = idx < litCores;
                      return (
                        <span
                          key={idx}
                          style={{
                            backgroundColor: lit ? activeColor : '#334155',
                            opacity: lit ? 1 : 0.25,
                            transition: 'opacity var(--motion-short) var(--ease-productive)'
                          }}
                          className="w-1.5 h-2.5 rounded-[1px]"
                        />
                      );
                    })}
                  </div>
                );
              })()}
              {(node.type === 'LOAD_BALANCER' || node.type === 'API_GATEWAY' || node.type === 'REVERSE_PROXY') && (() => {
                const blades = currentTier + 1;
                const spinning = !isUnconnected && loadRatio > 0 && animationMode === 'full';
                return (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    data-lb-rotor="true"
                    data-rotor-spinning={spinning ? 'true' : 'false'}
                    data-rotor-blades={blades}
                    className={`shrink-0 ${spinning ? 'animate-lb-rotor ambient-motion' : ''}`}
                    aria-label="Load Balancer Distributor"
                  >
                    <circle cx="9" cy="9" r="7" fill="#10141B" stroke={meta.accent} strokeWidth="1.2" opacity="0.85" />
                    {Array.from({ length: blades }).map((_, idx) => {
                      const deg = (idx * 360) / blades;
                      return (
                        <line
                          key={idx}
                          x1="9"
                          y1="9"
                          x2="9"
                          y2="3"
                          stroke={isOverloaded ? '#FB7185' : meta.accent}
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          transform={`rotate(${deg} 9 9)`}
                        />
                      );
                    })}
                    <circle cx="9" cy="9" r="2" fill={meta.accent} />
                  </svg>
                );
              })()}
              {(node.circuitBreaker || status?.circuitBreakerEnabled) && (
                <span
                  data-breaker-switch={status?.circuitBreakerState || 'CLOSED'}
                  title={`Breaker Switch: ${status?.circuitBreakerState || 'CLOSED'}`}
                  className={`px-1 py-0.5 rounded border inline-flex items-center gap-1 text-[9px] font-bold ${
                    status?.circuitBreakerState === 'OPEN'
                      ? 'bg-amber-950/60 border-amber-500 text-amber-300'
                      : status?.circuitBreakerState === 'HALF_OPEN'
                        ? 'bg-yellow-950/60 border-yellow-500 text-yellow-300'
                        : 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300'
                  }`}
                >
                  <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                    <circle cx="2.5" cy="7.5" r="1.6" fill="currentColor" />
                    <circle cx="13.5" cy="7.5" r="1.6" fill="currentColor" />
                    <line
                      x1="2.5"
                      y1="7.5"
                      x2="13.5"
                      y2="7.5"
                      stroke={
                        status?.circuitBreakerState === 'OPEN'
                          ? '#FBBF24'
                          : status?.circuitBreakerState === 'HALF_OPEN'
                            ? '#FACC15'
                            : '#34D399'
                      }
                      strokeWidth="2"
                      strokeLinecap="round"
                      style={{
                        transformOrigin: '2.5px 7.5px',
                        transform:
                          status?.circuitBreakerState === 'OPEN'
                            ? 'rotate(-36deg)'
                            : status?.circuitBreakerState === 'HALF_OPEN'
                              ? 'rotate(-18deg)'
                              : 'rotate(0deg)',
                        transition:
                          animationMode === 'off'
                            ? 'none'
                            : 'transform var(--motion-short) var(--ease-productive), stroke var(--motion-short) var(--ease-productive)'
                      }}
                    />
                  </svg>
                  <span>{status?.circuitBreakerState === 'OPEN' ? 'Open' : status?.circuitBreakerState === 'HALF_OPEN' ? 'Testing' : 'Closed'}</span>
                </span>
              )}
              {(status?.shedRps || 0) > 0 && (
                <span
                  data-shed-active="true"
                  className="px-1 py-0.5 rounded bg-rose-950/70 border border-rose-500/60 text-rose-300 text-[9px] font-bold"
                  title="Shedding excess requests at entry"
                >
                  ↩Shed
                </span>
              )}
              {node.type === 'SERVER' && isStateful && (
                <span className="px-1.5 py-0.5 rounded bg-amber-950/70 text-amber-300 border border-amber-500/50 text-[9px] font-bold">
                  Sticky
                </span>
              )}
              {!(node.circuitBreaker || status?.circuitBreakerEnabled) && !(status?.shedRps > 0) && (
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${meta.badgeClass}`}>
                  {meta.categoryLabel}
                </span>
              )}
            </div>
          </div>

          {/* Bottom Row: Visual Pool Slots (Server) or Load Bar */}
          <div className="pt-1 border-t border-[#283140]">
            <div className="flex items-center justify-between text-[10px] mb-1">
              <span className={`font-bold flex items-center gap-1.5 transition-health ${statusTextClass}`}>
                {isUnconnected ? (
                  <>
                    <Unplug className="w-3 h-3" />
                    <span>{statusText}</span>
                  </>
                ) : (
                  <>
                    <span className={`w-1.5 h-1.5 rounded-full transition-health ${statusDot}`} />
                    <span>{statusText}</span>
                  </>
                )}
              </span>
              {node.type === 'MESSAGE_QUEUE' &&
                status?.queueBacklog !== undefined &&
                status?.bufferCapacity > 0 && (
                  <span style={{ color: meta.accent }} className="font-mono text-[9px] font-bold">
                    {formatCompactCap(status.queueBacklog)}/{formatCompactCap(status.bufferCapacity)}
                  </span>
                )}
              {(node.type === 'SERVER' || node.type === 'LAMBDA') && status?.maxConnections > 0 && (
                <span className="font-mono text-[9px] font-bold text-slate-400">
                  {status.inFlightConnections ?? 0}/{status.maxConnections}
                </span>
              )}
              {(node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') && !isUnconnected && (
                <span
                  data-cache-hit-badge="true"
                  className={`font-mono text-[9px] font-bold ${
                    (status?.cacheEvictionsRps || 0) >= 150 || (status?.cacheHitRate || 0) < 0.4
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {Math.round((status?.cacheHitRate || 0) * 100)}% hit rate
                  {(status?.cacheEvictionsRps || 0) >= 150 ? ' · evicting' : ''}
                </span>
              )}
            </div>

            {(node.type === 'SERVER' || node.type === 'LAMBDA') && !isUnconnected && (status?.maxConnections > 0 || nodeCap.maxConnections > 0) ? (
              (() => {
                const poolRatio = status?.connectionPoolLoad ?? Math.min(1, loadRatio);
                const filledCount = Math.min(10, Math.max(0, Math.round(poolRatio * 10)));
                const isFull = poolRatio >= 1.0;
                return (
                  <div
                    data-pool-slots="true"
                    data-filled-slots={filledCount}
                    data-pool-full={isFull ? 'true' : 'false'}
                    className="flex items-center gap-0.5 w-full h-2"
                    title={`Connection Slots: ${status?.inFlightConnections ?? 0}/${status?.maxConnections ?? nodeCap.maxConnections}`}
                  >
                    {Array.from({ length: 10 }).map((_, idx) => {
                      const active = idx < filledCount;
                      const slotColor = !active
                        ? 'bg-[#10141B] border-[#283140]'
                        : isFull
                          ? 'bg-rose-500 border-rose-400'
                          : poolRatio >= 0.75
                            ? 'bg-amber-400 border-amber-300'
                            : 'bg-emerald-400 border-emerald-300';
                      return (
                        <span
                          key={idx}
                          className={`h-full flex-1 rounded-[2px] border transition-health ${slotColor}`}
                        />
                      );
                    })}
                  </div>
                );
              })()
            ) : node.type === 'MESSAGE_QUEUE' ? (
              (() => {
                const totalBlocks = 6;
                const filledBlocks = isUnconnected
                  ? 0
                  : computeQueueBlockFill(
                      status?.queueBacklog ?? 0,
                      status?.bufferCapacity ?? nodeCap.bufferCapacity ?? 0,
                      loadRatio,
                      totalBlocks
                    );
                return (
                  <div
                    data-queue-blocks="true"
                    data-queue-filled={filledBlocks}
                    className="flex items-center gap-1 w-full h-2"
                    title="Queued message blocks"
                  >
                    {Array.from({ length: totalBlocks }).map((_, idx) => {
                      const active = idx < filledBlocks;
                      return (
                        <span
                          key={idx}
                          style={{
                            backgroundColor: active
                              ? isOverloaded
                                ? '#FB7185'
                                : meta.accent
                              : '#1E293B',
                            opacity: active ? 1 : 0.28,
                            transform: active ? 'scaleY(1)' : 'scaleY(0.65)',
                            transition:
                              'transform var(--motion-short) var(--ease-productive), opacity var(--motion-short) var(--ease-productive)'
                          }}
                          className="h-full flex-1 rounded-[2px]"
                        />
                      );
                    })}
                  </div>
                );
              })()
            ) : (node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') && !isUnconnected ? (
              (() => {
                const hitRatio = Math.max(0, Math.min(1, status?.cacheHitRate ?? 0));
                return (
                  <div
                    data-cache-meter="true"
                    data-cache-hit-pct={Math.round(hitRatio * 100)}
                    className="w-full h-1.5 bg-rose-500/45 border border-[#283140] rounded-full overflow-hidden"
                    title={`Hit ${Math.round(hitRatio * 100)}% vs Miss ${100 - Math.round(hitRatio * 100)}%`}
                  >
                    <div
                      className="w-full h-full rounded-full scale-bar-fill"
                      style={{
                        backgroundColor: hitRatio >= 0.6 ? '#34D399' : meta.accent,
                        transform: `scaleX(${hitRatio.toFixed(3)})`
                      }}
                    />
                  </div>
                );
              })()
            ) : (
              <div className="w-full h-1.5 bg-[#10141B] border border-[#283140] rounded-full overflow-hidden">
                <div
                  className={`w-full h-full rounded-full scale-bar-fill ${barColor}`}
                  style={{
                    transform: `scaleX(${isUnconnected ? 1 : Math.max(0, Math.min(1, loadPct / 100))})`
                  }}
                />
              </div>
            )}
          </div>
        </>
      )}

      {/* Overload Badge (immediate visibility, no bounce/stretch) */}
      {isOverloaded && !isDead && !isUnconnected && (
        <div
          className="absolute -top-2 -right-2 bg-rose-600 border-2 border-[#0D1117] text-white rounded-full p-0.5"
          title="Overloaded — Upgrade Size or Add Replicas"
        >
          <AlertCircle className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
}
