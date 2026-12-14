import { getNodeCapacity } from './components';
import { COMPUTE_TYPES, STORAGE_TYPES, ROUTING_TYPES, EDGE_TYPES } from './graph';

const SERVICE_PREFIX_BY_TYPE = {
  CDN: 'edge-cdn',
  FIREWALL: 'edge-waf',
  LOAD_BALANCER: 'edge-lb',
  API_GATEWAY: 'api-gateway',
  REVERSE_PROXY: 'reverse-proxy',
  SERVER: 'app-server',
  WORKER: 'queue-worker',
  LAMBDA: 'worker-fn',
  CACHE: 'redis-cache',
  SEARCH_ENGINE: 'search-index',
  MESSAGE_QUEUE: 'kafka-broker',
  DATABASE: 'postgres-db',
  SHARD_DB: 'nosql-shards',
  OBJECT_STORAGE: 's3-storage'
};

/**
 * Assigns deterministic, human-readable industry service names to nodes
 * without leaking internal topology/wire identifiers.
 */
export function buildServiceNameMap(nodes = []) {
  const countsByType = {};
  nodes.forEach(n => {
    countsByType[n.type] = (countsByType[n.type] || 0) + 1;
  });

  const sorted = [...nodes].sort((a, b) => (a.id || '').localeCompare(b.id || ''));
  const seenTypeIdx = {};
  const map = {};

  sorted.forEach(n => {
    const base = SERVICE_PREFIX_BY_TYPE[n.type] || String(n.type || 'svc').toLowerCase();
    if ((countsByType[n.type] || 1) <= 1) {
      map[n.id] = base;
    } else {
      seenTypeIdx[n.type] = (seenTypeIdx[n.type] || 0) + 1;
      map[n.id] = `${base}-${seenTypeIdx[n.type]}`;
    }
  });

  return map;
}

/**
 * Pure deterministic PRNG (Mulberry32) for seeded log noise and sampling.
 */
