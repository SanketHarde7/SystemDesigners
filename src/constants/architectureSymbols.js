// Token-driven stage & component visual metadata (Network, Compute, Cache, Messaging, Storage)
import { COMPONENT_CATEGORIES, getComponentCategoryKey } from './themeTokens';
import { COMPONENT_DISPLAY_NAMES } from './uiStrings';

function buildTokenVisuals(catKey) {
  const cat = COMPONENT_CATEGORIES[catKey] || COMPONENT_CATEGORIES.compute;
  return {
    category: cat.id,
    categoryLabel: cat.shortLabel,
    accent: cat.color,
    hex: cat.hex,
    iconBg: cat.tint,
    iconBorder: cat.border,
    shadowColor: cat.depth,
    badgeClass: cat.badgeClass
  };
}

export const ARCHITECTURE_STAGES = [
  {
    id: 'EDGE',
    step: 1,
    title: 'Edge & Shield',
    shortTitle: 'Edge',
    subtitle: 'Block bots & cache media',
    ...buildTokenVisuals('network'),
    color: COMPONENT_CATEGORIES.network.color,
    spawnX: 205
  },
  {
    id: 'ROUTING',
    step: 2,
    title: 'Traffic Router',
    shortTitle: 'Route',
    subtitle: 'Verify & split traffic',
    ...buildTokenVisuals('network'),
    color: COMPONENT_CATEGORIES.network.color,
    spawnX: 400
  },
  {
    id: 'COMPUTE',
    step: 3,
    title: 'App Compute',
    shortTitle: 'Compute',
    subtitle: 'Run core app logic',
    ...buildTokenVisuals('compute'),
    color: COMPONENT_CATEGORIES.compute.color,
    spawnX: 595
  },
  {
    id: 'BUFFER',
    step: 4,
    title: 'Speed & Queue',
    shortTitle: 'Speed',
    subtitle: 'Cache reads & buffer writes',
    ...buildTokenVisuals('cache'),
    color: COMPONENT_CATEGORIES.cache.color,
    spawnX: 790
  },
  {
    id: 'STORAGE',
    step: 5,
    title: 'Data Vault',
    shortTitle: 'Storage',
    subtitle: 'Persist records & files',
    ...buildTokenVisuals('storage'),
    color: COMPONENT_CATEGORIES.storage.color,
    spawnX: 985
  }
];

export const STAGE_MAP = Object.fromEntries(ARCHITECTURE_STAGES.map(s => [s.id, s]));

