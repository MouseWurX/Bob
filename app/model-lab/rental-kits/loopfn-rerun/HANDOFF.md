# Handoff: looped Flash-Next rerun kit (Dec 3 2026)

Status: READY, NOT LAUNCHED. Waits on the owner's go (cost card in the project thread "Prove looped Flash-Next gains on a
rental": rent one H200, cap $30; typed alternative "go 30"). Zip on the project drive: loopfn__rerun-kit-1899cda9ced5.zip
(same files as this folder plus the lp dry-run helpers).

## What happened
- Rental 1 (~$12.35, H200): only fn@t1 (stock, 1 pass) ran. 65 held-out jobs: 59/65 tool pass; code test 20/40 both rounds;
  ~100 t/s. Results zip (sha 93970e3c046f) is on the laptop; sample answers not opened yet.
- fn@t2 / fn@cd never started: vLLM requires room for ONE full 131072-token request (4.58 GiB KV); at
  --gpu-memory-utilization 0.95 only 3.37 GiB was left (weights 122.14 GiB, 6.03 GiB held for prefill activations at
  8192-token chunks). The old start loop halved jobs at once, which cannot fix that check.

## Fix in this kit (lossless: same 128K, same BF16 KV, same base commit 7fb48d708ca6, same add-on 021b46c8)
- models.txt: only fn@t2#1, fn@cd#1, fn@t2#2, fn@cd#2, with --gpu-memory-utilization 0.97 --max-num-batched-tokens 4096.
- loopfn-pod.sh: vllm_util_step() steps a row (and the server-start canary) once to 0.98 on vLLM's one-request KV error,
  then stops with the cause; no more halving for that error. Canary now starts the T=2 config first.
- LAMPLIGHT=0 default (vLLM rows only; the Lamplight arm rows from the other thread are left out).
- kit-common refreshed; safety.sh wired (kc_safety_start, kc_job_saved per job, live pack 90 s, stall watchdog, .done);
  exit trap also kills the live-pack loop's child sleep (it was left orphaned). intent.txt cap_usd=30.

## Proven (cloud dry run, MOCK=1 strict vLLM mock)
- PRELAUNCH OK 4 rows; safety_check OK; MOCK_VLLM_UTIL_FITS=0.98: every row stepped 0.97 -> 0.98 and ran all sets;
  =0.99: one step then SERVER DID NOT START; 252 jobs stamped; no leftover processes. See dry-run-summary.txt.
- Not provable without the card: the real fit at 0.97/0.98 (rental 1's log says 0.97 leaves ~6.3 GiB).

## Next
1. On the owner's go: laptop launches `CAP_USD=30 bash loopfn-pod.sh` on 1x H200 (base not gated; HF_TOKEN optional).
2. Compare t2/cd against rental 1's t1 rows; open sample answers before reporting.
3. Keep any model the rental builds (none expected: vLLM rows only).
Estimate (unproven in our lab, as we have yet to test): 5-7 h, $18-25.
