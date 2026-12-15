import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  RotateCcw,
  ChevronDown,
  Lock,
  Code2,
  BookOpen,
  Star,
  PlusCircle,
  Trophy,
  Calculator,
  Volume2,
  VolumeX,
  LayoutGrid,
  MoreHorizontal,
  Sparkles,
  FileText,
  Unlock,
  Check,
  Edit3
} from 'lucide-react';
import { ANIMATION_MODES } from '../../constants/motionTokens';
import { LEARN_CHAPTERS } from '../../constants/curriculum';
import { UI_HEADER_STRINGS } from '../../constants/uiStrings';
import { Presence } from '../shared/Presence';

function computeServiceGoalStatus(mission, metrics) {
  const latency = Math.round(metrics?.latencyMs ?? 0);
  const errorRate = metrics?.errorRate ?? 0;
  const maxLatency = mission?.slos?.p99Ms ?? mission?.maxLatency ?? 180;
  const minAvail = mission?.slos?.availability ?? 0.99;
  const maxError = Math.max(0.01, 1 - minAvail);

  const isFailed =
    Boolean(metrics?.hasBrokenPath) ||
    errorRate > maxError ||
    Boolean(metrics?.hasSPOF && errorRate > 0);
  const isAtRisk =
    !isFailed &&
    (latency > maxLatency ||
      (metrics?.attemptMultiplier || 1) > 1.15 ||
      (metrics?.connectionPoolLoad || 0) > 0.9 ||
      Boolean(metrics?.hasSPOF));

  const states = UI_HEADER_STRINGS.serviceGoalStates;

  if (metrics?.hasBrokenPath) {
    return {
      tone: 'danger',
      label: states.brokenPath,
      detail: UI_HEADER_STRINGS.serviceGoalTooltip,
      dotClass: 'bg-rose-400',
      badgeClass: 'bg-rose-950/60 border-rose-500/50 text-rose-200'
    };
  }
  if (isFailed) {
    return {
      tone: 'danger',
      label: `${states.goalMissedPrefix} · ${latency} milliseconds (${Math.round(errorRate * 100)}% failed)`,
      detail: UI_HEADER_STRINGS.serviceGoalTooltip,
      dotClass: 'bg-rose-400',
      badgeClass: 'bg-rose-950/60 border-rose-500/50 text-rose-200'
    };
  }
  if (isAtRisk) {
    return {
      tone: 'warn',
      label: `${states.atRiskPrefix} · ${latency} milliseconds`,
      detail: UI_HEADER_STRINGS.serviceGoalTooltip,
      dotClass: 'bg-amber-400',
      badgeClass: 'bg-amber-950/60 border-amber-500/50 text-amber-200'
    };
  }
  return {
    tone: 'ok',
    label: `${states.goalMetPrefix} · ${latency} milliseconds`,
    detail: UI_HEADER_STRINGS.serviceGoalTooltip,
    dotClass: 'bg-emerald-400',
    badgeClass: 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
  };
}

