import { step, CHAOS_ELIGIBLE_TYPES, getNodeCapacity } from './simulation';
import { createInitialRetryState, extractRetryPolicy } from './retries';
import { evaluateScenario } from './scenarios';
import { createReplayRecorder } from './replayRecorder';

function evaluateWaveTicks({
  nodes,
  connections,
  mission,
  testRps,
  seconds,
  chaosVictimId,
  initialSimState
}) {
  let simState = initialSimState || {
    queueDepths: {},
    droppedWrites: 0,
    replicationLagMs: 0,
    elapsedSec: 0,
    retryState: createInitialRetryState()
  };

  const startTotalBacklog = Object.values(simState.queueDepths || {}).reduce((a, b) => a + b, 0);

  let peakServerLoad = 0;
  let peakDbLoad = 0;
  let peakLbLoad = 0;
  let peakLatencyMs = 0;
  let endLatencyMs = 0;
  let endServerLoad = 0;
  let endDbLoad = 0;
  let endSuccessRate = 1;
  let endGoodput = 0;
  let endAttemptsRps = 0;
  let peakAttemptsRps = 0;
  let peakAttemptMult = 1;
  let totalDuplicateCharges = 0;
  let totalShedRps = 0;
  let totalRejectedByBreakerRps = 0;
  let totalUserRpsAcrossWave = 0;
  let totalGoodputAcrossWave = 0;
  let peakConnectionPoolLoad = 0;
  let endConnectionPoolLoad = 0;
  let minSuccessRate = 1;
  let peakQueueBacklog = startTotalBacklog;
  let maxBufferCapacity = 0;
  let totalDroppedWrites = 0;
  let totalIngestRejected = 0;
  let totalBufferDropped = 0;
  let totalCost = 0;
  let totalPower = 0;
  let unconnectedCount = 0;
  let anySpof = false;
  let hasQueue = false;
  const waveErrors = new Set();
  const queueStatsById = {};
  const tickRecords = [];

  for (let sec = 0; sec < seconds; sec++) {
    const elapsed = simState.elapsedSec || 0;
    let faultForTick = {};
    if (Array.isArray(mission?.faultSchedule)) {
      const hit = mission.faultSchedule.find(
        w => elapsed >= w.startSec && elapsed < w.endSec
      );
      if (hit) faultForTick = hit;
    }
    const stepped = step(
      simState,
      {
        nodes,
        connections,
        targetRps: testRps,
        trafficProfile: mission.trafficProfile,
        requiresStrongConsistency: Boolean(mission.requiresStrongConsistency),
        chaosVictimId,
        faults: faultForTick
      },
      1
    );
    const metrics = stepped.metrics;
    tickRecords.push({
      metrics,
      offeredRps: testRps,
      faults: faultForTick
    });

    totalCost = metrics.totalCost;
    totalPower = metrics.totalPower;
    unconnectedCount = Math.max(unconnectedCount, metrics.unconnectedCount || 0);
    peakServerLoad = Math.max(peakServerLoad, metrics.serverLoad);
    peakDbLoad = Math.max(peakDbLoad, metrics.dbLoad);
    peakLbLoad = Math.max(peakLbLoad, metrics.lbLoad || 0);
    peakLatencyMs = Math.max(peakLatencyMs, metrics.latencyMs);
    endLatencyMs = metrics.latencyMs;
    endServerLoad = metrics.serverLoad;
    endDbLoad = metrics.dbLoad;
    endSuccessRate = metrics.successRate ?? 1;
    endGoodput = metrics.goodput ?? testRps;
    endAttemptsRps = metrics.totalAttemptsRps ?? testRps;
    peakAttemptsRps = Math.max(peakAttemptsRps, endAttemptsRps);
    peakAttemptMult = Math.max(peakAttemptMult, metrics.attemptMultiplier || 1);
    totalDuplicateCharges += metrics.duplicateCharges || 0;
    totalShedRps += metrics.shedRps || 0;
    totalRejectedByBreakerRps += metrics.rejectedByBreakerRps || 0;
    totalUserRpsAcrossWave += testRps;
    totalGoodputAcrossWave += metrics.goodput ?? testRps;
    peakConnectionPoolLoad = Math.max(peakConnectionPoolLoad, metrics.connectionPoolLoad || 0);
    endConnectionPoolLoad = metrics.connectionPoolLoad || 0;
    minSuccessRate = Math.min(minSuccessRate, metrics.successRate ?? 1);
    peakQueueBacklog = Math.max(peakQueueBacklog, metrics.queueBacklogPeak || 0);
    maxBufferCapacity = Math.max(maxBufferCapacity, metrics.totalQueueBufferCapacity || 0);
    totalDroppedWrites += metrics.droppedWrites || 0;
    if (metrics.writeBufferActive || (metrics.totalQueueBufferCapacity || 0) > 0) {
      hasQueue = true;
    }

    (metrics.queueAlerts || []).forEach(alert => {
      hasQueue = true;
      totalIngestRejected += alert.ingestRejected || 0;
      totalBufferDropped += alert.bufferDropped || 0;

      if (!queueStatsById[alert.nodeId]) {
        queueStatsById[alert.nodeId] = {
          nodeId: alert.nodeId,
          queueName: alert.queueName || 'Message Queue',
          maxEnqueueRate: 0,
          ingestCap: alert.ingestCap || 0,
          drainRate: alert.drainRate || 0,
          peakBacklog: 0,
          bufferCapacity: alert.bufferCapacity || 0,
          totalIngestRejected: 0,
          totalBufferDropped: 0
        };
      }
      const stat = queueStatsById[alert.nodeId];
      stat.maxEnqueueRate = Math.max(stat.maxEnqueueRate, alert.enqueueRate || 0);
      stat.ingestCap = alert.ingestCap || stat.ingestCap;
      stat.drainRate = alert.drainRate ?? stat.drainRate;
      stat.peakBacklog = Math.max(stat.peakBacklog, alert.backlog || 0);
      stat.bufferCapacity = Math.max(stat.bufferCapacity, alert.bufferCapacity || 0);
      stat.totalIngestRejected += alert.ingestRejected || 0;
      stat.totalBufferDropped += alert.bufferDropped || 0;
    });

    if (metrics.hasSPOF) anySpof = true;
    (metrics.configErrors || []).forEach(err => waveErrors.add(err));

    simState = stepped.state;
  }

  // Fallback nominal buffer capacity if queues existed in design
  if (hasQueue && maxBufferCapacity === 0) {
    maxBufferCapacity = nodes
      .filter(n => n.type === 'MESSAGE_QUEUE')
      .reduce((sum, n) => sum + getNodeCapacity('MESSAGE_QUEUE', n.tier || 1, n.count || 1).bufferCapacity, 0);
  }

  const endTotalBacklog = Object.values(simState.queueDepths || {}).reduce((a, b) => a + b, 0);

  const avgSuccessRate =
    totalUserRpsAcrossWave > 0 ? totalGoodputAcrossWave / totalUserRpsAcrossWave : 1;
  const failedOrRejectedTotal = Math.max(
    0,
    Math.round(totalUserRpsAcrossWave - totalGoodputAcrossWave)
  );
  const poolExhausted = Array.from(waveErrors).some(e =>
    /Connection Pool Exhausted/i.test(e)
  );

  return {
    totalCost,
    totalPower,
    unconnectedCount,
    tickRecords,
    serverLoad: peakServerLoad,
    dbLoad: peakDbLoad,
    lbLoad: peakLbLoad,
    latencyMs: peakLatencyMs,
    endLatencyMs,
    endServerLoad,
    endDbLoad,
    endSuccessRate,
    avgSuccessRate: Number(avgSuccessRate.toFixed(4)),
    failedOrRejectedTotal,
    peakConnectionPoolLoad,
    endConnectionPoolLoad,
    poolExhausted,
    endGoodput,
    endAttemptsRps,
    peakAttemptsRps,
    peakAttemptMult,
    duplicateCharges: Math.round(totalDuplicateCharges),
    shedTotal: Math.round(totalShedRps),
    rejectedByBreakerTotal: Math.round(totalRejectedByBreakerRps),
    shedOrRejectedTotal: Math.round(totalShedRps + totalRejectedByBreakerRps),
    minSuccessRate,
    hasQueue,
    queueBacklogPeak: Math.round(peakQueueBacklog),
    bufferCapacity: Math.round(maxBufferCapacity),
    droppedWrites: Math.round(totalDroppedWrites),
    ingestRejected: Math.round(totalIngestRejected),
    bufferDropped: Math.round(totalBufferDropped),
    queueStats: Object.values(queueStatsById),
    startBacklog: Math.round(startTotalBacklog),
    endBacklog: Math.round(endTotalBacklog),
    spof: anySpof,
    configErrors: Array.from(waveErrors),
    endSimState: simState
  };
}

