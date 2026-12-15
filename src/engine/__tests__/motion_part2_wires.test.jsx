import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  buildRenderedEdgeSpecs,
  computeWireStrokeWidth,
  evaluateWireHealth
} from '../../components/battlefield/wireGeometry';
import {
  allocateEdgeParticleBudgets,
  computeWireSpeedFromLatency,
  renderParticleFrame
} from '../../components/battlefield/trafficParticleEngine';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { NodePortHandles } from '../../components/battlefield/NodePortHandles';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';

describe('Part 2: Dynamic wire dots, health/thickness, idle dashed styling & hover/near handles', () => {
  it('scales dot density with RPS, dot speed inversely with real latency, fades failed sparks mid-wire, and bounces retries back', () => {
    const nodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, x: 200, y: 180 },
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 460, y: 120 },
      { id: 'srv-2', type: 'SERVER', tier: 2, count: 1, x: 460, y: 260 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 740, y: 180 }
    ];
    const conns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'lb-1', to: 'srv-2' },
      { from: 'srv-1', to: 'db-1' }
    ];

    const specs = buildRenderedEdgeSpecs({
      nodes,
      connections: conns,
      metrics: {
        netIncomingRps: 5000,
        latencyMs: 25,
        nodeStatus: {
          'lb-1': { p95Ms: 14, loadRatio: 0.25 },
          'srv-1': { p95Ms: 18, loadRatio: 0.45 },
          'srv-2': { p95Ms: 180, loadRatio: 0.85 },
          'db-1': { p95Ms: 220, errorRate: 0.35, loadRatio: 1.25 }
        },
        edgeTraffic: {
          'lb-1->srv-1': { rps: 4500, failedRps: 0, retryRps: 0, attemptMultiplier: 1 },
          'lb-1->srv-2': { rps: 450, failedRps: 0, retryRps: 0, attemptMultiplier: 1 },
          'srv-1->db-1': { rps: 2400, failedRps: 900, retryRps: 600, attemptMultiplier: 1.6 }
        }
      }
    });

    // Speed decreases monotonically with latency
    expect(computeWireSpeedFromLatency(15)).toBeGreaterThan(computeWireSpeedFromLatency(80));
    expect(computeWireSpeedFromLatency(80)).toBeGreaterThan(computeWireSpeedFromLatency(320));

    const budgets = allocateEdgeParticleBudgets(specs.explicitEdges, 'full', false);
    const highRpsEdge = budgets.find(b => b.edge.from === 'lb-1' && b.edge.to === 'srv-1');
    const lowRpsEdge = budgets.find(b => b.edge.from === 'lb-1' && b.edge.to === 'srv-2');
    const stormEdge = budgets.find(b => b.edge.from === 'srv-1' && b.edge.to === 'db-1');

    expect(highRpsEdge.particles.length).toBeGreaterThan(lowRpsEdge.particles.length);
    expect(highRpsEdge.speedPerSec).toBeGreaterThan(stormEdge.speedPerSec);
    expect(stormEdge.particles.some(p => p.kind === 'failed')).toBe(true);
    expect(stormEdge.particles.some(p => p.kind === 'retry')).toBe(true);

    // Inspect rendered spark & bounced retry strokes/arcs cleanly via 2D context recorder
    const strokes = [];
    const arcs = [];
    const recCtx = {
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      save() {},
      restore() {},
      translate() {},
      scale() {},
      beginPath() {},
      moveTo(x, y) { this._mx = x; this._my = y; },
      lineTo(x, y) { this._lx = x; this._ly = y; },
      stroke() { strokes.push({ color: this.strokeStyle, alpha: this.globalAlpha }); },
      arc(x, y, r) { arcs.push({ x, y, r, color: this.fillStyle, alpha: this.globalAlpha }); },
      fill() {}
    };
    for (let i = 0; i < 20; i++) {
      renderParticleFrame(recCtx, [stormEdge], i * 0.5);
    }
    expect(strokes.some(s => s.color === '#FB7185')).toBe(true); // Failed red spark mid-wire
    expect(strokes.some(s => s.color === '#FB7185' && s.alpha < 0.9)).toBe(true); // Fades out mid-wire
    expect(arcs.some(a => a.color === '#F97316')).toBe(true); // Orange bounce retry
  });

  it('colours wire by health status, scales thickness by RPS, and renders 0-traffic wire dim & dashed with no wording about right/wrong', () => {
    const wLow = computeWireStrokeWidth(150, 'healthy');
    const wHigh = computeWireStrokeWidth(8000, 'healthy');
    expect(wHigh).toBeGreaterThan(wLow);
    expect(computeWireStrokeWidth(0, 'zero')).toBeLessThan(wLow);

    expect(evaluateWireHealth({ rps: 0 }).healthStatus).toBe('zero');
    expect(evaluateWireHealth({ rps: 1000, latencyMs: 180 }).healthStatus).toBe('pressure');
    expect(evaluateWireHealth({ rps: 1000, failedRps: 300 }).healthStatus).toBe('failing');
    expect(
      evaluateWireHealth({ rps: 1000, defaultColor: 'var(--cat-compute)' }).color
    ).toBe('var(--cat-compute)');

    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 250, y: 180 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 560, y: 120 },
      { id: 'db-2', type: 'DATABASE', tier: 1, count: 1, x: 560, y: 260 }
    ];
    const conns = [
      { from: 'srv-1', to: 'db-1' },
      { from: 'srv-1', to: 'db-2' }
    ];
    const html = renderToStaticMarkup(
      <ConnectionLines
        nodes={nodes}
        connections={conns}
        metrics={{
          netIncomingRps: 2000,
          edgeTraffic: {
            'srv-1->db-1': { rps: 2000, failedRps: 0 }
            // srv-1->db-2 intentionally 0 traffic
          },
          nodeStatus: {
            'db-1': { loadRatio: 0.4, errorRate: 0, p95Ms: 25 },
            'db-2': { loadRatio: 0, errorRate: 0, p95Ms: 0 }
          }
        }}
        renderLayer="all"
      />
    );
    expect(html).toContain('data-wire-health="healthy"');
    expect(html).toContain('data-wire-health="zero"');
    expect(html).toContain('stroke-dasharray="5 5"');
    expect(html).toContain('>0/s</text>');
    expect(html).not.toMatch(/wrong|unused|idle|error path/i);
  });

  it('highlights nearest handle when dragging near and displays RPS, latency, and error % on wire hover with no ripple effects', () => {
    const portsHtml = renderToStaticMarkup(
      <NodePortHandles
        nodeId="db-1"
        canAcceptWire
        nearPort="left"
        onStartWire={() => {}}
        onCompleteWire={() => {}}
      />
    );
    expect(portsHtml).toContain('data-node-port="db-1:left"');
    expect(portsHtml).toContain('data-port-near="true"');
    expect(portsHtml).toContain('data-node-port="db-1:right"');
    expect(portsHtml).toContain('data-port-near="false"');
    expect(portsHtml).not.toContain('animate-ping');

    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 250, y: 180 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 560, y: 180 }
    ];
    const conns = [{ from: 'srv-1', to: 'db-1' }];
    const hoveredHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={{ id: 'test', slos: { availability: 0.98, p99Ms: 250 } }}
        nodes={nodes}
        connections={conns}
        metrics={{
          offeredRps: 1800,
          netIncomingRps: 1800,
          edgeTraffic: {
            'srv-1->db-1': { rps: 1800, failedRps: 360 }
          },
          nodeStatus: {
            'srv-1': { loadRatio: 0.7, errorRate: 0.2, p95Ms: 92 },
            'db-1': { loadRatio: 0.9, errorRate: 0.2, p95Ms: 92 }
          }
        }}
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(hoveredHtml).not.toContain('animate-ping');

    const tooltipHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={nodes}
        connections={conns}
        hoveredEdgeKey="srv-1-db-1-0"
        metrics={{
          netIncomingRps: 1800,
          edgeTraffic: {
            'srv-1->db-1': { rps: 1800, failedRps: 360 }
          },
          nodeStatus: {
            'db-1': { loadRatio: 0.9, errorRate: 0.2, p95Ms: 92 }
          }
        }}
        renderLayer="labels"
      />
    );
    expect(tooltipHtml).toContain('data-wire-tooltip="true"');
    expect(tooltipHtml).toContain('1.8k/s');
    expect(tooltipHtml).toContain('92 milliseconds');
    expect(tooltipHtml).toContain('20% errors');
  });
});
