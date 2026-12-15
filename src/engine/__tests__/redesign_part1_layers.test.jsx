import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { Header } from '../../components/layout/Header';
import { ComponentPaletteRail } from '../../components/arsenal/ComponentPaletteRail';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';
import { SelectionSidePanel } from '../../components/inspector/SelectionSidePanel';
import { BottomDock } from '../../components/analytics/BottomDock';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { MISSIONS } from '../../constants/levels';
import { SCENARIOS } from '../../constants/scenarios';
import { createEngineLogSource } from '../../engine/observability';

describe('Redesign Part 1: Three-layer workspace & semantic zoom', () => {
  it('renders Layer 1 top bar with only essential controls and moves tools/settings into More menu with zero Auto-Wire', () => {
    const html = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 440, totalPower: 55, latencyMs: 24, errorRate: 0 }}
        userLevel={{ level: 2, title: 'Systems Engineer', xp: 480 }}
        starsTotal={3}
        isSiegeRunning={false}
      />
    );
    expect(html).toContain('data-testid="layer1-topbar"');
    expect(html).toContain('data-testid="mission-selector-btn"');
    expect(html).toContain('data-testid="budget-power-pill"');
    expect(html).toContain('data-service-goal-chip="true"');
    expect(html).toContain('data-testid="test-design-btn"');
    expect(html).toContain('Test Design');
    expect(html).toContain('data-testid="more-menu-btn"');

    // No Auto-Wire button anywhere and clutter hidden until More opens
    expect(html).not.toContain('data-wire-btn="true"');
    expect(html).not.toContain('Auto-Wire');
    expect(html).not.toContain('data-testid="animation-mode-control"');

    const moreHtml = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 440, totalPower: 55, latencyMs: 24, errorRate: 0 }}
        userLevel={{ level: 2, title: 'Systems Engineer', xp: 480 }}
        starsTotal={3}
        defaultMoreOpen
      />
    );
    expect(moreHtml).toContain('data-testid="more-menu-dropdown"');
    expect(moreHtml).toContain('Tidy Diagram Layout');
    expect(moreHtml).toContain('System Overview and Coach');
    expect(moreHtml).toContain('Export Infrastructure Code');
    expect(moreHtml).toContain('data-testid="animation-mode-control"');
    expect(moreHtml).toContain('data-testid="sound-toggle-btn"');
  });

  it('renders slim left-side ComponentPaletteRail with 5 categories and Canvas Objective chip', () => {
    const railHtml = renderToStaticMarkup(
      <ComponentPaletteRail
        unlockedWeapons={['LOAD_BALANCER', 'SERVER', 'CACHE', 'MESSAGE_QUEUE', 'DATABASE']}
        onDeployWeapon={() => {}}
        budget={5000}
        currentCredits={400}
      />
    );
    ['network', 'compute', 'cache', 'messaging', 'storage'].forEach(cat => {
      expect(railHtml).toContain(`data-palette-category="${cat}"`);
    });
    expect(railHtml).toContain('Network');
    expect(railHtml).toContain('Compute');
    expect(railHtml).toContain('Cache');
    expect(railHtml).toContain('Queue');
    expect(railHtml).toContain('Storage');

    const scenario = SCENARIOS[0];
    const collapsedCanvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={scenario}
        nodes={scenario.initialNodes}
        connections={scenario.initialConnections}
        metrics={{ netIncomingRps: 450, latencyMs: 24, nodeStatus: {} }}
        trafficProfile={scenario.trafficProfile}
      />
    );
    expect(collapsedCanvasHtml).toContain('data-testid="objective-chip"');
    expect(collapsedCanvasHtml).not.toContain('data-testid="objective-popover"');
    expect(collapsedCanvasHtml).not.toContain('Auto-Fix Wires');

    const expandedCanvasHtml = renderToStaticMarkup(
      <CanvasGrid
        mission={scenario}
        nodes={scenario.initialNodes}
        connections={scenario.initialConnections}
        metrics={{ netIncomingRps: 450, latencyMs: 24, nodeStatus: {} }}
        trafficProfile={scenario.trafficProfile}
        defaultObjectiveOpen
      />
    );
    expect(expandedCanvasHtml).toContain('data-testid="objective-popover"');
    expect(expandedCanvasHtml).toContain(scenario.objective);
  });

  it('keeps Layer 2 right panel closed when unselected and opens on card OR wire selection with 4 clean tabs and zero raw JSON', () => {
    const closedHtml = renderToStaticMarkup(
      <SelectionSidePanel selectedNode={null} selectedEdge={null} nodes={[]} />
    );
    expect(closedHtml).toBe('');

    const srvNode = { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 };
    const dbNode = { id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 600, y: 180 };
    const logSource = createEngineLogSource();

    const cardPanelHtml = renderToStaticMarkup(
      <SelectionSidePanel
        selectedNode={srvNode}
        nodes={[srvNode, dbNode]}
        metrics={{
          nodeStatus: { 'srv-1': { loadRatio: 0.45 } },
          nodeMetrics: { 'srv-1': { nodeId: 'srv-1', nodeType: 'SERVER', service: 'app-server', rpsIn: 500, errorRate: 0 } }
        }}
        logSource={logSource}
        budget={3000}
        currentCost={300}
        activeTab="overview"
      />
    );
    expect(cardPanelHtml).toContain('data-selection-kind="card"');
    ['overview', 'behavior', 'metrics', 'logs'].forEach(t => {
      expect(cardPanelHtml).toContain(`data-testid="panel-tab-${t}"`);
    });
    expect(cardPanelHtml).not.toMatch(/\{"|raw json/i);

    const wirePanelHtml = renderToStaticMarkup(
      <SelectionSidePanel
        selectedEdge={{ from: 'srv-1', to: 'db-1', telemetry: { rps: 350, errorRate: 0.02, latencyMs: 18 } }}
        nodes={[srvNode, dbNode]}
        metrics={{
          edgeTraffic: { 'srv-1->db-1': { rps: 350, errorRate: 0.02, latencyMs: 18, kind: 'DB' } },
          nodeMetrics: { 'db-1': { nodeId: 'db-1', nodeType: 'DATABASE', service: 'sql-db', rpsIn: 350, errorRate: 0.02 } }
        }}
        logSource={logSource}
        budget={3000}
        currentCost={300}
      />
    );
    expect(wirePanelHtml).toContain('data-selection-kind="wire"');
    expect(wirePanelHtml).toContain('350/s');
    expect(wirePanelHtml).toContain('data-testid="remove-selected-wire-btn"');
  });

  it('renders Layer 3 BottomDock collapsed by default and expands to Charts, Logs, and Replay tabs', () => {
    const collapsedHtml = renderToStaticMarkup(
      <BottomDock
        liveSession={{ isRunning: false, simTimeSec: 12, history: [] }}
        mission={MISSIONS[0]}
        metrics={{ goodput: 950, latencyMs: 31 }}
      />
    );
    expect(collapsedHtml).toContain('data-dock-expanded="false"');
    expect(collapsedHtml).toContain('12 seconds');
    expect(collapsedHtml).toContain('950/s delivered');
    expect(collapsedHtml).not.toContain('data-testid="bottom-dock-body"');

    const expandedHtml = renderToStaticMarkup(
      <BottomDock
        liveSession={{ isRunning: false, simTimeSec: 12, history: [] }}
        mission={MISSIONS[0]}
        metrics={{ goodput: 950, latencyMs: 31 }}
        expanded
        activeTab="replay"
      />
    );
    expect(expandedHtml).toContain('data-dock-expanded="true"');
    expect(expandedHtml).toContain('data-testid="bottom-dock-body"');
    expect(expandedHtml).toContain('data-testid="dock-tab-charts"');
    expect(expandedHtml).toContain('data-testid="dock-tab-logs"');
    expect(expandedHtml).toContain('data-testid="dock-tab-replay"');
  });

  it('applies semantic zoom on cards: summary at 1x zoom, full internal visuals & floating toolbar on zoom >= 1.15 or selection', () => {
    const srvNode = { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 300, y: 180 };
    const status = { loadRatio: 0.5, isUnconnected: false, hasWire: true, maxConnections: 250 };

    const restHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isSelected={false} zoom={1} status={status} />
    );
    expect(restHtml).toContain('data-detail-level="summary"');
    expect(restHtml).toContain('Application Server');
    expect(restHtml).toContain('T2');
    expect(restHtml).toContain('Healthy 50%');
    expect(restHtml).toContain('data-cap-readout="true"');
    expect(restHtml).not.toContain('data-server-cores="true"');
    expect(restHtml).not.toContain('data-testid="card-floating-toolbar"');

    const zoomedHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isSelected={false} zoom={1.25} status={status} />
    );
    expect(zoomedHtml).toContain('data-detail-level="detailed"');
    expect(zoomedHtml).toContain('data-server-cores="true"');

    const selectedHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isSelected zoom={1} status={status} />
    );
    expect(selectedHtml).toContain('data-detail-level="detailed"');
    expect(selectedHtml).toContain('data-testid="card-floating-toolbar"');
    expect(selectedHtml).toContain('Behavior');
  });
});
