import React from 'react';
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import {
  MOTION_DURATIONS,
  MOTION_EASINGS,
  PARTICLE_CAP_BY_MODE,
  getDefaultAnimationMode,
  getExitDurationMs,
  getMotionDurationMs
} from '../../constants/motionTokens';
import { SOUND_MAP } from '../../constants/sounds';
import {
  UI_EVENT_NAMES,
  emitUiEvent,
  subscribeUiEvent,
  isSoundEnabled,
  setSoundEnabled
} from '../uiEvents';
import {
  allocateEdgeParticleBudgets,
  renderParticleFrame
} from '../../components/battlefield/trafficParticleEngine';
import { buildRenderedEdgeSpecs } from '../../components/battlefield/wireGeometry';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { Header } from '../../components/layout/Header';
import { MISSIONS } from '../../constants/levels';

describe('Part 1: Motion foundation, canvas particles, micro-feel & sound hooks', () => {
  it('defines matching CSS & JS motion tokens with productive/expressive easings and exit rules (zero width/height/top/left animations)', () => {
    expect(MOTION_DURATIONS).toEqual({
      fast: 70,
      quick: 110,
      short: 150,
      medium: 240,
      long: 400,
      xlong: 700
    });
    expect(MOTION_EASINGS.productive).toBeTruthy();
    expect(MOTION_EASINGS.expressive).toBeTruthy();

    const exitDelta = MOTION_DURATIONS.medium - getExitDurationMs(MOTION_DURATIONS.medium);
    expect(exitDelta).toBeGreaterThanOrEqual(50);
    expect(exitDelta).toBeLessThanOrEqual(100);
    expect(getMotionDurationMs('medium', 'off')).toBe(0);

    const tokensCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    Object.entries(MOTION_DURATIONS).forEach(([k, v]) => {
      expect(tokensCss).toContain(`--motion-${k}: ${v}ms;`);
    });
    expect(tokensCss).toContain('--ease-productive:');
    expect(tokensCss).toContain('--ease-expressive:');
    expect(tokensCss).toContain(":root[data-animation='calm']");
    expect(tokensCss).toContain(":root[data-animation='off']");

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    // Confirm no CSS rules transition/animate width, height, top, left or glow/bounce
    expect(indexCss).not.toMatch(/transition:\s*[^;]*(width|height|\btop\b|\bleft\b)/i);
    expect(indexCss).not.toMatch(/animate-bounce|box-shadow.*infinite/i);
  });

  it('defaults prefers-reduced-motion to Calm, renders Full/Calm/Off settings and Sound muted by default', () => {
    expect(getDefaultAnimationMode(true)).toBe('calm');
    expect(getDefaultAnimationMode(false)).toBe('full');

    const cardHover = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 400, y: 180 }}
        isSelected={false}
        isDragging={false}
        isJustDropped={false}
        status={{ loadRatio: 0.4 }}
      />
    );
    expect(cardHover).toContain('card-interactive');
    expect(cardHover).not.toContain('animate-bounce');

    const cardDragging = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 400, y: 180 }}
        isSelected
        isDragging
        isJustDropped={false}
        status={{ loadRatio: 0.4 }}
      />
    );
    expect(cardDragging).toContain('card-dragging');
    expect(cardDragging).toContain('var(--shadow-card-drag)');

    const cardDropped = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 400, y: 180 }}
        isSelected
        isDragging={false}
        isJustDropped
        status={{ loadRatio: 0.4 }}
      />
    );
    expect(cardDropped).toContain('card-settle');

    const headerHtml = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 440, totalPower: 55, latencyMs: 30, errorRate: 0 }}
        starsTotal={0}
        isMuted
        animationMode="calm"
        defaultMoreOpen
      />
    );
    // Uses transform scaleX instead of animating width
    expect(headerHtml).toContain('scale-bar-fill');
  });

  it('renders continuous dots on a single canvas layer (not SVG DOM dots) and holds 60fps budget with 40 cards under heavy traffic', () => {
    // 1. CanvasGrid mounts single <canvas data-traffic-canvas="true"> with 0 <animateMotion> nodes
    const sampleNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, x: 220, y: 185 },
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 460, y: 185 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 700, y: 185 }
    ];
    const sampleConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const canvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ offeredRps: 1500, netIncomingRps: 1500, nodeStatus: {}, edgeTraffic: {} }}
        trafficProfile={{ read: 0.8, write: 0.2, static: 0, bot: 0 }}
        onSelectNode={() => {}}
        onMoveNode={() => {}}
        animationMode="full"
      />
    );
    expect(canvasHtml).toContain('data-traffic-canvas="true"');
    expect(canvasHtml).not.toContain('<animateMotion');

    // 2. Build 40-card heavy-traffic topology (~57 connected edges at 18,000 RPS with errors & retries)
    const denseNodes = Array.from({ length: 40 }, (_, i) => ({
      id: `n-${i}`,
      groupId: `n-${i}`,
      type: i < 4 ? 'LOAD_BALANCER' : i < 32 ? 'SERVER' : 'DATABASE',
      tier: 2,
      count: 1,
      x: 180 + (i % 8) * 230,
      y: 80 + Math.floor(i / 8) * 160
    }));
    const denseConns = [];
    const denseEdgeTraffic = {};
    for (let lb = 0; lb < 4; lb++) {
      for (let s = 4; s < 14; s++) {
        denseConns.push({ from: `n-${lb}`, to: `n-${s}` });
        denseEdgeTraffic[`n-${lb}->n-${s}`] = { rps: 4500, failedRps: 300, retryRps: 450, attemptMultiplier: 1.3 };
      }
    }
    for (let s = 4; s < 32; s++) {
      const dbIdx = 32 + (s % 8);
      denseConns.push({ from: `n-${s}`, to: `n-${dbIdx}` });
      denseEdgeTraffic[`n-${s}->n-${dbIdx}`] = { rps: 1800, failedRps: 120, retryRps: 200, attemptMultiplier: 1.4 };
    }

    const specs = buildRenderedEdgeSpecs({
      nodes: denseNodes,
      connections: denseConns,
      metrics: { netIncomingRps: 18000, edgeTraffic: denseEdgeTraffic, nodeStatus: {} }
    });

    const fullBudgets = allocateEdgeParticleBudgets(specs.allEdges, 'full', true);
    const fullParticles = fullBudgets.reduce((s, b) => s + b.particles.length, 0);
    expect(fullParticles).toBeGreaterThan(0);
    expect(fullParticles).toBeLessThanOrEqual(PARTICLE_CAP_BY_MODE.full);

    const calmBudgets = allocateEdgeParticleBudgets(specs.allEdges, 'calm', true);
    const calmParticles = calmBudgets.reduce((s, b) => s + b.particles.length, 0);
    expect(calmParticles).toBeGreaterThan(0);
    expect(calmParticles).toBeLessThanOrEqual(PARTICLE_CAP_BY_MODE.calm);

    const offBudgets = allocateEdgeParticleBudgets(specs.allEdges, 'off', true);
    expect(offBudgets).toHaveLength(0);

    // Measure 180 frames (3s worth of frames at 60fps) on mock 2D canvas context
    const noopCtx = {
      globalAlpha: 1,
      fillStyle: '#fff',
      save() {},
      restore() {},
      translate() {},
      scale() {},
      beginPath() {},
      arc() {},
      fill() {}
    };
    const t0 = performance.now();
    let totalDrawn = 0;
    for (let f = 0; f < 180; f++) {
      totalDrawn += renderParticleFrame(noopCtx, fullBudgets, f / 60, { x: 0, y: 0 }, 1);
    }
    const elapsedMs = performance.now() - t0;
    const msPerFrame = elapsedMs / 180;
    expect(totalDrawn).toBeGreaterThan(0);
    // 60fps requires < 16.67ms per frame; canvas math must complete well under 4ms/frame
    expect(msPerFrame).toBeLessThan(4);
  });

  it('provides SOUND_MAP empty hooks and emitUiEvent bus for all 6 required UI events, muted by default', () => {
    expect(Object.keys(SOUND_MAP).sort()).toEqual([...UI_EVENT_NAMES].sort());
    Object.values(SOUND_MAP).forEach(v => expect(v).toBe(''));
    expect(isSoundEnabled()).toBe(false);

    const received = [];
    const unsub = subscribeUiEvent(ev => received.push(ev));
    UI_EVENT_NAMES.forEach(name => emitUiEvent(name, { test: true }));
    unsub();

    expect(received.map(r => r.name)).toEqual(UI_EVENT_NAMES);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(isSoundEnabled()).toBe(false);
  });
});
