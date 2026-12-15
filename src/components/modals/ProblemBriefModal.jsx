import React from 'react';
import { X, FileText, AlertTriangle, CheckCircle2, Activity, Coins, Zap, Info } from 'lucide-react';
import { ArchitectureMiniFlow, TrafficMixBar } from '../shared/VisualSymbols';

export function ProblemBriefModal({ mission, nodes = [], metrics = null, onClose }) {
  if (!mission) return null;
  const isScenario = mission.mode === 'SANDBOX_SCENARIO';
  const brief = mission.problemBrief || {
    scenario: mission.industryContext || mission.objective,
    bottleneck: isScenario
      ? 'Watch how latency, error rate, and node saturation evolve as traffic stages progress from steady launch to flash burst and storage slowdown.'
      : mission.eli5Summary,
    goal: isScenario
      ? `Meet all SLOs (${((mission.slos?.availability ?? 0.98) * 100).toFixed(1)}% availability, p99 ≤ ${mission.slos?.p99Ms ?? 360}ms) within the $${(mission.budget || 3800).toLocaleString()} budget.`
      : mission.objective
  };

  const peakRps = isScenario
    ? Math.max(...(mission.stages || []).map(s => s.rps || 0), mission.targetRps || 0)
    : Math.round((mission.targetRps || 0) * 1.35);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] overflow-hidden flex flex-col max-h-[88vh] anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#10141B] border border-[#283140] flex items-center justify-center">
              <FileText className="w-4 h-4 text-[#60A5FA]" />
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF] font-bold">
                {isScenario ? 'Build From Scratch · Scenario Context' : `Scenario Overview · ${mission.concept}`}
              </div>
              <h2 className="text-sm font-bold text-slate-100">{mission.title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
              Current Architecture Flow
            </div>
            <ArchitectureMiniFlow nodes={nodes} metrics={metrics} targetRps={mission.targetRps} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]" title="Highest incoming requests per second expected across test stages.">
              <div className="text-[10px] text-[#2DD4BF] font-bold">PEAK TRAFFIC (REQUESTS PER SECOND)</div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">
                {peakRps.toLocaleString()} /s
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]" title="Maximum allowed monthly hardware spending in dollars.">
              <div className="text-[10px] text-amber-400 font-bold flex items-center gap-1">
                <Coins className="w-3 h-3 text-amber-400" /> MONTHLY BUDGET
              </div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">${mission.budget}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]" title="Minimum successful requests target or maximum power draw limit.">
              <div className="text-[10px] text-[#60A5FA] font-bold flex items-center gap-1">
                <Zap className="w-3 h-3 text-[#60A5FA]" /> {isScenario ? 'AVAILABILITY GOAL (SLO)' : 'POWER LIMIT (MEGAWATTS)'}
              </div>
              <div className="text-sm font-bold text-slate-100 mt-0.5">
                {isScenario
                  ? `≥ ${((mission.slos?.availability ?? 0.98) * 100).toFixed(1)}%`
                  : `${mission.maxPower} MW`}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]" title="Target response latency speed required for passing this scenario.">
              <div className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                <Activity className="w-3 h-3 text-emerald-400" /> {isScenario ? 'SLOWEST 1% SPEED GOAL (P99 SLO)' : 'TARGET RESPONSE SPEED'}
              </div>
              <div className="text-sm font-bold text-emerald-300 mt-0.5">
                {isScenario ? `≤ ${mission.slos?.p99Ms ?? 360} ms` : '< 60 ms'}
              </div>
            </div>
          </div>

          {isScenario && Array.isArray(mission.stages) && mission.stages.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2">
              <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                Launch Traffic Stages
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                {mission.stages.map(st => (
                  <div key={st.stage || st.label} className="p-2 rounded-lg bg-[#10141B] border border-[#283140]">
                    <div className="font-bold text-slate-100">{st.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {st.rps.toLocaleString()}/s · R {Math.round((st.trafficProfile?.read || 0) * 100)}% / W {Math.round((st.trafficProfile?.write || 0) * 100)}%
                      {st.events?.length ? ` · +${st.events[0].dbSlowdownMs || 0}ms DB lag` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-2">
            <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">
              Traffic Composition
            </div>
            <TrafficMixBar trafficProfile={mission.trafficProfile} />
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1">
              <div className="text-[11px] font-bold text-slate-100 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#60A5FA]" />
                <span>Industry Context</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{brief.scenario}</p>
            </div>

            {!isScenario && (
              <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 space-y-1">
                <div className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  <span>Why It Fails Right Now</span>
                </div>
                <p className="text-xs text-rose-200 leading-relaxed">{brief.bottleneck}</p>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-1">
              <div className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Target SLOs</span>
              </div>
              <p className="text-xs text-emerald-200 leading-relaxed">{brief.goal}</p>
            </div>
          </div>
        </div>

        <div className="p-3.5 border-t border-[#283140] bg-[#1A212D] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="tactile-btn-blue h-9 px-5 rounded-xl text-xs font-bold"
          >
            Back to Whiteboard
          </button>
        </div>
      </div>
    </div>
  );
}
