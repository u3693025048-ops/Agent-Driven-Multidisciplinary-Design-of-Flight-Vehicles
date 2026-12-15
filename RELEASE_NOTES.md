# Release notes

## v1.3.1 (2026-12-15)

Corrects the manifest/checksum ordering in v1.3: MANIFEST.md is written before
checksums.sha256, and the archive verifies 820/820 entries. The 372 run records and all
experiment files are unchanged from v1.2/v1.3.
## v1.3 (2026-12-15)

Revision accompanying the fourth-round response (minor revision). No experiment was
re-run; the 372 run records and their fingerprints are unchanged from v1.2.

- `docs/MODEL_VERSIONS.json` records, for each model name, the provider, the catalog
  IDs and creation times retrieved on 15 December 2026, the chat-response model string,
  and that the provider exposes no immutable per-request snapshot or system fingerprint.
  A dated `deepseek-v4.1-flash-1214` catalog entry is recorded alongside the base alias
  used in the runs.
- `docs/PROVENANCE.md` states the same snapshot status and does not claim request-level
  pinning.
- `docs/REFERENCE_CHECK.md`, `RUN_FINGERPRINTS.tsv` and `MAIN_BATTERY_STATS.json` are
  unchanged from v1.2.
- The v1.2 archive remains available and its tag/commit are unchanged.
## v1.2 (2026-12-15)

Revision accompanying the third-round response.

- `code/exp/battery/runs/` now holds the expanded main battery: eight runs per cell
  (128 runs for the four arms) instead of five. The five attempts of the reflection
  baseline and the three runs per cell of the aligned cross-model set are unchanged.
- `docs/CONDITIONS_28.json`: the 28-condition matrix.
- `docs/E3_SEEDS.json`: the 24 E3 seed indices and multipliers.
- `docs/FAULT_DEFINITIONS.md`: the deterministic E2 mutations.
- `docs/MODEL_VERSIONS.json` and `docs/PROVENANCE.md`: model identifiers, prompt-file
  hashes and provenance notes; no immutable provider snapshot ID is claimed.
- `docs/RUN_FINGERPRINTS.tsv`: record and action-sequence SHA-256 for every run.
- `docs/REFERENCE_CHECK.md`: retrieval check of the 18 arXiv items.
- `docs/LOG_SCHEMA.md` (from v1.1.1) remains the log schema.
## v1.1 (2026-12-15)

Revision accompanying the second-round response. The v1.0 content is retained; the
following are added.

- `code/exp/battery/growth/`: empty-store growth and matched static arms (20 + 20 runs),
  the learned store (one C6 row), the two runners and a summary. The grow arm clears
  5 of 20 and learns only the C6 row; the static arm with that row also clears 5 of 20.
- `code/exp/battery/shadow/`: gate counterfactual (shadow) runs of the gate and full arms
  (40 records) and their summary. Refused proposals, premature stops and G9 rollbacks are
  applied to a copy and measured.
- `code/exp/m7/`: the D = 0.203 m chain optimisation, the CEP sweep, start-point runs,
  finite-difference consistency check, the propellant-CEP scan, and the scripts.
- `code/exp/battery/per_scenario_summary.json`: main-battery per-scenario counts.
- `code/exp/wing_repair/`: the measured SU2 wing repair point against the W4 constraint.
- Updated README/README_EN figure numbers; `checksums.sha256` regenerated.

The five-layer skill vocabulary is reported in this revision as a design convention, not
as a tested authority mechanism; the release retains the controller and the simulation
code used to define it.
## v1.0 (2026-12-15)

First archival release accompanying the revised manuscript.

Contents: the nine-unit missile MDO chain, the experience library and nine-gate
contract, the layer-bound skill authority, the decision-level simulation and growth /
layer ablations, the CRM wing case, the four-arm FMU battery and the prompt-memory
baseline, with the raw run records for both.

Additions over the working package of 14 December 2026:

- `code/exp/battery/`: the four-arm FMU battery harness, the 80 raw run records behind
  Table 1, and the as-run `ctl.mjs` / `repair-grammar.mjs` copies.
- `code/exp/reflection_baseline/`: the Reflexion-style prompt-memory baseline
  (20 run records, reflections, runner).
- `README_EN.md`, `VERSION`, this file; updated `checksums.sha256`.
- `code/om/AIM7/`: the pristine model source used by the battery seeding script.

The four-arm battery and the reflection baseline were run with DeepSeek Harness
0.2.2-rc.5, Node.js 24.21.0, Python 3.12.14 and OpenModelica; the model API used
`deepseek-v4.1-flash` at temperature 0 with thinking disabled. No credentials are included.
