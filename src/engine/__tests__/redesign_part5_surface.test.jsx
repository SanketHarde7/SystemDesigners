import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { MISSIONS } from '../../constants/levels';

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.jsx') || entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out;
}

describe('Redesign Part 5: Charcoal Surfaces, 1px Borders, Soft Shadows, Neutral Ring & Center Dot Grid', () => {
  it('defines vertical charcoal gradient, soft ambient shadows (no lip shadows), muted categories, and bright health tokens', () => {
    const tokensCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    expect(tokensCss).toContain('--bg-canvas-gradient:');
    expect(tokensCss).toContain('linear-gradient(180deg');
    expect(tokensCss).toContain('--bg-canvas-dot-center:');
    expect(tokensCss).toContain('--ring-selected:');
    expect(tokensCss).toContain('--status-ok: #22c55e');
    expect(tokensCss).toContain('--status-warn: #f59e0b');
    expect(tokensCss).toContain('--status-danger: #f43f5e');

    // No solid 2px/3px/4px/6px lip shadows left in tokens
    expect(tokensCss).not.toMatch(/0\s+[2346]px\s+0\s+#/);
  });

  it('has zero border-2 classes or solid Npx-offset lip shadows across components, styles, and App.jsx', () => {
    const targets = [
      ...collectSourceFiles(path.resolve(process.cwd(), 'src/components')),
      ...collectSourceFiles(path.resolve(process.cwd(), 'src/styles')),
      path.resolve(process.cwd(), 'src/index.css'),
      path.resolve(process.cwd(), 'src/App.jsx')
    ];

    for (const file of targets) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `${file} contains border-2 or border-[2px]`).not.toMatch(/\bborder-2\b|\bborder-\[2px\]/);
      expect(content, `${file} contains solid lip shadow`).not.toMatch(/0\s+[2346]px\s+0\s+(#|\$\{)/);
    }
  });

  it('renders vertical charcoal gradient background and center-brightened dot grid in CanvasGrid', () => {
    const html = renderToStaticMarkup(
      <CanvasGrid
        mission={MISSIONS[0]}
        nodes={[
          { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 260, y: 185 },
          { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 520, y: 185 }
        ]}
        connections={[{ from: 'srv-1', to: 'db-1' }]}
        metrics={{ netIncomingRps: 1200, nodeStatus: {} }}
        onSelectNode={() => {}}
      />
    );

    expect(html).toContain('--bg-canvas-gradient');
    expect(html).toContain('id="canvas-center-radial"');
    expect(html).toContain('id="canvas-center-dot-mask"');
    expect(html).toContain('data-canvas-center-grid="true"');
    expect(html).toContain('font-mono tabular-nums');
  });

  it('uses neutral selection ring, 1px card border, soft shadow variable, and tabular monospace numbers on TurretNode', () => {
    const node = { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 260, y: 185 };
    const html = renderToStaticMarkup(
      <TurretNode
        node={node}
        isSelected
        status={{ loadRatio: 0.45, incomingRps: 900, hasWire: true, maxConnections: 150, inFlightConnections: 40 }}
      />
    );

    expect(html).toContain('ring-2 ring-slate-200/75');
    expect(html).toContain('var(--shadow-card-active)');
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('border-2');
    // Selected state preserves category strip on left only, not overriding top/right/bottom border colors
    expect(html).not.toContain('border-top-color');
  });

  it('enforces tabular-nums and 1px border utilities in src/index.css', () => {
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(indexCss).toContain('font-variant-numeric: tabular-nums');
    expect(indexCss).toContain('border: 1px solid var(--border-card)');
    expect(indexCss).not.toContain('border: 1.5px solid');
  });
});
