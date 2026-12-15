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
    <aside className="w-[340px] bg-[#141922] border-l border-[#283140] flex flex-col h-full z-20 select-none shrink-0">
      <div className="p-3.5 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
        <div>
          <h2 className="text-sm font-bold text-slate-100">System Analytics</h2>
          <div className="text-[11px] text-slate-400">Teaching model (not a benchmark)</div>
        </div>
        <div className="flex items-center gap-1.5">
          {selectedNodeId && (
            <button
              type="button"
              onClick={onOpenInspector}
              className="px-2 py-1 rounded-lg bg-[#242D3B] hover:bg-[#2F3B4D] border border-[#39465A] text-[11px] font-bold text-slate-100 flex items-center gap-1"
              title="Edit selected node"
            >
              <Sliders className="w-3 h-3 text-[#60A5FA]" />
              <span>Edit Node</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100 transition-colors"
            title="Close Panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {onChangeDrawerTab && (
        <div className="px-3.5 pt-2.5 bg-[#141922]">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#10141B] border border-[#283140] text-[11px]">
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
      )}

      <div className="px-3.5 pt-2.5 pb-2 border-b border-[#283140] bg-[#141922]">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#10141B] border border-[#283140] text-[11px]">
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

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {chartTab === 'load' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100">Layer Saturation (%)</span>
                <span className="text-[10px] font-mono text-amber-400 font-semibold">
                  Danger &gt; 80%
                </span>
              </div>

              <div className="space-y-2.5">
                {stageLoads.map(stage => {
                  const pct = stage.pct;
                  const isMissing = pct === null;
                  const barWidth = isMissing ? 0 : Math.min(100, Math.max(4, pct));
                  const barBgStyle =
                    pct > 100
                      ? 'var(--status-danger)'
                      : pct > 78
                      ? 'var(--status-warn)'
                      : stage.color;

                  return (
                    <div key={stage.id} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.color }} />
                          <span>{stage.shortTitle}</span>
                          {stage.activeCount > 0 && (
                            <span className="text-[10px] font-mono text-slate-400">
                              ({stage.activeCount}×)
                            </span>
                          )}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            isMissing
                              ? 'text-slate-500'
                              : pct > 100
                              ? 'text-rose-400'
                              : pct > 78
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                          }`}
                        >
                          {isMissing ? 'None' : `${pct}%`}
                        </span>
                      </div>

                      <div className="relative w-full h-3 rounded-md bg-[#10141B] overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 border-r border-dashed border-amber-400/70 z-10"
                          style={{ left: '80%' }}
                        />
                        {!isMissing && (
                          <div
                            className="w-full h-full scale-bar-fill"
                            style={{
                              transform: `scaleX(${Math.max(0, Math.min(1, barWidth / 100))})`,
                              backgroundColor: barBgStyle
                            }}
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
                className={`p-3.5 rounded-xl border space-y-1 ${
                  peakStage.pct > 100
                    ? 'bg-rose-950/50 border-rose-500/50 text-rose-200'
                    : peakStage.pct > 78
                    ? 'bg-amber-950/50 border-amber-500/50 text-amber-200'
                    : 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  {peakStage.pct > 100 ? (
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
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

            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100">Goodput &amp; Retry Flow</span>
                {metrics?.circuitBreakerState && metrics.circuitBreakerState !== 'CLOSED' && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-950/70 border border-amber-500/50 text-amber-300 font-mono text-[9px] font-bold">
                    BREAKER {metrics.circuitBreakerState}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-[#10141B] border border-[#283140]" title="Useful requests completed without error each second.">
                  <span className="text-[9px] text-slate-400 block">DELIVERED (GOODPUT)</span>
                  <span className="font-bold text-emerald-400">
                    {(metrics?.goodput ?? mission?.targetRps ?? 0).toLocaleString()}/s
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#10141B] border border-[#283140]" title="Percentage of requests that completed without errors.">
                  <span className="text-[9px] text-slate-400 block">SUCCESS RATE</span>
                  <span className={`font-bold ${(metrics?.successRate ?? 1) < 0.9 ? 'text-rose-400' : 'text-slate-100'}`}>
                    {Math.round((metrics?.successRate ?? 1) * 100)}%
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#10141B] border border-[#283140]" title="Total attempts sent per incoming request including automatic retries.">
                  <span className="text-[9px] text-slate-400 block">REQUEST ATTEMPTS</span>
                  <span className={`font-bold ${(metrics?.attemptMultiplier ?? 1) > 1.2 ? 'text-rose-400' : 'text-slate-200'}`}>
                    {(metrics?.attemptMultiplier ?? 1).toFixed(2)}× ({(metrics?.totalAttemptsRps ?? mission?.targetRps ?? 0).toLocaleString()}/s)
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#10141B] border border-[#283140]" title="Active in-flight worker connections compared against connection capacity.">
                  <span className="text-[9px] text-slate-400 block">CONNECTION POOL (IN-FLIGHT)</span>
                  <span className={`font-bold ${(metrics?.connectionPoolLoad ?? 0) > 1.0 ? 'text-rose-400' : 'text-slate-200'}`}>
                    {(metrics?.inFlightConnections ?? 0).toLocaleString()}/{(metrics?.maxConnections ?? 0).toLocaleString()} ({Math.round((metrics?.connectionPoolLoad ?? 0) * 100)}%)
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-[#10141B] border border-[#283140]" title="Configured request timeout wait and maximum retry limit.">
                  <span className="text-[9px] text-slate-400 block">TIMEOUT AND RETRIES</span>
                  <span className="font-bold text-slate-200">
                    {metrics?.timeoutMs ?? 2000} ms · {metrics?.maxRetries ?? 0} retries
                  </span>
                </div>
              </div>
              {((metrics?.shedRps || 0) > 0 || (metrics?.rejectedByBreakerRps || 0) > 0 || (metrics?.duplicateCharges || 0) > 0) && (
                <div className="text-[10px] font-mono space-y-0.5 pt-1 border-t border-[#283140]">
                  {(metrics?.shedRps || 0) > 0 && (
                    <div className="text-amber-300">Load shed at door: {metrics.shedRps.toLocaleString()}/s</div>
                  )}
                  {(metrics?.rejectedByBreakerRps || 0) > 0 && (
                    <div className="text-amber-300">Breaker rejected: {metrics.rejectedByBreakerRps.toLocaleString()}/s</div>
                  )}
                  {(metrics?.duplicateCharges || 0) > 0 && (
                    <div className="text-rose-400 font-bold">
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
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-100">Queueing Latency Curve</span>
                <span className="font-mono text-xs font-bold text-[#2DD4BF]">
                  {metrics?.hasBrokenPath ? 'ERR' : `${metrics?.latencyMs} ms`}
                </span>
              </div>

              <svg viewBox="0 0 290 155" className="w-full h-40 bg-[#10141B] rounded-lg border border-[#283140]">
                <line x1="32" y1="20" x2="32" y2="132" stroke="#39465A" strokeWidth="1" />
                <line x1="32" y1="132" x2="275" y2="132" stroke="#39465A" strokeWidth="1" />

                <line
                  x1="32"
                  y1={132 - (60 / 260) * 112}
                  x2="275"
                  y2={132 - (60 / 260) * 112}
                  stroke="#34D399"
                  strokeDasharray="4 4"
                  strokeWidth="1.2"
                />
                <text x="36" y={132 - (60 / 260) * 112 - 4} fill="#34D399" fontSize="8" fontFamily="monospace" fontWeight="bold">
                  60 ms Service Goal (SLO)
                </text>

                <line
                  x1={32 + (1 / 1.25) * 240}
                  y1="20"
                  x2={32 + (1 / 1.25) * 240}
                  y2="132"
                  stroke="#FB7185"
                  strokeDasharray="3 3"
                  strokeWidth="1.2"
                />
                <text x={32 + (1 / 1.25) * 240 - 24} y="28" fill="#FB7185" fontSize="8" fontFamily="monospace" fontWeight="bold">
                  100% Cap
                </text>

                <path d={latencyPath} fill="none" stroke="var(--cat-compute)" strokeWidth="2.2" />

                <circle
                  cx={dotX}
                  cy={dotY}
                  r="6"
                  fill={clampedLat > 100 ? 'var(--status-danger)' : 'var(--cat-network)'}
                  stroke="#0D1117"
                  strokeWidth="2"
                />

                <text x="32" y="146" fill="#94A3B8" fontSize="8" fontFamily="monospace">0%</text>
                <text x="145" y="146" fill="#94A3B8" fontSize="8" fontFamily="monospace">CPU Load</text>
                <text x="250" y="146" fill="#94A3B8" fontSize="8" fontFamily="monospace">125%</text>
                <text x="6" y="25" fill="#94A3B8" fontSize="8" fontFamily="monospace">260ms</text>
                <text x="8" y="132" fill="#94A3B8" fontSize="8" fontFamily="monospace">0ms</text>
              </svg>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Notice the sharp bend after <strong className="text-slate-200">80% load</strong>: in M/M/1 queueing models,
                wait times grow exponentially as servers run out of spare CPU headroom.
              </p>
            </div>
          </div>
        )}

        {chartTab === 'savings' && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2.5">
              <div className="font-bold text-slate-100">Traffic Saved Before Database</div>
              <div className="space-y-2 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Incoming User Traffic</span>
                  <span className="font-mono font-bold text-slate-100">
                    {grossRps.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bots Blocked (Web Firewall)</span>
                  <span className="font-mono font-bold text-rose-400">
                    -{botBlocked.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Static Offloaded (Content Network / Object Store)</span>
                  <span className="font-mono font-bold text-[#2DD4BF]">
                    -{staticSaved.toLocaleString()}/s
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Cache Hits (In-Memory Cache / Search)</span>
                  <span className="font-mono font-bold text-[#FACC15]">
                    -{cacheSaved.toLocaleString()}/s ({Math.round((metrics?.cacheHitRate || 0) * 100)}%)
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono">
              <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140]" title="Estimated dollars spent per 1,000 requests per second handled.">
                <span className="text-[10px] text-amber-400 font-bold block">COST PER 1,000 REQUESTS/SECOND</span>
                <span className="text-base font-bold text-slate-100">${costPer1kRps}</span>
              </div>
              <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140]">
                <span className="text-[10px] text-[#2DD4BF] font-bold block">ACTIVE LINKS</span>
                <span className="text-base font-bold text-slate-100">{connections.length}</span>
              </div>
            </div>
          </div>
        )}

        {chartTab === 'ai' && (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#39465A] space-y-1.5">
              <div className="font-bold text-slate-100 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
                <span>AI Architecture Coach (Ready)</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Connect your API key later to ask an AI mentor why your design bottlenecks and get
                real-time architectural feedback.
              </p>
            </div>

            <form onSubmit={handleSaveKey} className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2.5">
              <label className="text-[11px] font-bold text-slate-100 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#60A5FA]" />
                <span>Provider API Key (Stored Locally)</span>
              </label>
              <input
                type="password"
                placeholder="sk-... or AIza..."
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-[#60A5FA]"
              />
              <button
                type="submit"
                className="tactile-btn-blue w-full h-8 rounded-lg text-xs font-bold"
              >
                {keySaved ? 'Key Saved Locally ✓' : 'Save API Key'}
              </button>
            </form>

            <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
              <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                Live Context Ready to Send
              </div>
              <div className="text-[11px] font-mono text-slate-300">
                Nodes: {nodes.length} · Links: {connections.length} · Ping: {metrics?.latencyMs}ms
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
