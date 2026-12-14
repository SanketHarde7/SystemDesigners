import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { CanvasGrid, deriveCanvasHealthTint } from '../../components/battlefield/CanvasGrid';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { renderSpikePulseFrame } from '../../components/battlefield/trafficParticleEngine';
import { buildRenderedEdgeSpecs } from '../../components/battlefield/wireGeometry';
import { MISSIONS } from '../../constants/levels';

describe('Part 5: Background health edge tint, grid parallax depth, alert dim focus & spike pulse', () => {
  const sampleNodes = [
    { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 250, y: 180 },
    { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 560, y: 180 }
  ];
  const sampleConns = [{ from: 'srv-1', to: 'db-1' }];

  it('derives background edge health tint (calm / pressure / outage) cleanly and renders static edge vignette without loops', () => {
    expect(deriveCanvasHealthTint({ errorRate: 0, dbLoad: 0.4, serverLoad: 0.3 }, [])).toBe('calm');
    expect(deriveCanvasHealthTint({ errorRate: 0.03, dbLoad: 0.85, serverLoad: 0.5 }, [])).toBe('pressure');
    expect(deriveCanvasHealthTint({ errorRate: 0.25, dbLoad: 1.4, serverLoad: 0.9 }, [])).toBe('outage');
    expect(deriveCanvasHealthTint({ hasBrokenPath: true }, [])).toBe('outage');

    const calmCanvas = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ errorRate: 0, dbLoad: 0.4, serverLoad: 0.4, latencyMs: 25, nodeStatus: {}, edgeTraffic: {} }}
        animationMode="full"
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(calmCanvas).toContain('data-health-edge-tint="calm"');

    const outageCanvas = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ errorRate: 0.4, dbLoad: 1.8, serverLoad: 1.2, latencyMs: 320, nodeStatus: {}, edgeTraffic: {} }}
        animationMode="full"
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(outageCanvas).toContain('data-health-edge-tint="outage"');
  });

  it('enables second parallax grid layer on pan in Full mode only, and hides it cleanly in Calm and Off', () => {
    const fullHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ errorRate: 0, nodeStatus: {}, edgeTraffic: {} }}
        animationMode="full"
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(fullHtml).toContain('id="deep-dot-grid"');
    expect(fullHtml).toContain('data-grid-depth="true"');

    const calmHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ errorRate: 0, nodeStatus: {}, edgeTraffic: {} }}
        animationMode="calm"
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(calmHtml).not.toContain('id="deep-dot-grid"');
    expect(calmHtml).not.toContain('data-grid-depth="true"');

    const offHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={sampleNodes}
        connections={sampleConns}
        metrics={{ errorRate: 0, nodeStatus: {}, edgeTraffic: {} }}
        animationMode="off"
        onSelectNode={() => {}}
        onMoveNode={() => {}}
      />
    );
    expect(offHtml).not.toContain('id="deep-dot-grid"');
    expect(offHtml).not.toContain('data-grid-depth="true"');
  });

  it('dims sibling cards softly during an alert focus without dimming the alerted node or moving camera', () => {
    const alertedNodeHtml = renderToStaticMarkup(
      <TurretNode
        node={sampleNodes[1]}
        isSelected={false}
        isDimmedByAlert={false}
        status={{ loadRatio: 1.35, isOverloaded: true, isUnconnected: false, hasWire: true }}
      />
    );
    expect(alertedNodeHtml).toContain('data-alert-dimmed="false"');

    const dimmedSiblingHtml = renderToStaticMarkup(
      <TurretNode
        node={sampleNodes[0]}
        isSelected={false}
        isDimmedByAlert
        status={{ loadRatio: 0.45, isOverloaded: false, isUnconnected: false, hasWire: true }}
      />
    );
    expect(dimmedSiblingHtml).toContain('data-alert-dimmed="true"');
    expect(dimmedSiblingHtml).toContain('opacity:0.48');
  });

  it('fires one single-shot pulse wave along active wires during a spike trigger and finishes cleanly', () => {
    const specs = buildRenderedEdgeSpecs({
      nodes: sampleNodes,
      connections: sampleConns,
      metrics: {
        netIncomingRps: 2000,
        edgeTraffic: {
          'srv-1->db-1': { rps: 2000, failedRps: 0 }
        },
        nodeStatus: {
          'srv-1': { userIngressRps: 2000, p95Ms: 25 },
          'db-1': { p95Ms: 30 }
        }
      }
    });

    const drawn = [];
    const ctx = {
      globalAlpha: 1,
      fillStyle: '',
      save() {},
      restore() {},
      translate() {},
      scale() {},
      beginPath() {},
      arc(x, y, r) { drawn.push({ x, y, r, color: this.fillStyle, alpha: this.globalAlpha }); },
      fill() {}
    };

    expect(renderSpikePulseFrame(ctx, specs.allEdges, 0)).toBe(0);
    const activePulseCount = renderSpikePulseFrame(ctx, specs.allEdges, 0.5);
    expect(activePulseCount).toBe(specs.allEdges.length);
    expect(drawn.some(d => d.color === '#FBBF24' && d.r > 4.5)).toBe(true);
    expect(renderSpikePulseFrame(ctx, specs.allEdges, 1.0)).toBe(0);
  });
});
