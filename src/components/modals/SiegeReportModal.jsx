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

  useEffect(() => {
    setSelectedOption(null);
    setQuizPassed(!mission?.quiz);
    setActiveTab('telemetry');
  }, [report, mission]);

  if (!report) return null;

  const isSuccess = report.success;
  const learnings = mission?.learnings;
  const quiz = mission?.quiz;
  const isIncident = mission?.mode === 'INCIDENT';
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
                3-Wave Stress Test · Peak {peakRps.toLocaleString()} req/s · Teaching model (not a benchmark)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-right font-mono">
            <div title="Average peak latency across the 3 test waves">
              <span className="text-[10px] text-slate-500 block">AVG PEAK</span>
              <span
                className={`text-sm font-bold ${
                  report.avgLatency <= 45
                    ? 'text-emerald-700'
                    : report.avgLatency <= 100
                    ? 'text-amber-700'
                    : 'text-rose-700'
                }`}
              >
                {report.avgLatency} ms
              </span>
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

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {activeTab === 'telemetry' ? (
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
              <span>{quizPassed ? 'Next Mission' : 'Answer Quick Check Above'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
