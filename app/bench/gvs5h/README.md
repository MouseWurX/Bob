# GVS5H check: Bob's Magnus against the paper's numbers

Magnus in Bob is GVS5H (arXiv 2608.26480), ported word for word from the paper's code (`src/gvs5h.js`). This kit checks
the port on the paper's own benchmark, with the paper's own driver and grader. Only the solver is swapped.

## Arms (same server, same brain, same problems)

| Arm | Command | What it shows |
|---|---|---|
| single | paper's `run_bench.py --engine single` | the one-call baseline on our brain |
| paper GVS5H | paper's `run_bench.py --engine multiagent` | the paper's own loop on our brain |
| Bob GVS5H | `bob_bench.py ... --engine multiagent` | Bob's port; should match the paper's loop |

Paper numbers to compare (pass@1 on LCB-100, single -> GVS5H): Qwen3.8-27B 66.8 -> 92.4 (5 passes, reasoning on);
Qwen3.6-35B-A3B 26 -> 44 with reasoning on, 35 -> 27 with reasoning off (1 pass each, OpenRouter).

## Setup on the PC

1. `git clone https://github.com/slee-persis/GVS5H` (MIT) and install `uv`. The paper's driver downloads
   LiveCodeBench `release_v6` from Hugging Face on first run.
2. Start Lamplight's llama-server with the brain, a chat memory of at least 131072, and no reply cap.
3. Env for all arms: `ESCALATION_OPENAI_BASE=http://127.0.0.1:8080/v1/chat/completions`, `GROQ_API_KEY=x`,
   `ESCALATION_GROQ_REASONING=` (empty: the template's own thinking), `ESCALATION_CLOUD_MAX_TOKENS=0` (no cap),
   `ESCALATION_CLOUD_TIMEOUT=7200`, `MULTIAGENT_STRICT_FORMAT=1`, `MULTIAGENT_MODEL=groq:local`, `LCB_RELEASE=release_v6`.
   For Bob's arm also `GVS5H_URL=http://127.0.0.1:8080`, `GVS5H_THINK=paper`.
4. Each arm: `--only lcb --lcb N --ids-file escalation/lcb100_hardest_v6.json --out <arm>.json`, with
   `MULTIAGENT_WS` set to its own folder and `BENCH_CHECKPOINT=<arm>.jsonl` so a stop can carry on.

`GVS5H_THINK=bob` runs Bob's thinking rule instead (manager and brainstorm think, workers don't). Held-out jobs from
the Models project are never lessons.
