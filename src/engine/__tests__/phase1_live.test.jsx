import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  createLiveSession,
  triggerLiveSpike,
  stepLiveSession
} from '../liveSession';
import { MISSIONS } from '../../constants/levels';
import { LiveTimelineBar } from '../../components/analytics/LiveTimelineBar';

describe('Phase 1: Live Simulation Mode', () => {
  it('Mission 5: Tier-1 queue fills during spike, drops writes when too small, then drains cleanly', () => {
    const m5 = MISSIONS.find(m => m.id === 5);
    const nodes = [
      ...m5.initialNodes,
      { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' }
    ];
    const connections = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'srv-1', to: 'db-1' },
      { from: 'srv-1', to: 'q-1' },
      { from: 'q-1', to: 'db-1' }
    ];

    let session = createLiveSession(m5);

    // 2s baseline -> 0 backlog, 0 drops
    for (let i = 0; i < 2; i++) {
      session = stepLiveSession(session, { mission: m5, nodes, connections }, 1).session;
    }
    expect(session.history[1].queueBacklog).toBe(0);
    expect(session.history[1].droppedWrites).toBe(0);
    expect(session.history[1].errorRate).toBe(0);

    // Trigger 8s traffic spike (1.85x) -> queue fills and overflows / drops writes!
    session = triggerLiveSpike(session, m5);
    for (let i = 0; i < 8; i++) {
      session = stepLiveSession(session, { mission: m5, nodes, connections }, 1).session;
    }
    const spikePoints = session.history.slice(2, 10);
    const peakBacklogDuringSpike = Math.max(...spikePoints.map(p => p.queueBacklog));
    const totalDroppedDuringSpike = spikePoints.reduce((s, p) => s + p.droppedWrites, 0);

    expect(peakBacklogDuringSpike).toBe(6000);
    expect(totalDroppedDuringSpike).toBeGreaterThan(0);
    expect(spikePoints[spikePoints.length - 1].errorRate).toBeGreaterThan(0);

    // After spike finishes (1.0x baseline: 3,060 enqueue < 3,800 DB drain) -> queue drains back to 0!
    for (let i = 0; i < 10; i++) {
      session = stepLiveSession(session, { mission: m5, nodes, connections }, 1).session;
    }
    const postSpikeTail = session.history[session.history.length - 1];
    expect(postSpikeTail.queueBacklog).toBe(0);
    expect(postSpikeTail.droppedWrites).toBe(0);
    expect(postSpikeTail.errorRate).toBe(0);
  });

  it('applies live design changes seamlessly mid-run and guarantees deterministic replay', () => {
    const m5 = MISSIONS.find(m => m.id === 5);
    const makeNodes = queueTier => [
      ...m5.initialNodes,
      { id: 'q-1', type: 'MESSAGE_QUEUE', tier: queueTier, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' }
    ];
    const connections = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'cache-1' },
      { from: 'srv-1', to: 'db-1' },
      { from: 'srv-1', to: 'q-1' },
      { from: 'q-1', to: 'db-1' }
    ];

    const runSequence = () => {
      let s = createLiveSession(m5);
      s = triggerLiveSpike(s, m5);
      // 3s on Tier 1 SQS (drops ingest writes and fills to 3,600)
      for (let i = 0; i < 3; i++) {
        s = stepLiveSession(s, { mission: m5, nodes: makeNodes(1), connections }, 1).session;
      }
      const beforeUpgradeDrops = s.history[s.history.length - 1].droppedWrites;
      expect(beforeUpgradeDrops).toBe(661);

      // Upgrade queue to Tier 2 mid-spike -> remaining 5s fill cleanly without drops!
      for (let i = 0; i < 5; i++) {
        s = stepLiveSession(s, { mission: m5, nodes: makeNodes(2), connections }, 1).session;
      }
      const afterUpgradePoint = s.history[s.history.length - 1];
      expect(afterUpgradePoint.droppedWrites).toBe(0);
      expect(afterUpgradePoint.errorRate).toBe(0);
      expect(afterUpgradePoint.queueBacklog).toBeGreaterThan(10000);
      expect(afterUpgradePoint.queueBacklog).toBeLessThanOrEqual(30000);
      return s;
    };

    const runA = runSequence();
    const runB = runSequence();
    expect(runA).toEqual(runB);
  });

  it('renders Run/Pause, Step 1s, Speed 1x/5x, Traffic Spike, Reset, and all 4 timelines', () => {
    const m5 = MISSIONS.find(m => m.id === 5);
    let session = createLiveSession(m5);
    session = triggerLiveSpike(session, m5);
    session = stepLiveSession(
      session,
      {
        mission: m5,
        nodes: m5.initialNodes,
        connections: m5.initialConnections
      },
      1
    ).session;

    const html = renderToStaticMarkup(
      <LiveTimelineBar liveSession={session} mission={m5} />
    );

    expect(html).toContain('Run');
    expect(html).toContain('Step 1 second');
    expect(html).toContain('1x speed');
    expect(html).toContain('Burst');
    expect(html).toContain('Reset');
    expect(html).toContain('Requests per second (RPS)');
    expect(html).toContain('Slowest 1% of requests (p99 latency)');
    expect(html).toContain('Failed requests percentage');
    expect(html).toContain('Waiting messages in queue');
  });
});