function formatQueueFailureMessages(waveName, queueStats = []) {
  const messages = [];
  queueStats.forEach(q => {
    const ingestLost = Math.round(q.totalIngestRejected || 0);
    const bufferLost = Math.round(q.totalBufferDropped || 0);
    if (ingestLost <= 0 && bufferLost <= 0) return;

    if (ingestLost > 0 && bufferLost > 0) {
      messages.push(
        `${waveName} — ${q.queueName} (${q.nodeId}): Incoming ${q.maxEnqueueRate.toLocaleString()}/s exceeded ${q.ingestCap.toLocaleString()}/s ingest limit (${ingestLost.toLocaleString()} rejected at ingest), AND queued backlog filled the ${q.bufferCapacity.toLocaleString()}-msg buffer while draining at ${q.drainRate.toLocaleString()}/s (${bufferLost.toLocaleString()} dropped when full).`
      );
    } else if (ingestLost > 0) {
      messages.push(
        `${waveName} — ${q.queueName} (${q.nodeId}): Incoming ${q.maxEnqueueRate.toLocaleString()}/s exceeded ${q.ingestCap.toLocaleString()}/s broker ingest limit, rejecting ${ingestLost.toLocaleString()} writes at ingest (buffer reached ${q.peakBacklog.toLocaleString()}/${q.bufferCapacity.toLocaleString()}).`
      );
    } else {
      messages.push(
        `${waveName} — ${q.queueName} (${q.nodeId}): Queue buffer filled (${q.peakBacklog.toLocaleString()}/${q.bufferCapacity.toLocaleString()}) while draining at ${q.drainRate.toLocaleString()}/s, dropping ${bufferLost.toLocaleString()} writes because the buffer was full.`
      );
    }
  });
  return messages;
}

