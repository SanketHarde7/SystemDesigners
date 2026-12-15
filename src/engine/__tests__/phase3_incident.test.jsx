import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { MISSIONS, shufflePredictionOrder } from '../../constants/levels';
import { step } from '../simulation';
import { inheritServiceRetryConfig, createInitialRetryState } from '../retries';
import { runSiegeEvaluation, simulateIncidentTimeline } from '../judge';
import { simulateObservabilityWindow } from '../liveSession';
import {
  boxesOverlap,
  findNonOverlappingPosition,
  computeTidyPositions,
  getNodeBoundingBox,
  getIngressBoundingBox,
} from '../layout';
import IncidentConsoleModal from '../../components/modals/IncidentConsoleModal';
import PredictionCardModal from '../../components/modals/PredictionCardModal';
import App from '../../App';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { Header } from '../../components/layout/Header';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { LiveTimelineBar } from '../../components/analytics/LiveTimelineBar';
import { AnalyticsPanel } from '../../components/analytics/AnalyticsPanel';
import { LeaderboardModal } from '../../components/modals/LeaderboardModal';
import { createEmptyDatabase } from '../../../server/leaderboard';

function cloneNodesWithServerPatch(mission, patch) {
  return mission.initialNodes.map((n) =>
    n.id === 'srv-1' ? { ...n, ...patch } : { ...n }
  );
}

