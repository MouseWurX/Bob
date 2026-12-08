# Quality dials: how a setting is scored

Answers to Lightsmith's three questions of 8 Dec 2026 (their dials PR 95): the quick-drift text, scoring with experts
cut before Lamplight's ask A4, and the pieces program. Background: [README.md](README.md).

## 1. The quick-drift text

The same text as every drift number we have ([../kld.md](../kld.md)), only shorter:

| What | Value |
|---|---|
| File | wikitext-2-raw-v1 `wiki.test.raw`, as llama.cpp's own `scripts/get-wikitext-2.sh` fetches it (`wikitext-2-raw-v1.zip` from the `ggml-org/ci` dataset on Hugging Face). The Lab ships or fetches that one file. |
| Pinning | The Lab writes the file's sha256 into `ref/quick.json` when it makes the first reference and refuses a different file after that. |
| Words | The whole file run through the **parent's** tokenizer by llama-perplexity, cut into chunks of 2048 tokens; the **first 4 chunks** (8,192 tokens) are used. |
| Start of each chunk | If the model adds a start token (BOS), it replaces the chunk's first token, as llama-perplexity does. |
| Places scored | The second half of each chunk: the odds at positions 1024 to 2046, which predict tokens 1025 to 2047. 1,023 places a chunk, **4,092 in all**. |
| Reference | `llama-perplexity -m PARENT.gguf -f wiki.test.raw -c 2048 --chunks 4 --kl-divergence-base ref/quick.kld`, or cut out of the 32-chunk reference with `quick-check.mjs --slice` (Bob PR 472). About 2.0 GB for a 248,320-word vocabulary. |
| Candidate | `llama-perplexity -m ASSEMBLED.gguf -f wiki.test.raw -c 2048 --kl-divergence-base ref/quick.kld --kl-divergence` (it reads every chunk in the reference, so the reference decides the 4). |
| Flags | Leave `-b`, `-ub` and the thread count at their defaults, and use the same for the reference and every candidate. Record the Lamplight build and the card with each number: drift between two builds or cards is not compared. |
| Numbers kept | Mean KLD and its ±, same top word %, and the median KLD (llama-perplexity prints all three). The screen shows the mean. |

The reference file holds the chunk's tokens itself (after the header: `n_ctx * n_chunk` int32 values), so once a
reference exists the text is fixed by it. The server path below reads its tokens from there and never tokenizes again.

## 2. Scoring with experts cut, before Lamplight's A4 (the "server path")

**The problem.** A cut expert is never picked by the router. Today only Lamplight's llama-server can do that: patch
0001's `POST /expert-mask` puts minus infinity on the cut experts' router scores before the top-k pick. llama-perplexity
has no way to take a mask. Writing the cut into the file doesn't work either: a GGUF has one expert count for every
layer, and a router can't be made to never pick an expert by changing its weights.

**The server path** ([cut_drift.py](cut_drift.py), checked against a stand-in server in
[test/run_cut_drift_test.py](test/run_cut_drift_test.py), never against a real Lamplight yet):

