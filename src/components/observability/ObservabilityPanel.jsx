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
      className="w-[360px] bg-[#F5F4F0] border-l border-slate-300 flex flex-col h-full z-20 select-none shrink-0"
    >
      <div className="p-3 border-b border-slate-300 flex items-center justify-between bg-[#ECEAE3]">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Observability</h2>
          <div className="text-[10px] font-mono text-slate-600">
            Teaching model (not a benchmark)
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {selectedNodeId && (
            <button
              type="button"
              onClick={onOpenInspector}
              className="px-2 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 border border-blue-300 text-[11px] font-bold text-blue-800 flex items-center gap-1"
            >
              <Sliders className="w-3 h-3" />
              <span>Edit Node</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900"
            title="Close Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top Mode Switcher: Metrics | Logs | Analytics */}
      <div className="px-3 py-2 border-b border-slate-300 bg-[#ECEAE3]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/90 text-[11px]">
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
                    ? 'bg-[#FAF8F4] text-blue-700 shadow-sm border border-slate-300'
                    : 'text-slate-600 hover:text-slate-900'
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