describe('Phase 3 & Audit Fixes: Incidents, Pool Limits, Sync Scaling & Clean Logs/Leaderboard', () => {
  const incidentMission = MISSIONS.find((m) => m.mode === 'INCIDENT');

  it('Fix 3: incident uses engine-generated observability logs/metrics from faultSchedule without hand-written incidentLogs or leaked answers, and prediction options are plausible & shuffled', () => {
    expect(incidentMission).toBeDefined();
    expect(incidentMission.id).toBe(9);
    expect(incidentMission.guidance).toEqual([]);
    expect(incidentMission.maxActions).toBe(4);
    expect(incidentMission.hintCost).toBe(1);
    expect(incidentMission.incidentLogs).toBeUndefined();
    expect(incidentMission.progressiveHints.length).toBeGreaterThanOrEqual(2);
    expect(incidentMission.predictionQuestion.options.length).toBe(3);

    const upfrontText = `${incidentMission.symptomTitle} ${incidentMission.symptomOnly} ${incidentMission.objective}`.toLowerCase();
    expect(upfrontText).not.toContain('retry storm');
    expect(upfrontText).not.toContain('circuit breaker');
    expect(upfrontText).not.toContain('load shedding');

    const engineObs = simulateObservabilityWindow({
      mission: incidentMission,
      nodes: incidentMission.initialNodes,
      connections: incidentMission.initialConnections,
      ticks: 10,
      seed: 42
    });
    expect(engineObs.logState.entries.length).toBeGreaterThanOrEqual(4);
    expect(engineObs.logState.entries.some((l) => l.code === 'upstream_timeout_504')).toBe(true);
    expect(engineObs.logState.entries.some((l) => l.code === 'retry_amplification' && l.fields?.attempts_rps === 8000)).toBe(true);
    expect(engineObs.logState.entries.some((l) => l.code === 'connection_pool_exhausted')).toBe(true);
    expect(engineObs.logState.entries.some((l) => l.code === 'db_slow_query_saturated')).toBe(true);

    const logsText = engineObs.logState.entries.map((l) => `${l.formatted} ${l.message}`).join(' ').toLowerCase();
    expect(logsText).not.toContain('retrying');
    expect(logsText).not.toContain('maxretries');
    expect(logsText).not.toContain('backoff');
    expect(logsText).not.toContain('circuit breaker');
    expect(logsText).toContain('8000');

    incidentMission.predictionQuestion.options.forEach((opt) => {
      expect(opt.length).toBeGreaterThanOrEqual(110);
      expect(opt.toLowerCase()).not.toContain('circuit breaker');
      expect(opt.toLowerCase()).not.toContain('retry budget');
      expect(opt.toLowerCase()).not.toContain('backoff');
    });

    const seqA = [0.9, 0.1];
    let iA = 0;
    const orderA = shufflePredictionOrder(3, () => seqA[iA++ % seqA.length]);
    const seqB = [0.1, 0.9];
    let iB = 0;
    const orderB = shufflePredictionOrder(3, () => seqB[iB++ % seqB.length]);
    expect(orderA).toHaveLength(3);
    expect(new Set(orderA).size).toBe(3);
    expect(orderA).not.toEqual(orderB);
  });

  it('initial incident topology passes baseline but remains stuck in overload during Wave 3', async () => {
    const report = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: incidentMission.initialNodes,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });

    expect(report.success).toBe(false);
    expect(report.waveResults).toHaveLength(3);
    expect(report.waveResults[0].passed).toBe(true);
    expect(report.waveResults[2].name).toBe('Steady Recovery');
    expect(report.waveResults[2].passed).toBe(false);
    expect(report.waveResults[2].endDbLoad).toBeGreaterThan(1.5);
    expect(report.waveResults[2].endGoodput).toBe(0);
  });

  it('adding more App Servers alone does NOT resolve the incident', async () => {
    const scaledServers = cloneNodesWithServerPatch(incidentMission, { count: 8 });
    const report = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: scaledServers,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });

    expect(report.success).toBe(false);
    expect(report.waveResults[2].passed).toBe(false);
    expect(report.waveResults[2].endDbLoad).toBeGreaterThan(1.5);
    expect(report.waveResults[2].endGoodput).toBe(0);
  });

  it('Fix 1a: long timeout (2000ms) exhausts server connection pool (in-flight = rps * latency) and FAILS', async () => {
    const longTimeoutNodes = cloneNodesWithServerPatch(incidentMission, { timeoutMs: 2000 });
    const report = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: longTimeoutNodes,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });

    expect(report.success).toBe(false);
    expect(report.stars).toBe(0);
    expect(report.waveResults[1].poolExhausted).toBe(true);
    expect(report.waveResults[1].peakConnectionPoolLoad).toBeGreaterThan(1.05);
    expect(report.diagnostics.join(' ')).toContain('Server Connection Pool Exhausted');
  });

  it('Fix 1b: single-change fixes (maxRetries=0 or Circuit Breaker alone at 200ms) drop fault users and cannot earn 3 stars', async () => {
    const noRetryReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { maxRetries: 0 }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(noRetryReport.success).toBe(true);
    expect(noRetryReport.stars).toBe(1);
    expect(noRetryReport.waveResults[1].failedOrRejectedTotal).toBeGreaterThanOrEqual(5000);
    expect(noRetryReport.tradeoffs.some((t) => /Fault Impact/i.test(t))).toBe(true);

    const breakerOnlyReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(breakerOnlyReport.success).toBe(true);
    expect(breakerOnlyReport.stars).toBe(1);
    expect(breakerOnlyReport.rejectedByBreakerTotal).toBeGreaterThan(0);
    expect(breakerOnlyReport.tradeoffs.some((t) => /Circuit Breaker/i.test(t))).toBe(true);
  });

  it('Fix 1c: multi-step designs that protect DB, scale connection/cache headroom, and serve fault users earn 3 stars with visible costs and hint penalties', async () => {
    // Path 1: Scale Server connections (3x -> 4x) + 500ms timeout + Exp+Jitter backoff (3 actions, within $2400 budget)
    const balancedFix = cloneNodesWithServerPatch(incidentMission, {
      count: 4,
      timeoutMs: 500,
      backoffMode: 'EXPONENTIAL_JITTER',
    });
    const cleanA = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: balancedFix,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    const cleanB = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: balancedFix,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    expect(cleanA).toEqual(cleanB);
    expect(cleanA.success).toBe(true);
    expect(cleanA.stars).toBe(3);
    expect(cleanA.waveResults[1].avgSuccessRate).toBeGreaterThanOrEqual(0.85);
    expect(cleanA.waveResults[1].peakConnectionPoolLoad).toBeLessThanOrEqual(1.0);
    expect(cleanA.tradeoffs.some((t) => /Latency Cost/i.test(t))).toBe(true);

    // Path 2: Add Cache to reduce DB holds & connections + 500ms timeout + Retry Budget 20%
    const cacheFixNodes = [
      ...cloneNodesWithServerPatch(incidentMission, { timeoutMs: 500, retryBudgetPct: 0.2 }),
      { id: 'cache-1', type: 'CACHE', tier: 1, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE', x: 560, y: 310 },
    ];
    const cacheFixConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'cache-1', to: 'db-1' },
      { from: 'srv-1', to: 'db-1' },
    ];
    const cacheReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cacheFixNodes,
      connections: cacheFixConns,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    expect(cacheReport.success).toBe(true);
    expect(cacheReport.stars).toBe(3);
    expect(cacheReport.waveResults[1].avgSuccessRate).toBeGreaterThanOrEqual(0.85);

    // Path 3: Scale Server (4x) + 500ms timeout + Circuit Breaker
    const breakerHeadroomFix = cloneNodesWithServerPatch(incidentMission, {
      count: 4,
      timeoutMs: 500,
      circuitBreaker: true,
    });
    const breakerHeadroomReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: breakerHeadroomFix,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    expect(breakerHeadroomReport.success).toBe(true);
    expect(breakerHeadroomReport.stars).toBe(3);

    const hintedReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: balancedFix,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 2,
    });
    expect(hintedReport.stars).toBe(1);
    expect(hintedReport.hintsUsed).toBe(2);
  });

  it('Fix 1d: newly deployed Server inherits existing service retry settings even after deleting initial Server', () => {
    // With srv-1 deleted, fallbackNodes still preserves the service retry configuration
    const inheritedAfterDelete = inheritServiceRetryConfig([], incidentMission.initialNodes, 'SERVER');
    expect(inheritedAfterDelete.timeoutMs).toBe(200);
    expect(inheritedAfterDelete.maxRetries).toBe(3);
    expect(inheritedAfterDelete.backoffMode).toBe('NONE');

    // Non-compute component does not receive server retry settings
    const inheritedCache = inheritServiceRetryConfig([], incidentMission.initialNodes, 'CACHE');
    expect(inheritedCache).toEqual({});
  });

  it('Fix 2: Canvas cards, wire labels, timeline chart, header, and analytics match real engine numbers with no text clamps', () => {
    // Drive 1 tick of 350ms DB slowdown on Incident 9 initial topology -> 4x attempts (8,000/s)
    const { metrics } = step(
      {
        queueDepths: {},
        droppedWrites: 0,
        replicationLagMs: 0,
        elapsedSec: 0,
        retryState: createInitialRetryState(),
      },
      {
        nodes: incidentMission.initialNodes,
        connections: incidentMission.initialConnections,
        targetRps: 2000,
        trafficProfile: incidentMission.trafficProfile,
        requiresStrongConsistency: true,
        faults: { dbSlowdownMs: 350 },
      },
      1
    );

    // 1. Edge flow & DB incomingRps reflect 8,000/s attempts and exact 267% DB saturation
    expect(metrics.totalAttemptsRps).toBe(8000);
    expect(metrics.edgeTraffic['srv-1->db-1'].rps).toBe(8000);
    expect(metrics.nodeStatus['db-1'].incomingRps).toBe(8000);
    expect(metrics.nodeStatus['db-1'].loadRatio).toBeGreaterThan(2.5);

    const dbCardHtml = renderToStaticMarkup(
      <TurretNode
        node={incidentMission.initialNodes[2]}
        isSelected={false}
        zoom={1.25}
        status={metrics.nodeStatus['db-1']}
      />
    );
    expect(dbCardHtml).toContain('Overload 267%');
    expect(dbCardHtml).toContain('data-db-tank="true"');
    expect(dbCardHtml).toContain('data-db-overflow="true"');

    const linesHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={metrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(linesHtml).toContain('8k/s db');

    // 2. Latency >= 999ms stays exact in Timeline chart & Header & Analytics (never clamped to 500ms or 'ERR' when connected)
    const liveSessionHighLat = {
      isRunning: false,
      speed: 1,
      simTimeSec: 4,
      spikeRemainingSec: 0,
      slowdownRemainingSec: 2,
      spikeMult: 1.0,
      lastMetrics: { ...metrics, latencyMs: 1180, hasBrokenPath: false },
      history: [
        {
          t: 4,
          rps: 2000,
          goodput: 0,
          attemptMultiplier: 4,
          totalAttemptsRps: 8000,
          latencyMs: 1180,
          hasBrokenPath: false,
          errorRate: 1,
          successRate: 0,
          queueBacklog: 0,
          bufferCapacity: 0,
          droppedWrites: 0,
          connectionPoolLoad: 1.5,
        },
      ],
    };
    const barHtml = renderToStaticMarkup(
      <LiveTimelineBar liveSession={liveSessionHighLat} mission={incidentMission} />
    );
    expect(barHtml).toContain('1,180');
    expect(barHtml).not.toContain('500ms');

    const headerHighLat = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={MISSIONS.findIndex((m) => m.id === incidentMission.id)}
        bestStarsByMission={{}}
        metrics={{ ...metrics, latencyMs: 1180, hasBrokenPath: false }}
        userLevel={{ level: 1, title: 'Associate Architect' }}
        username="Architect"
        starsTotal={0}
        isSiegeRunning={false}
        isAnalyticsOpen={false}
        isMuted={false}
      />
    );
    expect(headerHighLat).toContain('1180 milliseconds');
    expect(headerHighLat).not.toContain('>ERR<');

    const analyticsHighLat = renderToStaticMarkup(
      <AnalyticsPanel
        mission={incidentMission}
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={{ ...metrics, latencyMs: 1180, hasBrokenPath: false }}
        onClose={() => {}}
      />
    );
    expect(analyticsHighLat).toContain('267%');
    expect(analyticsHighLat).toContain('CONNECTION POOL');
  });

  it('Fix 4: server initializes empty leaderboard without fake players and LeaderboardModal shows empty state', () => {
    const freshDb = createEmptyDatabase();
    expect(freshDb).toEqual({ leaderboard: [], savedBlueprints: [], customMissions: [] });

    const modalHtml = renderToStaticMarkup(
      <LeaderboardModal username="RealStudent" onClose={() => {}} />
    );
    expect(modalHtml).toContain('Architect Leaderboard');
  });

  it('Visual-First Canvas: wire request/fail/retry dots, pool slots, DB tank overflow, breaker switch, and shed bounce are driven from real engine metrics', () => {
    // 1. Healthy baseline frame -> normal dots, healthy pool slots, non-overflowing DB tank
    const timeline = simulateIncidentTimeline({
      mission: incidentMission,
      nodes: incidentMission.initialNodes,
      connections: incidentMission.initialConnections,
    });
    expect(timeline.keyframes).toHaveLength(4);
    expect(timeline.keyframes[0].title).toBe('Normal Flow');
    expect(timeline.keyframes[2].title).toBe('Retries Amplify');

    const healthyMetrics = timeline.keyframes[0].frame.metrics;
    const healthyWireHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={healthyMetrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(healthyWireHtml).toContain('data-dot-kinds="request"');
    expect(healthyWireHtml).not.toContain('<animateMotion');
    expect(healthyWireHtml).not.toContain('retry');

    // 2. Retry storm frame -> red failed dots, spawned retry dots, overflowing DB tank
    const stormMetrics = timeline.keyframes[2].frame.metrics;
    const stormWireHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={stormMetrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(stormWireHtml).toContain('failed');
    expect(stormWireHtml).toContain('retry');
    expect(stormWireHtml).not.toContain('<animateMotion');

    const stormServerHtml = renderToStaticMarkup(
      <TurretNode
        node={incidentMission.initialNodes[1]}
        isSelected={false}
        zoom={1.25}
        status={stormMetrics.nodeStatus['srv-1']}
      />
    );
    expect(stormServerHtml).toContain('data-pool-slots="true"');
    expect(stormServerHtml).toContain('data-pool-full="true"');

    const stormDbHtml = renderToStaticMarkup(
      <TurretNode
        node={incidentMission.initialNodes[2]}
        isSelected={false}
        zoom={1.25}
        status={stormMetrics.nodeStatus['db-1']}
      />
    );
    expect(stormDbHtml).toContain('data-db-tank="true"');
    expect(stormDbHtml).toContain('data-db-overflow="true"');

    // 3. Breaker OPEN switch & Load Shedding entry bounce driven from real engine ticks
    const breakerNodes = cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true });
    const breakerTimeline = simulateIncidentTimeline({
      mission: incidentMission,
      nodes: breakerNodes,
      connections: incidentMission.initialConnections,
    });
    const openFrame = breakerTimeline.frames.find(
      (f) => f.metrics.circuitBreakerState === 'OPEN'
    );
    expect(openFrame).toBeDefined();
    const openServerHtml = renderToStaticMarkup(
      <TurretNode
        node={breakerNodes[1]}
        isSelected={false}
        zoom={1.25}
        status={openFrame.metrics.nodeStatus['srv-1']}
      />
    );
    expect(openServerHtml).toContain('data-breaker-switch="OPEN"');
    const openWireHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={breakerNodes}
        connections={incidentMission.initialConnections}
        metrics={openFrame.metrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(openWireHtml).toContain('data-wire-breaker="OPEN"');
    expect(openWireHtml).toContain('0/s breaker');

    const shedNodes = cloneNodesWithServerPatch(incidentMission, { loadShedding: true, timeoutMs: 500 });
    const shedTimeline = simulateIncidentTimeline({
      mission: incidentMission,
      nodes: shedNodes,
      connections: incidentMission.initialConnections,
    });
    const shedFrame = shedTimeline.frames.find((f) => f.metrics.shedRps > 0);
    expect(shedFrame).toBeDefined();
    const shedWireHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={shedNodes}
        connections={incidentMission.initialConnections}
        metrics={shedFrame.metrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(shedWireHtml).toContain('shed');
    expect(shedWireHtml).not.toContain('<animateMotion');
  });

  it('Canvas Layout: all missions start overlap-free, and deploy & tidy prevent card overlap', () => {
    const ingress = { x: 16, y: 185 };
    const ingressBox = getIngressBoundingBox(ingress);

    MISSIONS.forEach((m) => {
      const boxes = m.initialNodes.map(getNodeBoundingBox);
      boxes.forEach((b) => {
        expect(boxesOverlap(ingressBox, b, 24, 24)).toBe(false);
      });
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          expect(boxesOverlap(boxes[i], boxes[j], 20, 20)).toBe(false);
        }
      }
    });

    // Deploying new Cache & Server cards onto Mission 9 center does not overlap existing cards
    let nodes = [...incidentMission.initialNodes];
    const cachePos = findNonOverlappingPosition({
      weaponType: 'CACHE',
      existingNodes: nodes,
      ingressPos: ingress,
      preferredCenter: { x: 580, y: 240 },
    });
    nodes.push({ id: 'cache-new', type: 'CACHE', ...cachePos });
    const srvPos = findNonOverlappingPosition({
      weaponType: 'SERVER',
      existingNodes: nodes,
      ingressPos: ingress,
      preferredCenter: { x: 580, y: 240 },
    });
    nodes.push({ id: 'srv-new', type: 'SERVER', ...srvPos });

    const deployedBoxes = nodes.map(getNodeBoundingBox);
    for (let i = 0; i < deployedBoxes.length; i++) {
      expect(boxesOverlap(ingressBox, deployedBoxes[i], 20, 20)).toBe(false);
      for (let j = i + 1; j < deployedBoxes.length; j++) {
        expect(boxesOverlap(deployedBoxes[i], deployedBoxes[j], 20, 20)).toBe(false);
      }
    }

    // Tidy layout also keeps zero overlap
    const tidyMap = computeTidyPositions(nodes, ingress);
    const tidyBoxes = nodes.map((n) => getNodeBoundingBox({ ...n, ...tidyMap[n.id] }));
    for (let i = 0; i < tidyBoxes.length; i++) {
      expect(boxesOverlap(ingressBox, tidyBoxes[i], 20, 20)).toBe(false);
      for (let j = i + 1; j < tidyBoxes.length; j++) {
        expect(boxesOverlap(tidyBoxes[i], tidyBoxes[j], 20, 20)).toBe(false);
      }
    }
  });

  it('Visual-First Replay & Report: single-sentence replay, Why? closed by default, and side-by-side Before/After comparison', async () => {
    const timeline = simulateIncidentTimeline({
      mission: incidentMission,
      nodes: incidentMission.initialNodes,
      connections: incidentMission.initialConnections,
    });
    const canvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={incidentMission}
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={timeline.keyframes[2].frame.metrics}
        incidentActionsUsed={1}
        incidentMaxActions={4}
        incidentReplayKeyframes={timeline.keyframes}
        incidentReplayIdx={2}
        isReplayPlaying={false}
        onOpenIncidentConsole={() => {}}
        defaultObjectiveOpen
      />
    );
    expect(canvasHtml).toContain('Actions left: 3/4');
    expect(canvasHtml).toContain('Why?');
    expect(canvasHtml).toContain('data-incident-replay="true"');
    expect(canvasHtml).toContain('Failed requests spawn retry dots and crowd server slots.');
    expect(canvasHtml).not.toContain('Progressive Investigation Hints');

    // Why? modal renders properly when explicitly clicked open
    const consoleHtml = renderToStaticMarkup(
      <IncidentConsoleModal
        isOpen={true}
        mission={incidentMission}
        metrics={{
          goodput: 0,
          totalAttemptsRps: 8000,
          attemptMultiplier: 4,
          dbLoad: 2.67,
          serverLoad: 1.07,
          latencyMs: 950,
          inFlightConnections: 780,
          maxConnections: 720,
          connectionPoolLoad: 1.08,
        }}
        nodes={incidentMission.initialNodes}
        selectedPredictionIdx={null}
        predictionOrder={[2, 0, 1]}
        revealedHintsCount={0}
        actionsTaken={[]}
        maxActions={4}
        onClose={() => {}}
        onStartTest={() => {}}
      />
    );
    expect(consoleHtml).toContain('data-unified-incident-obs="true"');
    expect(consoleHtml).toContain('data-metrics-panel="true"');
    expect(consoleHtml).toContain('Service Logs');
    expect(consoleHtml).toContain('Conn Pool: 780/720 (108%)');

    const fixedReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, {
        count: 4,
        timeoutMs: 500,
        backoffMode: 'EXPONENTIAL_JITTER',
      }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(fixedReport.beforeAfter).toBeDefined();
    expect(fixedReport.beforeAfter.before.servedPct).toBe(0);
    expect(fixedReport.beforeAfter.after.servedPct).toBe(100);
    expect(fixedReport.beforeAfter.before.attemptsRps).toBe(8000);
    expect(fixedReport.beforeAfter.after.attemptsRps).toBe(2000);

    const reportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={fixedReport}
        mission={incidentMission}
        selectedPredictionIdx={0}
        actionsTaken={[{ label: 'Scaled Server to 4x' }]}
        onNextMission={() => {}}
        onRetry={() => {}}
        isLastMission={true}
      />
    );
    expect(reportHtml).toContain('data-before-after="true"');
    expect(reportHtml).toContain('Before (Broken)');
    expect(reportHtml).toContain('After (Your Design)');
    expect(reportHtml).toContain('0% (');
    expect(reportHtml).toContain('100% (');
    expect(reportHtml).toContain('8,000/s');
    expect(reportHtml).toContain('2,000/s');
    expect(reportHtml).toContain('data-takeaway="true"');
    expect(reportHtml).toContain('aria-expanded="false"');
    expect(reportHtml).not.toContain('Incident Post-Mortem');
  });

  it('mounts root <App /> without runtime ReferenceError or white-screen crashes', () => {
    const appHtml = renderToStaticMarkup(<App />);
    expect(appHtml).toContain('ArchArsenal');
    expect(appHtml).toContain('Test Design');
  });

  it('Visual Clarity: labels offset cleanly above wires without hiding dots or overlapping cards, negative SMIL begin, and larger DB tank', () => {
    const timeline = simulateIncidentTimeline({
      mission: incidentMission,
      nodes: incidentMission.initialNodes,
      connections: incidentMission.initialConnections,
    });
    const stormMetrics = timeline.keyframes[2].frame.metrics;

    // 1. Wire gap >= 120px on Incident 9 (lb-1 -> srv-1 -> db-1)
    expect(incidentMission.initialNodes[1].x - (incidentMission.initialNodes[0].x + 192)).toBeGreaterThanOrEqual(120);
    expect(incidentMission.initialNodes[2].x - (incidentMission.initialNodes[1].x + 192)).toBeGreaterThanOrEqual(120);

    // 2. Retry storm wires advertise failed + retry dot kinds for canvas particle rendering, and labels sit off wire Y
    const wireHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={stormMetrics}
        trafficProfile={incidentMission.trafficProfile}
      />
    );
    expect(wireHtml).toContain('data-dot-kinds="failed retry"');
    expect(wireHtml).not.toContain('<animateMotion');
    const labelMatches = [...wireHtml.matchAll(/data-label-x="(-?\d+)" data-label-y="(-?\d+)" data-wire-mid-y="(-?\d+)"/g)];
    expect(labelMatches.length).toBeGreaterThanOrEqual(2);
    labelMatches.forEach((m) => {
      const labelY = Number(m[2]);
      const wireMidY = Number(m[3]);
      expect(Math.abs(labelY - wireMidY)).toBeGreaterThanOrEqual(18);
    });

    // Dense Mission 8 layout labels also stay clear of wires & cards
    const m8 = MISSIONS.find((m) => m.id === 8);
    const m8Html = renderToStaticMarkup(
      <ConnectionLines
        nodes={m8.initialNodes}
        connections={m8.initialConnections}
        metrics={step(null, { nodes: m8.initialNodes, connections: m8.initialConnections, targetRps: m8.targetRps, trafficProfile: m8.trafficProfile }, 1).metrics}
        trafficProfile={m8.trafficProfile}
      />
    );
    const m8Labels = [...m8Html.matchAll(/data-label-x="(-?\d+)" data-label-y="(-?\d+)" data-wire-mid-y="(-?\d+)"/g)];
    expect(m8Labels.length).toBe(m8.initialConnections.length);
    m8Labels.forEach((m) => {
      const lx = Number(m[1]);
      const ly = Number(m[2]);
      const midY = Number(m[3]);
      expect(Math.abs(ly - midY)).toBeGreaterThanOrEqual(18);
      m8.initialNodes.forEach((node) => {
        const overlapsCard = !(lx + 26 <= node.x || node.x + 192 <= lx - 26 || ly + 9 <= node.y || node.y + 116 <= ly - 9);
        expect(overlapsCard).toBe(false);
      });
    });

    // Large DB Tank SVG size
    const dbHtml = renderToStaticMarkup(
      <TurretNode
        node={incidentMission.initialNodes[2]}
        isSelected={false}
        zoom={1.25}
        status={stormMetrics.nodeStatus['db-1']}
      />
    );
    expect(dbHtml).toContain('width="64" height="54"');
    expect(dbHtml).toContain('data-db-overflow="true"');
  });

  it('Prediction Gate & Dynamic Takeaway: 3-short-choice card before first test, right/wrong badge on result, and takeaway names only actual changes', async () => {
    const predictCardHtml = renderToStaticMarkup(
      <PredictionCardModal
        isOpen={true}
        mission={incidentMission}
        selectedPredictionIdx={null}
        predictionOrder={[2, 0, 1]}
        onSelectPrediction={() => {}}
        onConfirmRun={() => {}}
      />
    );
    expect(predictCardHtml).toContain('data-prediction-card="true"');
    expect(predictCardHtml).toContain('Quick Prediction');
    expect(predictCardHtml).toContain('Pick 1 Choice to Run');
    expect(predictCardHtml).not.toContain('Production Incident Logs');
    expect(predictCardHtml).not.toContain('Service Logs');

    // Breaker-only fix -> takeaway names circuit breaker, NOT backoff or server scaling
    const breakerOnly = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(breakerOnly.incidentTakeaway.toLowerCase()).toContain('circuit breaker');
    expect(breakerOnly.incidentTakeaway.toLowerCase()).not.toContain('backoff');
    expect(breakerOnly.incidentTakeaway.toLowerCase()).not.toContain('cache');
    expect(breakerOnly.incidentTakeaway.toLowerCase()).not.toContain('server pool');

    // Cache + 500ms timeout + Retry Budget -> takeaway names those exact changes, NOT server pool capacity
    const cacheFixNodes = [
      ...cloneNodesWithServerPatch(incidentMission, { timeoutMs: 500, retryBudgetPct: 0.2 }),
      { id: 'cache-1', type: 'CACHE', tier: 1, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE', x: 565, y: 365 },
    ];
    const cacheConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'cache-1', to: 'db-1' },
      { from: 'srv-1', to: 'db-1' },
    ];
    const cacheReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cacheFixNodes,
      connections: cacheConns,
      stepDelayMs: 0,
    });
    expect(cacheReport.incidentTakeaway.toLowerCase()).toContain('cache offloading');
    expect(cacheReport.incidentTakeaway.toLowerCase()).toContain('500ms timeout');
    expect(cacheReport.incidentTakeaway.toLowerCase()).toContain('retry budget');
    expect(cacheReport.incidentTakeaway.toLowerCase()).not.toContain('server pool');

    const rightReportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={cacheReport}
        mission={incidentMission}
        selectedPredictionIdx={0}
        actionsTaken={[]}
        onNextMission={() => {}}
        onRetry={() => {}}
        isLastMission={true}
      />
    );
    expect(rightReportHtml).toContain('data-prediction-result="right"');
    expect(rightReportHtml).toContain('✓ Prediction Right');
    expect(rightReportHtml).toContain(cacheReport.incidentTakeaway);

    const wrongReportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={breakerOnly}
        mission={incidentMission}
        selectedPredictionIdx={2}
        actionsTaken={[]}
        onNextMission={() => {}}
        onRetry={() => {}}
        isLastMission={true}
      />
    );
    expect(wrongReportHtml).toContain('data-prediction-result="wrong"');
    expect(wrongReportHtml).toContain('✕ Prediction Wrong');
  });
});
