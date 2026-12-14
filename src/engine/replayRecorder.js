import { createInitialLogState, advanceLogState } from './observability';

export const MAX_REPLAY_SNAPSHOTS = 120;
export const MAX_REPLAY_LOGS = 240;

function pickMetricsSnapshot(m = {}) {
  return {
    totalCost: m.totalCost ?? 0,
    totalPower: m.totalPower ?? 0,
    hasSPOF: Boolean(m.hasSPOF),
    hasBrokenPath: Boolean(m.hasBrokenPath),
    hasCycle: Boolean(m.hasCycle),
    unconnectedCount: m.unconnectedCount ?? 0,
    ingressRoots: m.ingressRoots || [],
    readsToDatabase: m.readsToDatabase ?? 0,
    writesToDatabase: m.writesToDatabase ?? 0,
    serverLoad: m.serverLoad ?? 0,
    dbLoad: m.dbLoad ?? 0,
    lbLoad: m.lbLoad ?? 0,
    latencyMs: m.latencyMs ?? 0,
    errorRate: m.errorRate ?? 0,
    successRate: m.successRate ?? 1,
    goodput: m.goodput ?? 0,
    failedRps: m.failedRps ?? 0,
    retryRps: m.retryRps ?? 0,
    timeoutMs: m.timeoutMs,
    maxRetries: m.maxRetries,
    attemptMultiplier: m.attemptMultiplier ?? 1,
    totalAttemptsRps: m.totalAttemptsRps ?? m.offeredRps ?? 0,
    timeoutRate: m.timeoutRate ?? 0,
    shedRps: m.shedRps ?? 0,
    rejectedByBreakerRps: m.rejectedByBreakerRps ?? 0,
    inFlightConnections: m.inFlightConnections ?? 0,
    maxConnections: m.maxConnections ?? 0,
    connectionPoolLoad: m.connectionPoolLoad ?? 0,
    poolExhausted: Boolean(m.poolExhausted),
    duplicateCharges: m.duplicateCharges ?? 0,
    circuitBreakerState: m.circuitBreakerState ?? 'CLOSED',
    cacheHitRate: m.cacheHitRate ?? 0,
    botFiltered: m.botFiltered ?? 0,
    staticOffloaded: m.staticOffloaded ?? 0,
    writeBufferActive: Boolean(m.writeBufferActive),
    offeredRps: m.offeredRps ?? m.netIncomingRps ?? 0,
    netIncomingRps: m.netIncomingRps ?? 0,
    nodeStatus: m.nodeStatus || {},
    nodeMetrics: m.nodeMetrics || {},
    edgeTraffic: m.edgeTraffic || {},
    queueAlerts: m.queueAlerts || [],
    queueBacklogPeak: m.queueBacklogPeak ?? 0,
    totalQueueBufferCapacity: m.totalQueueBufferCapacity ?? 0,
    droppedWrites: m.droppedWrites ?? 0,
    replicationLagMs: m.replicationLagMs ?? 0
  };
}

function isSnapshotFailing(m = {}, faults = {}) {
  return Boolean(
    m.hasBrokenPath ||
      m.hasCycle ||
      m.poolExhausted ||
      (m.errorRate || 0) >= 0.05 ||
      (m.droppedWrites || 0) > 0 ||
      (m.dbLoad || 0) > 1.05 ||
      (m.serverLoad || 0) > 1.05 ||
      (faults?.dbSlowdownMs || 0) > 0 ||
      (faults?.dbFailRate || 0) > 0 ||
      faults?.zoneOutage ||
      faults?.cacheStampede
  );
}

/**
 * Records bounded per-second test execution snapshots without re-simulating on scrub.
 * Uses append-only log & series slicing so memory stays O(1) per node per second.
 */
