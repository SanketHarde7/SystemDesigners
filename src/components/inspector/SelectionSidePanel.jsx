import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Gauge,
  Sliders,
  Activity,
  Terminal,
  Trash2,
  ArrowRight,
  HelpCircle,
  Unplug
} from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { getComponentMeta } from '../../constants/architectureSymbols';
import { USER_NODE_ID } from '../../engine/graph';
import { ComponentIcon } from '../shared/VisualSymbols';
import { UI_PANEL_STRINGS } from '../../constants/uiStrings';
import { usePresence } from '../shared/Presence';
import { sfx } from '../../engine/audioManager';
import {
  computeInspectorDerived,
  ScaleOverviewSection,
  BehaviorRulesSection
} from '../arsenal/TurretInspector';
import { MetricsPanel } from '../observability/MetricsPanel';
import { LogsPanel } from '../observability/LogsPanel';

const PANEL_TABS = [
  { id: 'overview', label: UI_PANEL_STRINGS.tabs.overview.label, tooltip: UI_PANEL_STRINGS.tabs.overview.tooltip, icon: Gauge },
  { id: 'behavior', label: UI_PANEL_STRINGS.tabs.behavior.label, tooltip: UI_PANEL_STRINGS.tabs.behavior.tooltip, icon: Sliders },
  { id: 'metrics', label: UI_PANEL_STRINGS.tabs.metrics.label, tooltip: UI_PANEL_STRINGS.tabs.metrics.tooltip, icon: Activity },
  { id: 'logs', label: UI_PANEL_STRINGS.tabs.logs.label, tooltip: UI_PANEL_STRINGS.tabs.logs.tooltip, icon: Terminal }
];

function getEntityDisplayName(id, nodes) {
  if (id === USER_NODE_ID) return 'Users (Entry)';
  const node = nodes.find(n => n.id === id);
  if (!node) return id;
  return getComponentMeta(node.type)?.shortName || WEAPON_REGISTRY[node.type]?.name || node.type;
}

/**
 * Layer 2 unified right-side panel, open strictly when a card or wire is selected.
 * Houses Overview, Behavior, Metrics, and Logs with zero raw JSON.
 */