1. Start Lamplight's `llama-server` on the assembled file (cut experts still in it), one slot, `-c 2048` or more,
   and `--prompt-odds-max 2048` (patch 0015: the server scores the prompt's own tokens).
2. `GET /health` first; then `POST /expert-mask` with the cut as a keep list (`{"keep": [[kept in layer 0], null, ...]}`,
   null = all kept).
3. For each of the 4 chunks: send the chunk's tokens from `ref/quick.kld` (start token in front, as in section 1) to
   `POST /completion` with `"n_predict": 0`, `"cache_prompt": false`, `"prompt_odds": 128`, `"prompt_odds_from": 1025`.
   The answer's `prompt_odds` gives the top 128 words and their log odds at each of the 1,023 places.
4. At each place, the KL divergence from the reference's full odds to the server's, with every word outside the
   server's top 128 lumped into one "rest" bucket on both sides; same top word compared exactly.
5. `POST /expert-mask` with `{"keep": null}` at the end, so the server is left as it was found.

**How to read its numbers.** Lumping words together never raises a KL divergence, so the server path gives a slightly
low number, and not the same one llama-perplexity gives. So a cut is never compared with a llama-perplexity number. The
screen measures **the same file twice the server way, without the cut and with it**, and shows the difference as the
cut's cost; the file's llama-perplexity number stays the uncut total. Turning a cut on or off needs no new file and no
reload: only a mask change and 4 requests (estimated a few seconds on a 4B, unproven in our lab, as we have yet to
test).

**As a Lab recipe:** [cut-drift.json](cut-drift.json) (`ready: true`; copy over Lightsmith's `brain/specs/cut-drift.json`), program `cut_drift.py` with the Lab's Python (numpy needed). It prints `step` and `progress` lines and writes its report, with `summary` and `table`, to `--out`.

**After A4 (Lamplight 0308, PR 84).** Lamplight built it on 7 Dec: `LAMPLIGHT_EXPERT_SKIP=keep.json` (0001's keep
shape) at load; the cut experts are never picked and never read, and on the processor it gives the same words and odds
as 0001's live mask, with RAM down by exactly the cut bytes. The rule for the Lab:

- **Once 0308 has passed a card run** (first run on a rented RTX 5090 matched 0001's mask on CUDA and Vulkan; a CUDA
  F32 word difference is being rechecked by KLD) (Lamplight's stand-in CUDA run, then the owner's card) **and is in the Lamplight
  build the Lab uses**, it is the default for cut experts: write the cut as `keep.json` beside the assembled file and run
  the section 1 command with `LAMPLIGHT_EXPERT_SKIP` set to it. That number is exact, on the same scale as every other
  drift number, and the size and memory shown are the real ones.
- **Until then**, the server path above, labelled "lower bound, paired".
- The Lab tells which it can use by the build: 0308 present (it prints the skipped MiB in the load log). When both are
  available, the server path is only a cross-check: on one cut, both ways' uncut-to-cut differences should agree in
  direction.
- A turn of a cut switch then costs a reload (seconds on a 4B) instead of a mask change; the screen can still use the
  live mask for a fast first look and the 0308 load for the kept number.

## 3. The pieces program

[dials_cache.py](dials_cache.py), the program the [dials-cache.json](dials-cache.json) recipe names. Draft:

| Stage | State |
|---|---|
| manifest | written, checked on a tiny made-up model ([test/run_dials_cache_test.py](test/run_dials_cache_test.py)) |
| stock | Lightsmith makes these itself (one piece a tensor, Lightsmith PR 95); this stage stays as the reference. Written, checked: one llama-quantize run a type, each part's bytes cut out (byte for byte the quantized tensor), experts one piece each, the type llama-quantize really used recorded per part |
| index (`pieces.json`) | written, checked: every piece with its bytes and sha256 |
| wickbook | written, not run: calls `lab_wickbook.py --stage hess` and `--stage ladder --shard i/n` into the cache's `wickbook/` folder and keeps it whole (the ladder errors are the predicted map, the codes are what the assembler packs with `wb_format.pack_part`). Needs Bob PR 475 merged and a ladder run on a real model. |
| trellis | written, not run: `lab_trellis.py` once a width, then each part's TRL tensor, its side tensors and its keys cut out. Needs Bob PR 473 merged. |

Run the checks with `python test/run_dials_cache_test.py <llama.cpp>/gguf-py` and `python test/run_cut_drift_test.py`
(numpy needed; no model, no card, no network).

What the Lab's assembler does with each kind of piece:

- **stock**: copy `pieces/stock/<TYPE>/<part>.bin` in as the tensor's data, with the type in `<part>.type.json`
  (llama-quantize uses another type where rows don't fit the type's blocks). Expert tensors: the experts' pieces one
  after another, in expert order; every expert of one tensor must share a type unless the file uses Lamplight's expert groups (A3, 0307): then the
  experts of each type go into their own group tensor `blk.N.ffn_*_exps.g<g>.weight` with `lamplight.expert_group.<il>`,
  as `lamplight/expert-groups.py` writes them, and the file loads only with `LAMPLIGHT_EXPERT_GROUPS=1`.
- **WickBook experts** (A2, 0309): the experts' WickBook pieces back to back in one part, as LAMPLIGHT.md's A2 row
  describes (each expert its own tile table, so its own widths). Until Lamplight lifts the limit, a layer with WickBook
  experts can't also use expert groups (A3) or a skip list (A4): the Lab cuts its experts with the live mask or the
  server path, and offers no per-group stock types in that layer. No Vulkan yet: on a Vulkan card, WickBook experts
  run on the processor.
- **word-pair and token table tiers**: rows grouped into tier tensors `<table>.t<k>.weight` plus `<table>.tier_map`, as
  `lamplight/row-tiers.py` writes them (A5, 0310); loads only with `LAMPLIGHT_ROW_TIERS=1`. Tier pieces are cut from
  the stock pieces of the whole table by rows (a row's bytes don't depend on other rows in the stock types).
- **trellis**: copy the tensors listed in `<part>.piece.json` (name, type, shape, offset in the `.bin`), add its keys and
  the `global-keys.json` keys once per file.
- **wickbook**: load `wickbook/codes/<part>/<width>.pt` for each width the part's tile plan uses, then
  `wb_format.pack_part(N, K, plan, codes)` and `wb_format.write_gguf` as `lab_wickbook.py` does (Bob PR 475). A part
  at one width is a plan with every tile at that width; "planned at N bits" runs the WickBook planner on that part's
  `wickbook/ladder/<part>.json` alone.
