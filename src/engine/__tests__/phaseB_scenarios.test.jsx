import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { SCENARIOS } from '../../constants/scenarios';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { getComponentMeta } from '../../constants/architectureSymbols';
import { step, solveNetworkTopology } from '../simulation';
import { buildAutoConnections } from '../graph';
import {
  evaluateScenario,
  getScenarioStageView,
  normalizeScenarioDefinition,
  validateScenarioDefinition
} from '../scenarios';
import { simulateObservabilityWindow } from '../liveSession';
import { runSiegeEvaluation } from '../judge';
import { Header } from '../../components/layout/Header';
import { MISSIONS as INITIAL_MISSIONS } from '../../constants/levels';
import { WeaponTray } from '../../components/arsenal/WeaponTray';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';
import { MetricsPanel } from '../../components/observability/MetricsPanel';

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
  /\bmove the\b/i,
  /\bconnect\b/i,
  /rejected malformed non-sql client handshake/i,
  /\bnon-sql\b/i,
  /\bmalformed\b/i,
  /\bhandshake\b/i,
  /\bunused\b/i,
  /\bmisplaced\b/i
];

describe('Phase B: Data-Driven Build-From-Scratch Scenarios', () => {
  const launchDay = SCENARIOS.find(s => s.id === 'scenario-launch-day');

  it('auto-loads JSON scenarios from src/constants/scenarios and starts strictly with User -> Server -> DB', () => {
    expect(launchDay).toBeTruthy();
    expect(launchDay.mode).toBe('SANDBOX_SCENARIO');
    expect(launchDay.name).toBe('Launch Day: Small Shop');
    expect(launchDay.stages).toHaveLength(4);
    expect(launchDay.slos).toEqual({ availability: 0.98, p99Ms: 360 });
    expect(launchDay.initialNodes).toHaveLength(2);
    expect(launchDay.initialNodes.map(n => n.type)).toEqual(['SERVER', 'DATABASE']);
    expect(launchDay.initialConnections).toEqual([{ from: 'srv-1', to: 'db-1' }]);

    // Custom JSON scenario loads purely from data without code changes
    const customJson = normalizeScenarioDefinition({
      id: 'scenario-payments-custom',
      name: 'Payments Ledger',
      industryContext: 'Card settlement gateway',
      slos: { availability: 0.99, p99Ms: 250 },
      budget: 2500,
      allowedComponents: ['LOAD_BALANCER', 'SERVER', 'DATABASE'],
      stages: [
        { stage: 1, label: 'Stage 1: Calm', rps: 300, durationSec: 4, trafficProfile: { read: 0.5, write: 0.5, static: 0, bot: 0 }, events: [] }
      ]
    });
    expect(customJson.mode).toBe('SANDBOX_SCENARIO');
    expect(customJson.initialNodes.map(n => n.type)).toEqual(['SERVER', 'DATABASE']);
  });

  it('validates every JSON file in src/constants/scenarios/ and reports clear schema errors for invalid definitions', () => {
    const rawModules = import.meta.glob('../../constants/scenarios/*.json', { eager: true });
    const entries = Object.entries(rawModules);
    expect(entries.length).toBeGreaterThanOrEqual(1);

    entries.forEach(([filePath, mod]) => {
      const raw = mod?.default ?? mod;
      const check = validateScenarioDefinition(raw);
      expect(check.valid, `${filePath} errors: ${check.errors.join('; ')}`).toBe(true);
      expect(check.errors).toEqual([]);
      const normalized = normalizeScenarioDefinition(raw);
      expect(normalized).toBeTruthy();
      expect(normalized.id).toBe(raw.id);
    });

    // Supports JSON-only INCIDENT definitions through the same validator & normalizer
    const validIncidentRaw = {
      id: 'inc-cache-stampede',
      mode: 'INCIDENT',
      name: 'Cache Stampede',
      symptomTitle: 'DB CPU 100% every 5m',
      symptomOnly: 'Cache expiration causes simultaneous backend stampede.',
      targetRps: 2000,
      budget: 2500,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 },
      allowedComponents: ['LOAD_BALANCER', 'SERVER', 'CACHE', 'DATABASE'],
      faultSchedule: [{ startSec: 2, endSec: 5, dbSlowdownMs: 320 }],
      predictionQuestion: {
        prompt: 'What triggered DB saturation?',
        options: ['Key expiry stampede hit primary DB concurrently', 'DNS lookup failed'],
        correctIndex: 0
      }
    };
    const validIncidentCheck = validateScenarioDefinition(validIncidentRaw);
    expect(validIncidentCheck.valid).toBe(true);
    const normalizedIncident = normalizeScenarioDefinition(validIncidentRaw);
    expect(normalizedIncident.mode).toBe('INCIDENT');
    expect(normalizedIncident.initialNodes.length).toBe(6);
    expect(normalizedIncident.initialNodes.every(n => n.count === 1)).toBe(true);
    expect(new Set(normalizedIncident.initialNodes.map(n => n.groupId)).size).toBe(3);

    // Invalid schema returns actionable diagnostic messages
    const invalid = validateScenarioDefinition({
      id: 'bad-scenario',
      mode: 'SANDBOX_SCENARIO',
      name: 'Broken',
      industryContext: 'Test',
      budget: -50,
      allowedComponents: ['NOT_A_REAL_PART'],
      slos: { availability: 1.5, p99Ms: -10 },
      stages: [
        { stage: 1, label: 'Bad Mix', rps: 100, trafficProfile: { read: 0.5, write: 0.9, static: 0, bot: 0 } }
      ]
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.some(e => e.includes('budget'))).toBe(true);
    expect(invalid.errors.some(e => e.includes('NOT_A_REAL_PART'))).toBe(true);
    expect(invalid.errors.some(e => e.includes('slos'))).toBe(true);
    expect(invalid.errors.some(e => e.includes('trafficProfile'))).toBe(true);
    expect(() => normalizeScenarioDefinition({ id: 'bad' })).toThrow(/Invalid scenario definition/i);
  });

  it('starter User -> Server -> DB passes Stage 1 calm traffic cleanly and degrades at Stage 2 (10x growth) with actionable logs/metrics', async () => {
    const starterEval = await runSiegeEvaluation({
      mission: launchDay,
      nodes: launchDay.initialNodes,
      connections: launchDay.initialConnections,
      stepDelayMs: 0
    });

    expect(starterEval.isScenario).toBe(true);
    expect(starterEval.success).toBe(false);
    expect(starterEval.waveResults[0].passed).toBe(true); // Stage 1 passes
    expect(starterEval.waveResults[1].passed).toBe(false); // Stage 2 fails

    // Stage 2 observability window produces repeating symptom logs with zero spoilers
    const stage2View = getScenarioStageView(launchDay, 1);
    const obsStage2 = simulateObservabilityWindow({
      mission: stage2View,
      nodes: launchDay.initialNodes,
      connections: launchDay.initialConnections,
      ticks: 6,
      seed: 42
    });
    expect(obsStage2.logState.entries.length).toBeGreaterThan(0);
    expect(obsStage2.logState.entries.some(e => e.level === 'ERROR' || e.level === 'WARN')).toBe(true);
    obsStage2.logState.entries.forEach(entry => {
      const line = `${entry.formatted} ${entry.message}`;
      BANNED_LOG_PATTERNS.forEach(p => expect(line).not.toMatch(p));
    });
  });

  it('keeps errors repeating when components are misplaced or bypassed instead of being on the active path', () => {
    // Student adds a Cache & Load Balancer but leaves Cache off the read path (disconnected)
    // and leaves LB pointing straight to DB while Server stays solo.
    const misplacedNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 120, y: 120 },
      { id: 'srv-1', type: 'SERVER', tier: 1, count: 1, timeoutMs: 220, maxRetries: 2, backoffMode: 'NONE', x: 260, y: 185 },
      { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, x: 420, y: 90 },
      { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG', x: 580, y: 185 }
    ];
    const misplacedConns = [
      { from: 'srv-1', to: 'db-1' },
      { from: 'lb-1', to: 'db-1' }
    ];

    const evalRes = evaluateScenario({
      scenario: launchDay,
      nodes: misplacedNodes,
      connections: misplacedConns
    });
    expect(evalRes.success).toBe(false);
    expect(evalRes.waveResults[1].passed).toBe(false);

    const stage2Metrics = solveNetworkTopology({
      nodes: misplacedNodes,
      connections: misplacedConns,
      targetRps: launchDay.stages[1].rps,
      trafficProfile: launchDay.stages[1].trafficProfile
    });
    expect(stage2Metrics.nodeMetrics['cache-1'].rpsIn).toBe(0);
    expect(stage2Metrics.nodeMetrics['cache-1'].cacheHitRate).toBe(0);

    const obs = simulateObservabilityWindow({
      mission: getScenarioStageView(launchDay, 1),
      nodes: misplacedNodes,
      connections: misplacedConns,
      ticks: 8,
      seed: 42
    });
    expect(obs.logState.entries.some(e => e.level === 'ERROR')).toBe(true);
  });

  it('passes at least two distinct valid designs via SLO outcomes with different cost/consistency/complexity trade-offs', async () => {
    // Design A: Reverse Proxy + Server x2 + Cache (Tier 2) + Message Queue + Worker + SQL DB (Tier 2)
    const designANodes = [
      { id: 'rp-1', type: 'REVERSE_PROXY', tier: 1, count: 1, x: 140, y: 185 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 2,
        count: 2,
        timeoutMs: 650,
        maxRetries: 1,
        backoffMode: 'EXPONENTIAL',
        retryBudgetPct: 10,
        circuitBreaker: true,
        loadShedding: false,
        idempotencyKey: true,
        x: 340,
        y: 185
      },
      { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE', x: 520, y: 120 },
      { id: 'mq-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE', x: 520, y: 270 },
      { id: 'wrk-1', type: 'WORKER', tier: 1, count: 1, timeoutMs: 800, maxRetries: 1, backoffMode: 'EXPONENTIAL', x: 700, y: 270 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG', x: 880, y: 185 }
    ];
    const designAConns = [
      { from: 'rp-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'cache-1', to: 'db-1' },
      { from: 'srv-1', to: 'db-1' },
      { from: 'srv-1', to: 'mq-1' },
      { from: 'mq-1', to: 'wrk-1' },
      { from: 'wrk-1', to: 'db-1' }
    ];

    // Design B: Load Balancer + Server Tier 3 (x2 for high socket headroom without cache) + Sharded NoSQL DB
    const designBNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 140, y: 185 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 3,
        count: 2,
        timeoutMs: 700,
        maxRetries: 1,
        backoffMode: 'EXPONENTIAL',
        retryBudgetPct: 10,
        circuitBreaker: true,
        loadShedding: false,
        idempotencyKey: true,
        x: 340,
        y: 185
      },
      { id: 'shard-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG', x: 640, y: 185 }
    ];
    const designBConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'shard-1' }
    ];

    const reportA = await runSiegeEvaluation({
      mission: launchDay,
      nodes: designANodes,
      connections: designAConns,
      stepDelayMs: 0
    });
    const reportB = await runSiegeEvaluation({
      mission: launchDay,
      nodes: designBNodes,
      connections: designBConns,
      stepDelayMs: 0
    });

    expect(reportA.success).toBe(true);
    expect(reportA.stars).toBeGreaterThanOrEqual(2);
    expect(reportB.success).toBe(true);
    expect(reportB.stars).toBeGreaterThanOrEqual(2);

    // Distinct designs produce distinct cost, consistency, and complexity trade-offs
    expect(reportA.scenarioTradeoffs.cost.totalCost).not.toBe(reportB.scenarioTradeoffs.cost.totalCost);
    expect(reportA.scenarioTradeoffs.consistency.label).not.toBe(reportB.scenarioTradeoffs.consistency.label);
    expect(reportA.scenarioTradeoffs.complexity.services).not.toBe(reportB.scenarioTradeoffs.complexity.services);

    // Paid hints reduce star score by 1 per hint (floored at 1 star while passing)
    const reportWithHints = await runSiegeEvaluation({
      mission: launchDay,
      nodes: designANodes,
      connections: designAConns,
      stepDelayMs: 0,
      hintsUsed: 2
    });
    expect(reportWithHints.success).toBe(true);
    expect(reportWithHints.stars).toBe(Math.max(1, reportA.stars - 2));
  });

  it('provides industry palette names with "In production" lines and renders scenario track, stages, hints, and trade-offs UI', () => {
    Object.values(WEAPON_REGISTRY).forEach(w => {
      expect(typeof w.inProduction).toBe('string');
      expect(w.inProduction.length).toBeGreaterThan(10);
      expect(getComponentMeta(w.id).shortName).toBeTruthy();
    });

    const trayHtml = renderToStaticMarkup(
      <WeaponTray
        unlockedWeapons={launchDay.allowedWeapons}
        allowedWeapons={launchDay.allowedWeapons}
        onDeployWeapon={() => {}}
        currentCredits={440}
        currentPower={55}
        budget={launchDay.budget}
        maxPower={launchDay.maxPower}
      />
    );
    expect(trayHtml).toContain('In production:');
    expect(trayHtml).toContain('Load Balancer');
    expect(trayHtml).toContain('Reverse Proxy');
    expect(trayHtml).toContain('Background Worker');
    expect(trayHtml).toContain('Primary and Replica database');

    const canvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={launchDay}
        nodes={launchDay.initialNodes}
        connections={launchDay.initialConnections}
        selectedNodeId={null}
        onSelectNode={() => {}}
        metrics={solveNetworkTopology({
          nodes: launchDay.initialNodes,
          connections: launchDay.initialConnections,
          targetRps: launchDay.targetRps,
          trafficProfile: launchDay.trafficProfile
        })}
        trafficProfile={launchDay.trafficProfile}
        isSiegeRunning={false}
        onMoveNode={() => {}}
        onAddConnection={() => {}}
        onRemoveConnection={() => {}}
        onUpgradeTier={() => {}}
        onDowngradeTier={() => {}}
        onUpdateCount={() => {}}
        onDeleteNode={() => {}}
        scenarioStageIdx={1}
        onSelectScenarioStage={() => {}}
        scenarioRevealedHintsCount={1}
        onRevealScenarioHint={() => {}}
        defaultObjectiveOpen
      />
    );
    expect(canvasHtml).toContain('Build From Scratch');
    expect(canvasHtml).toContain('data-scenario-stages="true"');
    expect(canvasHtml).toContain('10x Morning Growth');

    const reportSample = evaluateScenario({
      scenario: launchDay,
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, timeoutMs: 700, maxRetries: 1, backoffMode: 'EXPONENTIAL', circuitBreaker: true },
        { id: 'db-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG' }
      ],
      connections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      hintsUsed: 1
    });

    const reportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={reportSample}
        mission={launchDay}
        onNextMission={() => {}}
        onRetry={() => {}}
        isLastMission={true}
      />
    );
    expect(reportHtml).toContain('data-scenario-report="true"');
    expect(reportHtml).toContain('data-tradeoffs="true"');
    expect(reportHtml).toContain('Teaching model (not a benchmark)');

    // Header renders BUILD badge & Scenario title cleanly alongside old missions
    const combinedMissions = [...INITIAL_MISSIONS, launchDay];
    const headerHtml = renderToStaticMarkup(
      <Header
        missions={combinedMissions}
        currentMission={combinedMissions.length - 1}
        onSelectMission={() => {}}
        bestStarsByMission={{}}
        metrics={{ totalCost: 440, totalPower: 55, latencyMs: 24, throughputRps: 450, targetRps: 450 }}
        userLevel={{ level: 1, title: 'Associate Architect' }}
        starsTotal={0}
        isSiegeRunning={false}
        onRunTest={() => {}}
      />
    );
    expect(headerHtml).toContain('Action');
    expect(headerHtml).toContain('Launch Day: Small Shop');
  });

  it('caps latency at the caller timeout layer instead of reporting 34,009ms on overloaded starters', () => {
    const stage2View = getScenarioStageView(launchDay, 1);
    const obsStage2 = simulateObservabilityWindow({
      mission: stage2View,
      nodes: launchDay.initialNodes,
      connections: launchDay.initialConnections,
      ticks: 6,
      seed: 42
    });
    expect(obsStage2.lastMetrics.latencyMs).toBeLessThanOrEqual(660);
    expect(obsStage2.lastMetrics.nodeMetrics['srv-1'].p99Ms).toBeLessThanOrEqual(660);
    expect(obsStage2.lastMetrics.nodeMetrics['db-1'].p99Ms).toBeLessThanOrEqual(2500);

    // With maxRetries=0 and timeoutMs=220, observed compute latency stays <= 220ms request timeout
    const noRetryStarter = launchDay.initialNodes.map(n =>
      n.id === 'srv-1' ? { ...n, maxRetries: 0, timeoutMs: 220 } : n
    );
    const noRetryObs = simulateObservabilityWindow({
      mission: stage2View,
      nodes: noRetryStarter,
      connections: launchDay.initialConnections,
      ticks: 4,
      seed: 42
    });
    expect(noRetryObs.lastMetrics.latencyMs).toBeLessThanOrEqual(220);
    expect(noRetryObs.lastMetrics.nodeMetrics['srv-1'].p99Ms).toBeLessThanOrEqual(220);
  });

  it('Stage 4 DB slowdown degrades topologies passing Stages 1-3 via timeouts/retries/pool% until retries are tuned (Design A & B pass with Chrome 500ms preset)', async () => {
    // Design A via UI Auto-Wire + exact TurretInspector 500ms preset vs starter 220ms retry config
    const baseDesignANodes = [
      { id: 'rp-1', type: 'REVERSE_PROXY', tier: 1, count: 1, x: 140, y: 185 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 2,
        count: 2,
        timeoutMs: 220,
        maxRetries: 2,
        backoffMode: 'NONE',
        retryBudgetPct: 0,
        circuitBreaker: false,
        loadShedding: false,
        idempotencyKey: true,
        x: 340,
        y: 185
      },
      { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE', x: 520, y: 120 },
      { id: 'mq-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE', x: 520, y: 270 },
      { id: 'wrk-1', type: 'WORKER', tier: 1, count: 1, x: 700, y: 270 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG', x: 880, y: 185 }
    ];
    const autoConnsA = buildAutoConnections(baseDesignANodes);

    const untunedEval = await runSiegeEvaluation({
      mission: launchDay,
      nodes: baseDesignANodes,
      connections: autoConnsA,
      stepDelayMs: 0
    });
    expect(untunedEval.waveResults[0].passed).toBe(true);
    expect(untunedEval.waveResults[1].passed).toBe(true);
    expect(untunedEval.waveResults[2].passed).toBe(true);
    expect(untunedEval.waveResults[3].passed).toBe(false);

    // Stage 4 preview emits 504 timeouts + retry multiplier + retry metrics without naming the fix
    const stage4View = getScenarioStageView(launchDay, 3);
    const stage4PreviewMetrics = solveNetworkTopology({
      nodes: baseDesignANodes,
      connections: autoConnsA,
      targetRps: stage4View.targetRps,
      trafficProfile: stage4View.trafficProfile,
      faults: stage4View.previewFaults
    });
    expect(stage4PreviewMetrics.timeoutRate).toBeGreaterThan(0.1);
    expect(stage4PreviewMetrics.attemptMultiplier).toBeGreaterThan(1.2);

    const stage4Obs = simulateObservabilityWindow({
      mission: stage4View,
      nodes: baseDesignANodes,
      connections: autoConnsA,
      ticks: 6,
      seed: 42
    });
    expect(stage4Obs.logState.entries.some(e => e.code === 'upstream_timeout_504')).toBe(true);
    expect(stage4Obs.logState.entries.some(e => e.code === 'retry_amplification')).toBe(true);
    stage4Obs.logState.entries.forEach(entry => {
      const line = `${entry.formatted} ${entry.message}`;
      BANNED_LOG_PATTERNS.forEach(p => expect(line).not.toMatch(p));
    });

    const retryMetricsHtml = renderToStaticMarkup(
      <MetricsPanel
        nodes={baseDesignANodes}
        metrics={stage4PreviewMetrics}
        nodeHistory={stage4Obs.nodeHistory}
        selectedNodeId="srv-1"
      />
    );
    expect(retryMetricsHtml).toContain('data-retry-metrics="true"');
    expect(retryMetricsHtml).toContain('504');
    expect(retryMetricsHtml).toContain('Retry');

    // Tuning with TurretInspector presets (500ms, 1x, Exponential, Circuit Breaker) passes Design A & Design B cleanly
    const tunedDesignANodes = baseDesignANodes.map(n =>
      n.id === 'srv-1'
        ? { ...n, timeoutMs: 500, maxRetries: 1, backoffMode: 'EXPONENTIAL', circuitBreaker: true }
        : n
    );
    const tunedDesignBNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 3,
        count: 2,
        timeoutMs: 500,
        maxRetries: 1,
        backoffMode: 'EXPONENTIAL',
        circuitBreaker: true,
        idempotencyKey: true
      },
      { id: 'shard-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG' }
    ];
    const autoConnsB = buildAutoConnections(tunedDesignBNodes);

    const passA = await runSiegeEvaluation({
      mission: launchDay,
      nodes: tunedDesignANodes,
      connections: autoConnsA,
      stepDelayMs: 0
    });
    const passB = await runSiegeEvaluation({
      mission: launchDay,
      nodes: tunedDesignBNodes,
      connections: autoConnsB,
      stepDelayMs: 0
    });
    expect(passA.success).toBe(true);
    expect(passA.waveResults.every(w => w.passed)).toBe(true);
    expect(passB.success).toBe(true);
    expect(passB.waveResults.every(w => w.passed)).toBe(true);

    // Untuned no-retry Design A (maxRetries: 0, timeoutMs: 2000) ALSO fails Stage 4 due to transient DB failures
    const noRetryDesignANodes = baseDesignANodes.map(n =>
      n.id === 'srv-1'
        ? { ...n, timeoutMs: 2000, maxRetries: 0, backoffMode: 'NONE', circuitBreaker: false }
        : n
    );
    const noRetryEvalA = await runSiegeEvaluation({
      mission: launchDay,
      nodes: noRetryDesignANodes,
      connections: autoConnsA,
      stepDelayMs: 0
    });
    expect(noRetryEvalA.success).toBe(false);
    expect(noRetryEvalA.waveResults[3].passed).toBe(false);

    // Check untuned Design B variants (both starter 220/2/NONE and bare Server with no retry config) fail Stage 4
    const bareDesignBNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1 },
      { id: 'srv-1', type: 'SERVER', tier: 3, count: 2 },
      { id: 'shard-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG' }
    ];
    const starterUntunedB = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1 },
      { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, timeoutMs: 220, maxRetries: 2, backoffMode: 'NONE' },
      { id: 'shard-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG' }
    ];
    const bareRes = await runSiegeEvaluation({ mission: launchDay, nodes: bareDesignBNodes, connections: autoConnsB, stepDelayMs: 0 });
    const starterRes = await runSiegeEvaluation({ mission: launchDay, nodes: starterUntunedB, connections: autoConnsB, stepDelayMs: 0 });
    expect(starterRes.success).toBe(false);
    expect(starterRes.waveResults[3].passed).toBe(false);
    expect(bareRes.success).toBe(false);
    expect(bareRes.waveResults[3].passed).toBe(false);
  });

  it('shows clear zero-traffic symptoms (0 req/s, Hit 0%) in per-node Metrics for dangling Cache after DB without spoiler words', () => {
    const danglingNodes = [
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 2 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' },
      { id: 'cache-1', type: 'CACHE', tier: 2, count: 1 }
    ];
    const danglingConns = [
      { from: 'srv-1', to: 'db-1' },
      { from: 'db-1', to: 'cache-1' }
    ];
    const obs = simulateObservabilityWindow({
      mission: getScenarioStageView(launchDay, 1),
      nodes: danglingNodes,
      connections: danglingConns,
      ticks: 4,
      seed: 42
    });
    expect(obs.lastMetrics.nodeMetrics['cache-1'].rpsIn).toBe(0);
    expect(obs.lastMetrics.nodeMetrics['cache-1'].cacheHitRate).toBe(0);

    const overviewHtml = renderToStaticMarkup(
      <MetricsPanel nodes={danglingNodes} metrics={obs.lastMetrics} nodeHistory={obs.nodeHistory} selectedNodeId={null} />
    );
    expect(overviewHtml).toContain('0 requests per second');
    expect(overviewHtml).toContain('Hit 0%');
    expect(overviewHtml).not.toMatch(/\b(unused|misplaced|dangling)\b/i);

    const cacheDetailHtml = renderToStaticMarkup(
      <MetricsPanel nodes={danglingNodes} metrics={obs.lastMetrics} nodeHistory={obs.nodeHistory} selectedNodeId="cache-1" />
    );
    expect(cacheDetailHtml).toContain('data-zero-traffic-metrics="true"');
    expect(cacheDetailHtml).toContain('Requests in: 0 requests per second');
    expect(cacheDetailHtml).toContain('Hit rate: 0%');
    expect(cacheDetailHtml).not.toMatch(/\b(unused|misplaced|dangling)\b/i);
  });
});
