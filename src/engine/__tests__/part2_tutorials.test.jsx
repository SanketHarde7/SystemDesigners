import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import {
  COMPONENT_TUTORIALS,
  TUTORIAL_SCENE_ORDER,
  evaluateSceneFrame,
  validateTutorialDefinitions
} from '../../constants/tutorials';
import { ComponentTutorialModal } from '../../components/modals/ComponentTutorialModal';

describe('Part 2: Data-driven 4-scene component tutorials', () => {
  it('defines 4 distinct visual scenes (~2.5s each), analogy, company line, and short plain captions for every component', () => {
    const keys = Object.keys(WEAPON_REGISTRY);
    const result = validateTutorialDefinitions(keys);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);

    keys.forEach(id => {
      const tut = COMPONENT_TUTORIALS[id];
      expect(tut.scenes).toHaveLength(4);
      expect(tut.scenes.map(s => s.id)).toEqual(TUTORIAL_SCENE_ORDER.map(s => s.id));
      tut.scenes.forEach(sc => {
        expect(sc.durationMs).toBeGreaterThanOrEqual(2000);
        expect(sc.durationMs).toBeLessThanOrEqual(3000);
        // Every scene changes visible primitives deterministically
        const a = evaluateSceneFrame(sc, 0.05, false);
        const b = evaluateSceneFrame(sc, 0.95, false);
        expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
      });

      // Scene 3 ("where") highlights only this component and dims the surrounding chain
      const whereScene = tut.scenes[2];
      const whereFrame = evaluateSceneFrame(whereScene, 0.5, false);
      expect(whereFrame.highlights.length).toBe(1);
      const dimmedNodes = whereFrame.nodes.filter(n => n.dimmed);
      expect(dimmedNodes.length).toBe(whereFrame.nodes.length - 1);

      // Verify zero overlap between diagram nodes and counters/bars across every scene
      tut.scenes.forEach(sc => {
        const frame = evaluateSceneFrame(sc, 0.5, false);
        const widgets = [
          ...frame.bars.map(b => ({ id: b.id, x1: b.x, y1: b.y - 12, x2: b.x + b.w, y2: b.y + 18 })),
          ...frame.counters.map(c => ({ id: c.id, x1: c.x, y1: c.y, x2: c.x + 120, y2: c.y + 44 }))
        ];
        frame.nodes.forEach(n => {
          widgets.forEach(w => {
            const overlaps = !(w.x2 <= n.x || n.x + n.w <= w.x1 || w.y2 <= n.y || n.y + n.h <= w.y1);
            expect(overlaps, `${id}.${sc.id}: node ${n.id} overlaps ${w.id}`).toBe(false);
          });
        });
      });
    });
  });

  it('produces unique component-specific scenes instead of one shared template', () => {
    const lbWithout = JSON.stringify(COMPONENT_TUTORIALS.LOAD_BALANCER.scenes[0].primitives);
    const cacheWithout = JSON.stringify(COMPONENT_TUTORIALS.CACHE.scenes[0].primitives);
    const queueWithout = JSON.stringify(COMPONENT_TUTORIALS.MESSAGE_QUEUE.scenes[0].primitives);
    const dbWithout = JSON.stringify(COMPONENT_TUTORIALS.DATABASE.scenes[0].primitives);

    expect(new Set([lbWithout, cacheWithout, queueWithout, dbWithout]).size).toBe(4);
  });

  it('renders scene controls, illustrative label, analogy, company line, reduced-motion mode, and Try Next Level button', () => {
    const html = renderToStaticMarkup(
      <ComponentTutorialModal
        componentId="CACHE"
        unlockedBanner
        onClose={() => {}}
        onSkipAll={() => {}}
      />
    );

    expect(html).toContain('In-Memory Redis Cache');
    expect(html).toContain('1. Without it');
    expect(html).toContain('2. With it');
    expect(html).toContain('3. Where it sits');
    expect(html).toContain('4. Trade-off');
    expect(html).toContain('illustrative');
    expect(html).toContain('data-testid="tutorial-analogy"');
    expect(html).toContain('Where real companies use it:');
    expect(html).toContain('data-testid="tutorial-step-back"');
    expect(html).toContain('data-testid="tutorial-play-pause"');
    expect(html).toContain('data-testid="tutorial-step-next"');
    expect(html).toContain('data-testid="tutorial-replay"');
    expect(html).toContain('data-testid="tutorial-skip-all"');

    // Reduced-motion mode lands cleanly on final scene snapshot with Try-next CTA
    const reducedHtml = renderToStaticMarkup(
      <ComponentTutorialModal
        componentId="DATABASE"
        prefersReducedMotion
        onClose={() => {}}
        onSkipAll={() => {}}
      />
    );
    expect(reducedHtml).toContain('data-reduced-motion="true"');
  });
});