function createSeededRng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString32(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function formatUtcTimestamp(simTimeSec = 0) {
  const secTotal = Math.max(0, Math.round(simTimeSec));
  const hrs = Math.floor(secTotal / 3600) % 24;
  const mins = Math.floor((secTotal % 3600) / 60);
  const secs = secTotal % 60;
  const pad = v => String(v).padStart(2, '0');
  return `00:${pad(hrs)}:${pad(mins)}:${pad(secs)}`.slice(3); // HH:MM:SS
}

export function formatIsoLogTimestamp(simTimeSec = 0) {
  return `2026-01-01T${formatUtcTimestamp(simTimeSec)}Z`;
}

function computePercentileTriple(baseP50, loadRatio, spreadFactor = 1.0) {
  const p50 = Math.max(1, Math.round(baseP50));
  const tailAmp = 1 + Math.max(0, loadRatio - 0.6) * 0.9 * spreadFactor;
  const p95 = Math.max(p50 + 1, Math.round(p50 * (1.35 + 0.35 * Math.min(2, tailAmp))));
  const p99 = Math.max(p95 + 2, Math.round(p50 * (1.75 + 0.65 * Math.min(2.5, tailAmp))));
  return { p50Ms: p50, p95Ms: p95, p99Ms: p99 };
}

/**
 * Computes per-node observability metrics strictly from live simulation state.
 * Invariant: components with zero inbound traffic report 0 across all numeric metrics.
 */
export function buildNodeMetricsSnapshot({
  nodes = [],
  reachableIds = new Set(),
  nodeFlow = {},
  nodeOutFlow = {},
  perNodeLoadRatio = {},
  nodeQueueMetrics = {},
  cacheHitByNode = {},
  cacheEvictionsByNode = {},
  cacheStampedeByNode = {},
  cacheMissNoOrigin = new Set(),
  unevenComputeMap = {},
  uncomputedByNode = {},
  syncQueueWaitByNode = {},
  cycleDropByNode = {},
  chaosVictimId = null,
  replicationLagMs = 0,
  faults = {},
  retryOutcome = null,
  systemLatencyMs = 20
}) {
  const serviceMap = buildServiceNameMap(nodes);
  const dbSlowdownMs = Math.max(0, faults?.dbSlowdownMs || 0);
  const dbFailRate = Math.min(1, Math.max(0, faults?.dbFailRate || 0));
  const result = {};

  const callerTimeoutCapMs = retryOutcome?.active
    ? Math.min(
        2500,
        Math.max(
          80,
          Math.round(
            (retryOutcome.timeoutMs || 2000) *
              (retryOutcome.retryRps > 0 ? 1 + Math.max(0, Math.min(3, retryOutcome.maxRetries || 0)) : 1)
          )
        )
      )
    : 2500;
  const computeCeilingMs =
    systemLatencyMs > 0 && retryOutcome?.active
      ? Math.min(2500, callerTimeoutCapMs)
      : 2500;
  const maxStorageLatencyMs = 2500;

  nodes.forEach(node => {
    const id = node.id;
    const service = serviceMap[id] || node.type.toLowerCase();
    const flow = nodeFlow[id] || {};
    const isReachable = reachableIds.has(id);
    const rpsIn = isReachable ? Math.max(0, Math.round(flow.totalIn || 0)) : 0;

    if (rpsIn <= 0) {
      result[id] = {
        nodeId: id,
        service,
        nodeType: node.type,
        rpsIn: 0,
        rpsOut: 0,
        errorRate: 0,
        p50Ms: 0,
        p95Ms: 0,
        p99Ms: 0,
        cpuPct: 0,
        poolPct: 0,
        queueDepth: 0,
        cacheHitRate: 0,
        cacheEvictionsRps: 0,
        saturationPct: 0,
        replicaSkewPct: 0,
        instanceLoadsPct: []
      };
      return;
    }

    const loadRatio = Math.max(0, perNodeLoadRatio[id] ?? 0);
    const cpuPct = Math.round(loadRatio * 100);
    const qMeta = nodeQueueMetrics[id];
    const isCompute = COMPUTE_TYPES.has(node.type);
    const isStorage = STORAGE_TYPES.has(node.type);
    const isRouting = ROUTING_TYPES.has(node.type);
    const isEdge = EDGE_TYPES.has(node.type);
    const isCacheLike = node.type === 'CACHE' || node.type === 'SEARCH_ENGINE';

    const cap = isCompute ? getNodeCapacity(node.type, node.tier || 1, node.count || 1) : null;
    const maxConn = cap?.maxConnections || 0;
    const poolRatio = isCompute
      ? retryOutcome?.active
        ? retryOutcome.connectionPoolLoad || 0
        : maxConn > 0
          ? (rpsIn * 0.03) / maxConn
          : 0
      : 0;
    const poolPct = isCompute ? Math.round(poolRatio * 100) : 0;

    const queueDepth = qMeta ? Math.round(qMeta.backlog || 0) : 0;
    const cacheHitRate = isCacheLike
      ? Number((cacheHitByNode[id] ?? 0).toFixed(4))
      : 0;

    const chaosHit = chaosVictimId === id && (node.count || 1) === 1 && (node.tier || 1) < 3;
    const uncomputedIn = uncomputedByNode[id] || 0;
    const cycleDrops = cycleDropByNode[id] || 0;
    const syncWaitMs = syncQueueWaitByNode[id] || 0;

    let nodeErr = 0;
    if (cycleDrops > 0) {
      nodeErr = Math.max(nodeErr, Math.min(1, cycleDrops / Math.max(1, rpsIn)));
    }
    if (uncomputedIn > 0) {
      nodeErr = Math.max(nodeErr, Math.min(1, uncomputedIn / Math.max(1, rpsIn)));
    }
    if (loadRatio > 1.0) {
      nodeErr = Math.max(nodeErr, Math.min(1, 1 - 1 / loadRatio));
    }
    if (isStorage && dbFailRate > 0) {
      nodeErr = Math.max(nodeErr, dbFailRate);
    }
    if (isCompute && retryOutcome?.active) {
      nodeErr = Math.max(nodeErr, Math.min(1, 1 - (retryOutcome.successRate ?? 1)));
    }
    if (node.type === 'MESSAGE_QUEUE' && qMeta) {
      if ((qMeta.droppedWrites || 0) > 0) {
        nodeErr = Math.max(nodeErr, Math.min(1, qMeta.droppedWrites / Math.max(1, rpsIn)));
      }
      if (syncWaitMs >= 350) {
        nodeErr = Math.max(nodeErr, Math.min(0.9, 0.35 + (syncWaitMs - 350) / 1000));
      }
    }
    if (isCacheLike && cacheMissNoOrigin.has(id)) {
      nodeErr = Math.max(nodeErr, Math.max(0.15, 1 - cacheHitRate));
    }
    if (chaosHit && loadRatio > 1.05) {
      nodeErr = Math.max(nodeErr, 0.55);
    }
    nodeErr = Number(Math.min(1, Math.max(0, nodeErr)).toFixed(4));

    let baseP50 = 6;
    if (isEdge) {
      baseP50 = 4 + (loadRatio > 0.8 ? (loadRatio - 0.8) * 140 : loadRatio * 8);
    } else if (isRouting) {
      baseP50 = 3 + (loadRatio > 0.8 ? (loadRatio - 0.8) * 180 : loadRatio * 6) + (uncomputedIn > 0 ? 45 : 0);
    } else if (isCompute) {
      const retryAdd = retryOutcome?.active ? Math.max(0, (retryOutcome.attemptLatencyMs || 0) * 0.65) : 0;
      baseP50 = Math.max(
        10 + (loadRatio > 0.8 ? (loadRatio - 0.8) * 240 : loadRatio * 18) + syncWaitMs * 0.8,
        retryAdd
      );
    } else if (isCacheLike) {
      const oom = node.evictionPolicy === 'NO_EVICTION' && rpsIn >= 3000;
      const evictRps = cacheEvictionsByNode[id] || 0;
      const inStampede = Boolean(cacheStampedeByNode[id]);
      baseP50 = oom
        ? 22
        : inStampede
          ? 24
          : evictRps >= 200
            ? 8 + Math.min(18, evictRps / 180)
            : loadRatio > 0.8
              ? 8 + (loadRatio - 0.8) * 90
              : 1 + loadRatio * 4;
    } else if (node.type === 'MESSAGE_QUEUE') {
      const qFill = qMeta?.bufferCapacity > 0 ? queueDepth / qMeta.bufferCapacity : 0;
      baseP50 = syncWaitMs > 0 ? syncWaitMs : 4 + qFill * 65 + (loadRatio > 1 ? (loadRatio - 1) * 120 : 0);
    } else if (isStorage) {
      baseP50 =
        10 +
        (loadRatio <= 0.8 ? loadRatio * 18 : 14 + (loadRatio - 0.8) * 280) +
        dbSlowdownMs +
        Math.min(150, (replicationLagMs || 0) * 0.3);
    } else {
      baseP50 = Math.max(5, Math.min(200, systemLatencyMs * 0.4));
    }

    const spreadCapMs = isStorage
      ? maxStorageLatencyMs
      : isCompute || isRouting || isEdge
        ? computeCeilingMs
        : 2500;
    const rawPercentiles = computePercentileTriple(
      baseP50,
      loadRatio,
      syncWaitMs > 0 || dbSlowdownMs > 0 ? 1.45 : 1.0
    );
    const exceedsCap = rawPercentiles.p99Ms > spreadCapMs;
    const p99Ms = Math.min(spreadCapMs, rawPercentiles.p99Ms);
    const p95Ms = exceedsCap
      ? Math.min(p99Ms, rawPercentiles.p95Ms, Math.max(1, Math.round(spreadCapMs * 0.92)))
      : Math.min(p99Ms, rawPercentiles.p95Ms);
    const p50Ms = exceedsCap
      ? Math.min(p95Ms, rawPercentiles.p50Ms, Math.max(1, Math.round(spreadCapMs * 0.74)))
      : Math.min(p95Ms, rawPercentiles.p50Ms);
    const percentiles = { p50Ms, p95Ms, p99Ms };

    const rawOut = Math.round(nodeOutFlow[id] ?? rpsIn);
    const rpsOut = Math.max(0, Math.round(rawOut * (1 - nodeErr)));

    const bufferFillPct =
      qMeta?.bufferCapacity > 0 ? Math.round((queueDepth / qMeta.bufferCapacity) * 100) : 0;
    const saturationPct = Math.max(cpuPct, poolPct, bufferFillPct);
    const skewInfo = unevenComputeMap[id];

    result[id] = {
      nodeId: id,
      service,
      nodeType: node.type,
      rpsIn,
      rpsOut,
      errorRate: nodeErr,
      ...percentiles,
      cpuPct,
      poolPct,
      queueDepth,
      cacheHitRate,
      cacheEvictionsRps: isCacheLike ? Math.round(cacheEvictionsByNode[id] || 0) : 0,
      saturationPct,
      replicaSkewPct: skewInfo?.skewPct || 0,
      instanceLoadsPct: skewInfo?.instanceLoadsPct || []
    };
  });

  return result;
}

function buildFormattedLine({ tsIso, level, service, msg, fields = {}, count = 1, windowSec = 10 }) {
  const fieldPairs = Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}=${typeof v === 'string' && v.includes(' ') ? `"${v}"` : v}`)
    .join(' ');
  const repeatSuffix = count > 1 ? ` x${count} in last ${windowSec}s` : '';
  return `${tsIso} ${level} service=${service} msg="${msg}"${fieldPairs ? ` ${fieldPairs}` : ''}${repeatSuffix}`;
}

/**
 * Generates deterministic, structured candidate log events strictly from current tick state.
 * Never outputs wire syntax, misplaced-component hints, or fix recommendations.
 */
function extractCandidateEvents({ metrics, nodes = [], simTimeSec = 0, faults = {}, rng }) {
  const events = [];
  const nmMap = metrics?.nodeMetrics || {};
  const signals = metrics?.observabilitySignals || {};
  const activeFaults = faults || metrics?._faults || {};
  const nodeMap = {};
  nodes.forEach(n => {
    nodeMap[n.id] = n;
  });

  nodes.forEach(node => {
    const nm = nmMap[node.id];
    if (!nm || nm.rpsIn <= 0) return; // Zero-inbound components stay at 0 and emit no request traffic noise

    const svc = nm.service;
    const rpsIn = nm.rpsIn;
    const isRouting = ROUTING_TYPES.has(node.type);
    const isCompute = COMPUTE_TYPES.has(node.type);
    const isStorage = STORAGE_TYPES.has(node.type);

    // 1. Cycle hop loop detected on node
    if ((signals.cycleDropByNode?.[node.id] || 0) > 0) {
      const dropped = Math.round(signals.cycleDropByNode[node.id]);
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'ERROR',
        code: 'loop_detected_508',
        msg: 'hop limit exceeded routing cycle dropped',
        fields: { status: 508, dropped_rps: dropped, hops_max: 16 },
        weight: Math.max(1, Math.round(dropped / 25))
      });
    }

    // 2. HTTP proxy hitting storage without compute upstream
    if ((signals.uncomputedProxyByNode?.[node.id] || 0) > 0) {
      const failRps = Math.round(signals.uncomputedProxyByNode[node.id]);
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'ERROR',
        code: 'no_healthy_upstream_502',
        msg: 'no healthy upstream application server',
        fields: { status: 502, err: 'bad_gateway', fail_rps: failRps },
        weight: Math.max(2, Math.round(failRps / 25))
      });
    }

    if ((signals.uncomputedStorageByNode?.[node.id] || 0) > 0) {
      const dropped = Math.round(signals.uncomputedStorageByNode[node.id]);
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'ERROR',
        code: 'startup_conn_closed',
        msg: 'connection closed during startup',
        fields: { status: 503, closed_rps: dropped },
        weight: Math.max(2, Math.round(dropped / 25))
      });
    }

    // 3. Chaos / health-check instance failure
    if (metrics?.nodeStatus?.[node.id]?.isDead || (signals.chaosAffectedId === node.id && nm.errorRate > 0.1)) {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'ERROR',
        code: 'health_check_failed',
        msg: 'health check probe timed out',
        fields: { status: 503, check: 'tcp_liveness', err_pct: Math.round(nm.errorRate * 100) },
        weight: Math.max(2, Math.round((rpsIn * Math.max(0.1, nm.errorRate)) / 30))
      });
    }

    // 4. Compute symptoms (pool saturation, 504 timeouts, retries, load skew, breaker/shedding)
    if (COMPUTE_TYPES.has(node.type)) {
      const skew = signals.unevenComputeMap?.[node.id];
      if (skew && skew.skewPct >= 25) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: nm.cpuPct > 95 ? 'ERROR' : 'WARN',
          code: 'worker_load_imbalance',
          msg: 'worker instance load skew elevated',
          fields: {
            hot_cpu_pct: skew.maxInstancePct,
            cold_cpu_pct: skew.minInstancePct,
            skew_pct: skew.skewPct
          },
          weight: Math.max(1, Math.round(rpsIn / 120))
        });
      }

      if (nm.poolPct > 100 || metrics?.poolExhausted) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'CRITICAL',
          code: 'connection_pool_exhausted',
          msg: 'connection pool exhausted awaiting worker slot',
          fields: {
            in_flight: metrics?.nodeStatus?.[node.id]?.inFlightConnections ?? metrics?.inFlightConnections ?? 0,
            pool_max: metrics?.nodeStatus?.[node.id]?.maxConnections ?? metrics?.maxConnections ?? 0,
            pool_pct: nm.poolPct
          },
          weight: Math.max(3, Math.round((rpsIn * Math.max(0.2, nm.errorRate)) / 20))
        });
      }

      if ((metrics?.timeoutRate || 0) > 0.05) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'upstream_timeout_504',
          msg: 'upstream request deadline exceeded',
          fields: {
            status: 504,
            timeout_ms: metrics.timeoutMs ?? 2000,
            p99_ms: nm.p99Ms,
            timeout_pct: Math.round(metrics.timeoutRate * 100)
          },
          weight: Math.max(2, Math.round((rpsIn * metrics.timeoutRate) / 25))
        });
      }

      if (
        (metrics?.failedRps || 0) > 20 &&
        (metrics?.timeoutRate || 0) <= 0.05 &&
        (metrics?.rejectedByBreakerRps || 0) <= 0 &&
        (metrics?.shedRps || 0) <= 0 &&
        nm.cpuPct <= 105
      ) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'upstream_failed_503',
          msg: 'upstream storage request errors elevated',
          fields: {
            status: 503,
            fail_rps: Math.round(metrics.failedRps),
            err_pct: Math.round(nm.errorRate * 100),
            attempt_mult: `${Number(metrics?.attemptMultiplier || 1).toFixed(1)}x`
          },
          weight: Math.max(2, Math.round((metrics.failedRps || 50) / 30))
        });
      }

      if ((metrics?.retryRps || 0) > 50 || (metrics?.attemptMultiplier || 1) > 1.15) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: (metrics.attemptMultiplier || 1) > 1.8 ? 'ERROR' : 'WARN',
          code: 'retry_amplification',
          msg: 'upstream retry attempts elevated',
          fields: {
            attempts_rps: Math.round(metrics.totalAttemptsRps || rpsIn),
            retry_rps: Math.round(metrics.retryRps || 0),
            mult: `${Number(metrics.attemptMultiplier || 1).toFixed(1)}x`
          },
          weight: Math.max(2, Math.round((metrics.retryRps || 100) / 40))
        });
      }

      if ((metrics?.rejectedByBreakerRps || 0) > 0) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'WARN',
          code: 'circuit_breaker_open',
          msg: 'circuit breaker state open failing fast',
          fields: {
            state: metrics.circuitBreakerState || 'OPEN',
            rejected_rps: Math.round(metrics.rejectedByBreakerRps)
          },
          weight: Math.max(2, Math.round(metrics.rejectedByBreakerRps / 35))
        });
      }

      if ((metrics?.shedRps || 0) > 0) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'WARN',
          code: 'load_shed_429',
          msg: 'ingress concurrency threshold shed request',
          fields: { status: 429, shed_rps: Math.round(metrics.shedRps) },
          weight: Math.max(2, Math.round(metrics.shedRps / 35))
        });
      }

      if (signals.sessionBrokenNodes?.has(node.id)) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'session_state_miss',
          msg: 'local session state miss returning unauthorized',
          fields: { status: 401, rps_in: rpsIn },
          weight: Math.max(2, Math.round(rpsIn / 80))
        });
      }

      if (signals.syncQueueWaitByNode?.[node.id] >= 300) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'sync_wait_broker_stall',
          msg: 'request thread blocked waiting for synchronous response',
          fields: {
            status: 504,
            wait_ms: Math.round(signals.syncQueueWaitByNode[node.id]),
            p99_ms: nm.p99Ms
          },
          weight: Math.max(2, Math.round(rpsIn / 30))
        });
      }
    }

    // 5. Cache symptoms (stampede miss spike / high evictions / OOM / unservable miss)
    if (node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') {
      const oom = node.evictionPolicy === 'NO_EVICTION' && rpsIn >= 3000;
      const stampede = signals.cacheStampedeByNode?.[node.id];
      const evictRps = Math.round(nm.cacheEvictionsRps || 0);
      const missRps = Math.round(rpsIn * (1 - nm.cacheHitRate));

      if (stampede) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'CRITICAL',
          code: 'cache_miss_spike',
          msg: 'sudden key expiry burst causing cache miss spike',
          fields: {
            hit_ratio: nm.cacheHitRate.toFixed(2),
            miss_rps: missRps,
            burst_mult: `${Number(stampede.spikeMult || 1.38).toFixed(1)}x`
          },
          weight: Math.max(3, Math.round(missRps / 60))
        });
      } else if (oom || evictRps >= 150 || nm.cacheHitRate < 0.4) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: oom ? 'ERROR' : 'WARN',
          code: oom
            ? 'cache_oom_eviction'
            : evictRps >= 150
              ? 'cache_evictions_high'
              : 'cache_miss_ratio_high',
          msg: oom
            ? 'memory limit reached command rejected OOM'
            : evictRps >= 150
              ? 'eviction rate elevated memory pressure forcing key churn'
              : 'cache miss ratio elevated',
          fields: {
            hit_ratio: nm.cacheHitRate.toFixed(2),
            ...(evictRps >= 150 ? { evict_rps: evictRps } : {}),
            miss_rps: missRps,
            rps_in: rpsIn
          },
          weight: Math.max(2, Math.round((evictRps >= 150 ? evictRps : rpsIn) / 80))
        });
      }
      if (signals.writeBackRiskNodes?.has(node.id)) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'volatile_ack_unflushed',
          msg: 'buffered mutations acknowledged before durable flush',
          fields: { pending_sync: true, rps_in: rpsIn },
          weight: Math.max(1, Math.round(rpsIn / 120))
        });
      }
    }

    // 6. Queue symptoms (backlog rising, overflow, missing consumer commit, synchronous wait)
    if (node.type === 'MESSAGE_QUEUE') {
      const qMeta = signals.nodeQueueMetrics?.[node.id];
      const depth = qMeta ? Math.round(qMeta.backlog || 0) : 0;
      const cap = qMeta ? Math.round(qMeta.bufferCapacity || 0) : 0;
      const dropped = qMeta ? Math.round(qMeta.droppedWrites || 0) : 0;
      const netDelta = qMeta ? Math.round((qMeta.enqueueRate || 0) - (qMeta.drainRate || 0)) : 0;

      if ((signals.syncQueueWaitByNode?.[node.id] || 0) >= 300) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'broker_sync_poll_latency',
          msg: 'synchronous read poll stalled in queue',
          fields: {
            wait_ms: Math.round(signals.syncQueueWaitByNode[node.id]),
            rps_in: rpsIn
          },
          weight: Math.max(2, Math.round(rpsIn / 30))
        });
      }
      if (dropped > 0) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'CRITICAL',
          code: 'queue_publish_rejected',
          msg: 'broker publish rejected capacity exceeded',
          fields: { dropped_rps: dropped, depth, max_depth: cap },
          weight: Math.max(3, Math.round(dropped / 25))
        });
      } else if (depth > 0 && netDelta > 50) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'WARN',
          code: 'queue_depth_rising',
          msg: 'queue depth rising drain slower than enqueue',
          fields: { depth, max_depth: cap, growth_rps: netDelta },
          weight: Math.max(1, Math.round(netDelta / 80))
        });
      }
      if (qMeta && qMeta.hasConsumerPath === false && rpsIn > 0) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: 'ERROR',
          code: 'consumer_offset_stalled',
          msg: 'consumer group active=0 offset commit stalled',
          fields: { depth, rps_in: rpsIn },
          weight: Math.max(2, Math.round(rpsIn / 60))
        });
      }
    }

    // 7. Database symptoms (slow query duration, full read pressure, saturation, replication lag)
    if (isStorage) {
      const dbArr = signals.dbArrivals?.[node.id] || { read: 0, write: 0 };
      const totalReadIn = Math.round(dbArr.read || 0);
      const totalWriteIn = Math.round(dbArr.write || 0);
      if (nm.p95Ms >= 100 || nm.cpuPct > 100) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: nm.cpuPct > 125 || (activeFaults?.dbFailRate || 0) > 0 ? 'CRITICAL' : 'ERROR',
          code: 'db_slow_query_saturated',
          msg: 'slow query duration exceeded SLA threshold',
          fields: {
            duration_ms: nm.p99Ms,
            qps_in: rpsIn,
            read_qps: totalReadIn,
            write_qps: totalWriteIn,
            cpu_pct: nm.cpuPct
          },
          weight: Math.max(3, Math.round((rpsIn * Math.max(0.2, nm.cpuPct / 100)) / 40))
        });
      }
      if ((metrics?.replicationLagMs || 0) > 40) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: metrics.replicationLagMs > 150 ? 'ERROR' : 'WARN',
          code: 'replication_lag_elevated',
          msg: 'replica apply lag elevated',
          fields: {
            lag_ms: Math.round(metrics.replicationLagMs),
            write_qps: totalWriteIn
          },
          weight: Math.max(1, Math.round(metrics.replicationLagMs / 25))
        });
      }
      if (totalReadIn > 0 && (metrics?.cacheHitRate || 0) === 0 && totalReadIn >= 1500) {
        events.push({
          nodeId: node.id,
          service: svc,
          level: nm.cpuPct > 90 ? 'WARN' : 'INFO',
          code: 'db_full_read_pressure',
          msg: 'primary query engine executing full uncached read scan volume',
          fields: { read_qps: totalReadIn, cpu_pct: nm.cpuPct, p95_ms: nm.p95Ms },
          weight: 1
        });
      }
    }

    // 8. Generic node overload when >105% capacity and not yet emitted as DB/Pool
    if (nm.cpuPct > 105 && !isStorage && nm.poolPct <= 100) {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'ERROR',
        code: 'node_cpu_saturated',
        msg: 'worker saturation returning overloaded responses',
        fields: { status: 503, cpu_pct: nm.cpuPct, rps_in: rpsIn, p99_ms: nm.p99Ms },
        weight: Math.max(2, Math.round((rpsIn * Math.max(0.1, nm.errorRate)) / 35))
      });
    }

    // 9. Deterministic INFO noise mixed cleanly with error signals
    const jitteredP50 = Math.max(1, nm.p50Ms + Math.round((rng() - 0.5) * 2));
    if (isRouting) {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'INFO',
        code: 'info_lb_health',
        msg: 'health probe pass active endpoints',
        fields: { rps_in: rpsIn, rps_out: nm.rpsOut, p50_ms: jitteredP50 },
        weight: 1
      });
    } else if (isCompute) {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'INFO',
        code: 'info_http_batch',
        msg: 'request worker sample',
        fields: { rps_in: rpsIn, err_pct: Math.round(nm.errorRate * 100), pool_pct: nm.poolPct, p50_ms: jitteredP50 },
        weight: 1
      });
    } else if (node.type === 'CACHE' || node.type === 'SEARCH_ENGINE') {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'INFO',
        code: 'info_cache_stats',
        msg: 'keyspace lookup metrics sample',
        fields: { rps_in: rpsIn, hit_ratio: nm.cacheHitRate.toFixed(2), p50_ms: jitteredP50 },
        weight: 1
      });
    } else if (isStorage) {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'INFO',
        code: 'info_db_checkpoint',
        msg: 'query engine stats snapshot',
        fields: { qps_in: rpsIn, cpu_pct: nm.cpuPct, p95_ms: nm.p95Ms },
        weight: 1
      });
    } else {
      events.push({
        nodeId: node.id,
        service: svc,
        level: 'INFO',
        code: 'info_edge_tick',
        msg: 'traffic telemetry sample',
        fields: { rps_in: rpsIn, rps_out: nm.rpsOut, p50_ms: jitteredP50 },
        weight: 1
      });
    }
  });

  return events;
}

export function createInitialLogState(seed = 42, windowSec = 10) {
  return {
    seed,
    windowSec,
    seq: 0,
    lastSignatureHash: null,
    // signatureKey -> Array<{ sec, count }>
    buckets: {},
    // signatureKey -> lastEmittedSec
    lastEmitSec: {},
    entries: []
  };
}

/**
 * Advances log aggregation deterministically by 1 simulated tick.
 * Repeating error signatures aggregate over the trailing `windowSec` window
 * with growing `xN in last 10s` counts, rate-limited to avoid log flooding, and
 * stop emitting cleanly once the root condition disappears.
 */
export function advanceLogState(prevState, { metrics, nodes = [], simTimeSec = 1, maxEntries = 200, faults = {} }) {
  const base = prevState || createInitialLogState(42, 10);
  const seed = base.seed ?? 42;
  const windowSec = base.windowSec ?? 10;
  const rng = createSeededRng((seed ^ hashString32(`t:${simTimeSec}`)) >>> 0);

  // Compute structural design signature to detect active config changes cleanly
  const sigStr = nodes
    .map(n => `${n.id}:${n.type}:${n.tier}:${n.count}:${n.timeoutMs}:${n.maxRetries}:${n.backoffMode}:${n.circuitBreaker}:${n.loadShedding}:${n.evictionPolicy}:${n.stampedeProtection}:${n.consistencyMode}`)
    .sort()
    .join('|') + `|err:${Math.round((metrics?.errorRate || 0) * 100)}|db:${Math.round((metrics?.dbLoad || 0) * 100)}`;
  const _sigHash = hashString32(sigStr);

  const candidates = extractCandidateEvents({
    metrics,
    nodes,
    simTimeSec,
    faults,
    rng
  });

  // Deterministic ordering by nodeId then code
  candidates.sort((a, b) =>
    a.nodeId !== b.nodeId ? a.nodeId.localeCompare(b.nodeId) : a.code.localeCompare(b.code)
  );

  const nextBuckets = { ...base.buckets };
  const nextLastEmit = { ...base.lastEmitSec };
  const activeSigSet = new Set();
  const nextEntries = [...base.entries];
  let seq = base.seq || 0;
  const tsIso = formatIsoLogTimestamp(simTimeSec);
  const ts = formatUtcTimestamp(simTimeSec);

  // Prune old time-window samples for inactive keys when fixed!
  Object.keys(nextBuckets).forEach(sigKey => {
    const filtered = (nextBuckets[sigKey] || []).filter(b => simTimeSec - b.sec < windowSec);
    if (filtered.length > 0) nextBuckets[sigKey] = filtered;
    else delete nextBuckets[sigKey];
  });

  candidates.forEach(ev => {
    const isErrorOrWarn = ev.level !== 'INFO';
    const sigKey = `${ev.nodeId}::${ev.code}`;
    activeSigSet.add(sigKey);

    if (!isErrorOrWarn) {
      // Rate-limit INFO noise deterministically (~every 2s or initial tick) so signal mixes cleanly with noise
      const lastInfo = nextLastEmit[sigKey];
      const shouldEmitInfo = lastInfo === undefined || simTimeSec - lastInfo >= 2 || rng() < 0.35;
      if (!shouldEmitInfo) return;
      nextLastEmit[sigKey] = simTimeSec;
      seq += 1;
      const formatted = buildFormattedLine({
        tsIso,
        level: ev.level,
        service: ev.service,
        msg: ev.msg,
        fields: ev.fields,
        count: 1,
        windowSec
      });
      nextEntries.push({
        id: `log-${seq}`,
        seq,
        ts,
        tsIso,
        simTimeSec,
        level: ev.level,
        service: ev.service,
        nodeId: ev.nodeId,
        code: ev.code,
        count: 1,
        windowSec,
        fields: ev.fields,
        message: ev.msg,
        formatted
      });
      return;
    }

    // Aggregate repeating symptom counts over sliding 10s window
    const existingSamples = (nextBuckets[sigKey] || []).filter(b => simTimeSec - b.sec < windowSec);
    const updatedSamples = [...existingSamples, { sec: simTimeSec, count: ev.weight }];
    nextBuckets[sigKey] = updatedSamples;
    const windowTotal = updatedSamples.reduce((sum, s) => sum + s.count, 0);

    // Rate-limit identical repeating symptoms: emit first occurrence + every 2s while persisting
    const lastErrEmit = nextLastEmit[sigKey];
    const shouldEmit = lastErrEmit === undefined || simTimeSec - lastErrEmit >= 2;
    if (!shouldEmit) return;

    nextLastEmit[sigKey] = simTimeSec;
    seq += 1;
    const formatted = buildFormattedLine({
      tsIso,
      level: ev.level,
      service: ev.service,
      msg: ev.msg,
      fields: ev.fields,
      count: windowTotal,
      windowSec
    });
    nextEntries.push({
      id: `log-${seq}`,
      seq,
      ts,
      tsIso,
      simTimeSec,
      level: ev.level,
      service: ev.service,
      nodeId: ev.nodeId,
      code: ev.code,
      count: windowTotal,
      windowSec,
      fields: ev.fields,
      message: ev.msg,
      formatted
    });
  });

  // Clear inactive rate-limit memory for fixed symptoms so if a cause resolves, it stops cleanly
  Object.keys(nextLastEmit).forEach(sigKey => {
    if (!activeSigSet.has(sigKey)) {
      delete nextLastEmit[sigKey];
      delete nextBuckets[sigKey];
    }
  });

  return {
    seed,
    windowSec,
    seq,
    lastSignatureHash: _sigHash,
    buckets: nextBuckets,
    lastEmitSec: nextLastEmit,
    entries: nextEntries.slice(-maxEntries)
  };
}

/**
 * Filter helper shared by LogSource implementations.
 */
export function filterLogEntries(entries = [], { service = 'ALL', nodeId = null, level = 'ALL', search = '' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  const lvlFilter = String(level || 'ALL').toUpperCase();
  const svcFilter = String(service || 'ALL');

  return entries.filter(entry => {
    if (nodeId && entry.nodeId !== nodeId) return false;
    if (svcFilter !== 'ALL' && entry.service !== svcFilter) return false;
    if (lvlFilter !== 'ALL' && entry.level !== lvlFilter) return false;
    if (q) {
      const hay = `${entry.formatted} ${entry.service} ${entry.message} ${entry.code}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * LogSource abstraction so UI components consume logs uniformly whether sourced
 * from the simulation engine, Redis/Kafka tailers, or Docker container streams.
 */
export function createEngineLogSource({ seed = 42, windowSec = 10, maxEntries = 200, initialEntries = null } = {}) {
  let state = createInitialLogState(seed, windowSec);
  if (Array.isArray(initialEntries)) {
    state = { ...state, entries: initialEntries.slice(-maxEntries), seq: initialEntries.length };
  }
  const listeners = new Set();
  const notify = () => listeners.forEach(fn => fn());

  return {
    kind: 'engine',
    getState() {
      return state;
    },
    setLogState(nextState) {
      state = nextState || createInitialLogState(seed, windowSec);
      notify();
    },
    syncLogState(nextState) {
      state = nextState || createInitialLogState(seed, windowSec);
    },
    ingestTick({ metrics, nodes, simTimeSec, faults }) {
      state = advanceLogState(state, { metrics, nodes, simTimeSec, maxEntries, faults });
      notify();
      return state;
    },
    getEntries(filter = {}) {
      return filterLogEntries(state.entries, filter);
    },
    getServices() {
      const seen = new Set();
      state.entries.forEach(e => {
        if (e.service) seen.add(e.service);
      });
      return Array.from(seen).sort();
    },
    reset(nextSeed = seed) {
      state = createInitialLogState(nextSeed, windowSec);
      notify();
    },
    subscribe(listener) {
      if (typeof listener === 'function') listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
