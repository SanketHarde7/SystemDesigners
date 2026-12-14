import { step } from './simulation';
import { createInitialRetryState } from './retries';
import { createInitialLogState, advanceLogState } from './observability';
import { resolveStageFaultAt, resolveDeterministicOutageStep } from './scenarios';

export const MAX_LIVE_HISTORY_POINTS = 60;

export function createLiveSession(mission = null, seed = 42) {
  return {
    isRunning: false,
    speed: 1,
    seed,
    simTimeSec: 0,
    spikeRemainingSec: 0,
    spikeMult: mission?.burstMult ?? 1.85,
    slowdownRemainingSec: 0,
    slowdownMs: 350,
    simState: {
      queueDepths: {},
      droppedWrites: 0,
      replicationLagMs: 0,
      elapsedSec: 0,
      retryState: createInitialRetryState()
    },
    lastMetrics: null,
    history: [],
    nodeHistory: {},
    logState: createInitialLogState(seed, 10)
  };
}

export function triggerLiveSpike(session, mission = null) {
  const duration = mission?.burstSeconds ?? 8;
  const mult = mission?.burstMult ?? 1.85;
  return {
    ...session,
    spikeRemainingSec: duration,
    spikeMult: mult
  };
}

export function triggerLiveSlowdown(session, durationSec = 3, slowdownMs = 350) {
  return {
    ...session,
    slowdownRemainingSec: durationSec,
    slowdownMs
  };
}

