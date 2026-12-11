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
        boxShadow: cardShadow
      }}
      // IMPORTANT: Never use transition-all on positionable nodes; animating left/top causes wire lag during drag!
      className={`absolute rounded-xl select-none p-2.5 flex flex-col justify-between transition-colors transition-shadow z-10 ${
        isSpacePanning
          ? 'cursor-grab'
          : canAcceptWire
          ? 'cursor-pointer hover:ring-4 hover:ring-emerald-400/60'
          : 'cursor-grab active:cursor-grabbing'
      } ${cardStyleClass} ${isDead ? 'opacity-45 grayscale border-dashed border-rose-500' : ''}`}
    >
      {/* Solid 3D Replica Stack Layers */}
      {count > 1 && (
        <div
          aria-hidden="true"
          style={{ backgroundColor: meta.iconBg }}
          className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-xl border-2 border-slate-800 -z-10 pointer-events-none"
        />
      )}
      {count > 2 && (
        <div
          aria-hidden="true"
          style={{ backgroundColor: meta.shadowColor }}
          className="absolute inset-0 translate-x-3 translate-y-3 rounded-xl border-2 border-slate-700 -z-20 pointer-events-none"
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
            disabled={count <= 1}
            onClick={() => onUpdateCount && onUpdateCount(node.id, count - 1)}
            title="Remove 1 Replica"
            className="p-1 rounded-md bg-slate-200/80 hover:bg-slate-300 disabled:opacity-30 text-slate-800"
          >
            <Minus className="w-2.5 h-2.5" />
          </button>
          <span className="text-[10px] font-mono font-bold text-indigo-700 px-0.5">{count}×</span>
          <button
            type="button"
            onClick={() => onUpdateCount && onUpdateCount(node.id, count + 1)}
            title="Add 1 Replica"
            className="p-1 rounded-md bg-slate-200/80 hover:bg-slate-300 text-slate-800"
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
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: meta.iconBg,
              borderColor: meta.iconBorder
            }}
          >
            <ComponentIcon iconName={reg.icon} color={meta.accent} className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 truncate leading-tight">
              {meta.shortName}
            </div>
            <div className="text-[10px] text-slate-500 truncate mt-0.5">
              {meta.tierNames[currentTier - 1] || tierData.name}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <TierStrengthBars tier={currentTier} maxTier={maxTier} activeColor={meta.accent} />
          {count > 1 && (
            <span
              style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder, color: meta.accent }}
              className="px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold leading-none"
            >
              {count}×
            </span>
          )}
        </div>
      </div>

      {/* Middle Row */}
      <div className="flex items-center justify-between gap-1 text-[10px] font-mono">
        <span className="text-slate-800 font-bold">{totalRps}</span>
        <div className="flex items-center gap-1">
          {node.type === 'SERVER' && isStateful && (
            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-bold">
              Sticky
            </span>
          )}
          {(node.type === 'DATABASE' || node.type === 'SHARD_DB') &&
            node.consistencyMode === 'EVENTUAL' && (
              <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-300 text-[9px] font-bold">
                Eventual
              </span>
            )}
          {stage && (
            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${stage.badgeClass}`}>
              {stage.shortTitle}
            </span>
          )}
        </div>
      </div>

      {/* Bottom Row */}
      <div className="pt-1.5 border-t border-slate-200/80">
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
        </div>

        <div className="w-full h-1.5 bg-slate-200/90 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full ${barColor}`}
            style={{ width: `${isUnconnected ? 100 : Math.min(100, loadPct)}%` }}
          />
        </div>
      </div>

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
