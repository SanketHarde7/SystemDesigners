import React from 'react';
import { Play, Pause, History, X } from 'lucide-react';
import { getReplaySnapshotAt } from '../../engine/replayRecorder';

/**
 * Post-test timeline scrubber docked underneath the canvas.
 * Restores exact recorded per-second canvas, wire, metric, and log snapshots
 * without re-running simulation steps.
 */
export function ReplayScrubberBar({
  replay,
  replayIdx = 0,
  isPlaying = false,
  isActive = false,
  onSelectSecond,
  onTogglePlay,
  onExitReplay
}) {
  const snapshots = replay?.snapshots || [];
  if (snapshots.length === 0) return null;

  const safeIdx = Math.max(0, Math.min(snapshots.length - 1, replayIdx));
  const snap = getReplaySnapshotAt(replay, safeIdx) || snapshots[0];
  const m = snap.metrics || {};
  const markers = replay?.markers || [];
  const totalCount = snapshots.length;
  const errPct = Math.round((m.errorRate || 0) * 100);
  const latMs = Math.round(m.latencyMs || 0);

  return (
    <div
      data-testid="replay-scrubber-bar"
      data-replay-active={isActive ? 'true' : 'false'}
      className="bg-[#141922] border-t border-[#283140] px-4 py-2 flex flex-wrap items-center gap-3 z-20 select-none shrink-0"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="replay-play-toggle"
          aria-label={isPlaying ? 'Pause Replay' : 'Play Replay'}
          onClick={() => onTogglePlay && onTogglePlay()}
          className={`h-7 px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1.5 ${
            isPlaying
              ? 'bg-amber-600 border-amber-500 text-white'
              : 'tactile-btn-blue'
          }`}
        >
          {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
          <span>{isPlaying ? 'Pause' : 'Play'}</span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-200">
          <History className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Test Replay</span>
        </span>
      </div>

      {/* Scrub Slider + Spike / Failure / Recovery Markers */}
      <div className="relative flex-1 min-w-[200px] flex flex-col justify-center">
        <input
          type="range"
          min={0}
          max={Math.max(0, totalCount - 1)}
          value={safeIdx}
          data-testid="replay-scrubber-slider"
          aria-label="Replay Second Slider"
          onChange={(e) => onSelectSecond && onSelectSecond(Number(e.target.value))}
          className="w-full h-1.5 accent-[#60A5FA] cursor-pointer"
        />

        {markers.length > 0 && (
          <div className="relative w-full h-2.5 mt-0.5 pointer-events-none">
            {markers.map((mk, idx) => {
              const pct = totalCount > 1 ? (mk.index / (totalCount - 1)) * 100 : 0;
              const markerColor =
                mk.kind === 'failure'
                  ? '#FB7185'
                  : mk.kind === 'spike'
                    ? '#FBBF24'
                    : '#34D399';
              return (
                <button
                  key={`${mk.kind}-${mk.index}-${idx}`}
                  type="button"
                  data-replay-marker={mk.kind}
                  data-marker-second={mk.second}
                  title={mk.label}
                  onClick={() => onSelectSecond && onSelectSecond(mk.index)}
                  style={{ left: `${pct}%`, backgroundColor: markerColor }}
                  className="pointer-events-auto absolute top-0.5 -translate-x-1/2 w-2 h-2 rounded-full border border-[#0D1117] hover:scale-125"
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Exact Snapshot Telemetry */}
      <div
        data-testid="replay-snapshot-readout"
        className="flex items-center gap-2 font-mono text-[10px] text-slate-300"
      >
        <span className="px-2 py-0.5 rounded bg-[#1A212D] border border-[#283140] font-bold text-slate-100">
          t={snap.second}s / {replay.totalSeconds}s
        </span>
        <span className="hidden md:inline text-slate-400">{snap.stageLabel}</span>
        <span>{Math.round(snap.offeredRps || 0).toLocaleString()}/s</span>
        <span className={latMs > 180 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
          {latMs} milliseconds
        </span>
        <span className={errPct > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
          {errPct}% failed
        </span>
      </div>

      <div className="hidden xl:flex items-center gap-2 text-[9px] font-mono text-slate-400">
        <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-400" />Traffic Burst</span>
        <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-rose-400" />Failure</span>
        <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Recovered</span>
      </div>

      {isActive && onExitReplay && (
        <button
          type="button"
          data-testid="replay-exit-btn"
          onClick={onExitReplay}
          className="h-7 px-2 rounded-lg bg-[#1A212D] hover:bg-[#242D3B] border border-[#39465A] text-[10px] font-bold text-slate-200 flex items-center gap-1"
          title="Return to Live Canvas Preview"
        >
          <X className="w-3 h-3" />
          <span>Live</span>
        </button>
      )}
    </div>
  );
}
