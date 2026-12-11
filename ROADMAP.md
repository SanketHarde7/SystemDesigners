# SystemDesigners Roadmap

Goal: a student diagnoses a live failure, picks a fix, and sees its cost. Not "add a box and pass".

## Rules for the agent
- Do one phase at a time, in order. Do not start the next until the current one passes its "Done when".
- If something fails, find the root cause, fix it, and test again. No special-casing a mission or test to make it pass.
- One simulation engine drives the canvas, live mode and the judge.
- Same seed and same actions must give the same result.
- All 8 existing missions stay solvable and existing tests keep passing.
- Every new rule gets a test. Commit after each phase and report what you could not verify.
- The numbers are teaching models, not benchmarks. Say so in the UI.

## Phase 0: Clean foundation
**Build:** Split simulation.js into small modules (graph, components, queue, storage, metrics) around a pure `step(state, inputs, dt)`. Fix queue peak exceeding buffer capacity. Replace the fake offline leaderboard with an offline message. Stop wire labels hiding behind cards.
**Done when:** Behaviour is unchanged apart from these three fixes, and all tests pass.

## Phase 1: Live mode
**Build:** Run, Pause, Step 1s, speed 1x/5x, Reset. A timeline of RPS, latency, error rate and queue backlog. A traffic spike button. Design changes apply while running.
**Done when:** In Mission 5 a student sees the queue fill during a spike, drop writes if too small, then drain.

## Phase 2: Timeouts and retries
**Build:** Per request flow: timeout, max retries, success rate, goodput (useful completed work). Timed-out work still consumes server and database capacity. Fixes: exponential backoff, jitter, retry budget, circuit breaker, load shedding, idempotency key.
**Done when:** Tests show that (a) with 3 retries and every attempt failing, attempts reach 4x; (b) after a short database slowdown ends, the system can stay overloaded because of retries; (c) the right fix lets it recover; (d) retrying payments without an idempotency key creates duplicate charges.

## Phase 3: Incident missions and "Retry Storm"
**Build:** A mission format driven by data: symptom only (no cause, no hints at start), logs and metrics to inspect, a prediction question before running, limited actions, and a post-mortem comparing prediction, actions and outcome. Hints cost score. First mission: Retry Storm.
**Done when:** Adding servers alone makes it worse or does not help, at least two different valid solutions pass, and each shows its trade-off (circuit breaker and load shedding reject some users).

## Phase 4: Cache stampede
**Build:** Cache entries with TTL and key popularity. Fixes: request coalescing (mutex), stale-while-revalidate, TTL jitter.
**Done when:** Expiry of one hot key spikes database load. Coalescing or stale-while-revalidate fixes it. TTL jitter helps only when many keys expire together. Stale data is visible as a cost.

## Phase 5: Replication lag
**Build:** Primary and read replicas with lag that grows under write load. A visible user who writes, then reads old data. Fixes: read own writes from primary, session stickiness to a caught-up replica, synchronous replication.
**Done when:** Each fix removes the stale read and shows its cost (primary load or write latency).

## Phase 6: Hot partition
**Build:** Shard key choice and a skewed "celebrity" key. Per-shard load view. Fixes: better shard key, key salting, caching the hot key.
**Done when:** Adding shards or consistent hashing alone does not fix a single hot key, and salting spreads writes but makes reads query several shards.

## Phase 7: Split-brain
**Build:** Network partition between database nodes, leader election with majority and terms, fencing tokens.
**Done when:** Without majority election two leaders accept conflicting writes. With it the minority side rejects writes. A stale leader is blocked by its fencing token.

## Later
Design case studies (URL shortener, chat, ride hailing), then an AI reviewer. Do not ship a shared AI key in frontend code.
