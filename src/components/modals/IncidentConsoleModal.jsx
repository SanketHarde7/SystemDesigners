import React, { useMemo, useState } from 'react';
import { shufflePredictionOrder } from '../../constants/levels';
import { LogsPanel } from '../observability/LogsPanel';
import { MetricsPanel } from '../observability/MetricsPanel';
import { simulateObservabilityWindow } from '../../engine/liveSession';
import { createEngineLogSource } from '../../engine/observability';
import {
  AlertTriangle,
  HelpCircle,
  CheckCircle2,
  ShieldAlert,
  X,
  Play,
  Sparkles,
} from 'lucide-react';

export default function IncidentConsoleModal({
  isOpen = true,
  onClose,
  mission,
  metrics = {},
  nodes = [],
  connections = [],
  logSource = null,
  nodeHistory = null,
  selectedPredictionIdx = null,
  predictionOrder = null,
  onSelectPrediction,
  revealedHintsCount = 0,
  onRevealHint,
  actionsTaken = [],
  maxActions = 4,
  onStartTest,
}) {
  const [selectedObsNodeId, setSelectedObsNodeId] = useState(null);

  const fallbackObservability = useMemo(() => {
    if (logSource && nodeHistory) return null;
    if (!mission || mission.mode !== 'INCIDENT') return null;
    const obs = simulateObservabilityWindow({
      mission,
      nodes,
      connections: connections.length > 0 ? connections : (mission.initialConnections || []),
      ticks: 10,
      seed: 42
    });
    const src = createEngineLogSource({ seed: 42 });
    src.setLogState(obs.logState);
    return { obs, src };
  }, [logSource, nodeHistory, mission, nodes, connections]);

  const effectiveLogSource = logSource || fallbackObservability?.src || null;
  const effectiveHistory = nodeHistory || fallbackObservability?.obs?.nodeHistory || {};
  const effectiveMetrics = {
    ...(fallbackObservability?.obs?.lastMetrics || {}),
    ...(metrics || {}),
    nodeMetrics:
      metrics?.nodeMetrics && Object.keys(metrics.nodeMetrics).length > 0
        ? metrics.nodeMetrics
        : (fallbackObservability?.obs?.lastMetrics?.nodeMetrics || metrics?.nodeMetrics)
  };

  const optionCount = mission?.predictionQuestion?.options?.length || 0;
  const fallbackOrder = useMemo(() => shufflePredictionOrder(optionCount), [mission?.id, optionCount]);

  if (!isOpen || !mission || mission.mode !== 'INCIDENT') return null;

  const hints = Array.isArray(mission.progressiveHints) ? mission.progressiveHints : [];
  const visibleHints = hints.slice(0, revealedHintsCount);
  const hintCost = mission.hintCost ?? 1;
  const prediction = mission.predictionQuestion;
  const hasPrediction = selectedPredictionIdx !== null && selectedPredictionIdx !== undefined;
  const limitActions = mission.maxActions ?? maxActions ?? 4;
  const usedActions = Array.isArray(actionsTaken) ? actionsTaken.length : 0;

  const displayOrder =
    Array.isArray(predictionOrder) && predictionOrder.length === optionCount
      ? predictionOrder
      : fallbackOrder;

  const inFlight = Math.round(effectiveMetrics?.inFlightConnections ?? 0);
  const maxConns = Math.round(effectiveMetrics?.maxConnections ?? 0);
  const poolPct = Math.round((effectiveMetrics?.connectionPoolLoad ?? 0) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay-backdrop)] anim-modal-backdrop p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border-2 border-[#39465A] bg-[#141922] shadow-[var(--shadow-panel)] overflow-hidden anim-modal-panel">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-[#1A212D] border-b border-[#283140]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-950/80 border border-rose-500/60 text-rose-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white">
                  Live Incident
                </span>
                <span className="text-xs font-bold text-slate-400">
                  Target: {(mission.targetRps || 0).toLocaleString()} req/s
                </span>
                <span className="text-xs font-bold text-slate-400">
                  • Budget: {usedActions}/{limitActions} actions
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-black text-slate-100 truncate mt-0.5">
                {mission.symptomTitle || 'Production Degradation Alert'}
              </h2>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Incident Console"
              className="p-2 rounded-xl border border-[#39465A] bg-[#141922] hover:bg-[#242D3B] text-slate-300 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Symptom Alert */}
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 p-4">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-rose-300 mb-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              On-Call Alert &amp; Observable Symptoms
            </div>
            <p className="text-sm text-slate-200 leading-relaxed font-medium">
              {mission.symptomOnly || mission.incidentSymptom || mission.objective}
            </p>
          </div>

          {/* Unified Engine Metrics & Logs (Same Components as Build-From-Scratch) */}
          <div data-unified-incident-obs="true" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#283140] bg-[#1A212D] text-[11px] font-mono">
              <span className="font-bold text-slate-200">
                Engine Fault Window · Teaching model (not a benchmark)
              </span>
              <span className={poolPct > 100 ? 'text-rose-400 font-bold' : 'text-slate-400'}>
                Conn Pool: {inFlight.toLocaleString()}/{maxConns.toLocaleString()} ({poolPct}%) · Attempts {Math.round(effectiveMetrics?.totalAttemptsRps ?? 0).toLocaleString()}/s ({Number(effectiveMetrics?.attemptMultiplier ?? 1).toFixed(1)}x)
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="h-80 rounded-xl border border-[#283140] bg-[#1A212D] p-3 flex flex-col">
                <MetricsPanel
                  nodes={nodes}
                  metrics={effectiveMetrics}
                  nodeHistory={effectiveHistory}
                  selectedNodeId={selectedObsNodeId}
                  onSelectNode={setSelectedObsNodeId}
                  hideDisclaimer
                />
              </div>

              <div className="h-80 rounded-xl border border-[#283140] bg-[#1A212D] p-3 flex flex-col">
                <LogsPanel
                  logSource={effectiveLogSource}
                  selectedNodeId={selectedObsNodeId}
                  selectedNodeService={
                    selectedObsNodeId ? effectiveMetrics?.nodeMetrics?.[selectedObsNodeId]?.service : null
                  }
                  onClearNodeFilter={() => setSelectedObsNodeId(null)}
                  hideDisclaimer
                />
              </div>
            </div>
          </div>

          {/* Root Cause Prediction */}
          {prediction && (
            <div className="rounded-xl border border-[#39465A] bg-[#1A212D] p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#2DD4BF]">
                  <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
                  Step 1 — Predict the Root Cause (Required Before Test Design)
                </div>
                {hasPrediction ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950/70 text-emerald-300 border border-emerald-500/40">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Prediction Locked
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-950/70 text-amber-300 border border-amber-500/40">
                    Select 1 Option
                  </span>
                )}
              </div>
              <p className="text-sm font-bold text-slate-100 mb-3">{prediction.prompt}</p>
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
                          ? 'border-[#60A5FA] bg-[#242D3B] text-slate-100'
                          : 'border-[#283140] bg-[#10141B] hover:border-[#39465A] text-slate-300'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          selected ? 'border-[#60A5FA] bg-[#2563EB]' : 'border-[#39465A] bg-[#141922]'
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
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-300">
                  <HelpCircle className="w-4 h-4 text-amber-400" />
                  Investigation Hints ({revealedHintsCount}/{hints.length} revealed)
                </div>
                <button
                  type="button"
                  disabled={revealedHintsCount >= hints.length}
                  onClick={onRevealHint}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all ${
                    revealedHintsCount >= hints.length
                      ? 'border-[#283140] bg-[#10141B] text-slate-500 cursor-not-allowed'
                      : 'border-amber-500/60 bg-amber-950/80 hover:bg-amber-900/80 text-amber-200'
                  }`}
                >
                  {revealedHintsCount >= hints.length
                    ? 'All Hints Revealed'
                    : `Reveal Next Hint (-${hintCost} ★)`}
                </button>
              </div>
              {visibleHints.length === 0 ? (
                <p className="text-xs text-amber-200/80">
                  No hints revealed yet. Investigate the logs and telemetry above before spending stars.
                </p>
              ) : (
                <ul className="space-y-2 mt-2">
                  {visibleHints.map((hint, idx) => (
                    <li
                      key={idx}
                      className="text-xs sm:text-sm text-slate-200 bg-[#141922] rounded-lg border border-amber-500/30 px-3 py-2 font-medium"
                    >
                      <span className="font-black text-amber-400 mr-1.5">Hint {idx + 1}:</span>
                      {hint}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#1A212D] border-t border-[#283140]">
          <div className="text-xs text-slate-400 font-medium">
            {actionsTaken.length > 0 ? (
              <span>
                Recent edits:{' '}
                <strong className="text-slate-200">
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
                className="tactile-btn px-4 py-2 rounded-xl text-sm font-bold"
              >
                Inspect Canvas
              </button>
            )}
            {onStartTest && (
              <button
                type="button"
                disabled={!hasPrediction}
                onClick={onStartTest}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-sm font-black transition-all ${
                  hasPrediction
                    ? 'tactile-btn-blue'
                    : 'border-[#283140] bg-[#10141B] text-slate-500 cursor-not-allowed'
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
