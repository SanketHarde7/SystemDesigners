import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { step, solveNetworkTopology } from '../simulation';
import { validateWiringRules } from '../graph';
import {
  createEngineLogSource,
  advanceLogState,
  createInitialLogState
} from '../observability';
import {
  createLiveSession,
  stepLiveSession,
  simulateObservabilityWindow
} from '../liveSession';
import { LogsPanel } from '../../components/observability/LogsPanel';
import { MetricsPanel } from '../../components/observability/MetricsPanel';
import { ObservabilityPanel } from '../../components/observability/ObservabilityPanel';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';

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
  /rejected malformed non-sql client handshake/i,
  /\bnon-sql\b/i,
  /\bnon-http\b/i,
  /\bmalformed\b/i,
  /\bhandshake\b/i,
  /\bunused\b/i,
  /\bmisplaced\b/i
];

function assertNoBannedWordsInLogs(entries = []) {
  entries.forEach(entry => {
    const line = `${entry.formatted || ''} ${entry.message || ''}`;
    BANNED_LOG_PATTERNS.forEach(pattern => {
      expect(line).not.toMatch(pattern);
    });
  });
}

describe('Phase A: Free Directed Routing & Engine Observability', () => {
  it('accepts any directed wire (including LB -> DB and cycles) with zero wiring-rule blocks', () => {
    const nodes = {
      'lb-1': { id: 'lb-1', type: 'LOAD_BALANCER' },
      'db-1': { id: 'db-1', type: 'DATABASE' },
      'cache-1': { id: 'cache-1', type: 'CACHE' },
      'srv-1': { id: 'srv-1', type: 'SERVER' }
    };
    const errors = validateWiringRules(
      [
        { from: 'lb-1', to: 'db-1' },
        { from: 'db-1', to: 'cache-1' },
        { from: 'db-1', to: 'lb-1' },
        { from: 'cache-1', to: 'srv-1' }
      ],
      nodes
    );
    expect(errors).toEqual([]);
  });

  it('routing rule 1 (Done-when): wiring LB straight to DB is accepted, degrades with 502 + 100% DB reads, and fixing clears errors', () => {
    const brokenNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'LEAST_CONN' },
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' }
    ];
    const brokenConns = [{ from: 'lb-1', to: 'db-1' }];
    const mission = {
      targetRps: 2000,
      trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 },
      requiresStrongConsistency: false
    };

    const brokenObs = simulateObservabilityWindow({
      mission,
      nodes: brokenNodes,
      connections: brokenConns,
      ticks: 6,
      seed: 42
    });
    const mBroken = brokenObs.lastMetrics;

    expect(mBroken.edgeTraffic['lb-1->db-1'].rps).toBe(2000);
    expect(mBroken.readsToDatabase).toBe(1400);
    expect(mBroken.writesToDatabase).toBe(600);
    expect(mBroken.hasBrokenPath).toBe(true);
    expect(mBroken.errorRate).toBe(1);
    expect(mBroken.nodeMetrics['db-1'].rpsIn).toBe(2000);
    expect(mBroken.nodeMetrics['lb-1'].errorRate).toBe(1);
    // Unwired srv-1 gets 0 inbound traffic -> all metrics strictly 0
    expect(mBroken.nodeMetrics['srv-1']).toMatchObject({
      rpsIn: 0,
      rpsOut: 0,
      errorRate: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      cpuPct: 0,
      poolPct: 0,
      queueDepth: 0,
      cacheHitRate: 0
    });
    expect(mBroken.configErrors).toEqual([]);
    expect(mBroken.spofWarnings).toEqual([]);

    const brokenLogs = brokenObs.logState.entries;
    expect(brokenLogs.some(l => l.code === 'no_healthy_upstream_502')).toBe(true);
    expect(brokenLogs.some(l => l.code === 'startup_conn_closed')).toBe(true);
    expect(brokenLogs.some(l => l.message === 'connection closed during startup')).toBe(true);
    assertNoBannedWordsInLogs(brokenLogs);

    // Move LB cleanly in front of Server -> Server -> DB: repeating 502/startup error logs stop!
    let sess = brokenObs.session;
    const fixedConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const startLen = sess.logState.entries.length;
    for (let i = 0; i < 4; i++) {
      sess = stepLiveSession(sess, { mission, nodes: brokenNodes, connections: fixedConns }, 1).session;
    }
    const postFixLogs = sess.logState.entries.slice(startLen);
    expect(postFixLogs.some(l => l.code === 'no_healthy_upstream_502')).toBe(false);
    expect(postFixLogs.some(l => l.code === 'startup_conn_closed')).toBe(false);
    expect(sess.lastMetrics.errorRate).toBe(0);
    assertNoBannedWordsInLogs(postFixLogs);
  });

  it('routing rule 2: Load Balancer not in front of servers gives uneven load across servers & 0 LB user traffic', () => {
    // Variant A: Two separate servers without LB in front + LB sitting behind DB
    const nodes = [
      { id: 'srv-a', type: 'SERVER', tier: 1, count: 1, stateful: false },
      { id: 'srv-b', type: 'SERVER', tier: 1, count: 1, stateful: false },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' },
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1 }
    ];
    const conns = [
      { from: 'srv-a', to: 'db-1' },
      { from: 'srv-b', to: 'db-1' },
      { from: 'db-1', to: 'lb-1' }
    ];
    const m = solveNetworkTopology({
      nodes,
      connections: conns,
      targetRps: 1400,
      trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 }
    });

    expect(m.nodeMetrics['lb-1'].rpsIn).toBe(0);
    expect(m.nodeMetrics['srv-a'].rpsIn).toBeGreaterThan(m.nodeMetrics['srv-b'].rpsIn * 2);
    expect(m.nodeMetrics['srv-a'].cpuPct).toBeGreaterThan(100);
    expect(m.nodeMetrics['srv-b'].cpuPct).toBeLessThan(60);

    // Variant B: Multi-replica server without LB in front -> instance CPU skew & imbalance logs
    const singleClusterNodes = [
      { id: 'srv-1', type: 'SERVER', tier: 1, count: 2, stateful: false },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' },
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 }
    ];
    const obsSkew = simulateObservabilityWindow({
      mission: { targetRps: 1500, trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 } },
      nodes: singleClusterNodes,
      connections: [
        { from: 'srv-1', to: 'db-1' },
        { from: 'srv-1', to: 'lb-1' }
      ],
      ticks: 4,
      seed: 7
    });
    expect(obsSkew.lastMetrics.nodeMetrics['srv-1'].replicaSkewPct).toBeGreaterThan(30);
    expect(obsSkew.logState.entries.some(l => l.code === 'worker_load_imbalance')).toBe(true);
    assertNoBannedWordsInLogs(obsSkew.logState.entries);
  });

  it('routing rule 3: Cache off read path (behind DB, before Server, or backwards) receives 0% hit rate and DB gets 100% of reads', () => {
    const profile = { read: 0.9, write: 0.1, static: 0, bot: 0 };

    // Case A: Cache behind DB (Server -> DB -> Cache)
    const afterDb = solveNetworkTopology({
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1 },
        { id: 'cache-1', type: 'CACHE', tier: 2, count: 1 }
      ],
      connections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' },
        { from: 'db-1', to: 'cache-1' }
      ],
      targetRps: 4000,
      trafficProfile: profile
    });
    expect(afterDb.cacheHitRate).toBe(0);
    expect(afterDb.nodeMetrics['cache-1'].rpsIn).toBe(0);
    expect(afterDb.nodeMetrics['cache-1'].cacheHitRate).toBe(0);
    expect(afterDb.readsToDatabase).toBe(3600);

    // Case B: Cache backwards before Server (Cache -> Server -> DB)
    const beforeSrvBackwards = solveNetworkTopology({
      nodes: [
        { id: 'cache-1', type: 'CACHE', tier: 2, count: 1 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1 }
      ],
      connections: [
        { from: 'cache-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      targetRps: 4000,
      trafficProfile: profile
    });
    expect(beforeSrvBackwards.nodeMetrics['cache-1'].rpsIn).toBe(0);
    expect(beforeSrvBackwards.cacheHitRate).toBe(0);
    expect(beforeSrvBackwards.readsToDatabase).toBe(3600);

    // Case C: Cache inline between LB and Server (LB -> Cache -> Server -> DB)
    const beforeCompute = solveNetworkTopology({
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 },
        { id: 'cache-1', type: 'CACHE', tier: 2, count: 1 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1 }
      ],
      connections: [
        { from: 'lb-1', to: 'cache-1' },
        { from: 'cache-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      targetRps: 4000,
      trafficProfile: profile
    });
    expect(beforeCompute.cacheHitRate).toBe(0);
    expect(beforeCompute.nodeMetrics['cache-1'].cacheHitRate).toBe(0);
    expect(beforeCompute.readsToDatabase).toBe(3600);
  });

  it('routing rule 4: Queue on synchronous path (LB -> Queue -> Server or Server -> Queue -> DB with reads) adds latency & logs stall', () => {
    const nodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 },
      { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1 },
      { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
      { id: 'db-1', type: 'DATABASE', tier: 3, count: 1 }
    ];
    const inlineConns = [
      { from: 'lb-1', to: 'q-1' },
      { from: 'q-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const obs = simulateObservabilityWindow({
      mission: { targetRps: 2000, trafficProfile: { read: 0.6, write: 0.4, static: 0, bot: 0 } },
      nodes,
      connections: inlineConns,
      ticks: 4,
      seed: 19
    });
    expect(obs.lastMetrics.latencyMs).toBeGreaterThanOrEqual(450);
    expect(obs.lastMetrics.writeBufferActive).toBe(false);
    expect(obs.lastMetrics.errorRate).toBeGreaterThan(0);
    expect(obs.logState.entries.some(l => l.code === 'broker_sync_poll_latency')).toBe(true);
    assertNoBannedWordsInLogs(obs.logState.entries);
  });

  it('routing rule 5: Component wired in a cycle carries no traffic on cycle edges and emits 508 loop symptoms', () => {
    const obs = simulateObservabilityWindow({
      mission: { targetRps: 1500, trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 } },
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1 }
      ],
      connections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'lb-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      ticks: 4,
      seed: 11
    });

    expect(obs.lastMetrics.hasCycle).toBe(true);
    expect(obs.lastMetrics.edgeTraffic['lb-1->srv-1']).toBeUndefined();
    expect(obs.lastMetrics.edgeTraffic['srv-1->lb-1']).toBeUndefined();
    expect(obs.lastMetrics.nodeMetrics['srv-1'].rpsIn).toBe(0);
    expect(obs.lastMetrics.nodeMetrics['db-1'].rpsIn).toBe(0);
    expect(obs.logState.entries.some(l => l.code === 'loop_detected_508')).toBe(true);
    assertNoBannedWordsInLogs(obs.logState.entries);
  });

  it('aggregates repeating symptoms cleanly ("xN in last 10s"), stays deterministic by seed, and never emits banned words', () => {
    const mission = {
      targetRps: 2000,
      trafficProfile: { read: 0.5, write: 0.5, static: 0, bot: 0 },
      faultSchedule: [{ startSec: 2, endSec: 6, dbSlowdownMs: 350 }],
      requiresStrongConsistency: true
    };
    const nodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 2,
        count: 3,
        stateful: false,
        timeoutMs: 200,
        maxRetries: 3,
        backoffMode: 'NONE'
      },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' }
    ];
    const conns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];

    const runA = simulateObservabilityWindow({ mission, nodes, connections: conns, ticks: 10, seed: 99 });
    const runB = simulateObservabilityWindow({ mission, nodes, connections: conns, ticks: 10, seed: 99 });
    expect(runA).toEqual(runB);

    const repeated = runA.logState.entries.filter(
      e => e.code === 'upstream_timeout_504' && /x\d+ in last 10s/.test(e.formatted)
    );
    expect(repeated.length).toBeGreaterThanOrEqual(2);
    // Counts grow cleanly over the 10s aggregation window while the fault/storm persists
    expect(repeated[repeated.length - 1].count).toBeGreaterThan(repeated[0].count);
    // Normal INFO lines are mixed into the stream too
    expect(runA.logState.entries.some(e => e.level === 'INFO')).toBe(true);
    assertNoBannedWordsInLogs(runA.logState.entries);
  });

  it('UI Panels consume swappable LogSource interface, filter by node/level/search, and never expose wire spoilers', () => {
    // Custom external LogSource (e.g., future Docker/Redis/Kafka stream) drops straight into LogsPanel with zero engine coupling
    const externalLogSource = {
      kind: 'docker-tail',
      getServices: () => ['redis-cache', 'app-server'],
      getEntries: ({ level = 'ALL', nodeId = null } = {}) => {
        const sample = [
          {
            id: 'ext-1',
            ts: '12:00:01',
            level: 'ERROR',
            service: 'app-server',
            nodeId: 'srv-1',
            code: 'upstream_timeout',
            count: 18,
            windowSec: 10,
            fields: { status: 504 },
            message: 'upstream request deadline exceeded',
            formatted: '2026-01-01T12:00:01Z ERROR service=app-server msg="upstream request deadline exceeded" status=504 x18 in last 10s'
          },
          {
            id: 'ext-2',
            ts: '12:00:02',
            level: 'INFO',
            service: 'redis-cache',
            nodeId: 'cache-1',
            code: 'info',
            count: 1,
            windowSec: 10,
            fields: { hit_ratio: '0.91' },
            message: 'keyspace lookup metrics sample',
            formatted: '2026-01-01T12:00:02Z INFO service=redis-cache msg="keyspace lookup metrics sample" hit_ratio=0.91'
          }
        ];
        return sample.filter(e => (!nodeId || e.nodeId === nodeId) && (level === 'ALL' || e.level === level));
      },
      subscribe: () => () => {}
    };

    const logsHtml = renderToStaticMarkup(
      <LogsPanel
        logSource={externalLogSource}
        selectedNodeId="srv-1"
        selectedNodeService="app-server"
        onClearNodeFilter={() => {}}
      />
    );
    expect(logsHtml).toContain('Node filter: app-server');
    expect(logsHtml).toContain('upstream request deadline exceeded');
    expect(logsHtml).toContain('x18 in last 10s');
    expect(logsHtml).not.toContain('keyspace lookup metrics sample');
    expect(logsHtml).toContain('Teaching model (not a benchmark)');

    const mZero = {
      rpsIn: 0,
      rpsOut: 0,
      errorRate: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      cpuPct: 0,
      poolPct: 0,
      queueDepth: 0,
      cacheHitRate: 0,
      saturationPct: 0,
      service: 'redis-cache',
      nodeId: 'cache-1',
      nodeType: 'CACHE'
    };
    const metricsHtml = renderToStaticMarkup(
      <MetricsPanel
        nodes={[{ id: 'cache-1', type: 'CACHE', tier: 1, count: 1 }]}
        metrics={{ nodeMetrics: { 'cache-1': mZero } }}
        nodeHistory={{ 'cache-1': [{ t: 1, ...mZero }] }}
        selectedNodeId="cache-1"
        onSelectNode={() => {}}
      />
    );
    expect(metricsHtml).toContain('Teaching model (not a benchmark)');
    expect(metricsHtml).toContain('data-zero-traffic-metrics="true"');
    expect(metricsHtml).toContain('Requests in: 0 requests per second');
    expect(metricsHtml).toContain('Hit rate: 0%');
    expect(metricsHtml).not.toMatch(/\b(unused|misplaced|dangling)\b/i);

    const canvasDegradedHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={{ id: 1, objective: 'Investigate degradation', guidance: [] }}
        nodes={[{ id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, x: 240, y: 185 }]}
        connections={[]}
        metrics={{ errorRate: 1, hasSPOF: true, latencyMs: 999, ingressRoots: ['lb-1'], nodeStatus: {} }}
        trafficProfile={{ read: 0.7, write: 0.3, static: 0, bot: 0 }}
        activeAlerts={[]}
        onOpenObservability={() => {}}
        defaultObjectiveOpen
      />
    );
    expect(canvasDegradedHtml).toContain('Degraded · Inspect Logs');
    expect(canvasDegradedHtml).not.toContain('Topology Warnings');

    // Bypass wire LB -> DB arcs cleanly around middle App Server card without badge colliding on card
    const bypassNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, x: 245, y: 185 },
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 4, x: 565, y: 185 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 885, y: 185 }
    ];
    const bypassConns = [
      { from: 'lb-1', to: 'db-1' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const bypassMetrics = solveNetworkTopology({
      nodes: bypassNodes,
      connections: bypassConns,
      targetRps: 8000,
      trafficProfile: { read: 0.85, write: 0.15, static: 0, bot: 0 }
    });
    const bypassSvg = renderToStaticMarkup(
      <ConnectionLines
        nodes={bypassNodes}
        connections={bypassConns}
        metrics={bypassMetrics}
        trafficProfile={{ read: 0.85, write: 0.15, static: 0, bot: 0 }}
      />
    );
    const labelMatches = [...bypassSvg.matchAll(/data-label-x="(-?\d+)" data-label-y="(-?\d+)"/g)];
    expect(labelMatches.length).toBeGreaterThanOrEqual(2);
    // First wire (lb-1 -> db-1) must curve well clear of srv-1 bounding box (y: 185..301)
    const bypassLabelY = Number(labelMatches[0][2]);
    expect(bypassLabelY < 175 || bypassLabelY > 305).toBe(true);
  });
});
