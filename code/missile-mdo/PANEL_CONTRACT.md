# Panel data contract (host → client)

The host plugin exposes `GET /api/missile-mdo/state` on the DSH web server. The client
view polls it and renders the nine-module orchestration panel. This file is the single
source of truth for both halves; do not change one side without the other.

Response (JSON, always HTTP 200 with `ok` flag):

```jsonc
{
  "ok": true,
  "rev": 17,                       // monotonic integer, increments on every state change
  "updatedAt": "2026-12-07T10:00:00.000Z",
  "available": true,               // false only before first evaluation
  "arch": {
    "title": "OpenMDAO multidisciplinary workflow orchestration",
    "subtitle": "Multidisciplinary workflow in DeepSeek Harness",
    "tagline": "Design · Couple · Optimize · Converge"
  },
  "modules": [                     // exactly 9, ascending stage
    {
      "id": "design",              // design|structure|geometry|mesh|aero|propulsion|trajectory|gnc|optimization
      "stage": 1,
      "name": "Design problem",
      "role": "Parameters, constraints, initial values",
      "tools": ["Gaphor (SysML)"],
      "status": "ready",           // ready|running|completed|failed
      "level": "L0",               // L0|L1|L2
      "publishes": "x, h, α",       // short text shown on the outgoing relation
      "cost": "offline · once",
      "protected": false,
      "runs": 3,
      "ms": 2.4,
      "note": ""                   // optional one-line detail
    }
  ],
  "relations": [                   // 9 flow relations + 2 residual loops
    { "id": "r1", "from": "design", "to": "structure",
      "label": "x, h, α", "detail": "layout spec",
      "kind": "flow" }             // flow | loop
  ],
  "controller": {
    "name": "Dynamic orchestration controller",
    "subtitle": "Orchestrate · Schedule · Monitor · Adapt",
    "phases": [                    // exactly 4, in order
      { "id": "orchestration", "title": "1. Orchestration", "state": "Ready",
        "actions": [
          { "title": "Initialization", "detail": "Assign input ports", "done": true },
          { "title": "Coupled relation", "detail": "Update with residual exchange", "done": false }
        ] },
      { "id": "scheduling", "title": "2. Scheduling", "state": "Ready", "actions": [ ... ] },
      { "id": "monitoring", "title": "3. Monitoring", "state": "Running", "actions": [ ... ] },
      { "id": "adaptation", "title": "4. Adaptation", "state": "Running", "actions": [ ... ] }
    ],
    "statusLegend": [ { "key": "ready", "label": "Ready" },
                      { "key": "running", "label": "Running" },
                      { "key": "completed", "label": "Completed" } ],
    "decision": { "action": "continue",  // continue|patch|escalate|terminate
                  "pd": 0.42, "pz": 0.18, "thetaE": 0.55, "thetaP": 0.35,
                  "reason": "pz < θp and pd < θe" },
    "iteration": 12,
    "patches": 2,
    "budgetRemaining": 3120,
    "budgetTotal": 5000
  },
  "constraints": [                 // exactly 6
    { "id": "C1", "name": "Bending frequency", "pair": "structure–control",
      "value": 46.6, "unit": "Hz", "limit": "f1 ≥ 4 ωc",
      "g": -0.4, "margin": 0.4, "phiD": 0.27, "phiZ": 0.11,
      "weight": 1.0, "binding": true }
  ],
  "campaign": {
    "running": false,
    "arm": "C",                    // A|B|C|D|E|F
    "armName": "dual-state controller",
    "iteration": 12,
    "total": 40,
    "history": [ { "i": 1, "pd": 0.3, "pz": 0.2, "action": "patch", "J": 104.2, "miss": 0.31, "budget": 4800 } ],
    "result": null                 // or { "passRate": 0.79, "medianMiss": 0.22, "l2Calls": 6, "reconfig": 3, "invalid": 1, "budget": 4210 }
  },
  "audit": {
    "records": 12,
    "path": "…/mdo-audit.jsonl",
    "lastWrite": "2026-…",
    "history": [                   // newest last, at most 30 entries
      { "seq": 4, "at": "2026-12-07T10:09:09.420Z", "iteration": 10, "arm": "C",
        "pd": 1.0, "pz": 0.5, "action": "patch", "reason": "pz 0.500 ≥ θp 0.45",
        "patch": { "production": "replace-model", "units": ["aero"],
                   "stigma": "L2", "cost": 406, "constraint": "C4" },
        "verification": ["…"], "completed": true }
    ]
  },
  "error": null                    // string when the host reports a failure
}
```

The snapshot also carries a `processes` member — the tool processes the orchestration
has open right now and the decisions that kept or closed them. The panel may show it or
ignore it; it is documented here because `mdo_processes` returns the same object:

```jsonc
{
  "processes": {
    "policy": {
      "rule": "close with the job; keep warm only while a later unit of the same plan needs the tool",
      "residentEnabled": true,
      "residentTools": ["MATLAB"],
      "oneShotTools": ["Gaphor", "FreeCAD", "Gmsh", "SU2", "JSBSim", "OpenMDAO"],
      "idleTtlS": 120,
      "maxWarm": 1
    },
    "sessions": [                  // warm sessions that are alive right now
      { "runtime": "matlab", "pid": 12345, "alive": true, "version": "25.1.0.2943329 (R2025a)",
        "startedAt": "2026-12-08T09:26:10.123Z", "jobs": 2, "idleS": 3, "rssMb": 958 }
    ],
    "live": [                      // every tracked tool process, session or one-shot
      { "pid": 12345, "engine": "matlab", "tool": "MATLAB", "label": "resident MATLAB",
        "mode": "resident", "alive": true, "rssMb": 958, "ageS": 41, "idleS": 3, "jobs": 2 }
    ],
    "totals": { "live": 1, "rssMb": 958 },
    "counters": { "runs": 7, "warmStarted": 1, "warmReused": 2, "closed": 1,
                  "swept": 0, "fallbacks": 0, "cached": 3 },
    "decisions": [                 // newest last, at most 10, oldest dropped
      { "at": "2026-12-08T09:26:11.420Z", "unit": "structure", "runtime": "matlab",
        "action": "keep",            // start | keep | close | fallback
        "pid": 12345, "rssMb": 958,
        "reason": "propulsion, gnc still need MATLAB in this plan" }
    ]
  }
}
```

Rules for the client half:

- Poll `fetch('/api/missile-mdo/state')` every 1500 ms; tolerate fetch failure and keep
  the previous snapshot, showing a muted "disconnected" note.
- Never throw from render for a missing field: every field above is optional except
  `ok`, `modules`, `controller.phases`.
- All visible text must come from the locale dictionaries (`locale/en.json`,
  `locale/zh.json`, namespace `missile-mdo`); fall back to the English key text.
- Use only `--dsw-alias-*` theme tokens for color; no hard-coded palette except the
  status accents, which use the same tokens.
