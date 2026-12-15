import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { Header } from '../../components/layout/Header';
import { ComponentPaletteRail } from '../../components/arsenal/ComponentPaletteRail';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { SelectionSidePanel } from '../../components/inspector/SelectionSidePanel';
import { BottomDock } from '../../components/analytics/BottomDock';
import { TurretInspector } from '../../components/arsenal/TurretInspector';
import { MetricsPanel } from '../../components/observability/MetricsPanel';
import { AnalyticsPanel } from '../../components/analytics/AnalyticsPanel';
import { ProblemBriefModal } from '../../components/modals/ProblemBriefModal';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';
import { MISSIONS } from '../../constants/levels';
import { SCENARIOS } from '../../constants/scenarios';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import {
  findBannedShortNames,
  UI_HEADER_STRINGS,
  UI_PALETTE_STRINGS,
  UI_PANEL_STRINGS,
  UI_DOCK_STRINGS,
  UI_BEHAVIOR_STRINGS
} from '../../constants/uiStrings';
import { createEngineLogSource } from '../../engine/observability';

function extractVisibleText(html = '') {
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('Redesign Part 2: Plain-word naming, paired terms & 1-sentence tooltips', () => {
  it('bans cryptic short names and abbreviations across all rendered UI surfaces', () => {
    const scenario = SCENARIOS[0];
    const nodes = [
      { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 240, y: 185 },
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 480, y: 185 },
      { id: 'cache-1', groupId: 'cache-1', type: 'CACHE', tier: 1, count: 1, x: 480, y: 340 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 720, y: 185 }
    ];
    const metrics = {
      totalCost: 600,
      totalPower: 80,
      latencyMs: 32,
      errorRate: 0,
      goodput: 800,
      successRate: 1,
      attemptMultiplier: 1,
      totalAttemptsRps: 800,
      nodeStatus: {
        'srv-1': { loadRatio: 0.4, hasWire: true },
        'cache-1': { loadRatio: 0.2, hasWire: true, cacheHitRate: 0.8 },
        'db-1': { loadRatio: 0.35, hasWire: true }
      },
      nodeMetrics: {
        'srv-1': { nodeId: 'srv-1', nodeType: 'SERVER', service: 'app-server', rpsIn: 800, rpsOut: 800, errorRate: 0, p50Ms: 12, p95Ms: 24, p99Ms: 32, cpuPct: 40, poolPct: 18 },
        'cache-1': { nodeId: 'cache-1', nodeType: 'CACHE', service: 'redis-cache', rpsIn: 0, rpsOut: 0, errorRate: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, cpuPct: 0, cacheHitRate: 0 }
      }
    };
    const logSource = createEngineLogSource();

    const views = [
      renderToStaticMarkup(<Header missions={MISSIONS} currentMission={0} metrics={metrics} starsTotal={2} defaultMoreOpen />),
      renderToStaticMarkup(<ComponentPaletteRail unlockedWeapons={Object.keys(WEAPON_REGISTRY)} onDeployWeapon={() => {}} budget={5000} currentCredits={400} defaultExpandedAll />),
      renderToStaticMarkup(<CanvasGrid mission={scenario} nodes={nodes} connections={[]} metrics={metrics} trafficProfile={scenario.trafficProfile} defaultObjectiveOpen />),
      renderToStaticMarkup(<SelectionSidePanel selectedNode={nodes[1]} nodes={nodes} metrics={metrics} logSource={logSource} budget={5000} currentCost={400} activeTab="behavior" />),
      renderToStaticMarkup(<SelectionSidePanel selectedNode={nodes[2]} nodes={nodes} metrics={metrics} logSource={logSource} budget={5000} currentCost={400} activeTab="behavior" />),
      renderToStaticMarkup(<SelectionSidePanel selectedEdge={{ from: 'srv-1', to: 'db-1', telemetry: { rps: 400, latencyMs: 12, errorRate: 0 } }} nodes={nodes} metrics={metrics} logSource={logSource} budget={5000} currentCost={400} activeTab="overview" />),
      renderToStaticMarkup(<BottomDock liveSession={{ isRunning: false, simTimeSec: 5, history: [] }} mission={scenario} metrics={metrics} expanded activeTab="charts" />),
      renderToStaticMarkup(<BottomDock liveSession={{ isRunning: false, simTimeSec: 5, history: [] }} mission={scenario} metrics={metrics} expanded activeTab="replay" testReplay={{ totalSeconds: 10, snapshots: [{ second: 1, stageLabel: 'Stage 1', offeredRps: 450, metrics }] }} />),
      renderToStaticMarkup(<MetricsPanel nodes={nodes} metrics={metrics} selectedNodeId="srv-1" />),
      renderToStaticMarkup(<AnalyticsPanel mission={scenario} nodes={nodes} connections={[]} metrics={metrics} />),
      renderToStaticMarkup(<TurretInspector selectedNode={nodes[1]} nodes={nodes} budget={5000} currentCost={400} initialTab="rules" />),
      renderToStaticMarkup(<ProblemBriefModal mission={scenario} nodes={nodes} metrics={metrics} onClose={() => {}} />),
      renderToStaticMarkup(<SiegeReportModal report={{ success: true, grade: 'A', stars: 3, avgLatency: 28, waveResults: [{ wave: 1, testRps: 500, passed: true, latencyMs: 28, serverLoad: 0.4, dbLoad: 0.3 }], diagnostics: [] }} mission={scenario} />)
    ];

    views.forEach((html, idx) => {
      const visible = extractVisibleText(html);
      const banned = findBannedShortNames(visible);
      expect(banned, `View index ${idx} contained banned short names: ${banned.join(', ')}`).toEqual([]);
    });
  });

  it('pairs plain words with bracketed industry terms and supplies 1-sentence non-hinting tooltips for metrics/buttons/settings', () => {
    const scenario = SCENARIOS[0];
    const dockHtml = renderToStaticMarkup(
      <BottomDock
        liveSession={{ isRunning: false, simTimeSec: 0, history: [] }}
        mission={scenario}
        metrics={{ goodput: 500, latencyMs: 25 }}
        expanded
        activeTab="charts"
      />
    );
    expect(dockHtml).toContain('Requests per second (RPS)');
    expect(dockHtml).toContain('Slowest 1% of requests (p99 latency)');

    const headerHtml = renderToStaticMarkup(
      <Header
        missions={SCENARIOS}
        currentMission={0}
        metrics={{ totalCost: 400, totalPower: 50, latencyMs: 24, errorRate: 0 }}
        defaultMoreOpen
      />
    );
    expect(headerHtml).toContain('megawatts (MW)');
    expect(headerHtml).toContain('Service Goal Met');

    const tooltipGroups = [
      UI_HEADER_STRINGS.missionSwitchTooltip,
      UI_HEADER_STRINGS.budgetPowerTooltip,
      UI_HEADER_STRINGS.serviceGoalTooltip,
      UI_HEADER_STRINGS.testDesign.tooltip,
      UI_HEADER_STRINGS.animationSetting.tooltip,
      UI_HEADER_STRINGS.soundSetting.tooltip,
      UI_PALETTE_STRINGS.collapseButtonTooltip,
      ...Object.values(UI_PALETTE_STRINGS.categories).map(c => c.tooltip),
      ...Object.values(UI_PANEL_STRINGS.tabs).map(t => t.tooltip),
      ...Object.values(UI_DOCK_STRINGS.tabs).map(t => t.tooltip),
      UI_BEHAVIOR_STRINGS.requestTimeoutTooltip,
      UI_BEHAVIOR_STRINGS.circuitBreakerTooltip
    ];

    tooltipGroups.forEach(tip => {
      expect(typeof tip).toBe('string');
      expect(tip.length).toBeGreaterThan(15);
      expect(tip.endsWith('.')).toBe(true);
      expect(tip).not.toMatch(/should add|you must add|hint:|try adding/i);
    });
  });
});
