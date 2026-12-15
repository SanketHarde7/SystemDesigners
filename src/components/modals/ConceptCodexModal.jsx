import React, { useState } from 'react';
import { X, BookOpen, Search, ArrowRight } from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ARCHITECTURE_STAGES, getComponentMeta } from '../../constants/architectureSymbols';
import { ComponentIcon } from '../shared/VisualSymbols';

export function ConceptCodexModal({ onClose }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const weapons = Object.values(WEAPON_REGISTRY);

  const filtered = weapons.filter(w => {
    const meta = getComponentMeta(w.id);
    if (stageFilter !== 'ALL' && meta.stage !== stageFilter) return false;
    const q = searchTerm.toLowerCase();
    return (
      !q ||
      meta.shortName.toLowerCase().includes(q) ||
      w.name.toLowerCase().includes(q) ||
      w.realName.toLowerCase().includes(q) ||
      w.eli5.title.toLowerCase().includes(q)
    );
  });

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] flex flex-col max-h-[86vh] overflow-hidden anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-950/70 border border-emerald-500/40 flex items-center justify-center">
              <BookOpen className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">Visual Component Guide</h2>
              <div className="text-[11px] text-slate-400">
                Click any stage in the request pipeline to learn what each part does
              </div>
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

        <div className="p-3.5 border-b border-[#283140] bg-[#141922] space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setStageFilter('ALL')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 border ${
                stageFilter === 'ALL'
                  ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
                  : 'bg-[#1A212D] text-slate-300 border-[#283140] hover:border-[#39465A]'
              }`}
            >
              All 12 Parts
            </button>
            {ARCHITECTURE_STAGES.map((stage, i) => (
              <React.Fragment key={stage.id}>
                {i > 0 && <ArrowRight className="w-3 h-3 text-slate-500 shrink-0" />}
                <button
                  type="button"
                  onClick={() => setStageFilter(stage.id)}
                  style={stageFilter === stage.id ? { borderColor: stage.color } : undefined}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 shrink-0 border transition-colors ${
                    stageFilter === stage.id
                      ? 'bg-[#242D3B] text-slate-100'
                      : 'bg-[#1A212D] text-slate-300 border-[#283140] hover:border-[#39465A]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.color }} />
                  <span>
                    {stage.step}. {stage.shortTitle}
                  </span>
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search (e.g., Cache, Database, Kafka, Load Balancer)..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#10141B] border border-[#283140] rounded-lg pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#60A5FA]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#0D1117]">
          {filtered.map(w => {
            const meta = getComponentMeta(w.id);
            return (
              <div
                key={w.id}
                style={{
                  background: 'var(--surface-gradient-card)',
                  boxShadow: `0 3px 0 ${meta.shadowColor}`
                }}
                className="p-3.5 rounded-xl border border-[#334054] space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
                        style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
                      >
                        <ComponentIcon iconName={w.icon} color={meta.accent} className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-slate-100">{meta.shortName}</h3>
                        <span className="text-[10px] text-slate-400">{meta.techTag}</span>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-950/60 border border-amber-500/40 text-amber-300 font-bold">
                      ${w.cost}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-[#10141B] border border-[#283140] text-[11px] space-y-1">
                    <div className="font-bold text-slate-100 flex items-center gap-1.5">
                      <span>{meta.glyph}</span>
                      <span>{w.eli5.title}</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{w.eli5.analogy}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div className="p-2 rounded-lg bg-emerald-950/40 border border-emerald-500/40 text-slate-200">
                    <span className="text-emerald-400 font-mono font-bold block mb-0.5">PROS</span>
                    {w.interview.pros}
                  </div>
                  <div className="p-2 rounded-lg bg-amber-950/40 border border-amber-500/40 text-slate-200">
                    <span className="text-amber-400 font-mono font-bold block mb-0.5">LIMIT</span>
                    {w.interview.cons}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
