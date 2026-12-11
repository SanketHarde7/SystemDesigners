import React, { useMemo } from 'react';
import { shufflePredictionOrder } from '../../constants/levels';
import {
  AlertTriangle,
  Terminal,
  HelpCircle,
  CheckCircle2,
  Activity,
  ShieldAlert,
  X,
  Play,
  Sparkles,
} from 'lucide-react';

const LEVEL_STYLES = {
  CRITICAL: 'bg-red-100 text-red-800 border-red-300',
  ERROR: 'bg-rose-100 text-rose-800 border-rose-200',
  WARN: 'bg-amber-100 text-amber-800 border-amber-300',
  INFO: 'bg-slate-100 text-slate-700 border-slate-200',
};

export default function IncidentConsoleModal({
  isOpen = true,
  onClose,
  mission,
  metrics = {},
  nodes = [],
  selectedPredictionIdx = null,
  predictionOrder = null,
  onSelectPrediction,
  revealedHintsCount = 0,
  onRevealHint,
  actionsTaken = [],
  maxActions = 4,
  onStartTest,
}) {
  if (!isOpen || !mission || mission.mode !== 'INCIDENT') return null;

  const logs = Array.isArray(mission.incidentLogs) ? mission.incidentLogs : [];
  const hints = Array.isArray(mission.progressiveHints) ? mission.progressiveHints : [];
  const visibleHints = hints.slice(0, revealedHintsCount);
  const hintCost = mission.hintCost ?? 1;
  const prediction = mission.predictionQuestion;
  const hasPrediction = selectedPredictionIdx !== null && selectedPredictionIdx !== undefined;
  const limitActions = mission.maxActions ?? maxActions ?? 4;
  const usedActions = Array.isArray(actionsTaken) ? actionsTaken.length : 0;

  const optionCount = prediction?.options?.length || 0;
  const fallbackOrder = useMemo(() => shufflePredictionOrder(optionCount), [mission?.id, optionCount]);
  const displayOrder =
    Array.isArray(predictionOrder) && predictionOrder.length === optionCount
      ? predictionOrder
      : fallbackOrder;

  const inFlight = Math.round(metrics?.inFlightConnections ?? 0);
  const maxConns = Math.round(metrics?.maxConnections ?? 0);
  const poolPct = Math.round((metrics?.connectionPoolLoad ?? 0) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border-2 border-slate-900 bg-[#FFFDF7] shadow-[8px_8px_0px_#0f172a] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-rose-50 border-b-2 border-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 border-2 border-slate-900 shadow-[2px_2px_0px_#0f172a]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white">
                  Live Incident
                </span>
                <span className="text-xs font-bold text-slate-600">
                  Target: {(mission.targetRps || 0).toLocaleString()} req/s
                </span>
                <span className="text-xs font-bold text-slate-600">
                  • Budget: {usedActions}/{limitActions} actions
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 truncate mt-0.5">
                {mission.symptomTitle || 'Production Degradation Alert'}
              </h2>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Incident Console"
              className="p-2 rounded-xl border-2 border-slate-900 bg-white hover:bg-slate-100 text-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Symptom Alert */}
          <div className="rounded-xl border-2 border-rose-300 bg-rose-50/70 p-4">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-rose-800 mb-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              On-Call Alert &amp; Observable Symptoms
            </div>
            <p className="text-sm text-slate-800 leading-relaxed font-medium">
              {mission.symptomOnly || mission.incidentSymptom || mission.objective}
            </p>
          </div>

          {/* Live System Telemetry Snapshot */}
          <div className="rounded-xl border-2 border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-700">
                <Activity className="w-4 h-4 text-blue-600" />
                Current Topology Telemetry
              </div>
              <span className={`text-[11px] font-mono ${poolPct > 100 ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                Conn Pool: {inFlight.toLocaleString()}/{maxConns.toLocaleString()} ({poolPct}%)
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-bold text-slate-500">Goodput</div>
                <div className="text-base font-black text-slate-900">
                  {Math.round(metrics?.goodput ?? 0).toLocaleString()} req/s
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-bold text-slate-500">Attempt Rate</div>
                <div className="text-base font-black text-slate-900">
                  {Math.round(metrics?.totalAttemptsRps ?? 0).toLocaleString()} req/s{' '}
                  <span className="text-xs font-bold text-slate-500">
                    ({Number(metrics?.attemptMultiplier ?? 1).toFixed(2)}x)
                  </span>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-bold text-slate-500">Server / DB Load</div>
                <div className="text-base font-black text-slate-900">
                  {Math.round((metrics?.serverLoad ?? 0) * 100)}% / {Math.round((metrics?.dbLoad ?? 0) * 100)}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-bold text-slate-500">Latency</div>
                <div className="text-base font-black text-slate-900">
                  {Math.round(metrics?.latencyMs ?? 0)} ms
                </div>
              </div>
            </div>
          </div>

          {/* Incident Logs */}
          <div className="rounded-xl border-2 border-slate-900 bg-slate-950 text-slate-100 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Terminal className="w-4 h-4 text-emerald-400" />
                Production Incident Logs
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {logs.length} events captured
              </span>
            </div>
            <div className="p-3 space-y-1.5 font-mono text-xs max-h-56 overflow-y-auto">
              {logs.map((entry, idx) => (
                <div
                  key={`${entry.ts}-${idx}`}
                  className="flex items-start gap-2.5 px-2 py-1.5 rounded bg-slate-900/70"
                >
                  <span className="text-slate-400 shrink-0">{entry.ts}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                      LEVEL_STYLES[entry.level] || LEVEL_STYLES.INFO
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className="text-sky-300 shrink-0 font-semibold">[{entry.service}]</span>
                  <span className="text-slate-100 break-words">{entry.msg}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Root Cause Prediction */}
          {prediction && (
            <div className="rounded-xl border-2 border-blue-300 bg-blue-50/60 p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-blue-900">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  Step 1 — Predict the Root Cause (Required Before Test Design)
                </div>
                {hasPrediction ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Prediction Locked
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    Select 1 Option
                  </span>
                )}
              </div>
              <p className="text-sm font-bold text-slate-900 mb-3">{prediction.prompt}</p>
              <div className="space-y-2">
                {displayOrder.map((origIdx) => {
                  const opt = prediction.options?.[origIdx];
                  if (opt === undefined) return null;
                  const selected = selectedPredictionIdx === origIdx;
                  return (
                    <button
                      key={origIdx}
                      type="button"
                      onClick={() => onSelectPrediction && onSelectPrediction(origIdx)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border-2 text-sm font-medium transition-all flex items-start gap-2.5 ${
                        selected
                          ? 'border-blue-600 bg-blue-100/90 text-slate-900 shadow-[2px_2px_0px_#1d4ed8]'
                          : 'border-slate-300 bg-white hover:border-slate-500 text-slate-800'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          selected ? 'border-blue-600 bg-blue-600' : 'border-slate-400 bg-white'
                        }`}
                      >
                        {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Progressive Paid Hints */}
          {hints.length > 0 && (
            <div className="rounded-xl border-2 border-amber-300 bg-amber-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-900">
                  <HelpCircle className="w-4 h-4 text-amber-600" />
                  Investigation Hints ({revealedHintsCount}/{hints.length} revealed)
                </div>
                <button
                  type="button"
                  disabled={revealedHintsCount >= hints.length}
                  onClick={onRevealHint}
                  className={`px-3 py-1.5 rounded-lg border-2 text-xs font-bold transition-all ${
                    revealedHintsCount >= hints.length
                      ? 'border-slate-300 bg-slate-100 text-slate-400 cursor-not-allowed'
                      : 'border-slate-900 bg-amber-300 hover:bg-amber-400 text-slate-900 shadow-[2px_2px_0px_#0f172a]'
                  }`}
                >
                  {revealedHintsCount >= hints.length
                    ? 'All Hints Revealed'
                    : `Reveal Next Hint (-${hintCost} ★)`}
                </button>
              </div>
              {visibleHints.length === 0 ? (
                <p className="text-xs text-amber-900/80">
                  No hints revealed yet. Investigate the logs and telemetry above before spending stars.
                </p>
              ) : (
                <ul className="space-y-2 mt-2">
                  {visibleHints.map((hint, idx) => (
                    <li
                      key={idx}
                      className="text-xs sm:text-sm text-slate-800 bg-white rounded-lg border border-amber-200 px-3 py-2 font-medium"
                    >
                      <span className="font-black text-amber-700 mr-1.5">Hint {idx + 1}:</span>
                      {hint}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50 border-t-2 border-slate-900">
          <div className="text-xs text-slate-600 font-medium">
            {actionsTaken.length > 0 ? (
              <span>
                Recent edits:{' '}
                <strong className="text-slate-900">
                  {actionsTaken.map((a) => a.label || a).join(', ')}
                </strong>
              </span>
            ) : (
              <span>Close this console to adjust the architecture on the canvas (max {limitActions} edits).</span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border-2 border-slate-900 bg-white hover:bg-slate-100 text-sm font-bold text-slate-900 transition-colors"
              >
                Inspect Canvas
              </button>
            )}
            {onStartTest && (
              <button
                type="button"
                disabled={!hasPrediction}
                onClick={onStartTest}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-2 text-sm font-black transition-all ${
                  hasPrediction
                    ? 'border-slate-900 bg-blue-600 hover:bg-blue-700 text-white shadow-[3px_3px_0px_#0f172a]'
                    : 'border-slate-300 bg-slate-200 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Play className="w-4 h-4" />
                Run Test Design
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
