# ArchArsenal (SystemDesigners)

An interactive **System Design simulator, live failure-diagnosis lab, and curriculum workspace** where learners build distributed architectures on an infinite canvas, inspect realistic engine-driven logs and metrics, diagnose bottlenecks, and test designs against multi-stage traffic and faults.

> **Disclaimer:** Simulation metrics represent an educational **teaching model (not a benchmark)** designed to make distributed-systems trade-offs observable and interactive.

---

## How We Built This

### 1. Deterministic Simulation & Observability Engine (`src/engine/`)
- **Directed Traffic Routing (`graph.js`, `simulation.js`)**: Requests start at the **Users** ingress (`__USERS__`) and follow the wires you draw. Misplaced or un-wired components are never blocked with spoiler error popups—instead, traffic routing produces real symptoms (e.g., an off-path cache sees 0% hit rate; synchronous reads without a direct/cache path fail cleanly).
- **Realistic Component & Failure Models (`components.js`, `storage.js`, `queue.js`, `retries.js`, `metrics.js`)**:
  - **Storage**: Primary SQL writes stay capped at a single primary's ceiling while read replicas scale read throughput; `SHARD_DB` scales writes across shards.
  - **Caching**: Hit rate responds dynamically to cache memory vs. `workingSetGb`, with eviction rate metrics and cache stampede behavior (`SINGLEFLIGHT`, `JITTER_TTL`).
  - **Queues**: Buffers traffic bursts up to buffer capacity and drains proportionally to downstream database remaining write headroom; sustained overload fills and drops writes.
  - **Timeouts, Retries & Protection**: Tracks active server connection pools (`in-flight = RPS × latency`), timeout/retry amplification storms, exponential backoff + jitter, retry budgets, circuit breakers (`OPEN` / `HALF_OPEN` / `CLOSED`), and load shedding.
- **Unified Observability (`observability.js`)**: Engine state emits timestamped structured logs (`createEngineLogSource`) and per-node time-series metrics (`errorRate`, saturation, `p50`/`p95`/`p99` latency, queue depth, cache evictions) without spoiling the fix in log text.
- **Live Session, Replay & Judging (`liveSession.js`, `replayRecorder.js`, `judge.js`)**: Supports live Play/Pause/1s Step/1x-5x speed, traffic bursts, DB slowdowns, bounded per-second replay scrubbing with event markers, and outcome-based grading strictly against SLO targets (cost, power, availability, p99 latency, and zero dropped writes).

### 2. Three-Layer Workspace UI & Motion (`src/components/`, `src/styles/`)
- **Layer 1 (Always Visible)**: Minimal top bar (`Header.jsx`) with scenario switcher, cost/power budget, single service-goal status chip, `Test Design`, and `More` menu; slim collapsible 5-category left palette (`ComponentPaletteRail.jsx`); infinite pan/zoom whiteboard (`CanvasGrid.jsx`) with center-lit dot grid, semantic card zoom (`TurretNode.jsx`), and collapsed `BottomDock.jsx`.
- **Layer 2 (On Selection)**: Contextual right-side inspector (`SelectionSidePanel.jsx`) unifying Overview, Behavior, Metrics, and Logs alongside a floating quick-action toolbar, selection-first wire removal, and an interruptible **Undo** stack (`Ctrl/Cmd+Z` + `"Card removed. Undo"` toast).
- **Layer 3 (On Demand)**: Expandable bottom dock for live telemetry charts (`LiveTimelineBar.jsx`), filterable logs (`LogsPanel.jsx`), and second-by-second replay (`ReplayScrubberBar.jsx`).
- **Accessibility & Performance**: Plain-word paired terminology (`uiStrings.js`), keyboard `focus-visible` navigation, single `<canvas>` particle layer (`TrafficCanvasOverlay`), shared presence/motion presets (`motion.js`, `Presence.jsx`) honoring `Full / Calm / Off` animation modes and `prefers-reduced-motion`, plus deep charcoal tokens (`src/styles/tokens.css`).

### 3. Tech Stack & Optional Persistence Backend
- **Frontend**: React 18, Vite 5, Tailwind CSS 3, Lucide icons, custom SVG + HTML5 Canvas 2D rendering.
- **Backend (`server/index.js`)**: Lightweight Express + CORS server persisting leaderboard best-star records and custom missions to `server/db.json` (configured via `VITE_API_URL`, default `http://localhost:5000`).
- **Automated Testing**: Vitest (`npm test`) covering engine topology/queue/retry/observability rules, scenario schema validation, naming clarity, surface tokens, and animations (`23` test files, `138` tests).

