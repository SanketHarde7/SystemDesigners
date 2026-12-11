import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { MISSIONS } from '../../constants/levels';
import { runSiegeEvaluation } from '../judge';
import IncidentConsoleModal from '../../components/modals/IncidentConsoleModal';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { Header } from '../../components/layout/Header';

function cloneNodesWithServerPatch(mission, patch) {
  return mission.initialNodes.map((n) =>
    n.id === 'srv-1' ? { ...n, ...patch } : { ...n }
  );
}

describe('Phase 3: Data-Driven Incident Missions & Retry Storm', () => {
  const incidentMission = MISSIONS.find((m) => m.mode === 'INCIDENT');

  it('loads data-driven Incident 1 without spoiling the root cause or control upfront', () => {
    expect(incidentMission).toBeDefined();
    expect(incidentMission.id).toBe(9);
    expect(incidentMission.guidance).toEqual([]);
    expect(incidentMission.maxActions).toBe(4);
    expect(incidentMission.hintCost).toBe(1);
    expect(incidentMission.incidentLogs.length).toBeGreaterThanOrEqual(4);
    expect(incidentMission.progressiveHints.length).toBeGreaterThanOrEqual(2);
    expect(incidentMission.predictionQuestion.options.length).toBeGreaterThanOrEqual(3);

    const upfrontText = `${incidentMission.symptomTitle} ${incidentMission.symptomOnly} ${incidentMission.objective}`.toLowerCase();
    expect(upfrontText).not.toContain('retry storm');
    expect(upfrontText).not.toContain('circuit breaker');
    expect(upfrontText).not.toContain('load shedding');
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

  it('allows multiple valid fixes with realistic trade-offs (Circuit Breaker, Load Shedding, Retry Budget, Backoff+Jitter)', async () => {
    const breakerReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(breakerReport.success).toBe(true);
    expect(breakerReport.waveResults[2].passed).toBe(true);
    expect(breakerReport.waveResults[2].endGoodput).toBeGreaterThanOrEqual(1900);
    expect(breakerReport.rejectedByBreakerTotal).toBeGreaterThan(0);
    expect(breakerReport.tradeoffs.some((t) => /circuit breaker/i.test(t))).toBe(true);

    const shedReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { loadShedding: true }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(shedReport.success).toBe(true);
    expect(shedReport.shedTotal).toBeGreaterThan(0);
    expect(shedReport.tradeoffs.some((t) => /load shedding/i.test(t))).toBe(true);

    const budgetReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { retryBudgetPct: 20 }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(budgetReport.success).toBe(true);
    expect(budgetReport.tradeoffs.some((t) => /retry budget/i.test(t))).toBe(true);

    const jitterReport = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: cloneNodesWithServerPatch(incidentMission, { backoffMode: 'EXPONENTIAL_JITTER' }),
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
    });
    expect(jitterReport.success).toBe(true);
    expect(jitterReport.tradeoffs.some((t) => /backoff/i.test(t))).toBe(true);
  });

  it('deducts stars when progressive hints are revealed and replays deterministically', async () => {
    const fixedNodes = cloneNodesWithServerPatch(incidentMission, { circuitBreaker: true });
    const runCleanA = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: fixedNodes,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    const runCleanB = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: fixedNodes,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 0,
    });
    const runWithHints = await runSiegeEvaluation({
      mission: incidentMission,
      nodes: fixedNodes,
      connections: incidentMission.initialConnections,
      stepDelayMs: 0,
      hintsUsed: 2,
    });

    expect(runCleanA).toEqual(runCleanB);
    expect(runCleanA.stars).toBe(3);
    expect(runWithHints.stars).toBe(1);
    expect(runWithHints.hintsUsed).toBe(2);
  });

  it('renders IncidentConsoleModal, Header without leaking root cause, CanvasGrid controls, and Post-Mortem report', async () => {
    const consoleHtml = renderToStaticMarkup(
      <IncidentConsoleModal
        isOpen={true}
        mission={incidentMission}
        metrics={{ goodput: 0, totalAttemptsRps: 8000, attemptMultiplier: 4, dbLoad: 2.67, serverLoad: 1.07, latencyMs: 950 }}
        nodes={incidentMission.initialNodes}
        selectedPredictionIdx={null}
        revealedHintsCount={0}
        actionsTaken={[]}
        maxActions={4}
        onClose={() => {}}
        onStartTest={() => {}}
      />
    );
    expect(consoleHtml).toContain('Production Incident Logs');
    expect(consoleHtml).toContain('Predict the Root Cause');
    expect(consoleHtml).toContain('Reveal Next Hint (-1');
    expect(consoleHtml).not.toContain('Production Retry Storm');

    const headerHtml = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={MISSIONS.findIndex((m) => m.id === incidentMission.id)}
        bestStarsByMission={{}}
        metrics={{ totalCost: 900, totalPower: 140, latencyMs: 950, bandwidthMbps: 240 }}
        userLevel={{ level: 1, title: 'Associate Architect' }}
        username="Architect"
        starsTotal={0}
        isSiegeRunning={false}
        isAnalyticsOpen={false}
        isMuted={false}
      />
    );
    expect(headerHtml).toContain('Checkout Outage');
    expect(headerHtml).toContain('>INC<');
    expect(headerHtml).not.toContain('Production Retry Storm');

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
        selectedPredictionIdx={1}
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
