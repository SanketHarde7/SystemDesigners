import { step } from './simulation';

export const MAX_LIVE_HISTORY_POINTS = 60;

export function createLiveSession(mission = null) {
  return {
    isRunning: false,
    speed: 1,
    simTimeSec: 0,
    spikeRemainingSec: 0,
    spikeMult: mission?.burstMult ?? 1.85,
    simState: {
      queueDepths: {},
      droppedWrites: 0,
      replicationLagMs: 0,
      elapsedSec: 0
    },
    lastMetrics: null,
    history: []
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

export function stepLiveSession(session, { mission, nodes, connections }, dt = 1) {
  const stepDt = Math.max(0.1, dt);
  const spikeActive = session.spikeRemainingSec > 0;
  const mult = spikeActive ? session.spikeMult || 1.85 : 1.0;
  const activeRps = Math.round((mission?.targetRps || 0) * mult);

  const { state: nextSimState, metrics } = step(
    session.simState,
    {
      nodes,
      connections,
      targetRps: activeRps,
      trafficProfile: mission?.trafficProfile,
      requiresStrongConsistency: Boolean(mission?.requiresStrongConsistency)
    },
    stepDt
  );

  const nextTimeSec = Number((session.simTimeSec + stepDt).toFixed(2));
  const nextSpikeRemaining = Math.max(0, Number((session.spikeRemainingSec - stepDt).toFixed(2)));

  const point = {
    t: nextTimeSec,
    rps: activeRps,
    latencyMs: metrics.latencyMs,
    errorRate: metrics.errorRate ?? 0,
    queueBacklog: metrics.queueBacklogPeak ?? 0,
    bufferCapacity: metrics.totalQueueBufferCapacity ?? 0,
    droppedWrites: metrics.droppedWrites ?? 0,
    spikeActive
  };

  const nextHistory = [...session.history, point].slice(-MAX_LIVE_HISTORY_POINTS);

  return {
    session: {
      ...session,
      simTimeSec: nextTimeSec,
      spikeRemainingSec: nextSpikeRemaining,
      simState: nextSimState,
      lastMetrics: metrics,
      history: nextHistory
    },
    metrics,
    point
  };
}
