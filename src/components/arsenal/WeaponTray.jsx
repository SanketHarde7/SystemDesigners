import React, { useState, useMemo } from 'react';
import { Lock, Plus } from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ARCHITECTURE_STAGES, getComponentMeta } from '../../constants/architectureSymbols';
import { ComponentIcon } from '../shared/VisualSymbols';
import { sfx } from '../../engine/audioManager';

export function WeaponTray({
  unlockedWeapons,
  allowedWeapons = null,
  onDeployWeapon,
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
    <div className="bg-[#F5F4F0] border-t border-slate-300 px-3.5 py-2 flex flex-col gap-2 z-20 select-none shrink-0">
      {/* Stage Filter Strip with Vibrant Dots */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setStageFilter('ALL')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap border ${
              stageFilter === 'ALL'
                ? 'bg-blue-600 text-white border-blue-800'
                : 'bg-[#FAF8F4] text-slate-700 hover:text-slate-900 border-slate-300'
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
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap border ${
                  active
                    ? 'bg-blue-100 text-blue-900 border-blue-500'
                    : 'bg-[#FAF8F4] text-slate-700 hover:text-slate-900 border-slate-300'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
                <span>
                  {stage.step}. {stage.shortTitle}
                </span>
              </button>
            );
          })}
        </div>

        <span className="hidden md:inline text-[10px] font-mono text-slate-500 whitespace-nowrap">
          Click a card to add it to the whiteboard
        </span>
      </div>

      {/* Vibrant 3D Tactile Component Cards */}
      <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
        {filteredWeapons.map(weapon => {
          const isUnlocked = unlockedWeapons.includes(weapon.id);
          const meta = getComponentMeta(weapon.id);
          const canAfford =
            currentCredits + weapon.cost <= budget &&
            currentPower + weapon.power <= maxPower;

          return (
            <button
              key={weapon.id}
              type="button"
              disabled={!isUnlocked || !canAfford}
              onClick={() => {
                sfx.playTurretUpgrade();
                onDeployWeapon(weapon.id);
              }}
              style={{
                boxShadow: isUnlocked && canAfford ? `0 3px 0 ${meta.shadowColor}` : undefined
              }}
              title={
                !isUnlocked
                  ? `Unlocks in a later mission (or enable Sandbox in Tools)`
                  : !canAfford
                  ? `Requires $${weapon.cost} and ${weapon.power} MW`
                  : `Add ${meta.shortName} (${weapon.realName})`
              }
              className={`group flex-shrink-0 w-52 rounded-xl px-2.5 py-1.5 flex flex-col gap-1 text-left relative transition-transform ${
                !isUnlocked
                  ? 'border border-slate-300 bg-slate-200/70 opacity-50 cursor-not-allowed'
                  : !canAfford
                  ? 'border border-rose-300 bg-rose-50 opacity-70 cursor-not-allowed'
                  : 'bg-[#FAF8F4] hover:-translate-y-0.5 active:translate-y-0.5 border-2 border-slate-800 cursor-pointer'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-6 h-6 rounded-md border flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isUnlocked ? meta.iconBg : '#E2E8F0',
                      borderColor: isUnlocked ? meta.iconBorder : '#CBD5E1'
                    }}
                  >
                    <ComponentIcon
                      iconName={weapon.icon}
                      color={isUnlocked ? meta.accent : '#94A3B8'}
                      className="w-3.5 h-3.5"
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {meta.shortName}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="font-mono text-[10px] text-amber-700 font-bold">
                    ${weapon.cost}
                  </span>
                  {!isUnlocked ? (
                    <Lock className="w-3 h-3 text-slate-400" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 transition-colors" />
                  )}
                </div>
              </div>

              <div
                data-in-production="true"
                className="text-[9.5px] leading-tight text-slate-600 truncate"
                title={weapon.inProduction || meta.roleSummary}
              >
                <span className="font-semibold text-slate-700">In production:</span>{' '}
                {weapon.inProduction || meta.roleSummary}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
