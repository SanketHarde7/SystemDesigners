import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { TurretNode } from '../../components/battlefield/TurretNode';
import {
  getCoreCountForTier,
  getLitCoreCount,
  computeQueueBlockFill,
  interpolateCapacityValues,
  computeCapacityDeltaLabel
} from '../../components/battlefield/cardVisuals';
import { WEAPON_REGISTRY } from '../../constants/weapons';

describe('Part 3: Card internal load visuals, state transitions & tier upgrade effect', () => {
  it('renders engine-driven internal visuals for DB fill level, Server cores, Queue stacking blocks, Cache hit/miss, and LB rotating selector', () => {
    const dbHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'db-1', groupId: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 400, y: 180 }}
        isSelected={false}
        zoom={1.25}
        status={{ loadRatio: 0.72, isUnconnected: false, hasWire: true }}
      />
    );
    expect(dbHtml).toContain('data-db-tank="true"');
    expect(dbHtml).toContain('data-db-fill-pct="72"');
    expect(dbHtml).toContain('scaleY(');

    const srvT1 = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 }}
        isSelected={false}
        zoom={1.25}
        status={{ loadRatio: 0.5, isUnconnected: false, hasWire: true, maxConnections: 100 }}
      />
    );
    expect(srvT1).toContain('data-server-cores="true"');
    expect(srvT1).toContain('data-total-cores="2"');
    expect(srvT1).toContain('data-lit-cores="1"');

    const srvT3 = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 3, count: 1, x: 300, y: 180 }}
        isSelected={false}
        zoom={1.25}
        status={{ loadRatio: 0.75, isUnconnected: false, hasWire: true, maxConnections: 550 }}
      />
    );
    expect(srvT3).toContain('data-total-cores="8"');
    expect(srvT3).toContain('data-lit-cores="6"');

    const qHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'q-1', groupId: 'q-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, x: 300, y: 180 }}
        isSelected={false}
        zoom={1.25}
        status={{
          loadRatio: 0.8,
          isUnconnected: false,
          hasWire: true,
          queueBacklog: 3000,
          bufferCapacity: 6000
        }}
      />
    );
    expect(qHtml).toContain('data-queue-blocks="true"');
    expect(qHtml).toContain('data-queue-filled="3"');

    const cacheHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'cache-1', groupId: 'cache-1', type: 'CACHE', tier: 2, count: 1, x: 300, y: 180 }}
        isSelected={false}
        zoom={1.25}
        status={{ loadRatio: 0.4, isUnconnected: false, hasWire: true, cacheHitRate: 0.85 }}
      />
    );
    expect(cacheHtml).toContain('data-cache-meter="true"');
    expect(cacheHtml).toContain('data-cache-hit-pct="85"');

    const lbHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, x: 180, y: 180 }}
        isSelected={false}
        zoom={1.25}
        animationMode="full"
        status={{ loadRatio: 0.65, isUnconnected: false, hasWire: true }}
      />
    );
    expect(lbHtml).toContain('data-lb-rotor="true"');
    expect(lbHtml).toContain('data-rotor-spinning="true"');
    expect(lbHtml).toContain('data-rotor-blades="3"');

    // Calm stops ambient LB rotor spin
    const lbCalm = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'lb-1', groupId: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, x: 180, y: 180 }}
        isSelected={false}
        zoom={1.25}
        animationMode="calm"
        status={{ loadRatio: 0.65, isUnconnected: false, hasWire: true }}
      />
    );
    expect(lbCalm).toContain('data-rotor-spinning="false"');
  });

  it('shows subtle slow shimmer on overload (no bounce), dims on failure, and keeps unified status wording', () => {
    const overloadHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 }}
        isSelected={false}
        animationMode="full"
        status={{ loadRatio: 1.4, isOverloaded: true, isUnconnected: false, hasWire: true }}
      />
    );
    expect(overloadHtml).toContain('Overload 140%');
    expect(overloadHtml).toContain('data-overload-shimmer="true"');
    expect(overloadHtml).not.toContain('animate-bounce');

    const failingHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 1, count: 1, x: 300, y: 180 }}
        isSelected={false}
        status={{ loadRatio: 1.2, isOverloaded: true, isDead: false, errorRate: 0.65, isUnconnected: false, hasWire: true }}
      />
    );
    expect(failingHtml).toContain('data-failing="true"');
    expect(failingHtml).toContain('opacity:0.65');
  });

  it('computes capacity deltas, interpolates count-ups, adds new cores, and renders tier-up category ring + floating +capacity label', () => {
    expect(getCoreCountForTier(1)).toBe(2);
    expect(getCoreCountForTier(2)).toBe(4);
    expect(getCoreCountForTier(3)).toBe(8);
    expect(getLitCoreCount(0.5, 4)).toBe(2);
    expect(computeQueueBlockFill(4000, 6000, 0.5, 6)).toBe(4);

    const deltaServer = computeCapacityDeltaLabel('SERVER', 1, 2, 1);
    expect(deltaServer).toBe('+1.5k/s');
    const midCap = interpolateCapacityValues({ rps: 1000 }, { rps: 2500 }, 0.5);
    expect(midCap.rps).toBe(1750);

    const tierUpHtml = renderToStaticMarkup(
      <TurretNode
        node={{ id: 'srv-1', groupId: 'srv-1', type: 'SERVER', tier: 2, count: 1, x: 300, y: 180 }}
        isSelected
        animationMode="full"
        tierUpgradeDeltaPreview="+1.5k/s"
        status={{ loadRatio: 0.4, isUnconnected: false, hasWire: true }}
      />
    );
    expect(tierUpHtml).toContain('data-tier-up-ring="true"');
    expect(tierUpHtml).toContain('data-tier-up-float="true"');
    expect(tierUpHtml).toContain('+1.5k/s');
    expect(tierUpHtml).toContain(WEAPON_REGISTRY.SERVER ? 'var(--cat-compute)' : '');
    expect(tierUpHtml).toContain('data-cap-readout="true"');
  });
});
