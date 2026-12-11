import React from 'react';
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { MISSIONS, shufflePredictionOrder } from '../../constants/levels';
import { step } from '../simulation';
import { inheritServiceRetryConfig, createInitialRetryState } from '../retries';
import { runSiegeEvaluation } from '../judge';
import IncidentConsoleModal from '../../components/modals/IncidentConsoleModal';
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

  it('Fix 3: incident logs contain raw metrics/events only without leaking retry cause or config, and prediction options are plausible & shuffled', () => {
    expect(incidentMission).toBeDefined();
    expect(incidentMission.id).toBe(9);
    expect(incidentMission.guidance).toEqual([]);
    expect(incidentMission.maxActions).toBe(4);
    expect(incidentMission.hintCost).toBe(1);
    expect(incidentMission.incidentLogs.length).toBeGreaterThanOrEqual(4);
    expect(incidentMission.progressiveHints.length).toBeGreaterThanOrEqual(2);
    expect(incidentMission.predictionQuestion.options.length).toBe(3);

    const upfrontText = `${incidentMission.symptomTitle} ${incidentMission.symptomOnly} ${incidentMission.objective}`.toLowerCase();
    expect(upfrontText).not.toContain('retry storm');
    expect(upfrontText).not.toContain('circuit breaker');
    expect(upfrontText).not.toContain('load shedding');

    const logsText = incidentMission.incidentLogs.map((l) => l.msg).join(' ').toLowerCase();
    expect(logsText).not.toContain('retrying');
    expect(logsText).not.toContain('maxretries');
    expect(logsText).not.toContain('backoff');
    expect(logsText).not.toContain('retry');
    expect(logsText).toContain('2,000/s');
    expect(logsText).toContain('8,000/s');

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
        status={metrics.nodeStatus['db-1']}
      />
    );
    expect(dbCardHtml).toContain('Overload 267%');
    expect(dbCardHtml).toContain('width:100%');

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
    expect(headerHighLat).toContain('1180ms');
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
    expect(analyticsHighLat).toContain('CONN POOL');
  });

  it('Fix 4: server initializes empty leaderboard without fake players and LeaderboardModal shows empty state', () => {
    const freshDb = createEmptyDatabase();
    expect(freshDb).toEqual({ leaderboard: [], savedBlueprints: [], customMissions: [] });

    const dbJsonRaw = fs.readFileSync(
      path.resolve(process.cwd(), 'server/db.json'),
      'utf-8'
    );
    const parsedDb = JSON.parse(dbJsonRaw);
    expect(parsedDb.leaderboard).toEqual([]);
    expect(parsedDb.savedBlueprints).toEqual([]);

    const modalHtml = renderToStaticMarkup(
      <LeaderboardModal username="RealStudent" onClose={() => {}} />
    );
    expect(modalHtml).toContain('Architect Leaderboard');
  });

  it('renders IncidentConsoleModal with shuffled prediction options, CanvasGrid controls, and Post-Mortem report', async () => {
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
    expect(consoleHtml).toContain('Production Incident Logs');
    expect(consoleHtml).toContain('Predict the Root Cause');
    expect(consoleHtml).toContain('Conn Pool: 780/720 (108%)');
    expect(consoleHtml).not.toContain('Production Retry Storm');

    const idxOpt2 = consoleHtml.indexOf(incidentMission.predictionQuestion.options[2]);
    const idxOpt0 = consoleHtml.indexOf(incidentMission.predictionQuestion.options[0]);
    expect(idxOpt2).toBeGreaterThan(-1);
    expect(idxOpt0).toBeGreaterThan(idxOpt2);

    const canvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={incidentMission}
        nodes={incidentMission.initialNodes}
        connections={incidentMission.initialConnections}
        metrics={{ nodeMetrics: {}, edgeMetrics: {}, routingPaths: [], configErrors: [], spofWarnings: [] }}
        incidentActionsUsed={1}
        incidentMaxActions={4}
        incidentPredictionSelected={true}
        incidentRevealedHintsCount={0}
        onOpenIncidentConsole={() => {}}
      />
    );
    expect(canvasHtml).toContain('Actions left: 3/4');
    expect(canvasHtml).toContain('Logs &amp; Predict');
    expect(canvasHtml).toContain('Hints (0/3)');

    const report = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 1,
    });
    const reportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={report}
        mission={incidentMission}
        selectedPredictionIdx={0}
        actionsTaken={[{ label: 'Set App Server circuitBreaker=true' }]}
        onNextMission={() => {}}
        onRetry={() => {}}
        isLastMission={true}
      />
    );
    expect(reportHtml).toContain('Incident Post-Mortem');
    expect(reportHtml).toContain('Prediction Matched');
    expect(reportHtml).toContain('Actions Taken (1/4)');
    expect(reportHtml).toContain('Breaker Fast-Failed Requests:');
    expect(reportHtml).toContain('Hints used: 1 (-1');
  });
});
