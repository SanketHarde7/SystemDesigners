import React from 'react';
import { X, Sliders, Activity, Terminal, BarChart3 } from 'lucide-react';
import { LogsPanel } from './LogsPanel';
import { MetricsPanel } from './MetricsPanel';
import { AnalyticsPanel } from '../analytics/AnalyticsPanel';

export function ObservabilityPanel({
  activeTab = 'metrics',
  onChangeTab,
  mission,
  nodes = [],
  connections = [],
  metrics = {},
  nodeHistory = {},
  logSource,
  selectedNodeId = null,
  onSelectNode,
  onOpenInspector,
  onClose
}) {
  const selectedMetrics = selectedNodeId ? metrics?.nodeMetrics?.[selectedNodeId] : null;
  const selectedNodeService = selectedMetrics?.service || null;

  if (activeTab === 'analytics') {
    return (
      <AnalyticsPanel
        mission={mission}
        nodes={nodes}
        connections={connections}
        metrics={metrics}
        selectedNodeId={selectedNodeId}
        onOpenInspector={onOpenInspector}
        onClose={onClose}
        activeDrawerTab="analytics"
        onChangeDrawerTab={onChangeTab}
      />
    );
  }

  return (
    <aside
      data-observability-drawer="true"
      className="w-[360px] bg-[#141922] border-l border-[#283140] flex flex-col h-full z-20 select-none shrink-0"
    >
      <div className="p-3 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
        <div>
          <h2 className="text-sm font-bold text-slate-100">Observability</h2>
          <div className="text-[10px] font-mono text-slate-400">
            Teaching model (not a benchmark)
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {selectedNodeId && (
            <button
              type="button"
              onClick={onOpenInspector}
              className="px-2 py-1 rounded-lg bg-[#242D3B] hover:bg-[#2F3B4D] border border-[#39465A] text-[11px] font-bold text-slate-100 flex items-center gap-1"
            >
              <Sliders className="w-3 h-3 text-[#60A5FA]" />
              <span>Edit Node</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
            title="Close Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top Mode Switcher: Metrics | Logs | Analytics */}
      <div className="px-3 py-2 border-b border-[#283140] bg-[#141922]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#10141B] border border-[#283140] text-[11px]">
          {[
            { id: 'metrics', label: 'Metrics', icon: Activity },
            { id: 'logs', label: 'Logs', icon: Terminal },
            { id: 'analytics', label: 'Overview', icon: BarChart3 }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab && onChangeTab(tab.id)}
                className={`py-1.5 rounded-lg font-bold flex items-center justify-center gap-1 transition-all ${
                  active
                    ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 p-3 flex flex-col">
        {activeTab === 'logs' ? (
          <LogsPanel
            logSource={logSource}
            selectedNodeId={selectedNodeId}
            selectedNodeService={selectedNodeService}
            onClearNodeFilter={() => onSelectNode && onSelectNode(null)}
            hideDisclaimer
          />
        ) : (
          <MetricsPanel
            nodes={nodes}
            metrics={metrics}
            nodeHistory={nodeHistory}
            selectedNodeId={selectedNodeId}
            onSelectNode={onSelectNode}
            hideDisclaimer
          />
        )}
      </div>
    </aside>
  );
}
