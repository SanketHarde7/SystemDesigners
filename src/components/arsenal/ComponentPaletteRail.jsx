import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Plus,
  HelpCircle,
  Globe,
  Cpu,
  Zap,
  Layers,
  Database,
  X
} from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';

const WEAPON_LIST = Object.values(WEAPON_REGISTRY);
import { COMPONENT_SYMBOLS } from '../../constants/architectureSymbols';
import {
  COMPONENT_CATEGORIES,
  CATEGORY_LEGEND_ORDER,
  getComponentCategoryKey
} from '../../constants/themeTokens';
import { ComponentIcon } from '../shared/VisualSymbols';
import { UI_PALETTE_STRINGS, COMPONENT_DISPLAY_NAMES } from '../../constants/uiStrings';
import { Presence } from '../shared/Presence';
import { sfx } from '../../engine/audioManager';

const CATEGORY_ICONS = {
  network: Globe,
  compute: Cpu,
  cache: Zap,
  messaging: Layers,
  storage: Database
};

const RAIL_LABELS = {
  network: 'Network',
  compute: 'Compute',
  cache: 'Cache',
  messaging: 'Queue',
  storage: 'Storage'
};

/**
 * Layer 1 slim left-side collapsible component palette.
 * Groups components into 5 categories with click/hover flyouts; zero auto-hints.
 */
