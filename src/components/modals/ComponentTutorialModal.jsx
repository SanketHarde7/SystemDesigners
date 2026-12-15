import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  FastForward,
  HelpCircle,
  Sparkles,
  X,
  ChevronLeft,
  ChevronRight,
  ArrowRight
} from 'lucide-react';
import {
  evaluateSceneFrame,
  getComponentTutorial
} from '../../constants/tutorials';
import { getComponentMeta } from '../../constants/architectureSymbols';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ComponentIcon } from '../shared/VisualSymbols';

export function ComponentTutorialModal({
  componentId,
  unlockedBanner = false,
  prefersReducedMotion = null,
  onClose,
  onSkipAll
}) {
  const tutorial = getComponentTutorial(componentId);
  const weapon = WEAPON_REGISTRY[componentId];
  const meta = getComponentMeta(componentId);

  const scenes = tutorial?.scenes || [];
  const totalDurationMs =
    tutorial?.durationMs ||
    scenes.reduce((s, sc) => s + (sc.durationMs || 2500), 0) ||
    10000;

  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSystemReducedMotion(Boolean(mq.matches));
    const onChange = e => setSystemReducedMotion(Boolean(e.matches));
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      else if (mq.removeListener) mq.removeListener(onChange);
    };
  }, []);

  const reducedMotion =
    prefersReducedMotion !== null ? Boolean(prefersReducedMotion) : systemReducedMotion;

  useEffect(() => {
    setElapsedMs(0);
    setIsPlaying(!reducedMotion);
  }, [componentId, reducedMotion]);

  useEffect(() => {
    if (!tutorial || !isPlaying) return undefined;
    const id = setInterval(() => {
      setElapsedMs(prev => {
        const next = prev + 80;
        if (next >= totalDurationMs) {
          setIsPlaying(false);
          return totalDurationMs;
        }
        return next;
      });
    }, 80);
    return () => clearInterval(id);
  }, [tutorial, isPlaying, totalDurationMs]);

  if (!tutorial || !weapon || scenes.length === 0) return null;

  // Locate active scene & its normalized progress [0..1]
  let accMs = 0;
  let activeSceneIdx = scenes.length - 1;
  let activeSceneStartMs = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = scenes[i].durationMs || 2500;
    if (elapsedMs < accMs + dur || i === scenes.length - 1) {
      activeSceneIdx = i;
      activeSceneStartMs = accMs;
      break;
    }
    accMs += dur;
  }

  const activeScene = scenes[activeSceneIdx];
  const activeDur = activeScene.durationMs || 2500;
  const rawSceneProgress = (elapsedMs - activeSceneStartMs) / Math.max(1, activeDur);
  const sceneProgress = reducedMotion
    ? Math.max(0.75, Math.min(1, rawSceneProgress))
    : Math.min(1, Math.max(0, rawSceneProgress));
  const frame = evaluateSceneFrame(activeScene, sceneProgress, reducedMotion);

  const jumpToScene = idx => {
    const clampedIdx = Math.max(0, Math.min(scenes.length - 1, idx));
    let targetStart = 0;
    for (let i = 0; i < clampedIdx; i++) {
      targetStart += scenes[i].durationMs || 2500;
    }
    setElapsedMs(reducedMotion ? targetStart + Math.round((scenes[clampedIdx].durationMs || 2500) * 0.75) : targetStart + 40);
    if (!reducedMotion) setIsPlaying(true);
  };

  const handleReplay = () => {
    setElapsedMs(0);
    setIsPlaying(!reducedMotion);
  };

  const isCompleted = elapsedMs >= totalDurationMs || activeSceneIdx === scenes.length - 1;

  return (
    <div
      onClick={onClose}
      data-testid="component-tutorial-modal"
      data-component-id={componentId}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: `0 6px 0 ${meta.shadowColor}, var(--shadow-panel)` }}
        className="w-full max-w-2xl bg-[#141922] border-2 border-[#39465A] rounded-2xl overflow-hidden flex flex-col anim-modal-panel"
      >
        {/* Header */}
        <div className="px-5 py-3 border-b border-[#283140] bg-[#1A212D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
              style={{ backgroundColor: meta.iconBg, borderColor: meta.iconBorder }}
            >
              <ComponentIcon iconName={weapon.icon} color={meta.accent} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div
                style={{ color: meta.accent }}
                className="text-[10px] font-mono uppercase tracking-wider font-bold flex items-center gap-1.5"
              >
                {unlockedBanner ? (
                  <>
                    <Sparkles className="w-3 h-3" /> New Component Unlocked
                  </>
                ) : (
                  <>
                    <HelpCircle className="w-3 h-3" /> Interactive Component Guide
                  </>
                )}
                <span className="text-slate-500">·</span>
                <span className="text-slate-400">Numbers illustrative</span>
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

        {/* Scene Visual Canvas + Captions */}
        <div className="p-4 sm:p-5 space-y-3.5">
          {/* Scene Step Progress Bars */}
          <div className="grid grid-cols-4 gap-1.5" data-testid="tutorial-scene-bars">
            {scenes.map((sc, idx) => {
              let scStart = 0;
              for (let j = 0; j < idx; j++) scStart += scenes[j].durationMs || 2500;
              const scDur = sc.durationMs || 2500;
              const fillPct =
                elapsedMs >= scStart + scDur
                  ? 100
                  : elapsedMs <= scStart
                    ? 0
                    : Math.round(((elapsedMs - scStart) / scDur) * 100);
              const isActive = idx === activeSceneIdx;
              return (
                <button
                  key={sc.id}
                  type="button"
                  data-scene-tab={sc.id}
                  onClick={() => jumpToScene(idx)}
                  className={`p-2 rounded-lg border text-left transition-colors ${
                    isActive
                      ? 'bg-[#1F2735] border-[#60A5FA] text-slate-100'
                      : 'bg-[#10141B] border-[#283140] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="text-[10px] font-mono font-bold uppercase truncate mb-1">
                    {idx + 1}. {sc.label}
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#242D3B] overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${fillPct}%`,
                        backgroundColor: sc.id === 'without' || sc.id === 'tradeoff' ? '#FB7185' : meta.accent
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Single Unified Timeline Engine SVG Stage */}
          <div className="rounded-xl bg-[#10141B] border border-[#283140] p-2.5 overflow-hidden">
            <svg
              viewBox="0 0 520 175"
              className="w-full h-44"
              data-testid="tutorial-scene-svg"
              data-scene-id={activeScene.id}
              aria-label={`${tutorial.title} ${activeScene.label}`}
            >
              <defs>
                <marker id="tut-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                  <path d="M 0 1 L 8 4 L 0 7 z" fill="#64748B" />
                </marker>
              </defs>

              {/* Top Tag + Illustrative Badge */}
              <text x="14" y="18" fill={meta.accent} fontSize="9.5" fontWeight="700" fontFamily="monospace">
                SCENE {activeSceneIdx + 1}/4 · {activeScene.label.toUpperCase()}
              </text>
              <text x="506" y="18" textAnchor="end" fill="#64748B" fontSize="9" fontFamily="monospace">
                {(elapsedMs / 1000).toFixed(1)}s / {(totalDurationMs / 1000).toFixed(1)}s · illustrative
              </text>

              {/* Dot Streams + Paths */}
              {frame.dotStreams.map(ds => (
                <g key={ds.id} data-primitive="dot-stream">
                  <line
                    x1={ds.from.x}
                    y1={ds.from.y}
                    x2={ds.to.x}
                    y2={ds.to.y}
                    stroke={ds.color}
                    strokeWidth="2"
                    strokeDasharray="4 4"
                    opacity="0.45"
                    markerEnd="url(#tut-arrow)"
                  />
                  {ds.dots.map((d, i) => (
                    <circle
                      key={`${ds.id}-dot-${i}`}
                      cx={d.x}
                      cy={d.y}
                      r="4.2"
                      fill={d.color}
                      stroke="#0D1117"
                      strokeWidth="1"
                    />
                  ))}
                </g>
              ))}

              {/* Component Nodes */}
              {frame.nodes.map(n => {
                const strokeCol =
                  n.state === 'error' || n.state === 'offline'
                    ? '#FB7185'
                    : n.state === 'warn'
                      ? '#F59E0B'
                      : n.dimmed
                        ? '#283140'
                        : n.roleColor;
                return (
                  <g key={n.id} data-primitive="node" opacity={n.dimmed ? 0.35 : n.state === 'offline' ? 0.5 : 1}>
                    <rect
                      x={n.x}
                      y={n.y}
                      width={n.w}
                      height={n.h}
                      rx="9"
                      fill={n.state === 'error' ? '#2A1218' : '#161D28'}
                      stroke={strokeCol}
                      strokeWidth={n.dimmed ? 1.2 : 2}
                      strokeDasharray={n.state === 'offline' ? '4 3' : undefined}
                    />
                    <text
                      x={n.x + n.w / 2}
                      y={n.y + (n.sublabel ? 19 : 26)}
                      textAnchor="middle"
                      fill="#F1F5F9"
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="Inter, sans-serif"
                    >
                      {n.label}
                    </text>
                    {n.sublabel && (
                      <text
                        x={n.x + n.w / 2}
                        y={n.y + 33}
                        textAnchor="middle"
                        fill={n.state === 'error' ? '#FDA4AF' : '#94A3B8'}
                        fontSize="8.5"
                        fontFamily="monospace"
                      >
                        {n.sublabel}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Highlight Frames */}
              {frame.highlights.map(hl => (
                <rect
                  key={hl.id}
                  data-primitive="highlight"
                  x={hl.x}
                  y={hl.y}
                  width={hl.w}
                  height={hl.h}
                  rx="12"
                  fill="none"
                  stroke={hl.color}
                  strokeWidth="2.5"
                  strokeDasharray={hl.pulse ? '5 3' : undefined}
                />
              ))}

              {/* Bars */}
              {frame.bars.map(b => {
                const barFill =
                  b.tone === 'danger'
                    ? '#F43F5E'
                    : b.tone === 'warn'
                      ? '#F59E0B'
                      : b.tone === 'accent'
                        ? meta.accent
                        : '#34D399';
                return (
                  <g key={b.id} data-primitive="bar">
                    <text x={b.x} y={b.y} fill="#CBD5E1" fontSize="9.5" fontWeight="600" fontFamily="monospace">
                      {b.label}
                    </text>
                    <text x={b.x + b.w} y={b.y} textAnchor="end" fill={barFill} fontSize="9.5" fontWeight="700" fontFamily="monospace">
                      {b.valuePct}%
                    </text>
                    <rect x={b.x} y={b.y + 5} width={b.w} height="9" rx="4.5" fill="#1E2633" stroke="#2D3748" strokeWidth="1" />
                    <rect
                      x={b.x}
                      y={b.y + 5}
                      width={Math.max(4, Math.round((b.valuePct / 100) * b.w))}
                      height="9"
                      rx="4.5"
                      fill={barFill}
                    />
                  </g>
                );
              })}

              {/* Live Numeric Counters (labelled illustrative) */}
              {frame.counters.map(c => {
                const toneColor =
                  c.tone === 'danger'
                    ? '#FB7185'
                    : c.tone === 'warn'
                      ? '#FBBF24'
                      : c.tone === 'ok'
                        ? '#34D399'
                        : '#E2E8F0';
                return (
                  <g key={c.id} data-primitive="counter">
                    <rect x={c.x} y={c.y} width="120" height="44" rx="8" fill="#161D28" stroke="#283140" strokeWidth="1.2" />
                    <text x={c.x + 8} y={c.y + 14} fill="#94A3B8" fontSize="8.5" fontFamily="monospace">
                      {c.label}
                    </text>
                    <text x={c.x + 8} y={c.y + 33} fill={toneColor} fontSize="14" fontWeight="800" fontFamily="monospace">
                      {c.formatted}
                    </text>
                    <text x={c.x + 114} y={c.y + 39} textAnchor="end" fill="#475569" fontSize="7.5" fontFamily="monospace">
                      illustrative
                    </text>
                  </g>
                );
              })}

              {/* Fault Events */}
              {frame.failEvents
                .filter(fe => fe.visible)
                .map(fe => (
                  <g key={fe.id} data-primitive="fail-event" opacity={fe.pulseOn ? 1 : 0.85}>
                    <rect x={fe.x} y={fe.y} width="114" height="20" rx="6" fill="#4C0519" stroke={fe.color} strokeWidth="1.5" />
                    <text x={fe.x + 57} y={fe.y + 13} textAnchor="middle" fill="#FECDD3" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                      ! {fe.label}
                    </text>
                  </g>
                ))}

              {/* Extra Labels */}
              {frame.labels.map(lbl => (
                <text
                  key={lbl.id}
                  data-primitive="label"
                  x={lbl.x}
                  y={lbl.y}
                  fill="#94A3B8"
                  fontSize="9.5"
                  fontFamily="monospace"
                >
                  {lbl.text}
                </text>
              ))}
            </svg>
          </div>

          {/* Scene Plain-English Caption */}
          <div
            data-testid="tutorial-active-caption"
            className="px-4 py-3 rounded-xl bg-[#1A212D] border border-[#39465A] space-y-2"
          >
            <div className="flex items-start gap-2.5">
              <span
                style={{ color: meta.accent, borderColor: meta.iconBorder, backgroundColor: meta.iconBg }}
                className="px-2 py-0.5 rounded border font-mono text-[10px] font-bold uppercase shrink-0 mt-0.5"
              >
                {activeScene.label}
              </span>
              <p className="text-xs sm:text-sm font-medium text-slate-100 leading-snug">
                {activeScene.caption}
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-2 pt-1.5 border-t border-[#283140] text-[11px] leading-snug text-slate-300">
              <div data-testid="tutorial-analogy">
                {tutorial.analogy}
              </div>
              <div data-testid="tutorial-real-world" className="text-sky-300">
                {tutorial.realWorldUse}
              </div>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="tutorial-step-back"
                disabled={activeSceneIdx <= 0}
                onClick={() => jumpToScene(activeSceneIdx - 1)}
                className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] disabled:opacity-35 border border-[#283140] text-xs font-semibold text-slate-200 flex items-center"
                title="Previous scene"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="tutorial-play-pause"
                onClick={() => (elapsedMs >= totalDurationMs ? handleReplay() : setIsPlaying(v => !v))}
                className="h-9 px-3 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-200 flex items-center gap-1.5"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{elapsedMs >= totalDurationMs ? 'Replay' : isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                data-testid="tutorial-step-next"
                disabled={activeSceneIdx >= scenes.length - 1}
                onClick={() => jumpToScene(activeSceneIdx + 1)}
                className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] disabled:opacity-35 border border-[#283140] text-xs font-semibold text-slate-200 flex items-center"
                title="Next scene"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="tutorial-replay"
                onClick={handleReplay}
                className="h-9 px-2.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#283140] text-xs font-semibold text-slate-300 flex items-center gap-1"
                title="Replay all scenes"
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
              {!isCompleted && (
                <button
                  type="button"
                  data-testid="tutorial-skip-btn"
                  onClick={onClose}
                  className="h-9 px-3.5 rounded-xl bg-[#1A212D] hover:bg-[#242D3B] border border-[#39465A] text-xs font-bold text-slate-200"
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                data-testid={isCompleted ? 'tutorial-try-next-btn' : 'tutorial-skip-btn-primary'}
                onClick={onClose}
                className="tactile-btn-blue h-9 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <span>{isCompleted ? 'Try it in the next level' : 'Close'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
