# Four-arm battery and prompt-memory baseline (Section 4.2.3)

This folder holds the harness and the raw run records behind Table 1 and the
prompt-memory baseline reported in Section 4.2.3.

## Contents

| Path | What it is |
|---|---|
| `runs/` | 80 run records: 4 arms (free, gate, library, full) x 4 scenarios (S1, S3, S4, M1) x 5 repetitions, plus `summary.json`. Each record lists every step, the measured matrix, the token counts and the wall time. |
| `driver.py` | The arm runner. It seeds a group with `code/groups/setup.py`, calls the model through the DashScope OpenAI-compatible endpoint, applies or refuses each proposal, rebuilds the FMU and re-measures the 28-condition matrix. |
| `batch_runner.py` | Runs the arms x scenarios x repetitions with 4 workers. |
| `as_run/` | `ctl.mjs` and `repair-grammar.mjs` exactly as used for the battery. Replace the two files in `code/groups/` with these before rerunning; the copies shipped at the release root are a newer revision. |
| `cross_model/` | The aligned three-model set (Section 4.3.2): 144 run records at temperature 0.6, the matched driver, the aggregation script and its output. |
| `../reflection_baseline/` | The Reflexion-style prompt-memory baseline (Section 4.2.3): runner, 20 run records and the per-scenario reflection memories; `fig15.py` reproduces Figure 15. |
| `fig16.py`, `fig16.png` | Figure 15: success rates with Wilson 95 % intervals for the main battery and the aligned cross-model set, and the script that regenerates it from `runs/`, `../reflection_baseline/runs/` and `cross_model/`. |
| `growth/` | Empty-store growth and matched static arms: 20 + 20 run records, the learned store (`grow_store.json`), runners and `summary.json`. |
| `shadow/` | Gate counterfactual (shadow) runs of the gate and full arms: 40 records and `summary.json`. |
| `per_scenario_summary.json` | Per-scenario success counts of the 80-run main battery. |

## Conditions

- Python 3.12.14, Node.js 24.21.0, DeepSeek Harness 0.2.2-rc.5.
- OpenModelica (`OMC_BIN`) for the FMU rebuild.
- DeepSeek model `deepseek-v4.1-flash`, temperature 0, thinking disabled; key from
  `DASHSCOPE_API_KEY` (or the credentials file).
- Read budget 2 files, patch budget 6, at most 10 steps; the same prompt for every arm.
- The library prompt lists the hand-written repair grammar used by the battery.

## Rerun

From the release root (after replacing the two group files with `as_run/` copies and
setting `OMC_BIN` and `DASHSCOPE_API_KEY`):

```powershell
python code/exp/battery/driver.py --arm library --scenario S1 --reps 1 --out code/exp/battery/rerun
```

or the whole grid with `python code/exp/battery/batch_runner.py --reps 5 --workers 4`.

Notes: the driver resolves the group workspace from its own location; set
`SCI2_BATTERY_PKG` only if you keep the package elsewhere. The files in `runs/` were
produced before the release's newer `ctl.mjs` / `repair-grammar.mjs` revision, hence the
`as_run/` copies. No API credentials are stored in this package.
