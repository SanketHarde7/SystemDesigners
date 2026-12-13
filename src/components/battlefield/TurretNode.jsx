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
  maxGroupSize = 8,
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
  const canAddCopy = groupCount < maxGroupSize;

  const loadRatio = status ? status.loadRatio : 0;
  const isOverloaded = status ? status.isOverloaded : false;
  const isDead = status ? status.isDead : false;
  const isUnconnected = status ? status.isUnconnected : false;
  const isStateful = node.stateful !== undefined ? node.stateful : reg.stateType === 'STATEFUL';

  const loadPct = Math.round(loadRatio * 100);
  const statusDot = isUnconnected
    ? 'bg-amber-500'
    : isOverloaded
    ? 'bg-rose-500 animate-pulse'
    : loadRatio > 0.78
    ? 'bg-amber-500'
    : 'bg-emerald-500';

  const statusText = isUnconnected
    ? 'Not Wired'
    : isOverloaded
    ? `Overload ${loadPct}%`
    : loadRatio > 0.78
    ? `Busy ${loadPct}%`
    : `Healthy ${loadPct}%`;

  const statusTextClass = isUnconnected
    ? 'text-amber-700'
    : isOverloaded
    ? 'text-rose-600'
    : loadRatio > 0.78
    ? 'text-amber-700'
    : 'text-emerald-700';

  const barColor = isUnconnected
    ? 'bg-amber-400'
    : isOverloaded
    ? 'bg-rose-500'
    : loadRatio > 0.78
    ? 'bg-amber-500'
    : 'bg-emerald-500';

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
    ? '0 5px 0 #60A5FA'
    : isUnconnected
    ? '0 4px 0 #FCD34D'
    : isOverloaded
    ? '0 4px 0 #FB7185'
    : `0 4px 0 ${meta.shadowColor}`;

  const cardStyleClass = isSelected
    ? 'bg-[#FAF8F4] border-2 border-blue-600 z-20'
    : isUnconnected
    ? 'bg-[#FFFBEB] border-2 border-dashed border-amber-500'
    : isOverloaded
    ? 'bg-[#FFF1F2] bg-hazard-stripes border-2 border-rose-500'
    : 'bg-[#FAF8F4] border-2 border-slate-800 hover:border-blue-600';

  return (
    <div
      data-node-id={node.id}
      data-group-id={node.groupId || node.id}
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
        boxShadow: cardShadow,
        borderLeftColor: currentTier >= 2 && !isSelected && !isOverloaded && !isUnconnected ? meta.accent : undefined
      }}
      // IMPORTANT: Never use transition-all on positionable nodes; animating left/top causes wire lag during drag!
      className={`absolute rounded-xl select-none p-2.5 flex flex-col justify-between transition-colors transition-shadow z-10 ${
        isSpacePanning
          ? 'cursor-grab'
          : canAcceptWire
          ? 'cursor-pointer hover:ring-4 hover:ring-emerald-400/60'
          : 'cursor-grab active:cursor-grabbing'
      } ${cardStyleClass} ${
        currentTier === 3 ? 'border-[2.5px] ring-1 ring-slate-900/20' : currentTier === 2 ? 'border-l-[5px]' : ''
      } ${isDead ? 'opacity-45 grayscale border-dashed border-rose-500' : ''}`}
    >
      {currentTier >= 2 && (
        <div
          aria-hidden="true"
          style={{
            background:
              currentTier === 3
                ? `linear-gradient(90deg, ${meta.iconBg}, transparent)`
                : `linear-gradient(90deg, ${meta.iconBg}80, transparent)`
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
          } left-1/2 -translate-x-1/2 bg-[#FAF8F4] border-2 border-slate-800 shadow-[0_3px_0_#93C5FD] rounded-xl px-1.5 py-1 flex items-center gap-1 z-30 whitespace-nowrap`}
        >
          <button
            type="button"
            disabled={currentTier <= 1}
            onClick={() => onDowngradeTier && onDowngradeTier(node.id)}
            title="Smaller Size (Refund)"
            className="px-1.5 py-0.5 rounded-md bg-slate-200/80 hover:bg-slate-300 disabled:opacity-30 text-[10px] font-mono font-bold text-slate-800 flex items-center"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-mono font-bold text-slate-900 px-0.5">
            T{currentTier}
          </span>
          <button
            type="button"
            disabled={currentTier >= maxTier}
            onClick={() => onUpgradeTier && onUpgradeTier(node.id)}
            title="Upgrade Size Tier"
            className="px-1.5 py-0.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-30 text-[10px] font-mono font-bold text-white flex items-center"
          >
            <ChevronUp className="w-3 h-3" />
          </button>

          <div className="w-[1px] h-3.5 bg-slate-300 mx-0.5" />

          <button
            type="button"
            disabled={groupCount <= 1}
            onClick={() => onUpdateCount && onUpdateCount(node.id, groupCount - 1)}
            title="Remove 1 sibling card"
            className="p-1 rounded-md bg-slate-200/80 hover:bg-slate-300 disabled:opacity-30 text-slate-800"
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
          <span
            data-group-count-badge="true"
            className="text-[10px] font-mono font-bold text-indigo-700 px-0.5"
            title={`${groupCount} of ${maxGroupSize} max cards in this group`}
          >
            {groupCount}/{maxGroupSize}
          </span>
          <button
            type="button"
            disabled={!canAddCopy}
            onClick={() => onUpdateCount && onUpdateCount(node.id, groupCount + 1)}
            title={
              canAddCopy
                ? 'Add another copy (separate card with cloned wires)'
                : `Max ${maxGroupSize} cards per group — upgrade Tier to scale up`
            }
            className="p-1 rounded-md bg-slate-200/80 hover:bg-slate-300 disabled:opacity-30 text-slate-800"
          >
            <Plus className="w-2.5 h-2.5" />
          </button>

          <div className="w-[1px] h-3.5 bg-slate-300 mx-0.5" />

          <button
            type="button"
            onClick={onDoubleClick}
            title="Inspect & Configure"
            className="p-1 rounded-md bg-blue-100 hover:bg-blue-200 text-blue-700"
          >
            <Sliders className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => onDeleteNode && onDeleteNode(node.id)}
            title="Remove (Del)"
            className="p-1 rounded-md bg-rose-100 hover:bg-rose-600 text-rose-700 hover:text-white transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Left Input Port — centered precisely on outer left border (node.x, node.y + 58) */}
      <button
        type="button"
        title="Input Port — Drop wire here (or anywhere on card)"
        onMouseUp={(e) => {
          e.stopPropagation();
          onCompleteWire(node.id);
        }}
        onMouseDown={(e) => e.stopPropagation()}
        className={`absolute -left-[10px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-transform ${
          canAcceptWire
            ? 'bg-emerald-500 border-slate-900 scale-125 cursor-pointer shadow-md'
            : 'bg-[#FAF8F4] border-slate-800 hover:border-blue-600 hover:scale-110'
        }`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-slate-800 pointer-events-none" />
      </button>

      {/* Right Output Port — centered precisely on outer right border (node.x + 192, node.y + 58) */}
      <button
        type="button"
        title="Output Port — Drag to connect"
        onMouseDown={(e) => {
          if (isSpacePanning || e.button === 1) return;
          e.stopPropagation();
          onStartWire(node.id, e);
        }}
        style={{ backgroundColor: meta.accent }}
        className="absolute -right-[10px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-slate-900 hover:scale-125 flex items-center justify-center cursor-crosshair transition-transform"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#FAF8F4] pointer-events-none" />
      </button>

      {/* Top Row */}
      <div className="flex items-start justify-between gap-2 relative z-[1]">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
              currentTier === 3
                ? `ring-2 ring-offset-1 ${!isUnconnected && loadRatio > 0 ? 'animate-tier-ultra' : ''}`
                : currentTier === 2
                  ? `ring-1 ${!isUnconnected && loadRatio > 0 ? 'animate-tier-pro' : ''}`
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
            <div className="text-xs font-bold text-slate-900 truncate leading-tight flex items-center gap-1">
              <span className="truncate">{meta.shortName}</span>
            </div>
            <div className="text-[10px] text-slate-500 truncate mt-0.5">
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
                  color: currentTier === 3 ? '#FFFFFF' : meta.accent
                }}
                className="px-1 py-0.5 rounded border font-mono text-[8.5px] font-extrabold leading-none"
              >
                T{currentTier}
              </span>
            )}
            {groupCount > 1 && (
              <span
                data-instance-badge="true"
                className="px-1 py-0.5 rounded border border-slate-300 bg-white font-mono text-[8.5px] font-bold text-slate-700 leading-none"
              >
                #{groupIndex}
              </span>
            )}
          </div>
        </div>
      </div>

      {node.type === 'DATABASE' || node.type === 'SHARD_DB' ? (
        <div className="flex items-stretch justify-between gap-2 pt-1 border-t border-slate-200/80 flex-1 min-h-0">
          <div className="flex flex-col justify-between min-w-0 flex-1 py-0.5">
            <div className="text-[10px] font-mono text-slate-800 font-bold truncate">{totalRps}</div>
            <div className="flex items-center gap-1">
              {node.consistencyMode === 'EVENTUAL' ? (
                <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-300 text-[9px] font-bold">
                  Eventual
                </span>
              ) : (
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${stage?.badgeClass || 'bg-blue-50 text-blue-800 border-blue-200'}`}>
                  {stage?.shortTitle || 'DB'}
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
                ? '#E11D48'
                : loadRatio > 0.78
                  ? '#F59E0B'
                  : '#2563EB';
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
                    fill="#E2E8F0"
                    stroke={isOverflow ? '#BE123C' : '#334155'}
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
                  <ellipse cx="32" cy="8" rx="22" ry="3.2" fill={isOverflow ? '#FB7185' : '#F8FAFC'} stroke={isOverflow ? '#BE123C' : '#334155'} strokeWidth="1.5" />
                  {/* Gauge markings */}
                  <line x1="13" y1="29" x2="21" y2="29" stroke="#64748B" strokeWidth="1" strokeDasharray="2 2" />
                  <line x1="43" y1="16" x2="51" y2="16" stroke={isOverflow ? '#FFF1F2' : '#475569'} strokeWidth="1" />
                  {/* Overflow streams & droplets */}
                  {isOverflow && (
                    <>
                      <path d="M 10 9 Q 4 12 4 24" fill="none" stroke="#E11D48" strokeWidth="3" strokeLinecap="round" />
                      <path d="M 54 9 Q 60 12 60 26" fill="none" stroke="#E11D48" strokeWidth="3" strokeLinecap="round" />
                      <circle cx="4" cy="31" r="2.4" fill="#E11D48" />
                      <circle cx="5" cy="40" r="2.0" fill="#FB7185" />
                      <circle cx="60" cy="33" r="2.4" fill="#E11D48" />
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
            <span className="text-slate-800 font-bold truncate">{totalRps}</span>
            <div className="flex items-center gap-1">
              {(node.circuitBreaker || status?.circuitBreakerEnabled) && (
                <span
                  data-breaker-switch={status?.circuitBreakerState || 'CLOSED'}
                  title={`Breaker Switch: ${status?.circuitBreakerState || 'CLOSED'}`}
                  className={`px-1 py-0.5 rounded border inline-flex items-center gap-1 text-[9px] font-bold ${
                    status?.circuitBreakerState === 'OPEN'
                      ? 'bg-amber-100 border-amber-500 text-amber-900'
                      : status?.circuitBreakerState === 'HALF_OPEN'
                        ? 'bg-yellow-100 border-yellow-500 text-yellow-900'
                        : 'bg-emerald-100 border-emerald-400 text-emerald-800'
                  }`}
                >
                  <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
                    <circle cx="2.5" cy="7.5" r="1.6" fill="currentColor" />
                    <circle cx="13.5" cy="7.5" r="1.6" fill="currentColor" />
                    {status?.circuitBreakerState === 'OPEN' ? (
                      <line x1="2.5" y1="7.5" x2="11" y2="1.5" stroke="#D97706" strokeWidth="2" strokeLinecap="round" />
                    ) : status?.circuitBreakerState === 'HALF_OPEN' ? (
                      <line x1="2.5" y1="7.5" x2="12.5" y2="4" stroke="#B45309" strokeWidth="2" strokeLinecap="round" />
                    ) : (
                      <line x1="2.5" y1="7.5" x2="13.5" y2="7.5" stroke="#059669" strokeWidth="2" strokeLinecap="round" />
                    )}
                  </svg>
                  <span>{status?.circuitBreakerState === 'OPEN' ? 'OPEN' : status?.circuitBreakerState === 'HALF_OPEN' ? 'PROBE' : 'SW'}</span>
                </span>
              )}
              {(status?.shedRps || 0) > 0 && (
                <span
                  data-shed-active="true"
                  className="px-1 py-0.5 rounded bg-rose-100 border border-rose-300 text-rose-800 text-[9px] font-bold"
                  title="Shedding excess requests at entry"
                >
                  ↩Shed
                </span>
              )}
              {node.type === 'SERVER' && isStateful && (
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-bold">
                  Sticky
                </span>
              )}
              {stage && !(node.circuitBreaker || status?.circuitBreakerEnabled) && !(status?.shedRps > 0) && (
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${stage.badgeClass}`}>
                  {stage.shortTitle}
                </span>
              )}
            </div>
          </div>

          {/* Bottom Row: Visual Pool Slots (Server) or Load Bar */}
          <div className="pt-1 border-t border-slate-200/80">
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
                  <span className="font-mono text-[9px] font-bold text-violet-700">
                    {formatCompactCap(status.queueBacklog)}/{formatCompactCap(status.bufferCapacity)}
                  </span>
                )}
              {(node.type === 'SERVER' || node.type === 'LAMBDA') && status?.maxConnections > 0 && (
                <span className="font-mono text-[9px] font-bold text-slate-600">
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
                        ? 'bg-slate-200 border-slate-300'
                        : isFull
                          ? 'bg-rose-600 border-rose-800 animate-pulse'
                          : poolRatio >= 0.75
                            ? 'bg-amber-500 border-amber-700'
                            : 'bg-emerald-500 border-emerald-700';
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
              <div className="w-full h-1.5 bg-slate-200/90 rounded-full overflow-hidden">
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
          className="absolute -top-2 -right-2 bg-rose-500 border-2 border-[#FAF8F4] text-white rounded-full p-0.5 shadow-sm animate-bounce"
          title="Overloaded — Upgrade Size or Add Replicas"
        >
          <AlertCircle className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
}