export function ComponentPaletteRail({
  unlockedWeapons = [],
  allowedWeapons = null,
  onDeployWeapon,
  onOpenTutorial = null,
  currentCredits = 0,
  budget = 999999,
  currentPower = 0,
  maxPower = 999999,
  isSandboxMode = false,
  defaultCollapsed = false,
  defaultExpandedAll = false,
  tooltipDelayMs = 300,
  forceHoveredWeaponId = null,
  animationMode = 'full'
}) {
  const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed);
  const [activeCat, setActiveCat] = useState(null);
  const [pinnedCat, setPinnedCat] = useState(null);
  const [delayedTooltipId, setDelayedTooltipId] = useState(forceHoveredWeaponId);
  const lastGroupRef = useRef(null);
  const rootRef = useRef(null);
  const hoverTimerRef = useRef(null);
  const itemTipTimerRef = useRef(null);

  const visibleWeapons = useMemo(() => {
    return Array.isArray(allowedWeapons) && allowedWeapons.length > 0
      ? WEAPON_LIST.filter(w => allowedWeapons.includes(w.id))
      : WEAPON_LIST;
  }, [allowedWeapons]);

  const groupedCategories = useMemo(() => {
    return CATEGORY_LEGEND_ORDER.map(catKey => {
      const cat = COMPONENT_CATEGORIES[catKey];
      const items = visibleWeapons.filter(w => getComponentCategoryKey(w.id) === catKey);
      return { catKey, cat, items };
    }).filter(group => group.items.length > 0);
  }, [visibleWeapons]);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const clearItemTipTimer = () => {
    if (itemTipTimerRef.current) {
      clearTimeout(itemTipTimerRef.current);
      itemTipTimerRef.current = null;
    }
  };

  const scheduleItemTooltip = (weaponId) => {
    clearItemTipTimer();
    if (tooltipDelayMs <= 0) {
      setDelayedTooltipId(weaponId);
      return;
    }
    itemTipTimerRef.current = setTimeout(() => {
      setDelayedTooltipId(weaponId);
    }, tooltipDelayMs);
  };

  const hideItemTooltip = () => {
    clearItemTipTimer();
    setDelayedTooltipId(forceHoveredWeaponId);
  };

  useEffect(() => {
    return () => {
      clearHoverTimer();
      clearItemTipTimer();
    };
  }, []);

  useEffect(() => {
    if (!pinnedCat && !activeCat) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setActiveCat(null);
        setPinnedCat(null);
      }
    };
    const handleOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setActiveCat(null);
        setPinnedCat(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleOutside);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleOutside);
    };
  }, [pinnedCat, activeCat]);

  const openCatKey = defaultExpandedAll ? null : (pinnedCat || activeCat);
  const openGroup = openCatKey
    ? groupedCategories.find(g => g.catKey === openCatKey) || null
    : null;

  const renderWeaponItem = (weapon) => {
    const meta = COMPONENT_SYMBOLS[weapon.id] || {
      shortName: weapon.name,
      roleSummary: weapon.role || weapon.desc,
      accent: '#60A5FA',
      iconBg: 'rgba(96,165,250,0.12)',
      iconBorder: 'rgba(96,165,250,0.35)'
    };
    const isUnlocked = isSandboxMode || unlockedWeapons.includes(weapon.id);
    const canAfford = currentCredits + weapon.cost <= budget;
    const powerOk = currentPower + weapon.power <= maxPower;
    const isInteractive = isUnlocked && canAfford;

    return (
      <div key={weapon.id} className="relative">
        <button
          type="button"
          data-weapon-card={weapon.id}
          disabled={!isInteractive}
          draggable={isInteractive}
          onDragStart={(e) => {
            if (!isInteractive) {
              e.preventDefault();
              return;
            }
            hideItemTooltip();
            e.dataTransfer.setData('application/x-arch-weapon', weapon.id);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onMouseEnter={() => scheduleItemTooltip(weapon.id)}
          onMouseLeave={() => hideItemTooltip()}
          onFocus={() => scheduleItemTooltip(weapon.id)}
          onBlur={() => hideItemTooltip()}
          onClick={() => {
            if (!isInteractive) return;
            hideItemTooltip();
            sfx.playDeploy();
            onDeployWeapon && onDeployWeapon(weapon.id);
          }}
          title={
            !isUnlocked
              ? 'Locked — complete earlier chapters to make this component available.'
              : !canAfford
              ? 'Insufficient budget to add this component.'
              : COMPONENT_DISPLAY_NAMES[weapon.id]?.tooltip || `${meta.shortName} ($${weapon.cost}, ${weapon.power} megawatts (MW)) — Click or drag onto canvas.`
          }
          style={{
            borderLeftColor: isUnlocked ? meta.accent : '#39465A',
            backgroundColor: isUnlocked ? 'var(--bg-elevated)' : 'var(--bg-surface)'
          }}
          className={`group w-full rounded-lg px-2.5 py-2 flex flex-col gap-1 text-left relative border border-[#283140] border-l-[3px] transition-transform duration-100 ${
            !isUnlocked
              ? 'opacity-45 cursor-not-allowed'
              : !canAfford
              ? 'border-rose-500/50 bg-rose-950/25 opacity-75 cursor-not-allowed'
              : 'hover:bg-[#222B39] hover:border-[#4B5C78] hover:-translate-y-0.5 active:translate-y-0 cursor-pointer'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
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
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-100 truncate">
                  {meta.shortName}
                </div>
                <div className="text-[10px] font-mono text-slate-400">
                  {weapon.power} megawatts (MW){!powerOk && isUnlocked ? ' · Exceeds power limit' : ''}
                </div>
              </div>
            </div>

            <div className={`flex items-center gap-1.5 shrink-0 ${onOpenTutorial && isUnlocked ? 'mr-5' : ''}`}>
              <span className="font-mono text-[11px] text-amber-300 font-bold tabular-nums">
                ${weapon.cost}
              </span>
              {!isUnlocked ? (
                <Lock className="w-3 h-3 text-slate-500" />
              ) : (
                <Plus className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-100" />
              )}
            </div>
          </div>

          <div
            data-in-production="true"
            className="text-[10px] leading-snug text-slate-400 line-clamp-2"
          >
            <span className="font-semibold text-slate-300">In production:</span>{' '}
            {weapon.inProduction || meta.roleSummary}
          </div>
        </button>

        {delayedTooltipId === weapon.id && (
          <div
            data-palette-delayed-tooltip={weapon.id}
            role="tooltip"
            className="anim-popover pointer-events-none mt-1 rounded-lg bg-[#0D1117] border border-[#39465A] px-2.5 py-2 shadow-[var(--shadow-panel)] text-[11px] leading-snug text-slate-200 z-50"
          >
            <div className="font-bold text-slate-100">{meta.shortName}</div>
            <div className="text-slate-300 mt-0.5">
              {COMPONENT_DISPLAY_NAMES[weapon.id]?.tooltip || weapon.desc || meta.roleSummary}
            </div>
          </div>
        )}

        {onOpenTutorial && isUnlocked && (
          <button
            type="button"
            data-tutorial-trigger={weapon.id}
            onClick={(e) => {
              e.stopPropagation();
              onOpenTutorial(weapon.id);
            }}
            title={`What is ${meta.shortName}? ${UI_PALETTE_STRINGS.tutorialButtonTooltip}`}
            aria-label={`What is ${meta.shortName}?`}
            className="absolute top-2 right-2 w-5 h-5 rounded-md bg-[#10141B] hover:bg-[#242D3B] border border-[#39465A] text-slate-400 hover:text-slate-100 flex items-center justify-center z-10"
          >
            <HelpCircle className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside
      ref={rootRef}
      data-testid="component-palette-rail"
      data-palette-collapsed={isCollapsed ? 'true' : 'false'}
      onMouseLeave={() => {
        clearHoverTimer();
        if (!pinnedCat) {
          hoverTimerRef.current = setTimeout(() => setActiveCat(null), 160);
        }
      }}
      onMouseEnter={() => clearHoverTimer()}
      className="relative z-30 shrink-0 bg-[#141922] border-r border-[#283140] flex flex-col justify-between select-none"
    >
      {/* Top Collapse Handle & Category Buttons */}
      <div className={`flex flex-col gap-1 p-1.5 ${isCollapsed ? 'w-10' : 'w-[68px]'}`}>
        <button
          type="button"
          data-testid="palette-collapse-btn"
          onClick={() => {
            setIsCollapsed(c => !c);
            setActiveCat(null);
            setPinnedCat(null);
          }}
          title={UI_PALETTE_STRINGS.collapseButtonTooltip}
          aria-label={isCollapsed ? 'Expand component rail' : 'Collapse component rail'}
          className="h-7 w-full rounded-lg bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-slate-300 hover:text-slate-100 flex items-center justify-center gap-1 text-[10px] font-bold"
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <>
              <ChevronLeft className="w-3 h-3" />
              <span>Parts</span>
            </>
          )}
        </button>

        <div className="h-[1px] bg-[#283140] my-0.5" />

        {groupedCategories.map(({ catKey, cat, items }) => {
          const IconComp = CATEGORY_ICONS[catKey] || Cpu;
          const isOpen = openCatKey === catKey;
          const catStrings = UI_PALETTE_STRINGS.categories[catKey];
          return (
            <button
              key={catKey}
              type="button"
              data-palette-category={catKey}
              data-category-legend={catKey}
              aria-expanded={isOpen}
              onMouseEnter={() => {
                clearHoverTimer();
                if (!pinnedCat) setActiveCat(catKey);
              }}
              onClick={() => {
                clearHoverTimer();
                if (pinnedCat === catKey) {
                  setPinnedCat(null);
                  setActiveCat(null);
                } else {
                  setPinnedCat(catKey);
                  setActiveCat(catKey);
                }
              }}
              style={{
                borderColor: isOpen ? cat.color : undefined,
                backgroundColor: isOpen ? cat.tint : undefined
              }}
              title={catStrings?.tooltip || `${cat.shortLabel} (${items.length})`}
              className={`group w-full rounded-lg border flex flex-col items-center justify-center gap-1 py-2 px-1 transition-transform duration-100 ${
                isOpen
                  ? 'text-slate-100'
                  : 'bg-[#1A212D]/70 hover:bg-[#222B39] border-[#283140] hover:border-[#4B5C78] hover:-translate-y-0.5 text-slate-300'
              }`}
            >
              <span
                className="w-5 h-5 rounded-md flex items-center justify-center"
                style={{ backgroundColor: cat.tint, border: `1px solid ${cat.border}` }}
              >
                <IconComp className="w-3.5 h-3.5" style={{ color: cat.color }} />
              </span>
              {!isCollapsed && (
                <span className="text-[10px] font-semibold leading-none tracking-tight text-center">
                  {RAIL_LABELS[catKey] || cat.shortLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Category Popout Flyout (opens on hover or click, slides out cleanly with Presence) */}
      {(() => {
        if (openGroup) lastGroupRef.current = openGroup;
        const displayGroup = openGroup || lastGroupRef.current;
        return (
          <Presence show={Boolean(openGroup)} preset="flyoutLeft" animationMode={animationMode}>
            {({ style: flyStyle, phase: flyPhase, isExiting }) =>
              displayGroup ? (
                <div
                  data-palette-flyout={displayGroup.catKey}
                  data-presence-state={flyPhase}
                  style={{ ...flyStyle, pointerEvents: isExiting ? 'none' : undefined }}
                  onMouseEnter={() => clearHoverTimer()}
                  className="absolute left-full top-1.5 ml-1.5 w-72 max-h-[calc(100vh-140px)] overflow-y-auto rounded-xl bg-[#141922] border border-[#39465A] shadow-[var(--shadow-panel)] p-2.5 space-y-2 z-50"
                >
                  <div className="flex items-center justify-between pb-1.5 border-b border-[#283140]">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: displayGroup.cat.color }}
                      />
                      <span className="text-xs font-bold text-slate-100">
                        {displayGroup.cat.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        ({displayGroup.items.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPinnedCat(null);
                        setActiveCat(null);
                      }}
                      aria-label="Close component flyout"
                      className="p-1 rounded-md hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {displayGroup.items.map(renderWeaponItem)}
                  </div>
                </div>
              ) : null
            }
          </Presence>
        );
      })()}

      {/* Optional SSR Expanded View when mounted inside legacy WeaponTray wrapper */}
      {defaultExpandedAll && (
        <div className="sr-only" aria-hidden="true">
          {groupedCategories.map(({ catKey, items }) => (
            <div key={catKey}>
              {items.map(renderWeaponItem)}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
