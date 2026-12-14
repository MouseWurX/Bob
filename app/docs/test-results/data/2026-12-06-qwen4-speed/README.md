# 6 Dec 2026: Qwen 4 35B speed runs (data for "One Card, One Budget")

These are the raw outputs of the "Make Lamplight faster than FLYX" runs on the home PC (RTX 5070 Ti 16 GB, 32 GB DDR5). They were copied after the runs, and no new runs were made. Personal folder paths are replaced with `<root>`.

The full folder is on the home PC at `Bob\results\paper-data\2026-12-06-qwen4-speed\`. It holds the per-row logs (`.meta.txt`, `.client.txt`, `.json`, `.measure.csv`), the FLYX bench logs, `ladder-rows.csv`, `sha256.txt` and the run scripts. Its tar.gz is 176,661 bytes, sha256 `1466e393e00d3e743f4de08703eb51ba9f9f8b6b6913b570954aba22e9785f05`. The home PC does not push to GitHub, so this repository holds only the files listed under "In this repository".

## Setup common to all rows
- Model: unsloth Qwen4-35B-A3B-UD-Q4_K_XL-00001-of-00002.gguf (+ -00002), quant UD-Q4_K_XL. sha256 of part 1: c70ce391c1a6bb464837e52c5c5648292cb48b7ab38fb01b2238ed0676b97cb8. sha256 of part 2: 419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4.
- Engine: a Lamplight test lane with Qwen 4 support, llama-server built from source HEAD 8465b72 ("Merge pull request #49") on 2026-12-03 with CUDA 13.5. Every row was launched with the run scripts' launcher (q4-one2.ps1).
- FLYX (run 1 only): v0.3.1-7-ga0c7041e (src-main a0c7041), built 2026-12-06. Command: `flyx bench --ctx 65536 -n 128`, run once with `--no-spec` and once with automatic MTP.
- Base flags: `-fa on --jinja --load-mode mmap --lazy-mode on -np 1 --fit on --fit-target 600 --moe-cache-cpu-share 0 --backend-sampling`
- Base env: `LLAMA_GRAMMAR_CHECK=1;LLAMA_SPEC_GATE_TIME=1;LLAMA_SPEC_WIDTH=auto;LLAMA_RESERVE_AT_LOAD=1;LLAMA_CKPT_LEAN=1`
- Prompts: c = 1,373 tokens, d = 11,462 tokens, e = 32,065 tokens. Greedy sampling. Run 1 wrote 128 tokens; runs 2 and 3 wrote 256.
- Guards: a RAM floor of 2,500 MB, a shared-memory cap of 4,096 MB (runs 2 and 3), and a time cap per row.

## Rows
"Layers" is the fit line "fit kept for later contexts: N layers on the card", out of 42. A "yes" under PM means the log has the 10 split_mark_write lines (layers 3, 7, ... 39) saying those layers get no Progressive Memory.

| Run | Row | -c | KV | LLAMA_KV_TIERS | -b/-ub | MoE cache MiB | Extra env | Layers | PM |
|---|---|---|---|---|---|---|---|---|---|
| 1 | R-base | 64K | q8_0 | - | default | 8000 | - | 42 | - |
| 1 | R-sa | 64K | q8_0 | - | default | 8000 | STREAM_AHEAD | 42 | - |
| 1 | R-sa-pin | 64K | q8_0 | - | default | 8000 | STREAM_AHEAD+PINNED_UPLOAD | 42 | - |
| 1 | R-sa-pin-ub1024 | 64K | q8_0 | - | 1024/1024 | 8000 | STREAM_AHEAD+PINNED_UPLOAD | 42 | - |
| 1 | R-sa-pin-ub2048 | 64K | q8_0 | - | 2048/2048 | 8000 | STREAM_AHEAD+PINNED_UPLOAD | 42 | - |
| 1 | R-ub2048 | 64K | q8_0 | - | 2048/2048 | 8000 | - | 42 | - |
| 2 | B256-c8000-ub2048 | 256K | q8_0 | - | 2048/2048 | 8000 | - | 17 | - |
| 2 | B256-c6000-ub2048 | 256K | q8_0 | - | 2048/2048 | 6000 | - | 39 | - |
| 2 | B256-c4000-ub2048 | 256K | q8_0 | - | 2048/2048 | 4000 | - | 42 | - |
| 2 | B256-c4000fill-ub2048 | 256K | q8_0 | - | 2048/2048 | 4000 | MOE_CACHE_FILL | 42 | - |
| 2 | B128-c8000-ub2048 | 128K | q8_0 | - | 2048/2048 | 8000 | - | 42 | - |
| 2 | B64-c8000-ub2048 | 64K | q8_0 | - | 2048/2048 | 8000 | - | 42 | - |
| 2 | B256-c4000-ub4096 | 256K | q8_0 | - | 4096/4096 | 4000 | - | 42 | - |
| 2 (loo) | P256-q4_0 | 256K | q4_0 | - | 2048/2048 | 8000 | - | 26 | - |
| 2 (loo) | P256-q3-prog | 256K | q3_0 | q8_0:8192,q4_0:65536 | 2048/2048 | 8000 | - | 24 | yes |
| 2 (loo) | P256-q4-prog | 256K | q4_0 | q8_0:8192 | 2048/2048 | 8000 | - | 24 | yes |
| 2 (loo) | M1M-q4_0-c2500 | 1M | q4_0 | - | 2048/2048 | 2500 | - | 3 (MoE cache disabled) | - |
| 2 (loo) | M1M-3step-c3000 | 1M | q3_0 | q8_0:8192,q4_0:65536 | 2048/2048 | 3000 | - | 4 | yes |
| 2 (loo) | M1M-2step-c3000 | 1M | q3_0 | q4_0:65536 | 2048/2048 | 3000 | - | 4 | yes |
| 3 | F64-fill-ub2048 | 64K | q8_0 | - | 2048/2048 | 1000 | MOE_CACHE_FILL | 42 | - |
| 3 | F128-fill-ub2048 | 128K | q8_0 | - | 2048/2048 | 1000 | MOE_CACHE_FILL | 42 | - |
| 3 | F256-fill-ub2048 | 256K | q8_0 | - | 2048/2048 | 1000 | MOE_CACHE_FILL | 42 | - |
| 3 | F1M-q4-fill-ub512 | 1M | q4_0 | - | 2048/512 | 1000 | MOE_CACHE_FILL | 30 | - |
| 3 | F1M-q4-fill-ub2048 | 1M | q4_0 | - | 2048/2048 | 1000 | MOE_CACHE_FILL | 3 (MoE cache disabled) | - |

The PM line reads: "split_mark_write: layer N is stored outside the split-aware attention; it reads its whole K and V from the main cache (no Progressive Memory) now". Every tiered row also logs "LLAMA_KV_TIERS=... NOT USED for the idx_: MLA brains keep a different cache".

- **M1M-q4_0-c2500** was stopped by the RAM-floor guard ("RAM floor: 1763 MB < 2500") after its first run of prompt e. So it has one result for prompt e and no second run.
- **1M at step 512.** No script ever ran a fixed-cache row there. Run 3's only 1M step-512 row is F1M-q4-fill-ub512, which uses the fill cache.
- **Run 3** stopped after its fill rows ("card handed over"), so the PR 52 bisect step in its script never ran.
- **Finish Bob's 256K/28K read test** left no output files among the day's files on the home PC.

## In this repository
- README.md (this file)
- fit-and-attention-lines.txt: the fit and attention log lines for every row
- the run consoles: read-console.txt (run 1), read2-console.txt (run 2 and the loo rows), run3-console.txt (run 3). These were copied off the home PC as text, because it does not push. One copying error, a peak figure, was found and fixed. If any line here differs from the originals, the originals win.
