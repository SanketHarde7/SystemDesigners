/**
 * Central UI strings dictionary.
 * All visible labels use plain English first and pair industry acronyms in parentheses.
 * Tooltips describe what a control or metric means in one sentence, with zero fix hints.
 */

export const BANNED_SHORT_PATTERNS = [
  /\bCh\.\s*\d*/i,
  /\bLvl\b/i,
  /\bErr\b/,
  /\batt\b/,
  /\bconns\b/i,
  /\bThru\b/,
  /\bevict\b/,
  /^SW$/i,
  /\bExp Backoff\b/i,
  /\bMax Retries\b/i,
  /\bNo Evict\b/i,
  /\bAvg\b/,
  /\bPing\b/i,
  /\bREQ IN\b/,
  /\bOVERALL P99\b/,
  /\bAVG PEAK\b/,
  /\bCOST \/ 1K RPS\b/,
  /\b0 req\/s\b/
];

export function findBannedShortNames(text = '') {
  if (!text || typeof text !== 'string') return [];
  const matches = [];
  for (const re of BANNED_SHORT_PATTERNS) {
    const m = text.match(re);
    if (m) matches.push(m[0]);
  }
  return matches;
}

export const COMPONENT_DISPLAY_NAMES = Object.freeze({
  CDN: {
    name: 'Content Delivery Network (CDN)',
    shortLabel: 'Content Delivery Network (CDN)',
    tooltip: 'Edge locations that serve static images and scripts close to users.'
  },
  FIREWALL: {
    name: 'Web Firewall (WAF)',
    shortLabel: 'Web Firewall (WAF)',
    tooltip: 'Filters abusive bot floods before requests reach your servers.'
  },
  LOAD_BALANCER: {
    name: 'Load Balancer',
    shortLabel: 'Load Balancer',
    tooltip: 'Distributes incoming user requests evenly across connected servers.'
  },
  REVERSE_PROXY: {
    name: 'Reverse Proxy',
    shortLabel: 'Reverse Proxy',
    tooltip: 'Handles encrypted connections and reuses backend network sockets.'
  },
  API_GATEWAY: {
    name: 'Application Gateway (API)',
    shortLabel: 'Application Gateway (API)',
    tooltip: 'Routes API traffic and checks request rate limits at the front door.'
  },
  SERVER: {
    name: 'Application Server',
    shortLabel: 'Application Server',
    tooltip: 'Runs your core application logic and talks to caches and databases.'
  },
  WORKER: {
    name: 'Background Worker',
    shortLabel: 'Background Worker',
    tooltip: 'Reads waiting write tasks from a message queue at a steady pace.'
  },
  LAMBDA: {
    name: 'Serverless Function',
    shortLabel: 'Serverless Function',
    tooltip: 'Runs event handlers on demand without managing fixed servers.'
  },
  CACHE: {
    name: 'In-Memory Cache',
    shortLabel: 'In-Memory Cache',
    tooltip: 'Stores frequently read answers in fast memory to avoid hitting storage.'
  },
  SEARCH_ENGINE: {
    name: 'Search Index',
    shortLabel: 'Search Index',
    tooltip: 'Answers complex text lookups rapidly using an indexed memory store.'
  },
  MESSAGE_QUEUE: {
    name: 'Message Queue',
    shortLabel: 'Message Queue',
    tooltip: 'Holds sudden write bursts temporarily so databases do not drop updates.'
  },
  DATABASE: {
    name: 'Primary and Replica database',
    shortLabel: 'Primary and Replica database',
    tooltip: 'Stores permanent records with one primary writer and optional read copies.'
  },
  SHARD_DB: {
    name: 'Sharded Database',
    shortLabel: 'Sharded Database',
    tooltip: 'Splits records across multiple database partitions to handle heavy writes.'
  },
  OBJECT_STORAGE: {
    name: 'Object Storage',
    shortLabel: 'Object Storage',
    tooltip: 'Stores large user files such as photos, videos, and backups durably.'
  }
});

