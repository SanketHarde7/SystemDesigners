export function extractRetryPolicy(nodes = []) {
  const callers = nodes.filter(
    n =>
      n.type === 'SERVER' ||
      n.type === 'LAMBDA' ||
      n.type === 'LOAD_BALANCER' ||
      n.type === 'API_GATEWAY' ||
      n.type === 'REVERSE_PROXY'
  );

  // Pick explicit configured values cleanly across caller nodes
  let timeoutMs = 2000;
  let hasExplicitTimeout = false;
  let maxRetries = 0;
  let backoffMode = 'NONE';
  let retryBudgetPct = 0;
  let circuitBreaker = false;
  let loadShedding = false;
  let idempotencyKey = false;

  callers.forEach(n => {
    if (typeof n.timeoutMs === 'number' && n.timeoutMs > 0) {
      timeoutMs = hasExplicitTimeout ? Math.min(timeoutMs, n.timeoutMs) : n.timeoutMs;
      hasExplicitTimeout = true;
    }
    if (typeof n.maxRetries === 'number') {
      maxRetries = Math.max(maxRetries, Math.max(0, Math.min(5, n.maxRetries)));
    }
    if (n.backoffMode === 'EXPONENTIAL_JITTER') {
      backoffMode = 'EXPONENTIAL_JITTER';
    } else if (n.backoffMode === 'EXPONENTIAL' && backoffMode !== 'EXPONENTIAL_JITTER') {
      backoffMode = 'EXPONENTIAL';
    }
    if (typeof n.retryBudgetPct === 'number' && n.retryBudgetPct > 0) {
      const pctRatio = n.retryBudgetPct > 1 ? n.retryBudgetPct / 100 : n.retryBudgetPct;
      retryBudgetPct =
        retryBudgetPct > 0 ? Math.min(retryBudgetPct, pctRatio) : pctRatio;
    }
    if (n.circuitBreaker) circuitBreaker = true;
    if (n.loadShedding) loadShedding = true;
    if (n.idempotencyKey) idempotencyKey = true;
  });

  // DB / Queue nodes can also declare idempotency deduplication
  nodes.forEach(n => {
    if ((n.type === 'DATABASE' || n.type === 'SHARD_DB' || n.type === 'MESSAGE_QUEUE') && n.idempotencyKey) {
      idempotencyKey = true;
    }
  });

  return {
    timeoutMs,
    hasExplicitTimeout,
    maxRetries,
    backoffMode,
    retryBudgetPct,
    circuitBreaker,
    loadShedding,
    idempotencyKey
  };
}

const SERVICE_RETRY_FIELDS = [
  'timeoutMs',
  'maxRetries',
  'backoffMode',
  'retryBudgetPct',
  'circuitBreaker',
  'loadShedding',
  'idempotencyKey'
];

/**
 * Resolves existing service-level retry configuration so newly deployed compute nodes
 * inherit the service's existing settings instead of silently resetting a fault scenario.
 */
export function inheritServiceRetryConfig(
  existingNodes = [],
  fallbackNodes = [],
  targetType = 'SERVER'
) {
  const isComputeLike = (t) => t === 'SERVER' || t === 'LAMBDA';
  const matchPool = (list) =>
    (Array.isArray(list) ? list : []).filter((n) =>
      isComputeLike(targetType) ? isComputeLike(n?.type) : n?.type === targetType
    );

  const source =
    matchPool(existingNodes).find((n) =>
      SERVICE_RETRY_FIELDS.some((field) => n[field] !== undefined)
    ) ||
    matchPool(fallbackNodes).find((n) =>
      SERVICE_RETRY_FIELDS.some((field) => n[field] !== undefined)
    );

  if (!source) return {};
  const inherited = {};
  SERVICE_RETRY_FIELDS.forEach((field) => {
    if (source[field] !== undefined) {
      inherited[field] = source[field];
    }
  });
  return inherited;
}

