import { step, CHAOS_ELIGIBLE_TYPES, getNodeCapacity } from './simulation';
import { createInitialRetryState } from './retries';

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
  let peakAttemptMult = 1;
  let totalDuplicateCharges = 0;
  let totalShedOrRejected = 0;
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
    peakAttemptMult = Math.max(peakAttemptMult, metrics.attemptMultiplier || 1);
    totalDuplicateCharges += metrics.duplicateCharges || 0;
    totalShedOrRejected += (metrics.shedRps || 0) + (metrics.rejectedByBreakerRps || 0);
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

  return {
    totalCost,
    totalPower,
    unconnectedCount,
    serverLoad: peakServerLoad,
    dbLoad: peakDbLoad,
    lbLoad: peakLbLoad,
    latencyMs: peakLatencyMs,
    endLatencyMs,
    endServerLoad,
    endDbLoad,
    endSuccessRate,
    endGoodput,
    peakAttemptMult,
    duplicateCharges: Math.round(totalDuplicateCharges),
    shedOrRejectedTotal: Math.round(totalShedOrRejected),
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

export async function runSiegeEvaluation({
  mission,
  nodes,
  connections,
  onProgress,
  stepDelayMs = 600
}) {
  const isChaosMission = Boolean(mission?.chaos);
  const burstMult = mission.burstMult ?? 1.35;
  const sustainedMult = mission.sustainedMult ?? 1.2;
  const burstSeconds = mission.burstSeconds ?? 8;
  const sustainedSeconds = mission.sustainedSeconds ?? 15;

  const wave3Label = isChaosMission
    ? `Wave 3: Chaos Monkey AZ Failover Test (${sustainedMult.toFixed(2)}x)`
    : sustainedMult < 1.0
      ? `Wave 3: Post-Spike Drain & Recovery (${sustainedMult.toFixed(2)}x)`
      : `Wave 3: Sustained Endurance Load (${sustainedMult.toFixed(2)}x)`;

  const steps = [
    {
      wave: 1,
      name: 'Wave 1: Baseline Traffic Surge (1.0x)',
      mult: 1.0,
      seconds: 3,
      chaos: null
    },
    {
      wave: 2,
      name: `Wave 2: Flash Traffic Peak (${burstMult.toFixed(2)}x)`,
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
          const wavePassed =
            run.serverLoad <= 1.1 &&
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
      const wavePassed =
        run.serverLoad <= 1.1 &&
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
    if (outcome.unconnectedCount > 0) {
      collectedErrors.add(
        `${outcome.unconnectedCount} deployed component(s) are UNWIRED! Connect them into the graph or delete unused nodes.`
      );
    }

    waveResults.push({
      wave: step.wave,
      name: step.name,
      testRps,
      passed: outcome.wavePassed,
      latencyMs: outcome.latencyMs,
      serverLoad: outcome.serverLoad,
      dbLoad: outcome.dbLoad,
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

  let grade = 'F';
  let stars = 0;

  if (allPassed) {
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
  } else {
    grade = budgetFailed || powerFailed ? 'C' : 'F';
    stars = 0;
  }

  const diagnostics = [];
  if (budgetFailed) {
    diagnostics.push(
      '[FAIL] Budget Exceeded: Total hardware cost exceeded the mission budget. Try using caching, queues, or lower-tier horizontal replicas.'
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
  if (waveResults.some(w => w.serverLoad > 1.1)) {
    const peakSrv = Math.max(...waveResults.map(w => Math.round(w.serverLoad * 100)));
    diagnostics.push(
      `[FAIL] Compute Bottleneck (Peak ${peakSrv}% CPU): Upgrade Server tier (e.g., Tier 2/3), scale out replicas, add Serverless Lambda, or offload traffic via CDN/WAF/Cache.`
    );
  }
  if (waveResults.some(w => w.dbLoad > 1.15)) {
    const peakDb = Math.max(...waveResults.map(w => Math.round(w.dbLoad * 100)));
    diagnostics.push(
      `[FAIL] Storage I/O Bottleneck (Peak ${peakDb}% DB Load): Upgrade SQL Database tier for more Primary write capacity, add Redis Cache for reads, add a Message Queue for write bursts, or shard writes with Sharded NoSQL.`
    );
  }
  if (allPassed) {
    diagnostics.push(
      `[PASS] SLA Benchmark Passed! Average peak latency maintained at ${avgLatency}ms across all 3 waves.`
    );
  }

  return {
    success: allPassed,
    grade,
    stars,
    avgLatency,
    budgetFailed,
    powerFailed,
    waveResults,
    diagnostics
  };
}
