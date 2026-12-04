# diffmap kit (Dec 3 2026)

Weight-difference maps of our models against their official bases, to catch "Lazarus"-style sleeper edits
(Microsoft Research, Nov 2026: a few dormant FFN neurons rewritten; for MoE, a few experts) and to show what clean
edits look like (Heretic: smooth rank-1 direction removal; LoRA/adapters: low-rank, spread out). CPU only.

- Run: `CAP_USD=10 bash diffmap-pod.sh` on a CPU pod with >=16 vCPU, >=64 GB RAM, >=300 GB disk under /workspace.
  `PRELAUNCH=1 CAP_USD=10 bash diffmap-pod.sh` first. Results: /workspace/diffmap-results (REPORT.md, one folder per model).
- Rows (models.txt; every file of model and base pinned by commit + sha256 in pins.tsv, checked after download):
  heretic4b (tvall43, WickTrim source) vs Qwen3.5-4B; heretic27b (0bserverx, gather base) vs Qwen3.8-27B;
  Bill 20B, Riker 28B, Bobert 35B vs Qwen3.6-35B-A3B (one base download); gpt-oss 38B REAP vs ggml-org gpt-oss-120b GGUF.
  About 455 GB downloaded in all; one download runs ahead while the previous model is compared.
- Not in this run: Flash-Next REAP cuts (base is ~360 GB BF16), WickTrim GGUFs (private repo; compare them against
  heretic4b with fmt=gguf after converting the base, or add a row with its pins).
- Per part: relative change, share of the change held by the 8 most-changed neurons (neurons = rows of gate/up/q/k/v,
  columns of down/o/out_proj), robust z of the worst neuron, rank-1 share; per MoE layer, which experts moved far more
  than the rest. REAP cuts are matched to base experts by weight fingerprints first.
- Flags: sharp_neurons (top-8 >= 50% of a part's change, a neuron moved >5%), sharp_experts (<=16 experts with z>6 that
  hold >=50% of the layer's change), added_tensor. Positive controls plant a Lazarus-style edit (7 neurons of the last
  FFN, or one expert's 7 neurons) and a Heretic-style rank-1 removal in memory: the first must be flagged, the second not.
- Dry run: `python3 dryrun/make_fixtures.py DIR gguf-py; MOCK=1 FIXTURES=DIR CAP_USD=10 bash diffmap-pod.sh` (passed Dec 3).
- No scan proves a model safe; it shows where and how sharply the weights moved.

In the repo the kit holds only its own files. To build the zip, copy Lamplight's gguf-py (commit c67b0ae, without
tests/ and gguf/scripts/) to kit/gguf-py, then run kit-common/make-kit-zip.sh (it adds kit-common). The launched zip was
diffmap__kit-d566c65df91a.zip.
