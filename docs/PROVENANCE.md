# Provenance, model versions and run fingerprints

This release records what is needed to trace every reported number.

## Model versions and sampling

| Batch | Model | Provider | Temperature | Thinking | Dates |
|---|---|---|---|---|---|
| E2 main battery | `deepseek-v4.1-flash` | Alibaba Cloud DashScope (OpenAI-compatible endpoint) | 0 | disabled | 14-15 December 2026 |
| Aligned cross-model set | `deepseek-v4.1-flash`, `qwen3.8-flash` | Alibaba Cloud DashScope | 0.6 | disabled | 14-15 December 2026 |
| Aligned cross-model set | `kimi-k3.1-pro` | Moonshot API | 0.6 | disabled | 14-15 December 2026 |
| Reflection baseline | `deepseek-v4.1-flash` | Alibaba Cloud DashScope | 0 | disabled | 14-15 December 2026 |
| E3 simulation | model-free | n/a | n/a | n/a | n/a |

The chat endpoints expose model identifiers but no immutable snapshot ID or system
fingerprint. On 15 December 2026 we retrieved each provider's model catalog and made a
one-token probe; the catalog IDs, creation times and chat-response model strings are in
`MODEL_VERSIONS.json`. The catalog lists a dated `deepseek-v4.1-flash-1214` variant;
requests used the base alias `deepseek-v4.1-flash`, and the chat response reported that
base ID. We record both and do not claim request-level pinning. The prompt files and the
per-run fingerprints identify behaviour. Exact prompt text is in
`code/exp/battery/driver.py` and `code/exp/battery/as_run/`; SHA-256 of the runner files:

| File | SHA-256 |
|---|---|
| `code/exp/battery/driver.py` | `fe4037afdc50fa0211f762aab717e98c0e369bd1a0062e26197525ef798e81c9` |
| `code/exp/battery/as_run/ctl.mjs` | `98bab19998c545e32e384a27fd17737a992189394d94335cee2a988bc84e9df9` |
| `code/exp/battery/as_run/repair-grammar.mjs` | `f0ebf952b289a38ee9693a46f36aed03b1327b6e48c6a2b1bf25e5e6291f0299` |
| `code/exp/battery/cross_model/driver_match.py` | `84960b7344be49580095c9950a8c9bb8959622f207a0d460d999b3b2d215b537` |
| `code/groups/setup.py` | `0f89fb9af6dadbe9e26cff645e85d16c41fa9f3c36735288413f715381355dc1` |

## Response fingerprints

Raw completion text is not retained. The parsed action/outcome sequence is the response
record. `RUN_FINGERPRINTS.tsv` gives, for every run, the SHA-256 of the saved run record
and the SHA-256 of its canonical action/outcome sequence. Two runs with the same action
sequence and final state have the same second hash.

## Conditions, seeds and faults

- `CONDITIONS_28.json`: the 28-condition matrix (4 launch points x 7 target motions).
- `E3_SEEDS.json`: the 24 seed indices, the seed multipliers (7919 and 104729) and the
  simulation dimensions.
- `FAULT_DEFINITIONS.md`: the deterministic E2 mutations from `code/groups/setup.py`.
- `MODEL_VERSIONS.json`: machine-readable form of the table above.
- `REFERENCE_CHECK.md`: retrieval check of the 18 arXiv items.
