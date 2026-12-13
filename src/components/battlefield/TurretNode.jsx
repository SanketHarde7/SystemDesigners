import React from 'react';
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
import { ComponentIcon, TierStrengthBars } from '../shared/VisualSymbols';

export function TurretNode({
  node,
  isSelected,
  isSpacePanning,
  flipQuickBar = false,
  groupCount = 1,
  groupIndex = 1,
  onSelect,
  onDoubleClick,
  status,
  onDragStart,
  onStartWire,
  onCompleteWire,
  isWiring,
  isWireSource,
  onUpgradeTier,
  onDowngradeTier,
  onUpdateCount,
  onDeleteNode
}) {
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

  const loadPct = Math.round(loadRatio * 100);
  const statusDot = isUnconnected
    ? 'bg-amber-400'
    : isOverloaded
    ? 'bg-rose-400 animate-pulse'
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

  const formatCompactCap = v =>
    v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${v}`;
  const nodeCap = getNodeCapacity(node.type, currentTier, count, {
    consistencyMode: node.consistencyMode || 'STRONG'
  });
  const totalRps = tierData.writeRps
    ? `${formatCompactCap(nodeCap.readRps)} R · ${formatCompactCap(nodeCap.writeRps)} W`
    : nodeCap.rps
    ? `${formatCompactCap(nodeCap.rps)}/s`
    : '';

  const showQuickBarBelow = flipQuickBar;
  const canAcceptWire = isWiring && !isWireSource;

  const cardShadow = isSelected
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
        borderTopColor: isSelected ? meta.accent : undefined,
        borderRightColor: isSelected ? meta.accent : undefined,
        borderBottomColor: isSelected ? meta.accent : undefined,
        borderLeftColor: isSelected
          ? meta.accent
          : !isOverloaded && !isUnconnected
          ? meta.accent
          : undefined
      }}
      // IMPORTANT: Never use transition-all on positionable nodes; animating left/top causes wire lag during drag!
      className={`absolute rounded-xl select-none p-2.5 flex flex-col justify-between transition-colors transition-shadow z-10 ${
        isSpacePanning
          ? 'cursor-grab'
          : canAcceptWire
          ? 'cursor-pointer hover:ring-2 hover:ring-emerald-400'
          : 'cursor-grab active:cursor-grabbing'
      } ${cardStyleClass} ${
        currentTier === 3 ? 'border-l-[5px] border-[2px]' : 'border-l-[4px]'
      } ${isDead ? 'opacity-45 grayscale border-dashed border-rose-500' : ''}`}
    >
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
      {isSelected && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${
            showQuickBarBelow ? '-bottom-12' : '-top-12'
          } left-1/2 -translate-x-1/2 bg-[#1A212D] border-2 border-[#39465A] shadow-[0_4px_12px_rgba(3,6,12,0.55)] rounded-xl px-1.5 py-1 flex items-center gap-1 z-30 whitespace-nowrap`}
        >
          <button
            type="button"
            disabled={currentTier <= 1}
            onClick={() => onDowngradeTier && onDowngradeTier(node.id)}
            title="Smaller Size (Refund)"
            className="px-1.5 py-0.5 rounded-md bg-[#242D3B] hover:bg-[#2F3A4C] disabled:opacity-30 text-[10px] font-mono font-bold text-slate-100 flex items-center"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-mono font-bold text-slate-100 px-0.5">
            T{currentTier}
          </span>
          <button
            type="button"
            disabled={currentTier >= maxTier}
            onClick={() => onUpgradeTier && onUpgradeTier(node.id)}
            title="Upgrade Size Tier"
            className="px-1.5 py-0.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-30 text-[10px] font-mono font-bold text-white flex items-center"
          >
            <ChevronUp className="w-3 h-3" />
          </button>

          <div className="w-[1px] h-3.5 bg-[#39465A] mx-0.5" />

          <button
            type="button"
            disabled={groupCount <= 1}
            onClick={() => onUpdateCount && onUpdateCount(node.id, groupCount - 1)}
            title="Remove 1 sibling card"
            className="p-1 rounded-md bg-[#242D3B] hover:bg-[#2F3A4C] disabled:opacity-30 text-slate-100"
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
          <span
            data-group-count-badge="true"
            style={{ color: meta.accent }}
            className="text-[10px] font-mono font-bold px-0.5"
            title={`${groupCount} cards in this group (budget-limited)`}
          >
            {groupCount}x
          </span>
          <button
            type="button"
            onClick={() => onUpdateCount && onUpdateCount(node.id, groupCount + 1)}
            title="Add another unwired copy (separate card)"
            className="p-1 rounded-md bg-[#242D3B] hover:bg-[#2F3A4C] text-slate-100"
          >
            <Plus className="w-2.5 h-2.5" />
          </button>

          <div className="w-[1px] h-3.5 bg-[#39465A] mx-0.5" />

          <button
            type="button"
            onClick={onDoubleClick}
            title="Inspect & Configure"
            className="p-1 rounded-md bg-[#242D3B] hover:bg-[#2F3A4C] text-sky-300"
          >
            <Sliders className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => onDeleteNode && onDeleteNode(node.id)}
            title="Remove (Del)"
            className="p-1 rounded-md bg-rose-950/70 hover:bg-rose-600 text-rose-300 hover:text-white transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Left Handle — bidirectional port (drag to start OR drop to connect) */}
      <button
        type="button"
        data-port="left"
        data-node-port={`${node.id}:left`}
        title="Port — Drag to connect or drop wire here"
        onMouseDown={(e) => {
          if (isSpacePanning || e.button === 1) return;
          e.stopPropagation();
          onStartWire && onStartWire(node.id, e, 'left');
        }}
        onMouseUp={(e) => {
          if (canAcceptWire) {
            e.stopPropagation();
            onCompleteWire && onCompleteWire(node.id, 'left');
          }
        }}
        className={`absolute -left-[10px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-transform ${
          canAcceptWire
            ? 'bg-emerald-500 border-[#0D1117] scale-125 cursor-pointer'
            : 'bg-[#1A212D] border-[#94A3B8] hover:border-white hover:scale-125 cursor-crosshair'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-slate-200 pointer-events-none" />
      </button>

      {/* Right Handle — bidirectional port (drag to start OR drop to connect) */}
      <button
        type="button"
        data-port="right"
        data-node-port={`${node.id}:right`}
        title="Port — Drag to connect or drop wire here"
        onMouseDown={(e) => {
          if (isSpacePanning || e.button === 1) return;
          e.stopPropagation();
          onStartWire && onStartWire(node.id, e, 'right');
        }}
        onMouseUp={(e) => {
          if (canAcceptWire) {
            e.stopPropagation();
            onCompleteWire && onCompleteWire(node.id, 'right');
          }
        }}
        style={{ backgroundColor: canAcceptWire ? undefined : meta.accent }}
        className={`absolute -right-[10px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-[#0D1117] flex items-center justify-center transition-transform ${
          canAcceptWire
            ? 'bg-emerald-500 scale-125 cursor-pointer'
            : 'hover:scale-125 cursor-crosshair'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#0D1117] pointer-events-none" />
      </button>

      {/* Top Row */}
      <div className="flex items-start justify-between gap-2 relative z-[1]">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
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
            <ComponentIcon iconName={reg.icon} color={meta.accent} className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-100 truncate leading-tight flex items-center gap-1">
              <span className="truncate">{meta.shortName}</span>
            </div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">
              {meta.tierNames[currentTier - 1] || tierData.name}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <TierStrengthBars tier={currentTier} maxTier={maxTier} activeColor={meta.accent} />
          <div className="flex items-center gap-1">
            {currentTier >= 2 && (
              <span
                style={{
                  backgroundColor: currentTier === 3 ? meta.accent : meta.iconBg,
                  borderColor: currentTier === 3 ? meta.accent : meta.iconBorder,
                  color: currentTier === 3 ? '#0D1117' : meta.accent
                }}
                className="px-1 py-0.5 rounded border font-mono text-[8.5px] font-extrabold leading-none"
              >
                T{currentTier}
              </span>
            )}
            {groupCount > 1 && (
              <span
                data-instance-badge="true"
                className="px-1 py-0.5 rounded border border-[#39465A] bg-[#10141B] font-mono text-[8.5px] font-bold text-slate-200 leading-none"
              >
                #{groupIndex}
              </span>
            )}
          </div>
        </div>
      </div>

      {node.type === 'DATABASE' || node.type === 'SHARD_DB' ? (
        <div className="flex items-stretch justify-between gap-2 pt-1 border-t border-[#283140] flex-1 min-h-0">
          <div className="flex flex-col justify-between min-w-0 flex-1 py-0.5">
            <div className="text-[10px] font-mono text-slate-200 font-bold truncate">{totalRps}</div>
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
            <span className={`text-[10px] font-bold flex items-center gap-1 truncate ${statusTextClass}`}>
              {isUnconnected ? (
                <>
                  <Unplug className="w-3 h-3 shrink-0" />
                  <span className="truncate">{statusText}</span>
                </>
              ) : (
                <>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot}`} />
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
                  {/* Liquid fill */}
                  {fillH > 0 && (
                    <rect
                      x="12"
                      y={48 - fillH}
                      width="40"
                      height={fillH}
                      rx="4"
                      fill={liquidColor}
                      opacity="0.92"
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
          {/* Middle Row */}
          <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
            <span className="text-slate-200 font-bold truncate">{totalRps}</span>
            <div className="flex items-center gap-1">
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
                    {status?.circuitBreakerState === 'OPEN' ? (
                      <line x1="2.5" y1="7.5" x2="11" y2="1.5" stroke="#FBBF24" strokeWidth="2" strokeLinecap="round" />
                    ) : status?.circuitBreakerState === 'HALF_OPEN' ? (
                      <line x1="2.5" y1="7.5" x2="12.5" y2="4" stroke="#FACC15" strokeWidth="2" strokeLinecap="round" />
                    ) : (
                      <line x1="2.5" y1="7.5" x2="13.5" y2="7.5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
                    )}
                  </svg>
                  <span>{status?.circuitBreakerState === 'OPEN' ? 'OPEN' : status?.circuitBreakerState === 'HALF_OPEN' ? 'PROBE' : 'SW'}</span>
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
              <span className={`font-bold flex items-center gap-1.5 ${statusTextClass}`}>
                {isUnconnected ? (
                  <>
                    <Unplug className="w-3 h-3" />
                    <span>{statusText}</span>
                  </>
                ) : (
                  <>
                    <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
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
                          ? 'bg-rose-500 border-rose-400 animate-pulse'
                          : poolRatio >= 0.75
                            ? 'bg-amber-400 border-amber-300'
                            : 'bg-emerald-400 border-emerald-300';
                      return (
                        <span
                          key={idx}
                          className={`h-full flex-1 rounded-[2px] border ${slotColor}`}
                        />
                      );
                    })}
                  </div>
                );
              })()
            ) : (
              <div className="w-full h-1.5 bg-[#10141B] border border-[#283140] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${barColor}`}
                  style={{ width: `${isUnconnected ? 100 : Math.min(100, loadPct)}%` }}
                />
              </div>
            )}
          </div>
        </>
      )}

      {/* Overload Badge */}
      {isOverloaded && !isDead && !isUnconnected && (
        <div
          className="absolute -top-2 -right-2 bg-rose-600 border-2 border-[#0D1117] text-white rounded-full p-0.5 animate-bounce"
          title="Overloaded — Upgrade Size or Add Replicas"
        >
          <AlertCircle className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
}
