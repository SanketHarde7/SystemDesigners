import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  MOTION_PRESETS,
  getPresetDurations,
  getPresenceTransitionStyle
} from '../../constants/motion';
import { Presence } from '../../components/shared/Presence';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { SelectionSidePanel } from '../../components/inspector/SelectionSidePanel';
import { BottomDock } from '../../components/analytics/BottomDock';
import { Header } from '../../components/layout/Header';
import PredictionCardModal from '../../components/modals/PredictionCardModal';
import { MISSIONS } from '../../constants/levels';
import { sfx } from '../../engine/audioManager';

describe('Redesign Part 4: Purposeful Animations, Presence Exits, Undo & Modal/Health Transitions', () => {
  it('enforces exit faster than enter across all presets and 0ms instant transitions in Off mode', () => {
    for (const presetName of Object.keys(MOTION_PRESETS)) {
      const full = getPresetDurations(presetName, 'full');
      const calm = getPresetDurations(presetName, 'calm');
      const off = getPresetDurations(presetName, 'off');

      expect(full.enterMs).toBeGreaterThan(0);
      expect(full.exitMs).toBeGreaterThan(0);
      expect(full.exitMs).toBeLessThan(full.enterMs);
      expect(calm.exitMs).toBeLessThan(calm.enterMs);
      expect(off.enterMs).toBe(0);
      expect(off.exitMs).toBe(0);

      const enterStyle = getPresenceTransitionStyle(presetName, 'enter', 'full');
      const offStyle = getPresenceTransitionStyle(presetName, 'entered', 'off');
      expect(enterStyle.transition).toContain('opacity');
      expect(enterStyle.transition).toContain('transform');
      expect(enterStyle.transition).not.toMatch(/\b(width|height|top|left)\b/);
      expect(offStyle.transition).toBe('none');
    }
  });

  it('renders Presence wrapper cleanly when shown and hides immediately when closed', () => {
    const shownHtml = renderToStaticMarkup(
      <Presence show preset="popover" animationMode="full">
        <span>Visible content</span>
      </Presence>
    );
    const hiddenHtml = renderToStaticMarkup(
      <Presence show={false} preset="popover" animationMode="full">
        <span>Hidden content</span>
      </Presence>
    );
    const offHtml = renderToStaticMarkup(
      <Presence show preset="panelRight" animationMode="off">
        <span>Instant content</span>
      </Presence>
    );

    expect(shownHtml).toContain('data-presence-state="entered"');
    expect(shownHtml).toContain('Visible content');
    expect(hiddenHtml).toBe('');
    expect(offHtml).toContain('transition:none');
  });

  it('animates card entry with delayed ports, card exit, neutral selection ring, health blend, and breaker switch', () => {
    const srvNode = {
      id: 'srv-1',
      groupId: 'srv-1',
      type: 'SERVER',
      tier: 2,
      count: 1,
      x: 280,
      y: 160,
      circuitBreaker: true
    };
    const status = {
      loadRatio: 0.55,
      incomingRps: 550,
      hasWire: true,
      circuitBreakerEnabled: true,
      circuitBreakerState: 'OPEN'
    };

    const enteringHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isEntering status={status} animationMode="full" />
    );
    expect(enteringHtml).toContain('anim-card-enter');
    expect(enteringHtml).toContain('data-port-visible="false"');
    expect(enteringHtml).toContain('pointer-events-none');

    const exitingHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isExiting status={status} animationMode="full" />
    );
    expect(exitingHtml).toContain('anim-card-exit');
    expect(exitingHtml).toContain('data-card-exiting="true"');

    const selectedHtml = renderToStaticMarkup(
      <TurretNode node={srvNode} isSelected status={status} animationMode="full" />
    );
    expect(selectedHtml).toContain('data-port-visible="true"');
    expect(selectedHtml).toContain('ring-slate-200/75');
    expect(selectedHtml).toContain('data-testid="card-floating-toolbar"');
    expect(selectedHtml).toContain('transition-health');
    expect(selectedHtml).toContain('data-breaker-switch="OPEN"');
    expect(selectedHtml).toContain('rotate(-36deg)');
  });

  it('supports wire draw-in, wire fade-out, and selection-first deletion (never one-click delete)', () => {
    const nodes = [
      { id: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 240, y: 180 },
      { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, x: 540, y: 180 }
    ];
    const conns = [{ from: 'srv-1', to: 'db-1' }];
    const creatingSet = new Set(['srv-1->db-1']);
    const exitingSet = new Set(['srv-1->db-1']);

    const creatingHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={nodes}
        connections={conns}
        creatingEdgeKeys={creatingSet}
        metrics={{ edgeTraffic: {}, nodeStatus: {} }}
      />
    );
    expect(creatingHtml).toContain('anim-wire-create');
    expect(creatingHtml).toContain('data-wire-creating="true"');

    const exitingHtml = renderToStaticMarkup(
      <ConnectionLines
        nodes={nodes}
        connections={conns}
        exitingEdgeKeys={exitingSet}
        metrics={{ edgeTraffic: {}, nodeStatus: {} }}
      />
    );
    expect(exitingHtml).toContain('anim-wire-exit');
    expect(exitingHtml).toContain('data-wire-exiting="true"');

    const wireSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/battlefield/ConnectionLines.jsx'),
      'utf8'
    );
    expect(wireSrc).not.toMatch(/onRemoveConnection\s*\(/);
    expect(wireSrc).toContain('onSelectEdge');
  });

  it('animates SelectionSidePanel slide, BottomDock drawer, tab crossfades, Header menus, and modals', () => {
    const srvNode = { id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 240, y: 180 };
    const panelHtml = renderToStaticMarkup(
      <SelectionSidePanel
        selectedNode={srvNode}
        isOpen
        nodes={[srvNode]}
        metrics={{ nodeStatus: {}, nodeMetrics: {} }}
        budget={2000}
        currentCost={120}
        maxPower={100}
        currentPower={25}
      />
    );
    expect(panelHtml).toContain('data-testid="selection-side-panel"');
    expect(panelHtml).toContain('data-presence-state="entered"');
    expect(panelHtml).toContain('anim-tab-crossfade');

    const closedPanelHtml = renderToStaticMarkup(
      <SelectionSidePanel selectedNode={null} isOpen={false} nodes={[]} />
    );
    expect(closedPanelHtml).toBe('');

    const dockHtml = renderToStaticMarkup(
      <BottomDock
        expanded
        activeTab="logs"
        nodes={[srvNode]}
        liveSession={{ isRunning: false, simTimeSec: 0, history: [] }}
      />
    );
    expect(dockHtml).toContain('data-testid="bottom-dock-body"');
    expect(dockHtml).toContain('anim-tab-crossfade');

    const headerHtml = renderToStaticMarkup(
      <Header
        missions={MISSIONS}
        currentMission={0}
        metrics={{ totalCost: 120, totalPower: 25 }}
        defaultMoreOpen
      />
    );
    expect(headerHtml).toContain('data-testid="more-menu-dropdown"');
    expect(headerHtml).toContain('data-presence-state="entered"');

    const predModalHtml = renderToStaticMarkup(
      <PredictionCardModal
        isOpen
        mission={{
          predictionQuestion: {
            shortOptions: ['Timeout short', 'Retry storm', 'Cold cache']
          }
        }}
      />
    );
    expect(predModalHtml).toContain('anim-modal-backdrop');
    expect(predModalHtml).toContain('anim-modal-panel');
  });

  it('applies backdrop & panel animations to every modal file, wires Undo toast in App, and bans layout keyframes in CSS', () => {
    const modalDir = path.resolve(process.cwd(), 'src/components/modals');
    const modalFiles = fs.readdirSync(modalDir).filter(f => f.endsWith('.jsx'));
    expect(modalFiles.length).toBeGreaterThanOrEqual(10);
    for (const file of modalFiles) {
      const content = fs.readFileSync(path.join(modalDir, file), 'utf8');
      expect(content, `${file} missing anim-modal-backdrop`).toContain('anim-modal-backdrop');
      expect(content, `${file} missing anim-modal-panel`).toContain('anim-modal-panel');
    }

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    expect(appSrc).toContain('data-testid="undo-toast"');
    expect(appSrc).toContain('Card removed.');
    expect(appSrc).toContain('handleUndo');
    expect(typeof sfx.playDeploy).toBe('function');
    expect(() => sfx.playDeploy()).not.toThrow();

    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(cssSrc).toContain("[data-animation='off']");
    expect(cssSrc).toContain('transition-duration: 0ms !important');
    expect(cssSrc).toContain('.transition-health');

    // No @keyframes block may animate layout properties (width, height, top, left)
    const keyframeBlocks = [...cssSrc.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?^\})/gm)].map(m => m[1]);
    for (const block of keyframeBlocks) {
      expect(block).not.toMatch(/\b(width|height|top|left)\s*:/);
    }
  });
});
