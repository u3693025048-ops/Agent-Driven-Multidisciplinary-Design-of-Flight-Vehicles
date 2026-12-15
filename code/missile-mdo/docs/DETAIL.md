# Missile MDO orchestration

Nine disciplinary capability plugins and one resident dynamic orchestration
controller for the multidisciplinary design of guided missiles, running inside
DeepSeek Harness.

The bundle turns the two design panels of the manuscript into a working
capability: the nine-stage open-source toolchain (Gaphor → FreeCAD + OpenSeesPy +
MATLAB → FreeCAD → Gmsh → SU2 → MATLAB → MATLAB + JSBSim → OpenModelica →
OpenMDAO) becomes nine registered capability units on a shared state bus, and the
dynamic orchestration controller of Section 3.3 becomes the only component that
decides.

## What it does

**Capability units.** Each of the nine units declares named input and output
ports, a cost class, a validity range, the fidelity level at which it is normally
invoked, the skill that authorises its use and a digest of its implementation.
Registration validates the declaration, so an invalid unit cannot enter the
topology silently. The optimisation driver is marked protected: no patch may name
it.

**Two states.** After every evaluation the controller observes a *design state*
`d = (x, g, m, J)` describing the candidate, and a *process state*
`z = (Br, σ, ρ, ν, τ)` describing the run: remaining budget, current fidelity
level, convergence indicator, count of stalled evaluations and time since the
last reconfiguration. The process components are produced by the runtime, so they
survive a failed analysis.

**Coupling map.** Each of the six binding constraints carries one design-space
indicator `φd` (how close the constraint is to violation) and one process-space
indicator `φz` (how likely the current process is to resolve it). Both are
normalised to [0, 1]. Two pressures `pd = maxₖ wₖ φdₖ` and
`pz = maxₖ wₖ φzₖ` are compared against the escalation threshold θe and the patch
threshold θp.

**Three-way criterion.** `escalate` when `pd ≥ θe` and `pz < θp`, `patch` when
`pz ≥ θp`, `continue` otherwise — with hysteresis after each patch and a patch
budget that degrades the criterion to escalate-or-continue so the campaign
terminates.

**Minimal patches.** A patch is `π = (Vπ, Eπ⁺, Eπ⁻, σπ)`, limited to three units,
priced as switching + migration + recomputation, and rejected when it names the
protected driver. Five productions are registered: `insert-check`,
`replace-model`, `resequence`, `split-sample`, `escalate-local`.

**Audit before execution.** The decision record is written to
`mdo-audit.jsonl` *before* the patch executes, so a run killed between decision
and execution still leaves the decision that led to the failure. An independent
verification routine checks every unit named in the record against its declared
validity range; it can flag but cannot veto.

**Six orchestration arms.** `mdo_campaign` reproduces the equal-budget comparison
of Section 4.2.3: A fixed workflow, B static fidelity, C the dual-state
controller, D a single scalar indicator, E a rule engine, F full regeneration.

## The panel

The bundle registers a Conversation View named **MDO orchestration**. It shows the
nine module cards in stage order with status, fidelity level and a live metric,
the nine coupling relations and the two residual loops, the four controller phases
(orchestration, scheduling, monitoring, adaptation) with their six control
actions, the orchestration status legend, and the six constraint rows with `g`,
`φd` and `φz`. The view polls the Host half and needs no configuration.

## Tools

| Tool | Purpose |
| --- | --- |
| `mdo_registry` | list the nine units, their ports, cost class, validity range and level |
| `mdo_evaluate` | run the complete chain for one design point and one condition |
| `mdo_state` | read `d`, `z`, the coupling map, `pd`/`pz` and the decision |
| `mdo_patch` | list the admissible productions or apply one |
| `mdo_campaign` | run an orchestrated campaign for one arm and report the metrics |
| `mdo_campaign_online` | run the campaign on the executable workflow graph, patching the topology |
| `mdo_engines` | probe the real tools, run one unit or the whole offline chain, and show what is open |
| `mdo_processes` | show the open tool processes with their memory and idle time, or close them |
| `mdo_optimize` | take one SLSQP step through the stage-9 algorithm plugin |
| `mdo_audit` | read the append-only decision log |
| `mdo_panel` | show what the panel currently displays |
| `mdo_grammar` | show the three-level skill grammar |

## Real solvers

The bundle carries an engine layer (`lib/engines/`, `solvers/`) that runs the
actual engineering tools instead of the low-order models. Each unit has one
driver script; the job carries the design vector and the flight condition, the
script writes `result.json`, and the bridge caches the result by the digest of its
inputs — a solver call is what the controller prices at 400 L1-equivalents, so
paying twice for the same case would be the mistake the offline chain exists to
avoid.

