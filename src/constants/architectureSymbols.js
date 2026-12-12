// Vibrant yet comfortable studio colors per stage & component (Anti-glare soft backgrounds)

export const ARCHITECTURE_STAGES = [
  {
    id: 'EDGE',
    step: 1,
    title: 'Edge & Shield',
    shortTitle: 'Edge',
    subtitle: 'Block bots & cache media',
    color: '#0284C7',
    iconBg: '#E0F2FE',
    iconBorder: '#7DD3FC',
    shadowColor: '#7DD3FC',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    dotClass: 'bg-sky-500',
    spawnX: 205
  },
  {
    id: 'ROUTING',
    step: 2,
    title: 'Traffic Router',
    shortTitle: 'Route',
    subtitle: 'Verify & split traffic',
    color: '#059669',
    iconBg: '#D1FAE5',
    iconBorder: '#6EE7B7',
    shadowColor: '#6EE7B7',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    dotClass: 'bg-emerald-500',
    spawnX: 400
  },
  {
    id: 'COMPUTE',
    step: 3,
    title: 'App Compute',
    shortTitle: 'Compute',
    subtitle: 'Run core app logic',
    color: '#4F46E5',
    iconBg: '#E0E7FF',
    iconBorder: '#A5B4FC',
    shadowColor: '#A5B4FC',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    dotClass: 'bg-indigo-500',
    spawnX: 595
  },
  {
    id: 'BUFFER',
    step: 4,
    title: 'Speed & Queue',
    shortTitle: 'Speed',
    subtitle: 'Cache reads & buffer writes',
    color: '#D97706',
    iconBg: '#FEF3C7',
    iconBorder: '#FCD34D',
    shadowColor: '#FCD34D',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
    dotClass: 'bg-amber-500',
    spawnX: 790
  },
  {
    id: 'STORAGE',
    step: 5,
    title: 'Data Vault',
    shortTitle: 'Storage',
    subtitle: 'Persist records & files',
    color: '#2563EB',
    iconBg: '#DBEAFE',
    iconBorder: '#93C5FD',
    shadowColor: '#93C5FD',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    dotClass: 'bg-blue-600',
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
    accent: '#0284C7',
    iconBg: '#E0F2FE',
    iconBorder: '#7DD3FC',
    shadowColor: '#7DD3FC',
    glyph: '🌐',
    tierNames: ['Regional', 'Global', 'Hyper-Edge']
  },
  FIREWALL: {
    shortName: 'Firewall / WAF',
    techTag: 'WAF & Rate Limiter',
    roleSummary: 'Blocks DDoS & malicious bots',
    stage: 'EDGE',
    accent: '#E11D48',
    iconBg: '#FFE4E6',
    iconBorder: '#FDA4AF',
    shadowColor: '#FDA4AF',
    glyph: '🛡️',
    tierNames: ['Basic IP', 'Smart WAF', 'AI Shield']
  },
  LOAD_BALANCER: {
    shortName: 'Load Balancer',
    techTag: 'ALB / HAProxy',
    roleSummary: 'Splits traffic across servers',
    stage: 'ROUTING',
    accent: '#059669',
    iconBg: '#D1FAE5',
    iconBorder: '#6EE7B7',
    shadowColor: '#6EE7B7',
    glyph: '🔀',
    tierNames: ['NGINX', 'ALB HA', 'Global Mesh']
  },
  REVERSE_PROXY: {
    shortName: 'Reverse Proxy',
    techTag: 'NGINX / Envoy',
    roleSummary: 'Terminates TLS & pools sockets',
    stage: 'ROUTING',
    accent: '#0F766E',
    iconBg: '#CCFBF1',
    iconBorder: '#5EEAD4',
    shadowColor: '#5EEAD4',
    glyph: '🔁',
    tierNames: ['NGINX', 'HA Pair', 'Envoy Mesh']
  },
  API_GATEWAY: {
    shortName: 'API Gateway',
    techTag: 'Kong / Envoy',
    roleSummary: 'Handles auth & API routing',
    stage: 'ROUTING',
    accent: '#0D9488',
    iconBg: '#CCFBF1',
    iconBorder: '#5EEAD4',
    shadowColor: '#5EEAD4',
    glyph: '🛂',
    tierNames: ['REST GW', 'Envoy', 'Mesh GW']
  },
  SERVER: {
    shortName: 'App Server',
    techTag: 'EC2 / VM Cluster',
    roleSummary: 'Runs core backend logic',
    stage: 'COMPUTE',
    accent: '#4F46E5',
    iconBg: '#E0E7FF',
    iconBorder: '#A5B4FC',
    shadowColor: '#A5B4FC',
    glyph: '⚙️',
    tierNames: ['Small VM', 'Compute VM', 'Metal VM']
  },
  WORKER: {
    shortName: 'Worker',
    techTag: 'Queue Consumer Pool',
    roleSummary: 'Drains async queue jobs',
    stage: 'COMPUTE',
    accent: '#6366F1',
    iconBg: '#E0E7FF',
    iconBorder: '#A5B4FC',
    shadowColor: '#A5B4FC',
    glyph: '🔨',
    tierNames: ['Small Pool', 'Auto Group', 'Batch Sink']
  },
  LAMBDA: {
    shortName: 'Serverless',
    techTag: 'AWS Lambda / Cloud Run',
    roleSummary: 'Auto-scales sudden spikes',
    stage: 'COMPUTE',
    accent: '#7C3AED',
    iconBg: '#EDE9FE',
    iconBorder: '#C4B5FD',
    shadowColor: '#C4B5FD',
    glyph: '⚡',
    tierNames: ['512MB', '2GB Fast', 'Zero-Cold']
  },
  CACHE: {
    shortName: 'Cache',
    techTag: 'Redis / Memcached',
    roleSummary: 'Answers hot reads in <1ms',
    stage: 'BUFFER',
    accent: '#D97706',
    iconBg: '#FEF3C7',
    iconBorder: '#FCD34D',
    shadowColor: '#FCD34D',
    glyph: '🚀',
    tierNames: ['Single RAM', 'Sentinel HA', 'Cluster']
  },
  SEARCH_ENGINE: {
    shortName: 'Search Index',
    techTag: 'Elasticsearch',
    roleSummary: 'Fast text & filter queries',
    stage: 'BUFFER',
    accent: '#EA580C',
    iconBg: '#FFEDD5',
    iconBorder: '#FDBA74',
    shadowColor: '#FDBA74',
    glyph: '🔍',
    tierNames: ['1-Node', '3-Node', 'NVMe Pro']
  },
  MESSAGE_QUEUE: {
    shortName: 'Message Queue',
    techTag: 'Kafka / SQS',
    roleSummary: 'Smooths bursty write traffic',
    stage: 'BUFFER',
    accent: '#9333EA',
    iconBg: '#F3E8FF',
    iconBorder: '#D8B4FE',
    shadowColor: '#D8B4FE',
    glyph: '📨',
    tierNames: ['SQS Queue', 'Kafka 3x', 'Kafka 9x']
  },
  DATABASE: {
    shortName: 'Primary / Replica',
    techTag: 'PostgreSQL / RDS',
    roleSummary: 'Primary writes + read replicas',
    stage: 'STORAGE',
    accent: '#2563EB',
    iconBg: '#DBEAFE',
    iconBorder: '#93C5FD',
    shadowColor: '#93C5FD',
    glyph: '🗄️',
    tierNames: ['Single DB', 'Read Pool', 'Multi-AZ']
  },
  SHARD_DB: {
    shortName: 'Sharded DB',
    techTag: 'DynamoDB / Cassandra',
    roleSummary: 'Massive parallel write scale',
    stage: 'STORAGE',
    accent: '#0891B2',
    iconBg: '#CFFAFE',
    iconBorder: '#67E8F9',
    shadowColor: '#67E8F9',
    glyph: '🧩',
    tierNames: ['4-Shard', '16-Shard', '64-Shard']
  },
  OBJECT_STORAGE: {
    shortName: 'Object Storage',
    techTag: 'Amazon S3 / GCS',
    roleSummary: 'Stores images, videos & logs',
    stage: 'STORAGE',
    accent: '#0284C7',
    iconBg: '#E0F2FE',
    iconBorder: '#7DD3FC',
    shadowColor: '#7DD3FC',
    glyph: '📦',
    tierNames: ['Standard', 'Multi-Key', 'Express']
  }
};

export function getComponentMeta(type) {
  return (
    COMPONENT_SYMBOLS[type] || {
      shortName: type,
      techTag: 'Cloud Node',
      roleSummary: 'System component',
      stage: 'COMPUTE',
      accent: '#2563EB',
      iconBg: '#DBEAFE',
      iconBorder: '#93C5FD',
      shadowColor: '#93C5FD',
      glyph: '⚙️',
      tierNames: ['Tier 1', 'Tier 2', 'Tier 3']
    }
  );
}
