# Scenario & Incident JSON Format

Add new scenarios or incidents simply by placing a `.json` file inside [`src/constants/scenarios/`](../src/constants/scenarios/). Every file in that folder is auto-discovered by [`src/constants/scenarios/index.js`](../src/constants/scenarios/index.js), validated at startup by `validateScenarioDefinition`, and normalized via `normalizeScenarioDefinition` in [`src/engine/scenarios.js`](../src/engine/scenarios.js). No React or engine code edits are needed.

---

## Modes

1. **`SANDBOX_SCENARIO`** (Build From Scratch track)
   - Starts minimally with `User -> App Server (Tier 1) -> Primary DB (Tier 1)`.
   - Evaluates chronologically across multi-stage traffic growth and fault `events` strictly by outcome SLOs (`availability`, `p99Ms`, `budget`, zero dropped writes).
2. **`INCIDENT`** (Production Incident track)
   - Investigates a live failure schedule (`faultSchedule`) using the shared engine-generated **Logs** and **Metrics** panels, plus a prediction gate and 4-keyframe replay.
   - Starts with `initialNodes` and `initialConnections` (or defaults to `Load Balancer -> App Server -> Primary DB` if omitted).

---

## Shared Schema Fields

| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `id` | `string` | Yes | Unique scenario identifier (e.g. `"scenario-launch-day"`). |
| `mode` | `"SANDBOX_SCENARIO" \| "INCIDENT"` | No (default `"SANDBOX_SCENARIO"`) | Selects track routing and grading mode. |
| `name` | `string` | Yes | Display name in the scenario dropdown (alias `title`). |
| `concept` | `string` | Recommended | Short pill/subtitle label. |
| `industryContext` | `string` | Yes (`SANDBOX_SCENARIO`) | Short production backstory (for `INCIDENT`, `symptomOnly` or `objective` may be used). |
| `budget` | `number > 0` | Yes | Maximum allowed architecture cost (`$`). |
| `maxPower` | `number > 0` | No (default `420`) | Maximum allowed infrastructure power (`MW`). |
| `hintCost` | `number >= 0` | No (default `1`) | Star deduction per revealed hint. |
| `requiresStrongConsistency` | `boolean` | No (default `true`) | Flags unsafe write-back caching or eventual consistency. |
| `allowedComponents` | `string[]` | Yes | Valid keys from `WEAPON_REGISTRY`: `SERVER`, `LAMBDA`, `REVERSE_PROXY`, `LOAD_BALANCER`, `API_GATEWAY`, `CDN`, `FIREWALL`, `CACHE`, `SEARCH_ENGINE`, `MESSAGE_QUEUE`, `WORKER`, `DATABASE`, `SHARD_DB`, `OBJECT_STORAGE`. |
| `starterRetryConfig` | `object` | No | Starter `{ timeoutMs, maxRetries, backoffMode }` on compute nodes (`EXPONENTIAL`, `EXPONENTIAL_JITTER`, or `NONE`). |
| `hints` | `string[]` | No | Optional non-spoiler investigation nudges (alias `progressiveHints`). |

---

## `SANDBOX_SCENARIO` Fields

```json
{
  "id": "scenario-my-shop",
  "mode": "SANDBOX_SCENARIO",
  "name": "Flash Sale Traffic Spike",
  "industryContext": "Retail API scaling from steady traffic to flash checkout load.",
  "slos": { "availability": 0.98, "p99Ms": 360 },
  "budget": 3800,
  "allowedComponents": ["LOAD_BALANCER", "REVERSE_PROXY", "SERVER", "CACHE", "MESSAGE_QUEUE", "WORKER", "DATABASE", "SHARD_DB"],
  "stages": [
    {
      "stage": 1,
      "label": "Stage 1: Steady Launch",
      "rps": 500,
      "durationSec": 6,
      "trafficProfile": { "read": 0.75, "write": 0.25, "static": 0, "bot": 0 },
      "events": []
    },
    {
      "stage": 2,
      "label": "Stage 2: DB Slowdown",
      "rps": 2200,
      "durationSec": 10,
      "trafficProfile": { "read": 0.65, "write": 0.35, "static": 0, "bot": 0 },
      "events": [
        { "offsetSec": 2, "durationSec": 4, "dbSlowdownMs": 310, "dbFailRate": 0.1 }
      ]
    }
  ],
  "hints": ["Check saturation by node across stages."]
}
```

### Optional Curriculum & Outage Fields (`SANDBOX_SCENARIO`)
- `track`: `"LEARN" | "ACTION" | "BUILD_FROM_SCRATCH"`
- `chapter`, `chapterOrder`, `levelInChapter`, `levelKind` (`"basic" | "twist" | "trap"`): organizes Learn Track chapters.
- `story` & `objective`: single-line context and goal shown on the HUD.
- `noAutoConnect` (`boolean`): disables one-click Auto-Wire so students wire topologies manually.
- `unlockReward` (`string`): component key unlocked upon passing the level.
- `initialNodes` & `initialConnections`: optional explicit starter topology (groups expand automatically on load).
- Stage `events[]` may include `{ "offsetSec": number, "durationSec": number, "zoneOutage": true, "zoneOutageTypes"?: string[] }` to inject a deterministic single-node zone outage.

---

## `INCIDENT` Fields

Required when `"mode": "INCIDENT"`:
- `targetRps` (`number > 0`) and `trafficProfile` (read/write/static/bot summing to `~1.0`)
- `symptomTitle` & `symptomOnly`: brief alert title and symptom summary shown upfront
- `faultSchedule`: non-empty array of `{ "startSec": number, "endSec": number, "dbSlowdownMs"?: number, "dbFailRate"?: number }`
- `predictionQuestion`: `{ "prompt": string, "options": string[], "correctIndex": number, "shortOptions"?: string[], "shortExplanation"?: string, "explanation"?: string }`
- `initialNodes` & `initialConnections`: optional explicit starter canvas nodes/wires (each node `type` must exist in `WEAPON_REGISTRY`)

---

## Validation

Run `npm test` to validate every JSON file in `src/constants/scenarios/` automatically via `validateScenarioDefinition`. Invalid schemas throw clear diagnostic error messages naming the invalid field.
