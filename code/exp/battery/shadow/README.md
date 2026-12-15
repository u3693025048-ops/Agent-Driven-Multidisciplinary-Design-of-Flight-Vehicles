# Gate counterfactual (Section 4.2.3, Table A22)

40 shadow runs: the gate and full arms over the four scenarios, five repetitions each. In
shadow mode every refused proposal, premature stop and G9 rollback is applied to a copy
and measured without changing the run. `summary.json` aggregates the refusals by gate and
the shadow outcomes. Counts differ slightly from the original 80-run battery because the
provider is not deterministic at temperature 0; success counts are the same (5/20 and
18/20).
