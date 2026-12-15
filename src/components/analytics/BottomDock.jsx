import React, { useState } from 'react';
import {
  Play,
  Pause,
  ChevronUp,
  ChevronDown,
  Activity,
  Terminal,
  History
} from 'lucide-react';
import { LiveTimelineBar } from './LiveTimelineBar';
import { LogsPanel } from '../observability/LogsPanel';
import { ReplayScrubberBar } from './ReplayScrubberBar';
import { Presence } from '../shared/Presence';
import { UI_DOCK_STRINGS } from '../../constants/uiStrings';

const DOCK_TABS = [
  { id: 'charts', label: UI_DOCK_STRINGS.tabs.charts.label, tooltip: UI_DOCK_STRINGS.tabs.charts.tooltip, icon: Activity },
  { id: 'logs', label: UI_DOCK_STRINGS.tabs.logs.label, tooltip: UI_DOCK_STRINGS.tabs.logs.tooltip, icon: Terminal },
  { id: 'replay', label: UI_DOCK_STRINGS.tabs.replay.label, tooltip: UI_DOCK_STRINGS.tabs.replay.tooltip, icon: History }
];

/**
 * Layer 3 demand-only bottom dock.
 * Collapsed by default into a slim bar (Run/Pause, simulation clock, key latency/RPS number);
 * expanding opens Charts, Logs, and Replay tabs.
 */
