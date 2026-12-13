import React, { useEffect, useState } from 'react';
import { Play, Pause, RotateCcw, FastForward, HelpCircle, Sparkles, X } from 'lucide-react';
import { CAPTION_STEP_META, getComponentTutorial } from '../../constants/tutorials';
import { getComponentMeta } from '../../constants/architectureSymbols';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ComponentIcon } from '../shared/VisualSymbols';

export function ComponentTutorialModal({
  componentId,
  unlockedBanner = false,
  onClose,
  onSkipAll
}) {
  const tutorial = getComponentTutorial(componentId);
  const weapon = WEAPON_REGISTRY[componentId];
  const meta = getComponentMeta(componentId);

  const durationMs = tutorial?.durationMs || 9000;
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  useEffect(() => {
    setElapsedMs(0);
    setIsPlaying(true);
  }, [componentId]);

  useEffect(() => {
    if (!tutorial || !isPlaying) return undefined;
    const id = setInterval(() => {
      setElapsedMs(prev => {
        const next = prev + 100;
        if (next >= durationMs) {
          setIsPlaying(false);
          return durationMs;
        }
        return next;
      });
    }, 100);
    return () => clearInterval(id);
  }, [tutorial, isPlaying, durationMs]);

  if (!tutorial || !weapon) return null;

  const progressRatio = Math.min(1, Math.max(0, elapsedMs / durationMs));
  const stepCount = CAPTION_STEP_META.length;
  const activeStepIdx = Math.min(
    stepCount - 1,
    Math.floor(progressRatio * stepCount * 0.999)
  );
  const activeMeta = CAPTION_STEP_META[activeStepIdx];
  const activeCaption = tutorial.captions[activeMeta.key];
  const { diagram } = tutorial;
  const rightNodes = Array.isArray(diagram.rightLabels) && diagram.rightLabels.length > 0
    ? diagram.rightLabels
    : ['Backend'];

  const handleReplay = () => {
    setElapsedMs(0);
    setIsPlaying(true);
  };

  const handleJumpStep = (idx) => {
    setElapsedMs(Math.round((idx / stepCount) * durationMs + 50));
    setIsPlaying(true);
  };

  const phaseOffset = (progressRatio * 4) % 1;

  return (
    <div
      onClick={onClose}
      data-testid="component-tutorial-modal"
      data-component-id={componentId}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: `0 6px 0 ${meta.shadowColor}, var(--shadow-panel)` }}
        className="w-full max-w-xl bg-[#141922] border-2 border-[#39465A] rounded-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#283140] bg-[#1A212D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
              style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
            >
              <ComponentIcon iconName={weapon.icon} color={meta.accent} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div
                style={{ color: meta.accent }}
                className="text-[10px] font-mono uppercase tracking-wider font-bold flex items-center gap-1"
              >
                {unlockedBanner ? (
                  <>
                    <Sparkles className="w-3 h-3" /> New Component Unlocked · {(durationMs / 1000).toFixed(0)}s Tour
                  </>
                ) : (
                  <>
                    <HelpCircle className="w-3 h-3" /> What Is This? · {(durationMs / 1000).toFixed(0)}s Interactive Guide
                  </>
                )}
              </div>
              <h2 className="text-sm font-bold text-slate-100 truncate mt-0.5">
                {tutorial.title} <span className="text-slate-400 font-normal">· {meta.techTag}</span>
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100 transition-colors"
            title="Close guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Data-Driven SVG/CSS Animation Stage */}
        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-[#10141B] border border-[#283140] p-3 overflow-hidden">
            <svg
              viewBox="0 0 520 175"
              className="w-full h-44"
              aria-label={`${tutorial.title} visual animation`}
            >
              {/* Subtle layer dividers showing Where it sits */}
              <line x1="150" y1="16" x2="150" y2="158" stroke="#232B38" strokeDasharray="3 4" />
              <line x1="355" y1="16" x2="355" y2="158" stroke="#232B38" strokeDasharray="3 4" />

              {/* Left Upstream Node */}
              <g>
                <rect x="18" y="64" width="112" height="46" rx="10" fill="#161D28" stroke="#39465A" strokeWidth="1.5" />
                <text x="74" y="91" textAnchor="middle" fill="#CBD5E1" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">
                  {diagram.leftLabel}
                </text>
              </g>

              {/* Wire Left -> Center */}
              <line
                x1="130"
                y1="87"
                x2="188"
                y2="87"
                stroke={meta.accent}
                strokeWidth="2.5"
                strokeDasharray="5 4"
                opacity="0.8"
              />
              <circle
                cx={130 + phaseOffset * 58}
                cy={87}
                r="4"
                fill={meta.accent}
              />

              {/* Center Target Component */}
              <g>
                <rect
                  x="188"
                  y={diagram.showFailoverNode && activeStepIdx === 3 ? 44 : 58}
                  width="142"
                  height={diagram.showFailoverNode && activeStepIdx === 3 ? 52 : 58}
                  rx="12"
                  fill="#1A212D"
                  stroke={diagram.showFailoverNode && activeStepIdx === 3 ? '#F43F5E' : meta.accent}
                  strokeWidth="2.5"
                />
                <text
                  x="259"
                  y={diagram.showFailoverNode && activeStepIdx === 3 ? 74 : 91}
                  textAnchor="middle"
                  fill="#F1F5F9"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="Inter, sans-serif"
                >
                  {diagram.centerLabel}
                </text>
                {diagram.showFailoverNode && (
                  <g opacity={activeStepIdx === 3 ? 1 : 0.45}>
                    <rect
                      x="204"
                      y="108"
                      width="110"
                      height="32"
                      rx="8"
                      fill={activeStepIdx === 3 ? '#10261F' : '#141922'}
                      stroke={activeStepIdx === 3 ? '#2DD4BF' : '#334054'}
                      strokeDasharray={activeStepIdx === 3 ? '0' : '4 3'}
                      strokeWidth="1.5"
                    />
                    <text x="259" y="128" textAnchor="middle" fill="#2DD4BF" fontSize="10" fontWeight="700" fontFamily="monospace">
                      {activeStepIdx === 3 ? 'HA Pair Failover ✓' : '+ Standby Pair'}
                    </text>
                  </g>
                )}
              </g>

              {/* Right Downstream Nodes + Fan-out Packets */}
              {rightNodes.map((label, idx) => {
                const total = rightNodes.length;
                const yPos = total === 1 ? 64 : total === 2 ? (idx === 0 ? 28 : 102) : 16 + idx * 52;
                const hBox = total >= 3 ? 40 : 46;
                const targetY = yPos + hBox / 2;
                const dotProgress = (phaseOffset + idx * 0.35) % 1;
                const isTradeoffBlock =
                  activeStepIdx === 3 &&
                  (diagram.pattern === 'filter_gate' || diagram.pattern === 'primary_replica') &&
                  idx === rightNodes.length - 1;
                const wireColor = isTradeoffBlock ? '#F59E0B' : meta.accent;

                return (
                  <g key={label}>
                    <path
                      d={`M 330 87 C 355 87, 355 ${targetY}, 376 ${targetY}`}
                      fill="none"
                      stroke={wireColor}
                      strokeWidth="2.2"
                      strokeDasharray={isTradeoffBlock ? '4 4' : undefined}
                      opacity="0.85"
                    />
                    <circle
                      cx={330 + dotProgress * 46}
                      cy={87 + dotProgress * (targetY - 87)}
                      r="3.8"
                      fill={wireColor}
                    />
                    <rect
                      x="376"
                      y={yPos}
                      width="126"
                      height={hBox}
                      rx="10"
                      fill="#161D28"
                      stroke={isTradeoffBlock ? '#F59E0B' : '#39465A'}
                      strokeWidth="1.5"
                    />
                    <text
                      x="439"
                      y={targetY + 4}
                      textAnchor="middle"
                      fill="#E2E8F0"
                      fontSize="10.5"
                      fontWeight="600"
                      fontFamily="Inter, sans-serif"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {/* Step Context Tag */}
              <text x="20" y="24" fill={meta.accent} fontSize="10" fontWeight="700" fontFamily="monospace">
                STEP {activeStepIdx + 1}/4 · {activeMeta.label.toUpperCase()}
              </text>
              <text x="500" y="24" textAnchor="end" fill="#64748B" fontSize="10" fontFamily="monospace">
                {(elapsedMs / 1000).toFixed(1)}s / {(durationMs / 1000).toFixed(1)}s
              </text>
            </svg>
          </div>

          {/* Four 1-Line Captions Progress Bar */}
          <div className="grid grid-cols-4 gap-1.5">
            {CAPTION_STEP_META.map((step, idx) => {
              const segStart = idx / stepCount;
              const segEnd = (idx + 1) / stepCount;
              const fillPct =
                progressRatio >= segEnd
                  ? 100
                  : progressRatio <= segStart
                  ? 0
                  : Math.round(((progressRatio - segStart) / (1 / stepCount)) * 100);
              const isCurrent = idx === activeStepIdx;
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => handleJumpStep(idx)}
                  className={`p-2 rounded-lg border text-left transition-colors ${
                    isCurrent
                      ? 'bg-[#1F2735] border-[#60A5FA] text-slate-100'
                      : 'bg-[#10141B] border-[#283140] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="text-[10px] font-mono font-bold uppercase truncate mb-1.5">
                    {idx + 1}. {step.label}
                  </div>
                  <div className="w-full h-1 rounded-full bg-[#242D3B] overflow-hidden">
                    <div
                      className="h-full transition-all duration-100"
                      style={{ width: `${fillPct}%`, backgroundColor: meta.accent }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active One-Line Caption */}
          <div
            data-testid="tutorial-active-caption"
            className="px-4 py-3 rounded-xl bg-[#1A212D] border border-[#39465A] flex items-center gap-3"
          >
            <span
              style={{ color: meta.accent, borderColor: meta.iconBorder, backgroundColor: meta.iconBg }}
              className="px-2 py-0.5 rounded border font-mono text-[10px] font-bold uppercase shrink-0"
            >
              {activeMeta.label}
            </span>
            <p className="text-xs sm:text-sm font-medium text-slate-100 leading-snug">
              {activeCaption}
            </p>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => (elapsedMs >= durationMs ? handleReplay() : setIsPlaying(v => !v))}
                className="h-9 px-3 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-200 flex items-center gap-1.5"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{elapsedMs >= durationMs ? 'Replay' : isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={handleReplay}
                className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-300 flex items-center gap-1"
                title="Restart guide"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              {onSkipAll && (
                <button
                  type="button"
                  data-testid="tutorial-skip-all"
                  onClick={onSkipAll}
                  className="h-9 px-3 rounded-xl bg-[#10141B] hover:bg-[#1A212D] border border-[#283140] text-xs font-semibold text-slate-400 hover:text-slate-200 flex items-center gap-1.5"
                >
                  <FastForward className="w-3.5 h-3.5" />
                  <span>Skip All (Expert)</span>
                </button>
              )}
              <button
                type="button"
                data-testid="tutorial-skip-btn"
                onClick={onClose}
                className="tactile-btn-blue h-9 px-4 rounded-xl text-xs font-bold"
              >
                {elapsedMs >= durationMs ? 'Got It' : 'Skip'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
