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
    pct > 105 ? 'bg-rose-500' : pct > 80 ? 'bg-amber-400' : 'bg-emerald-400';
  return (
    <div className="w-full h-1.5 rounded-full bg-[#10141B] border border-[#283140] overflow-hidden mt-1">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function SiegeReportModal({
  report,
  mission,
  onNextMission,
  onRetry,
  onScrubReplay = null,
  isLastMission,
  selectedPredictionIdx = null,
  actionsTaken = [],
  lastChangeDelta = null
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
    S: 'bg-[#2DD4BF] text-[#0D1117] border-[#2DD4BF]',
    A: 'bg-emerald-500 text-[#0D1117] border-emerald-400',
    B: 'bg-amber-400 text-[#0D1117] border-amber-300',
    C: 'bg-orange-400 text-[#0D1117] border-orange-300',
    F: 'bg-rose-600 text-white border-rose-500'
  };

  const maxServerLoad = Math.max(...report.waveResults.map(w => Math.round((w.serverLoad || 0) * 100)));
  const maxDbLoad = Math.max(...report.waveResults.map(w => Math.round((w.dbLoad || 0) * 100)));
  const peakRps = Math.max(...report.waveResults.map(w => w.testRps));
  const xpAwarded = isSuccess ? (report.stars || 0) * 120 + 80 : 0;

  const handleSelectQuizOption = (idx) => {
    setSelectedOption(idx);
    if (quiz && idx === quiz.correctIndex) {
      setQuizPassed(true);
    }
  };

  return (
    <div
      onClick={onRetry}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] overflow-hidden flex flex-col max-h-[90vh] anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between gap-4 bg-[#1A212D]">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl border-2 flex items-center justify-center ${
                isSuccess
                  ? 'bg-emerald-950/70 border-emerald-500 text-emerald-400'
                  : 'bg-rose-950/70 border-rose-500 text-rose-400'
              }`}
            >
              {isSuccess ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-100">
                  {isSuccess ? 'Architecture Passed!' : 'Bottleneck Detected'}
                </h2>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-md border font-bold ${
                    gradeBadgeStyle[report.grade] || gradeBadgeStyle.F
                  }`}
                >
                  GRADE {report.grade}
                </span>
                {xpAwarded > 0 && (
                  <span
                    data-xp-awarded="true"
                    className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-emerald-950/70 border border-emerald-500/50 text-emerald-300 font-bold"
                  >
                    +{xpAwarded} XP
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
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
              title={isScenario ? 'Slowest 1% response time (p99 latency) across all scenario stages.' : 'Average peak latency across the three test waves.'}
            >
              <span className="text-[10px] text-slate-400 block">{isScenario ? 'SLOWEST 1% (P99 LATENCY)' : 'AVERAGE PEAK LATENCY'}</span>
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
                        ? 'text-emerald-400'
                        : latWarn
                        ? 'text-amber-300'
                        : 'text-rose-400'
                    }`}
                  >
                    {report.avgLatency} ms
                  </span>
                );
              })()}
            </div>
            <div className="pl-3 border-l border-[#283140] flex items-center gap-0.5">
              {[1, 2, 3].map(s => (
                <Star
                  key={s}
                  className={`w-4 h-4 ${
                    s <= report.stars ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* At-a-glance 3-Cue Strip: What Happened | What Changed | What Next */}
        <div className="px-4 py-2 bg-[#10141B] border-b border-[#283140] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
          <div className="truncate text-slate-300">
            <span className="text-slate-500">NOW:</span>{' '}
            <strong className={isSuccess ? 'text-emerald-400' : 'text-rose-400'}>
              {isSuccess ? `Grade ${report.grade} · ${report.avgLatency}ms` : `Failed · Peak ${report.avgLatency}ms`}
            </strong>
          </div>
          <div className="truncate text-slate-300">
            <span className="text-slate-500">CHANGED:</span>{' '}
            <strong className="text-amber-300">
              {lastChangeDelta ? `${lastChangeDelta.label} (${lastChangeDelta.summary})` : actionsTaken.length > 0 ? `${actionsTaken.length} edits applied` : 'Initial run'}
            </strong>
          </div>
          <div className="truncate text-slate-300">
            <span className="text-slate-500">NEXT:</span>{' '}
            <strong className="text-[#2DD4BF]">
              {!isSuccess
                ? 'Inspect Logs & adjust design'
                : !quizPassed
                ? 'Complete check below to advance'
                : report.stars < 3
                ? 'Retry for 3★ or continue'
                : 'Continue to next stage'}
            </strong>
          </div>
        </div>

        {!isIncident && !isScenario && (
          <div className="px-4 pt-2.5 bg-[#141922] border-b border-[#283140] flex gap-5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('telemetry')}
              className={`pb-2.5 font-bold flex items-center gap-1.5 border-b-2 transition-colors ${
                activeTab === 'telemetry'
                  ? 'border-[#60A5FA] text-[#60A5FA]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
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
                  ? 'border-[#60A5FA] text-[#60A5FA]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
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
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#10141B] border border-[#283140]">
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] font-mono font-bold text-slate-400">POOL</span>
                      <div className="grid grid-cols-4 gap-0.5 w-11">
                        {Array.from({ length: 8 }).map((_, i) => (
                          <span
                            key={i}
                            className={`h-1.5 rounded-[1px] ${
                              i < slotsFilled
                                ? snap.poolPct > 100
                                  ? 'bg-rose-500'
                                  : snap.poolPct > 75
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                                : 'bg-[#283140]'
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
                            dbOverflow || retryCount > 1 ? 'bg-rose-500' : accent === 'good' ? 'bg-emerald-400' : 'bg-[#60A5FA]'
                          }`}
                        />
                      ))}
                      <span className="text-[10px] font-mono font-bold text-slate-300 ml-1">
                        {snap.attemptMult}×
                      </span>
                    </div>

                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] font-mono font-bold text-slate-400">DB</span>
                      <svg width="20" height="22" viewBox="0 0 20 22" aria-label="Tank">
                        <rect x="3" y="3" width="14" height="17" rx="2" fill="#1A212D" stroke="#475569" strokeWidth="1.2" />
                        <rect
                          x="4"
                          y={20 - tankH}
                          width="12"
                          height={tankH}
                          rx="1"
                          fill={dbOverflow ? '#FB7185' : '#60A5FA'}
                        />
                        {dbOverflow && (
                          <>
                            <circle cx="1.5" cy="5" r="1.4" fill="#FB7185" />
                            <circle cx="18.5" cy="6" r="1.4" fill="#FB7185" />
                          </>
                        )}
                      </svg>
                    </div>
                  </div>
                );
              };

              const renderComparisonRow = (label, bText, aText, bPct, aPct, badColor = 'bg-rose-500', goodColor = 'bg-emerald-500') => (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-mono font-bold text-slate-400">
                    <span>{label}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-[11px] font-mono">
                    <div className="p-2 rounded-lg bg-rose-950/40 border border-rose-500/40">
                      <div className="font-bold text-rose-300">{bText}</div>
                      <div className="w-full h-1.5 rounded-full bg-[#10141B] overflow-hidden mt-1">
                        <div className={`h-full rounded-full ${badColor}`} style={{ width: `${Math.min(100, Math.max(6, bPct))}%` }} />
                      </div>
                    </div>
                    <div className={`p-2 rounded-lg border ${isSuccess ? 'bg-emerald-950/40 border-emerald-500/40' : 'bg-amber-950/40 border-amber-500/40'}`}>
                      <div className={`font-bold ${isSuccess ? 'text-emerald-300' : 'text-amber-300'}`}>{aText}</div>
                      <div className="w-full h-1.5 rounded-full bg-[#10141B] overflow-hidden mt-1">
                        <div className={`h-full rounded-full ${isSuccess ? goodColor : 'bg-amber-400'}`} style={{ width: `${Math.min(100, Math.max(6, aPct))}%` }} />
                      </div>
                    </div>
                  </div>
                </div>
              );

              return (
                <div className="space-y-4">
                  {/* Side-by-Side Before vs After Visual Cards */}
                  <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#39465A] space-y-3" data-before-after="true">
                    <div className="grid grid-cols-2 gap-3 text-xs font-black uppercase tracking-wide">
                      <div className="text-rose-400">Before (Broken)</div>
                      <div className={isSuccess ? 'text-emerald-400' : 'text-amber-400'}>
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
                      'bg-[#60A5FA]'
                    )}
                    {renderComparisonRow(
                      'Pool Peak',
                      `${before.poolPct}%`,
                      `${after.poolPct}%`,
                      before.poolPct,
                      after.poolPct,
                      'bg-rose-500',
                      after.poolPct > 100 ? 'bg-rose-500' : 'bg-[#FB923C]'
                    )}
                  </div>

                  {/* Prediction Right / Wrong Result */}
                  {prediction && hasPrediction && (
                    <div
                      data-prediction-result={predictedCorrectly ? 'right' : 'wrong'}
                      className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        predictedCorrectly
                          ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                          : 'bg-amber-950/50 border-amber-500/50 text-amber-200'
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
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                      isSuccess
                        ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                        : 'bg-rose-950/50 border-rose-500/50 text-rose-200'
                    }`}
                  >
                    {isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{takeaway}</span>
                  </div>

                  {/* Details ONLY on click ("Why?") */}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setShowWhy(v => !v)}
                      aria-expanded={showWhy}
                      className="px-3 py-1.5 rounded-lg border border-[#39465A] bg-[#1A212D] hover:bg-[#242D3B] text-xs font-bold text-slate-100 flex items-center gap-1.5"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-[#60A5FA]" />
                      <span>{showWhy ? 'Hide Why' : 'Why?'}</span>
                    </button>
                  </div>

                  {showWhy && (
                    <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2.5">
                      {report.diagnostics.map((diag, idx) => (
                        <div key={idx} className="text-[11px] font-medium text-slate-200">
                          {diag.replace('[FAIL]', '').replace('[PASS]', '').trim()}
                        </div>
                      ))}
                      {Array.isArray(report.tradeoffs) && report.tradeoffs.length > 0 && (
                        <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-0.5 border-t border-[#283140] pt-2">
                          {report.tradeoffs.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      )}
                      {actionsTaken.length > 0 && (
                        <div className="text-[11px] text-slate-400 border-t border-[#283140] pt-2">
                          <strong className="text-slate-200">Edits ({actionsTaken.length}/{mission?.maxActions ?? 4}):</strong>{' '}
                          {actionsTaken.map((a) => a.label || String(a)).join(' · ')}
                        </div>
                      )}
                      {prediction && hasPrediction && (
                        <div className="text-[11px] text-slate-300 border-t border-[#283140] pt-2">
                          <strong className="text-slate-100">Prediction:</strong>{' '}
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
                        className={`p-3 rounded-xl border ${
                          availMet ? 'bg-emerald-950/40 border-emerald-500/50' : 'bg-rose-950/40 border-rose-500/50'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-400">Availability</div>
                        <div className="text-lg font-extrabold text-slate-100 mt-0.5">
                          {availActualPct}%
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Service Goal (SLO) ≥ {availTargetPct}%
                        </div>
                      </div>

                      <div
                        className={`p-3 rounded-xl border ${
                          p99Met ? 'bg-emerald-950/40 border-emerald-500/50' : 'bg-rose-950/40 border-rose-500/50'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-400">Slowest 1% Speed (p99)</div>
                        <div className="text-lg font-extrabold text-slate-100 mt-0.5">
                          {p99Actual} ms
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Service Goal (SLO) ≤ {p99Target} ms
                        </div>
                      </div>

                      <div
                        className={`p-3 rounded-xl border ${
                          budgetMet ? 'bg-emerald-950/40 border-emerald-500/50' : 'bg-rose-950/40 border-rose-500/50'
                        }`}
                      >
                        <div className="text-[10px] font-mono uppercase text-slate-400">Monthly Cost</div>
                        <div className="text-lg font-extrabold text-slate-100 mt-0.5">
                          ${totalCost.toLocaleString()}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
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
                          className={`p-3 rounded-xl border space-y-2 ${
                            w.passed ? 'bg-[#1A212D] border-[#283140]' : 'bg-rose-950/40 border-rose-500/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-100 truncate">{w.name}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                                w.passed
                                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                                  : 'bg-rose-950 text-rose-300 border border-rose-500/40'
                              }`}
                            >
                              {w.passed ? 'PASS' : 'FAIL'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono">
                            <div className="bg-[#10141B] border border-[#283140] rounded-lg px-2 py-1">
                              <span className="text-slate-400 block">LOAD</span>
                              <span className="font-bold text-slate-100">{(w.testRps || 0).toLocaleString()}/s</span>
                            </div>
                            <div className="bg-[#10141B] border border-[#283140] rounded-lg px-2 py-1">
                              <span className="text-slate-400 block">AVAIL</span>
                              <span className="font-bold text-slate-100">{w.availabilityPct}%</span>
                            </div>
                            <div className="bg-[#10141B] border border-[#283140] rounded-lg px-2 py-1">
                              <span className="text-slate-400 block">P99</span>
                              <span className="font-bold text-slate-100">{w.p99Ms}ms</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span>
                              Peak node: <strong className="text-slate-200">{w.hottestNode}</strong> ({Math.round(w.hottestPct || 0)}%)
                            </span>
                            {(w.queueBacklogPeak > 0 || w.droppedWrites > 0) && (
                              <span className="font-mono text-[#C084FC]">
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
                        <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-amber-400">
                            Trade-Off · Cost
                          </div>
                          <div className="text-xs font-extrabold text-slate-100">
                            ${tradeoffs.cost.totalCost.toLocaleString()} ({tradeoffs.cost.budgetPct}% budget)
                          </div>
                          <div className="text-[11px] text-slate-400">
                            ${tradeoffs.cost.costPer1kRps}/1k peak RPS
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-[#60A5FA]">
                            Trade-Off · Consistency
                          </div>
                          <div className="text-xs font-extrabold text-slate-100">
                            {tradeoffs.consistency.label}
                          </div>
                          <div className="text-[11px] text-slate-400 leading-snug">
                            {tradeoffs.consistency.detail}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                          <div className="text-[10px] font-mono uppercase font-bold text-[#2DD4BF]">
                            Trade-Off · Complexity
                          </div>
                          <div className="text-xs font-extrabold text-slate-100">
                            {tradeoffs.complexity.level}
                          </div>
                          <div className="text-[11px] text-slate-400 leading-snug">
                            {tradeoffs.complexity.detail}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Outcome Diagnostics */}
                    {Array.isArray(report.diagnostics) && report.diagnostics.length > 0 && (
                      <div className="p-3 rounded-xl bg-[#10141B] border border-[#283140] space-y-1">
                        {report.diagnostics.map((line, i) => (
                          <div key={i} className="font-mono text-[11px] text-slate-200">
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
                      className={`p-3 rounded-xl border space-y-2.5 ${
                        w.passed
                          ? 'bg-[#1A212D] border-[#283140]'
                          : 'bg-rose-950/40 border-rose-500/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] font-bold text-slate-400">
                          WAVE {w.wave}{w.name ? ` · ${w.name}` : ''}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            w.passed
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                              : 'bg-rose-950 text-rose-300 border border-rose-500/40'
                          }`}
                        >
                          {w.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-[#2DD4BF] font-bold">
                        {w.testRps.toLocaleString()} req/s · {w.latencyMs}ms
                      </div>
                      {(isIncident || (w.shedOrRejectedTotal || 0) > 0 || (w.duplicateCharges || 0) > 0) && (
                        <div className="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                          <span>Goodput: {Math.round(w.endGoodput ?? 0).toLocaleString()}/s</span>
                          <span>Served: {Math.round((w.avgSuccessRate ?? 1) * 100)}%</span>
                          {(w.failedOrRejectedTotal || 0) > 0 && (
                            <span className="text-amber-300 font-semibold">
                              Failed/Rej: {Math.round(w.failedOrRejectedTotal).toLocaleString()}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="space-y-2 text-[10px] font-mono">
                        <div>
                          <div className="flex justify-between text-slate-400">
                            <span>Compute{isIncident && poolPct > 0 ? ` (Pool ${poolPct}%)` : ''}</span>
                            <span className={srvPct > 105 ? 'text-rose-400 font-bold' : 'text-slate-200 font-bold'}>
                              {srvMissing ? 'ERR' : `${srvPct}%`}
                            </span>
                          </div>
                          <LoadMeterBar pct={srvPct} />
                        </div>
                        <div>
                          <div className="flex justify-between text-slate-400">
                            <span>Storage</span>
                            <span className={dbPct > 110 ? 'text-rose-400 font-bold' : 'text-slate-200 font-bold'}>
                              {dbMissing ? 'ERR' : `${dbPct}%`}
                            </span>
                          </div>
                          <LoadMeterBar pct={dbPct} />
                        </div>
                        {(w.hasQueue || (w.bufferCapacity || 0) > 0 || (w.queueBacklogPeak || 0) > 0) && (
                          <div className="pt-1.5 mt-1 border-t border-[#283140] space-y-1">
                            <div className="flex justify-between text-slate-400">
                              <span>Queue Peak</span>
                              <span className={(w.droppedWrites || 0) > 0 ? 'text-rose-400 font-bold' : 'text-[#C084FC] font-bold'}>
                                {(w.queueBacklogPeak || 0).toLocaleString()} / {(w.bufferCapacity || 0).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-400">
                              <span>Dropped</span>
                              <span className={(w.droppedWrites || 0) > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                                {(w.droppedWrites || 0).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-400">
                              <span>Queue End</span>
                              <span
                                className={`font-bold ${
                                  (w.droppedWrites || 0) > 0
                                    ? 'text-rose-400'
                                    : (w.endBacklog || 0) === 0
                                    ? 'text-emerald-400'
                                    : 'text-amber-300'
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
                          ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                          : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                      }`}
                    >
                      {isError ? (
                        <Wrench className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      )}
                      <span className="leading-relaxed font-medium">{cleanText}</span>
                    </div>
                  );
                })}
              </div>

              {isIncident && (
                <div className="p-4 rounded-xl bg-[#1A212D] border border-[#39465A] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-100 font-black text-xs uppercase tracking-wide">
                      <ShieldAlert className="w-4 h-4 text-rose-400" />
                      <span>Incident Post-Mortem</span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        isSuccess
                          ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                          : 'bg-rose-950/70 border-rose-500/50 text-rose-300'
                      }`}
                    >
                      {isSuccess ? 'Service Restored' : 'Incident Unresolved'}
                    </span>
                  </div>

                  {/* Prediction vs Actual Cause */}
                  {prediction && (
                    <div className="p-3 rounded-lg bg-[#10141B] border border-[#283140] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-300 uppercase">
                          Prediction vs Actual Root Cause
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            predictedCorrectly
                              ? 'bg-emerald-950 text-emerald-300'
                              : 'bg-amber-950 text-amber-300'
                          }`}
                        >
                          {predictedCorrectly ? 'Prediction Matched' : 'Different Root Cause'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        <strong className="text-slate-100">Your prediction: </strong>
                        {hasPrediction
                          ? prediction.options?.[selectedPredictionIdx] || 'Selected option'
                          : 'None selected'}
                      </p>
                      <p className="text-[11px] text-slate-200">
                        <strong className="text-[#2DD4BF]">Actual cause: </strong>
                        {prediction.options?.[prediction.correctIndex]}
                        {prediction.explanation ? ` — ${prediction.explanation}` : ''}
                      </p>
                    </div>
                  )}

                  {/* Actions Taken */}
                  <div className="p-3 rounded-lg bg-[#10141B] border border-[#283140] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-300 uppercase">
                        Actions Taken ({actionsTaken.length}/{mission?.maxActions ?? 4})
                      </span>
                      {(report.hintsUsed || 0) > 0 && (
                        <span className="text-[10px] font-bold text-amber-300">
                          Hints used: {report.hintsUsed} (-{report.hintsUsed * (mission?.hintCost ?? 1)} ★)
                        </span>
                      )}
                    </div>
                    {actionsTaken.length === 0 ? (
                      <p className="text-[11px] text-slate-400">No configuration or topology actions recorded.</p>
                    ) : (
                      <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-0.5">
                        {actionsTaken.map((act, idx) => (
                          <li key={idx}>{act.label || String(act)}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Trade-offs & Rejected Users */}
                  <div className="p-3 rounded-lg bg-[#10141B] border border-[#283140] space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-300 uppercase block">
                      Outcome &amp; Trade-Offs
                    </span>
                    <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-300">
                      <span>
                        Wave 3 Recovery Goodput:{' '}
                        <strong className="text-slate-100">
                          {Math.round(report.waveResults[report.waveResults.length - 1]?.endGoodput ?? 0).toLocaleString()}/s
                        </strong>
                      </span>
                      {(report.rejectedByBreakerTotal || 0) > 0 && (
                        <span className="text-amber-300">
                          Breaker Fast-Failed Requests:{' '}
                          <strong>{Math.round(report.rejectedByBreakerTotal).toLocaleString()}</strong>
                        </span>
                      )}
                      {(report.shedTotal || 0) > 0 && (
                        <span className="text-amber-300">
                          Load-Shed Requests:{' '}
                          <strong>{Math.round(report.shedTotal).toLocaleString()}</strong>
                        </span>
                      )}
                    </div>
                    {Array.isArray(report.tradeoffs) && report.tradeoffs.length > 0 ? (
                      <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-0.5 pt-1">
                        {report.tradeoffs.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        {isSuccess
                          ? 'Steady throughput restored after fault cleared with zero dropped requests.'
                          : 'System failed to recover from sustained retry amplification after the 3s fault ended.'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {isSuccess && quiz && (
                <div className="p-4 rounded-xl bg-[#1A212D] border border-[#39465A] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#60A5FA] font-bold text-xs">
                      <HelpCircle className="w-4 h-4 text-[#60A5FA]" />
                      <span>Quick Check to Unlock Next Level</span>
                    </div>
                    {quizPassed && (
                      <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px] font-bold">
                        VERIFIED
                      </span>
                    )}
                  </div>

                  <p className="text-slate-100 font-semibold leading-relaxed">{quiz.question}</p>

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
                                ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-semibold'
                                : 'bg-rose-950/60 border-rose-500 text-rose-200'
                              : 'bg-[#10141B] hover:bg-[#222B39] border-[#283140] text-slate-200'
                          }`}
                        >
                          <span className="font-mono font-bold text-[#60A5FA]">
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
                          ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-200'
                          : 'bg-rose-950/60 border border-rose-500/40 text-rose-200'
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
                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-100 font-bold">
                    <Server className="w-3.5 h-3.5 text-[#FB923C]" />
                    <span>Compute</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {maxServerLoad <= 85
                      ? `Peak ${maxServerLoad}% — smooth queue times.`
                      : `Peak ${maxServerLoad}% — saturated CPU causes exponential delays.`}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-100 font-bold">
                    <Database className="w-3.5 h-3.5 text-[#60A5FA]" />
                    <span>Storage</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {maxDbLoad <= 80
                      ? `Peak ${maxDbLoad}% — safe disk & lock margin.`
                      : `Peak ${maxDbLoad}% — offload reads with Redis or buffer writes with Kafka.`}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-100 font-bold">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                    <span>Resilience</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {report.waveResults.some(w => w.spof)
                      ? 'Single point of failure or wiring issue found.'
                      : 'Redundant copies kept traffic alive during faults.'}
                  </p>
                </div>
              </div>

              {learnings && (
                <div className="p-4 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2">
                  <div className="text-xs font-bold text-[#2DD4BF]">{learnings.issueTitle}</div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    <strong className="text-slate-100">Core Issue: </strong>
                    {learnings.whatWasTheIssue}
                  </p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    <strong className="text-emerald-400">Real-World Fix: </strong>
                    {learnings.realWorldFix}
                  </p>
                  {learnings.howToIdentify && (
                    <ul className="list-disc list-inside text-[11px] text-slate-400 space-y-1 pt-1">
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

        <div className="p-3.5 border-t border-[#283140] bg-[#1A212D] flex items-center justify-end gap-2.5">
          {onScrubReplay && report?.replay?.snapshots?.length > 0 && (
            <button
              type="button"
              data-testid="report-scrub-replay-btn"
              onClick={onScrubReplay}
              className="tactile-btn h-9 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 mr-auto"
            >
              <Activity className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span>Rewind Replay ({report.replay.totalSeconds}s)</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="tactile-btn h-9 px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5"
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
                  : 'bg-[#10141B] text-slate-500 border border-[#283140] cursor-not-allowed'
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
