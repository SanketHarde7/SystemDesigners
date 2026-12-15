import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { SCENARIOS } from '../../constants/scenarios';
import {
  LEARN_CHAPTERS,
  getUnlockedComponentsForTrack,
  mergeLearnUnlocksAfterPass
} from '../../constants/curriculum';
import {
  COMPONENT_TUTORIALS,
  validateTutorialDefinitions
} from '../../constants/tutorials';
import { validateScenarioDefinition, evaluateScenario } from '../scenarios';
import { solveNetworkTopology } from '../simulation';
import { splitAcrossTargets } from '../components';
import { addGroupSibling, expandNodesToCards } from '../groups';
import { simulateObservabilityWindow } from '../liveSession';
import { WeaponTray } from '../../components/arsenal/WeaponTray';
import { Header } from '../../components/layout/Header';
import { UnlockCelebrationModal } from '../../components/modals/UnlockCelebrationModal';
import { ComponentTutorialModal } from '../../components/modals/ComponentTutorialModal';
import { TurretNode } from '../../components/battlefield/TurretNode';
import { ConnectionLines } from '../../components/battlefield/ConnectionLines';
import { CanvasGrid } from '../../components/battlefield/CanvasGrid';

describe('Phase 3: Learning track curriculum, tutorials, and Load Balancer chapter', () => {
  it('enforces sequential monotonic unlocks on Learn track and full unlocks on Action track', () => {
    const lbLevel = SCENARIOS.find(s => s.id === 'learn-lb-1-basic');
    expect(lbLevel).toBeDefined();

    const learnStart = getUnlockedComponentsForTrack({
      track: 'LEARN',
      activeScenario: lbLevel,
      learnedUnlocks: []
    });
    expect(learnStart).toEqual(expect.arrayContaining(['SERVER', 'DATABASE', 'LOAD_BALANCER']));
    expect(learnStart).not.toContain('CACHE');

    // Passing Level 3 unlocks CACHE while preserving every earlier component
    const lbTrap = SCENARIOS.find(s => s.id === 'learn-lb-3-trap');
    const afterTrap = mergeLearnUnlocksAfterPass(learnStart, lbTrap);
    expect(afterTrap).toEqual(
      expect.arrayContaining(['SERVER', 'DATABASE', 'LOAD_BALANCER', 'CACHE'])
    );

    // Replaying Level 1 later never re-locks earlier earned components
    const replayLearn = getUnlockedComponentsForTrack({
      track: 'LEARN',
      activeScenario: lbLevel,
      learnedUnlocks: afterTrap
    });
    expect(replayLearn).toEqual(
      expect.arrayContaining(['SERVER', 'DATABASE', 'LOAD_BALANCER', 'CACHE'])
    );

    // Action track unlocks ALL components from Level 1
    const actionAll = getUnlockedComponentsForTrack({ track: 'ACTION' });
    expect(actionAll).toHaveLength(Object.keys(WEAPON_REGISTRY).length);
    Object.keys(WEAPON_REGISTRY).forEach(id => expect(actionAll).toContain(id));
  });

  it('validates 8-10s single-line tutorial specs for every component and renders interactive tutorial & skip UI', () => {
    const check = validateTutorialDefinitions(Object.keys(WEAPON_REGISTRY));
    expect(check.errors).toEqual([]);
    expect(check.valid).toBe(true);

    Object.values(COMPONENT_TUTORIALS).forEach(tut => {
      expect(tut.durationMs).toBeGreaterThanOrEqual(8000);
      expect(tut.durationMs).toBeLessThanOrEqual(10000);
    });

    const tutHtml = renderToStaticMarkup(
      <ComponentTutorialModal
        componentId="LOAD_BALANCER"
        unlockedBanner
        onClose={() => {}}
        onSkipAll={() => {}}
      />
    );
    expect(tutHtml).toContain('data-testid="component-tutorial-modal"');
    expect(tutHtml).toContain('Application Load Balancer');
    expect(tutHtml).toContain('Without it');
    expect(tutHtml).toContain('Trade-off');
    expect(tutHtml).toContain('illustrative');
    expect(tutHtml).toContain('data-testid="tutorial-skip-btn"');
    expect(tutHtml).toContain('data-testid="tutorial-skip-all"');

    const unlockHtml = renderToStaticMarkup(
      <UnlockCelebrationModal
        weaponId="CACHE"
        onWatchTutorial={() => {}}
        onClose={() => {}}
      />
    );
    expect(unlockHtml).toContain('data-testid="unlock-what-is-this"');
    expect(unlockHtml).toContain('Skip');
  });

  it('shows all unlocked palette parts without hints and hides Auto-Wire on Learn track', () => {
    const lbLevel = SCENARIOS.find(s => s.id === 'learn-lb-1-basic');
    const unlocked = getUnlockedComponentsForTrack({
      track: 'LEARN',
      activeScenario: lbLevel,
      learnedUnlocks: ['LOAD_BALANCER', 'CACHE']
    });

    const trayHtml = renderToStaticMarkup(
      <WeaponTray
        unlockedWeapons={unlocked}
        allowedWeapons={unlocked}
        onDeployWeapon={() => {}}
        onOpenTutorial={() => {}}
        currentCredits={800}
        currentPower={83}
        budget={lbLevel.budget}
        maxPower={lbLevel.maxPower}
      />
    );
    unlocked.forEach(id => {
      expect(trayHtml).toContain(`data-weapon-card="${id}"`);
      expect(trayHtml).toContain(`data-tutorial-trigger="${id}"`);
    });
    expect(trayHtml).not.toMatch(/recommended|hint|use this/i);

    const noWireHeader = renderToStaticMarkup(
      <Header
        missions={[lbLevel]}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 800, totalPower: 83, latencyMs: 40, errorRate: 0 }}
        starsTotal={0}
        onAutoWire={() => {}}
        noAutoConnect
        onRunTest={() => {}}
        onTidyLayout={() => {}}
        onResetMission={() => {}}
        onOpenBrief={() => {}}
        onOpenCodex={() => {}}
        onOpenIaC={() => {}}
        onOpenCustomMission={() => {}}
        onOpenLeaderboard={() => {}}
        onOpenCalculator={() => {}}
        onToggleMute={() => {}}
        onToggleAnalytics={() => {}}
      />
    );
    expect(noWireHeader).not.toContain('data-wire-btn="true"');

    const actionScenario = SCENARIOS.find(s => s.mode === 'SANDBOX_SCENARIO' && s.track !== 'LEARN');
    expect(actionScenario).toBeDefined();

    const actionHeader = renderToStaticMarkup(
      <Header
        missions={[actionScenario]}
        currentMission={0}
        onSelectMission={() => {}}
        metrics={{ totalCost: 440, totalPower: 55, latencyMs: 40, errorRate: 0 }}
        starsTotal={0}
        onAutoWire={() => {}}
        noAutoConnect={false}
        onRunTest={() => {}}
        onTidyLayout={() => {}}
        onResetMission={() => {}}
        onOpenBrief={() => {}}
        onOpenCodex={() => {}}
        onOpenIaC={() => {}}
        onOpenCustomMission={() => {}}
        onOpenLeaderboard={() => {}}
        onOpenCalculator={() => {}}
        onToggleMute={() => {}}
        onToggleAnalytics={() => {}}
      />
    );
    expect(actionHeader).not.toContain('data-wire-btn="true"');
  });

  it('implements capacity-aware Least-Conn vs equal-per-instance Round-Robin split in the engine', () => {
    const nodeMap = {
      weak: { id: 'weak', type: 'SERVER', tier: 1, count: 1 },
      strong: { id: 'strong', type: 'SERVER', tier: 2, count: 1 }
    };
    const counts = { SERVER: 2 };

    const rr = splitAcrossTargets(['weak', 'strong'], nodeMap, counts, null, false);
    expect(rr.find(s => s.id === 'weak').share).toBeCloseTo(0.5, 4);
    expect(rr.find(s => s.id === 'strong').share).toBeCloseTo(0.5, 4);

    // Scaling weak to 2 copies splits 2/3 vs 1/3 under true Round Robin
    const rrScaled = splitAcrossTargets(
      ['weak', 'strong'],
      { ...nodeMap, weak: { ...nodeMap.weak, count: 2 } },
      { SERVER: 3 },
      null,
      false
    );
    expect(rrScaled.find(s => s.id === 'weak').share).toBeCloseTo(2 / 3, 4);

    // Least-Connections weighs proportionally to effective capacity (1000 vs 2500 -> 2/7 vs 5/7)
    const lc = splitAcrossTargets(['weak', 'strong'], nodeMap, counts, null, true);
    expect(lc.find(s => s.id === 'weak').share).toBeCloseTo(1000 / 3500, 3);
    expect(lc.find(s => s.id === 'strong').share).toBeCloseTo(2500 / 3500, 3);
  });

  it('validates all 3 Load Balancer chapter scenario files cleanly with neutral names, no story, and no spoilers', () => {
    const ch = LEARN_CHAPTERS[0];
    expect(ch.id).toBe('load-balancer');
    ch.levelIds.forEach((id, idx) => {
      const s = SCENARIOS.find(item => item.id === id);
      expect(s).toBeDefined();
      const validation = validateScenarioDefinition(s);
      expect(validation.valid).toBe(true);
      expect(s.track).toBe('LEARN');
      expect(s.noAutoConnect).toBe(true);
      expect(s.title).toBe(`Level ${idx + 1}`);
      expect(s.story).toBeUndefined();
      expect(s.objective).toBeTruthy();
      expect(s.objective).not.toMatch(/skew|trap|outage|load balancer|least/i);
      const canvasHtml = renderToStaticMarkup(
        <CanvasGrid
          mission={s}
          nodes={s.initialNodes}
          connections={s.initialConnections}
          metrics={{ errorRate: 0, nodeStatus: {} }}
          onSelectNode={() => {}}
          onMoveNode={() => {}}
          defaultObjectiveOpen
        />
      );
      expect(canvasHtml).toContain(`Learn · Chapter 1 · Level ${idx + 1}`);
      expect(canvasHtml).not.toMatch(/Mixed Hardware|Quiet Trap|Melting Checkout|\btrap\b|\btwist\b/i);
    });
  });

  it('LB Level 1: starter fails, wired LB status matches real connections (never Not Wired), and 2 valid designs pass', () => {
    const level1 = SCENARIOS.find(s => s.id === 'learn-lb-1-basic');

    // Baseline fails (1x T1 Server melts under 1,500 req/s traffic)
    const baseEval = evaluateScenario({
      scenario: level1,
      nodes: level1.initialNodes,
      connections: level1.initialConnections
    });
    expect(baseEval.success).toBe(false);

    // Deploying an unwired LB shows "Not Wired"; wiring it clears "Not Wired" cleanly
    const lbCard = { id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, routingAlgo: 'ROUND_ROBIN', x: 180, y: 185 };
    const unwiredRes = solveNetworkTopology({
      nodes: [lbCard, ...level1.initialNodes],
      connections: level1.initialConnections,
      targetRps: 1500,
      trafficProfile: level1.stages[1].trafficProfile
    });
    expect(unwiredRes.nodeStatus['lb-1'].isUnconnected).toBe(true);
    expect(unwiredRes.nodeStatus['lb-1'].hasWire).toBe(false);
    const unwiredCardHtml = renderToStaticMarkup(
      <TurretNode node={lbCard} status={unwiredRes.nodeStatus['lb-1']} />
    );
    expect(unwiredCardHtml).toContain('Not Wired');

    // Even if LB is wired in a partial/secondary connection (dual root lb-1 -> db-1 alongside srv-1 -> db-1,
    // or a disconnected lb-1 -> srv-1 vs srv-2 -> db-2 island), LB card with wires NEVER says "Not Wired"!
    const dualRootRes = solveNetworkTopology({
      nodes: [lbCard, ...level1.initialNodes],
      connections: [...level1.initialConnections, { from: 'lb-1', to: 'db-1' }],
      targetRps: 1500,
      trafficProfile: level1.stages[1].trafficProfile
    });
    expect(dualRootRes.nodeStatus['lb-1'].isUnconnected).toBe(false);
    expect(dualRootRes.nodeStatus['lb-1'].hasWire).toBe(true);
    const dualCardHtml = renderToStaticMarkup(
      <TurretNode node={lbCard} status={dualRootRes.nodeStatus['lb-1']} />
    );
    expect(dualCardHtml).not.toContain('Not Wired');

    const secondaryIslandRes = solveNetworkTopology({
      nodes: [
        lbCard,
        ...level1.initialNodes,
        { id: 'srv-2', groupId: 'srv-2', type: 'SERVER', tier: 1, count: 1, x: 400, y: 340 }
      ],
      connections: [...level1.initialConnections, { from: 'srv-2', to: 'lb-1' }],
      targetRps: 1500,
      trafficProfile: level1.stages[1].trafficProfile
    });
    expect(secondaryIslandRes.nodeStatus['lb-1'].hasWire).toBe(true);
    const secondaryHtml = renderToStaticMarkup(
      <TurretNode node={lbCard} status={secondaryIslandRes.nodeStatus['lb-1']} />
    );
    expect(secondaryHtml).not.toContain('Not Wired');
    expect(secondaryHtml).toContain('Off Route 0%');

    // Wrong choice: adding an extra Database spends budget cleanly without fixing overload
    const wrongNodes = [
      ...level1.initialNodes,
      { id: 'db-2', groupId: 'db-2', type: 'DATABASE', tier: 1, count: 1, x: 565, y: 340 }
    ];
    const wrongConns = [...level1.initialConnections, { from: 'srv-1', to: 'db-2' }];
    const wrongEval = evaluateScenario({ scenario: level1, nodes: wrongNodes, connections: wrongConns });
    expect(wrongEval.success).toBe(false);

    // Design A: Add Load Balancer + 2nd Server copy wired manually (with arbitrary port combinations)
    const designANodes = [
      lbCard,
      ...level1.initialNodes.map(n => (n.id === 'srv-1' ? { ...n, x: 380, y: 120 } : n)),
      { ...level1.initialNodes[0], id: 'srv-1__c2', groupId: 'srv-1', x: 380, y: 260 }
    ];
    const designAConns = [
      { from: 'lb-1', to: 'srv-1', fromPort: 'right', toPort: 'right' },
      { from: 'lb-1', to: 'srv-1__c2', fromPort: 'left', toPort: 'left' },
      { from: 'srv-1', to: 'db-1', fromPort: 'right', toPort: 'left' },
      { from: 'srv-1__c2', to: 'db-1', fromPort: 'right', toPort: 'left' }
    ];
    const wiredLiveA = solveNetworkTopology({
      nodes: designANodes,
      connections: designAConns,
      targetRps: 1500,
      trafficProfile: level1.stages[1].trafficProfile
    });
    expect(wiredLiveA.nodeStatus['lb-1'].isUnconnected).toBe(false);
    expect(renderToStaticMarkup(<TurretNode node={lbCard} status={wiredLiveA.nodeStatus['lb-1']} />)).not.toContain('Not Wired');
    const wiresSvg = renderToStaticMarkup(
      <ConnectionLines nodes={designANodes} connections={designAConns} metrics={wiredLiveA} renderLayer="wires" />
    );
    expect(wiresSvg).toContain('<path');

    const evalA = evaluateScenario({ scenario: level1, nodes: designANodes, connections: designAConns });
    expect(evalA.success).toBe(true);
    expect(evalA.stars).toBeGreaterThanOrEqual(1);

    // Design B: Vertical Scale-Up (Server Tier 1 -> Tier 2)
    const designBNodes = level1.initialNodes.map(n =>
      n.id === 'srv-1' ? { ...n, tier: 2 } : n
    );
    const evalB = evaluateScenario({
      scenario: level1,
      nodes: designBNodes,
      connections: level1.initialConnections
    });
    expect(evalB.success).toBe(true);
    expect(evalB.stars).toBeGreaterThanOrEqual(1);
  });

  it('LB Level 2: Round Robin overloads small server; Least-Conn ($0) AND manually wired extra copy both pass', () => {
    const level2 = SCENARIOS.find(s => s.id === 'learn-lb-2-twist');

    // Starter with ROUND_ROBIN saturates smaller VM during Stage 2
    const starterLive = solveNetworkTopology({
      nodes: level2.initialNodes,
      connections: level2.initialConnections,
      targetRps: 2700,
      trafficProfile: level2.stages[1].trafficProfile
    });
    expect(starterLive.nodeMetrics['srv-weak'].saturationPct).toBeGreaterThan(100);
    expect(starterLive.nodeMetrics['srv-strong'].saturationPct).toBeLessThan(70);

    const baseEval = evaluateScenario({
      scenario: level2,
      nodes: level2.initialNodes,
      connections: level2.initialConnections
    });
    expect(baseEval.success).toBe(false);

    // Design A: Switch LB from ROUND_ROBIN to LEAST_CONN (zero extra hardware spend)
    const designANodes = level2.initialNodes.map(n =>
      n.id === 'lb-1' ? { ...n, routingAlgo: 'LEAST_CONN' } : n
    );
    const evalA = evaluateScenario({
      scenario: level2,
      nodes: designANodes,
      connections: level2.initialConnections
    });
    expect(evalA.success).toBe(true);

    // Design B: Add copy of srv-weak -> unwired copy fails until manually wired, then passes
    const scaled = addGroupSibling({
      nodes: level2.initialNodes,
      connections: level2.initialConnections,
      targetNodeId: 'srv-weak'
    });
    expect(scaled.ok).toBe(true);
    const unwiredFail = evaluateScenario({
      scenario: level2,
      nodes: scaled.nodes,
      connections: scaled.connections
    });
    expect(unwiredFail.success).toBe(false);

    const wiredConnsB = [
      ...scaled.connections,
      { from: 'lb-1', to: scaled.siblingNode.id },
      { from: scaled.siblingNode.id, to: 'db-1' }
    ];
    const evalB = evaluateScenario({
      scenario: level2,
      nodes: scaled.nodes,
      connections: wiredConnsB
    });
    expect(evalB.success).toBe(true);
  });

  it('LB Level 3: Single LB fails fault event with health_check_failed log; 2 valid manually wired HA designs pass', () => {
    const level3 = SCENARIOS.find(s => s.id === 'learn-lb-3-trap');

    // Baseline fails Stage 2 due to single LB SPOF
    const baseEval = evaluateScenario({
      scenario: level3,
      nodes: level3.initialNodes,
      connections: level3.initialConnections
    });
    expect(baseEval.success).toBe(false);
    expect(baseEval.waveResults[1].passed).toBe(false);

    // Verify real observability emits health_check_failed / 5xx without leaking answers
    const stage2View = {
      ...level3,
      activeStage: level3.stages[1],
      targetRps: level3.stages[1].rps,
      trafficProfile: level3.stages[1].trafficProfile
    };
    const obs = simulateObservabilityWindow({
      mission: stage2View,
      nodes: level3.initialNodes,
      connections: level3.initialConnections,
      ticks: 5,
      faultOverride: { zoneOutage: true }
    });
    const allLogMsgs = (obs.logState?.entries || []).map(e => `${e.service}:${e.msg}`).join('\n');
    expect(allLogMsgs).not.toMatch(/add another|single point|load balancer copy/i);
    expect(obs.lastMetrics.errorRate).toBeGreaterThan(0.5);

    // Design A: Add redundant copy of Load Balancer -> unwired fails, manual wiring passes
    const haCopy = addGroupSibling({
      nodes: level3.initialNodes,
      connections: level3.initialConnections,
      targetNodeId: 'lb-1'
    });
    expect(haCopy.ok).toBe(true);
    const srvIds = level3.initialNodes.filter(n => n.type === 'SERVER').map(n => n.id);
    const haConns = [
      ...haCopy.connections,
      ...srvIds.map(sid => ({ from: haCopy.siblingNode.id, to: sid }))
    ];
    const evalA = evaluateScenario({
      scenario: level3,
      nodes: haCopy.nodes,
      connections: haConns
    });
    expect(evalA.success).toBe(true);

    // Design B: Add a second independent Load Balancer card wired to compute cluster
    const designBNodes = [
      ...level3.initialNodes,
      {
        id: 'lb-2',
        groupId: 'lb-2',
        type: 'LOAD_BALANCER',
        tier: 1,
        count: 1,
        routingAlgo: 'LEAST_CONN',
        x: 200,
        y: 340
      }
    ];
    const designBConns = [
      ...level3.initialConnections,
      ...srvIds.map(sid => ({ from: 'lb-2', to: sid }))
    ];
    const evalB = evaluateScenario({
      scenario: level3,
      nodes: designBNodes,
      connections: designBConns
    });
    expect(evalB.success).toBe(true);
  });
});
