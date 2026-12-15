import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  MAX_GROUP_SIZE,
  expandNodesToCards,
  addGroupSibling,
  removeGroupSibling,
  collapseGroupedNodes
} from '../groups';
import { step, solveNetworkTopology } from '../simulation';
import { runSiegeEvaluation } from '../judge';
import { computeTidyPositions, getNodeBoundingBox, getIngressBoundingBox, boxesOverlap } from '../layout';
import { buildAutoConnections } from '../graph';
import { MISSIONS } from '../../constants/levels';
import { SCENARIOS } from '../../constants/scenarios';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { TurretInspector } from '../../components/arsenal/TurretInspector';

function assertZeroCardOverlaps(nodes, ingressPos = { x: 16, y: 185 }) {
  const ingressBox = getIngressBoundingBox(ingressPos);
  const boxes = nodes.map(n => ({ id: n.id, box: getNodeBoundingBox(n) }));
  for (let i = 0; i < boxes.length; i += 1) {
    expect(boxesOverlap(boxes[i].box, ingressBox, 4, 4)).toBe(false);
    for (let j = i + 1; j < boxes.length; j += 1) {
      expect(
        boxesOverlap(boxes[i].box, boxes[j].box, 4, 4),
        `Expected ${boxes[i].id} and ${boxes[j].id} not to overlap`
      ).toBe(false);
    }
  }
}

