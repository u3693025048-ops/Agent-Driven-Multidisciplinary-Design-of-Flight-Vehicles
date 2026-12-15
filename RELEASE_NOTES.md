# Release notes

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