export function stepLiveSession(session, { mission, nodes, connections, faultOverride = null }, dt = 1) {
  const stepDt = Math.max(0.1, dt);
  let activeStage = mission?.activeStage || null;
  let stageLocalSec = session.simTimeSec;

  if (mission?.mode === 'SANDBOX_SCENARIO' && !activeStage && Array.isArray(mission.stages) && mission.stages.length > 0) {
    let cursor = 0;
    for (let i = 0; i < mission.stages.length; i++) {
      const st = mission.stages[i];
      const dur = Math.max(1, st.durationSec || 6);
      if (session.simTimeSec < cursor + dur || i === mission.stages.length - 1) {
        activeStage = st;
        stageLocalSec = Math.max(0, session.simTimeSec - cursor);
        break;
      }
      cursor += dur;
    }
  }

  const spikeActive = session.spikeRemainingSec > 0;
  const mult = spikeActive ? session.spikeMult || 1.85 : 1.0;
  const baseRps = activeStage?.rps ?? mission?.targetRps ?? 0;
  const activeRps = Math.round(baseRps * mult);
  const activeTrafficProfile = activeStage?.trafficProfile || mission?.trafficProfile;

  const slowdownActive = (session.slowdownRemainingSec || 0) > 0;
  const scheduledSlowdown = slowdownActive
    ? { dbSlowdownMs: session.slowdownMs || 350, dbFailRate: 0 }
    : { dbSlowdownMs: 0, dbFailRate: 0 };

  // Support optional time-scripted incident fault profile in missions (Phase 3) and Stage events (Phase B)
  let missionFault = {};
  if (typeof mission?.getFaultAt === 'function') {
    missionFault = mission.getFaultAt(session.simTimeSec) || {};
  } else if (activeStage && !mission?.activeStage) {
    missionFault = resolveStageFaultAt(activeStage, stageLocalSec);
  } else if (mission?.faultSchedule) {
    const nextSec = session.simTimeSec;
    const hit = mission.faultSchedule.find(
      w => nextSec >= w.startSec && nextSec < w.endSec
    );
    if (hit) missionFault = hit;
  }

  const effectiveFaults = {
    dbSlowdownMs: Math.max(
      scheduledSlowdown.dbSlowdownMs,
      missionFault.dbSlowdownMs || 0,
      faultOverride?.dbSlowdownMs || 0
    ),
    dbFailRate: Math.max(
      scheduledSlowdown.dbFailRate,
      missionFault.dbFailRate || 0,
      faultOverride?.dbFailRate || 0
    ),
    zoneOutage: Boolean(missionFault.zoneOutage || faultOverride?.zoneOutage),
    zoneOutageTypes: missionFault.zoneOutageTypes || faultOverride?.zoneOutageTypes || null,
    cacheStampede: Boolean(missionFault.cacheStampede || faultOverride?.cacheStampede),
    stampedeSpikeMult: missionFault.cacheStampede || faultOverride?.cacheStampede
      ? (missionFault.stampedeSpikeMult ?? faultOverride?.stampedeSpikeMult ?? 1.38)
      : 1,
    workingSetGb: activeStage?.workingSetGb ?? mission?.workingSetGb ?? faultOverride?.workingSetGb ?? 0
  };

  const { state: nextSimState, metrics } = resolveDeterministicOutageStep(
    session.simState,
    {
      nodes,
      connections,
      targetRps: activeRps,
      trafficProfile: activeTrafficProfile,
      requiresStrongConsistency: Boolean(mission?.requiresStrongConsistency),
      faults: effectiveFaults
    },
    stepDt
  );

  const nextTimeSec = Number((session.simTimeSec + stepDt).toFixed(2));
  const nextSpikeRemaining = Math.max(0, Number((session.spikeRemainingSec - stepDt).toFixed(2)));
  const nextSlowdownRemaining = Math.max(
    0,
    Number(((session.slowdownRemainingSec || 0) - stepDt).toFixed(2))
  );

  const point = {
    t: nextTimeSec,
    rps: activeRps,
    goodput: metrics.goodput ?? activeRps,
    attemptMultiplier: metrics.attemptMultiplier ?? 1,
    totalAttemptsRps: metrics.totalAttemptsRps ?? activeRps,
    latencyMs: metrics.latencyMs,
    hasBrokenPath: Boolean(metrics.hasBrokenPath),
    errorRate: metrics.errorRate ?? 0,
    successRate: metrics.successRate ?? 1,
    queueBacklog: metrics.queueBacklogPeak ?? 0,
    bufferCapacity: metrics.totalQueueBufferCapacity ?? 0,
    droppedWrites: metrics.droppedWrites ?? 0,
    duplicateCharges: metrics.duplicateCharges ?? 0,
    circuitBreakerState: metrics.circuitBreakerState ?? 'CLOSED',
    shedRps: metrics.shedRps ?? 0,
    rejectedByBreakerRps: metrics.rejectedByBreakerRps ?? 0,
    inFlightConnections: metrics.inFlightConnections ?? 0,
    maxConnections: metrics.maxConnections ?? 0,
    connectionPoolLoad: metrics.connectionPoolLoad ?? 0,
    spikeActive,
    slowdownActive: effectiveFaults.dbSlowdownMs > 0 || effectiveFaults.dbFailRate > 0
  };

  const nextHistory = [...session.history, point].slice(-MAX_LIVE_HISTORY_POINTS);

  const prevNodeHistory = session.nodeHistory || {};
  const nextNodeHistory = {};
  const nodeMetricsMap = metrics.nodeMetrics || {};
  (nodes || []).forEach(n => {
    const nm = nodeMetricsMap[n.id];
    const entry = nm
      ? { t: nextTimeSec, ...nm }
      : {
          t: nextTimeSec,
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
        };
    nextNodeHistory[n.id] = [...(prevNodeHistory[n.id] || []), entry].slice(-MAX_LIVE_HISTORY_POINTS);
  });

  const nextLogState = advanceLogState(
    session.logState || createInitialLogState(session.seed ?? 42, 10),
    {
      metrics,
      nodes,
      simTimeSec: nextTimeSec,
      faults: effectiveFaults
    }
  );

  return {
    session: {
      ...session,
      simTimeSec: nextTimeSec,
      spikeRemainingSec: nextSpikeRemaining,
      slowdownRemainingSec: nextSlowdownRemaining,
      simState: nextSimState,
      lastMetrics: metrics,
      history: nextHistory,
      nodeHistory: nextNodeHistory,
      logState: nextLogState
    },
    metrics,
    point
  };
}

/**
 * Deterministically runs `ticks` 1-second simulation steps on the current topology to produce
 * initial log aggregation (`xN in last 10s`) and per-node metric time-series.
 */
export function simulateObservabilityWindow({
  mission,
  nodes = [],
  connections = [],
  ticks = 8,
  seed = 42,
  faultOverride = null
}) {
  let sess = createLiveSession(mission, seed);
  for (let i = 0; i < Math.max(1, ticks); i++) {
    sess = stepLiveSession(sess, { mission, nodes, connections, faultOverride }, 1).session;
  }
  return {
    session: sess,
    logState: sess.logState,
    nodeHistory: sess.nodeHistory,
    lastMetrics: sess.lastMetrics
  };
}