---

## Current Project Level

| Area | Current Status | Details |
| :--- | :--- | :--- |
| **Learn Track** | **2 Chapters Live** | **Chapter 1: Load Balancer** (3 levels: Basic, Twist, Trap with Least-Conn vs. Round-Robin & zone outage) and **Chapter 2: In-Memory Cache** (3 levels: read-path routing, working-set RAM sizing/evictions, and stampede mitigation). |
| **Interactive Tutorials** | **Live** | Scene-based **"What is this?"** walkthroughs (`Without it`, `With it`, `Where it sits`, `Trade-off`) with play/pause/step/skip controls (`ComponentTutorialModal.jsx`). |
| **Action Track (Build From Scratch)** | **1 Scenario Live** | **Launch Day** (`src/constants/scenarios/launch_day.json`) progressing across steady baseline, 10x traffic ramp, flash write burst, and downstream DB slowdown. |
| **Guided Labs & Incident Mode** | **9 Labs Live** | Missions 1–8 covering vertical/horizontal scaling, caching, async buffering, replicas, and edge defense-in-depth, plus **Incident 1: Production Retry Storm** (`id: 9`) featuring connection pool slots, overflow DB tank, breaker switch, and prediction gate. |
| **Data-Driven Authoring** | **Live** | Add new scenarios or incidents solely via JSON files in `src/constants/scenarios/` validated by `docs/SCENARIO_FORMAT.md`. |
| **Extras** | **Live** | Architecture code/IaC preview export (`IaCExportModal.jsx`), Traffic & Scale Estimator, Concept Codex, Custom Scenario creator, and Leaderboard integration. |

---

## Future Plans (`ROADMAP.md` & `docs/CURRICULUM.md`)

- **Remaining Learn Track Chapters (Chapters 3–7)**:
  - **Message Queue**: Write burst drops, non-draining backlogs, duplicate orders & poison messages.
  - **Read Replicas**: Read-heavy DB scaling, stale read-after-write consistency, async failover write loss.
  - **Global Edge CDN**: Geo tail latency, stale deploy caching, origin purge storms.
  - **Database Sharding**: Single-primary write ceiling, hot celebrity partition keys, scatter-gather cross-shard queries.
  - **WAF & Rate Limiter**: Bot floods, shared-IP NAT false blocks, centralized limiter bottlenecks.
- **Additional Action Track Scenarios**: URL Shortener, Real-Time Chat, Payments Ledger, News Feed, Ride-Hailing, and Video Streaming.
- **Engine Roadmap Phases (`ROADMAP.md`)**:
  - **Phase 5**: Explicit replication lag stale-read simulation & read-your-own-writes routing.
  - **Phase 6**: Per-shard load visualization & key salting trade-offs.
  - **Phase 7**: Network partitions, split-brain quorum leader election, and fencing tokens.
  - **AI Architecture Reviewer**: Automated design review assistant (with user-supplied API configuration, never bundled client secrets).

---

## Local Setup & Commands

```bash
# 1. Install frontend dependencies and start Vite dev server (http://localhost:3000)
npm install
npm run dev

# 2. (Optional) Start Express backend for leaderboard & saved custom missions (http://localhost:5000)
cd server
npm install
npm start

# 3. Run test suite and production build
npm test
npm run build
```

Configure `VITE_API_URL` in `.env` (see `.env.example`) if running the API server on a different host/port.

---

## Maintainer Status & Open Collaboration

For now, I am pausing active work on this project because I am currently lacking confidence in it and am unable to clearly see the full vision ahead. Because of that, we are officially stopping work on it for the moment — **however, I plan to come back to this project in the future and 100% complete it.**

Until then:
- **Fork & Build Freely:** Any developer who wants to pull this repository, explore the codebase, or continue developing it is 100% welcome to do so.
- **Collaborate & Contribute:** If you want to update features, add new curriculum chapters/scenarios from `docs/CURRICULUM.md`, or collaborate on pushing this forward together, feel free to open a **Pull Request** — I will gladly review and consider it!
