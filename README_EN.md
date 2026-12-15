# SCI2 release: typed repair table and design-gate contract

Code, models, data and raw logs for the manuscript *A Typed Repair Table and Design-Gate
Contract for Agent-Driven Multidisciplinary Design of Flight Vehicles*. Release v1.3.1, 15 December 2026.

## What is in this release

| Path | Contents |
|---|---|
| `code/missile-mdo/` | DeepSeek Harness bundle: nine disciplinary capability units, the two-state orchestration controller, `mdo_*` tools and the panel. |
| `code/exp/` | Experiment drivers E1-E19, the decision-level library/gate simulation, the growth and layer ablations, and the figure scripts. |
| `code/exp/battery/` | Four-arm FMU battery (Section 4.2.3): harness, 128 raw run records for eight runs per cell, the as-run group files; `cross_model/` holds the aligned three-model set (144 records at temperature 0.6); `growth/` holds the empty-store and matched-static runs; `shadow/` holds the gate counterfactual. |
| `code/exp/reflection_baseline/` | Reflexion-style prompt-memory baseline (Section 4.2.3): runner, 20 raw run records, the reflection memories. |
| `code/exp/m7/` | D = 0.203 m chain optimisation, CEP sweep, start-point and finite-difference checks, and the propellant-CEP scan (Section 4.2.2). |
| `code/exp/wing_repair/` | The measured SU2 wing repair point (Section 5). |
| `code/groups/` | Repair-domain runtime: `ctl.mjs` (record/decide/apply/verify), `evidence.mjs`, `repair-grammar.mjs`, `measure.py`, `setup.py`, `fmu.py`, plus two demo groups. |
| `code/crm/` | Wing domain: geometry, mesh, SU2, DoE, optimisation, four-arm wing runs and the wing figure scripts. |
| `code/openmdao_opt_study/` | Four optimiser baselines (SLSQP, L-BFGS-B, Nelder-Mead, DE), Figure 13. |
| `code/sysml/`, `code/matlab_model/`, `code/jsbsim/`, `code/structure/` | Requirement model, 6-DOF model and structural data. |
| `models/` | AIM7 Modelica package and the prebuilt `arm.fmu`. |
| `data/` | Key result JSONs (`data/latest/`), full experiment outputs (`data/exp_out/`) and optimiser traces (`data/openmdao_results/`). |
| `docs/` | Environment, run steps, log schema, 28 conditions, E3 seeds, fault definitions, model versions, provenance, reference check. |
| `docs/` | Environment, run steps, figure-data map, gate/layer maps, porting notes. |

## Quick start

Requirements: Node.js >= 20, Python >= 3.12, and `pip install -r requirements.txt`.

```powershell
python verify_env.py
node code/exp/library_sim.mjs          # decision-level library/gate simulation (seconds)
python code/exp/evolution_ablation.py  # growth and layer ablations (seconds)
node code/exp/e1_conditions.mjs        # conditions
node code/exp/e2_optimize.mjs          # chain-level optimisation (Figure 13 data)
node code/exp/e3_arms.mjs              # orchestration comparison
node code/exp/e4_ablation.mjs          # ablations
```

`run_core.ps1` runs the first four core experiments in sequence.

The four-arm FMU battery and the reflection baseline are described in
`code/exp/battery/README.md` and `code/exp/reflection_baseline/README.md`. They need
OpenModelica (`OMC_BIN`) and access to the model API; the records needed to reproduce
Table 1 are already included, so no rerun is required to check the reported numbers.

## Models and versions

- DeepSeek Harness 0.2.2-rc.5 (developer preview), Node.js 24.21.0, Python 3.12.14.
- `deepseek-v4.1-flash` and `qwen3.8-flash` were called through the Alibaba Cloud
  DashScope OpenAI-compatible endpoint; `kimi-k3.1-pro` through the Moonshot API.
- Batch and meta parameters are in Table A15 of the manuscript.
- No API keys are stored here; set `DASHSCOPE_API_KEY` (and `MOONSHOT_API_KEY` for the
  cross-model set) in the environment.

## External tools (optional)

| Tool | Purpose | Environment variable |
|---|---|---|
| OpenModelica | Rebuild the AIM7 FMU | `OPENMODELICA_HOME` / `OMC_BIN` |
| FreeCAD | Parametric geometry | `FREECAD_CMD` |
| Gmsh | Meshing | `GMSH_EXE` |
| SU2 | Euler/RANS aerodynamics | `SU2_RUN` |
| MATLAB | Structural/propulsion plugin | `MATLAB_BIN` |
| JSBSim | 6-DOF check | `JSBSIM_BIN` |

Only code, model sources, the prebuilt FMU and result data are packaged; the external
binaries and large CRM rendering files are not. `checksums.sha256` lists the hash of every
file in the release.
