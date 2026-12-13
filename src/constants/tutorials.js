import { WEAPON_REGISTRY } from './weapons';

export const TUTORIAL_SCENE_ORDER = [
  { id: 'without', label: 'Without it' },
  { id: 'with', label: 'With it' },
  { id: 'where', label: 'Where it sits' },
  { id: 'tradeoff', label: 'Trade-off' }
];

export const SCENE_DURATION_MS = 2500;

function clamp01(v) {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp01(t);
}

function countSentences(text = '') {
  const parts = String(text)
    .trim()
    .split(/[.!?]+/)
    .map(s => s.trim())
    .filter(Boolean);
  return parts.length;
}

/**
 * Pure deterministic evaluator turning a data-driven scene definition + progress [0..1]
 * into concrete rendered state (positions, bars, counters, faults, highlights) so every
 * scene animation is deterministic and unit-testable.
 */
export function evaluateSceneFrame(scene, progress = 0, reducedMotion = false) {
  const p = clamp01(progress);
  const primitives = Array.isArray(scene?.primitives) ? scene.primitives : [];

  const nodes = [];
  const highlights = [];
  const dotStreams = [];
  const bars = [];
  const counters = [];
  const labels = [];
  const failEvents = [];

  primitives.forEach(item => {
    if (!item || !item.kind) return;

    if (item.kind === 'node') {
      const stateAtThreshold = item.atProgress ?? 0.5;
      const state =
        item.nextState && p >= stateAtThreshold ? item.nextState : (item.state || 'ok');
      const dimAfter = item.dimAtProgress;
      const dimmed =
        Boolean(item.dimmed) || (dimAfter !== undefined && p >= dimAfter);
      nodes.push({
        id: item.id,
        x: item.x,
        y: item.y,
        w: item.w ?? 108,
        h: item.h ?? 44,
        label: item.label,
        sublabel: item.sublabel || '',
        roleColor: item.roleColor || '#60A5FA',
        state,
        dimmed
      });
    } else if (item.kind === 'highlight') {
      highlights.push({
        id: item.id || item.targetId || 'hl',
        targetId: item.targetId || null,
        x: item.x,
        y: item.y,
        w: item.w ?? 116,
        h: item.h ?? 52,
        color: item.color || '#2DD4BF',
        pulse: !reducedMotion && Boolean(item.pulse !== false)
      });
    } else if (item.kind === 'dot-stream') {
      const activeFrom = item.activeFrom ?? 0;
      const activeTo = item.activeTo ?? 1;
      const isActive = p >= activeFrom && p <= activeTo;
      const count = item.count ?? 3;
      const speed = item.speed ?? 1;
      const dots = [];
      if (isActive) {
        for (let i = 0; i < count; i++) {
          const basePhase = reducedMotion
            ? (i + 0.5) / count
            : ((p * speed * 1.4) + i / count) % 1;
          const t = item.bounced
            ? basePhase < 0.55
              ? basePhase
              : 0.55 - (basePhase - 0.55) * 0.8
            : item.stalled
              ? Math.min(0.84, basePhase)
              : basePhase;
          const x = lerp(item.from.x, item.to.x, t);
          const cy = item.curveY ?? 0;
          const arcY = 4 * t * (1 - t) * cy + (item.bounced && basePhase >= 0.55 ? -28 * (basePhase - 0.55) : 0);
          const y = lerp(item.from.y, item.to.y, t) + arcY;
          dots.push({
            x: Math.round(x * 10) / 10,
            y: Math.round(y * 10) / 10,
            color: item.bounced && basePhase >= 0.55 ? (item.altColor || '#FB7185') : (item.color || '#2DD4BF')
          });
        }
      }
      dotStreams.push({
        id: item.id,
        from: item.from,
        to: item.to,
        color: item.color || '#2DD4BF',
        bounced: Boolean(item.bounced),
        stalled: Boolean(item.stalled),
        isActive,
        dots
      });
    } else if (item.kind === 'bar') {
      const valuePct = Math.round(lerp(item.fromPct ?? 0, item.toPct ?? 0, p));
      const tone =
        valuePct >= 90
          ? 'danger'
          : valuePct >= 75
            ? 'warn'
            : item.tone || 'ok';
      bars.push({
        id: item.id,
        x: item.x,
        y: item.y,
        w: item.w ?? 96,
        label: item.label,
        valuePct,
        tone
      });
    } else if (item.kind === 'counter') {
      const val = Math.round(lerp(item.fromVal ?? 0, item.toVal ?? 0, p));
      const formatted = `${item.prefix || ''}${val.toLocaleString()}${item.unit || ''}`;
      counters.push({
        id: item.id,
        x: item.x,
        y: item.y,
        label: item.label,
        value: val,
        formatted,
        tone: p >= 0.6 && item.toneTo ? item.toneTo : (item.toneFrom || 'neutral'),
        illustrative: item.illustrative !== false
      });
    } else if (item.kind === 'label') {
      const appearAt = item.appearAt ?? 0;
      if (p >= appearAt) {
        labels.push({
          id: item.id,
          x: item.x,
          y: item.y,
          text: item.text,
          tone: item.tone || 'muted'
        });
      }
    } else if (item.kind === 'fail-event') {
      const flashAt = item.flashAt ?? 0.35;
      const visible = p >= flashAt;
      const pulseOn = !reducedMotion && Math.floor(p * 10) % 2 === 0;
      failEvents.push({
        id: item.id,
        x: item.x,
        y: item.y,
        label: item.label,
        color: item.color || '#F43F5E',
        visible,
        pulseOn
      });
    }
  });

  return { nodes, highlights, dotStreams, bars, counters, labels, failEvents };
}

function makeScenes({
  accent,
  withoutCaption,
  withoutPrimitives,
  withCaption,
  withPrimitives,
  whereChain,
  highlightIdx,
  whereCaption,
  tradeoffCaption,
  tradeoffPrimitives
}) {
  const spacing = Math.floor(420 / Math.max(1, whereChain.length - 1));
  const startX = 48;
  const whereNodes = whereChain.map((item, idx) => ({
    kind: 'node',
    id: `w-${idx}`,
    x: startX + idx * spacing - 42,
    y: 72,
    w: 84,
    h: 42,
    label: item.label,
    sublabel: item.sublabel || '',
    roleColor: idx === highlightIdx ? accent : '#475569',
    dimmed: idx !== highlightIdx,
    state: 'ok'
  }));
  const whereStreams = whereChain.slice(0, -1).map((_, idx) => ({
    kind: 'dot-stream',
    id: `ws-${idx}`,
    from: { x: startX + idx * spacing + 42, y: 93 },
    to: { x: startX + (idx + 1) * spacing - 42, y: 93 },
    count: 2,
    color: idx === highlightIdx || idx + 1 === highlightIdx ? accent : '#64748B'
  }));
  const hlTarget = whereNodes[highlightIdx];

  return [
    {
      id: 'without',
      label: 'Without it',
      durationMs: SCENE_DURATION_MS,
      caption: withoutCaption,
      primitives: withoutPrimitives
    },
    {
      id: 'with',
      label: 'With it',
      durationMs: SCENE_DURATION_MS,
      caption: withCaption,
      primitives: withPrimitives
    },
    {
      id: 'where',
      label: 'Where it sits',
      durationMs: SCENE_DURATION_MS,
      caption: whereCaption,
      primitives: [
        ...whereNodes,
        ...whereStreams,
        {
          kind: 'highlight',
          id: 'where-hl',
          targetId: hlTarget.id,
          x: hlTarget.x - 5,
          y: hlTarget.y - 5,
          w: hlTarget.w + 10,
          h: hlTarget.h + 10,
          color: accent,
          pulse: true
        },
        {
          kind: 'bar',
          id: 'where-fit-bar',
          x: hlTarget.x - 4,
          y: 132,
          w: 92,
          label: 'Active Layer',
          fromPct: 20,
          toPct: 100,
          tone: 'accent'
        }
      ]
    },
    {
      id: 'tradeoff',
      label: 'Trade-off',
      durationMs: SCENE_DURATION_MS,
      caption: tradeoffCaption,
      primitives: tradeoffPrimitives
    }
  ];
}

