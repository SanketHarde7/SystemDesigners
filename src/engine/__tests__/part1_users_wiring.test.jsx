import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { USER_NODE_ID, buildGraphTopology } from '../graph';
import { solveNetworkTopology } from '../simulation';
import { expandNodesToCards, collapseGroupedNodes } from '../groups';
import { computeTidyPositions } from '../layout';
import { simulateObservabilityWindow } from '../liveSession';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';

describe('Part 1: Wire from & to the Users card via shared 4-sided handles', () => {
  it('renders 4 bidirectional handles on Users (CanvasGrid) and TurretNode using the same handle component', () => {
    const nodes = [
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 260, y: 185 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 580, y: 185 }
    ];
    const html = renderToStaticMarkup(
      <CanvasGrid
        mission={{ id: 'test', title: 'Test', objective: 'Obj', slos: { availability: 0.98, p99Ms: 260 }, budget: 1500 }}
        nodes={nodes}
        connections={[{ from: USER_NODE_ID, to: 'srv-1', fromPort: 'top', toPort: 'bottom' }, { from: 'srv-1', to: 'db-1' }]}
        metrics={{ offeredRps: 1000, netIncomingRps: 1000, errorRate: 0, latencyMs: 30, nodeStatus: {} }}
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );

    ['top', 'right', 'bottom', 'left'].forEach(port => {
      expect(html).toContain(`data-node-port="${USER_NODE_ID}:${port}"`);
      expect(html).toContain(`data-node-port="srv-1:${port}"`);
    });
    expect(html).not.toContain('<span aria-hidden="true" class="absolute -right-[8px]');

    const cardHtml = renderToStaticMarkup(
      <TurretNode node={nodes[0]} status={{ loadRatio: 0.5, isUnconnected: false, hasWire: true }} />
    );
    ['top', 'right', 'bottom', 'left'].forEach(port => {
      expect(cardHtml).toContain(`data-node-port="srv-1:${port}"`);
    });
  });

  it('draws explicit Users wires (including top/bottom/backward into Users) without duplicating implicit wires', () => {
    const nodes = [
      { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 260, y: 185 },
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 520, y: 185 }
    ];
    const conns = [
      { from: USER_NODE_ID, to: 'lb-1', fromPort: 'bottom', toPort: 'top' },
      { from: 'srv-1', to: USER_NODE_ID, fromPort: 'left', toPort: 'top' }
    ];
    const metrics = solveNetworkTopology({
      nodes,
      connections: conns,
      targetRps: 1200,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });

    const svgWires = renderToStaticMarkup(
      <ConnectionLines
        nodes={nodes}
        connections={conns}
        metrics={metrics}
        activeWire={{ fromId: USER_NODE_ID, fromPort: 'top', toX: 250, toY: 120 }}
        renderLayer="all"
      />
    );

    expect(svgWires).not.toContain('ingress-wire-');
    expect(svgWires).toContain('>0/s</text>');
    expect(svgWires).toContain('1.2k/s');
  });

  it('routes engine traffic strictly along explicit Users wires and detects backwards/cycle wires to Users', () => {
    const nodes = [
      { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, routingAlgo: 'LEAST_CONN' },
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 2, count: 1 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 2, count: 1 }
    ];

    // Forward Users -> lb-1 -> srv-1 -> db-1 passes cleanly
    const forwardRes = solveNetworkTopology({
      nodes,
      connections: [
        { from: USER_NODE_ID, to: 'lb-1', fromPort: 'right', toPort: 'left' },
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      targetRps: 1500,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });
    expect(forwardRes.ingressRoots).toEqual(['lb-1']);
    expect(forwardRes.edgeTraffic[`${USER_NODE_ID}->lb-1`].rps).toBe(1500);
    expect(forwardRes.hasBrokenPath).toBe(false);
    expect(forwardRes.errorRate).toBe(0);

    // Backwards wire srv-1 -> Users with no forward Users -> ... has 0 ingressRoots & Off Route status
    const backwardsRes = solveNetworkTopology({
      nodes: [nodes[1], nodes[2]],
      connections: [
        { from: 'srv-1', to: USER_NODE_ID, fromPort: 'left', toPort: 'right' },
        { from: 'srv-1', to: 'db-1' }
      ],
      targetRps: 1500,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });
    expect(backwardsRes.ingressRoots).toEqual([]);
    expect(backwardsRes.hasBrokenPath).toBe(true);
    expect(backwardsRes.nodeStatus['srv-1'].hasWire).toBe(true);

    // Closed cycle through Users -> lb-1 -> Users flags cycle cleanly and never emits banned wire words in logs
    const obsCycle = simulateObservabilityWindow({
      mission: { targetRps: 1000, trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 } },
      nodes,
      connections: [
        { from: USER_NODE_ID, to: 'lb-1' },
        { from: 'lb-1', to: USER_NODE_ID }
      ],
      ticks: 4,
      seed: 12
    });
    expect(obsCycle.lastMetrics.hasCycle).toBe(true);
    const cycleLogs = (obsCycle.logState?.entries || []).map(l => `${l.service} ${l.message}`).join('\n');
    expect(cycleLogs).not.toMatch(/__USERS__|wire|misconfigured/i);
  });

  it('preserves explicit Users wires across expandNodesToCards (save/load), collapseGroupedNodes, and Tidy layout', () => {
    const rawNodes = [
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 2, x: 260, y: 185 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 580, y: 185 }
    ];
    const rawConns = [
      { from: USER_NODE_ID, to: 'srv-1', fromPort: 'right', toPort: 'top' },
      { from: 'srv-1', to: 'db-1', fromPort: 'right', toPort: 'left' }
    ];

    const expanded = expandNodesToCards(rawNodes, rawConns);
    expect(expanded.connections.some(c => c.from === USER_NODE_ID && c.to === 'srv-1')).toBe(true);
    expect(expanded.connections.some(c => c.from === USER_NODE_ID && c.to === 'srv-1__c2')).toBe(true);

    const collapsed = collapseGroupedNodes(expanded.nodes, expanded.connections);
    expect(collapsed.logicalConnections.some(c => c.from === USER_NODE_ID && c.to === 'srv-1')).toBe(true);

    const pos = computeTidyPositions(expanded.nodes, { x: 16, y: 185 });
    expect(Object.keys(pos)).toHaveLength(3);
    // Serializing / parsing round-trip retains Users wires cleanly
    const parsed = JSON.parse(JSON.stringify({ nodes: expanded.nodes, connections: expanded.connections }));
    const res = solveNetworkTopology({
      nodes: parsed.nodes,
      connections: parsed.connections,
      targetRps: 1500,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });
    expect(res.netIncomingRps).toBe(1500);
    expect(res.nodeMetrics['srv-1'].rpsIn).toBe(750);
    expect(res.nodeMetrics['srv-1__c2'].rpsIn).toBe(750);

    // Explicit graph helper directly handles Users-only node count
    const g = buildGraphTopology([{ id: 'srv-1', type: 'SERVER' }], [{ from: USER_NODE_ID, to: 'srv-1' }]);
    expect(g.hasExplicitUserWires).toBe(true);
    expect(g.ingressRoots).toEqual(['srv-1']);
  });
});