export function createInitialRetryState() {
  return {
    lastAttemptFailProb: 0,
    lastOverloadRatio: 0,
    lastAvgHoldMs: 40,
    backoffBuckets: [0, 0, 0],
    circuitState: 'CLOSED',
    circuitOpenRemainingSec: 0,
    consecutiveHighErrSec: 0,
    consecutivePoolExhaustedSec: 0,
    duplicateChargesTotal: 0
  };
}

function estimateAttemptLatencyMs({ utilRatio, dbSlowdownMs = 0, carryoverMs = 0 }) {
  const baseMs =
    utilRatio <= 0.85
      ? 18 + utilRatio * 34
      : 47 + (utilRatio - 0.85) * 420;
  return Math.round(baseMs + dbSlowdownMs + carryoverMs);
}

/**
 * Pure per-tick timeout, retry cascade, backoff, circuit breaker, load shedding & idempotency evaluator.
 * Models timed-out work consuming server + DB capacity, Little's Law connection pool exhaustion
 * (in-flight = rps * latency), metastable retry storms after a DB slowdown, and duplicate charges.
 */
export function evaluateTimeoutAndRetries({
  prevState = null,
  policy,
  userRps,
  writeRps,
  computeCap,
  dbAttemptCap,
  maxConnections = 0,
  dbTrafficShare = 1.0,
  faults = {},
  dt = 1,
  requiresStrongConsistency = false
}) {
  const stepDt = Math.max(0.1, dt);
  const retryPrev = prevState?.retryState || createInitialRetryState();
  const dbSlowdownMs = Math.max(0, faults?.dbSlowdownMs || 0);
  const hardFailRate = Math.min(1, Math.max(0, faults?.dbFailRate || 0));

  const effDbCap = Math.max(1, dbAttemptCap || 1);
  const effComputeCap = Math.max(1, computeCap || 1);
  const effMaxConn = Math.max(1, maxConnections || Math.round(effComputeCap * 0.1));
  const dbShare = Math.min(1, Math.max(0, dbTrafficShare ?? 1.0));
  const bottleneckCap = Math.min(effDbCap, effComputeCap);

  const isActiveFeature =
    policy.maxRetries > 0 ||
    policy.hasExplicitTimeout ||
    policy.circuitBreaker ||
    policy.loadShedding ||
    dbSlowdownMs > 0 ||
    hardFailRate > 0 ||
    retryPrev.lastAttemptFailProb > 0 ||
    retryPrev.lastOverloadRatio > 0 ||
    retryPrev.circuitState !== 'CLOSED';

  // Fast neutral pass when legacy missions have default timeout/0-retry settings and no faults
  if (!isActiveFeature || userRps <= 0) {
    return {
      active: false,
      attemptMultiplier: 1.0,
      effectiveComputeRpsScale: 1.0,
      effectiveDbRpsScale: 1.0,
      timeoutMs: policy.timeoutMs,
      maxRetries: policy.maxRetries,
      attemptLatencyMs: 0,
      timeoutRate: 0,
      attemptFailProb: 0,
      successRate: userRps > 0 ? 1.0 : 0,
      goodput: userRps,
      totalAttemptsRps: userRps,
      failedRps: 0,
      retryRps: 0,
      shedRps: 0,
      rejectedByBreakerRps: 0,
      inFlightConnections: Math.round(userRps * 0.03),
      maxConnections: Math.round(effMaxConn),
      connectionPoolLoad: Number(((userRps * 0.03) / effMaxConn).toFixed(4)),
      poolExhausted: false,
      duplicateCharges: 0,
      circuitBreakerState: 'CLOSED',
      configErrors: [],
      nextRetryState: createInitialRetryState()
    };
  }

  let circuitState = retryPrev.circuitState || 'CLOSED';
  let circuitOpenRemainingSec = retryPrev.circuitOpenRemainingSec || 0;
  let consecutiveHighErrSec = retryPrev.consecutiveHighErrSec || 0;
  const consecutivePoolExhaustedSec = retryPrev.consecutivePoolExhaustedSec || 0;
  let admittedRps = userRps;
  let rejectedByBreakerRps = 0;
  let shedRps = 0;

  // 1. Circuit Breaker gating
  if (policy.circuitBreaker) {
    if (circuitState === 'OPEN') {
      if (circuitOpenRemainingSec > 0) {
        admittedRps = 0;
        rejectedByBreakerRps = userRps;
        const nextRemaining = Math.max(0, Number((circuitOpenRemainingSec - stepDt).toFixed(2)));
        const nextState = nextRemaining <= 0 ? 'HALF_OPEN' : 'OPEN';
        return {
          active: true,
          attemptMultiplier: 0,
          effectiveComputeRpsScale: 0,
          effectiveDbRpsScale: 0,
          timeoutMs: policy.timeoutMs,
          maxRetries: policy.maxRetries,
          attemptLatencyMs: Math.round(20 + dbSlowdownMs),
          timeoutRate: 0,
          attemptFailProb: retryPrev.lastAttemptFailProb,
          successRate: 0,
          goodput: 0,
          totalAttemptsRps: 0,
          failedRps: 0,
          retryRps: 0,
          shedRps: 0,
          rejectedByBreakerRps,
          inFlightConnections: 0,
          maxConnections: Math.round(effMaxConn),
          connectionPoolLoad: 0,
          poolExhausted: false,
          duplicateCharges: 0,
          circuitBreakerState: 'OPEN',
          configErrors: [],
          nextRetryState: {
            lastAttemptFailProb: 0,
            lastOverloadRatio: Math.max(0, retryPrev.lastOverloadRatio * 0.2 - 0.1),
            lastAvgHoldMs: 20,
            backoffBuckets: [0, 0, 0],
            circuitState: nextState,
            circuitOpenRemainingSec: nextRemaining,
            consecutiveHighErrSec: 0,
            consecutivePoolExhaustedSec: 0,
            duplicateChargesTotal: retryPrev.duplicateChargesTotal || 0
          }
        };
      } else {
        circuitState = 'HALF_OPEN';
      }
    }

    if (circuitState === 'HALF_OPEN') {
      admittedRps = Math.min(userRps, Math.max(50, Math.round(userRps * 0.15)));
      rejectedByBreakerRps = Math.max(0, userRps - admittedRps);
    }
  } else {
    circuitState = 'CLOSED';
    circuitOpenRemainingSec = 0;
    consecutiveHighErrSec = 0;
  }

  // 2. Load Shedding: cap admitted demand near sustainable DB & connection-pool headroom
  if (policy.loadShedding && admittedRps > 0) {
    const safeCap = bottleneckCap * (retryPrev.lastOverloadRatio > 0.15 ? 0.8 : 0.92);
    const prevP = retryPrev.lastAttemptFailProb || 0;
    let prevMult = 1.0;
    let t = prevP;
    for (let k = 1; k <= policy.maxRetries; k++) {
      prevMult += t;
      t *= prevP;
    }
    const estDbWaitMs = dbSlowdownMs > 0 ? Math.min(policy.timeoutMs, 42 + dbSlowdownMs) : 42;
    const estHoldSec = Math.max(
      0.04,
      (retryPrev.lastAvgHoldMs || 40) / 1000,
      (dbShare * estDbWaitMs + (1 - dbShare) * 12) / 1000
    );
    const connSafeAdmitted = (effMaxConn * 0.9) / Math.max(0.04, estHoldSec * prevMult);
    const maxSafeAdmitted = Math.min(admittedRps, safeCap / Math.max(1, prevMult), connSafeAdmitted);
    if (maxSafeAdmitted < admittedRps) {
      shedRps = admittedRps - maxSafeAdmitted;
      admittedRps = maxSafeAdmitted;
    }
  }

  // 3. Backoff & Retry Amplification Fixed-Point inside the tick
  const immediateShare =
    policy.backoffMode === 'EXPONENTIAL_JITTER'
      ? 0.14
      : policy.backoffMode === 'EXPONENTIAL'
        ? 0.28
        : 1.0;
  const deferredShare =
    policy.backoffMode === 'EXPONENTIAL_JITTER'
      ? 0.12
      : policy.backoffMode === 'EXPONENTIAL'
        ? 0.25
        : 0.0;

  const buckets = Array.isArray(retryPrev.backoffBuckets)
    ? [...retryPrev.backoffBuckets]
    : [0, 0, 0];
  const deferredArriving = buckets[0] || 0;
  const carryoverMs =
    (prevState === null ? 0 : Math.max(0, retryPrev.lastOverloadRatio)) * 125;

  // Iterate attempt failure probability p within tick starting from prior congestion state
  let p = prevState === null ? hardFailRate : Math.min(1, Math.max(0, retryPrev.lastAttemptFailProb || 0));
  let totalAttempts = admittedRps + deferredArriving;
  let attemptLatencyMs = 0;
  let timeoutRate = 0;

  const evalLatencyAndFail = pGuess => {
    let rawRetryRatio = 0;
    let term = pGuess;
    for (let k = 1; k <= policy.maxRetries; k++) {
      rawRetryRatio += term;
      term *= pGuess;
    }

    const cappedRetryRatio =
      policy.retryBudgetPct > 0
        ? Math.min(rawRetryRatio, policy.retryBudgetPct)
        : rawRetryRatio;

    const immediateRetries = admittedRps * cappedRetryRatio * immediateShare;
    const totalReq = admittedRps + immediateRetries + deferredArriving;
    const utilRatio = totalReq / bottleneckCap;
    const baseDbLat = estimateAttemptLatencyMs({ utilRatio, dbSlowdownMs, carryoverMs });

    // Little's Law connection pool pressure (in-flight = rps * hold_latency)
    const rawDbHoldMs =
      hardFailRate >= 0.99 && dbSlowdownMs === 0 ? 15 : Math.min(baseDbLat, policy.timeoutMs);
    const baseHoldMs = dbShare * rawDbHoldMs + (1 - dbShare) * 12;
    const rawInFlight = totalReq * (baseHoldMs / 1000);
    const rawPoolUtil = rawInFlight / effMaxConn;
    const poolQueueWaitMs = rawPoolUtil > 1.0 ? Math.round((rawPoolUtil - 1.0) * 260) : 0;
    const lat = baseDbLat + poolQueueWaitMs;

    const effHoldMs =
      hardFailRate >= 0.99 && dbSlowdownMs === 0
        ? 15
        : dbShare * Math.min(lat, policy.timeoutMs) + (1 - dbShare) * 12;
    const inFlight = totalReq * (effHoldMs / 1000);
    const poolUtil = inFlight / effMaxConn;

    const latOverTimeout = Math.max(0, lat - policy.timeoutMs);
    const tRate =
      lat <= policy.timeoutMs
        ? 0
        : Math.min(1, 0.55 + latOverTimeout / Math.max(30, policy.timeoutMs * 0.25));

    // Pool exhaustion and DB saturation directly reject excess connections/work
    const overloadErr = utilRatio > 1.25 ? Math.min(1, (utilRatio - 1.25) * 0.8) : 0;
    const poolErr =
      poolUtil > 1.0 ? Math.min(1, 1 - 1 / poolUtil + (poolUtil - 1.0) * 0.35) : 0;
    const combinedFail =
      1 - (1 - hardFailRate) * (1 - tRate) * (1 - overloadErr) * (1 - poolErr);
    return {
      totalReq,
      cappedRetryRatio,
      lat,
      tRate,
      combinedFail,
      effHoldMs,
      inFlight,
      poolUtil
    };
  };

  // Fixed-point relaxation captures both immediate 4x storm & recovery equilibrium deterministically
  for (let iter = 0; iter < 24; iter++) {
    const res = evalLatencyAndFail(p);
    totalAttempts = res.totalReq;
    attemptLatencyMs = res.lat;
    timeoutRate = res.tRate;
    if (Math.abs(res.combinedFail - p) < 1e-7) {
      p = res.combinedFail;
      break;
    }
    p = (iter === 0 && (prevState === null || (prevState.elapsedSec || 0) === 0))
      ? res.combinedFail
      : 0.5 * p + 0.5 * res.combinedFail;
  }

  const finalEval = evalLatencyAndFail(p);
  totalAttempts = finalEval.totalReq;
  attemptLatencyMs = finalEval.lat;
  timeoutRate = finalEval.tRate;
  const inFlight = finalEval.inFlight;
  const poolUtil = finalEval.poolUtil;
  const avgHoldMs = finalEval.effHoldMs;
  const attemptFailProb = Math.min(1, Math.max(0, finalEval.combinedFail));

  // Update delayed exponential backoff buckets cleanly for future ticks
  const scheduledDeferred = admittedRps * finalEval.cappedRetryRatio * deferredShare;
  const nextBuckets = [
    (buckets[1] || 0) + scheduledDeferred * 0.55,
    (buckets[2] || 0) + scheduledDeferred * 0.35,
    scheduledDeferred * 0.1
  ];

  // Overall user request success rate & goodput
  // Requests succeed on at least one attempt with prob (1 - p^(R+1)) capped when retries budgeted
  const effectiveTries =
    policy.retryBudgetPct > 0
      ? 1 + Math.min(policy.maxRetries, policy.retryBudgetPct / Math.max(0.05, attemptFailProb))
      : 1 + policy.maxRetries;
  const perAdmittedSuccessRate = Math.max(0, 1 - Math.pow(attemptFailProb, effectiveTries));
  const rawGoodput = admittedRps * perAdmittedSuccessRate;
  const poolGoodputCap =
    poolUtil > 1.0 ? Math.max(0, effMaxConn / Math.max(0.005, avgHoldMs / 1000)) : admittedRps;
  const physicalGoodputCap = Math.min(
    bottleneckCap * (1 - hardFailRate) * (1 - timeoutRate * 0.85),
    poolGoodputCap
  );
  const goodput = Math.max(0, Math.min(rawGoodput, admittedRps, physicalGoodputCap));
  const overallSuccessRate = userRps > 0 ? goodput / userRps : 0;

  const attemptMultiplier = admittedRps > 0 ? totalAttempts / admittedRps : 0;
  const overallLoadScale = userRps > 0 ? totalAttempts / userRps : 1.0;

  // 4. Duplicate payment charges when timed-out write attempts commit DB-side and retry without Idempotency Key
  const hasWrites = writeRps > 0;
  const retriedFractionOfAttempts =
    totalAttempts > 0 ? Math.max(0, totalAttempts - admittedRps) / totalAttempts : 0;
  const retriedWriteRps =
    hasWrites && admittedRps > 0
      ? (writeRps * (admittedRps / userRps)) * Math.max(0, attemptMultiplier - 1)
      : 0;
  // Timed-out attempts arriving at DB commit ~45% of the time before the caller drops the connection
  const ambiguousTimeoutRate = timeoutRate > 0 ? Math.min(1, timeoutRate * 0.45) : 0;
  const duplicateCharges =
    !policy.idempotencyKey && retriedWriteRps > 0 && ambiguousTimeoutRate > 0 && retriedFractionOfAttempts > 0
      ? Math.round(retriedWriteRps * ambiguousTimeoutRate)
      : 0;

  const nextConsecutivePoolExhausted =
    poolUtil > 1.05 ? consecutivePoolExhaustedSec + stepDt : 0;
  const poolExhaustedPersistent =
    poolUtil > 1.05 && (nextConsecutivePoolExhausted >= 2 || policy.timeoutMs > 500);

  const configErrors = [];
  if (poolExhaustedPersistent) {
    configErrors.push(
      `Server Connection Pool Exhausted (${Math.round(inFlight).toLocaleString()}/${Math.round(effMaxConn).toLocaleString()} concurrent connections active): long request waits saturated active worker sockets.`
    );
  }
  if (duplicateCharges > 0 && (requiresStrongConsistency || hasWrites)) {
    configErrors.push(
      `Duplicate Payment Charges: ${duplicateCharges.toLocaleString()}/s duplicate mutations committed across timed-out attempts.`
    );
  }

  // 5. Update Circuit Breaker state machine for next tick
  let nextCircuitState = circuitState;
  let nextOpenRemaining = circuitOpenRemainingSec;
  let nextConsecutiveHighErr = consecutiveHighErrSec;

  if (policy.circuitBreaker) {
    if (circuitState === 'HALF_OPEN') {
      if (attemptFailProb < 0.3) {
        nextCircuitState = 'CLOSED';
        nextOpenRemaining = 0;
        nextConsecutiveHighErr = 0;
      } else {
        nextCircuitState = 'OPEN';
        nextOpenRemaining = 3;
        nextConsecutiveHighErr = 0;
      }
    } else if (circuitState === 'CLOSED') {
      if (attemptFailProb >= 0.45) {
        nextConsecutiveHighErr += stepDt;
        if (nextConsecutiveHighErr >= 2 || attemptFailProb >= 0.85) {
          nextCircuitState = 'OPEN';
          nextOpenRemaining = 3;
        }
      } else {
        nextConsecutiveHighErr = 0;
      }
    }
  }

  const nextOverloadRatio = Math.max(0, totalAttempts / bottleneckCap - 0.92);

  const callerDeadlineMs = policy.hasExplicitTimeout
    ? Math.min(
        2500,
        Math.max(
          50,
          Math.round(
            policy.timeoutMs *
              (totalAttempts > admittedRps * 1.05 ? 1 + Math.max(0, Math.min(3, policy.maxRetries)) : 1)
          )
        )
      )
    : 2000;

  return {
    active: true,
    attemptMultiplier: Number(attemptMultiplier.toFixed(2)),
    effectiveComputeRpsScale: overallLoadScale,
    effectiveDbRpsScale: overallLoadScale,
    timeoutMs: policy.timeoutMs,
    maxRetries: policy.maxRetries,
    callerDeadlineMs,
    attemptLatencyMs,
    timeoutRate: Number(timeoutRate.toFixed(4)),
    attemptFailProb: Number(attemptFailProb.toFixed(4)),
    successRate: Number(overallSuccessRate.toFixed(4)),
    goodput: Math.round(goodput),
    totalAttemptsRps: Math.round(totalAttempts),
    failedRps: Math.max(0, Math.round(admittedRps - goodput)),
    retryRps: Math.max(0, Math.round(totalAttempts - admittedRps)),
    shedRps: Math.round(shedRps),
    rejectedByBreakerRps: Math.round(rejectedByBreakerRps),
    inFlightConnections: Math.round(inFlight),
    maxConnections: Math.round(effMaxConn),
    connectionPoolLoad: Number(poolUtil.toFixed(4)),
    poolExhausted: poolExhaustedPersistent,
    duplicateCharges,
    circuitBreakerState: circuitState,
    configErrors,
    nextRetryState: {
      lastAttemptFailProb: attemptFailProb,
      lastOverloadRatio: nextOverloadRatio,
      lastAvgHoldMs: avgHoldMs,
      backoffBuckets: nextBuckets,
      circuitState: nextCircuitState,
      circuitOpenRemainingSec: nextOpenRemaining,
      consecutiveHighErrSec: nextConsecutiveHighErr,
      consecutivePoolExhaustedSec: nextConsecutivePoolExhausted,
      duplicateChargesTotal: (retryPrev.duplicateChargesTotal || 0) + duplicateCharges * stepDt
    }
  };
}