export function BottomDock({
  liveSession,
  mission,
  metrics = null,
  nodes = [],
  logSource = null,
  testReplay = null,
  replayIdx = 0,
  isReplayPlaying = false,
  isReplayActive = false,
  expanded: controlledExpanded = undefined,
  activeTab: controlledTab = undefined,
  animationMode = 'full',
  onToggleExpanded = null,
  onSelectTab = null,
  onToggleRun,
  onStepOnce,
  onToggleSpeed,
  onTriggerSpike,
  onTriggerSlowdown,
  onResetLive,
  onSelectReplaySecond,
  onToggleReplayPlay,
  onExitReplay
}) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const [localTab, setLocalTab] = useState('charts');

  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : localExpanded;
  const activeTab = controlledTab !== undefined ? controlledTab : localTab;

  const setExpanded = (nextVal) => {
    const val = typeof nextVal === 'function' ? nextVal(isExpanded) : nextVal;
    setLocalExpanded(val);
    if (onToggleExpanded) onToggleExpanded(val);
  };

  const setTab = (nextTab) => {
    setLocalTab(nextTab);
    if (onSelectTab) onSelectTab(nextTab);
    if (!isExpanded) setExpanded(true);
  };

  const history = liveSession?.history || [];
  const latest = history[history.length - 1] || metrics || {};
  const goodputVal = Math.round(latest.goodput ?? metrics?.goodput ?? mission?.targetRps ?? 0);
  const latencyVal = Math.round(latest.latencyMs ?? metrics?.latencyMs ?? 0);
  const simTimeSec = liveSession?.simTimeSec || 0;
  const hasReplay = Boolean(testReplay?.snapshots?.length > 0);

  return (
    <section
      data-testid="bottom-dock"
      data-dock-expanded={isExpanded ? 'true' : 'false'}
      className="bg-[#141922] border-t border-[#283140] z-20 select-none shrink-0 flex flex-col"
    >
      {/* Thin Always-Available Dock Header Bar */}
      <div className="h-10 px-3.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            data-testid="bottom-dock-run-btn"
            onClick={onToggleRun}
            title={liveSession?.isRunning ? UI_DOCK_STRINGS.pauseTooltip : UI_DOCK_STRINGS.runTooltip}
            aria-label={liveSession?.isRunning ? UI_DOCK_STRINGS.pauseLabel : UI_DOCK_STRINGS.runLabel}
            className={`h-7 px-2.5 rounded-lg border font-semibold text-[11px] flex items-center gap-1.5 transition-colors ${
              liveSession?.isRunning
                ? 'bg-amber-600 hover:bg-amber-500 border-amber-500 text-white'
                : 'bg-emerald-700 hover:bg-emerald-600 border-emerald-500/80 text-white'
            }`}
          >
            {liveSession?.isRunning ? (
              <>
                <Pause className="w-3 h-3 fill-current" />
                <span>{UI_DOCK_STRINGS.pauseLabel}</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>{UI_DOCK_STRINGS.runLabel}</span>
              </>
            )}
          </button>

          <span
            className="font-mono text-[11px] text-slate-400 tabular-nums"
            title="Current elapsed seconds in the live simulation."
          >
            {simTimeSec} seconds
          </span>

          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#1A212D] border border-[#283140] font-mono text-[11px] text-slate-200 tabular-nums"
            title="Current completed request rate and response latency."
          >
            <span>{goodputVal.toLocaleString()}/s delivered</span>
            <span className="text-slate-500">·</span>
            <span>{latencyVal} ms</span>
          </span>
        </div>

        {/* Center/Right Dock Tabs + Collapse Toggle */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 bg-[#10141B] p-0.5 rounded-lg border border-[#283140]">
            {DOCK_TABS.map(tab => {
              const Icon = tab.icon;
              const isTabActive = isExpanded && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`dock-tab-${tab.id}`}
                  aria-selected={isTabActive}
                  title={tab.tooltip}
                  onClick={() => setTab(tab.id)}
                  className={`h-6 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    isTabActive
                      ? 'bg-[#242D3B] text-slate-100 border border-[#39465A]'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{tab.label}</span>
                  {tab.id === 'replay' && hasReplay && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="bottom-dock-toggle"
            aria-expanded={isExpanded}
            onClick={() => setExpanded(prev => !prev)}
            className="h-7 px-2 rounded-lg bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-slate-300 hover:text-slate-100 flex items-center gap-1 text-[11px] font-semibold"
            title={isExpanded ? 'Collapse bottom dock' : 'Expand bottom dock'}
          >
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Layer 3 Body (Transform + Opacity slide, chart fade-in) */}
      <Presence show={isExpanded} preset="dockDrawer" animationMode={animationMode}>
        {({ style: dockStyle, phase: dockPhase, isExiting }) => (
          <div
            data-testid="bottom-dock-body"
            data-presence-state={dockPhase}
            style={{ ...dockStyle, pointerEvents: isExiting ? 'none' : undefined }}
            className="border-t border-[#283140] bg-[#10141B] max-h-[260px] flex flex-col overflow-hidden"
          >
            <div key={activeTab} className="anim-tab-crossfade flex-1 flex flex-col min-h-0">
              {activeTab === 'charts' && (
                <div className="overflow-y-auto">
                  <LiveTimelineBar
                    liveSession={liveSession}
                    mission={mission}
                    metrics={metrics}
                    onToggleRun={onToggleRun}
                    onStepOnce={onStepOnce}
                    onToggleSpeed={onToggleSpeed}
                    onTriggerSpike={onTriggerSpike}
                    onTriggerSlowdown={onTriggerSlowdown}
                    onResetLive={onResetLive}
                    forceExpanded
                    embeddedMode
                  />
                </div>
              )}

              {activeTab === 'logs' && (
                <div className="h-[240px] flex flex-col">
                  <LogsPanel
                    logSource={logSource}
                    selectedNodeId={null}
                    nodes={nodes}
                  />
                </div>
              )}

              {activeTab === 'replay' && (
                <div className="p-2">
                  {hasReplay ? (
                    <ReplayScrubberBar
                      replay={testReplay}
                      replayIdx={replayIdx}
                      isPlaying={isReplayPlaying}
                      isActive={isReplayActive}
                      onSelectSecond={onSelectReplaySecond}
                      onTogglePlay={onToggleReplayPlay}
                      onExitReplay={onExitReplay}
                    />
                  ) : (
                    <div className="py-6 text-center text-xs text-slate-400">
                      Run <strong className="text-slate-200">Test Design</strong> to capture a second-by-second replay timeline.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </Presence>
    </section>
  );
}
