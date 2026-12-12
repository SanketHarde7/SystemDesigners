import React, { useState, useEffect } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  ArrowRight,
  Activity,
  FileText,
  Server,
  Database,
  ShieldAlert,
  HelpCircle,
  Lock,
  Star,
  Wrench
} from 'lucide-react';

function LoadMeterBar({ pct }) {
  const clamped = Math.min(100, Math.max(4, pct));
  const color =
    pct > 105 ? 'bg-rose-500' : pct > 80 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mt-1">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function SiegeReportModal({
  report,
  mission,
  onNextMission,
  onRetry,
  isLastMission,
  selectedPredictionIdx = null,
  actionsTaken = [],
}) {
  const [activeTab, setActiveTab] = useState('telemetry');
  const [selectedOption, setSelectedOption] = useState(null);
  const [quizPassed, setQuizPassed] = useState(false);
  const [showWhy, setShowWhy] = useState(false);

  useEffect(() => {
    setSelectedOption(null);
    setQuizPassed(!mission?.quiz);
    setActiveTab('telemetry');
    setShowWhy(false);
  }, [report, mission]);

  if (!report) return null;

  const isSuccess = report.success;
  const learnings = mission?.learnings;
  const quiz = mission?.quiz;
  const isIncident = mission?.mode === 'INCIDENT';
  const isScenario = Boolean(report?.isScenario || mission?.mode === 'SANDBOX_SCENARIO');
  const prediction = mission?.predictionQuestion;
  const hasPrediction = selectedPredictionIdx !== null && selectedPredictionIdx !== undefined;
  const predictedCorrectly =
    isIncident && prediction && hasPrediction && selectedPredictionIdx === prediction.correctIndex;

  const gradeBadgeStyle = {
    S: 'bg-indigo-600 text-white border-indigo-800',
    A: 'bg-emerald-600 text-white border-emerald-800',
    B: 'bg-amber-500 text-white border-amber-700',
    C: 'bg-orange-500 text-white border-orange-700',
    F: 'bg-rose-600 text-white border-rose-800'
  };

  const maxServerLoad = Math.max(...report.waveResults.map(w => Math.round((w.serverLoad || 0) * 100)));
  const maxDbLoad = Math.max(...report.waveResults.map(w => Math.round((w.dbLoad || 0) * 100)));
  const peakRps = Math.max(...report.waveResults.map(w => w.testRps));

  const handleSelectQuizOption = (idx) => {
    setSelectedOption(idx);
    if (quiz && idx === quiz.correctIndex) {
      setQuizPassed(true);
    }
  };

  return (
    <div
      onClick={onRetry}
      className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#F5F4F0] border-2 border-slate-800 rounded-2xl shadow-[0_8px_0_#93C5FD] overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="p-4 border-b border-slate-300 flex items-center justify-between gap-4 bg-[#ECEAE3]">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl border-2 flex items-center justify-center ${
                isSuccess
                  ? 'bg-emerald-100 border-emerald-600 text-emerald-700'
                  : 'bg-rose-100 border-rose-600 text-rose-700'
              }`}
            >
              {isSuccess ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {isSuccess ? 'Architecture Passed!' : 'Bottleneck Detected'}
                </h2>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-md border font-bold ${
                    gradeBadgeStyle[report.grade] || gradeBadgeStyle.F
                  }`}
                >
                  GRADE {report.grade}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {isIncident
                  ? 'Before vs After Stress Replay · Teaching model'
                  : isScenario
                  ? `${mission?.industryContext || 'Multi-Stage SLO Run'} · Teaching model (not a benchmark)`
                  : `3-Wave Stress Test · Peak ${peakRps.toLocaleString()} req/s · Teaching model (not a benchmark)`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-right font-mono shrink-0">
            <div
              className="whitespace-nowrap"
              title={isScenario ? 'Overall 99th percentile latency across stages' : 'Average peak latency across the 3 test waves'}
            >
              <span className="text-[10px] text-slate-500 block">{isScenario ? 'OVERALL P99' : 'AVG PEAK'}</span>
              {(() => {
                const p99Target = report.slos?.p99Ms ?? mission?.slos?.p99Ms ?? 360;
                const latHealthy = isScenario
                  ? report.avgLatency <= Math.round(p99Target * 0.8)
                  : report.avgLatency <= 45;
                const latWarn = isScenario
                  ? report.avgLatency <= p99Target
                  : report.avgLatency <= 100;
                return (
                  <span
                    className={`text-sm font-bold ${
                      latHealthy
                        ? 'text-emerald-700'
                        : latWarn
                        ? 'text-amber-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {report.avgLatency} ms
                  </span>
                );
              })()}
            </div>
            <div className="pl-3 border-l border-slate-300 flex items-center gap-0.5">
              {[1, 2, 3].map(s => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    s <= report.stars ? 'text-amber-500 fill-amber-500' : 'text-slate-300'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {!isIncident && !isScenario && (
          <div className="px-4 pt-2.5 bg-[#ECEAE3] border-b border-slate-300 flex gap-5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('telemetry')}
              className={`pb-2.5 font-bold flex items-center gap-1.5 border-b-2 transition-colors ${
                activeTab === 'telemetry'
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Results & Quick Check</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('docs')}
              className={`pb-2.5 font-bold flex items-center gap-1.5 border-b-2 transition-colors ${
                activeTab === 'docs'
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Why This Works (Learn)</span>
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {isIncident ? (
            (() => {
              const ba = report.beforeAfter || {
                before: { servedPct: 0, faultServedPct: 40, attemptsRps: 8000, attemptMult: 4, poolPct: 160, dbLoadPct: 267 },
                after: {
                  servedPct: Math.round((report.waveResults[2]?.endSuccessRate ?? 0) * 100),
                  faultServedPct: Math.round((report.waveResults[1]?.avgSuccessRate ?? 0) * 100),
                  attemptsRps: report.waveResults[2]?.endAttemptsRps ?? 2000,
                  attemptMult: 1,
                  poolPct: Math.round((report.waveResults[1]?.peakConnectionPoolLoad ?? 0) * 100),
                  dbLoadPct: Math.round((report.waveResults[2]?.endDbLoad ?? 0) * 100),
                },
              };
              const before = ba.before;
              const after = ba.after;
              const takeaway =
                report.incidentTakeaway ||
                (isSuccess
                  ? 'System recovered after the lag.'
                  : 'Retries kept spawning excess traffic into the database tank.');
              const predShortOpts = prediction?.shortOptions || prediction?.options || [];

              const renderSchematic = (snap, accent) => {
                const slotsFilled = Math.min(8, Math.max(1, Math.round((snap.poolPct / 100) * 8)));
                const tankH = Math.min(18, Math.max(3, Math.round(Math.min(1, snap.dbLoadPct / 100) * 18)));
                const dbOverflow = snap.dbLoadPct > 100;
                const retryCount = snap.attemptMult > 1.2 ? 4 : 1;
                return (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#EDF1F7] border border-slate-200">
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] font-mono font-bold text-slate-500">POOL</span>
                      <div className="grid grid-cols-4 gap-0.5 w-11">
                        {Array.from({ length: 8 }).map((_, i) => (
                          <span
                            key={i}
                            className={`h-1.5 rounded-[1px] ${
                              i < slotsFilled
                                ? snap.poolPct > 100
                                  ? 'bg-rose-600'
                                  : snap.poolPct > 75
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                : 'bg-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 flex-1 justify-center">
                      {Array.from({ length: retryCount }).map((_, i) => (
                        <span
                          key={i}
                          className={`w-2 h-2 rounded-full ${
                            dbOverflow || retryCount > 1 ? 'bg-rose-500' : accent === 'good' ? 'bg-emerald-500' : 'bg-blue-500'
                          }`}
                        />
                      ))}
                      <span className="text-[10px] font-mono font-bold text-slate-600 ml-1">
                        {snap.attemptMult}×
                      </span>
                    </div>

                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] font-mono font-bold text-slate-500">DB</span>
                      <svg width="20" height="22" viewBox="0 0 20 22" aria-label="Tank">
                        <rect x="3" y="3" width="14" height="17" rx="2" fill="#CBD5E1" stroke="#334155" strokeWidth="1.2" />
                        <rect
                          x="4"
                          y={20 - tankH}
                          width="12"
                          height={tankH}
                          rx="1"
                          fill={dbOverflow ? '#E11D48' : '#2563EB'}
                        />
                        {dbOverflow && (
                          <>
                            <circle cx="1.5" cy="5" r="1.4" fill="#E11D48" />
                            <circle cx="18.5" cy="6" r="1.4" fill="#E11D48" />
                          </>
                        )}
                      </svg>
                    </div>
                  </div>
                );
              };

              const renderComparisonRow = (label, bText, aText, bPct, aPct, badColor = 'bg-rose-500', goodColor = 'bg-emerald-500') => (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-mono font-bold text-slate-600">
                    <span>{label}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-[11px] font-mono">
                    <div className="p-2 rounded-lg bg-rose-50/70 border border-rose-200">
                      <div className="font-bold text-rose-900">{bText}</div>
                      <div className="w-full h-1.5 rounded-full bg-rose-200/70 overflow-hidden mt-1">
                        <div className={`h-full rounded-full ${badColor}`} style={{ width: `${Math.min(100, Math.max(6, bPct))}%` }} />
                      </div>
                    </div>
                    <div className={`p-2 rounded-lg border ${isSuccess ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50/70 border-amber-200'}`}>
                      <div className={`font-bold ${isSuccess ? 'text-emerald-900' : 'text-amber-900'}`}>{aText}</div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mt-1">
                        <div className={`h-full rounded-full ${isSuccess ? goodColor : 'bg-amber-500'}`} style={{ width: `${Math.min(100, Math.max(6, aPct))}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              );

              return (
                <div className="space-y-4">
                  {/* Side-by-Side Before vs After Visual Cards */}
                  <div className="p-3.5 rounded-xl bg-[#FAF8F4] border-2 border-slate-800 space-y-3" data-before-after="true">
                    <div className="grid grid-cols-2 gap-3 text-xs font-black uppercase tracking-wide">
                      <div className="text-rose-700">Before (Broken)</div>
                      <div className={isSuccess ? 'text-emerald-700' : 'text-amber-700'}>
                        After (Your Design)
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      {renderSchematic(before, 'bad')}
                      {renderSchematic(after, isSuccess ? 'good' : 'warn')}
                    </div>

                    {renderComparisonRow(
                      'Served % (Recovery / During Lag)',
                      `${before.servedPct}% (${before.faultServedPct}% lag)`,
                      `${after.servedPct}% (${after.faultServedPct}% lag)`,
                      before.servedPct,
                      after.servedPct
                    )}
                    {renderComparisonRow(
                      'Attempts',
                      `${before.attemptsRps.toLocaleString()}/s (${before.attemptMult}×)`,
                      `${after.attemptsRps.toLocaleString()}/s (${after.attemptMult}×)`,
                      Math.min(100, (before.attemptsRps / 8000) * 100),
                      Math.min(100, (after.attemptsRps / 8000) * 100),
                      'bg-rose-500',
                      'bg-blue-600'
                    )}
                    {renderComparisonRow(
                      'Pool Peak',
                      `${before.poolPct}%`,
                      `${after.poolPct}%`,
                      before.poolPct,
                      after.poolPct,
                      'bg-rose-500',
                      after.poolPct > 100 ? 'bg-rose-500' : 'bg-indigo-600'
                    )}
                  </div>

                  {/* Prediction Right / Wrong Result */}
                  {prediction && hasPrediction && (
                    <div
                      data-prediction-result={predictedCorrectly ? 'right' : 'wrong'}
                      className={`px-3 py-2 rounded-xl border-2 text-xs flex items-center justify-between gap-2 ${
                        predictedCorrectly
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-amber-50 border-amber-300 text-amber-950'
                      }`}
                    >
                      <span className="font-bold">
                        {predictedCorrectly ? '✓ Prediction Right' : '✕ Prediction Wrong'}
                      </span>
                      <span className="text-[11px] font-medium truncate">
                        {predictedCorrectly
                          ? (prediction.shortExplanation || predShortOpts[prediction.correctIndex])
                          : `Cause: ${predShortOpts[prediction.correctIndex]}`}
                      </span>
                    </div>
                  )}

                  {/* Single Takeaway Line */}
                  <div
                    data-takeaway="true"
                    className={`p-3 rounded-xl border-2 text-xs font-bold flex items-center gap-2 ${
                      isSuccess
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                        : 'bg-rose-50 border-rose-300 text-rose-900'
                    }`}
                  >
                    {isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <span>{takeaway}</span>
                  </div>

                  {/* Details ONLY on click ("Why?") */}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setShowWhy(v => !v)}
                      aria-expanded={showWhy}
                      className="px-3 py-1.5 rounded-lg border-2 border-slate-800 bg-white hover:bg-blue-50 text-xs font-bold text-slate-900 flex items-center gap-1.5"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
                      <span>{showWhy ? 'Hide Why' : 'Why?'}</span>
                    </button>
                  </div>

                  {showWhy && (
                    <div className="p-3.5 rounded-xl bg-[#FAF8F4] border-2 border-slate-300 space-y-2.5">
                      {report.diagnostics.map((diag, idx) => (
                        <div key={idx} className="text-[11px] font-medium text-slate-800">
                          {diag.replace('[FAIL]', '').replace('[PASS]', '').trim()}
                        </div>
                      ))}
                      {Array.isArray(report.tradeoffs) && report.tradeoffs.length > 0 && (
                        <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5 border-t border-slate-200 pt-2">
                          {report.tradeoffs.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      )}
                      {actionsTaken.length > 0 && (
                        <div className="text-[11px] text-slate-600 border-t border-slate-200 pt-2">
                          <strong>Edits ({actionsTaken.length}/{mission?.maxActions ?? 4}):</strong>{' '}
                          {actionsTaken.map((a) => a.label || String(a)).join(' · ')}
                        </div>
                      )}
                      {prediction && hasPrediction && (
                        <div className="text-[11px] text-slate-700 border-t border-slate-200 pt-2">
                          <strong>Prediction:</strong>{' '}
                          {predictedCorrectly ? 'Matched cause' : 'Different cause'} —{' '}
                          {prediction.explanation}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()
          ) : isScenario ? (
            <div data-scenario-report="true" className="space-y-4">
              {/* Top Outcome vs SLO Cards */}
              {(() => {
                const outcomes = report.outcomes || {};
                const slos = report.slos || mission?.slos || { availability: 0.98, p99Ms: 360 };
                const availTargetPct = Number((slos.availability * 100).toFixed(1));
                const availActualPct = outcomes.availabilityPct ?? 0;
                const availMet = (outcomes.availability ?? 0) >= slos.availability;
                const p99Actual = outcomes.p99Ms ?? report.avgLatency ?? 0;
                const p99Target = slos.p99Ms ?? 360;
                const p99Met = p99Actual <= p99Target;
                const totalCost = outcomes.totalCost ?? 0;
                const budget = outcomes.budget ?? mission?.budget ?? 0;
                const budgetMet = totalCost <= budget;
                const tradeoffs = report.scenarioTradeoffs;

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div
                        className={`p-3 rounded-xl border-2 ${
                          availMet ? 'bg-emerald-50/70 border-emerald-400' : 'bg-rose-50 border-rose-400'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-500">Availability</div>
                        <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                          {availActualPct}%
                        </div>
                        <div className="text-[10px] font-mono text-slate-600">
                          SLO ≥ {availTargetPct}%
                        </div>
                      </div>

                      <div
                        className={`p-3 rounded-xl border-2 ${
                          p99Met ? 'bg-emerald-50/70 border-emerald-400' : 'bg-rose-50 border-rose-400'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-500">Overall p99</div>
                        <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                          {p99Actual} ms
                        </div>
                        <div className="text-[10px] font-mono text-slate-600">
                          SLO ≤ {p99Target} ms
                        </div>
                      </div>

                      <div
                        className={`p-3 rounded-xl border-2 ${
                          budgetMet ? 'bg-emerald-50/70 border-emerald-400' : 'bg-rose-50 border-rose-400'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-500">Monthly Cost</div>
                        <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                          ${totalCost.toLocaleString()}
                        </div>
                        <div className="text-[10px] font-mono text-slate-600">
                          Budget ≤ ${budget.toLocaleString()}
                          {report.hintsUsed > 0 ? ` · -${report.hintsUsed}★ hint` : ''}
                        </div>
                      </div>
                    </div>

                    {/* Stage-by-Stage Progression */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(report.waveResults || []).map(w => (
                        <div
                          key={w.wave}
                          data-stage-card={w.stage ?? w.wave}
                          className={`p-3 rounded-xl border-2 space-y-2 ${
                            w.passed ? 'bg-[#FAF8F4] border-slate-300' : 'bg-rose-50 border-rose-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 truncate">{w.name}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                                w.passed
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-200 text-rose-800'
                              }`}
                            >
                              {w.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                            <div className="bg-white/80 border border-slate-200 rounded-lg px-2 py-1">
                              <span className="text-slate-500 block">LOAD</span>
                              <span className="font-bold text-slate-900">{(w.testRps || 0).toLocaleString()}/s</span>
                            </div>
                            <div className="bg-white/80 border border-slate-200 rounded-lg px-2 py-1">
                              <span className="text-slate-500 block">AVAIL</span>
                              <span className="font-bold text-slate-900">{w.availabilityPct}%</span>
                            </div>
                            <div className="bg-white/80 border border-slate-200 rounded-lg px-2 py-1">
                              <span className="text-slate-500 block">P99</span>
                              <span className="font-bold text-slate-900">{w.p99Ms}ms</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-600">
                            <span>
                              Peak node: <strong className="text-slate-800">{w.hottestNode}</strong> ({Math.round(w.hottestPct || 0)}%)
                            </span>
                            {(w.queueBacklogPeak > 0 || w.droppedWrites > 0) && (
                              <span className="font-mono text-slate-700">
                                Q {w.queueBacklogPeak}{w.droppedWrites > 0 ? ` · Drop ${w.droppedWrites}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Architecture Trade-Offs */}
                    {tradeoffs && (
                      <div data-tradeoffs="true" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-amber-700">
                            Trade-Off · Cost
                          </div>
                          <div className="text-xs font-extrabold text-slate-900">
                            ${tradeoffs.cost.totalCost.toLocaleString()} ({tradeoffs.cost.budgetPct}% budget)
                          </div>
                          <div className="text-[11px] text-slate-600">
                            ${tradeoffs.cost.costPer1kRps}/1k peak RPS
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-blue-700">
                            Trade-Off · Consistency
                          </div>
                          <div className="text-xs font-extrabold text-slate-900">
                            {tradeoffs.consistency.label}
                          </div>
                          <div className="text-[11px] text-slate-600 leading-snug">
                            {tradeoffs.consistency.detail}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-indigo-700">
                            Trade-Off · Complexity
                          </div>
                          <div className="text-xs font-extrabold text-slate-900">
                            {tradeoffs.complexity.level}
                          </div>
                          <div className="text-[11px] text-slate-600 leading-snug">
                            {tradeoffs.complexity.detail}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Outcome Diagnostics */}
                    {Array.isArray(report.diagnostics) && report.diagnostics.length > 0 && (
                      <div className="p-3 rounded-xl bg-[#ECEAE3] border border-slate-300 space-y-1">
                        {report.diagnostics.map((line, i) => (
                          <div key={i} className="font-mono text-[11px] text-slate-800">
                            {line}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          ) : activeTab === 'telemetry' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {report.waveResults.map(w => {
                  const srvPct = Math.round((w.serverLoad || 0) * 100);
                  const dbPct = Math.round((w.dbLoad || 0) * 100);
                  const srvMissing = (w.serverLoad || 0) >= 999;
                  const dbMissing = (w.dbLoad || 0) >= 999;
                  const poolPct = Math.round((w.peakConnectionPoolLoad || 0) * 100);
                  return (
                    <div
                      key={w.wave}
                      className={`p-3 rounded-xl border-2 space-y-2.5 ${
                        w.passed
                          ? 'bg-[#FAF8F4] border-slate-300'
                          : 'bg-rose-50 border-rose-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] font-bold text-slate-600">
                          WAVE {w.wave}{w.name ? ` · ${w.name}` : ''}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            w.passed
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-200 text-rose-800'
                          }`}
                        >
                          {w.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-indigo-700 font-bold">
                        {w.testRps.toLocaleString()} req/s · {w.latencyMs}ms
                      </div>
                      {(isIncident || (w.shedOrRejectedTotal || 0) > 0 || (w.duplicateCharges || 0) > 0) && (
                        <div className="text-[10px] font-mono text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>Goodput: {Math.round(w.endGoodput ?? 0).toLocaleString()}/s</span>
                          <span>Served: {Math.round((w.avgSuccessRate ?? 1) * 100)}%</span>
                          {(w.failedOrRejectedTotal || 0) > 0 && (
                            <span className="text-amber-700 font-semibold">
                              Failed/Rej: {Math.round(w.failedOrRejectedTotal).toLocaleString()}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="space-y-2 text-[10px] font-mono">
                        <div>
                          <div className="flex justify-between text-slate-600">
                            <span>Compute{isIncident && poolPct > 0 ? ` (Pool ${poolPct}%)` : ''}</span>
                            <span className={srvPct > 105 ? 'text-rose-600 font-bold' : 'text-slate-800 font-bold'}>
                              {srvMissing ? 'ERR' : `${srvPct}%`}
                            </span>
                          </div>
                          <LoadMeterBar pct={srvPct} />
                        </div>
                        <div>
                          <div className="flex justify-between text-slate-600">
                            <span>Storage</span>
                            <span className={dbPct > 110 ? 'text-rose-600 font-bold' : 'text-slate-800 font-bold'}>
                              {dbMissing ? 'ERR' : `${dbPct}%`}
                            </span>
                          </div>
                          <LoadMeterBar pct={dbPct} />
                        </div>
                        {(w.hasQueue || (w.bufferCapacity || 0) > 0 || (w.queueBacklogPeak || 0) > 0) && (
                          <div className="pt-1.5 mt-1 border-t border-slate-200/80 space-y-1">
                            <div className="flex justify-between text-slate-600">
                              <span>Queue Peak</span>
                              <span className={(w.droppedWrites || 0) > 0 ? 'text-rose-600 font-bold' : 'text-violet-700 font-bold'}>
                                {(w.queueBacklogPeak || 0).toLocaleString()} / {(w.bufferCapacity || 0).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                              <span>Dropped</span>
                              <span className={(w.droppedWrites || 0) > 0 ? 'text-rose-600 font-bold' : 'text-emerald-700 font-bold'}>
                                {(w.droppedWrites || 0).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                              <span>Queue End</span>
                              <span
                                className={`font-bold ${
                                  (w.droppedWrites || 0) > 0
                                    ? 'text-rose-600'
                                    : (w.endBacklog || 0) === 0
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {(w.droppedWrites || 0) > 0
                                  ? 'Overflow'
                                  : (w.endBacklog || 0) === 0
                                  ? 'Drained (0)'
                                  : `Buffered (${(w.endBacklog || 0).toLocaleString()})`}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                {report.diagnostics.map((diag, idx) => {
                  const isError = !diag.includes('[PASS]') && !diag.includes('SLA Benchmark Passed');
                  const cleanText = diag.replace('[FAIL]', '').replace('[PASS]', '').trim();
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                        isError
                          ? 'bg-rose-50 border-rose-200 text-rose-900'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      }`}
                    >
                      {isError ? (
                        <Wrench className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      )}
                      <span className="leading-relaxed font-medium">{cleanText}</span>
                    </div>
                  );
                })}
              </div>

              {isIncident && (
                <div className="p-4 rounded-xl bg-[#FAF8F4] border-2 border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900 font-black text-xs uppercase tracking-wide">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      <span>Incident Post-Mortem</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        isSuccess
                          ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                          : 'bg-rose-100 border-rose-300 text-rose-800'
                      }`}
                    >
                      {isSuccess ? 'Service Restored' : 'Incident Unresolved'}
                    </span>
                  </div>

                  {/* Prediction vs Actual Cause */}
                  {prediction && (
                    <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 uppercase">
                          Prediction vs Actual Root Cause
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            predictedCorrectly
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {predictedCorrectly ? 'Prediction Matched' : 'Different Root Cause'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-700">
                        <strong className="text-slate-900">Your prediction: </strong>
                        {hasPrediction
                          ? prediction.options?.[selectedPredictionIdx] || 'Selected option'
                          : 'None selected'}
                      </p>
                      <p className="text-[11px] text-slate-800">
                        <strong className="text-indigo-700">Actual cause: </strong>
                        {prediction.options?.[prediction.correctIndex]}
                        {prediction.explanation ? ` — ${prediction.explanation}` : ''}
                      </p>
                    </div>
                  )}

                  {/* Actions Taken */}
                  <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700 uppercase">
                        Actions Taken ({actionsTaken.length}/{mission?.maxActions ?? 4})
                      </span>
                      {(report.hintsUsed || 0) > 0 && (
                        <span className="text-[10px] font-bold text-amber-700">
                          Hints used: {report.hintsUsed} (-{report.hintsUsed * (mission?.hintCost ?? 1)} ★)
                        </span>
                      )}
                    </div>
                    {actionsTaken.length === 0 ? (
                      <p className="text-[11px] text-slate-500">No configuration or topology actions recorded.</p>
                    ) : (
                      <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5">
                        {actionsTaken.map((act, idx) => (
                          <li key={idx}>{act.label || String(act)}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Trade-offs & Rejected Users */}
                  <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-700 uppercase block">
                      Outcome &amp; Trade-Offs
                    </span>
                    <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-700">
                      <span>
                        Wave 3 Recovery Goodput:{' '}
                        <strong className="text-slate-900">
                          {Math.round(report.waveResults[report.waveResults.length - 1]?.endGoodput ?? 0).toLocaleString()}/s
                        </strong>
                      </span>
                      {(report.rejectedByBreakerTotal || 0) > 0 && (
                        <span className="text-amber-700">
                          Breaker Fast-Failed Requests:{' '}
                          <strong>{Math.round(report.rejectedByBreakerTotal).toLocaleString()}</strong>
                        </span>
                      )}
                      {(report.shedTotal || 0) > 0 && (
                        <span className="text-amber-700">
                          Load-Shed Requests:{' '}
                          <strong>{Math.round(report.shedTotal).toLocaleString()}</strong>
                        </span>
                      )}
                    </div>
                    {Array.isArray(report.tradeoffs) && report.tradeoffs.length > 0 ? (
                      <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5 pt-1">
                        {report.tradeoffs.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-slate-600">
                        {isSuccess
                          ? 'Steady throughput restored after fault cleared with zero dropped requests.'
                          : 'System failed to recover from sustained retry amplification after the 3s fault ended.'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {isSuccess && quiz && (
                <div className="p-4 rounded-xl bg-blue-50 border-2 border-blue-300 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-blue-900 font-bold text-xs">
                      <HelpCircle className="w-4 h-4 text-blue-600" />
                      <span>Quick Check to Unlock Next Level</span>
                    </div>
                    {quizPassed && (
                      <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px] font-bold">
                        VERIFIED
                      </span>
                    )}
                  </div>

                  <p className="text-slate-900 font-semibold leading-relaxed">{quiz.question}</p>

                  <div className="space-y-1.5">
                    {quiz.options.map((opt, idx) => {
                      const isPicked = selectedOption === idx;
                      const isCorrect = idx === quiz.correctIndex;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectQuizOption(idx)}
                          className={`w-full text-left p-2.5 rounded-xl border-2 text-[11px] transition-all flex items-start gap-2.5 ${
                            isPicked
                              ? isCorrect
                                ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold'
                                : 'bg-rose-50 border-rose-500 text-rose-900'
                              : 'bg-[#FAF8F4] hover:bg-blue-50 border-slate-300 text-slate-800'
                          }`}
                        >
                          <span className="font-mono font-bold text-blue-700">
                            {String.fromCharCode(65 + idx)}.
                          </span>
                          <span className="leading-relaxed">{opt}</span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedOption !== null && (
                    <div
                      className={`p-3 rounded-lg text-[11px] leading-relaxed font-medium ${
                        quizPassed
                          ? 'bg-emerald-100 border border-emerald-300 text-emerald-950'
                          : 'bg-rose-100 border border-rose-300 text-rose-900'
                      }`}
                    >
                      {quizPassed
                        ? `Correct! ${quiz.explanation}`
                        : 'Not quite — think about bottlenecks or consistency and try another option.'}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-900 font-bold">
                    <Server className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Compute</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {maxServerLoad <= 85
                      ? `Peak ${maxServerLoad}% — smooth queue times.`
                      : `Peak ${maxServerLoad}% — saturated CPU causes exponential delays.`}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-900 font-bold">
                    <Database className="w-3.5 h-3.5 text-blue-600" />
                    <span>Storage</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {maxDbLoad <= 80
                      ? `Peak ${maxDbLoad}% — safe disk & lock margin.`
                      : `Peak ${maxDbLoad}% — offload reads with Redis or buffer writes with Kafka.`}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-900 font-bold">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    <span>Resilience</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {report.waveResults.some(w => w.spof)
                      ? 'Single point of failure or wiring issue found.'
                      : 'Redundant copies kept traffic alive during faults.'}
                  </p>
                </div>
              </div>

              {learnings && (
                <div className="p-4 rounded-xl bg-[#FAF8F4] border border-slate-300 space-y-2">
                  <div className="text-xs font-bold text-indigo-700">{learnings.issueTitle}</div>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    <strong className="text-slate-900">Core Issue: </strong>
                    {learnings.whatWasTheIssue}
                  </p>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    <strong className="text-emerald-700">Real-World Fix: </strong>
                    {learnings.realWorldFix}
                  </p>
                  {learnings.howToIdentify && (
                    <ul className="list-disc list-inside text-[11px] text-slate-600 space-y-1 pt-1">
                      {learnings.howToIdentify.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="p-3.5 border-t border-slate-300 bg-[#ECEAE3] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            className="tactile-btn h-9 px-3.5 rounded-xl bg-[#FAF8F4] text-xs font-bold text-slate-800 flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Edit Design</span>
          </button>

          {isSuccess && !isLastMission && (
            <button
              type="button"
              disabled={!quizPassed}
              onClick={onNextMission}
              className={`h-9 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                quizPassed
                  ? 'tactile-btn-blue'
                  : 'bg-slate-200 text-slate-500 border border-slate-300 cursor-not-allowed'
              }`}
            >
              {!quizPassed && <Lock className="w-3.5 h-3.5" />}
              <span>{quizPassed ? (isScenario ? 'Next Scenario' : 'Next Mission') : 'Answer Quick Check Above'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
