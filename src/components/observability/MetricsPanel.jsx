import React from 'react';
import { Activity, X } from 'lucide-react';
import { getCategoryToken } from '../../constants/themeTokens';

function MiniSparkline({ points = [], series = [], height = 62, unit = '', minMaxOverride = null }) {
  const width = 260;
  const padX = 8;
  const padY = 8;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const allVals = [];
  points.forEach(p => {
    series.forEach(s => {
      const v = Number(p[s.key] ?? 0);
      if (Number.isFinite(v)) allVals.push(v);
    });
  });

  const maxRaw = minMaxOverride?.max ?? (allVals.length > 0 ? Math.max(...allVals, 1) : 1);
  const maxVal = maxRaw <= 0 ? 1 : maxRaw;

  const buildPath = key => {
    if (points.length === 0) return '';
    return points
      .map((p, idx) => {
        const x =
          points.length === 1
            ? padX + plotW / 2
            : padX + (idx / Math.max(1, points.length - 1)) * plotW;
        const val = Math.max(0, Number(p[key] ?? 0));
        const y = padY + plotH - Math.min(1, val / maxVal) * plotH;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
        <div className="flex items-center gap-2">
          {series.map(s => (
            <span key={s.key} className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.label}</span>
            </span>
          ))}
        </div>
        <span>max {Math.round(maxRaw).toLocaleString()}{unit}</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-12 bg-[#10141B] rounded-lg border border-[#283140]"
      >
        <line x1={padX} y1={padY + plotH} x2={width - padX} y2={padY + plotH} stroke="#283140" strokeWidth="1" />
        <line x1={padX} y1={padY + plotH / 2} x2={width - padX} y2={padY + plotH / 2} stroke="#283140" strokeDasharray="3 3" strokeWidth="1" />
        {series.map(s => {
          const d = buildPath(s.key);
          if (!d) return null;
          return <path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" />;
        })}
      </svg>
    </div>
  );
}

export function MetricsPanel({
  nodes = [],
  metrics = {},
  nodeHistory = {},
  selectedNodeId = null,
  onSelectNode,
  hideDisclaimer = false
}) {
  const nodeMetricsMap = metrics?.nodeMetrics || {};
  const orderedNodes = Object.values(nodeMetricsMap).sort((a, b) =>
    (b.saturationPct || 0) - (a.saturationPct || 0) || (b.rpsIn || 0) - (a.rpsIn || 0)
  );

  const selectedMetrics = selectedNodeId ? nodeMetricsMap[selectedNodeId] : null;
  const selectedSeries = selectedNodeId
    ? (nodeHistory[selectedNodeId] && nodeHistory[selectedNodeId].length > 0
        ? nodeHistory[selectedNodeId]
        : selectedMetrics
          ? [{ t: 1, ...selectedMetrics }]
          : [])
    : [];

  return (
    <div className="flex flex-col h-full gap-2.5 text-xs" data-metrics-panel="true">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 font-bold text-slate-100">
          <Activity className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Per-Node Metrics</span>
        </div>
        {!hideDisclaimer && (
          <span className="text-[10px] font-mono text-slate-400">
            Teaching model (not a benchmark)
          </span>
        )}
      </div>

      {/* Node Selector Strip */}
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => onSelectNode && onSelectNode(null)}
          className={`px-2 py-1 rounded-md border text-[10px] font-mono font-bold whitespace-nowrap ${
            !selectedNodeId
              ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
              : 'bg-[#1A212D] text-slate-300 border-[#283140] hover:border-[#39465A]'
          }`}
        >
          All Nodes
        </button>
        {nodes.map(n => {
          const nm = nodeMetricsMap[n.id];
          const label = nm?.service || n.id;
          const active = selectedNodeId === n.id;
          const cat = getCategoryToken(n.type);
          const isZeroTraffic = (nm?.rpsIn || 0) <= 0;
          const isCompute = n.type === 'SERVER' || n.type === 'LAMBDA';
          const errBadge =
            !isZeroTraffic &&
            ((nm?.errorRate || 0) > 0.05 ||
              (nm?.cpuPct || 0) > 105 ||
              (nm?.poolPct || 0) > 95 ||
              (isCompute && ((metrics?.timeoutRate || 0) > 0.02 || (metrics?.attemptMultiplier || 1) > 1.15)));
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectNode && onSelectNode(n.id)}
              style={active ? { borderColor: cat.color } : undefined}
              className={`px-2 py-1 rounded-md border text-[10px] font-mono font-bold whitespace-nowrap flex items-center gap-1 ${
                active
                  ? 'bg-[#242D3B] text-slate-100'
                  : errBadge
                    ? 'bg-rose-950/60 text-rose-300 border-rose-500/50'
                    : isZeroTraffic
                      ? 'bg-amber-950/60 text-amber-300 border-amber-500/50'
                      : 'bg-[#1A212D] text-slate-300 border-[#283140] hover:border-[#39465A]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {selectedMetrics ? (
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#1A212D] border border-[#39465A]">
            <span className="font-mono font-bold text-slate-100 flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: getCategoryToken(selectedMetrics.nodeType).color }}
              />
              <span>{selectedMetrics.service}</span>
            </span>
            {onSelectNode && (
              <button
                type="button"
                onClick={() => onSelectNode(null)}
                className="text-[10px] font-bold text-[#60A5FA] hover:text-sky-200 inline-flex items-center gap-0.5"
              >
                <X className="w-3 h-3" />
                <span>Overview</span>
              </button>
            )}
          </div>

          {/* 4 Numeric KPI Tiles (Strictly 0 when rpsIn === 0) */}
          <div className="grid grid-cols-2 gap-2 font-mono">
            <div
              className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]"
              title="Incoming requests received and outgoing requests forwarded per second."
            >
              <span className="text-[9px] text-slate-400 block">INCOMING / OUTGOING</span>
              <span className="text-sm font-bold text-slate-100">
                {selectedMetrics.rpsIn.toLocaleString()}/s · {selectedMetrics.rpsOut.toLocaleString()}/s
              </span>
            </div>

            <div
              className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]"
              title="Percentage of incoming requests failing or timing out here."
            >
              <span className="text-[9px] text-slate-400 block">FAILURE PERCENTAGE</span>
              <span
                className={`text-sm font-bold ${
                  selectedMetrics.errorRate > 0.05 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {selectedMetrics.rpsIn === 0 ? '0%' : `${Math.round(selectedMetrics.errorRate * 100)}%`}
              </span>
            </div>

            <div
              className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]"
              title="Response time for typical 50%, slow 5%, and slowest 1% of requests."
            >
              <span className="text-[9px] text-slate-400 block">RESPONSE SPEED (MEDIAN · 5% · SLOWEST 1%)</span>
              <span className="text-[11px] font-bold text-slate-100">
                {selectedMetrics.p50Ms} / {selectedMetrics.p95Ms} / {selectedMetrics.p99Ms} ms
              </span>
            </div>

            <div
              className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]"
              title="Current processor or memory usage saturation percentage."
            >
              <span className="text-[9px] text-slate-400 block">
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? 'PROCESSOR / HIT RATE'
                  : selectedMetrics.nodeType === 'MESSAGE_QUEUE'
                    ? 'PROCESSOR / QUEUE DEPTH'
                    : selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA'
                      ? 'PROCESSOR / CONNECTION POOL'
                      : 'SATURATION'}
              </span>
              <span className="text-[11px] font-bold text-slate-100">
                {selectedMetrics.cpuPct}%
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? ` · ${Math.round((selectedMetrics.cacheHitRate || 0) * 100)}% hit rate${
                      (selectedMetrics.cacheEvictionsRps || 0) > 0
                        ? ` · ${selectedMetrics.cacheEvictionsRps.toLocaleString()} evictions per second`
                        : ''
                    }`
                  : selectedMetrics.nodeType === 'MESSAGE_QUEUE'
                    ? ` · ${selectedMetrics.queueDepth.toLocaleString()}`
                    : selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA'
                      ? ` · ${selectedMetrics.poolPct}% pool`
                      : ''}
              </span>
            </div>
          </div>

          {/* Per-Replica Load Skew Strip (if unbalanced) */}
          {selectedMetrics.instanceLoadsPct?.length > 1 && (
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-amber-500/50 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="font-bold text-amber-300">Instance CPU Skew</span>
                <span className="font-bold text-rose-400">{selectedMetrics.replicaSkewPct}% delta</span>
              </div>
              <div className="space-y-1">
                {selectedMetrics.instanceLoadsPct.map((pct, i) => (
                  <div key={i} className="flex items-center gap-2 text-[10px] font-mono">
                    <span className="w-8 text-slate-400">#{i + 1}</span>
                    <div className="flex-1 h-2 rounded-full bg-[#10141B] overflow-hidden">
                      <div
                        className={`h-full ${pct > 100 ? 'bg-rose-500' : 'bg-emerald-400'}`}
                        style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-bold text-slate-200">{pct}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA') &&
            selectedMetrics.rpsIn > 0 &&
            ((metrics?.attemptMultiplier || 1) > 1.05 ||
              (metrics?.timeoutRate || 0) > 0.01 ||
              selectedMetrics.poolPct > 50) && (
              <div
                data-retry-metrics="true"
                className={`p-2.5 rounded-xl border font-mono text-[10px] flex flex-wrap items-center justify-between gap-2 ${
                  (metrics?.timeoutRate || 0) > 0.05 ||
                  (metrics?.attemptMultiplier || 1) > 1.2 ||
                  selectedMetrics.poolPct > 95
                    ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                    : 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                }`}
              >
                <span>Timeout {metrics?.timeoutMs ?? 2000}ms</span>
                <span>504 {Math.round((metrics?.timeoutRate || 0) * 100)}%</span>
                <span>Retry {Number(metrics?.attemptMultiplier || 1).toFixed(1)}x</span>
                <span>Pool {selectedMetrics.poolPct}%</span>
              </div>
            )}

          {(selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE') &&
            selectedMetrics.rpsIn > 0 &&
            (selectedMetrics.cacheEvictionsRps || 0) > 0 && (
              <div
                data-cache-eviction-metrics="true"
                className="p-2.5 rounded-xl border font-mono text-[10px] flex flex-wrap items-center justify-between gap-2 bg-amber-950/50 border-amber-500/40 text-amber-200"
              >
                <span>Hit {Math.round((selectedMetrics.cacheHitRate || 0) * 100)}%</span>
                <span>Evictions {selectedMetrics.cacheEvictionsRps.toLocaleString()}/s</span>
                <span>
                  Misses {Math.round(selectedMetrics.rpsIn * (1 - (selectedMetrics.cacheHitRate || 0))).toLocaleString()}/s
                </span>
              </div>
            )}

          {selectedMetrics.rpsIn === 0 && (
            <div
              data-zero-traffic-metrics="true"
              title="Zero traffic is currently entering this component."
              className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 font-mono text-[10px] text-amber-200 flex items-center justify-between gap-2"
            >
              <span>Requests in: 0 requests per second</span>
              <span>
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? 'Hit rate: 0%'
                  : 'Requests out: 0 requests per second'}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <div className="p-2 rounded-xl bg-[#1A212D] border border-[#283140]">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'rpsIn', label: 'Requests In', color: getCategoryToken(selectedMetrics.nodeType).color },
                  { key: 'rpsOut', label: 'Requests Out', color: 'var(--status-ok)' }
                ]}
                unit="/second"
              />
            </div>

            <div className="p-2 rounded-xl bg-[#1A212D] border border-[#283140]">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'p50Ms', label: 'Median (p50)', color: 'var(--cat-network)' },
                  { key: 'p95Ms', label: 'Slow 5% (p95)', color: 'var(--status-warn)' },
                  { key: 'p99Ms', label: 'Slowest 1% (p99)', color: 'var(--status-danger)' }
                ]}
                unit=" ms"
              />
            </div>

            <div className="p-2 rounded-xl bg-[#1A212D] border border-[#283140]">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'cpuPct', label: 'Processor %', color: getCategoryToken(selectedMetrics.nodeType).color },
                  ...(selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA'
                    ? [{ key: 'poolPct', label: 'Connection Pool %', color: 'var(--status-danger)' }]
                    : [])
                ]}
                unit="%"
                minMaxOverride={{ max: Math.max(100, ...selectedSeries.map(p => Math.max(p.cpuPct || 0, p.poolPct || 0))) }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
          {orderedNodes.map(nm => {
            const cat = getCategoryToken(nm.nodeType);
            const errPct = Math.round((nm.errorRate || 0) * 100);
            const isZeroTraffic = (nm.rpsIn || 0) <= 0;
            const isCompute = nm.nodeType === 'SERVER' || nm.nodeType === 'LAMBDA';
            const sysRetryMult = isCompute ? (metrics?.attemptMultiplier || 1) : 1;
            const sysTimeoutPct = isCompute ? Math.round((metrics?.timeoutRate || 0) * 100) : 0;
            const hasAlert =
              !isZeroTraffic &&
              (errPct > 5 || nm.cpuPct > 105 || nm.poolPct > 95 || sysTimeoutPct > 2 || sysRetryMult > 1.15);
            return (
              <button
                key={nm.nodeId}
                type="button"
                data-metric-node={nm.nodeId}
                onClick={() => onSelectNode && onSelectNode(nm.nodeId)}
                style={!hasAlert && !isZeroTraffic ? { borderLeftColor: cat.color } : undefined}
                className={`w-full text-left p-2.5 rounded-xl border border-l-[3px] transition-colors font-mono ${
                  hasAlert
                    ? 'bg-rose-950/40 border-rose-500/50 hover:border-rose-400'
                    : isZeroTraffic
                      ? 'bg-amber-950/35 border-amber-500/40 hover:border-amber-400'
                      : 'bg-[#1A212D] border-[#283140] hover:border-[#39465A]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                    <span className="font-bold text-slate-100 text-[11px] truncate">{nm.service}</span>
                    {isZeroTraffic && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-950 border border-amber-500/50 text-amber-300 text-[9px] font-bold shrink-0">
                        0 requests per second
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {nm.rpsIn.toLocaleString()} incoming · {nm.rpsOut.toLocaleString()} outgoing
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[10px]">
                  <span className={errPct > 5 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                    Failed {errPct}%
                  </span>
                  <span className="text-slate-400">Slowest 1% (p99) {nm.p99Ms} ms</span>
                  <span
                    className={
                      nm.cpuPct > 100 || nm.poolPct > 95
                        ? 'text-rose-400 font-bold'
                        : isZeroTraffic
                          ? 'text-amber-300 font-semibold'
                          : 'text-slate-300'
                    }
                  >
                    {nm.nodeType === 'CACHE' || nm.nodeType === 'SEARCH_ENGINE'
                      ? `Hit ${Math.round(nm.cacheHitRate * 100)}%`
                      : nm.nodeType === 'MESSAGE_QUEUE'
                        ? `Depth ${nm.queueDepth.toLocaleString()}`
                        : isCompute
                          ? `CPU ${nm.cpuPct}% · Pool ${nm.poolPct}%`
                          : `CPU ${nm.cpuPct}%`}
                  </span>
                </div>
                {isCompute && !isZeroTraffic && (sysRetryMult > 1.1 || sysTimeoutPct > 2 || nm.poolPct > 70) && (
                  <div className="mt-1 pt-1 border-t border-[#283140] flex items-center justify-between text-[9.5px] text-rose-300 font-bold">
                    <span>Timeout {metrics?.timeoutMs ?? 2000}ms · 504 {sysTimeoutPct}%</span>
                    <span>Retry {sysRetryMult.toFixed(1)}x</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