| Unit | Tool | Driver | Status on this machine |
| --- | --- | --- | --- |
| design | Gaphor 3.3.2 model | `design_gaphor.py` | works — publishes the requirement tree and the six constraint criteria |
| geometry | FreeCAD 26.3.0 | `geometry_freecad.py` | works — volume, wetted area, volume centroid, STEP export |
| structure | MATLAB R2025a | `structure_beam.m` | works — station model, Rayleigh quotient, mass properties |
| mesh | Gmsh 4.15.2 | `mesh_gmsh.py` (solid) / `mesh_fluid.py` (fluid) | works — solid: 1 726 nodes / 5 201 tetrahedra; fluid domain: 178 306 nodes / 1 074 699 tetrahedra with `wall` and `farfield` markers, 11.9 s |
| aero | SU2 8.6.0 | `aero_su2.py` | works — 199 iterations in 16.5 s, CL 0.810, CD 0.660, CMz 0.0082, residual −3.97 |
| propulsion | MATLAB R2025a | `propulsion_ballistics.m` | works — chamber pressure 4.37 MPa, 36.7 kN, 2.51 s burn |
| gnc | MATLAB R2025a | `gnc_loops.m` | works — margins, trim, describing function |
| trajectory | JSBSim 1.3.3 | `trajectory_jsbsim.py` | works — the AIM-7 FDM flies the engagement |
| optimization | OpenMDAO 3.x | `opt_openmdao.py` | works — SLSQP step through ScipyOptimizeDriver |

`mdo_engines` probes the table and runs any unit or the whole chain; `chain: true`
runs the nine units in stage order and prints the real chain beside the calibrated
one with the percentage drift, so a reviewer can see the discrepancy instead of
being told it is small.

Because a real chain costs minutes, the campaign's inner loop keeps using the
calibrated models: this is the two-rhythm architecture of the manuscript, not a
shortcut. The real engines are the offline calibration chain and the L2 call.

## Tool processes: open for the unit, closed with it

A discipline that opens MATLAB must not leave it running when the discipline is over, and
must not pay for it three times either. `lib/engines/lifecycle.js` states the policy,
`lib/engines/supervisor.js` applies it, `lib/engines/matlab_session.js` drives the warm
session and `lib/engines/processes.js` is the part that actually closes Windows processes.

- **One-shot by default.** Every unit runs in a fresh process that exits with the job.
  After the job, `runner.js` compares the images the tool can leave behind (`MATLAB.exe`
  behind the `matlab.exe` launcher, `SU2_CFD.exe` behind the aerodynamic driver) against a
  baseline taken before the run, and kills any survivor. A timeout kills the whole tree
  with `taskkill /T /F`, so a launcher that dies cannot orphan a gigabyte of MATLAB.
- **Kept warm only while a later unit of the same plan needs it.** The supervisor is told
  which units are still to run (`remaining`). MATLAB backs three units, so `structure`
  starts a resident session that `propulsion` and `gnc` reuse, and the session is closed
  when no later unit of the plan needs MATLAB. A single `mdo_engines unit=structure` call
  has nothing after it, so it never starts a session.
- **Bounds on being kept.** At most one warm session; an idle TTL of 120 s enforced by a
  reaper in the Host; and the resident host also exits by itself after 180 s without a
  request, so a Host crash cannot leave MATLAB running. The plugin's dispose hook releases
  everything and the process exit hook kills whatever is still tracked.
- **Nothing is started for a cache hit.** A cached job runs no tool; the supervisor
  consults the cache before it considers a session, so a warm MATLAB is never opened for a
  unit that will not execute.

Measured with the real tools (`_lifecycle_test.mjs` and a fresh `mdo_engines chain`):

| Situation | Without the policy | With the policy |
| --- | --- | --- |
| one unit, nothing scheduled after it | 15.1 s, process exits | 15.1 s, process exits, no survivor |
| structure → propulsion → gnc | three cold starts, ~15 s each, the ~950 MB session held three times over | one start: 13.7 s + 195 ms + 205 ms, ~950 MB while warm, closed at the end |

The warm session is driven through a file queue by `solvers/matlab_host.m`, and the unit
function is called exactly as the one-shot path calls it. The lifecycle test compares the
two answers and they agree to the last digit (`f1` 46.6328 Hz, thrust 36661.3 N, `gm`
5.260 dB). `mdo_processes` lists what is open with its memory and idle time,
`mdo_engines` prints the same table beside the probe, and the panel document carries it as
`processes`.

The lifecycle is configurable from the bundle configuration, all optional:

```yaml
engines:
  lifecycle:
    resident: true              # keep a tool warm when a later unit needs it
    idleTtlMs: 120000           # close a warm session idle for this long
    maxWarm: 1                  # at most one warm session
    matlabIdleTimeoutMs: 180000 # the host's own self-expiry (backstop)
    matlabReadyTimeoutMs: 180000
```

Three scripts beside the bundle check it: `_lifecycle_test.mjs` (one-shot close, warm
reuse, idle TTL, tree kill), `_plugin_tools_test.mjs` (the tools against a stub context)
and `_chain_tool_test.mjs` (the whole chain, `--fresh` to recompute).

## Where OpenMDAO sits: algorithm plugin, not graph owner

