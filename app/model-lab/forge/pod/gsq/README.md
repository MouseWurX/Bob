# GSQ-RCO real-card test (8 Dec 2026)

`gsq-pod.sh` puts IST's GSQ-RCO file of Qwen 4 35B-A3B (IQ3_XXS class, 3.25 bits a weight, ISTA-DASLab on Hugging Face)
beside the file Bob serves today (unsloth UD-Q4_K_XL) on Lamplight, on one RTX 5090. The owner agreed on 8 Dec to make
GSQ-RCO our default quant path; this is the first check on a real card. Spec for running it in the Lab:
[../../../specs/gsq-rco.md](../../../specs/gsq-rco.md).

Arms
- DEF: unsloth UD-Q4_K_XL, both parts (weights plus its 11.5 GB word table).
- GSQ: IST's `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf` plus IST's BF16 n-gram table (`ngram/`, 41 GB) through
  `--ple`, as IST publish it.
- GSQT (side arm): IST's weights with unsloth's 11.5 GB word table instead. If it loads, it shows whether the small table
  costs quality; a home PC with 32 GB RAM can hold that table, not the 41 GB one.

Measured
- Quality: KLD, median KLD, same top word and perplexity against unsloth Q8_0, wikitext-2 test, ctx 2048, 20 chunks.
- Speed: `llama-server` with the app's flags (`-fa on --jinja -ctk q8_0 -ctv q8_0 -np 1 -c 32768 --fit on`), plain and
  MTP draft length 1, 2 and 3; one ~7K-token read and three 300-token answers at temperature 0, thinking off (checked
  on every reply). Twice: the whole 32 GB card, and the card held to 15,360 MiB free with `vram-hold` (the owner's 16 GB
  card; copied from Lamplight's `lamplight/bench/mtp-q4`). MTP words are compared with plain.

Files: `gsq-pod.sh`, `gsq-intent.txt` (repos and cap; PRELAUNCH refuses anything else), `gsq_fetch.py` (downloads at
the repo's current commit, every file checked against the repo's sha256), `gsq_ask.py` (the requests), `gsq_report.py`
(`results.tsv`, verdict lines), `vram-hold.cu`.

Launch (laptop rental tools): zip with `kit-common/make-kit-zip.sh forge/pod/gsq gsq-kit.zip`, one RTX 5090, image with
CUDA 12.8+ devel and Python, 250 GB volume, env `BOB_SHA`, `LL_SHA` (Lamplight release 50,
a3a5765c746c955246cbbdd9ab6ca616b436dcf3), `CAP_USD=3`. Run `PRELAUNCH=1` first. Ends `GSQ DONE` or `GSQ FAILED <step>`
in `summary.txt`. Expected about 75 to 90 minutes and about $1 to $1.50; unproven in our lab, as we have yet to test.

Dry run (cloud, no card, 8 Dec): syntax, `safety_check.py` OK, PRELAUNCH, `make-kit-zip.sh`, and `gsq_ask.py` plus
`gsq_report.py` against a mock server (plain and MTP rows, KLD parse). The Hugging Face downloads and the engine were not
run here (Hugging Face is blocked from the cloud session).
