import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { step } from '../simulation';
import { createInitialRetryState } from '../retries';
import { TurretInspector } from '../../components/arsenal/TurretInspector';
import { AnalyticsPanel } from '../../components/analytics/AnalyticsPanel';
import { MISSIONS } from '../../constants/levels';

function makeRetryTopology(callerOverrides = {}, serverCount = 3) {
  // Server Tier 2 x3 = 7,500 cap; DB Tier 2 = 5,000 read / 1,500 write -> with 50% write mix at 2,000 RPS:
  // writes = 1,000 / 1,500 = 0.667 DB load -> DB attempt capacity = 3,000 req/s!
  const nodes = [
    {
      id: 'srv-1',
      type: 'SERVER',
      tier: 2,
      count: serverCount,
      stateful: false,
      timeoutMs: 200,
      maxRetries: 3,
      backoffMode: 'NONE',
      retryBudgetPct: 0,
      circuitBreaker: false,
      loadShedding: false,
      idempotencyKey: true,
      ...callerOverrides
    },
    { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' }
  ];
  const connections = [{ from: 'srv-1', to: 'db-1' }];
  const profile = { read: 0.5, write: 0.5, static: 0, bot: 0 };
  return { nodes, connections, profile };
}

function emptyState() {
  return {
    queueDepths: {},
    droppedWrites: 0,
    replicationLagMs: 0,
    elapsedSec: 0,
    retryState: createInitialRetryState()
  };
}

describe('Phase 2: Timeouts, Retries & Resilience Fixes', () => {
  it('(a) with 3 retries and every attempt failing, total attempts reach 4x and consume capacity', () => {
    const { nodes, connections, profile } = makeRetryTopology({ maxRetries: 3, timeoutMs: 200 });
    const baseNoRetry = makeRetryTopology({ maxRetries: 0, timeoutMs: 200 });

    const baselineNoRetry = step(
      emptyState(),
      {
        nodes: baseNoRetry.nodes,
        connections,
        targetRps: 1000,
        trafficProfile: profile,
        faults: { dbFailRate: 1.0 }
      },
      1
    );
    const stormWithRetries = step(
      emptyState(),
      {
        nodes,
        connections,
        targetRps: 1000,
        trafficProfile: profile,
        faults: { dbFailRate: 1.0 }
      },
      1
    );

    expect(stormWithRetries.metrics.attemptMultiplier).toBe(4);
    expect(stormWithRetries.metrics.totalAttemptsRps).toBe(4000);
    expect(stormWithRetries.metrics.goodput).toBe(0);
    expect(stormWithRetries.metrics.successRate).toBe(0);
    // Timed-out/failed retries consume 4x capacity on Server & DB
    expect(stormWithRetries.metrics.serverLoad).toBeCloseTo(baselineNoRetry.metrics.serverLoad * 4, 1);
    expect(stormWithRetries.metrics.dbLoad).toBeCloseTo(baselineNoRetry.metrics.dbLoad * 4, 1);
  });

  it('(b) after a short database slowdown ends, the system stays overloaded due to retries (and scaling servers does not fix it)', () => {
    const { nodes, connections, profile } = makeRetryTopology({
      timeoutMs: 200,
      maxRetries: 3,
      backoffMode: 'NONE'
    });

    let state = emptyState();

    // t = 1: healthy baseline
    const t1 = step(state, { nodes, connections, targetRps: 2000, trafficProfile: profile }, 1);
    state = t1.state;
    expect(t1.metrics.dbLoad).toBeLessThan(0.8);
    expect(t1.metrics.goodput).toBe(2000);

    // t = 2..4: short 3s database slowdown (350ms > 200ms timeout)
    for (let s = 2; s <= 4; s++) {
      const slow = step(
        state,
        {
          nodes,
          connections,
          targetRps: 2000,
          trafficProfile: profile,
          faults: { dbSlowdownMs: 350 }
        },
        1
      );
      state = slow.state;
      expect(slow.metrics.dbLoad).toBeGreaterThan(2.0);
    }

    // t = 5..10: slowdown ENDED (dbSlowdownMs = 0), system remains trapped in metastable retry storm!
    let last;
    for (let s = 5; s <= 10; s++) {
      last = step(
        state,
        {
          nodes,
          connections,
          targetRps: 2000,
          trafficProfile: profile,
          faults: { dbSlowdownMs: 0 }
        },
        1
      );
      state = last.state;
    }
    expect(last.metrics.dbLoad).toBeGreaterThan(1.5);
    expect(last.metrics.attemptMultiplier).toBeGreaterThan(2.5);
    expect(last.metrics.goodput).toBeLessThan(200);

    // Adding more EC2 servers alone does NOT break the DB-bound storm
    const { nodes: scaledSrvNodes } = makeRetryTopology(
      { timeoutMs: 200, maxRetries: 3, backoffMode: 'NONE' },
      8
    );
    const afterAddServers = step(
      state,
      {
        nodes: scaledSrvNodes,
        connections,
        targetRps: 2000,
        trafficProfile: profile,
        faults: { dbSlowdownMs: 0 }
      },
      1
    );
    expect(afterAddServers.metrics.dbLoad).toBeGreaterThan(1.5);
    expect(afterAddServers.metrics.goodput).toBeLessThan(200);
  });

  it('(c) Retry Budget, Exponential Backoff + Jitter, Circuit Breaker, and Load Shedding each recover the system', () => {
    const enterStormState = baseOverride => {
      const base = makeRetryTopology({ timeoutMs: 200, maxRetries: 3, backoffMode: 'NONE', ...baseOverride });
      let st = emptyState();
      for (let t = 0; t < 3; t++) {
        st = step(
          st,
          {
            nodes: base.nodes,
            connections: base.connections,
            targetRps: 2000,
            trafficProfile: base.profile,
            faults: { dbSlowdownMs: 350 }
          },
          1
        ).state;
      }
      return st;
    };

    const runRecoveryWithFix = (fixOverride, ticks = 10, seedOverride = {}) => {
      let st = enterStormState(seedOverride);
      const { nodes, connections, profile } = makeRetryTopology({
        timeoutMs: 200,
        maxRetries: 3,
        ...fixOverride
      });
      const history = [];
      for (let i = 0; i < ticks; i++) {
        const res = step(
          st,
          {
            nodes,
            connections,
            targetRps: 2000,
            trafficProfile: profile,
            faults: { dbSlowdownMs: 0 }
          },
          1
        );
        st = res.state;
        history.push(res.metrics);
      }
      return history;
    };

    // 1. Retry Budget (20% cap)
    const budgetHist = runRecoveryWithFix({ retryBudgetPct: 0.2 });
    const budgetEnd = budgetHist[budgetHist.length - 1];
    expect(budgetEnd.dbLoad).toBeLessThan(0.8);
    expect(budgetEnd.goodput).toBe(2000);

    // 2. Exponential Backoff + Jitter
    const backoffHist = runRecoveryWithFix({ backoffMode: 'EXPONENTIAL_JITTER' });
    const backoffEnd = backoffHist[backoffHist.length - 1];
    expect(backoffEnd.dbLoad).toBeLessThan(0.8);
    expect(backoffEnd.goodput).toBe(2000);

    // 3. Circuit Breaker (trips OPEN -> HALF_OPEN -> CLOSED)
    const breakerHist = runRecoveryWithFix({ circuitBreaker: true }, 10, { circuitBreaker: true });
    expect(breakerHist.some(m => m.circuitBreakerState === 'OPEN')).toBe(true);
    const breakerEnd = breakerHist[breakerHist.length - 1];
    expect(breakerEnd.circuitBreakerState).toBe('CLOSED');
    expect(breakerEnd.goodput).toBe(2000);

    // 4. Load Shedding (sheds excess -> DB clears -> recovers full goodput)
    const shedHist = runRecoveryWithFix({ loadShedding: true });
    expect(shedHist.some(m => m.shedRps > 0)).toBe(true);
    const shedEnd = shedHist[shedHist.length - 1];
    expect(shedEnd.dbLoad).toBeLessThan(0.8);
    expect(shedEnd.goodput).toBe(2000);
  });

  it('(d) retrying payment writes without an idempotency key creates duplicate charges; enabling it prevents duplicates', () => {
    const { nodes: noKeyNodes, connections, profile } = makeRetryTopology({
      timeoutMs: 200,
      maxRetries: 3,
      backoffMode: 'NONE',
      idempotencyKey: false
    });
    const { nodes: withKeyNodes } = makeRetryTopology({
      timeoutMs: 200,
      maxRetries: 3,
      backoffMode: 'NONE',
      idempotencyKey: true
    });

    const dupRun = step(
      emptyState(),
      {
        nodes: noKeyNodes,
        connections,
        targetRps: 2000,
        trafficProfile: profile,
        requiresStrongConsistency: true,
        faults: { dbSlowdownMs: 350 }
      },
      1
    );
    expect(dupRun.metrics.duplicateCharges).toBeGreaterThan(0);
    expect(dupRun.metrics.configErrors.some(e => e.includes('Duplicate Payment Charges'))).toBe(true);

    const safeRun = step(
      emptyState(),
      {
        nodes: withKeyNodes,
        connections,
        targetRps: 2000,
        trafficProfile: profile,
        requiresStrongConsistency: true,
        faults: { dbSlowdownMs: 350 }
      },
      1
    );
    expect(safeRun.metrics.duplicateCharges).toBe(0);
    expect(safeRun.metrics.configErrors.some(e => e.includes('Duplicate Payment Charges'))).toBe(false);
  });

  it('exposes Timeout, Retry, Safeguard, Idempotency UI in Inspector and Goodput in AnalyticsPanel', () => {
    const srvNode = {
      id: 'srv-1',
      type: 'SERVER',
      tier: 2,
      count: 2,
      timeoutMs: 250,
      maxRetries: 3,
      backoffMode: 'EXPONENTIAL_JITTER',
      retryBudgetPct: 0.2,
      circuitBreaker: true,
      loadShedding: false,
      idempotencyKey: true
    };
    const inspectorHtml = renderToStaticMarkup(
      <TurretInspector selectedNode={srvNode} budget={5000} currentCost={500} initialTab="rules" />
    );
    expect(inspectorHtml).toContain('Maximum Wait Time (Request timeout)');
    expect(inspectorHtml).toContain('Maximum Retry Attempts');
    expect(inspectorHtml).toContain('Wait Between Retries (Backoff strategy)');
    expect(inspectorHtml).toContain('Maximum Extra Retry Traffic (Retry budget)');
    expect(inspectorHtml).toContain('Automatic Fault Cutout (Circuit breaker)');
    expect(inspectorHtml).toContain('Drop Excess Traffic Early (Load shedding)');
    expect(inspectorHtml).toContain('Duplicate Request Guard (Idempotency key)');

    const analyticsHtml = renderToStaticMarkup(
      <AnalyticsPanel
        mission={MISSIONS[0]}
        nodes={[srvNode]}
        connections={[]}
        metrics={{ serverLoad: 0.5, dbLoad: 0.5, latencyMs: 30, goodput: 1200, successRate: 1, attemptMultiplier: 1.5, totalAttemptsRps: 1800, timeoutMs: 250, maxRetries: 3 }}
      />
    );
    expect(analyticsHtml).toContain('DELIVERED (GOODPUT)');
    expect(analyticsHtml).toContain('SUCCESS RATE');
    expect(analyticsHtml).toContain('REQUEST ATTEMPTS');
  });
});