export function createReplayRecorder(seed = 42, { maxSnapshots = MAX_REPLAY_SNAPSHOTS, maxLogs = MAX_REPLAY_LOGS } = {}) {
  const snapshots = [];
  const markers = [];
  const nodeSeries = {};
  let logState = createInitialLogState(seed, 10);
  let allLogs = [];

  let prevOfferedRps = null;
  let prevStageIdx = -1;
  let wasFailing = false;
  let totalSec = 0;

  return {
    recordTick({
      metrics,
      nodes = [],
      offeredRps = 0,
      stageIdx = 0,
      stageLabel = 'Wave 1',
      faults = {},
      isBurstStart = false
    }) {
      totalSec += 1;
      const snapMetrics = pickMetricsSnapshot(metrics);

      // Advance log stream using live full metrics (with observabilitySignals) during test run
      const prevSeq = logState.seq || 0;
      logState = advanceLogState(logState, {
        metrics,
        nodes,
        simTimeSec: totalSec,
        maxEntries: maxLogs,
        faults
      });
      const addedLogs = logState.entries.filter(e => (e.seq || 0) > prevSeq);
      if (addedLogs.length > 0) {
        allLogs.push(...addedLogs);
        if (allLogs.length > maxLogs) {
          allLogs = allLogs.slice(-maxLogs);
        }
      }

      // Append 1 sample per node for sparklines cleanly
      const nmMap = snapMetrics.nodeMetrics || {};
      let seriesLen = 0;
      nodes.forEach(n => {
        const nm = nmMap[n.id];
        if (!nodeSeries[n.id]) nodeSeries[n.id] = [];
        nodeSeries[n.id].push(
          nm
            ? { t: totalSec, ...nm }
            : {
                t: totalSec,
                nodeId: n.id,
                service: n.type.toLowerCase(),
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
                cacheEvictionsRps: 0
              }
        );
        if (nodeSeries[n.id].length > maxSnapshots) {
          nodeSeries[n.id] = nodeSeries[n.id].slice(-maxSnapshots);
        }
        seriesLen = Math.max(seriesLen, nodeSeries[n.id].length);
      });

      const tickEvents = [];
      const isSpike =
        isBurstStart ||
        (prevOfferedRps !== null && prevOfferedRps > 0 && offeredRps >= prevOfferedRps * 1.32 && stageIdx !== prevStageIdx) ||
        Boolean(faults?.cacheStampede);

      if (isSpike) {
        tickEvents.push('spike');
      }

      const failingNow = isSnapshotFailing(snapMetrics, faults);
      if (failingNow && !wasFailing) {
        tickEvents.push('failure');
      } else if (!failingNow && wasFailing && (snapMetrics.errorRate || 0) < 0.02) {
        tickEvents.push('recovery');
      }

      prevOfferedRps = offeredRps;
      prevStageIdx = stageIdx;
      wasFailing = failingNow;

      const snapIdx = snapshots.length;
      snapshots.push({
        index: snapIdx,
        second: totalSec,
        stageIdx,
        stageLabel,
        offeredRps,
        metrics: snapMetrics,
        logCount: allLogs.length,
        seriesLen,
        events: tickEvents
      });

      tickEvents.forEach(kind => {
        markers.push({
          index: snapIdx,
          second: totalSec,
          kind,
          label:
            kind === 'spike'
              ? `Spike · t=${totalSec}s`
              : kind === 'failure'
                ? `Failure · t=${totalSec}s`
                : `Recovery · t=${totalSec}s`
        });
      });

      // Bound memory strictly to `maxSnapshots`
      if (snapshots.length > maxSnapshots) {
        const dropCount = snapshots.length - maxSnapshots;
        snapshots.splice(0, dropCount);
        snapshots.forEach((s, idx) => {
          s.index = idx;
        });
        // Keep markers aligned to valid surviving indices
        for (let i = markers.length - 1; i >= 0; i--) {
          markers[i].index -= dropCount;
          if (markers[i].index < 0) markers.splice(i, 1);
        }
      }
    },

    buildReplayData() {
      return {
        snapshots,
        markers,
        nodeSeries,
        logEntries: allLogs,
        totalSeconds: snapshots.length > 0 ? snapshots[snapshots.length - 1].second : 0
      };
    }
  };
}

export function getReplaySnapshotAt(replay, index = 0) {
  const snaps = replay?.snapshots;
  if (!Array.isArray(snaps) || snaps.length === 0) return null;
  const safeIdx = Math.max(0, Math.min(snaps.length - 1, Math.round(index)));
  return snaps[safeIdx];
}

export function getReplayLogsAt(replay, index = 0) {
  const snap = getReplaySnapshotAt(replay, index);
  const all = replay?.logEntries || [];
  if (!snap) return { entries: [] };
  const maxSec = snap.second ?? 0;
  return { entries: all.filter(e => (e.simTimeSec ?? 0) <= maxSec) };
}

export function getReplayNodeHistoryAt(replay, index = 0) {
  const snap = getReplaySnapshotAt(replay, index);
  const seriesMap = replay?.nodeSeries || {};
  if (!snap) return {};
  const maxSec = snap.second ?? 0;
  const sliced = {};
  Object.entries(seriesMap).forEach(([id, arr]) => {
    sliced[id] = arr.filter(pt => (pt.t ?? 0) <= maxSec);
  });
  return sliced;
}
