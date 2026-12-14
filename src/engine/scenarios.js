import { step, CHAOS_ELIGIBLE_TYPES } from './simulation';
import { createInitialRetryState, extractRetryPolicy } from './retries';
import { buildServiceNameMap } from './observability';
import { createReplayRecorder } from './replayRecorder';
import { expandNodesToCards, collapseGroupedNodes } from './groups';
import { WEAPON_REGISTRY } from '../constants/weapons';

function isValidTrafficProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return false;
  const keys = ['read', 'write', 'static', 'bot'];
  let sum = 0;
  for (const k of keys) {
    const val = profile[k] ?? 0;
    if (typeof val !== 'number' || Number.isNaN(val) || val < 0 || val > 1) return false;
    sum += val;
  }
  return sum >= 0.95 && sum <= 1.05;
}

/**
 * Validates any JSON scenario or incident definition and returns clear error diagnostics.
 */
export function validateScenarioDefinition(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Scenario root must be a JSON object.'] };
  }

  const labelId = raw.id || raw.name || raw.title || '<unnamed>';
  if (!raw.id || typeof raw.id !== 'string' || !raw.id.trim()) {
    errors.push(`Scenario "${labelId}" must define a non-empty string "id".`);
  }
  const titleText = raw.name || raw.title;
  if (!titleText || typeof titleText !== 'string' || !titleText.trim()) {
    errors.push(`Scenario "${labelId}" must define a non-empty string "name" (or "title").`);
  }

  const mode = raw.mode || 'SANDBOX_SCENARIO';
  if (mode !== 'SANDBOX_SCENARIO' && mode !== 'INCIDENT') {
    errors.push(`Scenario "${labelId}" has invalid mode "${mode}" (expected "SANDBOX_SCENARIO" or "INCIDENT").`);
  }

  const desc = mode === 'INCIDENT'
    ? (raw.symptomOnly || raw.industryContext || raw.objective)
    : (raw.industryContext || raw.objective);
  if (!desc || typeof desc !== 'string' || !desc.trim()) {
    errors.push(
      `Scenario "${labelId}" must define a non-empty description (${mode === 'INCIDENT' ? '"symptomOnly" or "objective"' : '"industryContext"'}).`
    );
  }

  if (typeof raw.budget !== 'number' || Number.isNaN(raw.budget) || raw.budget <= 0) {
    errors.push(`Scenario "${labelId}" must define a positive number "budget".`);
  }
  if (raw.maxPower !== undefined && (typeof raw.maxPower !== 'number' || Number.isNaN(raw.maxPower) || raw.maxPower <= 0)) {
    errors.push(`Scenario "${labelId}" field "maxPower" must be a positive number.`);
  }
  if (raw.workingSetGb !== undefined && (typeof raw.workingSetGb !== 'number' || Number.isNaN(raw.workingSetGb) || raw.workingSetGb < 0)) {
    errors.push(`Scenario "${labelId}" field "workingSetGb" must be a non-negative number.`);
  }

  const allowed = raw.allowedComponents || raw.allowedWeapons;
  if (raw.track !== 'LEARN') {
    if (!Array.isArray(allowed) || allowed.length === 0) {
      errors.push(`Scenario "${labelId}" must provide a non-empty "allowedComponents" array.`);
    } else {
      allowed.forEach(cid => {
        if (!WEAPON_REGISTRY[cid]) {
          errors.push(`Scenario "${labelId}" references unknown component "${cid}" in allowedComponents.`);
        }
      });
    }
  } else if (Array.isArray(allowed)) {
    allowed.forEach(cid => {
      if (!WEAPON_REGISTRY[cid]) {
        errors.push(`Scenario "${labelId}" references unknown component "${cid}" in allowedComponents.`);
      }
    });
  }

  const hints = raw.hints ?? raw.progressiveHints;
  if (hints !== undefined && (!Array.isArray(hints) || hints.some(h => typeof h !== 'string' || !h.trim()))) {
    errors.push(`Scenario "${labelId}" hints must be an array of non-empty strings.`);
  }

  if (mode === 'SANDBOX_SCENARIO') {
    const avail = raw.slos?.availability;
    const p99 = raw.slos?.p99Ms;
    if (typeof avail !== 'number' || avail <= 0 || avail > 1 || typeof p99 !== 'number' || p99 <= 0) {
      errors.push(`Scenario "${labelId}" requires valid "slos": { availability: (0..1], p99Ms: >0 }.`);
    }

    if (!Array.isArray(raw.stages) || raw.stages.length === 0) {
      errors.push(`Scenario "${labelId}" in SANDBOX_SCENARIO mode must define a non-empty "stages" array.`);
    } else {
      raw.stages.forEach((st, idx) => {
        const stLabel = st?.label || `stage[${idx}]`;
        if (!st || typeof st !== 'object') {
          errors.push(`Scenario "${labelId}" ${stLabel} must be an object.`);
          return;
        }
        if (typeof st.rps !== 'number' || st.rps <= 0) {
          errors.push(`Scenario "${labelId}" ${stLabel} must specify positive "rps".`);
        }
        if (st.durationSec !== undefined && (typeof st.durationSec !== 'number' || st.durationSec <= 0)) {
          errors.push(`Scenario "${labelId}" ${stLabel} field "durationSec" must be > 0.`);
        }
        if (st.workingSetGb !== undefined && (typeof st.workingSetGb !== 'number' || Number.isNaN(st.workingSetGb) || st.workingSetGb < 0)) {
          errors.push(`Scenario "${labelId}" ${stLabel} field "workingSetGb" must be >= 0.`);
        }
        if (!isValidTrafficProfile(st.trafficProfile)) {
          errors.push(`Scenario "${labelId}" ${stLabel} "trafficProfile" values (read/write/static/bot) must be >= 0 and sum to ~1.0.`);
        }
        if (st.events !== undefined) {
          if (!Array.isArray(st.events)) {
            errors.push(`Scenario "${labelId}" ${stLabel} "events" must be an array.`);
          } else {
            st.events.forEach((ev, eIdx) => {
              if (!ev || typeof ev !== 'object') {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] must be an object.`);
                return;
              }
              const offset = ev.offsetSec ?? ev.startSec ?? 0;
              if (typeof offset !== 'number' || offset < 0) {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] requires non-negative offsetSec/startSec.`);
              }
              if (ev.dbFailRate !== undefined && (typeof ev.dbFailRate !== 'number' || ev.dbFailRate < 0 || ev.dbFailRate > 1)) {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] "dbFailRate" must be between 0 and 1.`);
              }
              if (ev.zoneOutage !== undefined && typeof ev.zoneOutage !== 'boolean') {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] "zoneOutage" must be a boolean.`);
              }
              if (ev.zoneOutageTypes !== undefined && !Array.isArray(ev.zoneOutageTypes)) {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] "zoneOutageTypes" must be an array.`);
              }
              if (ev.cacheStampede !== undefined && typeof ev.cacheStampede !== 'boolean') {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] "cacheStampede" must be a boolean.`);
              }
              if (ev.stampedeSpikeMult !== undefined && (typeof ev.stampedeSpikeMult !== 'number' || ev.stampedeSpikeMult < 1)) {
                errors.push(`Scenario "${labelId}" ${stLabel} event[${eIdx}] "stampedeSpikeMult" must be >= 1.`);
              }
            });
          }
        }
      });
    }
  } else if (mode === 'INCIDENT') {
    if (typeof raw.targetRps !== 'number' || raw.targetRps <= 0) {
      errors.push(`Incident "${labelId}" must define positive "targetRps".`);
    }
    if (!isValidTrafficProfile(raw.trafficProfile)) {
      errors.push(`Incident "${labelId}" "trafficProfile" values (read/write/static/bot) must sum to ~1.0.`);
    }
    if (!Array.isArray(raw.faultSchedule) || raw.faultSchedule.length === 0) {
      errors.push(`Incident "${labelId}" must define a non-empty "faultSchedule" array.`);
    } else {
      raw.faultSchedule.forEach((f, fIdx) => {
        if (!f || typeof f !== 'object' || typeof f.startSec !== 'number' || typeof f.endSec !== 'number' || f.endSec <= f.startSec) {
          errors.push(`Incident "${labelId}" faultSchedule[${fIdx}] requires numeric startSec < endSec.`);
        }
      });
    }
    const pq = raw.predictionQuestion;
    if (
      !pq ||
      typeof pq.prompt !== 'string' ||
      !Array.isArray(pq.options) ||
      pq.options.length < 2 ||
      typeof pq.correctIndex !== 'number' ||
      pq.correctIndex < 0 ||
      pq.correctIndex >= pq.options.length
    ) {
      errors.push(`Incident "${labelId}" requires valid "predictionQuestion" with prompt, >=2 options, and valid correctIndex.`);
    }
    if (raw.initialNodes !== undefined) {
      if (!Array.isArray(raw.initialNodes) || raw.initialNodes.length === 0) {
        errors.push(`Incident "${labelId}" "initialNodes" must be a non-empty array when specified.`);
      } else {
        const nodeIds = new Set();
        raw.initialNodes.forEach((n, nIdx) => {
          if (!n?.id || !WEAPON_REGISTRY[n?.type]) {
            errors.push(`Incident "${labelId}" initialNodes[${nIdx}] must have a valid id and WEAPON_REGISTRY type.`);
          } else {
            nodeIds.add(n.id);
          }
        });
        if (Array.isArray(raw.initialConnections)) {
          raw.initialConnections.forEach((c, cIdx) => {
            if (!nodeIds.has(c?.from) || !nodeIds.has(c?.to)) {
              errors.push(`Incident "${labelId}" initialConnections[${cIdx}] references unknown node id.`);
            }
          });
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates and normalizes a data-driven JSON scenario or incident file into a canvas-ready mission object.
 * SANDBOX_SCENARIO starts minimally with ONLY: User -> One App Server -> One Database wired directly.
 * INCIDENT initializes with its fault schedule, prediction gate, and explicit or default topology.
 */
export function normalizeScenarioDefinition(raw, { throwOnInvalid = true } = {}) {
  if (!raw || typeof raw !== 'object') {
    if (throwOnInvalid) {
      throw new Error('Invalid scenario definition: expected non-null JSON object.');
    }
    return null;
  }

  const validation = validateScenarioDefinition(raw);
  if (!validation.valid) {
    if (throwOnInvalid) {
      throw new Error(`Invalid scenario definition: ${validation.errors.join(' ')}`);
    }
    return null;
  }

  const mode = raw.mode || 'SANDBOX_SCENARIO';
  const starterRetry = raw.starterRetryConfig || {
    timeoutMs: 220,
    maxRetries: 2,
    backoffMode: 'NONE'
  };

  if (mode === 'INCIDENT') {
    const defaultIncidentNodes = [
      { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, stateful: false, routingAlgo: 'LEAST_CONN', x: 245, y: 185 },
      {
        id: 'srv-1',
        type: 'SERVER',
        tier: 2,
        count: 3,
        stateful: false,
        timeoutMs: starterRetry.timeoutMs ?? 200,
        maxRetries: starterRetry.maxRetries ?? 3,
        backoffMode: starterRetry.backoffMode ?? 'NONE',
        retryBudgetPct: 0,
        circuitBreaker: false,
        loadShedding: false,
        idempotencyKey: true,
        x: 565,
        y: 185
      },
      { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, stateful: true, consistencyMode: 'STRONG', x: 885, y: 185 }
    ];
    const defaultIncidentConns = [
      { from: 'lb-1', to: 'srv-1' },
      { from: 'srv-1', to: 'db-1' }
    ];
    const allowed = raw.allowedComponents || raw.allowedWeapons;
    const hints = raw.progressiveHints || raw.hints || [];
    const rawInitNodes = raw.initialNodes || defaultIncidentNodes;
    const rawInitConns = raw.initialConnections || defaultIncidentConns;
    const expandedInit = rawInitNodes.some(n => (n.count || 1) > 1)
      ? expandNodesToCards(rawInitNodes, rawInitConns)
      : {
          nodes: rawInitNodes.map(n => ({ ...n, count: 1, groupId: n.groupId || n.id })),
          connections: rawInitConns
        };
    return {
      ...raw,
      id: raw.id,
      mode: 'INCIDENT',
      title: raw.name || raw.title,
      concept: raw.concept || 'Incident Response & Root Cause',
      symptomTitle: raw.symptomTitle || raw.name || 'Production Incident',
      symptomOnly: raw.symptomOnly || raw.industryContext || raw.objective || '',
      objective: raw.objective || raw.symptomOnly || '',
      targetRps: raw.targetRps,
      trafficProfile: raw.trafficProfile,
      budget: raw.budget,
      maxPower: raw.maxPower ?? 350,
      hintCost: raw.hintCost ?? 1,
      maxActions: raw.maxActions ?? 4,
      burstMult: raw.burstMult ?? 1.0,
      burstSeconds: raw.burstSeconds ?? 8,
      sustainedMult: raw.sustainedMult ?? 1.0,
      sustainedSeconds: raw.sustainedSeconds ?? 12,
      requiresStrongConsistency: raw.requiresStrongConsistency !== false,
      allowedWeapons: allowed,
      unlockedAtStart: allowed,
      progressiveHints: hints,
      guidance: [],
      initialNodes: expandedInit.nodes,
      initialConnections: expandedInit.connections
    };
  }

  const stages = Array.isArray(raw.stages) ? raw.stages : [];
  const firstStage = stages[0] || {
    stage: 1,
    label: 'Stage 1: Baseline',
    rps: 500,
    durationSec: 6,
    trafficProfile: { read: 0.75, write: 0.25, static: 0, bot: 0 },
    events: []
  };

  const defaultInitialNodes = [
    {
      id: 'srv-1',
      groupId: 'srv-1',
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
      groupId: 'db-1',
      type: 'DATABASE',
      tier: 1,
      count: 1,
      stateful: true,
      consistencyMode: 'STRONG',
      x: 565,
      y: 185
    }
  ];

  const rawInitialNodes = Array.isArray(raw.initialNodes) && raw.initialNodes.length > 0
    ? raw.initialNodes.map((n, idx) => ({
        groupId: n.groupId || n.id || `node-${idx + 1}`,
        count: 1,
        tier: 1,
        timeoutMs: starterRetry.timeoutMs ?? 220,
        maxRetries: starterRetry.maxRetries ?? 2,
        backoffMode: starterRetry.backoffMode ?? 'NONE',
        retryBudgetPct: 0,
        circuitBreaker: false,
        loadShedding: false,
        idempotencyKey: true,
        ...n
      }))
    : defaultInitialNodes;

  const rawInitialConnections = Array.isArray(raw.initialConnections)
    ? raw.initialConnections.map(c => ({ ...c }))
    : [{ from: 'srv-1', to: 'db-1' }];

  const expandedStarter = expandNodesToCards(rawInitialNodes, rawInitialConnections);
  const initialNodes = expandedStarter.nodes;
  const initialConnections = expandedStarter.connections;

  const slos = {
    availability: raw.slos?.availability ?? 0.98,
    p99Ms: raw.slos?.p99Ms ?? 360
  };

  return {
    ...raw,
    id: raw.id,
    mode: 'SANDBOX_SCENARIO',
    track: raw.track || 'BUILD_FROM_SCRATCH',
    chapter: raw.chapter || null,
    chapterOrder: raw.chapterOrder ?? null,
    levelInChapter: raw.levelInChapter ?? null,
    title: raw.name || raw.title || 'Build Scenario',
    objective: raw.objective || raw.industryContext || '',
    noAutoConnect: Boolean(raw.noAutoConnect || raw.track === 'LEARN'),
    newWeaponReward: raw.unlockReward || raw.newWeaponReward || null,
    targetRps: firstStage.rps || 500,
    trafficProfile: firstStage.trafficProfile || { read: 0.75, write: 0.25, static: 0, bot: 0 },
    budget: raw.budget ?? 3800,
    maxPower: raw.maxPower ?? 420,
    hintCost: raw.hintCost ?? 1,
    requiresStrongConsistency: raw.requiresStrongConsistency !== false,
    slos,
    stages,
    allowedWeapons: raw.allowedComponents || raw.allowedWeapons,
    unlockedAtStart: raw.allowedComponents || raw.allowedWeapons || [],
    progressiveHints: raw.hints || raw.progressiveHints || [],
    guidance: [],
    initialNodes,
    initialConnections
  };
}

/**
 * Extracts active engine faults `{ dbSlowdownMs, dbFailRate, zoneOutage, zoneOutageTypes }`
 * for a given stage local second.
 */
export function resolveStageFaultAt(stage = {}, stageLocalSec = 0, fallbackWorkingSetGb = 0) {
  const events = Array.isArray(stage?.events) ? stage.events : [];
  let dbSlowdownMs = 0;
  let dbFailRate = 0;
  let zoneOutage = false;
  let zoneOutageTypes = null;
  let cacheStampede = false;
  let stampedeSpikeMult = 1;
  const workingSetGb = stage?.workingSetGb ?? fallbackWorkingSetGb ?? 0;

  events.forEach(ev => {
    const start = ev.offsetSec ?? ev.startSec ?? 0;
    const dur = ev.durationSec ?? Math.max(0, (ev.endSec ?? start) - start);
    if (stageLocalSec >= start && stageLocalSec < start + dur) {
      dbSlowdownMs = Math.max(dbSlowdownMs, ev.dbSlowdownMs || 0);
      dbFailRate = Math.max(dbFailRate, ev.dbFailRate || 0);
      if (ev.cacheStampede) {
        cacheStampede = true;
        stampedeSpikeMult = Math.max(stampedeSpikeMult, ev.stampedeSpikeMult ?? 1.38);
      }
      if (ev.zoneOutage) {
        zoneOutage = true;
        if (Array.isArray(ev.zoneOutageTypes) && ev.zoneOutageTypes.length > 0) {
          zoneOutageTypes = Array.from(
            new Set([...(zoneOutageTypes || []), ...ev.zoneOutageTypes])
          );
        }
      }
    }
  });

  return {
    dbSlowdownMs,
    dbFailRate,
    zoneOutage,
    zoneOutageTypes,
    cacheStampede,
    stampedeSpikeMult,
    workingSetGb
  };
}

/**
 * Picks the deterministic single-node outage candidate during a `zoneOutage` event
 * by evaluating eligible nodes and choosing the worst-case failure impact (no random rolls).
 */
export function resolveDeterministicOutageStep(
  simState,
  { nodes = [], connections = [], targetRps = 500, trafficProfile, requiresStrongConsistency = false, faults = {} },
  dt = 1
) {
  const stepInput = {
    nodes,
    connections,
    targetRps,
    trafficProfile,
    requiresStrongConsistency,
    faults
  };

  if (!faults?.zoneOutage) {
    return { chaosVictimId: null, ...step(simState, stepInput, dt) };
  }

  const collapsed = collapseGroupedNodes(nodes, connections);
  const typeWhitelist = Array.isArray(faults.zoneOutageTypes) && faults.zoneOutageTypes.length > 0
    ? new Set(faults.zoneOutageTypes)
    : null;

  const candidates = (collapsed.logicalNodes || [])
    .filter(n => CHAOS_ELIGIBLE_TYPES.has(n.type) && (!typeWhitelist || typeWhitelist.has(n.type)))
    .sort((a, b) => (a.id || '').localeCompare(b.id || ''));

  if (candidates.length === 0) {
    return { chaosVictimId: null, ...step(simState, stepInput, dt) };
  }

  let worst = null;
  for (const cand of candidates) {
    const res = step(simState, { ...stepInput, chaosVictimId: cand.id }, dt);
    if (!worst) {
      worst = { chaosVictimId: cand.id, ...res };
      continue;
    }
    const gA = res.metrics.goodput ?? 0;
    const gB = worst.metrics.goodput ?? 0;
    const sA = res.metrics.successRate ?? 1;
    const sB = worst.metrics.successRate ?? 1;
    const lA = res.metrics.latencyMs ?? 0;
    const lB = worst.metrics.latencyMs ?? 0;
    if (gA < gB || (gA === gB && (sA < sB || (sA === sB && lA > lB)))) {
      worst = { chaosVictimId: cand.id, ...res };
    }
  }

  return worst;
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

  const stageWorkingSetGb = stage.workingSetGb ?? scenario.workingSetGb ?? 0;
  const faultSchedule = (stage.events || []).map(ev => {
    const startSec = ev.offsetSec ?? ev.startSec ?? 0;
    const dur = ev.durationSec ?? Math.max(1, (ev.endSec ?? startSec + 1) - startSec);
    return {
      startSec,
      endSec: startSec + dur,
      dbSlowdownMs: ev.dbSlowdownMs || 0,
      dbFailRate: ev.dbFailRate || 0,
      zoneOutage: Boolean(ev.zoneOutage),
      zoneOutageTypes: ev.zoneOutageTypes || null,
      cacheStampede: Boolean(ev.cacheStampede),
      stampedeSpikeMult: ev.cacheStampede ? (ev.stampedeSpikeMult ?? 1.38) : 1,
      workingSetGb: stageWorkingSetGb
    };
  });

  const previewFaults = faultSchedule.reduce(
    (acc, f) => ({
      dbSlowdownMs: Math.max(acc.dbSlowdownMs, f.dbSlowdownMs || 0),
      dbFailRate: Math.max(acc.dbFailRate, f.dbFailRate || 0),
      zoneOutage: acc.zoneOutage || Boolean(f.zoneOutage),
      zoneOutageTypes: f.zoneOutageTypes
        ? Array.from(new Set([...(acc.zoneOutageTypes || []), ...f.zoneOutageTypes]))
        : acc.zoneOutageTypes,
      cacheStampede: acc.cacheStampede || Boolean(f.cacheStampede),
      stampedeSpikeMult: Math.max(acc.stampedeSpikeMult, f.stampedeSpikeMult || 1),
      workingSetGb: stageWorkingSetGb
    }),
    {
      dbSlowdownMs: 0,
      dbFailRate: 0,
      zoneOutage: false,
      zoneOutageTypes: null,
      cacheStampede: false,
      stampedeSpikeMult: 1,
      workingSetGb: stageWorkingSetGb
    }
  );

  return {
    ...scenario,
    activeStageIdx: safeIdx,
    activeStage: stage,
    workingSetGb: stageWorkingSetGb,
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
  const recorder = createReplayRecorder(42);
  let lastStageRps = null;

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
      const faults = resolveStageFaultAt(stage, sec, scenario?.workingSetGb ?? 0);
      const { state: nextState, metrics } = resolveDeterministicOutageStep(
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

      recorder.recordTick({
        metrics,
        nodes,
        offeredRps: stageRps,
        stageIdx: sIdx,
        stageLabel: stage.label || `Stage ${sIdx + 1}`,
        faults,
        isBurstStart:
          sec === 0 && lastStageRps !== null && lastStageRps > 0 && stageRps >= lastStageRps * 1.32
      });
      lastStageRps = stageRps;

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
    replay: recorder.buildReplayData(),
    diagnostics
  };
}
