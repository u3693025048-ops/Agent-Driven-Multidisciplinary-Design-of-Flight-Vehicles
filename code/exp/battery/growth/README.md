# Empty-library growth and matched static arm (Section 4.2.3, Table A17)

`grow_runs/` holds 20 attempts of the grow arm; `static_runs/` holds 20 attempts of the
static arm seeded with the one learned row. Attempts are five passes over S1, S3, S4 and
M1; a successful run adds its applied repair to `grow_store.json`. The grow store ends with
one row (C6, eps_z = 0); the static arm copies that row. Both arms clear 5 of 20, S3 only.
Success counts are in `summary.json`.