export const COMPONENT_TUTORIALS = {
  LOAD_BALANCER: {
    id: 'LOAD_BALANCER',
    title: 'Application Load Balancer',
    durationMs: 10000,
    analogy: 'Analogy: An airport line attendant sending each traveler to the shortest open counter.',
    realWorldUse: 'Where real companies use it: Netflix, Amazon, and Stripe spread API traffic across pools of web servers.',
    scenes: makeScenes({
      accent: '#2DD4BF',
      withoutCaption: 'Without a balancer, all users hit one server while a spare server sits idle. The busy server overheats and drops clicks.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 86, h: 42, label: 'Users', sublabel: 'Traffic', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's1', x: 205, y: 34, w: 112, h: 44, label: 'Server 1', sublabel: 'Hot', roleColor: '#FB923C', state: 'warn', nextState: 'error', atProgress: 0.45 },
        { kind: 'node', id: 's2', x: 205, y: 114, w: 112, h: 44, label: 'Server 2', sublabel: 'Idle', roleColor: '#FB923C', dimmed: true },
        { kind: 'dot-stream', id: 'ds1', from: { x: 110, y: 88 }, to: { x: 205, y: 56 }, count: 4, color: '#FB7185' },
        { kind: 'bar', id: 'cpu1', x: 345, y: 36, w: 130, label: 'Server 1 Load', fromPct: 45, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 345, y: 92, label: 'Wait Time', fromVal: 30, toVal: 650, unit: 'ms', toneFrom: 'ok', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 245, y: 16, label: 'Overload!', flashAt: 0.4 }
      ],
      withCaption: 'The balancer checks server health and splits requests across both machines. Each server stays cool and fast.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 20, y: 72, w: 78, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'lb', x: 138, y: 72, w: 106, h: 42, label: 'Load Balancer', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's1', x: 286, y: 32, w: 96, h: 40, label: 'Server 1', roleColor: '#FB923C' },
        { kind: 'node', id: 's2', x: 286, y: 110, w: 96, h: 40, label: 'Server 2', roleColor: '#FB923C' },
        { kind: 'dot-stream', id: 'ds-in', from: { x: 98, y: 93 }, to: { x: 138, y: 93 }, count: 3, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'ds-a', from: { x: 244, y: 86 }, to: { x: 286, y: 52 }, count: 2, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'ds-b', from: { x: 244, y: 100 }, to: { x: 286, y: 130 }, count: 2, color: '#FB923C' },
        { kind: 'bar', id: 'cpu1', x: 402, y: 34, w: 96, label: 'Both Servers', fromPct: 95, toPct: 45, tone: 'ok' },
        { kind: 'counter', id: 'lat', x: 402, y: 94, label: 'Wait Time', fromVal: 650, toVal: 28, unit: 'ms', toneFrom: 'danger', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Load Balancer', sublabel: 'Front Door' },
        { label: 'Servers' },
        { label: 'Database' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits in front of your app servers, right after Users or edge filters. Every request enters here before choosing a server.',
      tradeoffCaption: 'It adds one extra network hop (tiny delay). If you only deploy one balancer and it crashes, no traffic gets through.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'u', x: 18, y: 72, w: 72, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'lb', x: 132, y: 72, w: 100, h: 42, label: '1x Balancer', roleColor: '#2DD4BF', state: 'ok', nextState: 'offline', atProgress: 0.4 },
        { kind: 'node', id: 's1', x: 274, y: 72, w: 80, h: 42, label: 'Servers', roleColor: '#FB923C', dimAtProgress: 0.4 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 90, y: 93 }, to: { x: 132, y: 93 }, count: 3, color: '#FB7185', bounced: true, activeFrom: 0.35 },
        { kind: 'counter', id: 'hop', x: 382, y: 30, label: 'Extra Hop', fromVal: 2, toVal: 12, unit: 'ms', toneFrom: 'muted', toneTo: 'warn' },
        { kind: 'bar', id: 'up', x: 382, y: 96, w: 120, label: 'Uptime', fromPct: 100, toPct: 0 },
        { kind: 'fail-event', id: 'spof', x: 152, y: 26, label: 'Single Point Fail!', flashAt: 0.4 }
      ]
    })
  },

  SERVER: {
    id: 'SERVER',
    title: 'App Compute Cluster',
    durationMs: 10000,
    analogy: 'Analogy: Chefs in a kitchen turning customer orders into finished meals from the pantry.',
    realWorldUse: 'Where real companies use it: Airbnb, Spotify, and Discord run login checks, pricing rules, and API logic here.',
    scenes: makeScenes({
      accent: '#FB923C',
      withoutCaption: 'Users cannot safely talk straight to your raw database. Requests stall with no app logic or login checks.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 34, y: 72, w: 88, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'db', x: 248, y: 72, w: 108, h: 42, label: 'Database', sublabel: 'Exposed', roleColor: '#60A5FA', state: 'error' },
        { kind: 'dot-stream', id: 'ds1', from: { x: 122, y: 93 }, to: { x: 248, y: 93 }, count: 3, color: '#FB7185', bounced: true },
        { kind: 'counter', id: 'err', x: 382, y: 40, label: 'Failed Calls', fromVal: 10, toVal: 100, unit: '%', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 170, y: 30, label: '502 No Logic!', flashAt: 0.25 }
      ],
      withCaption: 'The app server validates users, runs your code, and talks cleanly to storage. Connection slots fill safely within limits.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 78, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'srv', x: 152, y: 72, w: 108, h: 42, label: 'App Server', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 304, y: 72, w: 94, h: 42, label: 'Database', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'ds1', from: { x: 102, y: 93 }, to: { x: 152, y: 93 }, count: 3, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'ds2', from: { x: 260, y: 93 }, to: { x: 304, y: 93 }, count: 2, color: '#FB923C' },
        { kind: 'bar', id: 'pool', x: 410, y: 36, w: 94, label: 'CPU Slots', fromPct: 18, toPct: 62, tone: 'ok' },
        { kind: 'counter', id: 'rps', x: 410, y: 94, label: 'Served /s', fromVal: 100, toVal: 950, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Load Balancer' },
        { label: 'App Server', sublabel: 'Code' },
        { label: 'Database' }
      ],
      highlightIdx: 2,
      whereCaption: 'It sits in the middle compute tier behind load balancers and in front of caches and databases.',
      tradeoffCaption: 'One box has a hard CPU and memory limit. Buying a bigger server helps only so far before you need multiple copies.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 80, h: 42, label: '2,500/s', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'srv', x: 170, y: 72, w: 112, h: 42, label: '1x Server', roleColor: '#FB923C', state: 'warn', nextState: 'error', atProgress: 0.5 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 104, y: 93 }, to: { x: 170, y: 93 }, count: 4, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'cpu', x: 340, y: 34, w: 136, label: 'CPU Saturation', fromPct: 55, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Latency', fromVal: 28, toVal: 540, unit: 'ms', toneFrom: 'ok', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 198, y: 26, label: 'CPU Ceiling!', flashAt: 0.45 }
      ]
    })
  },

  DATABASE: {
    id: 'DATABASE',
    title: 'Relational SQL Database',
    durationMs: 10000,
    analogy: 'Analogy: A permanent bank vault ledger where every balance change is locked and double-checked.',
    realWorldUse: 'Where real companies use it: Banks, Shopify, and Uber store payments, orders, and user accounts safely here.',
    scenes: makeScenes({
      accent: '#60A5FA',
      withoutCaption: 'Without permanent storage, app servers forget everything when restarted. Orders and accounts vanish.',
      withoutPrimitives: [
        { kind: 'node', id: 's', x: 36, y: 72, w: 112, h: 42, label: 'App Server', sublabel: 'No Disk', roleColor: '#FB923C', state: 'ok', nextState: 'offline', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 148, y: 93 }, to: { x: 250, y: 93 }, count: 3, color: '#FB7185', bounced: true },
        { kind: 'counter', id: 'lost', x: 345, y: 40, label: 'Lost Orders', fromVal: 0, toVal: 420, unit: '', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 215, y: 32, label: 'Restart = Data Gone!', flashAt: 0.35 }
      ],
      withCaption: 'A SQL (structured table) database writes records permanently onto disk with strict accuracy checks.',
      withPrimitives: [
        { kind: 'node', id: 's', x: 36, y: 72, w: 106, h: 42, label: 'App Server', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 210, y: 72, w: 118, h: 42, label: 'SQL Primary', sublabel: 'ACID (Safe)', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'ds1', from: { x: 142, y: 93 }, to: { x: 210, y: 93 }, count: 3, color: '#60A5FA' },
        { kind: 'bar', id: 'disk', x: 360, y: 34, w: 120, label: 'Disk Capacity', fromPct: 20, toPct: 54, tone: 'ok' },
        { kind: 'counter', id: 'saved', x: 360, y: 96, label: 'Saved Safely', fromVal: 0, toVal: 600, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Load Balancer' },
        { label: 'App Server' },
        { label: 'SQL Database', sublabel: 'Storage' }
      ],
      highlightIdx: 3,
      whereCaption: 'It sits at the very back storage tier behind app servers, caches, and background workers.',
      tradeoffCaption: 'One primary writer locks rows to avoid corruption, so heavy write traffic bottlenecks. Read copies help reads, not writes.',
      tradeoffPrimitives: [
        { kind: 'node', id: 's', x: 24, y: 72, w: 94, h: 42, label: 'Heavy Writes', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 184, y: 72, w: 112, h: 42, label: '1x Primary', roleColor: '#60A5FA', state: 'warn', nextState: 'error', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 118, y: 93 }, to: { x: 184, y: 93 }, count: 4, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'wload', x: 340, y: 34, w: 136, label: 'Write Lock Load', fromPct: 45, toPct: 100 },
        { kind: 'counter', id: 'wlat', x: 340, y: 96, label: 'Write Delay', fromVal: 18, toVal: 520, unit: 'ms', toneFrom: 'ok', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 204, y: 26, label: 'Write Queue Full!', flashAt: 0.45 }
      ]
    })
  },

  CACHE: {
    id: 'CACHE',
    title: 'In-Memory Redis Cache',
    durationMs: 10000,
    analogy: 'Analogy: Keeping a sticky note on your monitor instead of walking to the basement archive for every answer.',
    realWorldUse: 'Where real companies use it: Twitter, Reddit, and Shopify serve hot product pages and timelines from RAM.',
    scenes: makeScenes({
      accent: '#FACC15',
      withoutCaption: 'Without a cache, every repeat read hits slow disk storage. The database saturates doing the same lookup over and over.',
      withoutPrimitives: [
        { kind: 'node', id: 'srv', x: 28, y: 72, w: 96, h: 42, label: 'App Server', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 196, y: 72, w: 104, h: 42, label: 'SQL DB', sublabel: 'Slow Disk', roleColor: '#60A5FA', state: 'warn', nextState: 'error', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 124, y: 93 }, to: { x: 196, y: 93 }, count: 4, color: '#FB7185' },
        { kind: 'bar', id: 'dbl', x: 340, y: 34, w: 136, label: 'DB Read Load', fromPct: 50, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Read Speed', fromVal: 25, toVal: 460, unit: 'ms', toneFrom: 'warn', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 215, y: 26, label: 'Disk Bottleneck!', flashAt: 0.45 }
      ],
      withCaption: 'Hot reads answer directly from RAM (ultra-fast memory) in under a millisecond. Only misses bother the database.',
      withPrimitives: [
        { kind: 'node', id: 'srv', x: 20, y: 72, w: 88, h: 42, label: 'Server', roleColor: '#FB923C' },
        { kind: 'node', id: 'c', x: 146, y: 72, w: 98, h: 42, label: 'Redis Cache', sublabel: 'RAM <1ms', roleColor: '#FACC15' },
        { kind: 'node', id: 'db', x: 286, y: 72, w: 86, h: 42, label: 'SQL DB', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'hit', from: { x: 108, y: 88 }, to: { x: 146, y: 88 }, count: 3, color: '#34D399', bounced: true, altColor: '#FACC15' },
        { kind: 'dot-stream', id: 'miss', from: { x: 244, y: 96 }, to: { x: 286, y: 96 }, count: 1, color: '#60A5FA' },
        { kind: 'bar', id: 'dbl', x: 394, y: 34, w: 104, label: 'DB Read Load', fromPct: 98, toPct: 18, tone: 'ok' },
        { kind: 'counter', id: 'hr', x: 394, y: 96, label: 'Cache Hit', fromVal: 0, toVal: 85, unit: '%', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Server' },
        { label: 'Redis Cache', sublabel: 'Fast RAM' },
        { label: 'Database' }
      ],
      highlightIdx: 2,
      whereCaption: 'It sits on the read path between your app server and database so repeated reads finish before reaching disk.',
      tradeoffCaption: 'Memory is tiny compared to disk, so old items get evicted. If a popular item expires at once, every request rushes the DB.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'c', x: 32, y: 72, w: 108, h: 42, label: 'Small Cache', sublabel: 'Key Expired!', roleColor: '#FACC15', state: 'warn' },
        { kind: 'node', id: 'db', x: 214, y: 72, w: 100, h: 42, label: 'SQL DB', roleColor: '#60A5FA', state: 'ok', nextState: 'error', atProgress: 0.4 },
        { kind: 'dot-stream', id: 'herd', from: { x: 140, y: 93 }, to: { x: 214, y: 93 }, count: 5, color: '#FB7185' },
        { kind: 'bar', id: 'ram', x: 350, y: 34, w: 126, label: 'DB Stampede', fromPct: 18, toPct: 100 },
        { kind: 'counter', id: 'miss', x: 350, y: 96, label: 'Cache Hit', fromVal: 85, toVal: 15, unit: '%', toneFrom: 'ok', toneTo: 'danger' },
        { kind: 'fail-event', id: 'exp', x: 52, y: 26, label: 'TTL Expired!', flashAt: 0.3 }
      ]
    })
  },

  MESSAGE_QUEUE: {
    id: 'MESSAGE_QUEUE',
    title: 'Event Streaming Queue',
    durationMs: 10000,
    analogy: 'Analogy: A restaurant order rail holding tickets neatly during lunch rush so cooks never drop plates.',
    realWorldUse: 'Where real companies use it: Uber, LinkedIn, and Stripe buffer checkout events, emails, and trip logs here.',
    scenes: makeScenes({
      accent: '#C084FC',
      withoutCaption: 'During a sudden flash sale, thousands of writes slam the database together. Many orders crash and fail.',
      withoutPrimitives: [
        { kind: 'node', id: 's', x: 28, y: 72, w: 96, h: 42, label: 'Flash Burst', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 196, y: 72, w: 104, h: 42, label: 'SQL DB', roleColor: '#60A5FA', state: 'error' },
        { kind: 'dot-stream', id: 'flood', from: { x: 124, y: 93 }, to: { x: 196, y: 93 }, count: 5, color: '#FB7185', bounced: true },
        { kind: 'bar', id: 'dbl', x: 340, y: 34, w: 130, label: 'DB Write Load', fromPct: 60, toPct: 100 },
        { kind: 'counter', id: 'drop', x: 340, y: 96, label: 'Dropped Jobs', fromVal: 0, toVal: 1400, unit: '', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 215, y: 26, label: 'Write Flood!', flashAt: 0.3 }
      ],
      withCaption: 'The queue absorbs the burst into a durable buffer and lets workers drain it smoothly. Zero writes are lost.',
      withPrimitives: [
        { kind: 'node', id: 's', x: 20, y: 72, w: 82, h: 42, label: 'Burst', roleColor: '#FB923C' },
        { kind: 'node', id: 'q', x: 142, y: 72, w: 106, h: 42, label: 'Queue Buffer', roleColor: '#C084FC' },
        { kind: 'node', id: 'db', x: 288, y: 72, w: 88, h: 42, label: 'SQL DB', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'fast', from: { x: 102, y: 93 }, to: { x: 142, y: 93 }, count: 4, color: '#FB923C' },
        { kind: 'dot-stream', id: 'steady', from: { x: 248, y: 93 }, to: { x: 288, y: 93 }, count: 2, color: '#C084FC' },
        { kind: 'bar', id: 'buf', x: 398, y: 34, w: 100, label: 'Buffer Depth', fromPct: 15, toPct: 68, tone: 'accent' },
        { kind: 'counter', id: 'drop', x: 398, y: 96, label: 'Dropped', fromVal: 0, toVal: 0, unit: '', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Server' },
        { label: 'Queue', sublabel: 'Buffer' },
        { label: 'Worker' },
        { label: 'Database' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits after your API server on background write paths, feeding workers before storage.',
      tradeoffCaption: 'Results happen later (eventual consistency), so putting a queue on live reads stalls users. Sustained overload fills the buffer.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'q', x: 32, y: 72, w: 106, h: 42, label: 'Inline Queue', sublabel: 'Live Read', roleColor: '#C084FC', state: 'warn' },
        { kind: 'node', id: 'db', x: 204, y: 72, w: 96, h: 42, label: 'Database', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'wait', from: { x: 138, y: 93 }, to: { x: 204, y: 93 }, count: 3, color: '#F59E0B', stalled: true },
        { kind: 'bar', id: 'buf', x: 342, y: 34, w: 130, label: 'Buffer Fill', fromPct: 45, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 342, y: 96, label: 'Wait Delay', fromVal: 30, toVal: 620, unit: 'ms', toneFrom: 'ok', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 54, y: 26, label: 'Read Stalled!', flashAt: 0.4 }
      ]
    })
  },

  CDN: {
    id: 'CDN',
    title: 'Global Edge CDN',
    durationMs: 10000,
    analogy: 'Analogy: Stocking neighborhood vending machines in every city instead of shipping soda from one factory.',
    realWorldUse: 'Where real companies use it: YouTube, Cloudflare, and news sites serve images and videos near users globally.',
    scenes: makeScenes({
      accent: '#2DD4BF',
      withoutCaption: 'Without an edge cache, distant users wait through long cross-ocean trips. Every image hits your main servers.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 84, h: 42, label: 'Far Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'o', x: 224, y: 72, w: 94, h: 42, label: 'Origin', roleColor: '#FB923C', state: 'warn' },
        { kind: 'dot-stream', id: 'ds1', from: { x: 108, y: 93 }, to: { x: 224, y: 93 }, count: 3, color: '#FB7185' },
        { kind: 'bar', id: 'bw', x: 348, y: 34, w: 126, label: 'Origin Bandwidth', fromPct: 45, toPct: 100 },
        { kind: 'counter', id: 'ttfb', x: 348, y: 96, label: 'Distance Delay', fromVal: 90, toVal: 320, unit: 'ms', toneTo: 'danger' }
      ],
      withCaption: 'Nearby edge servers keep copies of images and scripts close to users. Origin traffic plunges while loads feel instant.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 22, y: 72, w: 76, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'cdn', x: 138, y: 72, w: 100, h: 42, label: 'Edge CDN', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'o', x: 280, y: 72, w: 84, h: 42, label: 'Origin', roleColor: '#FB923C' },
        { kind: 'dot-stream', id: 'hit', from: { x: 98, y: 88 }, to: { x: 138, y: 88 }, count: 3, color: '#34D399', bounced: true, altColor: '#2DD4BF' },
        { kind: 'dot-stream', id: 'miss', from: { x: 238, y: 96 }, to: { x: 280, y: 96 }, count: 1, color: '#94A3B8' },
        { kind: 'bar', id: 'bw', x: 386, y: 34, w: 108, label: 'Origin Load', fromPct: 98, toPct: 12, tone: 'ok' },
        { kind: 'counter', id: 'ttfb', x: 386, y: 96, label: 'User Delay', fromVal: 320, toVal: 18, unit: 'ms', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Edge CDN', sublabel: 'Global Edge' },
        { label: 'Load Balancer' },
        { label: 'Servers' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits at the outermost edge right next to Users, before your load balancers and app servers.',
      tradeoffCaption: 'Personalized carts and live writes cannot be cached safely. Clearing stale edge files triggers a burst back to origin.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'cdn', x: 32, y: 72, w: 98, h: 42, label: 'Stale CDN', roleColor: '#2DD4BF', state: 'warn' },
        { kind: 'node', id: 'o', x: 204, y: 72, w: 96, h: 42, label: 'Origin', roleColor: '#FB923C', nextState: 'error', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'purge', from: { x: 130, y: 93 }, to: { x: 204, y: 93 }, count: 4, color: '#F59E0B' },
        { kind: 'bar', id: 'hit', x: 342, y: 34, w: 126, label: 'Purge Spike', fromPct: 12, toPct: 96 },
        { kind: 'counter', id: 'stale', x: 342, y: 96, label: 'Origin Cost', fromVal: 12, toVal: 94, unit: '%', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 54, y: 26, label: 'Stale Deploy!', flashAt: 0.35 }
      ]
    })
  },

  SHARD_DB: {
    id: 'SHARD_DB',
    title: 'Sharded NoSQL Cluster',
    durationMs: 10000,
    analogy: 'Analogy: Splitting a giant phonebook A–Z across 10 desks so 10 clerks can update pages at once.',
    realWorldUse: 'Where real companies use it: Discord, Instagram, and WhatsApp store billions of messages and feeds across shards.',
    scenes: makeScenes({
      accent: '#60A5FA',
      withoutCaption: 'One single primary database hits a hard write ceiling. Heavy write traffic piles up and times out.',
      withoutPrimitives: [
        { kind: 'node', id: 's', x: 24, y: 72, w: 90, h: 42, label: 'App Tier', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 186, y: 72, w: 112, h: 42, label: '1x Primary', roleColor: '#60A5FA', state: 'error' },
        { kind: 'dot-stream', id: 'flood', from: { x: 114, y: 93 }, to: { x: 186, y: 93 }, count: 5, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'wcap', x: 340, y: 34, w: 130, label: 'Primary Writes', fromPct: 60, toPct: 100 },
        { kind: 'counter', id: 'err', x: 340, y: 96, label: 'Dropped Writes', fromVal: 0, toVal: 62, unit: '%', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 205, y: 26, label: 'Write Ceiling!', flashAt: 0.3 }
      ],
      withCaption: 'Sharding splits rows by key across many independent storage nodes. Writes scale in parallel cleanly.',
      withPrimitives: [
        { kind: 'node', id: 's', x: 20, y: 72, w: 92, h: 42, label: 'Hash Key', roleColor: '#60A5FA' },
        { kind: 'node', id: 'sh1', x: 170, y: 24, w: 94, h: 32, label: 'Shard A-H', roleColor: '#60A5FA' },
        { kind: 'node', id: 'sh2', x: 170, y: 72, w: 94, h: 32, label: 'Shard I-P', roleColor: '#60A5FA' },
        { kind: 'node', id: 'sh3', x: 170, y: 120, w: 94, h: 32, label: 'Shard Q-Z', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 112, y: 84 }, to: { x: 170, y: 40 }, count: 2, color: '#60A5FA' },
        { kind: 'dot-stream', id: 'd2', from: { x: 112, y: 92 }, to: { x: 170, y: 88 }, count: 2, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'd3', from: { x: 112, y: 100 }, to: { x: 170, y: 136 }, count: 2, color: '#34D399' },
        { kind: 'bar', id: 'bal', x: 318, y: 34, w: 146, label: 'Per-Shard Load', fromPct: 98, toPct: 32, tone: 'ok' },
        { kind: 'counter', id: 'cap', x: 318, y: 96, label: 'Write Capacity', fromVal: 700, toVal: 6500, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Load Balancer' },
        { label: 'App Server' },
        { label: 'Sharded DB', sublabel: 'Partitioned' }
      ],
      highlightIdx: 3,
      whereCaption: 'It sits at the back storage tier when single-primary write limits are no longer enough.',
      tradeoffCaption: 'One celebrity key can melt a single hot shard, and cross-shard queries (joining different partitions) are slow and complex.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'k', x: 24, y: 72, w: 88, h: 42, label: 'Hot Key', roleColor: '#FB923C' },
        { kind: 'node', id: 'sh1', x: 176, y: 36, w: 106, h: 40, label: 'Shard #1', roleColor: '#60A5FA', state: 'error' },
        { kind: 'node', id: 'sh2', x: 176, y: 108, w: 106, h: 40, label: 'Shard #2', roleColor: '#60A5FA', dimmed: true },
        { kind: 'dot-stream', id: 'hot', from: { x: 112, y: 86 }, to: { x: 176, y: 56 }, count: 4, color: '#FB7185' },
        { kind: 'bar', id: 's1b', x: 330, y: 34, w: 140, label: 'Hot Shard Load', fromPct: 32, toPct: 98 },
        { kind: 'counter', id: 'join', x: 330, y: 96, label: 'Cross-Shard Join', fromVal: 18, toVal: 240, unit: 'ms', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 196, y: 14, label: 'Hot Partition!', flashAt: 0.35 }
      ]
    })
  },

  FIREWALL: {
    id: 'FIREWALL',
    title: 'WAF & Rate Limiter',
    durationMs: 10000,
    analogy: 'Analogy: A club bouncer blocking spammers at the door so real guests inside get quick service.',
    realWorldUse: 'Where real companies use it: Cloudflare, GitHub, and payment APIs block credential-stuffing bots here.',
    scenes: makeScenes({
      accent: '#2DD4BF',
      withoutCaption: 'Without a rate limiter, malicious bots flood your app servers and exhaust database connections.',
      withoutPrimitives: [
        { kind: 'node', id: 'b', x: 24, y: 72, w: 90, h: 42, label: 'Users+Bots', roleColor: '#FB7185' },
        { kind: 'node', id: 's', x: 190, y: 72, w: 106, h: 42, label: 'App Server', roleColor: '#FB923C', nextState: 'error', atProgress: 0.4 },
        { kind: 'dot-stream', id: 'ds1', from: { x: 114, y: 93 }, to: { x: 190, y: 93 }, count: 5, color: '#FB7185' },
        { kind: 'bar', id: 'cpu', x: 340, y: 34, w: 132, label: 'Server CPU', fromPct: 35, toPct: 100 },
        { kind: 'counter', id: 'bad', x: 340, y: 96, label: 'Bots Inside', fromVal: 500, toVal: 4000, unit: '/s', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 212, y: 26, label: 'Bot Flood!', flashAt: 0.35 }
      ],
      withCaption: 'The limiter inspects traffic at the door, drops repetitive bots early, and lets clean requests through.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 20, y: 72, w: 76, h: 42, label: 'Mixed', roleColor: '#FB923C' },
        { kind: 'node', id: 'waf', x: 138, y: 72, w: 102, h: 42, label: 'Rate Limiter', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's', x: 282, y: 72, w: 94, h: 42, label: 'Server', roleColor: '#FB923C' },
        { kind: 'dot-stream', id: 'bots', from: { x: 96, y: 84 }, to: { x: 138, y: 84 }, count: 3, color: '#FB7185', bounced: true },
        { kind: 'dot-stream', id: 'ok', from: { x: 240, y: 96 }, to: { x: 282, y: 96 }, count: 2, color: '#34D399' },
        { kind: 'bar', id: 'cpu', x: 396, y: 34, w: 104, label: 'Server CPU', fromPct: 100, toPct: 32, tone: 'ok' },
        { kind: 'counter', id: 'blk', x: 396, y: 96, label: 'Bots Blocked', fromVal: 0, toVal: 3200, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users+Bots' },
        { label: 'Rate Limiter', sublabel: 'Perimeter' },
        { label: 'Load Balancer' },
        { label: 'Servers' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits at the network perimeter before load balancers and app servers so blocked traffic never touches compute.',
      tradeoffCaption: 'Strict IP limits can block real users sharing one office Wi-Fi IP, and a single limiter node can itself bottleneck.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'nat', x: 24, y: 72, w: 96, h: 42, label: 'Office Wi-Fi', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'waf', x: 184, y: 72, w: 106, h: 42, label: '1x Limiter', roleColor: '#2DD4BF', state: 'warn' },
        { kind: 'dot-stream', id: 'blk', from: { x: 120, y: 93 }, to: { x: 184, y: 93 }, count: 3, color: '#F59E0B', bounced: true },
        { kind: 'bar', id: 'lcap', x: 338, y: 34, w: 134, label: 'Limiter Load', fromPct: 40, toPct: 95 },
        { kind: 'counter', id: 'fp', x: 338, y: 96, label: '429 False Blocks', fromVal: 0, toVal: 8, unit: '%', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 204, y: 26, label: '429 Shared IP!', flashAt: 0.4 }
      ]
    })
  },

  WORKER: {
    id: 'WORKER',
    title: 'Queue Worker',
    durationMs: 10000,
    analogy: 'Analogy: Back-of-house kitchen staff clearing order tickets steadily while cashiers keep greeting customers.',
    realWorldUse: 'Where real companies use it: Slack, Shopify, and Dropbox run video encoding, emails, and batched database jobs here.',
    scenes: makeScenes({
      accent: '#FB923C',
      withoutCaption: 'When web servers also run heavy background jobs, normal customer clicks freeze waiting for slots.',
      withoutPrimitives: [
        { kind: 'node', id: 'q', x: 26, y: 72, w: 96, h: 42, label: 'HTTP + Jobs', roleColor: '#C084FC' },
        { kind: 'node', id: 's', x: 190, y: 72, w: 106, h: 42, label: 'Web Server', roleColor: '#FB923C', state: 'error' },
        { kind: 'dot-stream', id: 'ds1', from: { x: 122, y: 93 }, to: { x: 190, y: 93 }, count: 4, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'pool', x: 340, y: 34, w: 130, label: 'Web Slots Busy', fromPct: 45, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Web Latency', fromVal: 30, toVal: 410, unit: 'ms', toneTo: 'danger' },
        { kind: 'fail-event', id: 'f1', x: 210, y: 26, label: 'Web Starved!', flashAt: 0.35 }
      ],
      withCaption: 'Background workers pull queued jobs in batches at a safe pace, keeping front-end servers fast.',
      withPrimitives: [
        { kind: 'node', id: 'q', x: 20, y: 72, w: 84, h: 42, label: 'Queue', roleColor: '#C084FC' },
        { kind: 'node', id: 'w', x: 146, y: 72, w: 100, h: 42, label: 'Worker Pool', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 286, y: 72, w: 86, h: 42, label: 'SQL DB', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 104, y: 93 }, to: { x: 146, y: 93 }, count: 3, color: '#C084FC' },
        { kind: 'dot-stream', id: 'd2', from: { x: 246, y: 93 }, to: { x: 286, y: 93 }, count: 2, color: '#34D399' },
        { kind: 'bar', id: 'lag', x: 394, y: 34, w: 104, label: 'Queue Depth', fromPct: 88, toPct: 14, tone: 'ok' },
        { kind: 'counter', id: 'jobs', x: 394, y: 96, label: 'Jobs /s', fromVal: 120, toVal: 900, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Server' },
        { label: 'Queue' },
        { label: 'Worker', sublabel: 'Async Sink' },
        { label: 'Database' }
      ],
      highlightIdx: 2,
      whereCaption: 'It sits immediately after a Message Queue and writes cleanly to databases without tying up web threads.',
      tradeoffCaption: 'Workers cannot answer live user HTTP reads, and duplicate deliveries need idempotency (safe repeat) keys.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'w', x: 36, y: 72, w: 108, h: 42, label: 'Worker', sublabel: 'Background Only', roleColor: '#FB923C', state: 'warn' },
        { kind: 'node', id: 'db', x: 210, y: 72, w: 96, h: 42, label: 'Duplicate?', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 144, y: 93 }, to: { x: 210, y: 93 }, count: 3, color: '#F59E0B', bounced: true },
        { kind: 'bar', id: 'lag', x: 344, y: 34, w: 128, label: 'Lag Risk', fromPct: 15, toPct: 85 },
        { kind: 'counter', id: 'wait', x: 344, y: 96, label: 'Job Lag', fromVal: 20, toVal: 850, unit: 'ms', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 54, y: 26, label: 'No Live HTTP!', flashAt: 0.4 }
      ]
    })
  },

  REVERSE_PROXY: {
    id: 'REVERSE_PROXY',
    title: 'Reverse Proxy',
    durationMs: 10000,
    analogy: 'Analogy: A hotel lobby concierge checking IDs and pooling phone calls before handing tidy notes inside.',
    realWorldUse: 'Where real companies use it: NGINX and Envoy sit at the edge of almost every modern cloud app.',
    scenes: makeScenes({
      accent: '#2DD4BF',
      withoutCaption: 'Slow mobile connections keep app server sockets tied up doing encryption handshakes directly.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 88, h: 42, label: 'Slow Clients', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's', x: 194, y: 72, w: 104, h: 42, label: 'App Server', roleColor: '#FB923C', state: 'warn', nextState: 'error', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'd1', from: { x: 112, y: 93 }, to: { x: 194, y: 93 }, count: 4, color: '#F59E0B', stalled: true },
        { kind: 'bar', id: 'sock', x: 340, y: 34, w: 132, label: 'Socket Pressure', fromPct: 40, toPct: 98 },
        { kind: 'counter', id: 'tls', x: 340, y: 96, label: 'Handshake Time', fromVal: 35, toVal: 240, unit: 'ms', toneTo: 'danger' }
      ],
      withCaption: 'The proxy handles TLS (encryption) and connection reuse, forwarding fast clean requests to servers.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 20, y: 72, w: 76, h: 42, label: 'Clients', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'rp', x: 140, y: 72, w: 100, h: 42, label: 'Reverse Proxy', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's', x: 282, y: 72, w: 90, h: 42, label: 'Servers', roleColor: '#FB923C' },
        { kind: 'dot-stream', id: 'd1', from: { x: 96, y: 93 }, to: { x: 140, y: 93 }, count: 3, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'd2', from: { x: 240, y: 93 }, to: { x: 282, y: 93 }, count: 2, color: '#34D399' },
        { kind: 'bar', id: 'sock', x: 394, y: 34, w: 104, label: 'Server Sockets', fromPct: 96, toPct: 34, tone: 'ok' },
        { kind: 'counter', id: 'lat', x: 394, y: 96, label: 'Handshake', fromVal: 240, toVal: 18, unit: 'ms', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Reverse Proxy', sublabel: 'TLS Edge' },
        { label: 'Servers' },
        { label: 'Database' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits at the network front door in front of compute servers, often paired alongside load balancers.',
      tradeoffCaption: 'A single proxy node creates a single failure point unless deployed in a pair, and lacks full API quota rules.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 80, h: 42, label: 'Users', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'rp', x: 164, y: 72, w: 108, h: 42, label: '1x Proxy', roleColor: '#2DD4BF', nextState: 'offline', atProgress: 0.4 },
        { kind: 'dot-stream', id: 'd1', from: { x: 104, y: 93 }, to: { x: 164, y: 93 }, count: 3, color: '#FB7185', bounced: true, activeFrom: 0.35 },
        { kind: 'bar', id: 'up', x: 338, y: 34, w: 132, label: 'Availability', fromPct: 100, toPct: 0 },
        { kind: 'counter', id: 'hop', x: 338, y: 96, label: 'Hop Overhead', fromVal: 1, toVal: 8, unit: 'ms', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 188, y: 26, label: 'Single Proxy Down!', flashAt: 0.4 }
      ]
    })
  },

  API_GATEWAY: {
    id: 'API_GATEWAY',
    title: 'Managed API Gateway',
    durationMs: 10000,
    analogy: 'Analogy: A building security desk checking badges and routing visitors to the right floor.',
    realWorldUse: 'Where real companies use it: Twilio, Coinbase, and Slack manage developer API keys and quotas here.',
    scenes: makeScenes({
      accent: '#2DD4BF',
      withoutCaption: 'Without one front door, every service rebuilds its own login checks and quota limits inconsistently.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 80, h: 42, label: 'Apps', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's1', x: 192, y: 36, w: 104, h: 38, label: 'Service A', sublabel: 'No Auth', roleColor: '#FB923C', state: 'warn' },
        { kind: 'node', id: 's2', x: 192, y: 108, w: 104, h: 38, label: 'Service B', sublabel: 'Duplicate', roleColor: '#FB923C', state: 'warn' },
        { kind: 'dot-stream', id: 'd1', from: { x: 104, y: 88 }, to: { x: 192, y: 55 }, count: 2, color: '#F59E0B' },
        { kind: 'dot-stream', id: 'd2', from: { x: 104, y: 98 }, to: { x: 192, y: 127 }, count: 2, color: '#F59E0B' },
        { kind: 'bar', id: 'ov', x: 338, y: 34, w: 132, label: 'Auth Duplication', fromPct: 30, toPct: 92 },
        { kind: 'counter', id: 'err', x: 338, y: 96, label: 'Unchecked Calls', fromVal: 20, toVal: 800, unit: '/s', toneTo: 'warn' }
      ],
      withCaption: 'One gateway checks API tokens, enforces quotas, and routes requests cleanly to backend teams.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 20, y: 72, w: 74, h: 42, label: 'Apps', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'gw', x: 136, y: 72, w: 102, h: 42, label: 'API Gateway', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's', x: 280, y: 72, w: 92, h: 42, label: 'Services', roleColor: '#FB923C' },
        { kind: 'dot-stream', id: 'd1', from: { x: 94, y: 93 }, to: { x: 136, y: 93 }, count: 3, color: '#2DD4BF' },
        { kind: 'dot-stream', id: 'd2', from: { x: 238, y: 93 }, to: { x: 280, y: 93 }, count: 2, color: '#34D399' },
        { kind: 'bar', id: 'sec', x: 394, y: 34, w: 106, label: 'Clean Traffic', fromPct: 40, toPct: 98, tone: 'ok' },
        { kind: 'counter', id: 'rps', x: 394, y: 96, label: 'Verified /s', fromVal: 200, toVal: 1800, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'API Gateway', sublabel: 'Auth+Route' },
        { label: 'Servers' },
        { label: 'Database' }
      ],
      highlightIdx: 1,
      whereCaption: 'It sits at the API entry edge in front of servers or serverless functions.',
      tradeoffCaption: 'It costs more and adds extra latency than a plain proxy. A single unbacked gateway fails all routes if down.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'gw', x: 162, y: 72, w: 108, h: 42, label: '1x Gateway', roleColor: '#2DD4BF', nextState: 'offline', atProgress: 0.45 },
        { kind: 'node', id: 'u', x: 24, y: 72, w: 80, h: 42, label: 'Apps', roleColor: '#2DD4BF' },
        { kind: 'dot-stream', id: 'd1', from: { x: 104, y: 93 }, to: { x: 162, y: 93 }, count: 3, color: '#FB7185', bounced: true, activeFrom: 0.4 },
        { kind: 'bar', id: 'cost', x: 336, y: 34, w: 136, label: 'Gateway Cost', fromPct: 30, toPct: 86 },
        { kind: 'counter', id: 'lat', x: 336, y: 96, label: 'Gateway Hop', fromVal: 4, toVal: 18, unit: 'ms', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 185, y: 26, label: 'Single Gate Down!', flashAt: 0.45 }
      ]
    })
  },

  LAMBDA: {
    id: 'LAMBDA',
    title: 'Serverless Compute',
    durationMs: 10000,
    analogy: 'Analogy: Calling rideshare drivers only when passengers tap a button instead of paying parked taxis.',
    realWorldUse: 'Where real companies use it: Coca-Cola, Figma, and iRobot run bursty webhooks and image tasks without idle VMs.',
    scenes: makeScenes({
      accent: '#FB923C',
      withoutCaption: 'Fixed servers either sit idle costing money at night or melt when traffic suddenly multiplies tenfold.',
      withoutPrimitives: [
        { kind: 'node', id: 'u', x: 24, y: 72, w: 82, h: 42, label: '10x Spike', roleColor: '#2DD4BF' },
        { kind: 'node', id: 's', x: 184, y: 72, w: 108, h: 42, label: 'Fixed VM', roleColor: '#FB923C', state: 'error' },
        { kind: 'dot-stream', id: 'd1', from: { x: 106, y: 93 }, to: { x: 184, y: 93 }, count: 5, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'cpu', x: 340, y: 34, w: 130, label: 'Fixed Capacity', fromPct: 20, toPct: 100 },
        { kind: 'counter', id: 'drop', x: 340, y: 96, label: 'Dropped Calls', fromVal: 0, toVal: 1200, unit: '/s', toneTo: 'danger' }
      ],
      withCaption: 'Serverless spins up parallel function workers automatically during bursts and scales back down after.',
      withPrimitives: [
        { kind: 'node', id: 'u', x: 20, y: 72, w: 78, h: 42, label: 'Spike', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'fn', x: 146, y: 72, w: 108, h: 42, label: 'Functions', sublabel: 'Auto-Scale', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 294, y: 72, w: 84, h: 42, label: 'Storage', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 98, y: 93 }, to: { x: 146, y: 93 }, count: 4, color: '#34D399' },
        { kind: 'dot-stream', id: 'd2', from: { x: 254, y: 93 }, to: { x: 294, y: 93 }, count: 3, color: '#60A5FA' },
        { kind: 'bar', id: 'head', x: 398, y: 34, w: 102, label: 'Worker Headroom', fromPct: 30, toPct: 72, tone: 'ok' },
        { kind: 'counter', id: 'rps', x: 398, y: 96, label: 'Served /s', fromVal: 200, toVal: 4200, unit: '/s', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'API Gateway' },
        { label: 'Functions', sublabel: 'Serverless' },
        { label: 'Storage' }
      ],
      highlightIdx: 2,
      whereCaption: 'It replaces or complements traditional servers in the middle compute tier.',
      tradeoffCaption: 'Hundreds of simultaneous functions can flood a SQL database’s connection limits or hit cold-start delays.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'fn', x: 28, y: 72, w: 100, h: 42, label: '100x Fn', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 196, y: 72, w: 104, h: 42, label: 'SQL Pool', roleColor: '#60A5FA', state: 'warn', nextState: 'error', atProgress: 0.45 },
        { kind: 'dot-stream', id: 'd1', from: { x: 128, y: 93 }, to: { x: 196, y: 93 }, count: 5, color: '#FB7185' },
        { kind: 'bar', id: 'conn', x: 342, y: 34, w: 130, label: 'DB Connections', fromPct: 30, toPct: 100 },
        { kind: 'counter', id: 'cold', x: 342, y: 96, label: 'Cold Start', fromVal: 12, toVal: 280, unit: 'ms', toneTo: 'warn' },
        { kind: 'fail-event', id: 'f1', x: 215, y: 26, label: 'Pool Exhausted!', flashAt: 0.45 }
      ]
    })
  },

  SEARCH_ENGINE: {
    id: 'SEARCH_ENGINE',
    title: 'Search Index Cluster',
    durationMs: 10000,
    analogy: 'Analogy: Looking up "shoes" in the index at the back of a textbook instead of reading every page.',
    realWorldUse: 'Where real companies use it: Amazon, Wikipedia, and Airbnb power autocomplete and product filters here.',
    scenes: makeScenes({
      accent: '#FACC15',
      withoutCaption: 'Text searches force SQL databases to scan every row on disk, locking up CPU for everyone.',
      withoutPrimitives: [
        { kind: 'node', id: 's', x: 24, y: 72, w: 94, h: 42, label: 'Text Search', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 190, y: 72, w: 110, h: 42, label: 'SQL Table Scan', roleColor: '#60A5FA', state: 'error' },
        { kind: 'dot-stream', id: 'd1', from: { x: 118, y: 93 }, to: { x: 190, y: 93 }, count: 4, color: '#FB7185', stalled: true },
        { kind: 'bar', id: 'cpu', x: 340, y: 34, w: 132, label: 'DB CPU Scan', fromPct: 40, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Search Delay', fromVal: 45, toVal: 680, unit: 'ms', toneTo: 'danger' }
      ],
      withCaption: 'An inverted index finds matching keywords directly in milliseconds, keeping full scans off SQL.',
      withPrimitives: [
        { kind: 'node', id: 's', x: 20, y: 72, w: 86, h: 42, label: 'Server', roleColor: '#FB923C' },
        { kind: 'node', id: 'se', x: 146, y: 72, w: 106, h: 42, label: 'Search Index', roleColor: '#FACC15' },
        { kind: 'dot-stream', id: 'd1', from: { x: 106, y: 93 }, to: { x: 146, y: 93 }, count: 3, color: '#34D399' },
        { kind: 'bar', id: 'dbl', x: 340, y: 34, w: 132, label: 'SQL Scan Load', fromPct: 100, toPct: 20, tone: 'ok' },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Search Time', fromVal: 680, toVal: 14, unit: 'ms', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Server' },
        { label: 'Search Index', sublabel: 'Fast Lookup' },
        { label: 'SQL DB' }
      ],
      highlightIdx: 2,
      whereCaption: 'It sits beside your primary database on search read paths, synced cleanly from primary writes.',
      tradeoffCaption: 'It is not a safe primary vault, uses lots of RAM, and fresh updates take ~1 second before appearing in search.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'se', x: 170, y: 72, w: 112, h: 42, label: 'Search RAM', roleColor: '#FACC15', state: 'warn' },
        { kind: 'node', id: 'db', x: 30, y: 72, w: 88, h: 42, label: 'New Write', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 118, y: 93 }, to: { x: 170, y: 93 }, count: 2, color: '#F59E0B', stalled: true },
        { kind: 'bar', id: 'mem', x: 336, y: 34, w: 134, label: 'JVM Heap RAM', fromPct: 45, toPct: 92 },
        { kind: 'counter', id: 'lag', x: 336, y: 96, label: 'Index Lag', fromVal: 0, toVal: 1000, unit: 'ms', toneTo: 'warn' }
      ]
    })
  },

  OBJECT_STORAGE: {
    id: 'OBJECT_STORAGE',
    title: 'Cloud Object Storage',
    durationMs: 10000,
    analogy: 'Analogy: Renting a huge cheap warehouse for bulky furniture while keeping only paper receipts inside your bank safe.',
    realWorldUse: 'Where real companies use it: Netflix, Canva, and Instagram store photos, videos, and backups in S3/GCS buckets.',
    scenes: makeScenes({
      accent: '#60A5FA',
      withoutCaption: 'Storing big photos and videos inside app servers or SQL bloated tables fills disk and slows queries.',
      withoutPrimitives: [
        { kind: 'node', id: 's', x: 24, y: 72, w: 94, h: 42, label: '50MB Media', roleColor: '#FB923C' },
        { kind: 'node', id: 'db', x: 190, y: 72, w: 108, h: 42, label: 'SQL Bloated', roleColor: '#60A5FA', state: 'error' },
        { kind: 'dot-stream', id: 'd1', from: { x: 118, y: 93 }, to: { x: 190, y: 93 }, count: 4, color: '#FB7185' },
        { kind: 'bar', id: 'disk', x: 340, y: 34, w: 130, label: 'DB Disk Cost', fromPct: 30, toPct: 100 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'Fetch Delay', fromVal: 25, toVal: 480, unit: 'ms', toneTo: 'danger' }
      ],
      withCaption: 'Object storage keeps heavy files durably in buckets while SQL only holds short text links.',
      withPrimitives: [
        { kind: 'node', id: 's', x: 22, y: 72, w: 92, h: 42, label: 'Uploads', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'obj', x: 184, y: 72, w: 110, h: 42, label: 'Object Bucket', roleColor: '#60A5FA' },
        { kind: 'dot-stream', id: 'd1', from: { x: 114, y: 93 }, to: { x: 184, y: 93 }, count: 3, color: '#34D399' },
        { kind: 'bar', id: 'dur', x: 340, y: 34, w: 132, label: 'DB Bloat Offload', fromPct: 10, toPct: 88, tone: 'ok' },
        { kind: 'counter', id: 'cost', x: 340, y: 96, label: 'SQL Media MB', fromVal: 5000, toVal: 0, unit: '', toneTo: 'ok' }
      ],
      whereChain: [
        { label: 'Users' },
        { label: 'Edge CDN' },
        { label: 'Object Bucket', sublabel: 'Files/Media' }
      ],
      highlightIdx: 2,
      whereCaption: 'It sits behind your CDN or direct upload links, keeping bulky files out of servers and SQL rows.',
      tradeoffCaption: 'Reading buckets directly without an Edge CDN has higher first-byte wait time and files are replaced rather than edited in place.',
      tradeoffPrimitives: [
        { kind: 'node', id: 'u', x: 26, y: 72, w: 84, h: 42, label: 'Direct Read', roleColor: '#2DD4BF' },
        { kind: 'node', id: 'obj', x: 186, y: 72, w: 108, h: 42, label: 'No CDN', roleColor: '#60A5FA', state: 'warn' },
        { kind: 'dot-stream', id: 'd1', from: { x: 110, y: 93 }, to: { x: 186, y: 93 }, count: 2, color: '#F59E0B' },
        { kind: 'bar', id: 'miss', x: 340, y: 34, w: 130, label: 'Egress Load', fromPct: 20, toPct: 86 },
        { kind: 'counter', id: 'lat', x: 340, y: 96, label: 'First-Byte', fromVal: 18, toVal: 95, unit: 'ms', toneTo: 'warn' }
      ]
    })
  }
};