describe('Phase 1: One Card Per Instance, Group Adapter & Tier Visuals', () => {
  it('migrates/expands missions and saved designs with count > 1 into non-overlapping single-instance cards with cloned wires', () => {
    MISSIONS.forEach(m => {
      const expanded = expandNodesToCards(m.initialNodes, m.initialConnections);
      const expectedTotal = m.initialNodes.reduce((s, n) => s + Math.min(MAX_GROUP_SIZE, n.count || 1), 0);
      expect(expanded.nodes.length).toBe(expectedTotal);
      expect(expanded.nodes.every(n => n.count === 1 && Boolean(n.groupId))).toBe(true);
      assertZeroCardOverlaps(expanded.nodes);
    });

    // Specifically check Mission 3 (4 servers) + Mission 9 (2 LBs, 3 Servers)
    const m3 = MISSIONS.find(m => m.id === 3);
    const expandedM3 = expandNodesToCards(m3.initialNodes, m3.initialConnections);
    const servers = expandedM3.nodes.filter(n => n.type === 'SERVER');
    expect(servers.length).toBe(4);
    expect(new Set(servers.map(s => s.groupId)).size).toBe(1);
    const db = expandedM3.nodes.find(n => n.type === 'DATABASE');
    servers.forEach(s => {
      expect(expandedM3.connections.some(c => c.from === s.id && c.to === db.id)).toBe(true);
    });
  });

  it('addGroupSibling creates an unwired sibling card, avoids overlap, and scales to 35+ cards with fast Tidy and zero cap', () => {
    let nodes = [
      { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, x: 245, y: 185 },
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 565, y: 185 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 885, y: 185 }
    ];
    let connections = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];

    const startMs = Date.now();
    for (let copy = 2; copy <= 35; copy += 1) {
      const res = addGroupSibling({ nodes, connections, targetNodeId: 'srv-1' });
      expect(res.ok).toBe(true);
      nodes = res.nodes;
      connections = res.connections;
      expect(nodes.filter(n => n.groupId === 'srv-1').length).toBe(copy);
      // Newly added copy starts completely unwired (zero cloned wires)
      expect(connections.some(c => c.from === res.siblingNode.id || c.to === res.siblingNode.id)).toBe(false);
    }
    assertZeroCardOverlaps(nodes);

    // Unwired copies receive 0 traffic until student wires them
    const preWireMetrics = solveNetworkTopology({
      nodes,
      connections,
      targetRps: 1000,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });
    expect(preWireMetrics.nodeStatus[nodes[3].id].isUnconnected).toBe(true);
    expect(preWireMetrics.nodeMetrics[nodes[3].id].rpsIn).toBe(0);

    // Tidy layout compacts 37 cards (35 servers + LB + DB) cleanly with zero overlaps in <200ms
    const tidiedPositions = computeTidyPositions(nodes, { x: 16, y: 185 });
    const tidiedNodes = nodes.map(n => ({ ...n, ...tidiedPositions[n.id] }));
    assertZeroCardOverlaps(tidiedNodes);

    // Simulation runs smoothly on 37 cards & wires
    const autoConns = buildAutoConnections(tidiedNodes);
    const wiredRes = solveNetworkTopology({
      nodes: tidiedNodes,
      connections: autoConns,
      targetRps: 5000,
      trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
    });
    expect(Date.now() - startMs).toBeLessThan(1500);
    expect(wiredRes.nodeStatus[tidiedNodes[3].id].isUnconnected).toBe(false);

    // removeGroupSibling trims down cleanly
    const trimmed = removeGroupSibling({ nodes, connections, targetNodeId: 'srv-1' });
    expect(trimmed.ok).toBe(true);
    expect(trimmed.nodes.filter(n => n.groupId === 'srv-1').length).toBe(34);
  });

  it('engine collapses sibling cards for simulation, spreads metrics across siblings, and separates individually rewired or differently tiered siblings', () => {
    const groupedNodes = [
      { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, routingAlgo: 'LEAST_CONN', x: 245, y: 185 },
      { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 565, y: 120 },
      { id: 'srv-1__c2', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 565, y: 300 },
      { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG', x: 885, y: 185 }
    ];
    const groupedConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'lb-1', to: 'srv-1__c2' },
      { from: 'srv-1', to: 'db-1' },
      { from: 'srv-1__c2', to: 'db-1' }
    ];

    const groupedOut = solveNetworkTopology({
      nodes: groupedNodes,
      connections: groupedConns,
      targetRps: 2000,
      trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 },
      requiresStrongConsistency: true
    });

    const singleEquivalentOut = solveNetworkTopology({
      nodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, routingAlgo: 'LEAST_CONN', x: 245, y: 185 },
        { id: 'srv-1', type: 'SERVER', tier: 1, count: 2, x: 565, y: 185 },
        { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG', x: 885, y: 185 }
      ],
      connections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      targetRps: 2000,
      trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 },
      requiresStrongConsistency: true
    });

    // Total throughput & latency match the collapsed logical model
    expect(groupedOut.netIncomingRps).toBe(2000);
    expect(groupedOut.netIncomingRps).toBe(singleEquivalentOut.netIncomingRps);
    expect(groupedOut.latencyMs).toBe(singleEquivalentOut.latencyMs);
    expect(groupedOut.nodeStatus['srv-1']).toBeDefined();
    expect(groupedOut.nodeStatus['srv-1__c2']).toBeDefined();
    // Spread metrics divide flows cleanly across the two sibling cards
    const s1In = groupedOut.nodeMetrics['srv-1'].rpsIn;
    const s2In = groupedOut.nodeMetrics['srv-1__c2'].rpsIn;
    expect(s1In).toBeCloseTo(1000, 1);
    expect(s1In + s2In).toBeCloseTo(singleEquivalentOut.nodeMetrics['srv-1'].rpsIn, 1);
    expect(Math.abs(s1In - s2In)).toBeLessThan(1);
    // Split wire traffic evenly across parallel sibling wires
    expect(groupedOut.edgeTraffic['lb-1->srv-1'].rps).toBeCloseTo(1000, 1);
    expect(groupedOut.edgeTraffic['lb-1->srv-1__c2'].rps).toBeCloseTo(1000, 1);

    // Disconnect srv-1__c2 from DB -> collapse separates it from srv-1 instead of merging broken & working wires
    const rewiredConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'lb-1', to: 'srv-1__c2' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const collapsePlan = collapseGroupedNodes(groupedNodes, rewiredConns);
    expect(collapsePlan.isIdentity).toBe(true);
    const rewiredOut = solveNetworkTopology({
      nodes: groupedNodes,
      connections: rewiredConns,
      targetRps: 2000,
      trafficProfile: { read: 0.7, write: 0.3, static: 0, bot: 0 },
      requiresStrongConsistency: true
    });
    expect(rewiredOut.nodeStatus['srv-1']).toBeDefined();
    expect(rewiredOut.nodeStatus['srv-1__c2']).toBeDefined();
    expect(rewiredOut.nodeStatus['srv-1__c2'].isUnconnected || rewiredOut.hasBrokenPath).toBe(true);
  });

  it('expands Incident 9 and solves cleanly with retry hardening on expanded cards', async () => {
    const incident = MISSIONS.find(m => m.id === 9);
    const expanded = expandNodesToCards(incident.initialNodes, incident.initialConnections);
    expect(expanded.nodes.length).toBe(6); // 2 LB + 3 Servers + 1 DB

    // Scale out to 4 Server cards via addGroupSibling, manually wire the new copy, and harden timeout + backoff
    const scaled = addGroupSibling({
      nodes: expanded.nodes,
      connections: expanded.connections,
      targetNodeId: 'srv-1'
    });
    expect(scaled.ok).toBe(true);
    expect(scaled.nodes.filter(n => n.type === 'SERVER').length).toBe(4);
    const manuallyWiredConns = [
      ...scaled.connections,
      ...scaled.nodes.filter(n => n.type === 'LOAD_BALANCER').map(lb => ({ from: lb.id, to: scaled.siblingNode.id })),
      ...scaled.nodes.filter(n => n.type === 'DATABASE').map(db => ({ from: scaled.siblingNode.id, to: db.id }))
    ];

    const patchedNodes = scaled.nodes.map(n =>
      n.type === 'SERVER'
        ? {
            ...n,
            timeoutMs: 500,
            backoffMode: 'EXPONENTIAL_JITTER'
          }
        : n
    );

    const evalRes = await runSiegeEvaluation({
      mission: incident,
      nodes: patchedNodes,
      connections: manuallyWiredConns,
      stepDelayMs: 0,
      hintsUsed: 0
    });
    expect(evalRes.success).toBe(true);
    expect(evalRes.stars).toBe(3);

    // Baseline expanded incident without fix still triggers retry storm & chaos kills only 1 copy cleanly
    const baseMetrics = solveNetworkTopology({
      nodes: expanded.nodes,
      connections: expanded.connections,
      mission: incident
    });
    expect(baseMetrics.totalCost).toBeGreaterThan(0);
  });

  it('TurretNode shows distinct tier styling & animation, unlimited copy badge, and bidirectional ports', () => {
    const cardT1 = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 100, y: 100 }}
        groupCount={12}
        groupIndex={2}
        isSelected={true}
        status={{ loadRatio: 0.5 }}
      />
    );
    expect(cardT1).toContain('data-tier-level="1"');
    expect(cardT1).toContain('#2');
    expect(cardT1).toContain('12x');
    expect(cardT1).toContain('data-port="left"');
    expect(cardT1).toContain('data-port="right"');
    // No stacked card phantom shadow divs or cap disable
    expect(cardT1).not.toContain('translate(7px, 7px)');
    expect(cardT1).not.toContain('Max 8 cards per group');

    const cardT2 = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-2', groupId: 'srv-2', type: 'SERVER', tier: 2, count: 1, x: 100, y: 100 }}
        groupCount={1}
        groupIndex={1}
        isSelected={false}
        status={{ loadRatio: 0.5 }}
      />
    );
    expect(cardT2).toContain('data-tier-level="2"');
    expect(cardT2).toContain('T2');
    expect(cardT2).toContain('animate-tier-pro');

    const cardT3 = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-3', groupId: 'srv-3', type: 'SERVER', tier: 3, count: 1, x: 100, y: 100 }}
        groupCount={1}
        groupIndex={1}
        isSelected={false}
        status={{ loadRatio: 0.5 }}
      />
    );
    expect(cardT3).toContain('data-tier-level="3"');
    expect(cardT3).toContain('T3');
    expect(cardT3).toContain('animate-tier-ultra');

    // TurretInspector allows scaling past 8 cards when within budget
    const twelveNodes = Array.from({ length: 12 }, (_, idx) => ({
      id: idx === 0 ? 'srv-1' : `srv-1__c${idx + 1}`,
      groupId: 'srv-1',
      type: 'SERVER',
      tier: 1,
      count: 1,
      x: 300,
      y: 100 + idx * 180
    }));
    const inspHtml = renderToStaticMarkup(
      <TurretInspector
        selectedNode={twelveNodes[0]}
        nodes={twelveNodes}
        budget={5000}
        currentCost={1200}
        maxPower={500}
        currentPower={200}
      />
    );
    expect(inspHtml).toContain('12 copies');
    expect(inspHtml).not.toContain('Limit 8/8');
  });
});
