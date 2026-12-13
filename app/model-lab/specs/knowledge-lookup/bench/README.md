# Embedding bake-off (test program, not Lab code)

- `bench.py`: keyword (BM25) vs each embedding model vs RRF blends on BEIR SciFact, NFCorpus and `paraphrase.jsonl`.
  Needs Lamplight's `llama-server` and numpy. `--plan-downloads` lists what it fetches.
- `embed-pod.sh`, `embed-intent.txt`: the rental kit entry. Zip with `../../../kit-common/make-kit-zip.sh` (copy this
  folder to `embed-kit/` first). Run 8 Dec 2026 on an RTX A5000, $0.20.
- `results-2026-12-08.md` / `.json`: that run. Read in [../embedding.md](../embedding.md).
