# Aligned cross-model set (Section 4.3.2)

Three models at a common temperature of 0.6, three runs per cell (four arms x four
scenarios), 48 runs per model. All three use the same driver, prompt, library, budget and
gate set; the only difference is the provider and model identifier.

| Folder | Model | Provider | Runs |
|---|---|---|---|
| `ds_t06/` | `deepseek-v4.1-flash` | Alibaba Cloud DashScope (OpenAI-compatible endpoint) | 48 |
| `qwen_t06/` | `qwen3.8-flash` | Alibaba Cloud DashScope (OpenAI-compatible endpoint) | 48 |
| `kimi/` | `kimi-k3.1-pro` | Moonshot API | 48 |

`driver_match.py` is the runner used for this set (set `LLM_PROVIDER` to `dashscope` or
`moonshot`, `LLM_MODEL`, `LLM_TEMP=0.6`, and `DASHSCOPE_API_KEY` or `MOONSHOT_API_KEY`).
`compare_matched.py` aggregates the 144 records and wrote `cross_model_matched.json` and
`cross_model_matched.txt`. The main battery at temperature 0 is in `../runs/`.

The set is reported separately from the main battery; the two are not pooled. Success rates
and Wilson intervals for this set are plotted in Figure 16(b) of the manuscript.
