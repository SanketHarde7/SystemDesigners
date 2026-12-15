import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SCENARIOS } from '../../constants/scenarios';
import {
  LEARN_CHAPTERS,
  getUnlockedComponentsForTrack,
  mergeLearnUnlocksAfterPass
} from '../../constants/curriculum';
import { validateScenarioDefinition, evaluateScenario, getScenarioStageView } from '../scenarios';
import { getNodeBoundingBox, getIngressBoundingBox, boxesOverlap } from '../layout';
import { collapseGroupedNodes } from '../groups';
import { solveNetworkTopology, step } from '../simulation';
import { simulateObservabilityWindow, stepLiveSession } from '../liveSession';
import { WeaponTray } from '../../components/arsenal/WeaponTray';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { TurretInspector } from '../../components/arsenal/TurretInspector';
import { MetricsPanel } from '../../components/observability/MetricsPanel';
import { Header } from '../../components/layout/Header';

const BANNED_LOG_PATTERNS = [
  /->/i,
  /\bwire(s|d|ing)?\b/i,
  /\bmisconfigured\b/i,
  /\bwrong\b/i,
  /\bshould add\b/i,
  /\brecommend(ed)?\b/i,
  /\bupgrade\b/i,
  /\bswitch to\b/i,
  /\badd a\b/i,
  /\bcut the\b/i,
  /\bmove the\b/i,
  /\bconnect\b/i,
  /\bbroken data path\b/i,
  /\breverse data flow\b/i,
  /\binvalid topology\b/i,
  /\bnon-sql\b/i,
  /\bnon-http\b/i,
  /\bmalformed\b/i,
  /\bhandshake\b/i,
  /\bunused\b/i,
  /\bmisplaced\b/i,
  /\bjittered\b/i,
  /\bstaggered expiry\b/i,
  /\bsingleflight\b/i,
  /\brefill lock\b/i
];

function assertCleanLogs(entries = []) {
  entries.forEach(entry => {
    const line = `${entry.formatted || ''} ${entry.message || ''}`;
    BANNED_LOG_PATTERNS.forEach(pattern => {
      expect(line).not.toMatch(pattern);
    });
  });
}

