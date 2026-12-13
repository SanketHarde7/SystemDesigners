import { WEAPON_REGISTRY } from './weapons';

export const CAPTION_STEP_META = [
  { key: 'what', label: 'What it is' },
  { key: 'why', label: 'Why it exists' },
  { key: 'where', label: 'Where it sits' },
  { key: 'tradeoff', label: 'Trade-off' }
];

/**
 * Data-driven 8–10s interactive SVG/CSS tutorial specs for every component.
 * Rendered by ComponentTutorialModal; no video files required.
 */
export const COMPONENT_TUTORIALS = {
  LOAD_BALANCER: {
    id: 'LOAD_BALANCER',
    title: 'Application Load Balancer',
    durationMs: 9000,
    diagram: {
      pattern: 'fanout',
      leftLabel: 'Users',
      centerLabel: 'Load Balancer',
      rightLabels: ['Server A', 'Server B'],
      accentCategory: 'network',
      showFailoverNode: true
    },
    captions: {
      what: 'Sits in front of app servers and routes each incoming request to a healthy backend.',
      why: 'Prevents one hot server from melting while sibling servers sit idle.',
      where: 'Between incoming edge/users and your compute server tier.',
      tradeoff: 'Adds a small hop of latency, and a single balancer is itself a failure point.'
    }
  },
  SERVER: {
    id: 'SERVER',
    title: 'App Compute Cluster',
    durationMs: 9000,
    diagram: {
      pattern: 'tier_pipeline',
      leftLabel: 'Requests',
      centerLabel: 'App Server',
      rightLabels: ['CPU Slots', 'Storage'],
      accentCategory: 'compute'
    },
    captions: {
      what: 'Stateless compute node that runs your API logic and holds active request connections.',
      why: 'Every business rule, auth check, and upstream call executes here.',
      where: 'Middle compute tier between routing/load balancers and data stores.',
      tradeoff: 'Scaling up a bigger box has a ceiling; scaling out needs a load balancer.'
    }
  },
  DATABASE: {
    id: 'DATABASE',
    title: 'Relational SQL Database',
    durationMs: 9000,
    diagram: {
      pattern: 'primary_replica',
      leftLabel: 'App Servers',
      centerLabel: 'SQL Primary',
      rightLabels: ['Writes (Locked)', 'Read Replicas'],
      accentCategory: 'storage'
    },
    captions: {
      what: 'ACID disk database with one write primary and optional asynchronous read replicas.',
      why: 'Keeps orders, balances, and relational records consistent without lost updates.',
      where: 'Back storage tier behind servers, caches, and async workers.',
      tradeoff: 'Replicas boost reads only; every write still lands on the single primary.'
    }
  },
  CACHE: {
    id: 'CACHE',
    title: 'In-Memory Redis Cache',
    durationMs: 9000,
    diagram: {
      pattern: 'short_circuit',
      leftLabel: 'App Server',
      centerLabel: 'Redis Cache',
      rightLabels: ['RAM Hit <1ms', 'DB Miss'],
      accentCategory: 'cache'
    },
    captions: {
      what: 'RAM key-value store serving hot reads in under a millisecond with LRU/TTL.',
      why: 'Absorbs repetitive reads before they reach slower disk databases.',
      where: 'Between your app server and database on hot read paths.',
      tradeoff: 'Memory is finite; key expiration bursts or writes risk stale data.'
    }
  },
  MESSAGE_QUEUE: {
    id: 'MESSAGE_QUEUE',
    title: 'Event Streaming Queue',
    durationMs: 9000,
    diagram: {
      pattern: 'buffer_drain',
      leftLabel: 'Spike Writes',
      centerLabel: 'Message Queue',
      rightLabels: ['Workers', 'Database'],
      accentCategory: 'messaging'
    },
    captions: {
      what: 'Durable FIFO buffer that stores async jobs during surges for steady draining.',
      why: 'Protects databases from sudden write floods by decoupling request bursts.',
      where: 'After app servers on async write paths feeding background workers.',
      tradeoff: 'Adds eventual consistency; placing it on synchronous reads stalls users.'
    }
  },
  WORKER: {
    id: 'WORKER',
    title: 'Queue Worker',
    durationMs: 8800,
    diagram: {
      pattern: 'buffer_drain',
      leftLabel: 'Message Queue',
      centerLabel: 'Async Worker',
      rightLabels: ['Batched DB Write'],
      accentCategory: 'compute'
    },
    captions: {
      what: 'Dedicated background consumer pulling queued jobs at a controlled steady pace.',
      why: 'Keeps write bursts off your user-facing web server connection pools.',
      where: 'Immediately downstream of a message queue before storage.',
      tradeoff: 'Cannot answer live HTTP user reads directly; requires idempotent writes.'
    }
  },
  CDN: {
    id: 'CDN',
    title: 'Global Edge CDN',
    durationMs: 8800,
    diagram: {
      pattern: 'short_circuit',
      leftLabel: 'Global Users',
      centerLabel: 'Edge CDN PoP',
      rightLabels: ['Cached Asset', 'Origin Fetch'],
      accentCategory: 'network'
    },
    captions: {
      what: 'Distributed edge servers caching images, JS, and media close to users.',
      why: 'Cuts continent-crossing latency and keeps static traffic off your origin.',
      where: 'Outermost network edge directly facing incoming users.',
      tradeoff: 'Great for static assets, useless for uncacheable personalized writes.'
    }
  },
  FIREWALL: {
    id: 'FIREWALL',
    title: 'WAF & Rate Limiter',
    durationMs: 8800,
    diagram: {
      pattern: 'filter_gate',
      leftLabel: 'Users + Bots',
      centerLabel: 'Edge WAF',
      rightLabels: ['Clean Traffic', '429 Blocked'],
      accentCategory: 'network'
    },
    captions: {
      what: 'Perimeter filter enforcing rate limits and scrubbing automated bot floods.',
      why: 'Drops malicious requests early before they burn server CPU and DB pools.',
      where: 'At the network edge ahead of load balancers and app servers.',
      tradeoff: 'Aggressive rules risk false-positive 429 blocks on shared NAT networks.'
    }
  },
  REVERSE_PROXY: {
    id: 'REVERSE_PROXY',
    title: 'Reverse Proxy',
    durationMs: 8800,
    diagram: {
      pattern: 'fanout',
      leftLabel: 'Clients',
      centerLabel: 'Reverse Proxy',
      rightLabels: ['Keepalive Pool'],
      accentCategory: 'network'
    },
    captions: {
      what: 'Lightweight edge proxy terminating TLS and multiplexing upstream sockets.',
      why: 'Shields app servers from slow client connections at very low cost.',
      where: 'In front of compute tiers, often paired with load balancers for HA.',
      tradeoff: 'Lacks built-in global anycast or rich API gateway policy controls.'
    }
  },
  API_GATEWAY: {
    id: 'API_GATEWAY',
    title: 'Managed API Gateway',
    durationMs: 8800,
    diagram: {
      pattern: 'fanout',
      leftLabel: 'Clients',
      centerLabel: 'API Gateway',
      rightLabels: ['Auth + Quota', 'Backends'],
      accentCategory: 'network'
    },
    captions: {
      what: 'Managed routing front door handling auth tokens, throttling, and fan-out.',
      why: 'Centralizes cross-cutting API security and traffic governance.',
      where: 'Edge entry point in front of microservices or serverless compute.',
      tradeoff: 'Higher per-node cost and management overhead than a bare proxy.'
    }
  },
  LAMBDA: {
    id: 'LAMBDA',
    title: 'Serverless Compute',
    durationMs: 8800,
    diagram: {
      pattern: 'tier_pipeline',
      leftLabel: 'Event Spike',
      centerLabel: 'Functions',
      rightLabels: ['Auto-Scale', 'Storage'],
      accentCategory: 'compute'
    },
    captions: {
      what: 'Auto-scaling ephemeral functions billed per request with near-instant burst room.',
      why: 'Handles spiky workloads without idle VM capacity waiting around.',
      where: 'Compute layer behind API gateways, queues, or load balancers.',
      tradeoff: 'Strict consistency workloads can hit lock contention on downstream DBs.'
    }
  },
  SHARD_DB: {
    id: 'SHARD_DB',
    title: 'Sharded NoSQL Cluster',
    durationMs: 9200,
    diagram: {
      pattern: 'shard_ring',
      leftLabel: 'Write Flood',
      centerLabel: 'Hash Router',
      rightLabels: ['Shard 1', 'Shard 2', 'Shard N'],
      accentCategory: 'storage'
    },
    captions: {
      what: 'Partitioned storage cluster splitting keys horizontally across independent nodes.',
      why: 'Breaks the single-primary write ceiling when writes exceed one SQL node.',
      where: 'Storage tier replacing or complementing SQL on high-write workloads.',
      tradeoff: 'Higher cost and complexity; no native cross-shard ACID joins.'
    }
  },
  SEARCH_ENGINE: {
    id: 'SEARCH_ENGINE',
    title: 'Search Index Cluster',
    durationMs: 8800,
    diagram: {
      pattern: 'short_circuit',
      leftLabel: 'Text Query',
      centerLabel: 'Inverted Index',
      rightLabels: ['Fast Match', 'Origin DB'],
      accentCategory: 'cache'
    },
    captions: {
      what: 'Inverted-index query engine built for fast full-text and multi-filter lookups.',
      why: 'Stops wildcard text searches from locking SQL tables with full scans.',
      where: 'Beside primary storage on catalog and search read paths.',
      tradeoff: 'Not a primary source of truth; index refreshes lag slightly behind writes.'
    }
  },
  OBJECT_STORAGE: {
    id: 'OBJECT_STORAGE',
    title: 'Cloud Object Storage',
    durationMs: 8800,
    diagram: {
      pattern: 'short_circuit',
      leftLabel: 'Media Blobs',
      centerLabel: 'Object Bucket',
      rightLabels: ['11x9 Durable', 'Metadata DB'],
      accentCategory: 'storage'
    },
    captions: {
      what: 'Durable blob store built for images, videos, backups, and static uploads.',
      why: 'Keeps heavy binary payloads out of costly SQL rows and compute RAM.',
      where: 'Static/blob destination wired from CDN edges or upload endpoints.',
      tradeoff: 'Higher first-byte latency if served directly without an edge CDN.'
    }
  }
};

export function getComponentTutorial(componentId) {
  return COMPONENT_TUTORIALS[componentId] || null;
}

/**
 * Validates that every component in WEAPON_REGISTRY has an 8-10s data-driven
 * tutorial definition with all 4 single-line captions and valid diagram config.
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
    if (!tut.diagram || !tut.diagram.pattern || !tut.diagram.centerLabel) {
      errors.push(`Tutorial "${id}" missing diagram pattern/labels.`);
    }
    if (!tut.captions || typeof tut.captions !== 'object') {
      errors.push(`Tutorial "${id}" missing captions object.`);
      return;
    }
    CAPTION_STEP_META.forEach(({ key }) => {
      const text = tut.captions[key];
      if (!text || typeof text !== 'string' || !text.trim()) {
        errors.push(`Tutorial "${id}" missing caption "${key}".`);
      } else if (text.includes('\n') || text.length > 125) {
        errors.push(`Tutorial "${id}" caption "${key}" must be a crisp single line <= 125 chars.`);
      }
    });
  });

  return { valid: errors.length === 0, errors };
}
