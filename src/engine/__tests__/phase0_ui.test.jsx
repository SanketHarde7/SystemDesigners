import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { TurretInspector } from '../../components/arsenal/TurretInspector';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';
import { AnalyticsPanel } from '../../components/analytics/AnalyticsPanel';
import { TrafficMixBar } from '../../components/shared/VisualSymbols';
import { MISSIONS } from '../../constants/levels';

describe('Phase 0 UI Verification', () => {
  it('displays single-primary SQL writes in both TurretNode and TurretInspector', () => {
    const dbNode = { id: 'db-1', type: 'DATABASE', tier: 1, count: 3, consistencyMode: 'STRONG', x: 400, y: 180 };
    const cardHtml = renderToStaticMarkup(
      <TurretNode node={dbNode} isSelected={false} status={{ loadRatio: 0.4 }} />
    );
    expect(cardHtml).toContain('4.8k reads');
    expect(cardHtml).toContain('700 writes');
    expect(cardHtml).not.toContain('2.1k W');

    const inspectorHtml = renderToStaticMarkup(
      <TurretInspector selectedNode={dbNode} budget={5000} currentCost={900} maxPower={500} currentPower={100} />
    );
    expect(inspectorHtml).toContain('4,800 reads per second');
    expect(inspectorHtml).toContain('700 writes per second');
    expect(inspectorHtml).not.toContain('2,100 writes');
  });

  it('renders wire labels in a higher SVG layer (z-[15]) than wires (z-0) and cards (z-10)', () => {
    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 100, y: 180 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 500, y: 180 }
    ];
    const conns = [{ from: 'srv-1', to: 'db-1' }];
    const metrics = {
      netIncomingRps: 1500,
      cacheHitRate: 0,
      edgeTraffic: { 'srv-1->db-1': { rps: 1500, kind: 'DB' } }
    };

    const wiresHtml = renderToStaticMarkup(
      <ConnectionLines nodes={nodes} connections={conns} metrics={metrics} renderLayer="wires" />
    );
    const labelsHtml = renderToStaticMarkup(
      <ConnectionLines nodes={nodes} connections={conns} metrics={metrics} renderLayer="labels" />
    );

    expect(wiresHtml).toContain('z-0');
    expect(wiresHtml).not.toContain('1.5k/s db');
    expect(labelsHtml).toContain('z-[15]');
    expect(labelsHtml).toContain('1.5k/s db');
  });

  it('renders queue backlog peak, dropped writes, and drained state plus teaching model notice', () => {
    const report = {
      success: true,
      grade: 'A',
      stars: 2,
      avgLatency: 41,
      waveResults: [
        {
          wave: 2,
          testRps: 12580,
          passed: true,
          latencyMs: 52,
          serverLoad: 0.45,
          dbLoad: 1.0,
          hasQueue: true,
          queueBacklogPeak: 14888,
          bufferCapacity: 30000,
          endBacklog: 14888,
          droppedWrites: 0
        },
        {
          wave: 3,
          testRps: 6120,
          passed: true,
          latencyMs: 32,
          serverLoad: 0.25,
          dbLoad: 1.0,
          hasQueue: true,
          queueBacklogPeak: 14888,
          bufferCapacity: 30000,
          endBacklog: 0,
          droppedWrites: 0
        }
      ],
      diagnostics: ['[PASS] SLA Benchmark Passed! Average peak latency maintained at 41ms across all 3 waves.']
    };

    const reportHtml = renderToStaticMarkup(
      <SiegeReportModal report={report} mission={MISSIONS[4]} isLastMission={false} />
    );
    expect(reportHtml).toContain('14,888');
    expect(reportHtml).toContain('30,000');
    expect(reportHtml).toContain('Drained (0)');
    expect(reportHtml).toContain('Teaching model');

    const analyticsHtml = renderToStaticMarkup(
      <AnalyticsPanel mission={MISSIONS[0]} nodes={MISSIONS[0].initialNodes} connections={MISSIONS[0].initialConnections} metrics={{ serverLoad: 0.5, dbLoad: 0.5, latencyMs: 25 }} />
    );
    expect(analyticsHtml).toContain('Teaching model');
  });

  it('uses a compact 2-column grid for 4-segment TrafficMixBar on Users card', () => {
    const mixHtml = renderToStaticMarkup(
      <TrafficMixBar
        trafficProfile={{ read: 0.45, write: 0.25, static: 0.18, bot: 0.12 }}
        compact
      />
    );
    expect(mixHtml).toContain('grid-cols-2');
    expect(mixHtml).toContain('Reads');
    expect(mixHtml).toContain('45%');
    expect(mixHtml).toContain('Bots');
    expect(mixHtml).toContain('12%');
  });
});