export function getComponentTutorial(componentId) {
  return COMPONENT_TUTORIALS[componentId] || null;
}

/**
 * Validates that every component in WEAPON_REGISTRY has a 4-scene data-driven tutorial,
 * short beginner-friendly captions (<= 2 sentences), plain-language analogy & company line,
 * and visibly animating primitives across every scene.
 */
export function validateTutorialDefinitions(registryKeys = Object.keys(WEAPON_REGISTRY)) {
  const errors = [];

  (registryKeys || []).forEach(id => {
    const tut = COMPONENT_TUTORIALS[id];
    if (!tut) {
      errors.push(`Missing tutorial definition for component "${id}".`);
      return;
    }
    if (tut.id !== id) {
      errors.push(`Tutorial "${id}" id mismatch ("${tut.id}").`);
    }
    if (typeof tut.durationMs !== 'number' || tut.durationMs < 8000 || tut.durationMs > 10000) {
      errors.push(`Tutorial "${id}" durationMs (${tut.durationMs}) must be between 8000 and 10000ms.`);
    }
    if (!tut.analogy || typeof tut.analogy !== 'string' || !tut.analogy.trim()) {
      errors.push(`Tutorial "${id}" missing real-life analogy line.`);
    }
    if (!tut.realWorldUse || typeof tut.realWorldUse !== 'string' || !tut.realWorldUse.trim()) {
      errors.push(`Tutorial "${id}" missing real-world usage line.`);
    }
    if (!Array.isArray(tut.scenes) || tut.scenes.length !== 4) {
      errors.push(`Tutorial "${id}" must define exactly 4 scenes.`);
      return;
    }

    const expectedOrder = ['without', 'with', 'where', 'tradeoff'];
    tut.scenes.forEach((scene, idx) => {
      if (scene.id !== expectedOrder[idx]) {
        errors.push(`Tutorial "${id}" scene[${idx}] must have id "${expectedOrder[idx]}".`);
      }
      if (!scene.caption || typeof scene.caption !== 'string') {
        errors.push(`Tutorial "${id}" scene "${scene.id}" missing caption.`);
      } else {
        const sentences = countSentences(scene.caption);
        if (sentences < 1 || sentences > 2) {
          errors.push(`Tutorial "${id}" scene "${scene.id}" caption must have 1-2 short sentences (got ${sentences}).`);
        }
        if (scene.caption.length > 165) {
          errors.push(`Tutorial "${id}" scene "${scene.id}" caption too long (${scene.caption.length} chars).`);
        }
      }
      if (!Array.isArray(scene.primitives) || scene.primitives.length === 0) {
        errors.push(`Tutorial "${id}" scene "${scene.id}" must have visual primitives.`);
        return;
      }

      const startFrame = evaluateSceneFrame(scene, 0.05, false);
      const endFrame = evaluateSceneFrame(scene, 0.95, false);
      const changed = JSON.stringify(startFrame) !== JSON.stringify(endFrame);
      if (!changed) {
        errors.push(`Tutorial "${id}" scene "${scene.id}" must change something visible over its timeline.`);
      }
    });
  });

  return { valid: errors.length === 0, errors };
}
