import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  RotateCcw,
  Zap,
  ChevronUp,
  ChevronDown,
  Activity,
  Turtle
} from 'lucide-react';
import { UI_DOCK_STRINGS, UI_METRIC_TOOLTIPS } from '../../constants/uiStrings';

function MiniTimelineChart({
  title,
  unit,
  values,
  color,
  maxOverride = null,
  threshold = null,
  fillArea = false,
  badgeText = null,
  badgeTone = 'slate'
}) {
  const w = 220;
  const h = 64;
  const padX = 6;
  const padTop = 8;
  const padBot = 6;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBot;

  const latest = values.length > 0 ? values[values.length - 1] : 0;
  const rawMax = Math.max(
    1,
    maxOverride || 0,
    threshold || 0,
    ...values
  );

  const pts = values.map((v, i) => {
    const x =
      values.length <= 1
        ? padX + plotW
        : padX + (i / (values.length - 1)) * plotW;
    const y = padTop + plotH - Math.min(1, Math.max(0, v / rawMax)) * plotH;
    return [x, y];
  });

  const linePath =
    pts.length === 0
      ? ''
      : pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

  const areaPath =
    pts.length === 0
      ? ''
      : `${linePath} L ${pts[pts.length - 1][0].toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0][0].toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const thresholdY =
    threshold && threshold > 0
      ? padTop + plotH - Math.min(1, threshold / rawMax) * plotH
      : null;

  const badgeClass =
    badgeTone === 'rose'
      ? 'bg-rose-950/70 text-rose-300 border-rose-500/50'
      : badgeTone === 'amber'
        ? 'bg-amber-950/70 text-amber-300 border-amber-500/50'
        : badgeTone === 'violet'
          ? 'cat-badge-messaging'
          : 'bg-[#10141B] text-slate-300 border-[#283140]';

  return (
    <div className="p-2 rounded-xl bg-[#1A212D] border border-[#283140] flex flex-col gap-1 min-w-0">
      <div className="flex items-center justify-between gap-1 text-[10px]">
        <span className="font-bold text-slate-300 truncate">{title}</span>
        <div className="flex items-center gap-1 shrink-0 font-mono">
          {badgeText && (
            <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${badgeClass}`}>
              {badgeText}
            </span>
          )}
          <span className="font-bold text-slate-100">
            {typeof latest === 'number' ? latest.toLocaleString() : latest}
            {unit}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-14 bg-[#10141B] rounded-lg border border-[#283140] overflow-hidden"
      >
        {thresholdY !== null && (
          <line
            x1={padX}
            y1={thresholdY}
            x2={w - padX}
            y2={thresholdY}
            stroke="#FB7185"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />
        )}
        {fillArea && areaPath && (
          <path d={areaPath} fill={color} opacity="0.18" />
        )}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {pts.length > 0 && (
          <circle
            cx={pts[pts.length - 1][0]}
            cy={pts[pts.length - 1][1]}
            r="3"
            fill={color}
            stroke="#0D1117"
            strokeWidth="1.2"
          />
        )}
      </svg>
    </div>
  );
}

