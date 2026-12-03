# Looped Flash-Next A/B kit (Dec 3 2026)

The Qwen 4 day-one rehearsal (the owner: "Check that it works too", "On release we don't want to be fumbling").
Scores Mr Titus's / alesha-pro's looped Qwen3.8 Flash-Next exactly as they ship it, on Bob's 65 held-out jobs plus a
held-out code test, through the brain-jobs harness. Nothing here becomes a lesson. Nothing is uploaded.

## What runs
- vLLM 0.34.0 (pinned, checked) + plugin `vllm_looped_qwen38` 0.3.1 from github.com/alesha-pro/Strata,
  branch feat/looped-qwen4exp, commit aebf1cfa9b40 (MIT). Checked at setup: this vLLM has qwen4_exp and the plugin registers.
- Base `Qwen/Qwen3.8-Flash-Next-FP8` (186 GB, GATED: licence qwen-community-1.0). Served as `LoopedQwen4ExpForCausalLM`
  (`--hf-overrides`), n-gram table in host RAM (`--engram-config {"cpu_offload":true}`), 128K a job, 8 jobs at once
  (fewer if the card runs out; context is never cut), qwen3_coder tool parser, qwen3 reasoning parser.
- Add-on `alesha-pro/Looped-Qwen3.8-Flash-Next` ckpt_final at commit 6dd1db3e, sha256 021b46c8... (and its .json)
  checked against the card; the pod refuses other bytes.

## Arms (models.txt), two rounds, interleaved
| Row | VLLM_LOOPED_NUM_PASSES | VLLM_LOOPED_CD_OMEGA | What it is |
|---|---|---|---|
| fn@t1#N | 1 | 0.0 | Plain Flash-Next (the plugin calls the stock forward, no add-on loaded) |
| fn@t2#N | 2 | 0.0 | Looped, as shipped |
| fn@cd#N | 2 | 0.2 | Looped + LoopCD-Hidden (on for every token: the plugin's default VLLM_LOOPED_THINKING=1) |

### The Lamplight arm (lp-arm.sh, Dec 3 late): the day-one path in our own engine
| Row | Lamplight keys | What it is |
|---|---|---|
| fn@lpt1#N | LLAMA_LOOP_PASSES=1 | Plain Flash-Next at 1.75 bits (the looped file at 1 pass is the plain brain, bit for bit) |
| fn@lpt2#N | LLAMA_LOOP_PASSES=2 | Looped, 2 passes, the same add-on bytes as the vLLM rows |
| fn@lpcd#N | + LLAMA_LOOP_CD=0.2 | Looped + LoopCD (Lamplight 0178), on every word like the vLLM cd rows |

Made on the pod, nothing downloaded ready-made (day one will have no GGUF either): Lamplight lamplight-next f6bfa5168 +
0176-0178 (lamplight-loop.bundle, sha checked), built in the background while the vLLM rows run; the FP8 base (the commit
pinned in the rows' BASE_COMMIT, which must equal what the vLLM rows get) -> Q8_0 by Lamplight's converter (background) ->
importance matrix (wikitext-2 train, 256 x 512 words, experts on the processor) -> IQ1_M (1.75 bits a weight, the size of
the looped DeepSeek claim; Q2_K without a matrix only if IQ1_M fails, and the summary says so) -> loop_adapter_gguf.py
adds the add-on in F32 (2 passes). Each row's server must log the passes (and LoopCD) it asked for, or the row is
skipped; a tool canary flags (never skips). Disk: FP8 186 GB + Q8_0 about 190 GB + IQ1_M at the peak, plus the Heretic IQ4_XS joined (128 GB): 600 GB disk.
Order: vLLM round 1, Lamplight rounds 1 and 2, vLLM round 2, so a capped pod still has every arm once.
BASE_COMMIT: put the full commit of Qwen/Qwen3.8-Flash-Next-FP8 in the Lamplight rows before launch (prelaunch refuses
until then). Tiny-brain dry run of the whole arm: lp-dry-run.txt.

Sets per row: mail 28, office 14, repo 12, web 11 (the 65), plus code-eval: 40 TACO TEST-split puzzles in JavaScript
(ids eval-code-N; no gather ever used the test split), scored by code/code-score.py like train-code (hidden cases, tests
left alone, a real answer). Made once per pod, so every arm gets the same puzzles; the list is in the results.

## Checks before any job (each stops the pod with the cause)
1. HF access to the gated base (needs HF_TOKEN in the pod env; never printed). Costs seconds.
2. vLLM version, plugin registered, add-on sha256.
3. Server-start canary: the T=1 server must start, give back its template output, and return a REAL `add` tool call
   (3 tries, thinking off). A parser or template fault stops here, not after hours of zero-score jobs.
4. Per set: zero tool calls over 8+ jobs, or most replies timing out, stops the pod (serving fault, not a brain result).

## Rules that could change a result (the owner asked to list them)
- No time limit on any job or set. Only the rental $ cap stops the pod. Loop guard marks stuck jobs "looped".
- Coding test cases stop at 20 s each (the standing rule).
- 128K context a job; the authors served and evaluated at 64K, so jobs over 64K run outside what the add-on was tested on.
- LoopCD runs on all tokens (the plugin's shipped default), not only thinking; the authors' LCB runs gated it to thinking.
- Bob as he ships: Effort medium, Look closer off, Bob's own Qwen sampling and thinking switch.
- Each row restarts the server (the loop switches are read at load), about 10-15 min a start, unproven.

## Run
Lamplight and Heretic rows only, on the SAME pod after the vLLM rows finish (Dec 3: the vLLM half already ran from the
older kit; same /workspace/loopfn, so the base is already downloaded and every arm gets the same jobs):
    MODELS=$PWD/models-lp.txt OUT=/workspace/loopfn-lp PRELAUNCH=1 bash loopfn-pod.sh
    MODELS=$PWD/models-lp.txt OUT=/workspace/loopfn-lp HF_TOKEN=... bash loopfn-pod.sh
(VLLM_BIN=true skips the vLLM install and plugin checks; no vLLM row runs.)
    PRELAUNCH=1 bash loopfn-pod.sh          # prints every row and checks it against intent.txt; spends nothing
    HF_TOKEN=... bash loopfn-pod.sh         # -> /workspace/loopfn-results, zip + .ready after EVERY set

Pod: 1x H200 141 GB, 200 GB+ RAM (the n-gram table, about 51 GB, is pinned in host RAM), 600 GB disk (the Lamplight arm and the 128 GB Heretic GGUF), CUDA 12.x image
with Python 3.10+. Internet to GitHub, Hugging Face, PyPI, nodejs.org. Cap and time: see the cost card in the thread.

Dry run (cloud, MOCK=1, strict vLLM mock, fake 6-puzzle TACO test split): see dry-run-summary.txt.
Credit: the loop, add-on and LoopCD-Hidden are the work of alesha-pro and Jason Titus (LoopCD: arXiv 2610.02185).
