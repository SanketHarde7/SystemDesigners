import { step } from './simulation';
import { createInitialRetryState, extractRetryPolicy } from './retries';
import { buildServiceNameMap } from './observability';

/**
 * Normalizes a data-driven JSON scenario file into a canvas-ready mission object.
 * Every Build-From-Scratch scenario always begins minimally with ONLY:
 * User -> One App Server -> One Database wired directly.
 */
export function normalizeScenarioDefinition(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const stages = Array.isArray(raw.stages) ? raw.stages : [];
  const firstStage = stages[0] || {
    stage: 1,
    label: 'Stage 1: Baseline',
    rps: 500,
    durationSec: 6,
    trafficProfile: { read: 0.75, write: 0.25, static: 0, bot: 0 },
    events: []
  };

  const starterRetry = raw.starterRetryConfig || {
    timeoutMs: 220,
    maxRetries: 2,
    backoffMode: 'NONE'
  };

  const initialNodes = [
    {
      id: 'srv-1',
      type: 'SERVER',
      tier: 1,
      count: 1,
      stateful: false,
      timeoutMs: starterRetry.timeoutMs ?? 220,
      maxRetries: starterRetry.maxRetries ?? 2,
      backoffMode: starterRetry.backoffMode ?? 'NONE',
      retryBudgetPct: 0,
      circuitBreaker: false,
      loadShedding: false,
      idempotencyKey: true,
      x: 245,
      y: 185
    },
    {
      id: 'db-1',
      type: 'DATABASE',
      tier: 1,
      count: 1,
      stateful: true,
      consistencyMode: 'STRONG',
      x: 565,
      y: 185
    }
  ];

  const initialConnections = [{ from: 'srv-1', to: 'db-1' }];

  const slos = {
    availability: raw.slos?.availability ?? 0.98,
    p99Ms: raw.slos?.p99Ms ?? 360
  };

  return {
    ...raw,
    id: raw.id || `scenario-${String(raw.name || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    mode: 'SANDBOX_SCENARIO',
    track: raw.track || 'BUILD_FROM_SCRATCH',
    title: raw.name || raw.title || 'Build Scenario',
    objective: raw.industryContext || '',
    targetRps: firstStage.rps || 500,
    trafficProfile: firstStage.trafficProfile || { read: 0.75, write: 0.25, static: 0, bot: 0 },
    budget: raw.budget ?? 3800,
    maxPower: raw.maxPower ?? 420,
    hintCost: raw.hintCost ?? 1,
    requiresStrongConsistency: raw.requiresStrongConsistency !== false,
    slos,
    stages,
    allowedWeapons: Array.isArray(raw.allowedComponents) ? raw.allowedComponents : undefined,
    unlockedAtStart: Array.isArray(raw.allowedComponents) ? raw.allowedComponents : [],
    progressiveHints: Array.isArray(raw.hints) ? raw.hints : [],
    guidance: [],
    initialNodes,
    initialConnections
  };
}

/**
 * Extracts active engine faults `{ dbSlowdownMs, dbFailRate }` for a given stage local second.
 */
export function resolveStageFaultAt(stage = {}, stageLocalSec = 0) {
  const events = Array.isArray(stage?.events) ? stage.events : [];
  let dbSlowdownMs = 0;
  let dbFailRate = 0;

  events.forEach(ev => {
    const start = ev.offsetSec ?? ev.startSec ?? 0;
    const dur = ev.durationSec ?? Math.max(0, (ev.endSec ?? start) - start);
    if (stageLocalSec >= start && stageLocalSec < start + dur) {
      dbSlowdownMs = Math.max(dbSlowdownMs, ev.dbSlowdownMs || 0);
      dbFailRate = Math.max(dbFailRate, ev.dbFailRate || 0);
    }
  });

  return { dbSlowdownMs, dbFailRate };
}

/**
 * Builds combined mission inputs for a selected Stage index (`0..stages.length-1`)
 * so canvas live metrics, replay dots, and observability logs dynamically derive
 * directly from that stage's RPS, read/write mix, and events.
 */
export function getScenarioStageView(scenario, stageIdx = 0) {
  const stages = Array.isArray(scenario?.stages) ? scenario.stages : [];
  const safeIdx = Math.max(0, Math.min(stages.length - 1, stageIdx));
  const stage = stages[safeIdx] || null;
  if (!stage) return scenario;

  const faultSchedule = (stage.events || []).map(ev => {
    const startSec = ev.offsetSec ?? ev.startSec ?? 0;
    const dur = ev.durationSec ?? Math.max(1, (ev.endSec ?? startSec + 1) - startSec);
    return {
      startSec,
      endSec: startSec + dur,
      dbSlowdownMs: ev.dbSlowdownMs || 0,
      dbFailRate: ev.dbFailRate || 0
    };
  });

  const previewFaults = faultSchedule.reduce(
    (acc, f) => ({
      dbSlowdownMs: Math.max(acc.dbSlowdownMs, f.dbSlowdownMs || 0),
      dbFailRate: Math.max(acc.dbFailRate, f.dbFailRate || 0)
    }),
    { dbSlowdownMs: 0, dbFailRate: 0 }
  );

  return {
    ...scenario,
    activeStageIdx: safeIdx,
    activeStage: stage,
    targetRps: stage.rps ?? scenario.targetRps ?? 500,
    trafficProfile: stage.trafficProfile || scenario.trafficProfile,
    faultSchedule,
    previewFaults
  };
}

function computeEmpiricalPercentile(values = [], q = 0.99) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
  return sorted[idx];
}

function computeDesignTradeoffs({ nodes = [], connections = [], budget = 3800, totalCost = 0, scenario }) {
  const hasQueue = nodes.some(n => n.type === 'MESSAGE_QUEUE');
  const hasCache = nodes.some(n => n.type === 'CACHE');
  const hasEventualDb = nodes.some(
    n => (n.type === 'DATABASE' || n.type === 'SHARD_DB') && n.consistencyMode === 'EVENTUAL'
  );
  const hasShardDb = nodes.some(n => n.type === 'SHARD_DB');
  const hasWorker = nodes.some(n => n.type === 'WORKER');
  const hasProxyOrLb = nodes.some(
    n => n.type === 'LOAD_BALANCER' || n.type === 'REVERSE_PROXY' || n.type === 'API_GATEWAY'
  );

  const budgetPct = budget > 0 ? Math.round((totalCost / budget) * 100) : 0;
  const peakRps = Math.max(...(scenario?.stages || []).map(s => s.rps || 0), 1000);
  const costPer1kRps = Number((totalCost / (peakRps / 1000)).toFixed(0));

  let consistencyLabel = 'Strong Synchronous ACID';
  let consistencyDetail = 'All reads and writes hit durable storage directly.';
  if (hasEventualDb) {
    consistencyLabel = 'Eventual (Async Replicas/Shards)';
    consistencyDetail = 'Higher write/read scale with brief replica/partition convergence delay.';
  } else if (hasQueue && hasCache) {
    consistencyLabel = 'Async Writes + Cached Reads';
    consistencyDetail = 'Queue decouples burst writes cleanly while cache absorbs hot catalog reads (brief stale window).';
  } else if (hasQueue) {
    consistencyLabel = 'Async Queued Mutations';
    consistencyDetail = 'Order writes acknowledge via queue before durable worker commit.';
  } else if (hasCache) {
    consistencyLabel = 'Strong Writes · Cached Reads';
    consistencyDetail = 'Writes commit strictly to primary storage while cache serves hot reads.';
  }

  const componentCount = nodes.length;
  const hopCount = connections.length;
  const movingParts =
    componentCount + (hasQueue ? 1 : 0) + (hasWorker ? 1 : 0) + (hasCache ? 1 : 0) + (hasShardDb ? 1 : 0);
  const complexityLevel = movingParts >= 8 ? 'High' : movingParts >= 5 ? 'Moderate' : 'Low';
  const complexityDetail = `${componentCount} services · ${hopCount} links${hasWorker ? ' + consumer pool' : ''}${hasShardDb ? ' + hash shards' : ''}${hasProxyOrLb ? ' + L7 ingress' : ''}`;

  return {
    cost: {
      totalCost,
      budget,
      budgetPct,
      costPer1kRps
    },
    consistency: {
      label: consistencyLabel,
      detail: consistencyDetail
    },
    complexity: {
      level: complexityLevel,
      services: componentCount,
      links: hopCount,
      detail: complexityDetail
    }
  };
}

/**
 * Evaluates a Build-From-Scratch scenario purely by outcomes against SLOs
 * (availability, p99 latency, cost) across every chronological stage.
 * Never checks for specific component types (multiple valid designs can pass).
 */
export function evaluateScenario({
  scenario,
  nodes = [],
  connections = [],
  hintsUsed = 0
}) {
  const slos = scenario?.slos || { availability: 0.98, p99Ms: 360 };
  const budget = scenario?.budget ?? 3800;
  const maxPower = scenario?.maxPower ?? 420;
  const stages = Array.isArray(scenario?.stages) ? scenario.stages : [];
  const serviceMap = buildServiceNameMap(nodes);

  let simState = {
    queueDepths: {},
    droppedWrites: 0,
    replicationLagMs: 0,
    elapsedSec: 0,
    retryState: createInitialRetryState()
  };

  let totalCost = 0;
  let totalPower = 0;
  let totalRequestsAllStages = 0;
  let totalGoodputAllStages = 0;
  const allTickLatencies = [];
  const allErrors = new Set();
  const stageResults = [];

  for (let sIdx = 0; sIdx < stages.length; sIdx++) {
    const stage = stages[sIdx];
    const duration = Math.max(1, stage.durationSec || 6);
    const stageRps = stage.rps ?? scenario.targetRps ?? 500;
    const stageLatencies = [];
    let stageReqTotal = 0;
    let stageGoodTotal = 0;
    let stageDroppedWrites = 0;
    let stagePeakDbLoad = 0;
    let stagePeakSrvLoad = 0;
    let stageEndLatencyMs = 0;
    let stageBroken = false;
    let stageEndBacklog = 0;
    let stageStartBacklog = Object.values(simState.queueDepths || {}).reduce((a, b) => a + b, 0);
    let stagePeakBacklog = stageStartBacklog;
    let stageMaxBuffer = 0;
    let hottestNode = null;
    let hottestPct = 0;

    for (let sec = 0; sec < duration; sec++) {
      const faults = resolveStageFaultAt(stage, sec);
      const { state: nextState, metrics } = step(
        simState,
        {
          nodes,
          connections,
          targetRps: stageRps,
          trafficProfile: stage.trafficProfile || scenario.trafficProfile,
          requiresStrongConsistency: Boolean(scenario?.requiresStrongConsistency),
          faults
        },
        1
      );
      simState = nextState;
      totalCost = metrics.totalCost;
      totalPower = metrics.totalPower;

      const tickLat = Math.round(metrics.latencyMs ?? 0);
      stageLatencies.push(tickLat);
      allTickLatencies.push(tickLat);
      stageEndLatencyMs = tickLat;

      stageReqTotal += stageRps;
      stageGoodTotal += metrics.goodput ?? 0;
      totalRequestsAllStages += stageRps;
      totalGoodputAllStages += metrics.goodput ?? 0;
      stageDroppedWrites += metrics.droppedWrites || 0;
      stagePeakDbLoad = Math.max(stagePeakDbLoad, metrics.dbLoad || 0);
      stagePeakSrvLoad = Math.max(stagePeakSrvLoad, metrics.serverLoad || 0);
      stagePeakBacklog = Math.max(stagePeakBacklog, metrics.queueBacklogPeak || 0);
      stageMaxBuffer = Math.max(stageMaxBuffer, metrics.totalQueueBufferCapacity || 0);
      stageEndBacklog = Object.values(nextState.queueDepths || {}).reduce((a, b) => a + b, 0);

      if (metrics.hasBrokenPath || metrics.hasCycle) {
        stageBroken = true;
      }
      (metrics.configErrors || []).forEach(err => allErrors.add(err));

      Object.values(metrics.nodeMetrics || {}).forEach(nm => {
        if ((nm.saturationPct || 0) > hottestPct) {
          hottestPct = nm.saturationPct;
          hottestNode = nm.service || serviceMap[nm.nodeId] || nm.nodeId;
        }
      });
    }

    const stageAvailability =
      stageReqTotal > 0 ? Number((stageGoodTotal / stageReqTotal).toFixed(4)) : 1;
    const stageP99Ms = computeEmpiricalPercentile(stageLatencies, 0.99);
    const stagePassed =
      !stageBroken &&
      stageAvailability >= slos.availability &&
      stageP99Ms <= slos.p99Ms &&
      stageDroppedWrites === 0;

    stageResults.push({
      wave: sIdx + 1,
      stage: stage.stage ?? sIdx + 1,
      name: stage.label || `Stage ${sIdx + 1}`,
      testRps: stageRps,
      availability: stageAvailability,
      availabilityPct: Number((stageAvailability * 100).toFixed(2)),
      latencyMs: stageP99Ms,
      p99Ms: stageP99Ms,
      endLatencyMs: stageEndLatencyMs,
      serverLoad: stagePeakSrvLoad,
      dbLoad: stagePeakDbLoad,
      droppedWrites: Math.round(stageDroppedWrites),
      queueBacklogPeak: Math.round(stagePeakBacklog),
      endBacklog: Math.round(stageEndBacklog),
      bufferCapacity: Math.round(stageMaxBuffer),
      hottestNode,
      hottestPct,
      passed: stagePassed
    });
  }

  const overallAvailability =
    totalRequestsAllStages > 0
      ? Number((totalGoodputAllStages / totalRequestsAllStages).toFixed(4))
      : 0;
  const overallP99Ms = computeEmpiricalPercentile(allTickLatencies, 0.99);
  const avgLatency = Math.round(
    allTickLatencies.reduce((s, v) => s + v, 0) / Math.max(1, allTickLatencies.length)
  );
  const budgetFailed = totalCost > budget;
  const powerFailed = totalPower > maxPower;
  const consistencyViolation = allErrors.size > 0;

  const sloAvailabilityMet = overallAvailability >= slos.availability;
  const sloP99Met = overallP99Ms <= slos.p99Ms;
  const stagesPassed = stageResults.every(s => s.passed);
  const success =
    sloAvailabilityMet &&
    sloP99Met &&
    !budgetFailed &&
    !powerFailed &&
    !consistencyViolation &&
    stagesPassed;

  let stars = 0;
  let grade = 'F';
  if (success) {
    if (overallAvailability >= Math.min(0.999, slos.availability + 0.01) && overallP99Ms <= Math.round(slos.p99Ms * 0.7)) {
      stars = 3;
      grade = 'S';
    } else if (overallP99Ms <= Math.round(slos.p99Ms * 0.9)) {
      stars = 2;
      grade = 'A';
    } else {
      stars = 1;
      grade = 'B';
    }
    const hintPenalty = (scenario?.hintCost ?? 1) * Math.max(0, hintsUsed);
    if (hintPenalty > 0) {
      stars = Math.max(1, stars - hintPenalty);
    }
  } else if (budgetFailed || powerFailed) {
    grade = 'C';
  }

  const retryPolicyUsed = extractRetryPolicy(nodes);
  const tradeoffs = computeDesignTradeoffs({
    nodes,
    connections,
    budget,
    totalCost,
    scenario
  });

  const diagnostics = [];
  if (budgetFailed) {
    diagnostics.push(
      `[FAIL] Budget SLO missed: $${totalCost.toLocaleString()} exceeded $${budget.toLocaleString()} ceiling.`
    );
  }
  if (powerFailed) {
    diagnostics.push(
      `[FAIL] Power limit missed: ${totalPower} MW exceeded ${maxPower} MW limit.`
    );
  }
  if (!sloAvailabilityMet) {
    diagnostics.push(
      `[FAIL] Availability SLO missed: ${(overallAvailability * 100).toFixed(2)}% below ${(slos.availability * 100).toFixed(1)}% target.`
    );
  }
  if (!sloP99Met) {
    diagnostics.push(
      `[FAIL] p99 Latency SLO missed: ${overallP99Ms}ms exceeded ${slos.p99Ms}ms target.`
    );
  }
  allErrors.forEach(e => diagnostics.push(`[FAIL] ${e}`));
  if (success) {
    diagnostics.push(
      `[PASS] All ${stageResults.length} stages met SLOs: ${(overallAvailability * 100).toFixed(2)}% availability, ${overallP99Ms}ms p99 (Average peak latency across stages: ${avgLatency}ms).`
    );
  }

  return {
    isScenario: true,
    success,
    grade,
    stars,
    hintsUsed,
    budgetFailed,
    powerFailed,
    slos,
    outcomes: {
      availability: overallAvailability,
      availabilityPct: Number((overallAvailability * 100).toFixed(2)),
      p99Ms: overallP99Ms,
      avgLatencyMs: avgLatency,
      totalCost,
      budget,
      totalPower,
      maxPower,
      retryPolicy: retryPolicyUsed
    },
    avgLatency: overallP99Ms,
    scenarioTradeoffs: tradeoffs,
    tradeoffs: [
      `Cost: $${totalCost.toLocaleString()}/$${budget.toLocaleString()} (${tradeoffs.cost.budgetPct}% budget · $${tradeoffs.cost.costPer1kRps}/1k RPS)`,
      `Consistency: ${tradeoffs.consistency.label} — ${tradeoffs.consistency.detail}`,
      `Complexity: ${tradeoffs.complexity.level} (${tradeoffs.complexity.detail})`
    ],
    waveResults: stageResults,
    diagnostics
  };
}