export function Header({
  missions = [],
  currentMission = 0,
  onSelectMission,
  bestStarsByMission = {},
  metrics = {},
  userLevel = { level: 1, title: 'Associate Architect', xp: 0, xpPct: 0 },
  username = 'Architect',
  onChangeUsername,
  starsTotal = 0,
  isSiegeRunning = false,
  onToggleAnalytics,
  onTidyLayout,
  onRunTest,
  onResetMission,
  onOpenBrief,
  onOpenCodex,
  onOpenIaC,
  onOpenCustomMission,
  onOpenLeaderboard,
  onOpenCalculator,
  isMuted = true,
  onToggleMute,
  animationMode = 'full',
  onChangeAnimationMode = null,
  onUnlockAll,
  defaultMoreOpen = false
}) {
  const activeMission = missions[currentMission] || missions[0] || {};
  const initialTrack =
    activeMission.track === 'LEARN'
      ? 'LEARN'
      : activeMission.mode === 'SANDBOX_SCENARIO'
      ? 'ACTION'
      : 'MISSIONS';

  const [missionMenuOpen, setMissionMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(defaultMoreOpen);
  const [trackFilter, setTrackFilter] = useState(initialTrack);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(username);

  const missionRef = useRef(null);
  const moreRef = useRef(null);

  useEffect(() => {
    setDraftName(username);
  }, [username]);

  useEffect(() => {
    const nextTrack =
      activeMission.track === 'LEARN'
        ? 'LEARN'
        : activeMission.mode === 'SANDBOX_SCENARIO'
        ? 'ACTION'
        : 'MISSIONS';
    setTrackFilter(nextTrack);
  }, [activeMission?.id, activeMission?.track, activeMission?.mode]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (missionRef.current && !missionRef.current.contains(e.target)) {
        setMissionMenuOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
        setIsEditingName(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setMissionMenuOpen(false);
        setMoreMenuOpen(false);
        setIsEditingName(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const currentCost = Math.round(metrics?.totalCost || 0);
  const budget = activeMission?.budget ?? 1000;
  const overBudget = currentCost > budget;

  const currentPower = Math.round(metrics?.totalPower || 0);
  const maxPower = activeMission?.maxPower ?? 500;
  const overPower = currentPower > maxPower;

  const goalStatus = computeServiceGoalStatus(activeMission, metrics);

  const missionTitle =
    activeMission?.track === 'LEARN'
      ? `Chapter ${activeMission.chapterOrder || 1} · ${activeMission.title || 'Level 1'}`
      : activeMission?.title || 'System Design Scenario';

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed && onChangeUsername) {
      onChangeUsername(trimmed);
    } else {
      setDraftName(username);
    }
    setIsEditingName(false);
  };

  return (
    <header
      data-testid="layer1-topbar"
      className="h-12 bg-[#141922] border-b border-[#283140] px-3.5 flex items-center justify-between gap-3 z-40 shrink-0 select-none"
    >
      {/* 1. Left: Mission Switcher */}
      <div ref={missionRef} className="relative flex items-center min-w-0">
        <button
          type="button"
          data-testid="mission-selector-btn"
          aria-expanded={missionMenuOpen}
          onClick={() => {
            setMissionMenuOpen(v => !v);
            setMoreMenuOpen(false);
          }}
          className="h-8 px-3 rounded-lg bg-[#1A212D] hover:bg-[#222B39] border border-[#283140] hover:border-[#39465A] flex items-center gap-2 text-left min-w-0 max-w-[300px] transition-colors"
          title={UI_HEADER_STRINGS.missionSwitchTooltip}
        >
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
            {activeMission?.track === 'LEARN'
              ? UI_HEADER_STRINGS.trackLabels.LEARN
              : activeMission?.mode === 'SANDBOX_SCENARIO'
              ? UI_HEADER_STRINGS.trackLabels.ACTION
              : activeMission?.mode === 'INCIDENT'
              ? UI_HEADER_STRINGS.trackLabels.INCIDENT
              : UI_HEADER_STRINGS.trackLabels.MISSIONS}
          </span>
          <span className="text-slate-600">·</span>
          <span className="text-xs font-bold text-slate-100 truncate">{missionTitle}</span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <Presence show={missionMenuOpen} preset="popover" animationMode={animationMode}>
          {({ style: menuStyle, phase: menuPhase, isExiting }) => (
            <div
              data-testid="mission-selector-menu"
              data-presence-state={menuPhase}
              style={{ ...menuStyle, pointerEvents: isExiting ? 'none' : undefined }}
              className="absolute left-0 top-10 w-[380px] max-h-[75vh] overflow-y-auto rounded-xl bg-[#141922] border border-[#39465A] shadow-[var(--shadow-panel)] p-2.5 space-y-2 z-50"
            >
            {/* Track Filter Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#10141B] border border-[#283140] text-[11px]">
              {[
                { id: 'LEARN', label: 'Learn' },
                { id: 'ACTION', label: 'Action' },
                { id: 'MISSIONS', label: 'Guided Labs' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTrackFilter(t.id)}
                  className={`py-1 rounded-md font-semibold transition-colors ${
                    trackFilter === t.id
                      ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {trackFilter === 'LEARN' ? (
              <div className="space-y-2">
                {LEARN_CHAPTERS.map(ch => {
                  const isSoon = ch.status === 'coming_soon';
                  const chapterMissions = ch.levelIds
                    .map(id => {
                      const idx = missions.findIndex(m => m.id === id);
                      return idx >= 0 ? { idx, mission: missions[idx] } : null;
                    })
                    .filter(Boolean);

                  return (
                    <div
                      key={ch.id}
                      className={`p-2.5 rounded-lg border ${
                        isSoon
                          ? 'bg-[#10141B]/70 border-[#283140] opacity-65'
                          : 'bg-[#1A212D] border-[#283140]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-bold text-slate-100">
                          Chapter {ch.order}: {ch.title}
                        </span>
                        {isSoon ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            <Lock className="w-3 h-3" />
                            <span>Soon</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">
                            {chapterMissions.length} levels
                          </span>
                        )}
                      </div>

                      {!isSoon && chapterMissions.length > 0 && (
                        <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                          {chapterMissions.map(({ idx, mission }) => {
                            const active = idx === currentMission;
                            const stars = bestStarsByMission?.[mission.id] || 0;
                            return (
                              <button
                                key={mission.id}
                                type="button"
                                onClick={() => {
                                  onSelectMission && onSelectMission(idx);
                                  setMissionMenuOpen(false);
                                }}
                                className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold text-left flex items-center justify-between ${
                                  active
                                    ? 'bg-[#242D3B] border-slate-300/60 text-slate-100'
                                    : 'bg-[#10141B] hover:bg-[#222B39] border-[#283140] text-slate-300'
                                }`}
                              >
                                <span className="truncate">{mission.title}</span>
                                {stars > 0 && (
                                  <span className="font-mono text-[10px] text-amber-300">
                                    {stars}★
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1">
                {missions
                  .map((m, idx) => ({ m, idx }))
                  .filter(({ m }) =>
                    trackFilter === 'ACTION'
                      ? m.mode === 'SANDBOX_SCENARIO' && m.track !== 'LEARN'
                      : m.track !== 'LEARN' && m.mode !== 'SANDBOX_SCENARIO'
                  )
                  .map(({ m, idx }) => {
                    const active = idx === currentMission;
                    const stars = bestStarsByMission?.[m.id] || 0;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectMission && onSelectMission(idx);
                          setMissionMenuOpen(false);
                        }}
                        className={`w-full px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-[#242D3B] border-slate-300/60 text-slate-100'
                            : 'bg-[#1A212D] hover:bg-[#222B39] border-[#283140] text-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{m.title}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {m.concept || m.industryContext || m.objective}
                          </div>
                        </div>
                        {stars > 0 && (
                          <span className="font-mono text-[11px] text-amber-300 font-bold shrink-0">
                            {stars} ★
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
            </div>
          )}
        </Presence>
      </div>

      {/* 2. Center: Budget & Power + ONE Service-Goal Status Chip */}
      <div className="flex items-center gap-2.5">
        <div
          data-testid="budget-power-pill"
          className="h-8 px-3 rounded-lg bg-[#1A212D] border border-[#283140] flex items-center gap-2.5 font-mono text-xs tabular-nums"
          title={UI_HEADER_STRINGS.budgetPowerTooltip}
        >
          <span className={overBudget ? 'text-rose-400 font-bold' : 'text-slate-100 font-semibold'}>
            ${currentCost.toLocaleString()}
            <span className="text-slate-400 font-normal">/${budget.toLocaleString()}</span>
          </span>
          <span className="w-[1px] h-3.5 bg-[#283140]" />
          <span className={overPower ? 'text-rose-400 font-bold' : 'text-slate-200 font-semibold'}>
            {currentPower}
            <span className="text-slate-400 font-normal">/{maxPower} megawatts (MW)</span>
          </span>
        </div>

        <div
          data-service-goal-chip="true"
          data-now-status="true"
          title={goalStatus.detail}
          className={`h-8 px-3 rounded-lg border flex items-center gap-2 font-mono text-[11px] font-semibold tabular-nums ${goalStatus.badgeClass}`}
        >
          <span className={`w-2 h-2 rounded-full ${goalStatus.dotClass}`} />
          <span>{goalStatus.label}</span>
        </div>
      </div>

      {/* 3. Right: Test Design + More Menu */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="test-design-btn"
          disabled={isSiegeRunning}
          onClick={onRunTest}
          className="h-8 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 border border-[#3B82F6] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          title={UI_HEADER_STRINGS.testDesign.tooltip}
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>{isSiegeRunning ? UI_HEADER_STRINGS.testDesign.busyLabel : UI_HEADER_STRINGS.testDesign.label}</span>
        </button>

        <div ref={moreRef} className="relative">
          <button
            type="button"
            data-testid="more-menu-btn"
            aria-expanded={moreMenuOpen}
            onClick={() => {
              setMoreMenuOpen(v => !v);
              setMissionMenuOpen(false);
            }}
            className="h-8 px-2.5 rounded-lg bg-[#1A212D] hover:bg-[#222B39] border border-[#283140] hover:border-[#39465A] text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title={UI_HEADER_STRINGS.moreMenu.tooltip}
          >
            <MoreHorizontal className="w-4 h-4 text-slate-300" />
            <span>{UI_HEADER_STRINGS.moreMenu.label}</span>
          </button>

          <Presence show={moreMenuOpen} preset="popover" animationMode={animationMode}>
            {({ style: moreStyle, phase: morePhase, isExiting }) => (
              <div
                data-testid="more-menu-dropdown"
                data-presence-state={morePhase}
                style={{ ...moreStyle, pointerEvents: isExiting ? 'none' : undefined }}
                className="absolute right-0 top-10 w-72 rounded-xl bg-[#141922] border border-[#39465A] shadow-[var(--shadow-panel)] p-2.5 space-y-2.5 z-50 text-xs"
              >
              {/* Profile & XP Summary inside More Menu */}
              <div className="p-2.5 rounded-lg bg-[#1A212D] border border-[#283140] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  {isEditingName ? (
                    <div className="flex items-center gap-1 flex-1">
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitName();
                          if (e.key === 'Escape') setIsEditingName(false);
                        }}
                        className="w-full h-6 px-2 rounded bg-[#10141B] border border-[#39465A] text-slate-100 text-xs"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={commitName}
                        className="p-1 rounded bg-emerald-700 text-white"
                        aria-label="Save architect name"
                        title="Save architect name."
                      >
                        <Check className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingName(true)}
                      className="flex items-center gap-1.5 font-bold text-slate-100 hover:text-slate-300 truncate"
                      title="Edit the architect display name shown on the leaderboard."
                    >
                      <span className="truncate">{username}</span>
                      <Edit3 className="w-3 h-3 text-slate-400" />
                    </button>
                  )}

                  <span
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-amber-300 shrink-0 tabular-nums"
                    title="Total stars earned across all completed scenarios."
                  >
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {starsTotal}
                  </span>
                </div>

                <div
                  data-xp-level="true"
                  className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums"
                  title="Your current experience level and progress toward the next rank."
                >
                  <span>Level {userLevel.level} · {userLevel.title}</span>
                  <span>{userLevel.xp} Experience Points</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[#10141B] overflow-hidden">
                  <div
                    className="h-full w-full rounded-full bg-emerald-400 scale-bar-fill"
                    style={{
                      transform: `scaleX(${Math.max(0.04, Math.min(1, (userLevel.xpPct || 0) / 100))})`
                    }}
                  />
                </div>
              </div>

              {/* Workspace Actions */}
              <div className="space-y-1">
                {[
                  { icon: LayoutGrid, ...UI_HEADER_STRINGS.moreActions.tidyLayout, onClick: () => { onTidyLayout && onTidyLayout(); setMoreMenuOpen(false); } },
                  { icon: Sparkles, ...UI_HEADER_STRINGS.moreActions.aiCoach, onClick: () => { onToggleAnalytics && onToggleAnalytics(); setMoreMenuOpen(false); } },
                  { icon: Code2, ...UI_HEADER_STRINGS.moreActions.exportCode, onClick: () => { onOpenIaC && onOpenIaC(); setMoreMenuOpen(false); } },
                  { icon: BookOpen, ...UI_HEADER_STRINGS.moreActions.componentGuide, onClick: () => { onOpenCodex && onOpenCodex(); setMoreMenuOpen(false); } },
                  { icon: Calculator, ...UI_HEADER_STRINGS.moreActions.trafficCalculator, onClick: () => { onOpenCalculator && onOpenCalculator(); setMoreMenuOpen(false); } },
                  { icon: FileText, ...UI_HEADER_STRINGS.moreActions.scenarioBrief, onClick: () => { onOpenBrief && onOpenBrief(); setMoreMenuOpen(false); } },
                  { icon: Trophy, ...UI_HEADER_STRINGS.moreActions.leaderboard, onClick: () => { onOpenLeaderboard && onOpenLeaderboard(); setMoreMenuOpen(false); } },
                  { icon: PlusCircle, ...UI_HEADER_STRINGS.moreActions.customScenario, onClick: () => { onOpenCustomMission && onOpenCustomMission(); setMoreMenuOpen(false); } },
                  { icon: Unlock, ...UI_HEADER_STRINGS.moreActions.unlockAll, onClick: () => { onUnlockAll && onUnlockAll(); setMoreMenuOpen(false); } },
                  { icon: RotateCcw, ...UI_HEADER_STRINGS.moreActions.resetCanvas, onClick: () => { onResetMission && onResetMission(); setMoreMenuOpen(false); } }
                ].map(item => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.onClick}
                      title={item.tooltip}
                      className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[#1A212D] text-slate-200 flex items-center gap-2 text-left font-medium transition-colors"
                    >
                      <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Animation & Sound Preferences */}
              <div className="pt-2 border-t border-[#283140] space-y-2">
                <div
                  className="space-y-1"
                  data-testid="animation-mode-control"
                  title={UI_HEADER_STRINGS.animationSetting.tooltip}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {UI_HEADER_STRINGS.animationSetting.heading}
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#10141B] border border-[#283140]">
                    {Object.values(ANIMATION_MODES).map(mode => {
                      const active = animationMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          data-animation-option={mode}
                          onClick={() => onChangeAnimationMode && onChangeAnimationMode(mode)}
                          title={`Set workspace animations to ${mode}.`}
                          className={`py-1 rounded-md text-[10px] font-semibold capitalize ${
                            active
                              ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {mode}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="sound-toggle-btn"
                  onClick={onToggleMute}
                  title={UI_HEADER_STRINGS.soundSetting.tooltip}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#1A212D] hover:bg-[#222B39] border border-[#283140] flex items-center justify-between text-slate-200 font-medium"
                >
                  <span className="flex items-center gap-2">
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    <span>{UI_HEADER_STRINGS.soundSetting.label}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {isMuted ? UI_HEADER_STRINGS.soundSetting.muted : UI_HEADER_STRINGS.soundSetting.on}
                  </span>
                </button>
              </div>
              </div>
            )}
          </Presence>
        </div>
      </div>
    </header>
  );
}