export const COMPONENT_SYMBOLS = {
  CDN: {
    shortName: COMPONENT_DISPLAY_NAMES.CDN.name,
    techTag: 'Cloudflare / CloudFront',
    roleSummary: 'Serves static media near users',
    stage: 'EDGE',
    ...buildTokenVisuals('network'),
    glyph: '🌐',
    tierNames: ['Regional Edge', 'Global Edge', 'Hyper-Edge']
  },
  FIREWALL: {
    shortName: COMPONENT_DISPLAY_NAMES.FIREWALL.name,
    techTag: 'Web Application Firewall and Rate Limiter',
    roleSummary: 'Blocks malicious bots and traffic floods',
    stage: 'EDGE',
    ...buildTokenVisuals('network'),
    glyph: '🛡️',
    tierNames: ['Basic Internet Filtering', 'Smart Bot Filtering', 'Adaptive Shield']
  },
  LOAD_BALANCER: {
    shortName: COMPONENT_DISPLAY_NAMES.LOAD_BALANCER.name,
    techTag: 'Application Load Balancer / HAProxy',
    roleSummary: 'Splits traffic across servers',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🔀',
    tierNames: ['Single Router', 'High-Availability Pair', 'Global Mesh']
  },
  REVERSE_PROXY: {
    shortName: COMPONENT_DISPLAY_NAMES.REVERSE_PROXY.name,
    techTag: 'NGINX / Envoy',
    roleSummary: 'Handles encryption and reuses network sockets',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🔁',
    tierNames: ['Single Proxy', 'High-Availability Pair', 'Proxy Mesh']
  },
  API_GATEWAY: {
    shortName: COMPONENT_DISPLAY_NAMES.API_GATEWAY.name,
    techTag: 'Kong / Envoy Gateway',
    roleSummary: 'Handles authentication and interface routing',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🛂',
    tierNames: ['Standard Gateway', 'Cluster Gateway', 'Global Gateway']
  },
  SERVER: {
    shortName: COMPONENT_DISPLAY_NAMES.SERVER.name,
    techTag: 'Virtual Machine Cluster',
    roleSummary: 'Runs core application logic',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '⚙️',
    tierNames: ['Small Machine', 'Compute Machine', 'High-Power Machine']
  },
  WORKER: {
    shortName: COMPONENT_DISPLAY_NAMES.WORKER.name,
    techTag: 'Queue Consumer Pool',
    roleSummary: 'Reads and writes queued background jobs',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '🔨',
    tierNames: ['Small Worker Pool', 'Auto-Scaling Pool', 'Dedicated Batch Pool']
  },
  LAMBDA: {
    shortName: COMPONENT_DISPLAY_NAMES.LAMBDA.name,
    techTag: 'Serverless Compute',
    roleSummary: 'Scales automatically for sudden bursts',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '⚡',
    tierNames: ['512 Megabyte Function', '2 Gigabyte Fast', 'Warm Zero-Cold Start']
  },
  CACHE: {
    shortName: COMPONENT_DISPLAY_NAMES.CACHE.name,
    techTag: 'Redis / Memcached',
    roleSummary: 'Answers repeated reads quickly from memory',
    stage: 'BUFFER',
    ...buildTokenVisuals('cache'),
    glyph: '🚀',
    tierNames: ['Single Memory Node', 'High-Availability Sentinel', 'Memory Cluster']
  },
  SEARCH_ENGINE: {
    shortName: COMPONENT_DISPLAY_NAMES.SEARCH_ENGINE.name,
    techTag: 'Elasticsearch / OpenSearch',
    roleSummary: 'Fast full-text and filter queries',
    stage: 'BUFFER',
    ...buildTokenVisuals('cache'),
    glyph: '🔍',
    tierNames: ['Single Search Node', 'Three-Node Cluster', 'Fast Flash Storage Cluster']
  },
  MESSAGE_QUEUE: {
    shortName: COMPONENT_DISPLAY_NAMES.MESSAGE_QUEUE.name,
    techTag: 'Kafka / Simple Queue Service',
    roleSummary: 'Smooths bursty write traffic',
    stage: 'BUFFER',
    ...buildTokenVisuals('messaging'),
    glyph: '📨',
    tierNames: ['Managed Queue', 'Replicated Stream', 'Partitioned Stream']
  },
  DATABASE: {
    shortName: COMPONENT_DISPLAY_NAMES.DATABASE.name,
    techTag: 'Relational Database (SQL)',
    roleSummary: 'Primary writes with optional read copies',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '🗄️',
    tierNames: ['Single Primary', 'Primary and Read Pool', 'Multi-Zone Database']
  },
  SHARD_DB: {
    shortName: COMPONENT_DISPLAY_NAMES.SHARD_DB.name,
    techTag: 'Partitioned Database (NoSQL)',
    roleSummary: 'Scales writes across many data partitions',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '🧩',
    tierNames: ['4 Partitions', '16 Partitions', '64 Partitions']
  },
  OBJECT_STORAGE: {
    shortName: COMPONENT_DISPLAY_NAMES.OBJECT_STORAGE.name,
    techTag: 'Cloud Object Bucket Storage',
    roleSummary: 'Stores images, videos, and backups',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '📦',
    tierNames: ['Standard Bucket', 'Multi-Region Bucket', 'Express Low-Latency']
  }
};

export function getComponentMeta(type) {
  const catVisuals = buildTokenVisuals(getComponentCategoryKey(type));
  return (
    COMPONENT_SYMBOLS[type] || {
      shortName: type,
      techTag: 'Cloud Node',
      roleSummary: 'System component',
      stage: 'COMPUTE',
      ...catVisuals,
      glyph: '⚙️',
      tierNames: ['Tier 1', 'Tier 2', 'Tier 3']
    }
  );
}
