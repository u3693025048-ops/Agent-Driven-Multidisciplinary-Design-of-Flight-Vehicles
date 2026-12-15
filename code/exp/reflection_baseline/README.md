# Reflexion-style prompt-memory baseline (Section 4.2.3)

A prompt-memory baseline run under the same executor as the four arms, to test whether
verbal reflection can replace the typed, gate-passed store.

## Protocol

- Same four seeded scenarios (S1, S3, S4, M1), same model (`deepseek-v4.1-flash`,
  temperature 0, thinking disabled), same executor, same system prompt, same two-file read
  budget and six-patch budget; no library and no gate.
- Five attempts per scenario, run sequentially. Attempt 1 is the free-arm prompt. After each
  attempt the model writes two or three sentences of reflection on what went wrong and what
  to try next; the reflection is appended to that scenario's memory, which is included in the
  system prompt of the next attempt. The memory therefore accumulates over the five attempts.
- The reflection call uses the same model at temperature 0.
- Raw records are one JSON per attempt; each contains the full step list, the measured
  matrix, the token counts and the wall time. `mem/<scenario>.txt` holds the reflections.

## Result

| Arm | Success | Executions per run | Tokens per run (k) | Wall per run (s) |
|---|---|---|---|---|
| reflection (prompt memory) | 5/20 | 4.50 | 35.7 | 95 |
| free agent | 5/20 | 4.60 | 36.1 | 223 |
| library only | 19/20 | 2.80 | 15.4 | 160 |

The five successes are all in S3, as in the free arm. First attempts succeed once in four
(S3); later attempts do not add a success in S1, S4 or M1.

`fig15.py` regenerates Figure 15 of the manuscript from `runs/` and `../battery/runs`;
`fig15.png` is the figure as printed.

## Rerun

The runner imports the battery driver from `../battery`. Set `OMC_BIN` and
`DASHSCOPE_API_KEY`, start from a clean `runs/` and `mem/`, then:

```powershell
python code/exp/reflection_baseline/reflect_runner.py --scenarios S1,S3,S4,M1 --reps 5 --workers 4
```

Attempts within a scenario must run in order; scenarios may run in parallel.