export function LiveTimelineBar({
  liveSession,
  mission,
  metrics = null,
  onToggleRun,
  onStepOnce,
  onToggleSpeed,
  onTriggerSpike,
  onTriggerSlowdown,
  onResetLive,
  forceExpanded = false,
  embeddedMode = false
}) {
  const [expanded, setExpanded] = useState(() =>
    Boolean(forceExpanded || liveSession?.isRunning || (liveSession?.history?.length || 0) > 0)
  );
  const autoOpenedRef = useRef(expanded);

  useEffect(() => {
    const active = Boolean(forceExpanded || liveSession.isRunning || liveSession.history.length > 0);
    if (active && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      setExpanded(true);
    } else if (!active && liveSession.simTimeSec === 0) {
      autoOpenedRef.current = false;
    }
  }, [forceExpanded, liveSession.isRunning, liveSession.history.length, liveSession.simTimeSec]);

  const history = liveSession.history || [];
  const fallbackMetrics = liveSession.lastMetrics || metrics;
  const latest = history[history.length - 1] || {
    rps: mission?.targetRps || 0,
    goodput: fallbackMetrics?.goodput ?? (mission?.targetRps || 0),
    latencyMs: fallbackMetrics?.latencyMs ?? 0,
    hasBrokenPath: Boolean(fallbackMetrics?.hasBrokenPath),
    errorRate: fallbackMetrics?.errorRate ?? 0,
    attemptMultiplier: fallbackMetrics?.attemptMultiplier ?? 1,
    queueBacklog: fallbackMetrics?.queueBacklogPeak ?? 0,
    bufferCapacity: fallbackMetrics?.totalQueueBufferCapacity ?? 0,
    droppedWrites: fallbackMetrics?.droppedWrites ?? 0,
    connectionPoolLoad: fallbackMetrics?.connectionPoolLoad ?? 0,
    spikeActive: false
  };

  const rpsSeries = history.map(p => p.rps);
  const latSeries = history.map(p => p.latencyMs);
  const errSeries = history.map(p => Math.round((p.errorRate || 0) * 1000) / 10);
  const qSeries = history.map(p => p.queueBacklog || 0);
  const maxBufferCap = Math.max(0, ...history.map(p => p.bufferCapacity || 0), latest.bufferCapacity || 0);

  const errPct = Math.round((latest.errorRate || 0) * 1000) / 10;
  const spikeActive = liveSession.spikeRemainingSec > 0;
  const slowdownActive = (liveSession.slowdownRemainingSec || 0) > 0;
  const spikeMult = liveSession.spikeMult || mission?.burstMult || 1.85;

  return (
    <div className="bg-[#141922] border-t border-[#283140] px-3.5 py-1.5 flex flex-col gap-2 z-20 select-none shrink-0">
      {/* Compact Live Simulation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          {!embeddedMode && (
            <button
              type="button"
              onClick={onToggleRun}
              aria-label={liveSession.isRunning ? 'Pause Live Simulation' : 'Run Live Simulation'}
              className={`h-7 px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition-colors ${
                liveSession.isRunning
                  ? 'bg-amber-600 hover:bg-amber-500 border-amber-500 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white'
              }`}
            >
              {liveSession.isRunning ? (
                <>
                  <Pause className="w-3 h-3 fill-current" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current" />
                  <span>Run</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={liveSession.isRunning}
            onClick={onStepOnce}
            title={UI_DOCK_STRINGS.stepTooltip}
            className="h-7 px-2.5 rounded-lg bg-[#1A212D] hover:bg-[#242D3B] disabled:opacity-45 border border-[#283140] text-slate-200 font-semibold text-[11px] flex items-center gap-1"
          >
            <SkipForward className="w-3 h-3 text-[#2DD4BF]" />
            <span>{UI_DOCK_STRINGS.stepLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSpeed}
            title={UI_DOCK_STRINGS.speedTooltip}
            className={`h-7 px-2 rounded-lg border font-mono font-bold text-[11px] transition-colors ${
              liveSession.speed === 5
                ? 'bg-[#242D3B] border-[#60A5FA] text-[#60A5FA]'
                : 'bg-[#1A212D] hover:bg-[#242D3B] border-[#283140] text-slate-200'
            }`}
          >
            {liveSession.speed}x speed
          </button>

          <button
            type="button"
            onClick={onTriggerSpike}
            title={UI_DOCK_STRINGS.spikeTooltip}
            className={`h-7 px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 ${
              spikeActive
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-rose-950/60 hover:bg-rose-900/60 border-rose-500/40 text-rose-300'
            }`}
          >
            <Zap className="w-3 h-3 fill-current" />
            <span>
              {spikeActive
                ? `Burst ${Math.ceil(liveSession.spikeRemainingSec)}s (${spikeMult.toFixed(2)}x)`
                : UI_DOCK_STRINGS.spikeLabel}
            </span>
          </button>

          {onTriggerSlowdown && (
            <button
              type="button"
              onClick={onTriggerSlowdown}
              title={UI_DOCK_STRINGS.slowDbTooltip}
              className={`h-7 px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 ${
                slowdownActive
                  ? 'bg-amber-600 border-amber-500 text-white'
                  : 'bg-amber-950/60 hover:bg-amber-900/60 border-amber-500/40 text-amber-300'
              }`}
            >
              <Turtle className="w-3 h-3" />
              <span>
                {slowdownActive
                  ? `Slow Storage ${Math.ceil(liveSession.slowdownRemainingSec)}s`
                  : UI_DOCK_STRINGS.slowDbLabel}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onResetLive}
            title={UI_DOCK_STRINGS.resetTooltip}
            className="h-7 px-2 rounded-lg bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-slate-300 text-[11px] font-semibold flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">{UI_DOCK_STRINGS.resetLabel}</span>
          </button>

          {!embeddedMode && (
            <span className="ml-1 px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] font-mono text-[10px] font-bold text-slate-300">
              t={Math.round(liveSession.simTimeSec)}s
            </span>
          )}
        </div>

        {/* Live Telemetry Summary Pills + Expand Timeline Toggle */}
        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center gap-2 font-mono text-[10px]">
            <span
              className="px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] text-[#2DD4BF] font-bold"
              title="Requests per second (RPS) arriving from users right now."
            >
              {latest.rps.toLocaleString()} requests/second
            </span>
            <span
              className="px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] text-emerald-400 font-bold"
              title={UI_METRIC_TOOLTIPS.goodput}
            >
              Delivered {(latest.goodput ?? latest.rps).toLocaleString()}/s
            </span>
            {(latest.attemptMultiplier || 1) > 1.05 && (
              <span
                className="px-2 py-0.5 rounded bg-amber-950/70 border border-amber-500/40 text-amber-300 font-bold"
                title={UI_METRIC_TOOLTIPS.attempts}
              >
                {(latest.attemptMultiplier || 1).toFixed(1)}× attempts
              </span>
            )}
            {(latest.connectionPoolLoad || 0) > 0.7 && (
              <span
                className={`px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] font-bold ${
                  latest.connectionPoolLoad > 1.0 ? 'text-rose-400' : 'text-amber-300'
                }`}
                title={UI_METRIC_TOOLTIPS.connectionPool}
              >
                Connection pool {Math.round(latest.connectionPoolLoad * 100)}%
              </span>
            )}
            <span
              className={`px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] font-bold ${
                latest.latencyMs > 100 ? 'text-rose-400' : 'text-emerald-400'
              }`}
              title={UI_METRIC_TOOLTIPS.latency}
            >
              {latest.hasBrokenPath ? 'Missing Path' : `${latest.latencyMs} milliseconds`}
            </span>
            <span
              className={`px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] font-bold ${
                errPct > 0 ? 'text-rose-400' : 'text-slate-300'
              }`}
              title="Percentage of requests currently failing."
            >
              {errPct}% failed
            </span>
            {maxBufferCap > 0 && (
              <span
                className={`px-2 py-0.5 rounded bg-[#10141B] border border-[#283140] font-bold ${
                  latest.droppedWrites > 0 ? 'text-rose-400' : 'text-[#C084FC]'
                }`}
                title="Messages currently waiting in queues versus total buffer limit."
              >
                Queue {(latest.queueBacklog || 0).toLocaleString()}/{maxBufferCap.toLocaleString()}
              </span>
            )}
          </div>

          {!embeddedMode && (
            <button
              type="button"
              onClick={() => setExpanded(v => !v)}
              className="h-7 px-2.5 rounded-lg bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-slate-200 text-[11px] font-bold flex items-center gap-1"
            >
              <Activity className="w-3 h-3 text-[#2DD4BF]" />
              <span>Timeline</span>
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            </button>
          )}
        </div>
      </div>

      {/* Expandable 4-Metric Synchronized Timeline */}
      {expanded && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-0.5">
          <div title={UI_DOCK_STRINGS.chartCards.rps.tooltip}>
            <MiniTimelineChart
              title={UI_DOCK_STRINGS.chartCards.rps.title}
              unit="/s"
              values={rpsSeries.length > 0 ? rpsSeries : [mission?.targetRps || 0]}
              color="var(--cat-network)"
              badgeText={spikeActive ? `${spikeMult.toFixed(2)}x burst` : 'Baseline'}
              badgeTone={spikeActive ? 'rose' : 'slate'}
            />
          </div>
          <div title={UI_DOCK_STRINGS.chartCards.latency.tooltip}>
            <MiniTimelineChart
              title={UI_DOCK_STRINGS.chartCards.latency.title}
              unit=" ms"
              values={latSeries.length > 0 ? latSeries : [latest.latencyMs || 0]}
              color={latest.latencyMs > 100 ? 'var(--status-danger)' : 'var(--status-warn)'}
              threshold={100}
              badgeText={latest.latencyMs > 100 ? 'Slow' : 'Healthy'}
              badgeTone={latest.latencyMs > 100 ? 'rose' : 'slate'}
            />
          </div>
          <div title={UI_DOCK_STRINGS.chartCards.errorRate.tooltip}>
            <MiniTimelineChart
              title={UI_DOCK_STRINGS.chartCards.errorRate.title}
              unit="%"
              values={errSeries.length > 0 ? errSeries : [0]}
              color="var(--status-danger)"
              maxOverride={100}
              badgeText={latest.droppedWrites > 0 ? `${latest.droppedWrites}/second dropped` : errPct > 0 ? 'Failing' : '0 failures'}
              badgeTone={errPct > 0 ? 'rose' : 'slate'}
            />
          </div>
          <div title={UI_DOCK_STRINGS.chartCards.queueBacklog.tooltip}>
            <MiniTimelineChart
              title={UI_DOCK_STRINGS.chartCards.queueBacklog.title}
              unit=""
              values={qSeries.length > 0 ? qSeries : [0]}
              color="var(--cat-messaging)"
              threshold={maxBufferCap > 0 ? maxBufferCap : null}
              maxOverride={maxBufferCap > 0 ? maxBufferCap : 100}
              fillArea
              badgeText={maxBufferCap > 0 ? `Capacity ${maxBufferCap.toLocaleString()}` : 'No Queue'}
              badgeTone={latest.droppedWrites > 0 ? 'rose' : 'violet'}
            />
          </div>
        </div>
      )}
    </div>
  );
}