function isWorseChaosOutcome(candidate, currentWorst) {
  if (!currentWorst) return true;
  if (!candidate.wavePassed && currentWorst.wavePassed) return true;
  if (candidate.wavePassed && !currentWorst.wavePassed) return false;

  const candMaxLoad = Math.max(candidate.serverLoad, candidate.dbLoad, candidate.lbLoad);
  const currMaxLoad = Math.max(currentWorst.serverLoad, currentWorst.dbLoad, currentWorst.lbLoad);
  if (Math.abs(candMaxLoad - currMaxLoad) > 1e-4) {
    return candMaxLoad > currMaxLoad;
  }
  if (candidate.droppedWrites !== currentWorst.droppedWrites) {
    return candidate.droppedWrites > currentWorst.droppedWrites;
  }
  if (candidate.latencyMs !== currentWorst.latencyMs) {
    return candidate.latencyMs > currentWorst.latencyMs;
  }
  if (candidate.configErrors.length !== currentWorst.configErrors.length) {
    return candidate.configErrors.length > currentWorst.configErrors.length;
  }
  return (candidate.chaosVictimId || '').localeCompare(currentWorst.chaosVictimId || '') < 0;
}

function joinPhraseList(items = []) {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function buildIncidentTakeaway({
  mission,
  nodes = [],
  waveResults = [],
  retryPolicy,
  allPassed,
  stars,
  budgetFailed,
  powerFailed
}) {
  if (budgetFailed) {
    return 'Over budget: use lower-cost caching or retry controls instead of expensive over-provisioning.';
  }
  if (powerFailed) {
    return 'Over power limit: trim hardware draw while keeping retry protection enabled.';
  }

  const initNodes = mission?.initialNodes || [];
  const initPolicy = extractRetryPolicy(initNodes);
  const initCompute = initNodes.filter(n => n.type === 'SERVER' || n.type === 'LAMBDA');
  const initComputeUnits = initCompute.reduce((s, n) => s + (n.count || 1), 0);
  const initServerMaxTier = Math.max(...initCompute.map(n => n.tier || 1), 1);
  const initDbTier = Math.max(
    ...initNodes.filter(n => n.type === 'DATABASE' || n.type === 'SHARD_DB').map(n => n.tier || 1),
    1
  );

  const currCompute = nodes.filter(n => n.type === 'SERVER' || n.type === 'LAMBDA');
  const currComputeUnits = currCompute.reduce((s, n) => s + (n.count || 1), 0);
  const currServerMaxTier = Math.max(...currCompute.map(n => n.tier || 1), 1);
  const currDbNodes = nodes.filter(n => n.type === 'DATABASE' || n.type === 'SHARD_DB');
  const currDbTier = Math.max(...currDbNodes.map(n => n.tier || 1), 1);

  const addedCache =
    nodes.some(n => n.type === 'CACHE') && !initNodes.some(n => n.type === 'CACHE');
  const addedQueue =
    nodes.some(n => n.type === 'MESSAGE_QUEUE') && !initNodes.some(n => n.type === 'MESSAGE_QUEUE');
  const scaledServers = currComputeUnits > initComputeUnits || currServerMaxTier > initServerMaxTier;
  const scaledDb = currDbTier > initDbTier || currDbNodes.some(n => n.type === 'SHARD_DB');

  const curr = retryPolicy || extractRetryPolicy(nodes);
  const raisedTimeout = curr.timeoutMs > initPolicy.timeoutMs;
  const loweredTimeout = curr.timeoutMs < initPolicy.timeoutMs;
  const disabledRetries = curr.maxRetries === 0 && initPolicy.maxRetries > 0;
  const loweredRetries = curr.maxRetries > 0 && curr.maxRetries < initPolicy.maxRetries;
  const enabledBackoff =
    curr.backoffMode === 'EXPONENTIAL' || curr.backoffMode === 'EXPONENTIAL_JITTER';
  const enabledBudget = curr.retryBudgetPct > 0;
  const enabledBreaker = Boolean(curr.circuitBreaker);
  const enabledShedding = Boolean(curr.loadShedding);

  const usedChanges = [];
  if (addedCache) usedChanges.push('cache offloading');
  if (addedQueue) usedChanges.push('queue buffering');
  if (scaledServers) usedChanges.push('extra server pool capacity');
  if (scaledDb) usedChanges.push('higher DB capacity');
  if (raisedTimeout) usedChanges.push(`${curr.timeoutMs}ms timeout`);
  if (loweredTimeout) usedChanges.push(`${curr.timeoutMs}ms timeout`);
  if (enabledBreaker) usedChanges.push('circuit breaker');
  if (enabledShedding) usedChanges.push('load shedding');
  if (enabledBudget) usedChanges.push('retry budget');
  if (enabledBackoff) usedChanges.push('exponential backoff');
  if (disabledRetries) usedChanges.push('0× retries');
  if (loweredRetries) usedChanges.push(`${curr.maxRetries}× retries`);

  const faultWave = waveResults[1] || waveResults[0] || {};
  const recoveryWave = waveResults[waveResults.length - 1] || faultWave;
  const failedDuringFault = faultWave.failedOrRejectedTotal || 0;
  const poolExhausted = waveResults.some(w => w.poolExhausted);

  if (!allPassed) {
    if (usedChanges.length === 0) {
      return 'With no fix applied, retries kept spawning 4× traffic into the DB tank after the lag ended.';
    }
    if (poolExhausted) {
      return `${joinPhraseList(usedChanges)} held sockets open until worker pool slots filled (${Math.round((faultWave.peakConnectionPoolLoad || 1) * 100)}% pool).`;
    }
    if (scaledServers && usedChanges.length === 1) {
      return 'Adding server capacity alone left 200ms timeouts retrying 4× into the DB tank.';
    }
    return `${joinPhraseList(usedChanges)} still left DB at ${Math.round((recoveryWave.endDbLoad || 0) * 100)}% after the lag ended.`;
  }

  const label = usedChanges.length > 0 ? joinPhraseList(usedChanges) : 'your changes';
  if (stars === 3) {
    return `${label[0].toUpperCase()}${label.slice(1)} kept users served through the lag and drained the DB tank.`;
  }
  return `${label[0].toUpperCase()}${label.slice(1)} recovered the DB, at the cost of ${failedDuringFault.toLocaleString()} dropped requests during the lag.`;
}

function buildIncidentSnapshot(waveResults = [], targetRps = 2000) {
  const baselineWave = waveResults[0] || {};
  const faultWave = waveResults[1] || baselineWave;
  const recoveryWave = waveResults[waveResults.length - 1] || faultWave;
  const recoveryServedPct = Math.round((recoveryWave.endSuccessRate ?? 0) * 100);
  const faultServedPct = Math.round((faultWave.avgSuccessRate ?? 0) * 100);
  const overallServedPct = Math.round(
    (((baselineWave.avgSuccessRate ?? 1) * 3 +
      (faultWave.avgSuccessRate ?? 1) * 8 +
      (recoveryWave.avgSuccessRate ?? 1) * 12) /
      23) *
      100
  );
  const attemptsRps = Math.round(
    recoveryWave.endAttemptsRps ?? (recoveryWave.peakAttemptsRps || targetRps)
  );
  const peakAttemptsRps = Math.round(
    Math.max(faultWave.peakAttemptsRps || 0, recoveryWave.peakAttemptsRps || 0, targetRps)
  );
  const attemptMult = Number(
    Math.max(recoveryWave.endDbLoad > 1.2 ? (attemptsRps / Math.max(1, targetRps)) : 1, 1).toFixed(1)
  );
  const peakPoolPct = Math.round(
    Math.max(
      faultWave.peakConnectionPoolLoad || 0,
      recoveryWave.peakConnectionPoolLoad || 0
    ) * 100
  );
  const recoveryPoolPct = Math.round((recoveryWave.endConnectionPoolLoad || 0) * 100);
  const recoveryDbPct = Math.round((recoveryWave.endDbLoad || 0) * 100);

  return {
    servedPct: recoveryServedPct,
    faultServedPct,
    overallServedPct,
    attemptsRps,
    peakAttemptsRps,
    attemptMult,
    poolPct: peakPoolPct,
    recoveryPoolPct,
    dbLoadPct: recoveryDbPct,
    latencyMs: Math.round(recoveryWave.endLatencyMs ?? recoveryWave.latencyMs ?? 0)
  };
}

/**
 * Generates an exact per-second visual replay timeline from real engine step() calls
 * across the incident's baseline -> fault lag -> recovery horizon.
 */
export function simulateIncidentTimeline({ mission, nodes, connections }) {
  if (!mission) return { frames: [], keyframes: [] };
  const targetRps = mission.targetRps || 2000;
  const totalSeconds = 3 + (mission.burstSeconds ?? 8) + (mission.sustainedSeconds ?? 12);
  let simState = {
    queueDepths: {},
    droppedWrites: 0,
    replicationLagMs: 0,
    elapsedSec: 0,
    retryState: createInitialRetryState()
  };

  const frames = [];
  for (let sec = 0; sec < totalSeconds; sec++) {
    let faultForTick = {};
    if (Array.isArray(mission?.faultSchedule)) {
      const hit = mission.faultSchedule.find(
        w => sec >= w.startSec && sec < w.endSec
      );
      if (hit) faultForTick = hit;
    }

    const { state: nextState, metrics } = step(
      simState,
      {
        nodes,
        connections,
        targetRps,
        trafficProfile: mission.trafficProfile,
        requiresStrongConsistency: Boolean(mission.requiresStrongConsistency),
        faults: faultForTick
      },
      1
    );
    simState = nextState;

    const faultActive = Boolean(faultForTick.dbSlowdownMs || faultForTick.dbFailRate);
    const phase =
      sec < 3
        ? 'baseline'
        : faultActive
          ? 'fault'
          : sec < 3 + (mission.burstSeconds ?? 8)
            ? 'cascade'
            : 'recovery';

    frames.push({
      t: sec + 1,
      phase,
      faultActive,
      slowdownMs: faultForTick.dbSlowdownMs || 0,
      metrics
    });
  }

  const fBaseline = frames[1] || frames[0];
  const fFaultStart = frames.find(f => f.faultActive) || frames[3] || frames[0];
  const fStorm = frames.find(f => f.t >= 5 && f.faultActive) || frames[4] || fFaultStart;
  const fStuckOrRecover = frames[Math.min(frames.length - 1, 11)] || frames[frames.length - 1];

  return {
    frames,
    keyframes: [
      { stepNum: 1, title: 'Normal Flow', frame: fBaseline },
      { stepNum: 2, title: 'DB Slowdown Hit', frame: fFaultStart },
      { stepNum: 3, title: 'Retries Amplify', frame: fStorm },
      { stepNum: 4, title: 'After Lag Ends', frame: fStuckOrRecover }
    ]
  };
}

export async function runSiegeEvaluation({
  mission,
  nodes,
  connections,
  onProgress,
  stepDelayMs = 600,
  hintsUsed = 0,
  _skipBeforeAfter = false
}) {
  if (mission?.mode === 'SANDBOX_SCENARIO') {
    const stages = Array.isArray(mission.stages) ? mission.stages : [];
    for (let i = 0; i < Math.max(1, stages.length); i++) {
      if (onProgress) {
        onProgress({
          wave: i + 1,
          total: Math.max(1, stages.length),
          name: stages[i]?.label || `Stage ${i + 1}`
        });
      }
      if (stepDelayMs > 0) {
        await new Promise(r => setTimeout(r, stepDelayMs));
      }
    }
    return evaluateScenario({
      scenario: mission,
      nodes,
      connections,
      hintsUsed
    });
  }

  const isIncident = mission?.mode === 'INCIDENT';
  const isChaosMission = Boolean(mission?.chaos);
  const burstMult = mission.burstMult ?? 1.35;
  const sustainedMult = mission.sustainedMult ?? 1.2;
  const burstSeconds = mission.burstSeconds ?? 8;
  const sustainedSeconds = mission.sustainedSeconds ?? 15;

  const wave3Label = isIncident
    ? 'Steady Recovery'
    : isChaosMission
      ? `Wave 3: Chaos Monkey AZ Failover Test (${sustainedMult.toFixed(2)}x)`
      : sustainedMult < 1.0
        ? `Wave 3: Post-Spike Drain & Recovery (${sustainedMult.toFixed(2)}x)`
        : `Wave 3: Sustained Endurance Load (${sustainedMult.toFixed(2)}x)`;

  const steps = [
    {
      wave: 1,
      name: isIncident ? 'Baseline' : 'Wave 1: Baseline Traffic Surge (1.0x)',
      mult: 1.0,
      seconds: 3,
      chaos: null
    },
    {
      wave: 2,
      name: isIncident ? 'Fault Injection' : `Wave 2: Flash Traffic Peak (${burstMult.toFixed(2)}x)`,
      mult: burstMult,
      seconds: burstSeconds,
      chaos: null
    },
    {
      wave: 3,
      name: wave3Label,
      mult: sustainedMult,
      seconds: sustainedSeconds,
      chaos: isChaosMission ? 'ADVERSARIAL' : null
    }
  ];

  const waveResults = [];
  let budgetFailed = false;
  let powerFailed = false;
  const collectedErrors = new Set();
  let carriedSimState = {
    queueDepths: {},
    droppedWrites: 0,
    replicationLagMs: 0,
    elapsedSec: 0,
    retryState: createInitialRetryState()
  };
  const recorder = createReplayRecorder(42);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (onProgress) {
      onProgress({ wave: step.wave, total: 3, name: step.name });
    }

    if (stepDelayMs > 0) {
      await new Promise(r => setTimeout(r, stepDelayMs));
    }

    const testRps = Math.round(mission.targetRps * step.mult);
    let outcome = null;
    let chosenChaosVictimId = null;

    if (step.chaos === 'ADVERSARIAL') {
      const killable = nodes
        .filter(n => CHAOS_ELIGIBLE_TYPES.has(n.type))
        .sort((a, b) => a.id.localeCompare(b.id));

      if (killable.length > 0) {
        for (const victim of killable) {
          const run = evaluateWaveTicks({
            nodes,
            connections,
            mission,
            testRps,
            seconds: step.seconds,
            chaosVictimId: victim.id,
            initialSimState: carriedSimState
          });

          const unboundedGrowth = run.endBacklog > run.startBacklog && run.endBacklog > 0;
          const isFaultWave =
            isIncident &&
            Array.isArray(mission?.faultSchedule) &&
            mission.faultSchedule.some(
              f =>
                f.startSec < (carriedSimState.elapsedSec || 0) + step.seconds &&
                f.endSec > (carriedSimState.elapsedSec || 0)
            );
          const wavePassed = isFaultWave
            ? run.droppedWrites === 0 &&
              run.duplicateCharges === 0 &&
              run.unconnectedCount === 0 &&
              !run.poolExhausted &&
              run.endConnectionPoolLoad <= 1.05
            : isIncident
              ? run.endServerLoad <= 1.1 &&
                run.endDbLoad <= 1.15 &&
                run.endConnectionPoolLoad <= 1.05 &&
                !run.poolExhausted &&
                run.endSuccessRate >= 0.85 &&
                run.droppedWrites === 0 &&
                run.duplicateCharges === 0 &&
                !unboundedGrowth &&
                !run.spof
              : run.serverLoad <= 1.1 &&
                run.dbLoad <= 1.15 &&
                run.lbLoad <= 1.15 &&
                run.droppedWrites === 0 &&
                !unboundedGrowth &&
                !run.spof;

          const candidate = {
            ...run,
            chaosVictimId: victim.id,
            unboundedGrowth,
            wavePassed
          };
          if (isWorseChaosOutcome(candidate, outcome)) {
            outcome = candidate;
            chosenChaosVictimId = victim.id;
          }
        }
      }
    }

    if (!outcome) {
      const run = evaluateWaveTicks({
        nodes,
        connections,
        mission,
        testRps,
        seconds: step.seconds,
        chaosVictimId: null,
        initialSimState: carriedSimState
      });
      const unboundedGrowth =
        step.wave === 3 && run.endBacklog > run.startBacklog && run.endBacklog > 0;
      const isFaultWave =
        isIncident &&
        Array.isArray(mission?.faultSchedule) &&
        mission.faultSchedule.some(
          f =>
            f.startSec < (carriedSimState.elapsedSec || 0) + step.seconds &&
            f.endSec > (carriedSimState.elapsedSec || 0)
        );
      const wavePassed = isFaultWave
        ? run.droppedWrites === 0 &&
          run.duplicateCharges === 0 &&
          run.unconnectedCount === 0 &&
          !run.poolExhausted &&
          run.endConnectionPoolLoad <= 1.05
        : isIncident
          ? run.endServerLoad <= 1.1 &&
            run.endDbLoad <= 1.15 &&
            run.endConnectionPoolLoad <= 1.05 &&
            !run.poolExhausted &&
            run.endSuccessRate >= 0.85 &&
            run.droppedWrites === 0 &&
            run.duplicateCharges === 0 &&
            !unboundedGrowth &&
            !run.spof
          : run.serverLoad <= 1.1 &&
            run.dbLoad <= 1.15 &&
            run.lbLoad <= 1.15 &&
            run.droppedWrites === 0 &&
            !unboundedGrowth &&
            !run.spof;

      outcome = {
        ...run,
        chaosVictimId: null,
        unboundedGrowth,
        wavePassed
      };
    }

    carriedSimState = outcome.endSimState;
    (outcome.tickRecords || []).forEach((rec, tIdx) => {
      recorder.recordTick({
        metrics: rec.metrics,
        nodes,
        offeredRps: rec.offeredRps,
        stageIdx: i,
        stageLabel: step.name,
        faults: rec.faults,
        isBurstStart: tIdx === 0 && step.wave === 2
      });
    });

    if (outcome.totalCost > mission.budget) budgetFailed = true;
    if (outcome.totalPower > mission.maxPower) powerFailed = true;

    outcome.configErrors.forEach(err => collectedErrors.add(err));
    formatQueueFailureMessages(step.name, outcome.queueStats).forEach(msg =>
      collectedErrors.add(msg)
    );
    if (outcome.unboundedGrowth) {
      collectedErrors.add(
        `Sustained Queue Overload (${step.name}): Queue backlog grew from ${outcome.startBacklog.toLocaleString()} to ${outcome.endBacklog.toLocaleString()} without draining.`
      );
    }

    waveResults.push({
      wave: step.wave,
      name: step.name,
      testRps,
      passed: outcome.wavePassed,
      latencyMs: outcome.latencyMs,
      endLatencyMs: outcome.endLatencyMs,
      serverLoad: outcome.serverLoad,
      endServerLoad: outcome.endServerLoad,
      dbLoad: outcome.dbLoad,
      endDbLoad: outcome.endDbLoad,
      endGoodput: outcome.endGoodput,
      endAttemptsRps: outcome.endAttemptsRps,
      peakAttemptsRps: outcome.peakAttemptsRps,
      endSuccessRate: outcome.endSuccessRate,
      avgSuccessRate: outcome.avgSuccessRate,
      failedOrRejectedTotal: outcome.failedOrRejectedTotal,
      peakConnectionPoolLoad: outcome.peakConnectionPoolLoad,
      endConnectionPoolLoad: outcome.endConnectionPoolLoad,
      poolExhausted: outcome.poolExhausted,
      peakAttemptMult: outcome.peakAttemptMult,
      shedTotal: outcome.shedTotal,
      rejectedByBreakerTotal: outcome.rejectedByBreakerTotal,
      shedOrRejectedTotal: outcome.shedOrRejectedTotal,
      minSuccessRate: outcome.minSuccessRate,
      duplicateCharges: outcome.duplicateCharges,
      spof: outcome.spof,
      chaosVictimId: chosenChaosVictimId,
      hasQueue: outcome.hasQueue,
      startBacklog: outcome.startBacklog,
      queueBacklogPeak: outcome.queueBacklogPeak,
      endBacklog: outcome.endBacklog,
      bufferCapacity: outcome.bufferCapacity,
      droppedWrites: outcome.droppedWrites,
      ingestRejected: outcome.ingestRejected,
      bufferDropped: outcome.bufferDropped,
      drained: outcome.hasQueue && outcome.droppedWrites === 0 && outcome.endBacklog === 0
    });
  }

  const allPassed = waveResults.every(w => w.passed) && !budgetFailed && !powerFailed;
  const avgLatency = Math.round(
    waveResults.reduce((acc, w) => acc + w.latencyMs, 0) / waveResults.length
  );
  const recoveryLatency = isIncident
    ? Math.round(waveResults[waveResults.length - 1]?.endLatencyMs ?? avgLatency)
    : avgLatency;
  const retryPolicyUsed = extractRetryPolicy(nodes);

  let grade = 'F';
  let stars = 0;

  if (allPassed) {
    if (isIncident) {
      const faultWave = waveResults[1] || waveResults[0];
      const faultServedPct = faultWave?.avgSuccessRate ?? 1;
      const faultMinPct = faultWave?.minSuccessRate ?? 1;
      const hasRetrySafeguard =
        retryPolicyUsed.maxRetries === 0 ||
        retryPolicyUsed.backoffMode !== 'NONE' ||
        retryPolicyUsed.retryBudgetPct > 0 ||
        retryPolicyUsed.circuitBreaker ||
        retryPolicyUsed.loadShedding;

      if (
        recoveryLatency <= 70 &&
        faultServedPct >= 0.85 &&
        faultMinPct >= 0.6 &&
        hasRetrySafeguard
      ) {
        grade = 'S';
        stars = 3;
      } else if (
        recoveryLatency <= 120 &&
        faultServedPct >= 0.7 &&
        faultMinPct >= 0.35
      ) {
        grade = 'A';
        stars = 2;
      } else {
        grade = 'B';
        stars = 1;
      }
    } else {
      if (avgLatency <= 40) {
        grade = 'S';
        stars = 3;
      } else if (avgLatency <= 75) {
        grade = 'A';
        stars = 2;
      } else {
        grade = 'B';
        stars = 1;
      }
    }
    const hintPenalty = (mission?.hintCost || 1) * Math.max(0, hintsUsed);
    if (isIncident && hintPenalty > 0) {
      stars = Math.max(1, stars - hintPenalty);
    }
  } else {
    grade = budgetFailed || powerFailed ? 'C' : 'F';
    stars = 0;
  }

  const totalBreakerRejected = waveResults.reduce(
    (s, w) => s + (w.rejectedByBreakerTotal || 0),
    0
  );
  const totalShed = waveResults.reduce((s, w) => s + (w.shedTotal || 0), 0);
  const maxAttemptMult = Math.max(...waveResults.map(w => w.peakAttemptMult || 1));
  const tradeoffs = [];
  if (totalBreakerRejected > 0) {
    tradeoffs.push(
      `Circuit Breaker rejected ${totalBreakerRejected.toLocaleString()} requests while OPEN so the database could drain and recover.`
    );
  }
  if (totalShed > 0) {
    tradeoffs.push(
      `Load Shedding rejected ${totalShed.toLocaleString()} excess requests at ingress during congestion to protect DB & connection pool headroom.`
    );
  }
  if (isIncident) {
    const faultWave = waveResults[1] || waveResults[0];
    const peakPoolPct = Math.round(
      Math.max(...waveResults.map(w => (w.peakConnectionPoolLoad || 0) * 100))
    );
    const hasRetrySafeguard =
      retryPolicyUsed.maxRetries === 0 ||
      retryPolicyUsed.backoffMode !== 'NONE' ||
      retryPolicyUsed.retryBudgetPct > 0 ||
      retryPolicyUsed.circuitBreaker ||
      retryPolicyUsed.loadShedding;

    if ((faultWave?.failedOrRejectedTotal || 0) > 0) {
      tradeoffs.push(
        `Fault Impact: ${faultWave.failedOrRejectedTotal.toLocaleString()} user requests failed or were rejected during Wave 2 (${Math.round((faultWave.avgSuccessRate || 0) * 100)}% served).`
      );
    }
    if ((faultWave?.latencyMs || 0) > recoveryLatency + 40) {
      tradeoffs.push(
        `Latency Cost: Waiting out the 350ms DB slowdown pushed fault peak latency to ${faultWave.latencyMs}ms (vs ${recoveryLatency}ms normal) at ${peakPoolPct}% connection pool utilization.`
      );
    }
    if (retryPolicyUsed.retryBudgetPct > 0 && allPassed) {
      tradeoffs.push(
        'Retry Budget capped retry traffic so the database stayed below saturation at the cost of fewer immediate retries during the 3s lag.'
      );
    }
    if ((retryPolicyUsed.backoffMode === 'EXPONENTIAL' || retryPolicyUsed.backoffMode === 'EXPONENTIAL_JITTER') && allPassed) {
      tradeoffs.push(
        'Exponential Backoff spread retries across future seconds, raising tail retry wait during transient faults in exchange for clearing database contention.'
      );
    }
    if (retryPolicyUsed.maxRetries === 0 && allPassed && (faultWave?.failedOrRejectedTotal || 0) === 0) {
      tradeoffs.push(
        'Disabling retries (`0x`) prevents storm amplification completely, at the cost of failing transient glitches immediately whenever latency exceeds timeout.'
      );
    }
    if (allPassed && !hasRetrySafeguard) {
      tradeoffs.push(
        `Remaining Risk: Unthrottled ${retryPolicyUsed.maxRetries}x fixed retries remain active — any lag exceeding ${retryPolicyUsed.timeoutMs}ms can still trigger a storm.`
      );
    }
    if (!allPassed) {
      if (waveResults.some(w => w.poolExhausted)) {
        tradeoffs.push(
          `Connection Pool Exhausted (peak ${peakPoolPct}% worker connections): Long timeouts held slow requests open until sockets ran out.`
        );
      } else {
        tradeoffs.push(
          `Storm persisted (peak ${maxAttemptMult.toFixed(1)}× attempts): unthrottled retries kept the database saturated even after the brief lag ended.`
        );
      }
    }
  }

  const diagnostics = [];
  if (budgetFailed) {
    diagnostics.push(
      '[FAIL] Budget Exceeded: Total hardware cost exceeded the mission budget.'
    );
  }
  if (powerFailed) {
    diagnostics.push(
      '[FAIL] Power Limit Exceeded: Total MW power draw surpassed the mission envelope.'
    );
  }
  collectedErrors.forEach(err => {
    diagnostics.push(`[FAIL] ${err}`);
  });
  if (waveResults.some(w => (isIncident ? (w.endServerLoad ?? w.serverLoad) : w.serverLoad) > 1.1)) {
    const peakSrv = Math.max(...waveResults.map(w => Math.round((isIncident ? (w.endServerLoad ?? w.serverLoad) : w.serverLoad) * 100)));
    diagnostics.push(
      `[FAIL] Compute Saturation (Peak ${peakSrv}% CPU): compute demand exceeded active capacity; inspect node metrics and logs.`
    );
  }
  if (waveResults.some(w => (isIncident ? (w.endDbLoad ?? w.dbLoad) : w.dbLoad) > 1.15)) {
    const peakDb = Math.max(...waveResults.map(w => Math.round((isIncident ? (w.endDbLoad ?? w.dbLoad) : w.dbLoad) * 100)));
    diagnostics.push(
      `[FAIL] Storage Saturation (${isIncident ? 'Post-Fault' : 'Peak'} ${peakDb}% DB Load): storage queries exceeded capacity; inspect node metrics and logs.`
    );
  }
  if (allPassed) {
    diagnostics.push(
      isIncident
        ? `[PASS] Incident Mitigated! Steady recovery latency stabilized at ${recoveryLatency}ms.`
        : `[PASS] SLA Benchmark Passed! Average peak latency maintained at ${avgLatency}ms across all 3 waves.`
    );
  }

  let beforeAfter = null;
  let incidentTakeaway = null;
  if (isIncident) {
    incidentTakeaway = buildIncidentTakeaway({
      mission,
      nodes,
      waveResults,
      retryPolicy: retryPolicyUsed,
      allPassed,
      stars,
      budgetFailed,
      powerFailed
    });
  }
  if (isIncident && !_skipBeforeAfter && Array.isArray(mission?.initialNodes)) {
    const baselineEval = await runSiegeEvaluation({
      mission,
      nodes: mission.initialNodes,
      connections: mission.initialConnections || [],
      stepDelayMs: 0,
      hintsUsed: 0,
      _skipBeforeAfter: true
    });
    beforeAfter = {
      before: buildIncidentSnapshot(baselineEval.waveResults, mission.targetRps),
      after: buildIncidentSnapshot(waveResults, mission.targetRps)
    };
  }

  return {
    success: allPassed,
    grade,
    stars,
    avgLatency,
    budgetFailed,
    powerFailed,
    hintsUsed,
    tradeoffs,
    beforeAfter,
    incidentTakeaway,
    rejectedByBreakerTotal: totalBreakerRejected,
    shedTotal: totalShed,
    waveResults,
    replay: recorder.buildReplayData(),
    diagnostics
  };
}
