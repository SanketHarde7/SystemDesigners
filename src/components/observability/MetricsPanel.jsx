import React from 'react';
import { Activity, X } from 'lucide-react';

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
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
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
        className="w-full h-12 bg-[#EDF1F7] rounded-lg border border-slate-300"
      >
        <line x1={padX} y1={padY + plotH} x2={width - padX} y2={padY + plotH} stroke="#CBD5E1" strokeWidth="1" />
        <line x1={padX} y1={padY + plotH / 2} x2={width - padX} y2={padY + plotH / 2} stroke="#CBD5E1" strokeDasharray="3 3" strokeWidth="1" />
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
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <Activity className="w-3.5 h-3.5 text-blue-600" />
          <span>Per-Node Metrics</span>
        </div>
        {!hideDisclaimer && (
          <span className="text-[10px] font-mono text-slate-500">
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
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-[#FAF8F4] text-slate-700 border-slate-300 hover:border-slate-500'
          }`}
        >
          All Nodes
        </button>
        {nodes.map(n => {
          const nm = nodeMetricsMap[n.id];
          const label = nm?.service || n.id;
          const active = selectedNodeId === n.id;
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
              className={`px-2 py-1 rounded-md border text-[10px] font-mono font-bold whitespace-nowrap flex items-center gap-1 ${
                active
                  ? 'bg-blue-600 text-white border-blue-800'
                  : errBadge
                    ? 'bg-rose-50 text-rose-800 border-rose-300'
                    : isZeroTraffic
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-[#FAF8F4] text-slate-700 border-slate-300 hover:border-slate-500'
              }`}
            >
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {selectedMetrics ? (
        <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#FAF8F4] border border-slate-300">
            <span className="font-mono font-bold text-slate-900">{selectedMetrics.service}</span>
            {onSelectNode && (
              <button
                type="button"
                onClick={() => onSelectNode(null)}
                className="text-[10px] font-bold text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5"
              >
                <X className="w-3 h-3" />
                <span>Overview</span>
              </button>
            )}
          </div>

          {/* 4 Numeric KPI Tiles (Strictly 0 when rpsIn === 0) */}
          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <span className="text-[9px] text-slate-500 block">REQ IN / OUT</span>
              <span className="text-sm font-bold text-slate-900">
                {selectedMetrics.rpsIn.toLocaleString()}/s · {selectedMetrics.rpsOut.toLocaleString()}/s
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <span className="text-[9px] text-slate-500 block">ERROR RATE</span>
              <span
                className={`text-sm font-bold ${
                  selectedMetrics.errorRate > 0.05 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {selectedMetrics.rpsIn === 0 ? '0%' : `${Math.round(selectedMetrics.errorRate * 100)}%`}
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <span className="text-[9px] text-slate-500 block">LATENCY (P50 / P95 / P99)</span>
              <span className="text-[11px] font-bold text-slate-900">
                {selectedMetrics.p50Ms} / {selectedMetrics.p95Ms} / {selectedMetrics.p99Ms} ms
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <span className="text-[9px] text-slate-500 block">
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? 'CPU / HIT RATE'
                  : selectedMetrics.nodeType === 'MESSAGE_QUEUE'
                    ? 'CPU / QUEUE DEPTH'
                    : selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA'
                      ? 'CPU / CONN POOL'
                      : 'SATURATION'}
              </span>
              <span className="text-[11px] font-bold text-slate-900">
                {selectedMetrics.cpuPct}%
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? ` · ${Math.round((selectedMetrics.cacheHitRate || 0) * 100)}% hit`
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
            <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-amber-300 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="font-bold text-amber-900">Instance CPU Skew</span>
                <span className="font-bold text-rose-700">{selectedMetrics.replicaSkewPct}% delta</span>
              </div>
              <div className="space-y-1">
                {selectedMetrics.instanceLoadsPct.map((pct, i) => (
                  <div key={i} className="flex items-center gap-2 text-[10px] font-mono">
                    <span className="w-8 text-slate-500">#{i + 1}</span>
                    <div className="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full ${pct > 100 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-bold text-slate-800">{pct}%</span>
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
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50/70 border-amber-300 text-amber-900'
                }`}
              >
                <span>Timeout {metrics?.timeoutMs ?? 2000}ms</span>
                <span>504 {Math.round((metrics?.timeoutRate || 0) * 100)}%</span>
                <span>Retry {Number(metrics?.attemptMultiplier || 1).toFixed(1)}x</span>
                <span>Pool {selectedMetrics.poolPct}%</span>
              </div>
            )}

          {selectedMetrics.rpsIn === 0 && (
            <div
              data-zero-traffic-metrics="true"
              className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-300 font-mono text-[10px] text-amber-900 flex items-center justify-between gap-2"
            >
              <span>Requests in: 0/s</span>
              <span>
                {selectedMetrics.nodeType === 'CACHE' || selectedMetrics.nodeType === 'SEARCH_ENGINE'
                  ? 'Hit rate: 0%'
                  : 'Requests out: 0/s'}
              </span>
            </div>
          )}

          <div className="space-y-2">
            <div className="p-2 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'rpsIn', label: 'In', color: '#2563EB' },
                  { key: 'rpsOut', label: 'Out', color: '#059669' }
                ]}
                unit="/s"
              />
            </div>

            <div className="p-2 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'p50Ms', label: 'p50', color: '#0284C7' },
                  { key: 'p95Ms', label: 'p95', color: '#D97706' },
                  { key: 'p99Ms', label: 'p99', color: '#E11D48' }
                ]}
                unit="ms"
              />
            </div>

            <div className="p-2 rounded-xl bg-[#FAF8F4] border border-slate-300">
              <MiniSparkline
                height={48}
                points={selectedSeries}
                series={[
                  { key: 'cpuPct', label: 'CPU %', color: '#4F46E5' },
                  ...(selectedMetrics.nodeType === 'SERVER' || selectedMetrics.nodeType === 'LAMBDA'
                    ? [{ key: 'poolPct', label: 'Pool %', color: '#DC2626' }]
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
                className={`w-full text-left p-2.5 rounded-xl border transition-colors font-mono ${
                  hasAlert
                    ? 'bg-rose-50/70 border-rose-300 hover:border-rose-500'
                    : isZeroTraffic
                      ? 'bg-amber-50/40 border-amber-300 hover:border-amber-500'
                      : 'bg-[#FAF8F4] border-slate-300 hover:border-blue-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-slate-900 text-[11px] truncate">{nm.service}</span>
                    {isZeroTraffic && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-bold shrink-0">
                        0 req/s
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-600 shrink-0">
                    {nm.rpsIn.toLocaleString()} in · {nm.rpsOut.toLocaleString()} out
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[10px]">
                  <span className={errPct > 5 ? 'text-rose-700 font-bold' : 'text-slate-600'}>
                    Err {errPct}%
                  </span>
                  <span className="text-slate-600">p99 {nm.p99Ms}ms</span>
                  <span
                    className={
                      nm.cpuPct > 100 || nm.poolPct > 95
                        ? 'text-rose-700 font-bold'
                        : isZeroTraffic
                          ? 'text-amber-800 font-semibold'
                          : 'text-slate-700'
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
                  <div className="mt-1 pt-1 border-t border-slate-200/80 flex items-center justify-between text-[9.5px] text-rose-800 font-bold">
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