export const UI_HEADER_STRINGS = Object.freeze({
  missionSwitchTooltip: 'Choose which system design scenario or lesson to open.',
  budgetPowerTooltip: 'Monthly spending in dollars versus budget, and power draw in megawatts (MW).',
  budgetUnitSuffix: 'budget',
  powerUnitFull: 'megawatts (MW)',
  serviceGoalTooltip: 'Service goal (SLO): shows whether response speed and failures meet the target.',
  serviceGoalStates: {
    brokenPath: 'Missing Connection',
    goalMetPrefix: 'Service Goal Met',
    atRiskPrefix: 'Service Goal at Risk',
    goalMissedPrefix: 'Service Goal Missed'
  },
  testDesign: {
    label: 'Test Design',
    busyLabel: 'Testing...',
    tooltip: 'Run all traffic stages against the scenario service goals (SLO).'
  },
  moreMenu: {
    label: 'More',
    tooltip: 'Open layout tools, code export, component guide, and display settings.'
  },
  trackLabels: {
    LEARN: 'Learn Track',
    ACTION: 'Action Track',
    MISSIONS: 'Guided Labs',
    INCIDENT: 'Incident Drill'
  },
  moreActions: {
    tidyLayout: { label: 'Tidy Diagram Layout', tooltip: 'Arrange existing cards neatly from left to right without changing wires.' },
    aiCoach: { label: 'System Overview and Coach', tooltip: 'Open bottleneck summary charts and architecture notes.' },
    exportCode: { label: 'Export Infrastructure Code', tooltip: 'View starter container and cloud templates for your current diagram.' },
    componentGuide: { label: 'Component Guide', tooltip: 'Browse plain explanations for every infrastructure component.' },
    trafficCalculator: { label: 'Traffic and Capacity Calculator', tooltip: 'Estimate read, write, and storage bandwidth before building.' },
    scenarioBrief: { label: 'Scenario Brief', tooltip: 'Read traffic goals and workload requirements for this scenario.' },
    leaderboard: { label: 'Score Leaderboard', tooltip: 'Compare stars and average peak speed against recorded designs.' },
    customScenario: { label: 'Create Custom Scenario', tooltip: 'Build a custom workload with your own request rate and budget.' },
    unlockAll: { label: 'Unlock All Components', tooltip: 'Make every component available immediately on the palette.' },
    resetCanvas: { label: 'Reset Diagram', tooltip: 'Restore this scenario to its starting components and wires.' }
  },
  animationSetting: {
    heading: 'Animation Setting',
    tooltip: 'Choose full animated flow, calm essential motion, or completely static screens.'
  },
  soundSetting: {
    label: 'Sound Effects',
    on: 'Enabled',
    muted: 'Muted',
    tooltip: 'Turn user interface sound cues on or off.'
  }
});

export const UI_PALETTE_STRINGS = Object.freeze({
  categories: {
    network: {
      railLabel: 'Network',
      title: 'Network and Traffic Routing',
      tooltip: 'Components that filter, secure, and distribute incoming user traffic.'
    },
    compute: {
      railLabel: 'Compute',
      title: 'Application Compute',
      tooltip: 'Servers and workers that run your application code.'
    },
    cache: {
      railLabel: 'Cache',
      title: 'Fast Memory Cache and Search',
      tooltip: 'Fast lookup layers that absorb repeated read requests.'
    },
    messaging: {
      railLabel: 'Queue',
      title: 'Message Queues',
      tooltip: 'Buffers that hold write bursts before background processing.'
    },
    storage: {
      railLabel: 'Storage',
      title: 'Permanent Data Storage',
      tooltip: 'Databases and file stores that keep records durable.'
    }
  },
  collapseButtonTooltip: 'Collapse or expand the left component strip.',
  tutorialButtonTooltip: 'Open a short interactive visual tour showing how this component works.'
});

export const UI_PANEL_STRINGS = Object.freeze({
  tabs: {
    overview: {
      label: 'Overview',
      tooltip: 'Shows component health, request rate, capacity tiers, and copy count.'
    },
    behavior: {
      label: 'Behavior',
      tooltip: 'Shows routing, cache cleanup, consistency, timeout, and retry rules.'
    },
    metrics: {
      label: 'Metrics',
      tooltip: 'Shows live throughput, failure percentage, and response speed charts.'
    },
    logs: {
      label: 'Logs',
      tooltip: 'Shows timestamped runtime events produced by this component.'
    }
  },
  cardSummaryLabels: {
    load: { label: 'Current Load', tooltip: 'How close this component is to 100% of its safe capacity.' },
    trafficIn: { label: 'Requests per second (RPS)', tooltip: 'Incoming requests arriving at this card each second.' },
    errorRate: { label: 'Failed percentage', tooltip: 'Share of requests failing or timing out here.' }
  },
  scaleLabels: {
    hardwareHeading: 'Machine Size (Scale Up)',
    hardwareTooltip: 'Increase hardware power for higher throughput per card at higher cost.',
    copiesHeading: 'Multiple Copies (Scale Out)',
    copiesTooltip: 'Add independent unwired copies on the canvas to share traffic.',
    removeCardLabel: 'Remove Selected Card',
    removeCardTooltip: 'Delete this card and its attached wires from the canvas.'
  },
  wireLabels: {
    heading: 'Selected Connection',
    rps: { label: 'Requests per second (RPS)', tooltip: 'Requests traveling along this wire every second.' },
    delay: { label: 'Wire Delay (Latency)', tooltip: 'Milliseconds of response time along this connection.' },
    errorRate: { label: 'Failed percentage', tooltip: 'Share of requests along this wire that returned errors.' },
    retries: { label: 'Extra retry requests', tooltip: 'Repeated requests generated by upstream retry settings.' },
    removeWireLabel: 'Remove Selected Connection',
    removeWireTooltip: 'Disconnect this wire between the two components.'
  }
});

