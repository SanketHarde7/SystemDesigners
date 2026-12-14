# System Design Curriculum Plan

This document specifies the two-track curriculum structure so every upcoming chapter and production scenario follows one consistent model.

---

## Core Curriculum Rules

1. **Two Tracks:**
   - **Learn Track:** One chapter per core component. Components unlock sequentially (`SERVER` & `DATABASE` -> `LOAD_BALANCER` -> `CACHE` -> `MESSAGE_QUEUE` -> `WORKER` -> `CDN` -> `SHARD_DB` -> `FIREWALL`) and earlier unlocks remain available monotonically.
   - **Action Track:** All components unlocked from Level 1 on multi-stage real-world production scenarios.
2. **Learn Chapter Structure:**
   - Every Learn chapter contains **3 neutral levels**: `Level 1` (Basic), `Level 2` (Twist), `Level 3` (Trap).
   - Each level defines an **objective line only** (availability, p99 latency, and budget targets) — **no story paragraphs** and **no cause spoilers** in titles, objectives, logs, or metrics.
   - The component palette displays **all unlocked components with no hint**.
   - **No auto-connect** on Learn levels; students wire components manually.
   - **Grading strictly by SLO outcomes** (`availability`, `p99Ms`, `budget`, `maxPower`), never by component checklists — at least **two distinct passing designs** must exist per level.
3. **Tutorials:**
   - Newly unlocked components offer an optional 10-second animated walkthrough (`What is this?` with `Skip` / `Skip All`) using 4 scenes: *Without it*, *With it*, *Where it sits*, *Trade-off*.

---

## Learn Track Chapters

### Chapter 1 — Load Balancer (`LOAD_BALANCER`) · Status: Available
- **Unlock Reward:** `CACHE`
- **Level 1 (Basic):** Compute saturated under growing traffic; load balancer distributes requests across compute replicas.
- **Level 2 (Twist):** Unequal compute sizes; round-robin overloads the smaller instance while capacity-aware routing (Least Connections) or uniform sizing stabilizes load.
- **Level 3 (Trap):** Single load balancer fails during zone outage (`zoneOutage`); multi-instance load balancer or higher-resilience architecture maintains SLOs.

### Chapter 2 — In-Memory Cache (`CACHE`) · Status: Available
- **Unlock Reward:** `MESSAGE_QUEUE`
- **Level 1 (Basic):** Cold DB reads overload primary storage; cache placed on the read path absorbs repeated reads (`Server -> Cache` + `DB` or `Server -> Cache -> DB`), whereas off-path placement yields 0% hit rate.
- **Level 2 (Twist):** Small cache (`workingSetGb` > RAM) suffers heavy key evictions and low hit rate; diagnosed via `cacheEvictionsRps` and hit rate metrics. Solved by sizing up cache memory, scaling out cache nodes, or expanding DB read capacity.
- **Level 3 (Trap):** Hot key expiry triggers a simultaneous DB thundering herd (`cacheStampede`); solved via Staggered Expiry (`JITTER_TTL`), Single-Flight Refill Lock (`SINGLEFLIGHT`), or origin read absorption.

### Chapter 3 — Message Queue (`MESSAGE_QUEUE`) · Status: Planned
- **Unlock Reward:** `WORKER`
- **Level 1 (Basic):** **Write burst drops** — sudden order bursts exceed direct DB write IOPS until buffered asynchronously behind a durable queue.
- **Level 2 (Twist):** **Backlog never drains** — sustained enqueue rate exceeds consumer/DB drain rate; requires scaling consumers or downstream write capacity.
- **Level 3 (Trap):** **Duplicate orders and poison message** — retry storms and unprocessable messages loop repeatedly without idempotency keys and dead-letter handling.

### Chapter 4 — Read Replicas (`DATABASE`) · Status: Planned
- **Unlock Reward:** `CDN`
- **Level 1 (Basic):** **Read-heavy DB** — read volume outgrows a single instance even when write rate is low; read replicas offload read queries.
- **Level 2 (Twist):** **Stale read after write** — replication lag causes recently committed mutations read from async replicas to return stale values unless read-your-writes routes to primary.
- **Level 3 (Trap):** **Failover loses writes** — async replication gap loses committed primary writes during failover without synchronous/quorum replication awareness.

### Chapter 5 — Global Edge CDN (`CDN`) · Status: Planned
- **Unlock Reward:** `SHARD_DB`
- **Level 1 (Basic):** **Far-user latency** — static media served straight from origin creates high tail latency until cached at edge PoPs.
- **Level 2 (Twist):** **Stale version after deploy** — long edge TTLs serve old bundles after releases unless cache-busting asset URLs or scoped invalidation are used.
- **Level 3 (Trap):** **Purge storm on origin** — global wildcard cache purge collapses origin shields simultaneously without Origin Shield / staggered revalidation.

### Chapter 6 — Database Sharding (`SHARD_DB`) · Status: Planned
- **Unlock Reward:** `FIREWALL`
- **Level 1 (Basic):** **Write limit** — mutations exceed a single primary node ceiling and must be partitioned horizontally across shards.
- **Level 2 (Twist):** **Hot shard from bad key** — skewed partition keys route disproportionate load to one shard while sibling shards stay idle.
- **Level 3 (Trap):** **Cross-shard queries** — fan-out scatter-gather reads amplify tail latency and connection pressure when queries lack shard keys.

### Chapter 7 — WAF & Rate Limiter (`FIREWALL`) · Status: Planned
- **Unlock Reward:** Track Complete
- **Level 1 (Basic):** **Bot flood** — automated traffic floods API workers and origin unless filtered at the edge.
- **Level 2 (Twist):** **Shared-IP false blocks** — naive IP-only throttling blocks entire NAT gateways (offices/campuses) instead of keyed user/token buckets.
- **Level 3 (Trap):** **Limiter bottleneck** — synchronous centralized rate-limit state lookup becomes the availability choke point without local token bucket / fail-open fallback.

---

## Action Track Production Scenarios

All components start unlocked. Scenarios progress through multi-stage real-world incidents and traffic ramps:

1. **Launch Day (`scenario-launch-day`)** · *Available* — Small e-commerce storefront growing through 10x scale, flash write burst, and downstream DB slowdown.
2. **URL Shortener** · *Planned* — Extreme read/write asymmetry (100:1), short-key collision avoidance, hot redirect caching, and analytics pipeline.
3. **Real-Time Chat** · *Planned* — Persistent connection fanout, presence state, ordered message partitions, and offline push delivery.
4. **Payments Ledger** · *Planned* — Strict idempotency, double-entry ACID invariants, outbox publishing, and downstream PSP timeout storms.
5. **News Feed** · *Planned* — Fanout-on-write vs fanout-on-read hybrid for celebrity accounts, timeline caching, and feed ranking latency budgets.
6. **Ride-Hailing** · *Planned* — High-frequency geospatial location writes, matching state contention, and surge-load graceful degradation.
7. **Video Streaming** · *Planned* — Chunked CDN edge offload, origin shielding, async transcoding worker queues, and adaptive bitrate metadata.

---

## Scenario JSON Specification

All chapter levels and Action scenarios live as JSON files under `src/constants/scenarios/` and are validated by `validateScenarioDefinition` (`docs/SCENARIO_FORMAT.md`).