describe('Part 3: Cache chapter, working-set eviction model, and stampede protection', () => {
  it('marks Cache chapter available and unlocks MESSAGE_QUEUE monotonically on completion', () => {
    const cacheChapter = LEARN_CHAPTERS[1];
    expect(cacheChapter.id).toBe('cache');
    expect(cacheChapter.status).toBe('available');
    expect(cacheChapter.componentId).toBe('CACHE');
    expect(cacheChapter.unlockReward).toBe('MESSAGE_QUEUE');
    expect(cacheChapter.levelIds).toEqual([
      'learn-cache-1-basic',
      'learn-cache-2-twist',
      'learn-cache-3-trap'
    ]);

    const level1 = SCENARIOS.find(s => s.id === 'learn-cache-1-basic');
    const level3 = SCENARIOS.find(s => s.id === 'learn-cache-3-trap');
    expect(level1).toBeDefined();
    expect(level3).toBeDefined();

    const unlockedInCh2 = getUnlockedComponentsForTrack({
      track: 'LEARN',
      activeScenario: level1,
      learnedUnlocks: ['LOAD_BALANCER']
    });
    expect(unlockedInCh2).toEqual(
      expect.arrayContaining(['SERVER', 'DATABASE', 'LOAD_BALANCER', 'CACHE'])
    );
    expect(unlockedInCh2).not.toContain('MESSAGE_QUEUE');

    // All unlocked palette cards shown with zero hints
    const trayHtml = renderToStaticMarkup(
      <WeaponTray
        unlockedWeapons={unlockedInCh2}
        allowedWeapons={unlockedInCh2}
        onDeployWeapon={() => {}}
        onOpenTutorial={() => {}}
        currentCredits={984}
        currentPower={114}
        budget={level1.budget}
        maxPower={level1.maxPower}
      />
    );
    unlockedInCh2.forEach(id => expect(trayHtml).toContain(`data-weapon-card="${id}"`));
    expect(trayHtml).not.toMatch(/recommended|hint|use this/i);

    // Passing Level 3 unlocks MESSAGE_QUEUE while retaining all earlier unlocks
    const afterCh2 = mergeLearnUnlocksAfterPass(unlockedInCh2, level3);
    expect(afterCh2).toEqual(
      expect.arrayContaining(['SERVER', 'DATABASE', 'LOAD_BALANCER', 'CACHE', 'MESSAGE_QUEUE'])
    );

    const headerHtml = renderToStaticMarkup(
      <Header
        missions={SCENARIOS}
        currentMission={SCENARIOS.findIndex(s => s.id === 'learn-cache-1-basic')}
        onSelectMission={() => {}}
        metrics={{ totalCost: 984, totalPower: 114, latencyMs: 40, errorRate: 0 }}
        starsTotal={3}
        noAutoConnect
      />
    );
    expect(headerHtml).toContain('Level 1');
    expect(headerHtml).not.toContain('data-wire-btn="true"');
  });

  it('validates all 3 Cache levels with neutral names, objective only, and no spoilers', () => {
    const ch = LEARN_CHAPTERS[1];
    ch.levelIds.forEach((id, idx) => {
      const s = SCENARIOS.find(item => item.id === id);
      expect(s).toBeDefined();
      const validation = validateScenarioDefinition(s);
      expect(validation.valid).toBe(true);
      expect(s.track).toBe('LEARN');
      expect(s.noAutoConnect).toBe(true);
      expect(s.title).toBe(`Level ${idx + 1}`);
      expect(s.story).toBeUndefined();
      expect(s.objective).toBeTruthy();
      expect(s.objective).not.toMatch(/cache|hit|evict|stampede|jitter|singleflight|lock|skew|trap/i);

      const canvasHtml = renderToStaticMarkup(
        <CanvasGrid
          mission={s}
          nodes={s.initialNodes}
          connections={s.initialConnections}
          metrics={{ errorRate: 0, nodeStatus: {} }}
          onSelectNode={() => {}}
          onMoveNode={() => {}}
          defaultObjectiveOpen
        />
      );
      expect(canvasHtml).toContain(`Learn · Chapter 2 · Level ${idx + 1}`);
    });
  });

  it('models working-set size vs cache RAM eviction degradation and stampede protection in the engine', () => {
    const nodesSmallCache = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1 },
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 3, stateful: false },
      {
        id: 'cache-1',
        type: 'CACHE',
        tier: 1,
        count: 1,
        evictionPolicy: 'LRU',
        cacheStrategy: 'CACHE_ASIDE',
        stampedeProtection: 'NONE'
      },
      { id: 'db-1', type: 'DATABASE', tier: 1, count: 1 }
    ];
    const conns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'srv-1', to: 'db-1' }
    ];

    // Working set fits 3.2 GB T1 cache cleanly -> ~65% hit rate, 0 evictions
    const fitsRes = solveNetworkTopology({
      nodes: nodesSmallCache,
      connections: conns,
      targetRps: 3000,
      workingSetGb: 3,
      trafficProfile: { read: 0.9, write: 0.1, static: 0, bot: 0 }
    });
    expect(fitsRes.cacheHitRate).toBeCloseTo(0.65, 2);
    expect(fitsRes.nodeMetrics['cache-1'].cacheEvictionsRps).toBe(0);

    // Working set exceeds 3.2 GB -> hit rate drops sharply & evictions climb
    const thrashRes = solveNetworkTopology({
      nodes: nodesSmallCache,
      connections: conns,
      targetRps: 4500,
      workingSetGb: 10,
      trafficProfile: { read: 0.92, write: 0.08, static: 0, bot: 0 }
    });
    expect(thrashRes.cacheHitRate).toBeLessThan(0.35);
    expect(thrashRes.nodeMetrics['cache-1'].cacheEvictionsRps).toBeGreaterThan(500);

    // Stampede on Tier-2 cache drops hit rate sharply and logs cache_miss_spike cleanly; protection fixes it
    const t2Nodes = nodesSmallCache.map(n =>
      n.id === 'cache-1' ? { ...n, tier: 2 } : n
    );
    const stampedeObs = simulateObservabilityWindow({
      mission: {
        targetRps: 4200,
        workingSetGb: 12,
        trafficProfile: { read: 0.92, write: 0.08, static: 0, bot: 0 },
        faultSchedule: [{ startSec: 0, endSec: 10, cacheStampede: true, stampedeSpikeMult: 1.38 }]
      },
      nodes: t2Nodes,
      connections: conns,
      ticks: 4,
      seed: 11
    });
    expect(stampedeObs.lastMetrics.cacheHitRate).toBeLessThan(0.2);
    expect(stampedeObs.lastMetrics.readsToDatabase).toBeGreaterThan(4000);
    expect(stampedeObs.logState.entries.some(l => l.code === 'cache_miss_spike')).toBe(true);
    assertCleanLogs(stampedeObs.logState.entries);

    // Enabling JITTER_TTL stops the stampede & stops emitting error lines
    let sess = stampedeObs.session;
    const prevCount = sess.logState.entries.length;
    const fixedNodes = t2Nodes.map(n =>
      n.id === 'cache-1' ? { ...n, stampedeProtection: 'JITTER_TTL' } : n
    );
    for (let i = 0; i < 4; i++) {
      sess = stepLiveSession(
        sess,
        {
          mission: {
            targetRps: 4200,
            workingSetGb: 12,
            trafficProfile: { read: 0.92, write: 0.08, static: 0, bot: 0 },
            faultSchedule: [{ startSec: 0, endSec: 20, cacheStampede: true, stampedeSpikeMult: 1.38 }]
          },
          nodes: fixedNodes,
          connections: conns
        },
        1
      ).session;
    }
    const postFixLogs = sess.logState.entries.slice(prevCount);
    expect(postFixLogs.some(l => l.code === 'cache_miss_spike')).toBe(false);
    expect(sess.lastMetrics.cacheHitRate).toBeGreaterThan(0.7);
    assertCleanLogs(postFixLogs);
  });

  it('Cache Level 1 (Basic): fails uncached starter & off-path cache, and passes with >= 2 distinct designs', () => {
    const level1 = SCENARIOS.find(s => s.id === 'learn-cache-1-basic');

    // Starter overloads DB reads
    const starter = evaluateScenario({
      scenario: level1,
      nodes: level1.initialNodes,
      connections: level1.initialConnections
    });
    expect(starter.success).toBe(false);
    expect(starter.waveResults[1].dbLoad).toBeGreaterThan(1.5);

    // Badly placed cache behind DB gives 0% hit rate and fails
    const offPathNodes = [
      ...level1.initialNodes,
      { id: 'cache-1', groupId: 'cache-1', type: 'CACHE', tier: 1, count: 1 }
    ];
    const offPathConns = [
      ...level1.initialConnections,
      { from: 'db-1', to: 'cache-1' }
    ];
    const offPath = evaluateScenario({
      scenario: level1,
      nodes: offPathNodes,
      connections: offPathConns
    });
    expect(offPath.success).toBe(false);

    const srvIds = level1.initialNodes.filter(n => n.type === 'SERVER').map(n => n.id);

    // Design A: Add Cache T1 on read path (Cache-Aside) wired from every app server
    const designAConns = [
      ...level1.initialConnections,
      ...srvIds.map(sid => ({ from: sid, to: 'cache-1' }))
    ];
    const passA = evaluateScenario({
      scenario: level1,
      nodes: offPathNodes,
      connections: designAConns
    });
    expect(passA.success).toBe(true);
    expect(passA.budgetFailed).toBe(false);

    // Design B: Wire Cache inline (Server -> Cache -> DB) handling reads + pass-through writes
    const designBConns = [
      ...srvIds.map(sid => ({ from: 'lb-1', to: sid })),
      ...srvIds.map(sid => ({ from: sid, to: 'cache-1' })),
      { from: 'cache-1', to: 'db-1' }
    ];
    const passB = evaluateScenario({
      scenario: level1,
      nodes: offPathNodes,
      connections: designBConns
    });
    expect(passB.success).toBe(true);

    // Design C: Scale SQL DB to Tier 2 (SLO outcome passes without hardcoding cache requirement)
    const dbUpgradedNodes = level1.initialNodes.map(n =>
      n.id === 'db-1' ? { ...n, tier: 2 } : n
    );
    const passC = evaluateScenario({
      scenario: level1,
      nodes: dbUpgradedNodes,
      connections: level1.initialConnections
    });
    expect(passC.success).toBe(true);
  });

  it('Cache Level 2 (Twist): fails small thrashing cache with eviction metrics/logs, and passes with >= 2 designs', () => {
    const level2 = SCENARIOS.find(s => s.id === 'learn-cache-2-twist');

    const starter = evaluateScenario({
      scenario: level2,
      nodes: level2.initialNodes,
      connections: level2.initialConnections
    });
    expect(starter.success).toBe(false);

    // Stage 2 observability reveals high evictions + low hit rate cleanly with zero fix spoilers
    const obsStage2 = simulateObservabilityWindow({
      mission: getScenarioStageView(level2, 1),
      nodes: level2.initialNodes,
      connections: level2.initialConnections,
      ticks: 4,
      seed: 42
    });
    const cacheMetrics = obsStage2.lastMetrics.nodeMetrics['cache-1'];
    expect(cacheMetrics.cacheHitRate).toBeLessThan(0.35);
    expect(cacheMetrics.cacheEvictionsRps).toBeGreaterThan(500);
    expect(obsStage2.logState.entries.some(l => l.code === 'cache_evictions_high')).toBe(true);
    assertCleanLogs(obsStage2.logState.entries);

    // Design A: Upgrade Cache to Tier 2 (26 GB RAM fits 10 GB working set)
    const tierUpNodes = level2.initialNodes.map(n =>
      n.id === 'cache-1' ? { ...n, tier: 2 } : n
    );
    const passA = evaluateScenario({
      scenario: level2,
      nodes: tierUpNodes,
      connections: level2.initialConnections
    });
    expect(passA.success).toBe(true);
    expect(passA.budgetFailed).toBe(false);

    // Design B: Scale Out T1 Cache to 3 cards (9.6 GB aggregate RAM + group cards)
    const scaledCacheNodes = [
      ...level2.initialNodes,
      { ...level2.initialNodes.find(n => n.id === 'cache-1'), id: 'cache-1__c2', y: 170 },
      { ...level2.initialNodes.find(n => n.id === 'cache-1'), id: 'cache-1__c3', y: 245 }
    ];
    const scaledCacheConns = [
      ...level2.initialConnections,
      { from: 'srv-1', to: 'cache-1__c2' },
      { from: 'srv-1', to: 'cache-1__c3' }
    ];
    const passB = evaluateScenario({
      scenario: level2,
      nodes: scaledCacheNodes,
      connections: scaledCacheConns
    });
    expect(passB.success).toBe(true);
    expect(passB.budgetFailed).toBe(false);

    // Design C: Upgrade Database to Tier 2 (absorbs remaining cache misses)
    const dbUpNodes = level2.initialNodes.map(n =>
      n.id === 'db-1' ? { ...n, tier: 2 } : n
    );
    const passC = evaluateScenario({
      scenario: level2,
      nodes: dbUpNodes,
      connections: level2.initialConnections
    });
    expect(passC.success).toBe(true);
  });

  it('Cache Level 3 (Trap): fails synchronized key expiry stampede and passes with >= 2 distinct designs', () => {
    const level3 = SCENARIOS.find(s => s.id === 'learn-cache-3-trap');

    const starter = evaluateScenario({
      scenario: level3,
      nodes: level3.initialNodes,
      connections: level3.initialConnections
    });
    expect(starter.success).toBe(false);

    // Stage 2 telemetry emits cache_miss_spike & slow DB queries with zero spoiler words
    const obsStage2 = simulateObservabilityWindow({
      mission: getScenarioStageView(level3, 1),
      nodes: level3.initialNodes,
      connections: level3.initialConnections,
      ticks: 4,
      seed: 42
    });
    expect(obsStage2.logState.entries.some(l => l.code === 'cache_miss_spike')).toBe(true);
    expect(obsStage2.logState.entries.some(l => l.code === 'db_slow_query_saturated')).toBe(true);
    assertCleanLogs(obsStage2.logState.entries);

    // Design A: Staggered Expiry (JITTER_TTL)
    const jitterNodes = level3.initialNodes.map(n =>
      n.id === 'cache-1' ? { ...n, stampedeProtection: 'JITTER_TTL' } : n
    );
    const passA = evaluateScenario({
      scenario: level3,
      nodes: jitterNodes,
      connections: level3.initialConnections
    });
    expect(passA.success).toBe(true);
    expect(passA.budgetFailed).toBe(false);

    // Design B: Single-Flight Refill Lock (SINGLEFLIGHT)
    const lockNodes = level3.initialNodes.map(n =>
      n.id === 'cache-1' ? { ...n, stampedeProtection: 'SINGLEFLIGHT' } : n
    );
    const passB = evaluateScenario({
      scenario: level3,
      nodes: lockNodes,
      connections: level3.initialConnections
    });
    expect(passB.success).toBe(true);
    expect(passB.budgetFailed).toBe(false);

    // Design C: Upgrade Database to Tier 2 to absorb expiry burst misses
    const dbScaledNodes = level3.initialNodes.map(n =>
      n.id === 'db-1' ? { ...n, tier: 2 } : n
    );
    const passC = evaluateScenario({
      scenario: level3,
      nodes: dbScaledNodes,
      connections: level3.initialConnections
    });
    expect(passC.success).toBe(true);
    expect(passC.budgetFailed).toBe(false);
  });

  it('surfaces RAM size, hit rate, eviction rate, and Expiry & Refill Guard cleanly in Cache UI panels', () => {
    const cacheNode = {
      id: 'cache-1',
      groupId: 'cache-1',
      type: 'CACHE',
      tier: 1,
      count: 1,
      evictionPolicy: 'LRU',
      cacheStrategy: 'CACHE_ASIDE',
      stampedeProtection: 'NONE',
      x: 500,
      y: 120
    };

    const cardHtml = renderToStaticMarkup(
      <TurretNode
        node={cacheNode}
        nodes={[cacheNode]}
        zoom={1.25}
        status={{
          isUnconnected: false,
          hasWire: true,
          loadRatio: 0.4,
          cacheHitRate: 0.24,
          cacheEvictionsRps: 2100
        }}
        onSelect={() => {}}
        onDoubleClick={() => {}}
        onDragStart={() => {}}
      />
    );
    expect(cardHtml).toContain('3.2 gigabytes');
    expect(cardHtml).toContain('24% hit rate');
    expect(cardHtml).toContain('evicting');

    const inspectorHtml = renderToStaticMarkup(
      <TurretInspector
        selectedNode={cacheNode}
        nodes={[cacheNode]}
        onClose={() => {}}
        budget={2300}
        currentCost={984}
        maxPower={250}
        currentPower={114}
      />
    );
    expect(inspectorHtml).toContain('3.2 gigabytes RAM');

    const metricsHtml = renderToStaticMarkup(
      <MetricsPanel
        nodes={[cacheNode]}
        metrics={{
          nodeMetrics: {
            'cache-1': {
              nodeId: 'cache-1',
              service: 'cache-1',
              nodeType: 'CACHE',
              rpsIn: 4200,
              rpsOut: 4200,
              errorRate: 0,
              p50Ms: 12,
              p95Ms: 28,
              p99Ms: 42,
              cpuPct: 35,
              poolPct: 0,
              queueDepth: 0,
              cacheHitRate: 0.24,
              cacheEvictionsRps: 2100,
              saturationPct: 35
            }
          }
        }}
        nodeHistory={{}}
        selectedNodeId="cache-1"
      />
    );
    expect(metricsHtml).toContain('2,100 evictions per second');
    expect(metricsHtml).toContain('Evictions 2,100/s');
  });

  it('guarantees zero overlapping starter cards in all 3 Cache levels and preserves stampedeProtection in group adapter', () => {
    ['learn-cache-1-basic', 'learn-cache-2-twist', 'learn-cache-3-trap'].forEach(id => {
      const scenario = SCENARIOS.find(s => s.id === id);
      const boxes = [
        getIngressBoundingBox({ x: 16, y: 185 }),
        ...scenario.initialNodes.map(n => getNodeBoundingBox(n))
      ];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(boxesOverlap(boxes[i], boxes[j], 0, 0)).toBe(false);
        }
      }
    });

    const mixedCacheNodes = [
      { id: 'c1', groupId: 'c1', type: 'CACHE', tier: 2, stampedeProtection: 'NONE' },
      { id: 'c2', groupId: 'c1', type: 'CACHE', tier: 2, stampedeProtection: 'JITTER_TTL' }
    ];
    const collapsed = collapseGroupedNodes(mixedCacheNodes, [
      { from: 'srv-1', to: 'c1' },
      { from: 'srv-1', to: 'c2' }
    ]);
    expect(collapsed.logicalNodes).toHaveLength(2);
  });
});