export const UI_DOCK_STRINGS = Object.freeze({
  runLabel: 'Run',
  runTooltip: 'Start second-by-second live traffic simulation.',
  pauseLabel: 'Pause',
  pauseTooltip: 'Pause continuous live simulation.',
  stepLabel: 'Step 1 second',
  stepTooltip: 'Advance the live simulation by one second.',
  speedTooltip: 'Switch simulation playback speed between 1x and 5x.',
  spikeLabel: 'Traffic Burst',
  spikeTooltip: 'Send a temporary surge of user traffic into the system.',
  slowDbLabel: 'Slow Storage',
  slowDbTooltip: 'Simulate a temporary three-second slowdown on database storage.',
  resetLabel: 'Reset',
  resetTooltip: 'Clear live chart history and reset queue backlogs.',
  tabs: {
    charts: {
      label: 'Charts',
      tooltip: 'Live second-by-second graphs for traffic, response time, failures, and queues.'
    },
    logs: {
      label: 'Logs',
      tooltip: 'Live timestamped system messages across every component.'
    },
    replay: {
      label: 'Replay',
      tooltip: 'Scrub second-by-second snapshots recorded during the last design test.'
    }
  },
  chartCards: {
    rps: {
      title: 'Requests per second (RPS)',
      tooltip: 'Incoming request rate arriving at the entry point each second.'
    },
    latency: {
      title: 'Slowest 1% of requests (p99 latency)',
      tooltip: 'Ninety-nine percent of requests finish within this response time.'
    },
    errorRate: {
      title: 'Failed requests percentage',
      tooltip: 'Percentage of requests that failed or timed out each second.'
    },
    queueBacklog: {
      title: 'Waiting messages in queue',
      tooltip: 'Number of queued write messages currently waiting for storage.'
    }
  },
  replayEmpty: 'Run Test Design to capture a second-by-second test replay.'
});

export const UI_METRIC_TOOLTIPS = Object.freeze({
  goodput: 'Successful requests delivered (Goodput): useful requests finished without error each second.',
  successRate: 'Percentage of total user requests completed successfully.',
  latency: 'Slowest 1% of requests (p99 latency): millisecond time threshold faster than 99% of calls.',
  attempts: 'Total send attempts per user request including automatic retries.',
  connectionPool: 'Active server worker connections waiting on downstream answers.',
  cacheHitRate: 'Percentage of read requests answered directly from fast memory cache.',
  evictions: 'Cache items removed per second when cache memory becomes full.'
});

export const UI_BEHAVIOR_STRINGS = Object.freeze({
  sessionsHeading: 'Where User Sessions Live',
  sessionsTooltip: 'Choose whether user sessions stay inside each server memory or live externally.',
  statelessLabel: 'External (Stateless)',
  statefulLabel: 'Inside Server Memory (Stateful)',
  loadBalancingHeading: 'Traffic Distribution Rule (Routing)',
  loadBalancingTooltip: 'Determines how incoming requests pick among connected servers.',
  cacheEvictionHeading: 'Memory Cleanup Rule (Eviction policy)',
  cacheEvictionTooltip: 'Decides which items are dropped when cache memory fills up.',
  cacheSyncHeading: 'Cache and Database Sync Method',
  cacheSyncTooltip: 'Defines when cached data is written or refreshed alongside storage.',
  stampedeHeading: 'Key Expiry and Rebuild Guard',
  stampedeTooltip: 'Controls how the cache handles popular keys when they expire.',
  consistencyHeading: 'Database Consistency Guarantee',
  consistencyTooltip: 'Trades immediate strict correctness against higher write speed.',
  deliveryHeading: 'Message Delivery Guarantee',
  deliveryTooltip: 'Chooses between guaranteeing delivery with potential repeats or dropping overloaded items.',
  timeoutRetryHeading: 'Timeouts and Retries',
  requestTimeoutLabel: 'Maximum Wait Time (Request timeout)',
  requestTimeoutTooltip: 'Maximum milliseconds a caller waits for a response before giving up.',
  maxRetriesLabel: 'Maximum Retry Attempts',
  maxRetriesTooltip: 'How many extra times a caller re-sends a failed or timed-out request.',
  backoffLabel: 'Wait Between Retries (Backoff strategy)',
  backoffTooltip: 'How long a caller pauses before trying a failed request again.',
  retryBudgetLabel: 'Maximum Extra Retry Traffic (Retry budget)',
  retryBudgetTooltip: 'Caps extra retry volume so retries cannot overwhelm downstream services.',
  circuitBreakerLabel: 'Automatic Fault Cutout (Circuit breaker)',
  circuitBreakerTooltip: 'Temporarily stops calling an overloaded dependency so it can drain and recover.',
  loadSheddingLabel: 'Drop Excess Traffic Early (Load shedding)',
  loadSheddingTooltip: 'Rejects overflow requests immediately when server connection slots are full.',
  idempotencyLabel: 'Duplicate Request Guard (Idempotency key)',
  idempotencyTooltip: 'Ensures retried payment or write requests are applied only once.'
});

export function formatComponentCapacitySummary(type, cap) {
  if (!cap) return '0 requests per second';
  if (cap.writeRps) {
    return `${formatCompactNumber(cap.readRps)} reads per second · ${formatCompactNumber(cap.writeRps)} writes per second`;
  }
  return `${formatCompactNumber(cap.rps || 0)} requests per second`;
}

export function formatCompactNumber(val) {
  const n = Number(val || 0);
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${Math.round(n)}`;
}
