import React, { useState, useMemo } from 'react';
import {
  X,
  BarChart3,
  TrendingUp,
  PieChart,
  Sparkles,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Activity,
  Terminal
} from 'lucide-react';
import { COMPONENT_SYMBOLS, ARCHITECTURE_STAGES } from '../../constants/architectureSymbols';

function curveLatencyAtLoad(loadRatio) {
  let lat = 11;
  if (loadRatio < 0.75) {
    lat += loadRatio * 22;
  } else if (loadRatio <= 1.0) {
    lat += 25 + (loadRatio - 0.75) * 140;
  } else {
    lat += 80 + (loadRatio - 1.0) * 900;
  }
  return Math.round(lat);
}

export function AnalyticsPanel({
  mission,
  nodes,
  connections,
  metrics,
  selectedNodeId,
  onOpenInspector,
  onClose,
  onChangeDrawerTab = null
}) {
  const [chartTab, setChartTab] = useState('load');
  const [apiKeyInput, setApiKeyInput] = useState(() => {
    try {
      return localStorage.getItem('arch_arsenal_ai_key') || '';
    } catch {
      return '';
    }
  });
  const [keySaved, setKeySaved] = useState(false);

  const stageLoads = useMemo(() => {
    return ARCHITECTURE_STAGES.map(stage => {
      const stageNodes = nodes.filter(n => COMPONENT_SYMBOLS[n.type]?.stage === stage.id);
      if (stageNodes.length === 0) {
        return { ...stage, pct: null, activeCount: 0 };
      }
      const connectedLoads = stageNodes
        .map(n => metrics?.nodeStatus?.[n.id])
        .filter(st => st && !st.isUnconnected)
        .map(st => Math.round((st.loadRatio || 0) * 100));

      const maxPct = connectedLoads.length > 0 ? Math.max(...connectedLoads) : 0;
      const totalReplicas = stageNodes.reduce((sum, n) => sum + (n.count || 1), 0);
      return { ...stage, pct: maxPct, activeCount: totalReplicas };
    });
  }, [nodes, metrics]);

  const peakStage = useMemo(() => {
    const active = stageLoads.filter(s => s.pct !== null);
    if (active.length === 0) return null;
    return active.reduce((best, cur) => (cur.pct > best.pct ? cur : best), active[0]);
  }, [stageLoads]);

  const latencyPath = useMemo(() => {
    const pts = [];
    for (let i = 0; i <= 25; i++) {
      const ratio = i * 0.05;
      const lat = Math.min(260, curveLatencyAtLoad(ratio));
      const x = 32 + (ratio / 1.25) * 240;
      const y = 132 - (lat / 260) * 112;
      pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, []);

  const clampedLoad = Math.min(1.25, Math.max(0.05, metrics?.serverLoad || 0.3));
  const clampedLat = Math.min(260, metrics?.latencyMs || 25);
  const dotX = 32 + (clampedLoad / 1.25) * 240;
  const dotY = 132 - (clampedLat / 260) * 112;

  const grossRps = mission?.targetRps || 1000;
  const botBlocked = Math.round(metrics?.botFiltered || 0);
  const staticSaved = Math.round(metrics?.staticOffloaded || 0);
  const readAfterEdge = Math.max(0, grossRps * (mission?.trafficProfile?.read || 0.7) - staticSaved * 0.3);
  const cacheSaved = Math.round(readAfterEdge * (metrics?.cacheHitRate || 0));
  const costPer1kRps = grossRps > 0 ? ((metrics?.totalCost || 0) / (grossRps / 1000)).toFixed(0) : 0;

  const handleSaveKey = (e) => {
    e.preventDefault();
    try {
      localStorage.setItem('arch_arsenal_ai_key', apiKeyInput.trim());
      setKeySaved(true);
      setTimeout(() => setKeySaved(false), 2000);
    } catch {}
  };

  return (
    <aside className="w-[340px] bg-[#F5F4F0] border-l border-slate-300 flex flex-col h-full z-20 select-none shrink-0">
      <div className="p-3.5 border-b border-slate-300 flex items-center justify-between bg-[#ECEAE3]">
        <div>
          <h2 className="text-sm font-bold text-slate-900">System Analytics</h2>
          <div className="text-[11px] text-slate-600">Teaching model (not a benchmark)</div>
        </div>
        <div className="flex items-center gap-1.5">
          {selectedNodeId && (
            <button
              type="button"
              onClick={onOpenInspector}
              className="px-2 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 border border-blue-300 text-[11px] font-bold text-blue-800 flex items-center gap-1"
              title="Edit selected node"
            >
              <Sliders className="w-3 h-3" />
              <span>Edit Node</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900 transition-colors"
            title="Close Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {onChangeDrawerTab && (
        <div className="px-3.5 pt-2.5 bg-[#ECEAE3]">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/90 text-[11px]">
            {[
              { id: 'metrics', label: 'Metrics', icon: Activity },
              { id: 'logs', label: 'Logs', icon: Terminal },
              { id: 'analytics', label: 'Overview', icon: BarChart3 }
            ].map(tab => {
              const Icon = tab.icon;
              const active = tab.id === 'analytics';
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeDrawerTab(tab.id)}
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
      )}

      <div className="px-3.5 pt-2.5 pb-2 border-b border-slate-300 bg-[#ECEAE3]">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-200/90 text-[11px]">
          {[
            { id: 'load', label: 'Load', icon: BarChart3 },
            { id: 'latency', label: 'Curve', icon: TrendingUp },
            { id: 'savings', label: 'Offload', icon: PieChart },
            { id: 'ai', label: 'AI', icon: Sparkles }
          ].map(tab => {
            const Icon = tab.icon;
            const active = chartTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChartTab(tab.id)}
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

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {chartTab === 'load' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Layer Saturation (%)</span>
                <span className="text-[10px] font-mono text-amber-700 font-semibold">
                  Danger &gt; 80%
                </span>
              </div>

              <div className="space-y-2.5">
                {stageLoads.map(stage => {
                  const pct = stage.pct;
                  const isMissing = pct === null;
                  const barWidth = isMissing ? 0 : Math.min(100, Math.max(4, pct));
                  const barColor =
                    pct > 100
                      ? 'bg-rose-500'
                      : pct > 78
                      ? 'bg-amber-500'
                      : stage.dotClass;

                  return (
                    <div key={stage.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
                          <span>{stage.shortTitle}</span>
                          {stage.activeCount > 0 && (
                            <span className="text-[10px] font-mono text-slate-500">
                              ({stage.activeCount}×)
                            </span>
                          )}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            isMissing
                              ? 'text-slate-400'
                              : pct > 100
                              ? 'text-rose-600'
                              : pct > 78
                              ? 'text-amber-600'
                              : 'text-emerald-700'
                          }`}
                        >
                          {isMissing ? 'None' : `${pct}%`}
                        </span>
                      </div>

                      <div className="relative w-full h-3 rounded-md bg-slate-200 overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 border-r border-dashed border-amber-600 z-10"
                          style={{ left: '80%' }}
                        />
                        {!isMissing && (
                          <div
                            className={`h-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {peakStage && (
              <div
                className={`p-3.5 rounded-xl border-2 space-y-1 ${
                  peakStage.pct > 100
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : peakStage.pct > 78
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {peakStage.pct > 100 ? (
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  )}
                  <span>
                    {peakStage.pct > 100
                      ? `Bottleneck at ${peakStage.title} (${peakStage.pct}%)`
                      : `Highest Load: ${peakStage.title} (${peakStage.pct}%)`}
                  </span>
                </div>
                <p className="text-[11px] opacity-90 leading-relaxed">
                  {peakStage.pct > 100
                    ? `This stage is saturated above capacity. Open Metrics & Logs and click nodes to investigate bottlenecks.`
                    : `Headroom is healthy at current traffic. Remember stress waves can push demand higher!`}
                </p>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Goodput &amp; Retry Flow</span>
                {metrics?.circuitBreakerState && metrics.circuitBreakerState !== 'CLOSED' && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-800 font-mono text-[9px] font-bold">
                    BREAKER {metrics.circuitBreakerState}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-[#EDF1F7] border border-slate-200">
                  <span className="text-[9px] text-slate-500 block">GOODPUT</span>
                  <span className="font-bold text-emerald-700">
                    {(metrics?.goodput ?? mission?.targetRps ?? 0).toLocaleString()}/s
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#EDF1F7] border border-slate-200">
                  <span className="text-[9px] text-slate-500 block">SUCCESS RATE</span>
                  <span className={`font-bold ${(metrics?.successRate ?? 1) < 0.9 ? 'text-rose-600' : 'text-slate-900'}`}>
                    {Math.round((metrics?.successRate ?? 1) * 100)}%
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#EDF1F7] border border-slate-200">
                  <span className="text-[9px] text-slate-500 block">ATTEMPTS</span>
                  <span className={`font-bold ${(metrics?.attemptMultiplier ?? 1) > 1.2 ? 'text-rose-600' : 'text-slate-800'}`}>
                    {(metrics?.attemptMultiplier ?? 1).toFixed(2)}× ({(metrics?.totalAttemptsRps ?? mission?.targetRps ?? 0).toLocaleString()}/s)
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#EDF1F7] border border-slate-200">
                  <span className="text-[9px] text-slate-500 block">CONN POOL (IN-FLIGHT)</span>
                  <span className={`font-bold ${(metrics?.connectionPoolLoad ?? 0) > 1.0 ? 'text-rose-600' : 'text-slate-800'}`}>
                    {(metrics?.inFlightConnections ?? 0).toLocaleString()}/{(metrics?.maxConnections ?? 0).toLocaleString()} ({Math.round((metrics?.connectionPoolLoad ?? 0) * 100)}%)
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#EDF1F7] border border-slate-200">
                  <span className="text-[9px] text-slate-500 block">TIMEOUT / RETRIES</span>
                  <span className="font-bold text-slate-800">
                    {metrics?.timeoutMs ?? 2000}ms · {metrics?.maxRetries ?? 0}×
                  </span>
                </div>
              </div>
              {((metrics?.shedRps || 0) > 0 || (metrics?.rejectedByBreakerRps || 0) > 0 || (metrics?.duplicateCharges || 0) > 0) && (
                <div className="text-[10px] font-mono space-y-0.5 pt-1 border-t border-slate-200">
                  {(metrics?.shedRps || 0) > 0 && (
                    <div className="text-amber-700">Load shed at door: {metrics.shedRps.toLocaleString()}/s</div>
                  )}
                  {(metrics?.rejectedByBreakerRps || 0) > 0 && (
                    <div className="text-amber-700">Breaker rejected: {metrics.rejectedByBreakerRps.toLocaleString()}/s</div>
                  )}
                  {(metrics?.duplicateCharges || 0) > 0 && (
                    <div className="text-rose-600 font-bold">
                      Duplicate charges: {metrics.duplicateCharges.toLocaleString()}/s (missing Idempotency Key!)
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {chartTab === 'latency' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Queueing Latency Curve</span>
                <span className="font-mono text-xs font-bold text-blue-700">
                  {metrics?.hasBrokenPath ? 'ERR' : `${metrics?.latencyMs} ms`}
                </span>
              </div>

              <svg viewBox="0 0 290 155" className="w-full h-40 bg-[#EDF1F7] rounded-lg border border-slate-300">
                <line x1="32" y1="20" x2="32" y2="132" stroke="#94A3B8" strokeWidth="1" />
                <line x1="32" y1="132" x2="275" y2="132" stroke="#94A3B8" strokeWidth="1" />

                <line
                  x1="32"
                  y1={132 - (60 / 260) * 112}
                  x2="275"
                  y2={132 - (60 / 260) * 112}
                  stroke="#059669"
                  strokeDasharray="4 4"
                  strokeWidth="1.2"
                />
                <text x="36" y={132 - (60 / 260) * 112 - 4} fill="#059669" fontSize="8" fontFamily="monospace" fontWeight="bold">
                  60ms SLA Target
                </text>

                <line
                  x1={32 + (1 / 1.25) * 240}
                  y1="20"
                  x2={32 + (1 / 1.25) * 240}
                  y2="132"
                  stroke="#E11D48"
                  strokeDasharray="3 3"
                  strokeWidth="1.2"
                />
                <text x={32 + (1 / 1.25) * 240 - 24} y="28" fill="#E11D48" fontSize="8" fontFamily="monospace" fontWeight="bold">
                  100% Cap
                </text>

                <path d={latencyPath} fill="none" stroke="#4F46E5" strokeWidth="2.2" />

                <circle
                  cx={dotX}
                  cy={dotY}
                  r="6"
                  fill={clampedLat > 100 ? '#E11D48' : '#2563EB'}
                  stroke="#FAF8F4"
                  strokeWidth="2"
                />

                <text x="32" y="146" fill="#475569" fontSize="8" fontFamily="monospace">0%</text>
                <text x="145" y="146" fill="#475569" fontSize="8" fontFamily="monospace">CPU Load</text>
                <text x="250" y="146" fill="#475569" fontSize="8" fontFamily="monospace">125%</text>
                <text x="6" y="25" fill="#475569" fontSize="8" fontFamily="monospace">260ms</text>
                <text x="8" y="132" fill="#475569" fontSize="8" fontFamily="monospace">0ms</text>
              </svg>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                Notice the sharp bend after <strong>80% load</strong>: in M/M/1 queueing models,
                wait times grow exponentially as servers run out of spare CPU headroom.
              </p>
            </div>
          </div>
        )}

        {chartTab === 'savings' && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
              <div className="font-bold text-slate-900">Traffic Saved Before Database</div>
              <div className="space-y-2 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-600">Incoming User Traffic</span>
                  <span className="font-mono font-bold text-slate-900">
                    {grossRps.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Bots Blocked (WAF)</span>
                  <span className="font-mono font-bold text-rose-600">
                    -{botBlocked.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Static Offloaded (CDN / S3)</span>
                  <span className="font-mono font-bold text-sky-600">
                    -{staticSaved.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cache Hits (Redis / Search)</span>
                  <span className="font-mono font-bold text-amber-600">
                    -{cacheSaved.toLocaleString()}/s ({Math.round((metrics?.cacheHitRate || 0) * 100)}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] text-amber-800 font-bold block">COST / 1K RPS</span>
                <span className="text-base font-bold text-slate-900">${costPer1kRps}</span>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <span className="text-[10px] text-indigo-800 font-bold block">ACTIVE LINKS</span>
                <span className="text-base font-bold text-indigo-700">{connections.length}</span>
              </div>
            </div>
          </div>
        )}

        {chartTab === 'ai' && (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-1.5">
              <div className="font-bold text-indigo-950 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>AI Architecture Coach (Ready)</span>
              </div>
              <p className="text-[11px] text-indigo-900 leading-relaxed">
                Connect your API key later to ask an AI mentor why your design bottlenecks and get
                real-time architectural feedback.
              </p>
            </div>

            <form onSubmit={handleSaveKey} className="p-3.5 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2.5">
              <label className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                <span>Provider API Key (Stored Locally)</span>
              </label>
              <input
                type="password"
                placeholder="sk-... or AIza..."
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                className="w-full bg-[#F5F4F0] border border-slate-300 rounded-lg px-2.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                className="tactile-btn-blue w-full h-8 rounded-lg text-xs font-bold"
              >
                {keySaved ? 'Key Saved Locally ✓' : 'Save API Key'}
              </button>
            </form>

            <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
              <div className="text-[10px] font-mono uppercase text-slate-500 font-bold">
                Live Context Ready to Send
              </div>
              <div className="text-[11px] font-mono text-slate-700">
                Nodes: {nodes.length} · Links: {connections.length} · Ping: {metrics?.latencyMs}ms
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
