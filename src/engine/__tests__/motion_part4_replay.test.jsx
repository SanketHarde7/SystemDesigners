import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { MISSIONS } from '../../constants/levels';
import { SCENARIOS } from '../../constants/scenarios';
import { runSiegeEvaluation } from '../judge';
import { evaluateScenario } from '../scenarios';
import { step } from '../simulation';
import * as simulationModule from '../simulation';
import {
  createReplayRecorder,
  getReplaySnapshotAt,
  getReplayLogsAt,
  getReplayNodeHistoryAt,
  MAX_REPLAY_SNAPSHOTS
} from '../replayRecorder';
import { ReplayScrubberBar } from '../../components/analytics/ReplayScrubberBar';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { MetricsPanel } from '../../components/observability/MetricsPanel';

describe('Part 4: Per-second replay recorder, bounded memory & scrubber restoration', () => {
  it('records per-second snapshots during test evaluation and restores exact second metrics, wires & logs without re-simulating', async () => {
    const cacheTrap = SCENARIOS.find(s => s.id === 'learn-cache-3-trap');
    expect(cacheTrap).toBeDefined();

    // Starter triggers synchronized key expiry stampede spike & failure in Stage 2 (t = 5s..8s)
    const result = evaluateScenario({
      scenario: cacheTrap,
      nodes: cacheTrap.initialNodes,
      connections: cacheTrap.initialConnections
    });

    expect(result.replay).toBeDefined();
    expect(result.replay.snapshots.length).toBe(10); // Stage 1 (4s) + Stage 2 (6s)
    expect(result.replay.markers.some(m => m.kind === 'spike')).toBe(true);
    expect(result.replay.markers.some(m => m.kind === 'failure')).toBe(true);

    // Classic judge evaluation also records replay with baseline + spike + recovery markers cleanly
    const m1 = MISSIONS[0];
    const siegeRes = await runSiegeEvaluation({
      mission: m1,
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 200, y: 185 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false, x: 420, y: 185 },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG', x: 660, y: 185 }
      ],
      connections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      stepDelayMs: 0
    });
    expect(siegeRes.replay.snapshots.length).toBe(3 + (m1.burstSeconds ?? 8) + (m1.sustainedSeconds ?? 15));
    expect(siegeRes.replay.markers.some(m => m.kind === 'spike')).toBe(true);

    // Spy on simulation.step: scrubbing must NOT invoke simulation again!
    const stepSpy = vi.spyOn(simulationModule, 'step');

    const calmSnap = getReplaySnapshotAt(result.replay, 1); // Stage 1 healthy second (t=2s)
    const stampedeSnap = getReplaySnapshotAt(result.replay, 5); // Stage 2 stampede second (t=6s)

    expect(calmSnap.second).toBe(2);
    expect(calmSnap.metrics.readsToDatabase).toBeLessThan(1000);
    expect(stampedeSnap.second).toBe(6);
    expect(stampedeSnap.metrics.readsToDatabase).toBeGreaterThan(3500);
    expect(stampedeSnap.metrics.dbLoad).toBeGreaterThan(1.5);

    const calmLogs = getReplayLogsAt(result.replay, 1);
    const stampedeLogs = getReplayLogsAt(result.replay, 5);
    expect(stampedeLogs.entries.some(l => l.code === 'cache_miss_spike')).toBe(true);
    expect(calmLogs.entries.some(l => l.code === 'cache_miss_spike')).toBe(false);

    const calmSeries = getReplayNodeHistoryAt(result.replay, 1);
    const stampedeSeries = getReplayNodeHistoryAt(result.replay, 5);
    expect(calmSeries['db-1'].length).toBe(2);
    expect(stampedeSeries['db-1'].length).toBe(6);

    // UI consumes exact snapshot metrics & history cleanly
    const wireAtStampede = renderToStaticMarkup(
      <ConnectionLines
        nodes={cacheTrap.initialNodes}
        connections={cacheTrap.initialConnections}
        metrics={stampedeSnap.metrics}
        renderLayer="wires"
      />
    );
    expect(wireAtStampede).toContain('data-wire-health="failing"');

    const metricsAtCalm = renderToStaticMarkup(
      <MetricsPanel
        nodes={cacheTrap.initialNodes}
        metrics={calmSnap.metrics}
        nodeHistory={calmSeries}
        selectedNodeId="db-1"
      />
    );
    expect(metricsAtCalm).toContain('postgres-db');
    expect(metricsAtCalm).toContain('916/s');
    expect(metricsAtCalm).toContain('Teaching model (not a benchmark)');
    expect(stepSpy).not.toHaveBeenCalled();
    stepSpy.mockRestore();
  });

  it('bounds snapshot, nodeHistory, and log memory strictly for arbitrarily long runs', () => {
    const recorder = createReplayRecorder(42, { maxSnapshots: MAX_REPLAY_SNAPSHOTS, maxLogs: 240 });
    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 1, count: 1 },
      { id: 'db-1', type: 'DATABASE', tier: 1, count: 1 }
    ];
    const sampleStep = step(
      null,
      {
        nodes,
        connections: [{ from: 'srv-1', to: 'db-1' }],
        targetRps: 2500,
        trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
      },
      1
    );

    for (let i = 0; i < 300; i++) {
      recorder.recordTick({
        metrics: sampleStep.metrics,
        nodes,
        offeredRps: 2500,
        stageIdx: 0,
        stageLabel: 'Long Run',
        faults: i === 50 ? { dbFailRate: 0.4 } : {}
      });
    }

    const replay = recorder.buildReplayData();
    expect(replay.snapshots.length).toBe(MAX_REPLAY_SNAPSHOTS);
    expect(replay.nodeSeries['srv-1'].length).toBe(MAX_REPLAY_SNAPSHOTS);
    expect(replay.logEntries.length).toBeLessThanOrEqual(240);
    // All surviving marker indices remain valid within bounds
    replay.markers.forEach(mk => {
      expect(mk.index).toBeGreaterThanOrEqual(0);
      expect(mk.index).toBeLessThan(replay.snapshots.length);
    });
  });

  it('renders ReplayScrubberBar with Play/Pause, slider range, and spike/failure/recovery markers', () => {
    const mIncident = MISSIONS.find(m => m.mode === 'INCIDENT');
    const recorder = createReplayRecorder(42);
    const nodes = mIncident.initialNodes;
    const conns = mIncident.initialConnections;

    // Simulate 3s normal -> 3s fault -> 3s recovery with protected retries
    const safeNodes = nodes.map(n =>
      n.type === 'SERVER' ? { ...n, circuitBreaker: true, timeoutMs: 350, maxRetries: 1, backoffMode: 'EXPONENTIAL_JITTER' } : n
    );
    let st = null;
    for (let sec = 0; sec < 9; sec++) {
      const fault = sec >= 3 && sec < 6 ? { dbSlowdownMs: 350 } : {};
      const rps = sec === 3 ? 2800 : 1400;
      const res = step(st, { nodes: safeNodes, connections: conns, targetRps: rps, trafficProfile: mIncident.trafficProfile, faults: fault }, 1);
      st = res.state;
      recorder.recordTick({
        metrics: res.metrics,
        nodes: safeNodes,
        offeredRps: rps,
        stageIdx: sec >= 3 && sec < 6 ? 1 : 0,
        stageLabel: sec < 3 ? 'Baseline' : sec < 6 ? 'Fault' : 'Recovery',
        faults: fault,
        isBurstStart: sec === 3
      });
    }
    const replay = recorder.buildReplayData();
    expect(replay.markers.some(m => m.kind === 'spike')).toBe(true);
    expect(replay.markers.some(m => m.kind === 'failure')).toBe(true);
    expect(replay.markers.some(m => m.kind === 'recovery')).toBe(true);

    const scrubberHtml = renderToStaticMarkup(
      <ReplayScrubberBar
        replay={replay}
        replayIdx={4}
        isPlaying={false}
        isActive
        onSelectSecond={() => {}}
        onTogglePlay={() => {}}
        onExitReplay={() => {}}
      />
    );
    expect(scrubberHtml).toContain('data-testid="replay-scrubber-bar"');
    expect(scrubberHtml).toContain('data-testid="replay-play-toggle"');
    expect(scrubberHtml).toContain('data-testid="replay-scrubber-slider"');
    expect(scrubberHtml).toContain('data-replay-marker="spike"');
    expect(scrubberHtml).toContain('data-replay-marker="failure"');
    expect(scrubberHtml).toContain('data-replay-marker="recovery"');
    expect(scrubberHtml).toContain('t=5s / 9s');
  });
});
