# WickBook ladder rental kit (7 Dec 2026)

`wickbook-pod.sh` measures WickBook on Lamplight's real WickBook kernel (patch 0304, Lamplight PR 79) on CUDA: every
size of the owner's ladder (1.6 to 6 bits a weight), WickBook at the exact coded bytes of each stock type (IQ1_M to
Q6_K), the byte-aligned arm, a width-per-part arm and a 2-bit uniform arm, each against the BF16 model (KLD on
wikitext-2 and on held-back tool work), plus speed and Lamplight's op tests. The coding is the Lab's own program
(`specs/squeeze/lab_wickbook.py`, stages hess / ladder / write), so the rental runs the same code the app does.

Files: `wickbook-pod.sh` (the pod), `wickbook-intent.txt` (model and caps; PRELAUNCH refuses anything else),
`wb_fetch.py` (downloads, under kc_download), `wb_texts.py` (texts), `wb_results.py` (results.tsv, verdict.txt),
`calib.txt` (the 4B's own tool work on the tuning jobs, fictional data, from the WickTrim runs; never held-out jobs).

Launch (laptop rental tools): zip with `kit-common/make-kit-zip.sh`, pod image with PyTorch + CUDA devel, 4 cards,
200 GB volume, env BOB_SHA, LL_SHA (Lamplight PR 79 head), CAP_USD. `PRELAUNCH=1` first, then `CANARY=1` (two layers,
two sizes, ~$1), then the full run. Dry run without a card: `DRY=1 CANARY=1 MODEL_GGUF=tiny.gguf WIKI_DIR=... BOB_DIR=...
LL_DIR=...` (see the script header). Unproven in our lab, as we have yet to test.