export function SelectionSidePanel({
  selectedNode = null,
  selectedEdge = null,
  isOpen = undefined,
  animationMode = 'full',
  nodes = [],
  metrics = null,
  nodeHistory = {},
  logSource = null,
  budget = 0,
  currentCost = 0,
  maxPower = 0,
  currentPower = 0,
  initialTab = 'overview',
  activeTab: controlledTab = null,
  onSelectTab = null,
  onClose,
  onSelectNode = null,
  onSetTier,
  onUpdateCount,
  onToggleStateful,
  onUpdateNodeConfig,
  onDeleteNode,
  onRemoveConnection,
  onOpenTutorial = null
}) {
  const [localTab, setLocalTab] = useState(initialTab);
  const activeTab = controlledTab || localTab;
  const lastValidRef = useRef({ node: selectedNode, edge: selectedEdge });
  if (selectedNode || selectedEdge) {
    lastValidRef.current = { node: selectedNode, edge: selectedEdge };
  }

  const shouldShow =
    isOpen !== undefined
      ? Boolean(isOpen && (selectedNode || selectedEdge))
      : Boolean(selectedNode || selectedEdge);
  const { mounted, phase, isExiting, style: presenceStyle } = usePresence(
    shouldShow,
    'panelRight',
    animationMode
  );

  const setActiveTab = (nextTab) => {
    setLocalTab(nextTab);
    if (onSelectTab) onSelectTab(nextTab);
  };

  useEffect(() => {
    if (!controlledTab && initialTab) {
      setLocalTab(initialTab);
    }
  }, [selectedNode?.id, selectedEdge?.from, selectedEdge?.to, initialTab, controlledTab]);

  // Layer 2 rule: unmounts once slide-out finishes when nothing is selected
  if (!mounted) return null;

  const activeNode = selectedNode || (isExiting ? lastValidRef.current.node : null);
  const activeEdge = selectedEdge || (isExiting ? lastValidRef.current.edge : null);

  // --- CARD SELECTION MODE ---
  if (activeNode) {
    const derived = computeInspectorDerived(activeNode, nodes, budget, currentCost);
    if (!derived) return null;

    const { reg, meta } = derived;
    const nodeStatus = metrics?.nodeStatus?.[activeNode.id] || null;
    const nodeMetric = metrics?.nodeMetrics?.[activeNode.id] || null;
    const loadPct = Math.round((nodeStatus?.loadRatio || 0) * 100);
    const errPct = Math.round(((nodeMetric?.errorRate ?? nodeStatus?.errorRate) || 0) * 100);

    const setConfig = (key, value) => {
      sfx.playTurretUpgrade();
      if (onUpdateNodeConfig) {
        onUpdateNodeConfig(activeNode.id, key, value);
      }
    };

    return (
      <aside
        data-testid="selection-side-panel"
        data-selection-kind="card"
        data-presence-state={phase}
        style={{
          ...presenceStyle,
          pointerEvents: isExiting ? 'none' : undefined
        }}
        className="w-[384px] bg-[#141922] border-l border-[#283140] flex flex-col h-full z-20 select-none shrink-0"
      >
        {/* Header */}
        <div className="p-3 border-b border-[#283140] flex items-start justify-between gap-2 bg-[#1A212D]">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5"
              style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
            >
              <ComponentIcon iconName={reg.icon} color={meta.accent} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-bold text-slate-100 truncate">{meta.shortName}</h2>
                <span className="px-1.5 py-0.5 rounded bg-[#10141B] border border-[#283140] text-[10px] font-mono font-bold text-slate-300 tabular-nums">
                  Tier {activeNode.tier || 1}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5">{meta.techTag}</div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onOpenTutorial && (
              <button
                type="button"
                data-testid="inspector-what-is-this"
                onClick={() => onOpenTutorial(activeNode.type)}
                className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-300 hover:text-slate-100"
                title={`What is ${meta.shortName}?`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              data-testid="close-selection-panel"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
              title="Close panel (Esc)"
              aria-label="Close selection panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4 Unified Tabs: Overview, Behavior, Metrics, Logs */}
        <div className="px-3 pt-2.5 pb-2 border-b border-[#283140] bg-[#141922]">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#10141B] border border-[#283140] text-[11px]">
            {PANEL_TABS.map(tab => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`panel-tab-${tab.id}`}
                  aria-selected={active}
                  title={tab.tooltip}
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1.5 px-1 rounded-md font-semibold flex items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body (quick crossfade, zero layout jump) */}
        <div key={activeTab} className="anim-tab-crossfade flex-1 min-h-0 overflow-hidden flex flex-col">
          {activeTab === 'overview' && (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-4 text-xs">
              {/* Compact Live Summary Strip */}
              <div className="grid grid-cols-3 gap-2 font-mono">
                <div
                  className="p-2 rounded-lg bg-[#1A212D] border border-[#283140]"
                  title={UI_PANEL_STRINGS.cardSummaryLabels.load.tooltip}
                >
                  <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.cardSummaryLabels.load.label}</div>
                  <div className={`text-sm font-bold tabular-nums ${
                    nodeStatus?.isUnconnected ? 'text-amber-300' : loadPct > 100 ? 'text-rose-400' : 'text-emerald-300'
                  }`}>
                    {nodeStatus?.isUnconnected ? 'Unwired' : `${loadPct}%`}
                  </div>
                </div>
                <div
                  className="p-2 rounded-lg bg-[#1A212D] border border-[#283140]"
                  title={UI_PANEL_STRINGS.cardSummaryLabels.trafficIn.tooltip}
                >
                  <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.cardSummaryLabels.trafficIn.label}</div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums">
                    {Math.round(nodeMetric?.rpsIn || 0).toLocaleString()}/second
                  </div>
                </div>
                <div
                  className="p-2 rounded-lg bg-[#1A212D] border border-[#283140]"
                  title={UI_PANEL_STRINGS.cardSummaryLabels.errorRate.tooltip}
                >
                  <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.cardSummaryLabels.errorRate.label}</div>
                  <div className={`text-sm font-bold tabular-nums ${errPct > 1 ? 'text-rose-400' : 'text-slate-200'}`}>
                    {errPct}%
                  </div>
                </div>
              </div>

              {reg.inProduction && (
                <div className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140] text-[11px] text-slate-300 leading-relaxed">
                  <strong className="text-slate-100">In production:</strong> {reg.inProduction}
                </div>
              )}

              <ScaleOverviewSection
                selectedNode={activeNode}
                derived={derived}
                budget={budget}
                currentCost={currentCost}
                onSetTier={onSetTier}
                onUpdateCount={onUpdateCount}
              />
            </div>
          )}

          {activeTab === 'behavior' && (
            <div className="flex-1 overflow-y-auto p-3.5 text-xs">
              <BehaviorRulesSection
                selectedNode={activeNode}
                derived={derived}
                onToggleStateful={onToggleStateful}
                setConfig={setConfig}
              />
            </div>
          )}

          {activeTab === 'metrics' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <MetricsPanel
                nodes={nodes}
                metrics={metrics}
                nodeHistory={nodeHistory}
                selectedNodeId={activeNode.id}
                onSelectNode={(id) => id && onSelectNode && onSelectNode(id)}
              />
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="flex-1 min-h-0 flex flex-col">
              <LogsPanel
                logSource={logSource}
                selectedNodeId={activeNode.id}
                nodes={nodes}
              />
            </div>
          )}
        </div>

        {/* Footer Delete Button */}
        <div className="p-3 border-t border-[#283140] bg-[#141922]">
          <button
            type="button"
            data-testid="panel-delete-node"
            title={UI_PANEL_STRINGS.scaleLabels.removeCardTooltip}
            onClick={() => onDeleteNode && onDeleteNode(activeNode.id)}
            className="w-full h-9 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{UI_PANEL_STRINGS.scaleLabels.removeCardLabel}</span>
          </button>
        </div>
      </aside>
    );
  }

  // --- WIRE SELECTION MODE ---
  if (!activeEdge) return null;
  const edgeKey = `${activeEdge.from}->${activeEdge.to}`;
  const fromName = getEntityDisplayName(activeEdge.from, nodes);
  const toName = getEntityDisplayName(activeEdge.to, nodes);
  const fromNode = nodes.find(n => n.id === activeEdge.from) || null;
  const toNode = nodes.find(n => n.id === activeEdge.to) || null;
  const edgeMetric = metrics?.edgeTraffic?.[edgeKey] || activeEdge.telemetry || {};
  const rps = Math.round(edgeMetric.rps || 0);
  const retryRps = Math.round(edgeMetric.retryRps || 0);
  const errorPct = Math.round((edgeMetric.errorRate || 0) * 100);
  const latencyMs = Math.round(edgeMetric.latencyMs || 0);
  const flowKind = edgeMetric.kind || 'DIRECT';

  return (
    <aside
      data-testid="selection-side-panel"
      data-selection-kind="wire"
      data-selected-wire={edgeKey}
      data-presence-state={phase}
      style={{
        ...presenceStyle,
        pointerEvents: isExiting ? 'none' : undefined
      }}
      className="w-[384px] bg-[#141922] border-l border-[#283140] flex flex-col h-full z-20 select-none shrink-0"
    >
      <div className="p-3 border-b border-[#283140] flex items-start justify-between gap-2 bg-[#1A212D]">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Selected Wire
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 text-sm font-bold text-slate-100">
            <span className="truncate">{fromName}</span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{toName}</span>
          </div>
        </div>
        <button
          type="button"
          data-testid="close-selection-panel"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
          title="Close panel (Esc)"
          aria-label="Close selection panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Same 4 Tabs: Overview, Behavior, Metrics, Logs */}
      <div className="px-3 pt-2.5 pb-2 border-b border-[#283140] bg-[#141922]">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#10141B] border border-[#283140] text-[11px]">
          {PANEL_TABS.map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`panel-tab-${tab.id}`}
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 px-1 rounded-md font-semibold flex items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div key={activeTab} className="anim-tab-crossfade flex-1 min-h-0 overflow-hidden flex flex-col">
        {activeTab === 'overview' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div
                className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140]"
                title={UI_PANEL_STRINGS.wireLabels.rps.tooltip}
              >
                <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.wireLabels.rps.label}</div>
                <div className="text-base font-bold text-slate-100 tabular-nums">{rps.toLocaleString()}/s</div>
              </div>
              <div
                className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140]"
                title={UI_PANEL_STRINGS.wireLabels.delay.tooltip}
              >
                <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.wireLabels.delay.label}</div>
                <div className="text-base font-bold text-slate-100 tabular-nums">{latencyMs} ms</div>
              </div>
              <div
                className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140]"
                title={UI_PANEL_STRINGS.wireLabels.errorRate.tooltip}
              >
                <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.wireLabels.errorRate.label}</div>
                <div className={`text-base font-bold tabular-nums ${errorPct > 1 ? 'text-rose-400' : 'text-emerald-300'}`}>
                  {errorPct}%
                </div>
              </div>
              <div
                className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140]"
                title={UI_PANEL_STRINGS.wireLabels.retries.tooltip}
              >
                <div className="text-[10px] text-slate-400 font-sans">{UI_PANEL_STRINGS.wireLabels.retries.label}</div>
                <div className={`text-base font-bold tabular-nums ${retryRps > 0 ? 'text-amber-300' : 'text-slate-300'}`}>
                  +{retryRps.toLocaleString()}/second
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#1A212D] border border-[#283140] space-y-1.5">
              <div className="text-[11px] font-bold text-slate-100">Connection Path</div>
              <div className="text-[11px] text-slate-300">
                Requests leave <strong>{fromName}</strong> and travel directly into <strong>{toName}</strong>.
              </div>
              <div className="text-[10px] font-mono text-slate-400 pt-1">
                Traffic class: {flowKind.replaceAll('_', ' ').toLowerCase()}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'behavior' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-[#1A212D] border border-[#283140] space-y-2">
              <div className="font-bold text-slate-100">Sender &amp; Receiver Controls</div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Flow along this wire is controlled by timeouts, retry limits, circuit breakers, and routing rules on the sending component.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {fromNode && onSelectNode && (
                  <button
                    type="button"
                    onClick={() => onSelectNode(fromNode.id, 'behavior')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#242D3B] hover:bg-[#2F3B4E] border border-[#39465A] text-slate-100 text-[11px] font-semibold"
                  >
                    Open {fromName} Behavior
                  </button>
                )}
                {toNode && onSelectNode && (
                  <button
                    type="button"
                    onClick={() => onSelectNode(toNode.id, 'behavior')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#10141B] hover:bg-[#242D3B] border border-[#283140] text-slate-200 text-[11px] font-semibold"
                  >
                    Open {toName} Behavior
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'metrics' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <MetricsPanel
              nodes={nodes}
              metrics={metrics}
              nodeHistory={nodeHistory}
              selectedNodeId={toNode?.id || fromNode?.id || null}
              onSelectNode={(id) => id && onSelectNode && onSelectNode(id)}
            />
          </div>
        )}

        {activeTab === 'logs' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <LogsPanel
              logSource={logSource}
              selectedNodeId={toNode?.id || fromNode?.id || null}
              nodes={nodes}
            />
          </div>
        )}
      </div>

      {/* Footer Remove Wire Button */}
      <div className="p-3 border-t border-[#283140] bg-[#141922]">
        <button
          type="button"
          data-testid="remove-selected-wire-btn"
          disabled={!onRemoveConnection || activeEdge.implicit}
          onClick={() => {
            if (onRemoveConnection) {
              onRemoveConnection(activeEdge.from, activeEdge.to);
            }
          }}
          className="w-full h-9 rounded-lg bg-rose-950/60 hover:bg-rose-900 disabled:opacity-40 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <Unplug className="w-3.5 h-3.5" />
          <span>{activeEdge.implicit ? 'Default Entry Connection' : 'Remove Wire'}</span>
        </button>
      </div>
    </aside>
  );
}
