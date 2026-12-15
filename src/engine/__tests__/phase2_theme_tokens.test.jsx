import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import {
  COMPONENT_CATEGORIES,
  CATEGORY_LEGEND_ORDER,
  getCategoryToken,
  getComponentCategoryKey
} from '../../constants/themeTokens';
import { COMPONENT_SYMBOLS, ARCHITECTURE_STAGES } from '../../constants/architectureSymbols';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { MISSIONS } from '../../constants/levels';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { WeaponTray } from '../../components/arsenal/WeaponTray';
import { Header } from '../../components/layout/Header';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { SiegeReportModal } from '../../components/modals/SiegeReportModal';

describe('Phase 2: Centralized Design-Token Theme & Visual Structure', () => {
  it('defines centralized CSS custom properties in src/styles/tokens.css with deep dark base and 5 category hues (no neon/blur/purple-blue gradients)', () => {
    const tokensPath = path.resolve(process.cwd(), 'src/styles/tokens.css');
    const tokensCss = fs.readFileSync(tokensPath, 'utf8');

    expect(tokensCss).toContain('--bg-canvas:');
    expect(tokensCss).toContain('--bg-surface:');
    expect(tokensCss).toContain('--bg-surface-elevated:');
    expect(tokensCss).toContain('--radius-md:');
    expect(tokensCss).toContain('--space-3:');
    CATEGORY_LEGEND_ORDER.forEach(cat => {
      expect(tokensCss).toContain(`--cat-${cat}:`);
      expect(tokensCss).toContain(`--cat-${cat}-tint:`);
      expect(tokensCss).toContain(`--cat-${cat}-border:`);
    });
    expect(tokensCss).not.toMatch(/backdrop-filter|blur\(/i);

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(indexCss).toContain("./styles/tokens.css");
  });

  it('has zero glassmorphism (backdrop-blur) or legacy bright canvas washes left in components', () => {
    const componentsDir = path.resolve(process.cwd(), 'src/components');
    const files = [];
    const walk = dir => {
      fs.readdirSync(dir, { withFileTypes: true }).forEach(d => {
        const p = path.join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (d.name.endsWith('.js') || d.name.endsWith('.jsx')) files.push(p);
      });
    };
    walk(componentsDir);

    files.forEach(f => {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, `${f} contains backdrop-blur`).not.toContain('backdrop-blur');
      expect(text, `${f} still uses legacy light canvas #EDF1F7`).not.toContain('#EDF1F7');
      expect(text, `${f} still uses legacy light surface #FAF8F4`).not.toContain('#FAF8F4');
    });
  });

  it('drives cards, wires, palette items, and stages consistently from the 5 category hues', () => {
    Object.keys(WEAPON_REGISTRY).forEach(type => {
      const catKey = getComponentCategoryKey(type);
      expect(COMPONENT_CATEGORIES[catKey]).toBeDefined();
      const sym = COMPONENT_SYMBOLS[type];
      expect(sym).toBeDefined();
      expect(sym.category).toBe(catKey);
      expect(sym.accent).toBe(`var(--cat-${catKey})`);
    });

    expect(ARCHITECTURE_STAGES.length).toBe(5);

    const srvCardHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 400, y: 180 }}
        isSelected={false}
        status={{ loadRatio: 0.45 }}
      />
    );
    expect(srvCardHtml).toContain('data-category="compute"');
    expect(srvCardHtml).toContain('var(--cat-compute)');

    const cacheCardHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'cache-1', groupId: 'cache-1', type: 'CACHE', tier: 1, count: 1, x: 700, y: 180 }}
        isSelected={false}
        status={{ loadRatio: 0.35 }}
      />
    );
    expect(cacheCardHtml).toContain('data-category="cache"');
    expect(cacheCardHtml).toContain('var(--cat-cache)');

    const wiresHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={[
          { id: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 },
          { id: 'mq-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, x: 600, y: 180 },
          { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 900, y: 180 }
        ]}
        connections={[
          { from: 'srv-1', to: 'mq-1' },
          { from: 'mq-1', to: 'db-1' }
        ]}
        metrics={{ netIncomingRps: 500, edgeTraffic: {} }}
        renderLayer="wires"
      />
    );
    expect(wiresHtml).toContain('var(--cat-messaging)');
    expect(wiresHtml).toContain('var(--cat-storage)');

    const trayHtml = renderToStaticMarkup(
      <WeaponTray
        unlockedWeapons={Object.keys(WEAPON_REGISTRY)}
        onDeployWeapon={() => {}}
        currentCredits={0}
        currentPower={0}
        maxPower={1000}
        budget={5000}
      />
    );
    CATEGORY_LEGEND_ORDER.forEach(cat => {
      expect(trayHtml).toContain(`data-category-legend="${cat}"`);
    });
  });

  it('displays structured Level+XP progress bar, 3-cue Now/Next/Changed HUD, XP award, and keeps Teaching model label', () => {
    const m = MISSIONS[0];
    const headerHtml = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 300, totalPower: 50, latencyMs: 28 }}
        userLevel={{ level: 2, title: 'Systems Engineer', xp: 480, xpPct: 19 }}
        starsTotal={4}
        isSiegeRunning={false}
        defaultMoreOpen
      />
    );
    expect(headerHtml).toContain('data-now-status="true"');
    expect(headerHtml).toContain('data-xp-level="true"');
    expect(headerHtml).toContain('Level 2');
    expect(headerHtml).toContain('480 Experience Points');

    const canvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={m}
        nodes={m.initialNodes}
        connections={m.initialConnections}
        metrics={{ latencyMs: 32, serverLoad: 0.4, dbLoad: 0.3, netIncomingRps: 500 }}
        trafficProfile={m.trafficProfile}
        lastChangeDelta={{ label: 'Added Cache', summary: 'Lat 84ms -> 32ms', improved: true, ts: 1 }}
        defaultObjectiveOpen
      />
    );
    expect(canvasHtml).toContain('data-testid="objective-chip"');
    expect(canvasHtml).toContain('data-change-delta="true"');
    expect(canvasHtml).toContain('Added Cache: Lat 84ms -&gt; 32ms');
    expect(canvasHtml).toContain('Teaching model (not a benchmark)');

    const reportHtml = renderToStaticMarkup(
      <SiegeReportModal
        report={{
          success: true,
          grade: 'A',
          stars: 3,
          avgLatency: 28,
          waveResults: [{ wave: 1, testRps: 500, passed: true, latencyMs: 28, serverLoad: 0.4, dbLoad: 0.3 }],
          diagnostics: ['[PASS] SLA Benchmark Passed!']
        }}
        mission={m}
        isLastMission={false}
        lastChangeDelta={{ label: 'Scaled cluster', summary: 'Lat 75ms -> 28ms', improved: true }}
      />
    );
    expect(reportHtml).toContain('data-xp-awarded="true"');
    expect(reportHtml).toContain('+440 XP');
    expect(reportHtml).toContain('NOW:');
    expect(reportHtml).toContain('CHANGED:');
    expect(reportHtml).toContain('NEXT:');
    expect(reportHtml).toContain('Teaching model (not a benchmark)');
  });
});
