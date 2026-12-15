import React from 'react';
import { ArrowRight, Sparkles, HelpCircle } from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { getComponentMeta } from '../../constants/architectureSymbols';
import { ComponentIcon } from '../shared/VisualSymbols';

export function UnlockCelebrationModal({ weaponId, onWatchTutorial = null, onClose }) {
  if (!weaponId) return null;
  const weapon = WEAPON_REGISTRY[weaponId];
  if (!weapon) return null;
  const meta = getComponentMeta(weaponId);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: `0 6px 0 ${meta.shadowColor}, var(--shadow-panel)` }}
        className="w-full max-w-md bg-[#141922] border-2 border-[#39465A] rounded-2xl overflow-hidden flex flex-col anim-modal-panel animate-unlock-rise"
      >
        <div className="p-5 border-b border-[#283140] bg-[#1A212D] flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl border flex items-center justify-center"
            style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
          >
            <ComponentIcon iconName={weapon.icon} color={meta.accent} className="w-5 h-5" />
          </div>
          <div>
            <div style={{ color: meta.accent }} className="text-[10px] font-mono uppercase tracking-wider font-bold flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> New Component Unlocked
            </div>
            <h2 className="text-sm font-bold text-slate-100 mt-0.5">
              {meta.shortName} · <span className="text-slate-400 font-normal">{meta.techTag}</span>
            </h2>
          </div>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-[#1A212D] border border-[#283140] space-y-1.5">
            <div className="font-bold text-slate-100 flex items-center gap-1.5">
              <span>{meta.glyph}</span>
              <span>{weapon.eli5.title}</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">{weapon.eli5.analogy}</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px]">
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]">
              <span className="text-[10px] text-amber-400 font-bold block">BASE COST</span>
              <span className="text-slate-100 font-bold">${weapon.cost}</span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#1A212D] border border-[#283140]">
              <span className="text-[10px] text-[#2DD4BF] font-bold block">POWER DRAW</span>
              <span className="text-slate-100 font-bold">{weapon.power} MW</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onWatchTutorial && (
              <button
                type="button"
                data-testid="unlock-what-is-this"
                onClick={onWatchTutorial}
                className="h-9 px-3.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#39465A] text-xs font-bold text-sky-300 flex items-center justify-center gap-1.5"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>What is this?</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="tactile-btn-blue flex-1 h-9 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <span>{onWatchTutorial ? 'Skip' : 'Continue'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
