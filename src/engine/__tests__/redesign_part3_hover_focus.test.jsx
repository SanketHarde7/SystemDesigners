import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { NodePortHandles } from '../../components/battlefield/NodePortHandles';
import { ComponentPaletteRail } from '../../components/arsenal/ComponentPaletteRail';
import fs from 'node:fs';
import path from 'node:path';

describe('Redesign Part 3: Hover, Focus, Snap & Wire Endpoint Feedback', () => {
  it('renders keyboard-focusable cards with hover summary tooltip and wire-endpoint soft highlight', () => {
    const srvNode = { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 };
    const status = { loadRatio: 0.62, incomingRps: 620, hasWire: true };

    const cardHtml = renderToStaticMarkup(
      <TurretNode
        node={srvNode}
        isSelected={false}
        isWireEndpointHighlight
        forceShowHoverTooltip
        status={status}
      />
    );
    expect(cardHtml).toContain('tabindex="0"');
    expect(cardHtml).toContain('card-interactive');
    expect(cardHtml).toContain('data-wire-endpoint-highlight="true"');
    expect(cardHtml).toContain('data-card-hover-tooltip="true"');
    expect(cardHtml).toContain('Healthy 62%');
    expect(cardHtml).toContain('Load 62%');
    expect(cardHtml).toContain('620 requests/second');
  });

  it('thickens hovered wires, exposes tooltip metrics, and triggers end-card highlight callbacks', () => {
    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 250, y: 180 },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 560, y: 180 }
    ];
    const conns = [{ from: 'srv-1', to: 'db-1' }];
    const metrics = {
      netIncomingRps: 1400,
      edgeTraffic: {
        'srv-1->db-1': { rps: 1400, failedRps: 70 }
      },
      nodeStatus: {
        'db-1': { loadRatio: 0.75, errorRate: 0.05, p95Ms: 48 }
      }
    };

    const restingHtml = renderToStaticMarkup(
      <ConnectionLines nodes={nodes} connections={conns} hoveredEdgeKey={null} metrics={metrics} />
    );
    const hoveredHtml = renderToStaticMarkup(
      <ConnectionLines nodes={nodes} connections={conns} hoveredEdgeKey="srv-1-db-1-0" metrics={metrics} />
    );

    expect(hoveredHtml).toContain('data-wire-hovered="true"');
    expect(hoveredHtml).toContain('data-wire-tooltip="true"');
    expect(hoveredHtml).toContain('48 milliseconds');
    expect(hoveredHtml).toContain('5% errors');

    const widthMatchesRest = [...restingHtml.matchAll(/stroke-width="([\d.]+)"/g)]
      .map(m => Number(m[1]))
      .filter(w => w !== 18);
    const widthMatchesHover = [...hoveredHtml.matchAll(/stroke-width="([\d.]+)"/g)]
      .map(m => Number(m[1]))
      .filter(w => w !== 18);
    expect(Math.max(...widthMatchesHover)).toBeGreaterThan(Math.max(...widthMatchesRest));
  });

  it('grows ports on hover/focus and shows a "Snap" hint pill on the nearest valid port', () => {
    const html = renderToStaticMarkup(
      <NodePortHandles nodeId="srv-1" canAcceptWire nearPort="left" />
    );
    expect(html).toContain('hover:scale-[1.3]');
    expect(html).toContain('focus-visible:scale-[1.3]');
    expect(html).toContain('data-port-near="true"');
    expect(html).toContain('data-port-snap-hint="true"');
    expect(html).toContain('>Snap<');
  });

  it('renders delayed palette item explanations and global keyboard focus-visible + instant-off CSS rules', () => {
    const paletteHtml = renderToStaticMarkup(
      <ComponentPaletteRail
        unlockedWeapons={['CACHE']}
        onDeployWeapon={() => {}}
        defaultExpandedAll
        forceHoveredWeaponId="CACHE"
      />
    );
    expect(paletteHtml).toContain('hover:-translate-y-0.5');
    expect(paletteHtml).toContain('data-palette-delayed-tooltip="CACHE"');
    expect(paletteHtml).toContain('Stores frequently read answers in fast memory');

    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain(':focus-visible');
    expect(css).toContain(".card-interactive:hover");
    expect(css).toContain("[data-animation='off']");
  });
});
