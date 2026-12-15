/**
 * Central JS Category & Status Token Mapping.
 * References CSS custom properties defined in `src/styles/tokens.css`
 * so cards, wires, palette parts, legends, and charts share one source of truth.
 */

export const COMPONENT_CATEGORIES = {
  network: {
    id: 'network',
    label: 'Network / Edge',
    shortLabel: 'Network',
    color: 'var(--cat-network)',
    tint: 'var(--cat-network-tint)',
    border: 'var(--cat-network-border)',
    depth: 'var(--cat-network-depth)',
    hex: '#4EA8A0',
    badgeClass: 'cat-badge-network',
    dotStyle: { backgroundColor: 'var(--cat-network)' }
  },
  compute: {
    id: 'compute',
    label: 'Compute',
    shortLabel: 'Compute',
    color: 'var(--cat-compute)',
    tint: 'var(--cat-compute-tint)',
    border: 'var(--cat-compute-border)',
    depth: 'var(--cat-compute-depth)',
    hex: '#C78854',
    badgeClass: 'cat-badge-compute',
    dotStyle: { backgroundColor: 'var(--cat-compute)' }
  },
  cache: {
    id: 'cache',
    label: 'Cache & Search',
    shortLabel: 'Cache',
    color: 'var(--cat-cache)',
    tint: 'var(--cat-cache-tint)',
    border: 'var(--cat-cache-border)',
    depth: 'var(--cat-cache-depth)',
    hex: '#BAA556',
    badgeClass: 'cat-badge-cache',
    dotStyle: { backgroundColor: 'var(--cat-cache)' }
  },
  messaging: {
    id: 'messaging',
    label: 'Messaging',
    shortLabel: 'Messaging',
    color: 'var(--cat-messaging)',
    tint: 'var(--cat-messaging-tint)',
    border: 'var(--cat-messaging-border)',
    depth: 'var(--cat-messaging-depth)',
    hex: '#9D7BC7',
    badgeClass: 'cat-badge-messaging',
    dotStyle: { backgroundColor: 'var(--cat-messaging)' }
  },
  storage: {
    id: 'storage',
    label: 'Storage',
    shortLabel: 'Storage',
    color: 'var(--cat-storage)',
    tint: 'var(--cat-storage-tint)',
    border: 'var(--cat-storage-border)',
    depth: 'var(--cat-storage-depth)',
    hex: '#6A95C9',
    badgeClass: 'cat-badge-storage',
    dotStyle: { backgroundColor: 'var(--cat-storage)' }
  }
};

export const CATEGORY_LEGEND_ORDER = ['network', 'compute', 'cache', 'messaging', 'storage'];

export const COMPONENT_TYPE_TO_CATEGORY = {
  CDN: 'network',
  FIREWALL: 'network',
  LOAD_BALANCER: 'network',
  REVERSE_PROXY: 'network',
  API_GATEWAY: 'network',
  SERVER: 'compute',
  WORKER: 'compute',
  LAMBDA: 'compute',
  CACHE: 'cache',
  SEARCH_ENGINE: 'cache',
  MESSAGE_QUEUE: 'messaging',
  DATABASE: 'storage',
  SHARD_DB: 'storage',
  OBJECT_STORAGE: 'storage'
};

export function getComponentCategoryKey(type) {
  return COMPONENT_TYPE_TO_CATEGORY[type] || 'compute';
}

export function getCategoryToken(categoryOrType) {
  if (COMPONENT_CATEGORIES[categoryOrType]) return COMPONENT_CATEGORIES[categoryOrType];
  return COMPONENT_CATEGORIES[getComponentCategoryKey(categoryOrType)] || COMPONENT_CATEGORIES.compute;
}

export const STATUS_TOKENS = {
  ok: 'var(--status-ok)',
  warn: 'var(--status-warn)',
  danger: 'var(--status-danger)',
  info: 'var(--status-info)'
};
