// Token-driven stage & component visual metadata (Network, Compute, Cache, Messaging, Storage)
import { COMPONENT_CATEGORIES, getComponentCategoryKey } from './themeTokens';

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
    shortName: 'CDN',
    techTag: 'Cloudflare / CloudFront',
    roleSummary: 'Serves static media near users',
    stage: 'EDGE',
    ...buildTokenVisuals('network'),
    glyph: '🌐',
    tierNames: ['Regional', 'Global', 'Hyper-Edge']
  },
  FIREWALL: {
    shortName: 'Firewall / WAF',
    techTag: 'WAF & Rate Limiter',
    roleSummary: 'Blocks DDoS & malicious bots',
    stage: 'EDGE',
    ...buildTokenVisuals('network'),
    glyph: '🛡️',
    tierNames: ['Basic IP', 'Smart WAF', 'AI Shield']
  },
  LOAD_BALANCER: {
    shortName: 'Load Balancer',
    techTag: 'ALB / HAProxy',
    roleSummary: 'Splits traffic across servers',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🔀',
    tierNames: ['NGINX', 'ALB HA', 'Global Mesh']
  },
  REVERSE_PROXY: {
    shortName: 'Reverse Proxy',
    techTag: 'NGINX / Envoy',
    roleSummary: 'Terminates TLS & pools sockets',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🔁',
    tierNames: ['NGINX', 'HA Pair', 'Envoy Mesh']
  },
  API_GATEWAY: {
    shortName: 'API Gateway',
    techTag: 'Kong / Envoy',
    roleSummary: 'Handles auth & API routing',
    stage: 'ROUTING',
    ...buildTokenVisuals('network'),
    glyph: '🛂',
    tierNames: ['REST GW', 'Envoy', 'Mesh GW']
  },
  SERVER: {
    shortName: 'App Server',
    techTag: 'EC2 / VM Cluster',
    roleSummary: 'Runs core backend logic',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '⚙️',
    tierNames: ['Small VM', 'Compute VM', 'Metal VM']
  },
  WORKER: {
    shortName: 'Worker',
    techTag: 'Queue Consumer Pool',
    roleSummary: 'Drains async queue jobs',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '🔨',
    tierNames: ['Small Pool', 'Auto Group', 'Batch Sink']
  },
  LAMBDA: {
    shortName: 'Serverless',
    techTag: 'AWS Lambda / Cloud Run',
    roleSummary: 'Auto-scales sudden spikes',
    stage: 'COMPUTE',
    ...buildTokenVisuals('compute'),
    glyph: '⚡',
    tierNames: ['512MB', '2GB Fast', 'Zero-Cold']
  },
  CACHE: {
    shortName: 'Cache',
    techTag: 'Redis / Memcached',
    roleSummary: 'Answers hot reads in <1ms',
    stage: 'BUFFER',
    ...buildTokenVisuals('cache'),
    glyph: '🚀',
    tierNames: ['Single RAM', 'Sentinel HA', 'Cluster']
  },
  SEARCH_ENGINE: {
    shortName: 'Search Index',
    techTag: 'Elasticsearch',
    roleSummary: 'Fast text & filter queries',
    stage: 'BUFFER',
    ...buildTokenVisuals('cache'),
    glyph: '🔍',
    tierNames: ['1-Node', '3-Node', 'NVMe Pro']
  },
  MESSAGE_QUEUE: {
    shortName: 'Message Queue',
    techTag: 'Kafka / SQS',
    roleSummary: 'Smooths bursty write traffic',
    stage: 'BUFFER',
    ...buildTokenVisuals('messaging'),
    glyph: '📨',
    tierNames: ['SQS Queue', 'Kafka 3x', 'Kafka 9x']
  },
  DATABASE: {
    shortName: 'Primary / Replica',
    techTag: 'PostgreSQL / RDS',
    roleSummary: 'Primary writes + read replicas',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '🗄️',
    tierNames: ['Single DB', 'Read Pool', 'Multi-AZ']
  },
  SHARD_DB: {
    shortName: 'Sharded DB',
    techTag: 'DynamoDB / Cassandra',
    roleSummary: 'Massive parallel write scale',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '🧩',
    tierNames: ['4-Shard', '16-Shard', '64-Shard']
  },
  OBJECT_STORAGE: {
    shortName: 'Object Storage',
    techTag: 'Amazon S3 / GCS',
    roleSummary: 'Stores images, videos & logs',
    stage: 'STORAGE',
    ...buildTokenVisuals('storage'),
    glyph: '📦',
    tierNames: ['Standard', 'Multi-Key', 'Express']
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