Stage 9 is an **optimisation-algorithm plugin**, not a second workflow engine. Its
interface is deliberately narrow: the caller hands it the incumbent `x0`, the
variable box `[xl, xu]`, the objective and constraint values `(f0, g0)` and their
gradients `(∇f, ∇g)` assembled by the caller's finite differences through the
chain; the plugin returns the SQP step `Δx`. `mdo_optimize` is the tool that
drives that loop, and it reports the price of the step: `9 chain evaluations +
1 solver call`.

This is a deliberate boundary, for four reasons.

1. **One owner of the topology.** The controller's topology descriptor is the only
   place a workflow is declared. If OpenMDAO also built a `Group`, a patch would
   have to be applied twice, in two representations that can drift apart, and the
   audit record would describe a graph that is not the graph that ran.
2. **A patch must not destroy the warm start.** `Problem.setup()` reallocates and
   discards the previous solution. A unit whose whole interface is "give me a
   linearisation, take back a step" keeps the campaign's state in the controller,
   where the runtime can preserve and replay it.
3. **Cost has to be chargeable.** A decision is only comparable to another if it
   has a price in the same unit. The plugin's price is one solver call; a
   graph-owning OpenMDAO would fold the cost of the derivatives into an opaque
   setup.
4. **The disciplines are external processes.** OpenMDAO's advantage — passing
   variables inside one address space and assembling adjoints across them — buys
   little when geometry is a `freecadcmd` run and flow is an `SU2_CFD` process. The
   gradients have to cross a process boundary either way.

What is lost: analytic and adjoint totals across coupled disciplines. When that
matters — a cheap in-process coupled analysis where the finite-difference cost is
unacceptable — OpenMDAO should hold the coupled `Group` *inside* this one unit,
still behind the same ports, still protected. The unit's interface does not change.

Consequently the stage-9 unit is marked `protected`: a patch that names it is
rejected and converted into an escalation, because any reconfiguration reaching
the driver would invalidate the warm start it depends on.

## Models and calibration

The low-order disciplinary models are calibrated once, at activation, so that the
baseline design point reproduces the measured artefacts already present in the
project: total mass 231.34 kg, centre of mass 2.284 m, `Iyy` 207.0 kg·m², first
bending frequency 46.63 Hz, static margin 4.41 %, trim deflection 0.876°, rate-loop
gain margin and phase margin of the measured control model, and a terminal miss of
a few tenths of a metre at the nominal engagement. The aerodynamic increments come
from the SU2 coefficient table produced by the offline chain; the table's declared
Mach and incidence range is enforced, and a request outside it is flagged rather
than extrapolated. The scale factors are not re-fitted per evaluation.

The trajectory unit integrates a planar skid-to-turn engagement: a certified
first-order rate loop, the actuator dead band and second-order lag of the
manuscript's Eq. (10), a first bending mode coupled through the sensor path, and
proportional navigation. Fidelity L0 removes the actuator and the structural mode,
L1 adds the actuator chain, L2 adds the flexible mode and halves the integration
step.

## Limitations

- A real solver call runs the installed binary, so a call costs what the tool
  costs (16 s for a 200-iteration SU2 case, 18 s for a MATLAB start-up). The
  campaign's inner loop therefore uses the calibrated models; the real engines
  are the offline chain and the L2 call. This is the two-rhythm split, not a
  shortcut.
- The mesh unit has two modes. `solid` meshes the airframe as a volume; `fluid`
  builds the fluid domain and writes `fluid.su2` with the `wall` and `farfield`
  markers, which is what a table rebuild consumes. `mdo_engines unit=mesh
  mode=fluid chain=true` hands that mesh to the aero step, so the geometry →
  mesh → flow path is mechanically closed.
- The *solution* on a freshly built fluid mesh is not yet certified: at 300
  iterations the new mesh reports CD 16.8 against 0.66 on the calibrated project
  mesh, with residual −2.9 and a negative lift at +2° incidence. The config path
  is sound (the same script returns 0.66 on the project mesh), so the open item is
  convergence and mesh sizing, not plumbing. A table built from this mesh must not
  be installed until that study passes, which is why the geometry band is flagged
  rather than silently recomputed.
- The coefficient table declares a Mach and incidence validity range and, since
  this revision, a geometry band (fin area ±15 %, nose length ±10 %, fin station
  ±3 %). Outside that band the aero unit flags the request and the process
  indicator rises, which is what the controller reacts to.
- The search is a compact projected finite-difference step, not a full SQP
  implementation; `mdo_optimize` is the authoritative plugin call with a trust
  region, and the campaign's inner loop is a fast in-process equivalent.
- The campaign metrics are the ones this implementation measures. They are not
  the numbers reported in the manuscript and should not be presented as a
  reproduction of its experimental tables.

## Configuration

The row accepts `arm`, `budget`, `thetaE`, `thetaP`, `patchBudget`, `hysteresis`,
`maxPatchSize`, `template` and `auditPath`. Change them in the `missile-mdo` row
of `cordis.patch.yml`; the user's patch layer survives upgrades.
