import React, { useState, useMemo } from 'react';
import { Lock, Plus, HelpCircle } from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ARCHITECTURE_STAGES, getComponentMeta } from '../../constants/architectureSymbols';
import { CATEGORY_LEGEND_ORDER, COMPONENT_CATEGORIES } from '../../constants/themeTokens';
import { ComponentIcon } from '../shared/VisualSymbols';
import { sfx } from '../../engine/audioManager';

export function WeaponTray({
  unlockedWeapons,
  allowedWeapons = null,
  onDeployWeapon,
  onOpenTutorial = null,
  currentCredits,
  currentPower,
  maxPower,
  budget
}) {
  const [stageFilter, setStageFilter] = useState('ALL');

  const filteredWeapons = useMemo(() => {
    const allowedSet = Array.isArray(allowedWeapons) ? new Set(allowedWeapons) : null;
    const all = Object.values(WEAPON_REGISTRY).filter(
      w => !allowedSet || allowedSet.has(w.id)
    );
    const byStage =
      stageFilter === 'ALL'
        ? all
        : all.filter(w => getComponentMeta(w.id).stage === stageFilter);

    return [...byStage].sort((a, b) => {
      const aUnlocked = unlockedWeapons.includes(a.id) ? 0 : 1;
      const bUnlocked = unlockedWeapons.includes(b.id) ? 0 : 1;
      return aUnlocked - bUnlocked;
    });
  }, [stageFilter, unlockedWeapons, allowedWeapons]);

  return (
    <div className="bg-[#141922] border-t border-[#283140] px-3.5 py-2 flex flex-col gap-2 z-20 select-none shrink-0">
      {/* Stage Filter Strip & Category Legend */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setStageFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap border ${
              stageFilter === 'ALL'
                ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
                : 'bg-[#1A212D] text-slate-300 hover:text-white border-[#283140]'
            }`}
          >
            All Parts
          </button>

          {ARCHITECTURE_STAGES.map(stage => {
            const active = stageFilter === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => setStageFilter(stage.id)}
                style={active ? { borderColor: stage.color } : undefined}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap border ${
                  active
                    ? 'bg-[#242D3B] text-slate-100'
                    : 'bg-[#1A212D] text-slate-300 hover:text-white border-[#283140]'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: stage.color }} />
                <span>
                  {stage.step}. {stage.shortTitle}
                </span>
              </button>
            );
          })}
        </div>

        <div className="hidden lg:flex items-center gap-2.5 text-[10px] font-mono text-slate-400 shrink-0">
          {CATEGORY_LEGEND_ORDER.map(key => {
            const cat = COMPONENT_CATEGORIES[key];
            return (
              <span key={key} className="inline-flex items-center gap-1" data-category-legend={key}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cat.color }} />
                <span>{cat.shortLabel}</span>
              </span>
            );
          })}
        </div>
      </div>

      {/* Shaded Dark Tactile Component Cards */}
      <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
        {filteredWeapons.map(weapon => {
          const isUnlocked = unlockedWeapons.includes(weapon.id);
          const meta = getComponentMeta(weapon.id);
          const canAfford =
            currentCredits + weapon.cost <= budget &&
            currentPower + weapon.power <= maxPower;

          return (
            <div
              key={weapon.id}
              data-weapon-card={weapon.id}
              className="relative flex-shrink-0 w-52"
            >
              <button
                type="button"
                disabled={!isUnlocked || !canAfford}
                onClick={() => {
                  sfx.playTurretUpgrade();
                  onDeployWeapon(weapon.id);
                }}
                style={{
                  background: isUnlocked && canAfford ? 'var(--surface-gradient-card)' : undefined,
                  borderLeftColor: isUnlocked ? meta.accent : undefined,
                  boxShadow: isUnlocked && canAfford ? `0 3px 0 ${meta.shadowColor}` : undefined
                }}
                title={
                  !isUnlocked
                    ? `Unlocks in a later level`
                    : !canAfford
                    ? `Requires $${weapon.cost} and ${weapon.power} MW`
                    : `Add ${meta.shortName} (${weapon.realName})`
                }
                className={`group w-full rounded-xl px-2.5 py-1.5 flex flex-col gap-1 text-left relative transition-transform border-l-4 ${
                  !isUnlocked
                    ? 'border border-[#283140] bg-[#10141B] opacity-45 cursor-not-allowed'
                    : !canAfford
                    ? 'border border-rose-500/50 bg-rose-950/30 opacity-75 cursor-not-allowed'
                    : 'hover:-translate-y-0.5 active:translate-y-0.5 border border-[#334054] hover:border-[#4B5C78] cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-6 h-6 rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: isUnlocked ? meta.iconBg : '#181E28',
                        borderColor: isUnlocked ? meta.iconBorder : '#283140'
                      }}
                    >
                      <ComponentIcon
                        iconName={weapon.icon}
                        color={isUnlocked ? meta.accent : '#64748B'}
                        className="w-3.5 h-3.5"
                      />
                    </div>
                    <span className="text-xs font-bold text-slate-100 truncate">
                      {meta.shortName}
                    </span>
                  </div>
                  <div className={`flex items-center gap-1 shrink-0 ${onOpenTutorial && isUnlocked ? 'mr-5' : ''}`}>
                    <span className="font-mono text-[10px] text-amber-400 font-bold">
                      ${weapon.cost}
                    </span>
                    {!isUnlocked ? (
                      <Lock className="w-3 h-3 text-slate-500" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-100 transition-colors" />
                    )}
                  </div>
                </div>

                <div
                  data-in-production="true"
                  className="text-[9.5px] leading-tight text-slate-400 truncate"
                  title={weapon.inProduction || meta.roleSummary}
                >
                  <span className="font-semibold text-slate-300">In production:</span>{' '}
                  {weapon.inProduction || meta.roleSummary}
                </div>
              </button>

              {onOpenTutorial && isUnlocked && (
                <button
                  type="button"
                  data-tutorial-trigger={weapon.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenTutorial(weapon.id);
                  }}
                  title={`What is ${meta.shortName}?`}
                  aria-label={`What is ${meta.shortName}?`}
                  className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-[#10141B] hover:bg-[#242D3B] border border-[#39465A] text-slate-400 hover:text-sky-300 flex items-center justify-center transition-colors z-10"
                >
                  <HelpCircle className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
