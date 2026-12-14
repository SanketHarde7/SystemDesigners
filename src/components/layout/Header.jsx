import React, { useState, useRef, useEffect } from 'react';
import {
  Layers,
  Zap,
  Coins,
  BookOpen,
  Volume2,
  VolumeX,
  ChevronDown,
  Code2,
  Plus,
  Trophy,
  Unlock,
  Calculator,
  Play,
  GitBranch,
  FileText,
  RotateCcw,
  Wrench,
  Activity,
  Star,
  Check,
  BarChart3,
  LayoutGrid,
  Pencil,
  Terminal,
  Lock
} from 'lucide-react';
import { LEARN_CHAPTERS } from '../../constants/curriculum';

export function Header({
  missions,
  currentMission,
  onSelectMission,
  bestStarsByMission = {},
  metrics,
  userLevel = { level: 1, title: 'Associate Architect', xp: 0, xpPct: 0 },
  username = 'Guest_Architect',
  onChangeUsername,
  starsTotal,
  isSiegeRunning,
  siegeProgress,
  isAnalyticsOpen,
  onToggleAnalytics,
  observabilityTab = null,
  onOpenObservabilityTab = null,
  onTidyLayout,
  onRunTest,
  onAutoWire,
  noAutoConnect = false,
  onResetMission,
  onOpenBrief,
  onOpenCodex,
  onOpenIaC,
  onOpenCustomMission,
  onOpenLeaderboard,
  onOpenCalculator,
  isMuted,
  onToggleMute,
  animationMode = 'full',
  onChangeAnimationMode = null,
  onUnlockAll
}) {
  const [missionMenuOpen, setMissionMenuOpen] = useState(false);
  const [trackFilter, setTrackFilter] = useState('MISSIONS');
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(username);
  const missionRef = useRef(null);
  const toolsRef = useRef(null);

  useEffect(() => {
    setDraftName(username);
  }, [username]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (missionRef.current && !missionRef.current.contains(e.target)) {
        setMissionMenuOpen(false);
      }
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setMissionMenuOpen(false);
        setToolsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const mission = missions[currentMission];
  const costPct = Math.min(100, Math.round((metrics.totalCost / mission.budget) * 100));
  const powerPct = Math.min(100, Math.round((metrics.totalPower / mission.maxPower) * 100));
  const isOverBudget = metrics.totalCost > mission.budget;
  const isOverPower = metrics.totalPower > mission.maxPower;

  const latencyHealthy = metrics.latencyMs <= 50;
  const latencyWarn = metrics.latencyMs > 50 && metrics.latencyMs <= 120;

  return (
    <header className="h-14 bg-[#141922] border-b border-[#283140] px-3.5 flex items-center justify-between gap-2.5 z-30 select-none shrink-0">
      {/* Left: Brand Mark, XP/Level Bar & Click-Toggled Mission Picker */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 pr-2.5 border-r border-[#283140] shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#1A212D] border-2 border-[#39465A] shadow-[var(--shadow-btn)] flex items-center justify-center">
            <Layers className="w-4 h-4 text-[#2DD4BF]" />
          </div>
          <div className="hidden sm:block leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold tracking-tight text-slate-100">ArchArsenal</span>
              <span
                data-xp-level="true"
                className="px-1.5 py-0.2 rounded bg-[#1A212D] border border-[#283140] font-mono text-[9px] font-bold text-[#34D399]"
                title={userLevel.title}
              >
                Lvl {userLevel.level}
              </span>
            </div>
            <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5 mt-0.5">
              <span className="text-amber-400 font-bold">★ {starsTotal}</span>
              {typeof userLevel.xp === 'number' && (
                <div
                  className="hidden md:flex items-center gap-1"
                  title={`${userLevel.xp} XP`}
                >
                  <div className="w-12 h-1.5 rounded-full bg-[#10141B] border border-[#283140] overflow-hidden">
                    <div
                      className="w-full h-full bg-[#34D399] scale-bar-fill"
                      style={{ transform: `scaleX(${Math.max(0, Math.min(1, (userLevel.xpPct ?? 0) / 100))})` }}
                    />
                  </div>
                  <span className="text-[9px] text-slate-400">{userLevel.xp} XP</span>
                </div>
              )}
              {isEditingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (onChangeUsername) onChangeUsername(draftName);
                    setIsEditingName(false);
                  }}
                  className="inline-flex items-center"
                >
                  <input
                    type="text"
                    autoFocus
                    maxLength={32}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => {
                      if (onChangeUsername) onChangeUsername(draftName);
                      setIsEditingName(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setDraftName(username);
                        setIsEditingName(false);
                      }
                    }}
                    className="w-24 px-1 py-0 bg-[#10141B] border border-[#60A5FA] rounded text-[10px] font-mono text-slate-100 focus:outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(username);
                    setIsEditingName(true);
                  }}
                  title="Click to set your Architect name"
                  className="inline-flex items-center gap-0.5 text-slate-400 hover:text-slate-100 truncate max-w-[96px]"
                >
                  <span className="truncate">{username}</span>
                  <Pencil className="w-2.5 h-2.5 shrink-0 opacity-70" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Mission Selector */}
        <div className="relative" ref={missionRef}>
          <button
            type="button"
            onClick={() => {
              setMissionMenuOpen(v => {
                const next = !v;
                if (next) {
                  setTrackFilter(
                    mission?.track === 'LEARN'
                      ? 'LEARN'
                      : mission?.mode === 'SANDBOX_SCENARIO'
                      ? 'ACTION'
                      : 'MISSIONS'
                  );
                }
                return next;
              });
              setToolsMenuOpen(false);
            }}
            className="h-9 px-3 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#39465A] text-xs font-semibold text-slate-100 flex items-center gap-2 transition-colors"
          >
            <span
              className={`px-1.5 py-0.5 rounded text-white font-mono text-[10px] font-bold ${
                mission.mode === 'INCIDENT'
                  ? 'bg-rose-600'
                  : mission.track === 'LEARN'
                  ? 'bg-teal-600'
                  : mission.mode === 'SANDBOX_SCENARIO'
                  ? 'bg-emerald-600'
                  : 'bg-blue-600'
              }`}
            >
              {mission.mode === 'INCIDENT'
                ? 'INC'
                : mission.track === 'LEARN'
                ? `L${mission.levelInChapter || 1}`
                : mission.mode === 'SANDBOX_SCENARIO'
                ? 'BUILD'
                : `M${currentMission + 1}`}
            </span>
            <span className="max-w-[140px] md:max-w-[200px] truncate">
              {mission.mode === 'INCIDENT' && !(bestStarsByMission[mission.id] > 0)
                ? (mission.symptomTitle || 'Production Incident')
                : mission.title.replace(/^(?:Mission|Incident) \d+:\s*/i, '')}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                missionMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {missionMenuOpen && (
            <div className="absolute top-full left-0 mt-1.5 w-96 max-h-[72vh] overflow-y-auto bg-[#1A212D] border-2 border-[#39465A] rounded-xl shadow-[var(--shadow-panel)] p-1.5 z-50">
              <div className="grid grid-cols-3 gap-1 p-1 mb-1 rounded-lg bg-[#10141B]">
                <button
                  type="button"
                  onClick={() => setTrackFilter('LEARN')}
                  data-track-tab="LEARN"
                  className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide transition-colors ${
                    trackFilter === 'LEARN'
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Learn Track
                </button>
                <button
                  type="button"
                  onClick={() => setTrackFilter('ACTION')}
                  data-track-tab="ACTION"
                  className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide transition-colors ${
                    trackFilter === 'ACTION'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Action Track
                </button>
                <button
                  type="button"
                  onClick={() => setTrackFilter('MISSIONS')}
                  data-track-tab="MISSIONS"
                  className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide transition-colors ${
                    trackFilter === 'MISSIONS'
                      ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Guided Labs
                </button>
              </div>
              {trackFilter === 'LEARN' ? (
                <div className="space-y-1.5 p-0.5">
                  {LEARN_CHAPTERS.map(ch => {
                    const chLevels = missions
                      .map((m, idx) => ({ m, idx }))
                      .filter(({ m }) => m.track === 'LEARN' && m.chapter === ch.id)
                      .sort((a, b) => (a.m.levelInChapter || 0) - (b.m.levelInChapter || 0));
                    const isComingSoon = ch.status !== 'available' || chLevels.length === 0;
                    return (
                      <div key={ch.id} className="rounded-lg border border-[#283140] bg-[#141922] p-1.5">
                        <div className="flex items-center justify-between px-1.5 py-1 text-[10px] font-mono uppercase">
                          <span className="font-bold text-teal-300">
                            Ch {ch.order}: {ch.title}
                          </span>
                          <span className={isComingSoon ? 'text-slate-500 flex items-center gap-1' : 'text-emerald-400'}>
                            {isComingSoon ? (
                              <>
                                <Lock className="w-2.5 h-2.5" /> Coming Soon
                              </>
                            ) : (
                              `${chLevels.length} Levels`
                            )}
                          </span>
                        </div>
                        {chLevels.map(({ m, idx }) => {
                          const earned = bestStarsByMission[m.id] || 0;
                          const isActive = idx === currentMission;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                onSelectMission(idx);
                                setMissionMenuOpen(false);
                              }}
                              className={`w-full text-left px-2 py-1.5 mt-0.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                                isActive
                                  ? 'bg-[#242D3B] text-slate-100 border border-teal-400/50'
                                  : 'text-slate-300 hover:bg-[#222B39] border border-transparent'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-teal-950/70 text-teal-300 border border-teal-500/40 font-mono text-[9px] uppercase">
                                    L{m.levelInChapter || 1}
                                  </span>
                                  <span className="truncate">{m.title}</span>
                                </div>
                                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                  {m.objective}
                                </div>
                              </div>
                              <div className="flex items-center gap-0.5 shrink-0">
                                {[1, 2, 3].map(s => (
                                  <Star
                                    key={s}
                                    className={`w-3 h-3 ${
                                      s <= earned ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                                    }`}
                                  />
                                ))}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ) : (
                missions
                  .map((m, idx) => ({ m, idx }))
                  .filter(({ m }) =>
                    trackFilter === 'ACTION'
                      ? m.mode === 'SANDBOX_SCENARIO' && m.track !== 'LEARN'
                      : m.mode !== 'SANDBOX_SCENARIO'
                  )
                  .map(({ m, idx }, listIdx) => {
                    const earned = bestStarsByMission[m.id] || 0;
                    const isActive = idx === currentMission;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectMission(idx);
                          setMissionMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                          isActive
                            ? 'bg-[#242D3B] text-slate-100 border border-[#60A5FA]/50'
                            : 'text-slate-300 hover:bg-[#222B39] border border-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-slate-400">#{listIdx + 1}</span>
                            {m.mode === 'INCIDENT' && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-950/70 text-rose-300 border border-rose-500/40 text-[9px] font-black uppercase tracking-wider shrink-0">
                                INCIDENT
                              </span>
                            )}
                            {m.mode === 'SANDBOX_SCENARIO' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-500/40 text-[9px] font-black uppercase tracking-wider shrink-0">
                                ALL PARTS
                              </span>
                            )}
                            <span className="truncate">
                              {m.mode === 'INCIDENT' && !(earned > 0)
                                ? (m.symptomTitle || 'Production Incident')
                                : m.title.replace(/^(?:Mission|Incident) \d+:\s*/i, '')}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate mt-0.5">
                            {m.mode === 'SANDBOX_SCENARIO' ? (m.industryContext || m.concept) : m.concept}
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {[1, 2, 3].map(s => (
                            <Star
                              key={s}
                              className={`w-3 h-3 ${
                                s <= earned ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                              }`}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Center: Telemetry Pills */}
      <div className="hidden xl:flex items-center gap-2">
        <div
          className={`h-9 px-3 rounded-xl border flex items-center gap-2 ${
            isOverBudget ? 'border-rose-500/60 bg-rose-950/40' : 'border-[#283140] bg-[#1A212D]'
          }`}
          title="Hardware Budget Used"
        >
          <Coins className={`w-3.5 h-3.5 ${isOverBudget ? 'text-rose-400' : 'text-amber-400'}`} />
          <div className="w-24">
            <div className="flex justify-between text-[10px] font-mono leading-none mb-1">
              <span className="text-slate-400">Cost</span>
              <span className={isOverBudget ? 'text-rose-300 font-bold' : 'text-slate-100 font-bold'}>
                ${metrics.totalCost}/{mission.budget}
              </span>
            </div>
            <div className="w-full h-1.5 bg-[#10141B] rounded-full overflow-hidden">
              <div
                className={`w-full h-full scale-bar-fill ${
                  isOverBudget ? 'bg-rose-500' : 'bg-amber-400'
                }`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, costPct / 100))})` }}
              />
            </div>
          </div>
        </div>

        <div
          className={`h-9 px-3 rounded-xl border flex items-center gap-2 ${
            isOverPower ? 'border-rose-500/60 bg-rose-950/40' : 'border-[#283140] bg-[#1A212D]'
          }`}
          title="Data Center Power Limit"
        >
          <Zap className={`w-3.5 h-3.5 ${isOverPower ? 'text-rose-400' : 'text-[#2DD4BF]'}`} />
          <div className="w-20">
            <div className="flex justify-between text-[10px] font-mono leading-none mb-1">
              <span className="text-slate-400">MW</span>
              <span className={isOverPower ? 'text-rose-300 font-bold' : 'text-slate-100 font-bold'}>
                {metrics.totalPower}/{mission.maxPower}
              </span>
            </div>
            <div className="w-full h-1.5 bg-[#10141B] rounded-full overflow-hidden">
              <div
                className={`w-full h-full scale-bar-fill ${
                  isOverPower ? 'bg-rose-500' : 'bg-[#2DD4BF]'
                }`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, powerPct / 100))})` }}
              />
            </div>
          </div>
        </div>

        <div
          className="h-9 px-3 rounded-xl bg-[#1A212D] border border-[#283140] flex items-center gap-1.5 text-xs font-mono"
          title="Estimated latency · Teaching model (not a benchmark)"
        >
          <Activity
            className={`w-3.5 h-3.5 ${
              latencyHealthy ? 'text-emerald-400' : latencyWarn ? 'text-amber-400' : 'text-rose-400'
            }`}
          />
          <span
            className={`font-bold ${
              latencyHealthy ? 'text-emerald-300' : latencyWarn ? 'text-amber-300' : 'text-rose-300'
            }`}
          >
            {metrics?.hasBrokenPath ? 'ERR' : `${metrics.latencyMs}ms`}
          </span>
        </div>
      </div>

      {/* Right: Studio Controls + Primary Tactile CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {onOpenObservabilityTab ? (
          <>
            <button
              type="button"
              onClick={() => onOpenObservabilityTab('metrics')}
              data-header-metrics="true"
              className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                isAnalyticsOpen && observabilityTab === 'metrics'
                  ? 'bg-[#242D3B] border-[#60A5FA] text-slate-100'
                  : 'bg-[#1A212D] hover:bg-[#242D3B] border-[#283140] text-slate-200'
              }`}
              title="Per-node latency, throughput, error rate & saturation time series"
            >
              <Activity className="w-3.5 h-3.5 text-[#60A5FA]" />
              <span className="hidden md:inline">Metrics</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenObservabilityTab('logs')}
              data-header-logs="true"
              className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                isAnalyticsOpen && observabilityTab === 'logs'
                  ? 'bg-[#242D3B] border-[#C084FC] text-slate-100'
                  : 'bg-[#1A212D] hover:bg-[#242D3B] border-[#283140] text-slate-200'
              }`}
              title="Structured service logs filtered by node, service & level"
            >
              <Terminal className="w-3.5 h-3.5 text-[#C084FC]" />
              <span className="hidden md:inline">Logs</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onToggleAnalytics}
            className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
              isAnalyticsOpen
                ? 'bg-[#242D3B] border-[#60A5FA] text-slate-100'
                : 'bg-[#1A212D] hover:bg-[#242D3B] border-[#283140] text-slate-200'
            }`}
            title="Live Graphs & AI Coach Panel"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span className="hidden md:inline">Analytics</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTidyLayout}
          className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
          title="Auto-arrange components Left-to-Right"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden lg:inline">Tidy</span>
        </button>

        {!noAutoConnect && (
          <button
            type="button"
            data-wire-btn="true"
            onClick={onAutoWire}
            className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
            title="Automatically connect components Left-to-Right"
          >
            <GitBranch className="w-3.5 h-3.5 text-[#2DD4BF]" />
            <span className="hidden sm:inline">Wire</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenBrief}
          className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
          title={mission.mode === 'INCIDENT' ? 'View incident logs & explanation' : 'View Scenario Brief'}
        >
          <FileText className="w-3.5 h-3.5 text-[#FB923C]" />
          <span className="hidden lg:inline">{mission.mode === 'INCIDENT' ? 'Why?' : 'Brief'}</span>
        </button>

        <button
          type="button"
          disabled={isSiegeRunning}
          onClick={onRunTest}
          className="tactile-btn-blue h-9 px-4 rounded-xl disabled:opacity-60 font-bold text-xs flex items-center gap-1.5"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>{isSiegeRunning ? `Wave ${siegeProgress?.wave}/3` : 'Test Design'}</span>
        </button>

        {/* Tools Menu */}
        <div className="relative" ref={toolsRef}>
          <button
            type="button"
            onClick={() => {
              setToolsMenuOpen(v => !v);
              setMissionMenuOpen(false);
            }}
            className="h-9 w-9 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-slate-200 flex items-center justify-center transition-colors"
            title="Tools, Guide & Export"
            aria-label="Tools and Settings"
          >
            <Wrench className="w-4 h-4" />
          </button>

          {toolsMenuOpen && (
            <div className="absolute top-full right-0 mt-1.5 w-60 bg-[#1A212D] border-2 border-[#39465A] rounded-xl shadow-[var(--shadow-panel)] p-1.5 z-50 text-xs">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Learning & Utilities
              </div>

              <button
                type="button"
                onClick={() => {
                  onOpenCodex();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
                <span>Component Guide</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenCalculator();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <Calculator className="w-3.5 h-3.5 text-amber-400" />
                <span>Traffic Estimator</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenCustomMission();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <Plus className="w-3.5 h-3.5 text-[#FB923C]" />
                <span>Custom Scenario</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenIaC();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <Code2 className="w-3.5 h-3.5 text-[#2DD4BF]" />
                <span>Export Docker / Terraform</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenLeaderboard();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                <span>Leaderboard</span>
              </button>

              <div className="my-1 border-t border-[#283140]" />

              <button
                type="button"
                onClick={() => {
                  onResetMission();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center gap-2.5 text-left font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                <span>Reset Canvas</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onUnlockAll();
                  setToolsMenuOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-[#60A5FA] flex items-center justify-between text-left font-bold"
              >
                <span className="flex items-center gap-2.5">
                  <Unlock className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>Sandbox (Unlock All)</span>
                </span>
                <Check className="w-3 h-3 opacity-60" />
              </button>

              <div className="px-2.5 py-1.5 space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Animation
                </div>
                <div
                  data-testid="animation-mode-control"
                  className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#10141B] border border-[#283140]"
                >
                  {[
                    { id: 'full', label: 'Full' },
                    { id: 'calm', label: 'Calm' },
                    { id: 'off', label: 'Off' }
                  ].map(opt => {
                    const active = animationMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-animation-option={opt.id}
                        onClick={() => onChangeAnimationMode && onChangeAnimationMode(opt.id)}
                        className={`py-1 rounded-md text-[10px] font-bold ${
                          active
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                data-testid="sound-toggle-btn"
                onClick={() => onToggleMute()}
                className="w-full px-2.5 py-2 rounded-lg hover:bg-[#242D3B] text-slate-200 flex items-center justify-between text-left font-medium"
              >
                <span className="flex items-center gap-2.5">
                  {isMuted ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#2DD4BF]" />
                  )}
                  <span>Sound</span>
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {isMuted ? 'Muted' : 'On'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
