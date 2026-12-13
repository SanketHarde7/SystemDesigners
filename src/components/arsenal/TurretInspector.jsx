import React, { useState, useEffect } from 'react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { getComponentMeta, STAGE_MAP } from '../../constants/architectureSymbols';
import { getNodeCapacity } from '../../engine/simulation';
import { getGroupSiblings, MAX_GROUP_SIZE } from '../../engine/groups';
import { ComponentIcon, TierStrengthBars } from '../shared/VisualSymbols';
import { sfx } from '../../engine/audioManager';
import {
  X,
  Plus,
  Minus,
  Trash2,
  BookOpen,
  Sliders,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  Copy,
  ShieldCheck,
  Zap,
  BarChart3
} from 'lucide-react';

export function TurretInspector({
  selectedNode,
  nodes = [],
  onClose,
  onOpenAnalytics,
  onSetTier,
  onUpdateCount,
  onToggleStateful,
  onUpdateNodeConfig,
  onDeleteNode,
  budget,
  currentCost,
  maxPower,
  currentPower,
  initialTab = 'scale'
}) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [selectedNode?.id, initialTab]);

  if (!selectedNode) return null;
  const reg = WEAPON_REGISTRY[selectedNode.type];
  if (!reg) return null;

  const meta = getComponentMeta(selectedNode.type);
  const stage = STAGE_MAP[meta.stage];
  const currentTier = selectedNode.tier || 1;
  const maxTier = reg.tiers.length;
  const currentTierData = reg.tiers[currentTier - 1];
  const count = selectedNode.count || 1;
  const { siblings: groupSiblings } = getGroupSiblings(nodes, selectedNode.id);
  const groupCount = Math.max(1, groupSiblings.length || 1);
  const maxGroupSize = MAX_GROUP_SIZE;
  const atMaxClusterSize = groupCount >= maxGroupSize;

  const singleInstanceCost = Math.round(reg.cost * (currentTierData.costMult || 1));
  const singleInstancePower = Math.round(reg.power * (currentTierData.powerMult || 1));
  const selectedCap = getNodeCapacity(selectedNode.type, currentTier, count, {
    consistencyMode: selectedNode.consistencyMode || 'STRONG'
  });
  const canAffordReplica =
    currentCost + singleInstanceCost <= budget &&
    (maxPower === undefined || currentPower + singleInstancePower <= maxPower);

  const isStateful =
    selectedNode.stateful !== undefined ? selectedNode.stateful : reg.stateType === 'STATEFUL';

  const setConfig = (key, value) => {
    sfx.playTurretUpgrade();
    if (onUpdateNodeConfig) {
      onUpdateNodeConfig(selectedNode.id, key, value);
    }
  };

  const hasConfigurableRules = [
    'SERVER',
    'LAMBDA',
    'WORKER',
    'LOAD_BALANCER',
    'API_GATEWAY',
    'REVERSE_PROXY',
    'CACHE',
    'SEARCH_ENGINE',
    'DATABASE',
    'SHARD_DB',
    'MESSAGE_QUEUE'
  ].includes(selectedNode.type);

  const isCallerNode = ['SERVER', 'LAMBDA', 'LOAD_BALANCER', 'API_GATEWAY', 'REVERSE_PROXY'].includes(
    selectedNode.type
  );
  const supportsIdempotency = [
    'SERVER',
    'LAMBDA',
    'MESSAGE_QUEUE',
    'DATABASE',
    'SHARD_DB'
  ].includes(selectedNode.type);

  return (
    <aside className="w-[340px] bg-[#F5F4F0] border-l border-slate-300 flex flex-col h-full z-20 select-none shrink-0">
      {/* Header */}
      <div className="p-3.5 border-b border-slate-300 flex items-start justify-between gap-2 bg-[#ECEAE3]">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
          >
            <ComponentIcon iconName={reg.icon} color={meta.accent} className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-bold text-slate-900 truncate">{meta.shortName}</h2>
              {stage && (
                <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${stage.badgeClass}`}>
                  {stage.shortTitle}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5">{meta.techTag}</div>
            {reg.inProduction && (
              <div className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                <strong className="text-slate-700">In production:</strong> {reg.inProduction}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="p-1.5 rounded-lg hover:bg-indigo-100 text-indigo-600"
              title="View System Analytics"
            >
              <BarChart3 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900 transition-colors"
            title="Close Inspector (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3 Focused Tabs */}
      <div className="px-3.5 pt-2.5 pb-2 border-b border-slate-300 bg-[#ECEAE3]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/90 text-[11px]">
          <button
            type="button"
            onClick={() => setActiveTab('scale')}
            className={`py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'scale'
                ? 'bg-[#FAF8F4] text-blue-700 shadow-sm border border-slate-300'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>Scale</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'rules'
                ? 'bg-[#FAF8F4] text-blue-700 shadow-sm border border-slate-300'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Behavior</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('learn')}
            className={`py-1.5 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'learn'
                ? 'bg-[#FAF8F4] text-blue-700 shadow-sm border border-slate-300'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Guide</span>
          </button>
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
        {activeTab === 'scale' && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Hardware Size (Scale Up)</span>
                <span className="text-[10px] font-mono text-slate-500">
                  Tier {currentTier} / {maxTier}
                </span>
              </div>

              <div className="space-y-2">
                {reg.tiers.map(tData => {
                  const tNum = tData.tier;
                  const isCurrent = tNum === currentTier;
                  const tierTotalCost = Math.round(reg.cost * (tData.costMult || 1) * count);
                  const currentTotalCost = Math.round(
                    reg.cost * (currentTierData.costMult || 1) * count
                  );
                  const diffCost = tierTotalCost - currentTotalCost;

                  const tierTotalPower = Math.round(reg.power * (tData.powerMult || 1) * count);
                  const currentTotalPower = Math.round(
                    reg.power * (currentTierData.powerMult || 1) * count
                  );
                  const diffPower = tierTotalPower - currentTotalPower;

                  const cap = getNodeCapacity(selectedNode.type, tNum, count, {
                    consistencyMode: selectedNode.consistencyMode || 'STRONG'
                  });

                  const canSelectTier =
                    tNum < currentTier ||
                    (diffCost <= budget - currentCost &&
                      (maxPower === undefined || diffPower <= maxPower - currentPower));

                  return (
                    <button
                      key={tNum}
                      type="button"
                      disabled={isCurrent || !canSelectTier}
                      onClick={() => {
                        sfx.playTurretUpgrade();
                        if (onSetTier) onSetTier(selectedNode.id, tNum);
                      }}
                      className={`w-full p-2.5 rounded-xl border-2 text-left transition-all flex items-center justify-between gap-2 ${
                        isCurrent
                          ? 'bg-blue-50 border-blue-600 text-slate-900 shadow-[0_3px_0_#93C5FD]'
                          : canSelectTier
                          ? 'bg-[#FAF8F4] hover:bg-blue-50/40 border-slate-300 hover:border-slate-800 text-slate-800 shadow-[0_2px_0_#CBD5E1] cursor-pointer'
                          : 'bg-slate-200/70 border-slate-300 text-slate-400 opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <TierStrengthBars tier={tNum} maxTier={maxTier} activeColor={meta.accent} />
                          <span className="font-bold text-xs truncate">
                            {meta.tierNames[tNum - 1] || tData.name}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {tData.name}
                        </div>
                        <div className="text-[10px] font-mono text-blue-700 font-bold">
                          {tData.writeRps
                            ? `Read ${cap.readRps.toLocaleString()} · Write ${cap.writeRps.toLocaleString()}`
                            : tData.rps && `${cap.rps.toLocaleString()} req/s`}
                          {tData.hitRate && ` · ${Math.round(tData.hitRate * 100)}% Hit`}
                          {tData.botFilterRate &&
                            ` · ${Math.round(tData.botFilterRate * 100)}% Block`}
                          {tData.staticOffload &&
                            ` · ${Math.round(tData.staticOffload * 100)}% Offload`}
                        </div>
                      </div>

                      <div className="text-right font-mono text-[11px] shrink-0">
                        {isCurrent ? (
                          <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-bold">
                            Active
                          </span>
                        ) : diffCost < 0 ? (
                          <span className="text-emerald-700 font-bold">+${Math.abs(diffCost)}</span>
                        ) : (
                          <span className={canSelectTier ? 'text-amber-700 font-bold' : 'text-rose-600'}>
                            -${diffCost}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-300 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Copy className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Cluster Copies (Scale Out)</span>
                </span>
                <span
                  data-testid="inspector-cluster-count"
                  className={`px-2 py-0.5 rounded-md border font-mono text-xs font-bold ${
                    atMaxClusterSize
                      ? 'bg-amber-100 border-amber-400 text-amber-900'
                      : 'bg-indigo-100 border-indigo-300 text-indigo-800'
                  }`}
                >
                  {groupCount}/{maxGroupSize}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="inspector-remove-copy"
                  disabled={groupCount <= 1}
                  onClick={() => {
                    sfx.playTurretUpgrade();
                    onUpdateCount(selectedNode.id, groupCount - 1);
                  }}
                  className="tactile-btn h-9 px-3 rounded-lg bg-[#F5F4F0] disabled:opacity-35 text-slate-800 font-semibold flex items-center gap-1"
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span className="font-mono text-[11px]">+${singleInstanceCost}</span>
                </button>

                <div className="text-center">
                  <div className="text-sm font-mono font-bold text-slate-900">
                    {groupCount} {groupCount === 1 ? 'Card' : 'Cards'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {atMaxClusterSize
                      ? 'Cluster limit reached'
                      : groupCount >= 2
                      ? 'Redundant (N+1)'
                      : 'Single Copy'}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="inspector-add-copy"
                  disabled={!canAffordReplica || atMaxClusterSize}
                  onClick={() => {
                    sfx.playTurretUpgrade();
                    onUpdateCount(selectedNode.id, groupCount + 1);
                  }}
                  className="tactile-btn-blue h-9 px-3 rounded-lg disabled:opacity-35 font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="font-mono text-[11px]">-${singleInstanceCost}</span>
                </button>
              </div>

              {atMaxClusterSize && (
                <div
                  data-testid="inspector-cluster-limit-note"
                  className="p-2 rounded-lg bg-amber-50 border border-amber-300 text-[10px] font-medium text-amber-900"
                >
                  Limit {maxGroupSize}/{maxGroupSize} reached — upgrade Hardware Tier to scale up.
                </div>
              )}
            </div>
          </>
        )}

        {activeTab === 'rules' && (
          <div className="space-y-3">
            {selectedNode.type === 'SERVER' && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
                <div className="font-bold text-slate-900">User Session Storage</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => isStateful && onToggleStateful(selectedNode.id)}
                    className={`p-2.5 rounded-xl border-2 text-left transition-all ${
                      !isStateful
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-950 shadow-[0_2px_0_#6EE7B7]'
                        : 'bg-[#F5F4F0] border-slate-300 text-slate-600'
                    }`}
                  >
                    <div className="font-bold text-[11px]">Stateless</div>
                    <div className="text-[10px] opacity-80 mt-0.5">Any server works</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => !isStateful && onToggleStateful(selectedNode.id)}
                    className={`p-2.5 rounded-xl border-2 text-left transition-all ${
                      isStateful
                        ? 'bg-amber-50 border-amber-500 text-amber-950 shadow-[0_2px_0_#FCD34D]'
                        : 'bg-[#F5F4F0] border-slate-300 text-slate-600'
                    }`}
                  >
                    <div className="font-bold text-[11px]">Stateful RAM</div>
                    <div className="text-[10px] opacity-80 mt-0.5">Needs Sticky LB</div>
                  </button>
                </div>
                <div className="flex items-start gap-1.5 text-[11px] text-slate-600 pt-1">
                  {isStateful ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>Local sessions break multi-server scaling unless LB uses IP-Hash.</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Recommended: store sessions externally so copies scale freely.</span>
                    </>
                  )}
                </div>
              </div>
            )}

            {(selectedNode.type === 'LOAD_BALANCER' || selectedNode.type === 'API_GATEWAY') && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
                <div className="font-bold text-slate-900">Traffic Splitting Rule</div>
                <div className="space-y-1.5">
                  {[
                    { id: 'LEAST_CONN', label: 'Least Connections', hint: '+18% Compute Efficiency' },
                    { id: 'ROUND_ROBIN', label: 'Round Robin', hint: 'Equal rotation' },
                    { id: 'IP_HASH', label: 'IP-Hash (Sticky)', hint: 'Pins user to 1 server' }
                  ].map(opt => {
                    const active = (selectedNode.routingAlgo || 'LEAST_CONN') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setConfig('routingAlgo', opt.id)}
                        className={`w-full p-2.5 rounded-xl border-2 text-left flex items-center justify-between ${
                          active
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-950 shadow-[0_2px_0_#6EE7B7]'
                            : 'bg-[#F5F4F0] border-slate-300 text-slate-700 hover:border-slate-600'
                        }`}
                      >
                        <span className="font-bold text-[11px]">{opt.label}</span>
                        <span className="text-[10px] font-mono opacity-80">{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(selectedNode.type === 'CACHE' || selectedNode.type === 'SEARCH_ENGINE') && (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
                  <div className="font-bold text-slate-900">Memory Cleanup (Eviction)</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'LRU', label: 'LRU' },
                      { id: 'LFU', label: 'LFU +3%' },
                      { id: 'NO_EVICTION', label: 'No Evict' }
                    ].map(opt => {
                      const active = (selectedNode.evictionPolicy || 'LRU') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setConfig('evictionPolicy', opt.id)}
                          className={`py-2 px-1.5 rounded-lg text-[10px] font-mono font-bold border-2 ${
                            active
                              ? opt.id === 'NO_EVICTION'
                                ? 'bg-rose-600 text-white border-rose-800'
                                : 'bg-amber-500 text-white border-amber-700'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-600 flex items-center gap-1.5">
                    <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                    <span>Avoid "No Evict" under heavy traffic — RAM fills up and crashes.</span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
                  <div className="font-bold text-slate-900">Sync Strategy</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'CACHE_ASIDE', label: 'Cache-Aside' },
                      { id: 'WRITE_THROUGH', label: 'Write-Thru' },
                      { id: 'WRITE_BACK', label: 'Write-Back' }
                    ].map(opt => {
                      const active = (selectedNode.cacheStrategy || 'CACHE_ASIDE') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setConfig('cacheStrategy', opt.id)}
                          className={`py-2 px-1 rounded-lg text-[10px] font-mono font-bold border-2 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-800'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-600 flex items-center gap-1.5">
                    <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                    <span>Cache-Aside is safest for money/order flows.</span>
                  </div>
                </div>
              </div>
            )}

            {(selectedNode.type === 'DATABASE' || selectedNode.type === 'SHARD_DB') && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
                <div className="font-bold text-slate-900">CAP Theorem Consistency</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'STRONG', label: 'Strong (ACID)', sub: 'Zero data mismatch' },
                    { id: 'EVENTUAL', label: 'Eventual', sub: '+35% write speed' }
                  ].map(opt => {
                    const active = (selectedNode.consistencyMode || 'STRONG') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setConfig('consistencyMode', opt.id)}
                        className={`p-2.5 rounded-xl border-2 text-left ${
                          active
                            ? 'bg-blue-50 border-blue-600 text-blue-950 shadow-[0_2px_0_#93C5FD]'
                            : 'bg-[#F5F4F0] border-slate-300 text-slate-600'
                        }`}
                      >
                        <div className="font-bold text-[11px]">{opt.label}</div>
                        <div className="text-[10px] opacity-80 mt-0.5">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-600 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>Use Strong ACID for payments/orders; Eventual for feeds & chat.</span>
                </div>
              </div>
            )}

            {selectedNode.type === 'MESSAGE_QUEUE' && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
                <div className="font-bold text-slate-900">Delivery Guarantee</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'AT_LEAST_ONCE', label: 'At-Least-Once', sub: 'Safe for orders' },
                    { id: 'AT_MOST_ONCE', label: 'At-Most-Once', sub: '+25% speed, may drop' }
                  ].map(opt => {
                    const active = (selectedNode.deliveryGuarantee || 'AT_LEAST_ONCE') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setConfig('deliveryGuarantee', opt.id)}
                        className={`p-2.5 rounded-xl border-2 text-left ${
                          active
                            ? 'bg-violet-50 border-violet-600 text-violet-950 shadow-[0_2px_0_#C4B5FD]'
                            : 'bg-[#F5F4F0] border-slate-300 text-slate-600'
                        }`}
                      >
                        <div className="font-bold text-[11px]">{opt.label}</div>
                        <div className="text-[10px] opacity-80 mt-0.5">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {isCallerNode && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-3">
                <div className="font-bold text-slate-900">Timeouts &amp; Retries</div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-600 flex items-center justify-between">
                    <span>Request Timeout</span>
                    {selectedCap.maxConnections > 0 && (
                      <span className="font-mono text-[9px] text-slate-500">
                        Pool: {selectedCap.maxConnections.toLocaleString()} conns
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[100, 250, 500, 2000].map(ms => {
                      const active = (selectedNode.timeoutMs ?? 2000) === ms;
                      return (
                        <button
                          key={ms}
                          type="button"
                          onClick={() => setConfig('timeoutMs', ms)}
                          className={`py-1.5 rounded-lg text-[10px] font-mono font-bold border ${
                            active
                              ? 'bg-blue-600 text-white border-blue-800'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`}
                        </button>
                      );
                    })}
                  </div>
                  {selectedCap.maxConnections > 0 && (
                    <div className="text-[9px] text-slate-500 leading-tight">
                      In-flight sockets = rps × wait. Long timeouts stall worker pools during lag.
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-600">Max Retries</div>
                  <div className="grid grid-cols-4 gap-1">
                    {[0, 1, 2, 3].map(r => {
                      const active = (selectedNode.maxRetries ?? 0) === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setConfig('maxRetries', r)}
                          className={`py-1.5 rounded-lg text-[10px] font-mono font-bold border ${
                            active
                              ? r >= 3
                                ? 'bg-amber-500 text-white border-amber-700'
                                : 'bg-blue-600 text-white border-blue-800'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {r}×
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-600">Backoff Strategy</div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { id: 'NONE', label: 'Fixed' },
                      { id: 'EXPONENTIAL', label: 'Exp Backoff' },
                      { id: 'EXPONENTIAL_JITTER', label: 'Exp + Jitter' }
                    ].map(b => {
                      const active = (selectedNode.backoffMode || 'NONE') === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setConfig('backoffMode', b.id)}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-mono font-bold border ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-800'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300'
                          }`}
                        >
                          {b.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-600">Retry Budget Cap</div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { val: 0, label: 'Unlimited' },
                      { val: 0.2, label: '20% Cap' },
                      { val: 0.1, label: '10% Cap' }
                    ].map(rb => {
                      const active = (selectedNode.retryBudgetPct ?? 0) === rb.val;
                      return (
                        <button
                          key={rb.label}
                          type="button"
                          onClick={() => setConfig('retryBudgetPct', rb.val)}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-mono font-bold border ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-800'
                              : 'bg-[#F5F4F0] text-slate-700 border-slate-300'
                          }`}
                        >
                          {rb.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfig('circuitBreaker', !selectedNode.circuitBreaker)}
                    className={`p-2 rounded-xl border-2 text-left text-[10px] ${
                      selectedNode.circuitBreaker
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                        : 'bg-[#F5F4F0] border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="font-bold">Circuit Breaker</div>
                    <div className="font-mono opacity-80">
                      {selectedNode.circuitBreaker ? 'ENABLED' : 'OFF'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfig('loadShedding', !selectedNode.loadShedding)}
                    className={`p-2 rounded-xl border-2 text-left text-[10px] ${
                      selectedNode.loadShedding
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                        : 'bg-[#F5F4F0] border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="font-bold">Load Shedding</div>
                    <div className="font-mono opacity-80">
                      {selectedNode.loadShedding ? 'ENABLED' : 'OFF'}
                    </div>
                  </button>
                </div>
              </div>
            )}

            {supportsIdempotency && (
              <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900 text-[11px]">Idempotency Key</div>
                  <div className="text-[10px] text-slate-500">
                    Deduplicates retried payments/writes
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfig('idempotencyKey', !selectedNode.idempotencyKey)}
                  className={`px-2.5 py-1.5 rounded-lg border-2 font-mono text-[10px] font-bold shrink-0 ${
                    selectedNode.idempotencyKey
                      ? 'bg-emerald-600 text-white border-emerald-800'
                      : 'bg-slate-200 text-slate-700 border-slate-300'
                  }`}
                >
                  {selectedNode.idempotencyKey ? 'KEY ON' : 'KEY OFF'}
                </button>
              </div>
            )}

            {!hasConfigurableRules && (
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
                <div className="flex items-center gap-2 text-slate-900 font-bold">
                  <Zap className="w-4 h-4 text-sky-600" />
                  <span>Automatic Stage Behavior</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {reg.role} Upgrade its Hardware Size in the <strong>Scale</strong> tab to raise
                  its capacity or offload percentage.
                </p>
              </div>
            )}
          </div>
        )}

        {activeTab === 'learn' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <span className="text-base">{meta.glyph}</span>
                <span>{reg.eli5.title}</span>
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">{reg.eli5.analogy}</p>
            </div>

            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
              <div className="text-[10px] font-mono uppercase text-blue-700 font-bold">
                When to Add This
              </div>
              <p className="text-[11px] text-slate-800 leading-relaxed">{reg.eli5.whyNeedIt}</p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
              <div className="text-[10px] font-mono uppercase text-indigo-700 font-bold">
                Interview Pro Tip
              </div>
              <p className="text-[11px] text-slate-700 leading-relaxed">
                {reg.interview.interviewTip}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-mono text-emerald-700 font-bold mb-1">PROS</div>
                <div className="text-[11px] text-slate-700 leading-snug">{reg.interview.pros}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-[10px] font-mono text-amber-700 font-bold mb-1">TRADE-OFF</div>
                <div className="text-[11px] text-slate-700 leading-snug">{reg.interview.cons}</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Delete Button */}
      <div className="p-3 border-t border-slate-300 bg-[#ECEAE3]">
        <button
          type="button"
          onClick={() => onDeleteNode(selectedNode.id)}
          className="w-full h-9 rounded-lg bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Remove Component</span>
        </button>
      </div>
    </aside>
  );
}
