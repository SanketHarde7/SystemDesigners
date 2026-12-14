import { WEAPON_REGISTRY } from './weapons';

export const TRACKS = {
  LEARN: {
    id: 'LEARN',
    label: 'Learn Track',
    shortLabel: 'Learn',
    subtitle: 'Unlock one component per chapter on small, focused systems.'
  },
  ACTION: {
    id: 'ACTION',
    label: 'Action Track',
    shortLabel: 'Action',
    subtitle: 'All components unlocked from Level 1 on full production systems.'
  }
};

export const LEARN_BASE_COMPONENTS = ['SERVER', 'DATABASE'];

export const LEARN_CHAPTERS = [
  {
    id: 'load-balancer',
    order: 1,
    title: 'Load Balancer',
    componentId: 'LOAD_BALANCER',
    unlockReward: 'CACHE',
    status: 'available',
    summary: 'Spread load across servers, pick capacity-aware routing, and remove single points of failure.',
    levelIds: ['learn-lb-1-basic', 'learn-lb-2-twist', 'learn-lb-3-trap']
  },
  {
    id: 'cache',
    order: 2,
    title: 'In-Memory Cache',
    componentId: 'CACHE',
    unlockReward: 'MESSAGE_QUEUE',
    status: 'available',
    summary: 'Cut hot database reads, size cache memory to the working set, and prevent stampedes on key expiry.',
    levelIds: ['learn-cache-1-basic', 'learn-cache-2-twist', 'learn-cache-3-trap']
  },
  {
    id: 'queue',
    order: 3,
    title: 'Message Queue',
    componentId: 'MESSAGE_QUEUE',
    unlockReward: 'WORKER',
    status: 'coming_soon',
    summary: 'Coming next: absorb flash bursts without dropping writes.',
    levelIds: []
  },
  {
    id: 'replica',
    order: 4,
    title: 'Read Replicas',
    componentId: 'DATABASE',
    unlockReward: 'CDN',
    status: 'coming_soon',
    summary: 'Coming next: scale read-heavy SQL workloads and reason about replication lag.',
    levelIds: []
  },
  {
    id: 'cdn',
    order: 5,
    title: 'Global Edge CDN',
    componentId: 'CDN',
    unlockReward: 'SHARD_DB',
    status: 'coming_soon',
    summary: 'Coming next: offload static assets close to users.',
    levelIds: []
  },
  {
    id: 'sharding',
    order: 6,
    title: 'Database Sharding',
    componentId: 'SHARD_DB',
    unlockReward: 'FIREWALL',
    status: 'coming_soon',
    summary: 'Coming next: partition writes beyond a single primary.',
    levelIds: []
  },
  {
    id: 'rate-limiter',
    order: 7,
    title: 'WAF & Rate Limiter',
    componentId: 'FIREWALL',
    unlockReward: null,
    status: 'coming_soon',
    summary: 'Coming next: shed abusive traffic before it exhausts compute.',
    levelIds: []
  }
];

export const ALL_COMPONENT_IDS = Object.keys(WEAPON_REGISTRY);

export const LEARN_UNLOCK_ORDER = [
  'SERVER',
  'DATABASE',
  'LOAD_BALANCER',
  'CACHE',
  'MESSAGE_QUEUE',
  'WORKER',
  'CDN',
  'SHARD_DB',
  'FIREWALL'
];

/**
 * Returns the chapter definition matching a scenario's `chapter` slug.
 */
export function getLearnChapter(chapterId) {
  return LEARN_CHAPTERS.find(ch => ch.id === chapterId) || null;
}

/**
 * Computes which components are unlocked on a given track without leaking
 * level-specific component hints (Learn unlocks monotonically; Action unlocks all).
 */
export function getUnlockedComponentsForTrack({
  track = 'LEARN',
  activeScenario = null,
  learnedUnlocks = []
} = {}) {
  if (track === 'ACTION' || track === 'BUILD_FROM_SCRATCH') {
    return [...ALL_COMPONENT_IDS];
  }

  const unlockedSet = new Set(LEARN_BASE_COMPONENTS);

  const chapterId = activeScenario?.chapter;
  const activeChapter = chapterId ? getLearnChapter(chapterId) : LEARN_CHAPTERS[0];
  const maxOrder = activeChapter?.order || 1;

  LEARN_CHAPTERS.forEach(ch => {
    if (ch.status === 'available' && ch.order <= maxOrder && ch.componentId) {
      unlockedSet.add(ch.componentId);
    }
  });

  (learnedUnlocks || []).forEach(id => {
    if (WEAPON_REGISTRY[id]) {
      unlockedSet.add(id);
    }
  });

  // Preserve consistent registry order with no visual highlight or narrowing hint
  return ALL_COMPONENT_IDS.filter(id => unlockedSet.has(id));
}

/**
 * Updates persistent Learn track component unlocks monotonically when a level passes.
 * Earlier components always stay unlocked.
 */
export function mergeLearnUnlocksAfterPass(currentUnlocks = [], passedScenario = null) {
  const next = new Set([...LEARN_BASE_COMPONENTS, ...(currentUnlocks || [])]);
  if (passedScenario?.chapter) {
    const ch = getLearnChapter(passedScenario.chapter);
    if (ch?.componentId) next.add(ch.componentId);
  }
  if (passedScenario?.newWeaponReward && WEAPON_REGISTRY[passedScenario.newWeaponReward]) {
    next.add(passedScenario.newWeaponReward);
  }
  if (passedScenario?.unlockReward && WEAPON_REGISTRY[passedScenario.unlockReward]) {
    next.add(passedScenario.unlockReward);
  }
  return ALL_COMPONENT_IDS.filter(id => next.has(id));
}
