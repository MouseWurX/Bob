# WickBook: Learned Code Books, Planned to the Byte

### A technical report on MouseWurX's own low-bit weight format: what it is, how it is made, how it compares, and what is still unmeasured

**MouseWurX Models** · Draft, 7 to 8 December 2026 · Companion to [FORMAT.md](FORMAT.md) (the file format, for engine builders)

> **Status: private draft, release-gated, updated the evening of 7 December 2026 (Edmonton).** This report ships with
> WickBook's public release only if WickBook passes its gates (section 9). Every number marked *measured* comes from a
> named result file. The first full 4B ladder through Lamplight's real kernel is in (section 7.2). **Gate status today:
> the kernel is correct; quality passes at about 2 bits with byte-aligned widths only, not with the per-tile planner;
> speed fails: after Lamplight's placement fix, writing is 0.57 times stock and prompts 0.96 times on the new int8 path (gate 0.95, a narrow pass).**
> WickBook is not ready to publish. Sections still marked **PENDING** wait for more runs.
---

## In plain words

- **What it is.** WickBook stores a model's weights in about 1.5 to 6 bits each. Every group of 4 weights (or 2, at
  the high end) becomes one short number that points into a small table of example values made for that part of the
  model. To read a weight, the engine looks it up in the table. That is the whole decode.
- **What is new.** The width is not one setting for the whole file. A planner tries every width on every block of 128
  rows, measures how much each choice moves the model's output, and then spends a fixed byte budget where it helps most.
  The file lands on its target size to the byte, tables and scales included.
- **Why we built it.** In our own tests, *how the bits are spread* mattered more than *how they are stored*: the same
  trellis format gave a 4B model a median drift of 0.562 under a NariQ-style plan and 0.172 under our WickTrim planner.
  WickBook keeps the planner, makes it finer (128-row blocks instead of whole tensors), and swaps the trellis for a format
  that is ours end to end and should be cheap to decode.
- **WickTrim and WickBook.** WickTrim is the planner; it wrote its files in trellis codes, one width per tensor.
  WickBook is a new format with that planner made finer: a width per 128 rows, and a lookup table instead of a trellis.
- **First real results (7 December).** On a 4B model, through our engine's real WickBook code:
  - **Quality at about 2 bits: good, but not the way we planned.** With only "clean" widths (2, 3, 4 and 6 bits),
    WickBook drifts about 40% less than stock IQ2_XXS at the same size, level with WickTrim's best file on plain text
    and better on tool work. It beats stock up to about 2.9 bits; from 3 bits up, stock wins.
  - **The fine-grained planner lost.** Picking a width for every 128 rows did worse than plain 2 bits everywhere. It put
    over 40% of the weights at 1.5 bits. The planner the Lab used was missing WickTrim's key ingredient (how much each
    part matters to the model's output), so this is a fixable planner fault, not proof the idea fails.
  - **Speed: too slow, but now understood.** The first run wrote words 45 times slower than stock. Our speed math
    (section 6.4) said a token should take about 9 ms, not 234, which pointed outside the multiply: Lamplight found the
    coded parts had been running on the processor and fixed it. Re-measured with the fix: writing 0.57 times stock and
    prompts 0.85 times, both where the math said they would land. Prompts needed a new kind of product to pass their gate
    of 0.95 times stock; Lamplight built it and it reads at 0.96 times, a narrow pass on the A40 (predicted 0.9 to 1.2).
    Writing at 0.57 times is now the problem left.
- **Next speed idea.** For phones and processors, a "lookup table" product: work out once per word what every table
  entry would contribute, then each group of weights costs one lookup and one add. Planned, not built.
---

## 1. Motivation

The goal of the Models project is one local model that does agent work on one consumer PC: a 16 GB graphics card and
32 GB of RAM. At that budget the target sizes are 1.6 to 3 bits a weight (Hexalisk, our small-model target, aims at
1.75 and will try to reach 1.6). Three findings from our earlier work set WickBook's design.

1. **Rounding beats bits.** At matched size, GPTQ, LDLQ and trellis rounding beat llama.cpp's importance-matrix types by
   about 4 times on a 0.6B model ([quantization-on-a-budget](../../../docs/papers/quantization-on-a-budget.md), section 4).
2. **The planner beats the format.** On Qwen3.5 4B Heretic, matched byte for byte to llama.cpp's IQ2_XXS, the same
   trellis format with YAQA rounding gave these drifts (*measured*, rental L40S, wikitext-2, KLD against BF16; source
   `4b-wicktrim-kld.tsv`, round 1, 2 to 3 December):

   | File (same bytes as IQ2_XXS) | Mean KLD | Median KLD | Same top word | Mean KLD, tool work |
   |---|---|---|---|---|
   | llama.cpp IQ2_XXS (imatrix) | 0.561 | 0.348 | 68.5% | 1.141 |
   | NARIQ (our rebuild of NariQ's recipe) | 1.044 | 0.562 | 59.5% | 1.302 |
   | WICK-2 (WickTrim planner) | 0.336 | **0.172** | 75.6% | 0.781 |
   | HEAL-WICK-2 (WICK-2 healed) | **0.321** | 0.178 | 76.0% | **0.613** |

   **Medians and means are not interchangeable.** The headline "0.172 against 0.348" is a *median* pair; the matching
   *means* are 0.336 against 0.561. KLD per token has a long tail, so the mean sits well above the median. Every table
   below says which it reports, and compares means with means only. NariQ publishes packed files and a llama.cpp fork,
   but not its quantizer, so the NARIQ row is our reading of its paper, not NariQ's own tool.
3. **Trellis decode is arithmetic, and it is not ours.** Trellis codes (QTIP-style) rebuild each weight from a window of
   a bit stream with a shift, a multiply and an add. Our engine runs them on every back end (Lamplight patches 0136 and
   0139). Its speed depends on the card and the engine build (*measured*): on the home PC's RTX 5070 Ti WICK-2 read
   12,461 tokens a second against IQ2_XXS's 10,726 (dissertation 6.11), but on the rented L40S of round 1, with an
   earlier build, it read about half as fast as IQ2_XXS (8.1K against 15.5K) and wrote 7% slower (247 against 266). But the format is QTIP's and NariQ's design, the width is fixed per tensor, and every width is a
   separate type.

The owner asked for a format that is ours end to end and better on both quality per bit and speed. WickBook is the
answer we designed on 4 December 2026.

## 2. The format

A WickBook part is one 2-D linear weight `W` of shape N outputs by K inputs (K a multiple of 128). It is stored as five
pieces (full byte layout in [FORMAT.md](FORMAT.md)):

| Piece | Stored as | Size |
|---|---|---|
| Input signs `s` | int8, K values of +1 or -1 | K bytes |
| Rotation `H` | not stored: block-128 Sylvester Hadamard, normalised, the same for every part | 0 |
| Row scales `r` | fp16, one a row | 2N bytes |
| Books `E_b` | int8 tables, `2^bits` entries of `dim` values, plus one fp32 scale `c_b` each | `2^bits * dim + 4` bytes a book |
| Indices | one `bits`-wide index per `dim` weights, packed little-endian per 128-row tile | `N * K * bits / dim / 8` bytes |

**Decode.** For row n in tile t, which uses book b:

    Wr[n, j*dim : (j+1)*dim] = E_b[ index(n, j) ] * c_b * r[n]
    W = Wr · Hblk · diag(s)

**What a kernel computes**, without ever decoding to floats:

    x' = Hblk · (s ⊙ x)                                  one fast Walsh-Hadamard transform per 128 block, per input
    y[n] = c_b · r[n] · Σ_j  dot( E_b[index(n, j)], x'[j*dim : (j+1)*dim] )

The reference product (`squeeze/wb_format.py matvec_part`) matches the dequantised weights to 1e-7 on every part of the
test file (*measured*).

### 2.1 Widths

Each 128-row tile picks one of 13 widths:

| Book shape | Index bits | Bits a weight | Book size |
|---|---|---|---|
| 4 weights an entry | 6, 7, 8, 9, 10, 11, 12 | 1.50, 1.75, 2.00, 2.25, 2.50, 2.75, 3.00 | 260 B to 16.4 KB |
| 2 weights an entry | 7, 8, 9, 10, 11, 12 | 3.5, 4.0, 4.5, 5.0, 5.5, 6.0 | 260 B to 8.2 KB |

The 2-weight books above 4 bits were added on 7 December so the ladder reaches 6 bits.

### 2.2 Why these choices

- **Input-side randomised Hadamard.** It spreads outliers across each 128-wide block, so the rotated weights are close
  to Gaussian and a small book covers them well (the "incoherence" of QuIP and QuIP#). We rotate only the input side.
  The output side keeps one plain fp16 scale a row, so rows stay independent and a tile is a clean unit for the planner.
  The cost is a live transform on each coded product's input (section 6).
- **Learned int8 books, 4 weights an entry.** A 4-value int8 entry is exactly one 32-bit word, the operand of the int8
  dot-product instruction (`dp4a`) most GPUs and CPUs have. One index replaces four weights, and decode is one table
  read. Books are learned per part, so each part gets the shape of its own weights. int8 keeps books tiny (a 2-bit book
  is 1 KB) and fits the int8 activation path llama.cpp already uses.
- **One width per 128-row tile.** Fine enough to spend bits where they matter inside a tensor; coarse enough that a GPU
  thread block works on one width and one book, so kernels do not branch per weight.
- **No new ggml type in the file.** Indices are a raw int8 tensor and the tables are GGUF keys, so any GGUF reader opens
  the file. A coded part has no `.weight` tensor, so stock llama.cpp refuses the file instead of running it wrong.

### 2.3 Byte accounting

Every byte is counted against the budget: indices, 2 bytes a row of scale, and every book a part uses. On Qwen3.5 4B the
coded parts have K of 2,560 to 9,216, so row scales cost 0.002 to 0.006 bits a weight. A 2,560 by 9,216 part at 2 bits
is about 5.9 MB; even if its tiles used all 13 widths, the 13 books (about 49 KB) would be 0.8% of it. In practice
FORMAT.md's estimate holds: books and scales are under 1% of the bytes at 2.06 bits.

## 3. Making a WickBook file

The quantizer is `squeeze/lab_wickbook.py` in the Lab (and `forge/pod/trellis/book/wickbook_quant.py` for the study).

1. **Statistics.** Run the BF16 model over calibration text and collect, per part, the input second moment `H_in`
   (K by K) and the output-side Fisher estimate `H_out`, kept as its 128-row diagonal blocks. The text is about half
   the model's own tool work from jobs that passed Bob's scorers and half plain text. The output side is counted only on
   tokens the model chose itself (prompt template, tool results and system text masked), the mask WickTrim introduced.
2. **Rotate and scale.** `Wr = W · diag(s) · Hblk`; each row is divided by its RMS, which becomes the row scale.
3. **Learn a book** per part and width: k-means on a sample of up to 524,288 row vectors (12 rounds, 6 for books over
   1,024 entries), then round entries to int8 with one shared scale.
4. **Round with LDLQ.** Walk the columns in groups of `dim`, replace each group with its nearest book entry, and push the
   error onto the columns not yet coded through the Cholesky factor of the rotated `H_in` (GPTQ order, block 128,
   damping 1% of the mean diagonal). This is the vector form of QuIP's LDLQ.
5. **Refit once.** Move each book entry to the mean of the LDLQ targets that chose it (as in GPTVQ), round to int8, and
   code again.
6. **Measure every width on every tile:** drift `d = ½ n · tr(H_out,t · ΔW_t · H_in · ΔW_tᵀ)` for tile t, where
   `ΔW_t` is the tile's error in the original space.
7. **Plan** (section 4), **pack** (`wb_format.py write_gguf`), and write a BF16 preview for the quality check.

The rotation, the rotated `H_in` and its Cholesky factor are made once a part, not once a width (a review fix of
6 December: the `ffn_down` parts have K = 9,216, so this was the slowest step done thirteen times over).

## 4. The planner and the byte budget

WickBook inherits WickTrim's planner (dissertation 6.10 to 6.11). Each tile has a ladder of 13 (bytes, drift) points.

1. Clean each ladder (drop any width that costs more and drifts more than a cheaper one) and take its lower convex hull.
2. Every hull step is an upgrade with a price in bytes and a gain in drift. Sort all upgrades of all tiles by gain a
   byte and take them in that order while they fit.
3. Spend any bytes left on the single best upgrade that still fits, until none fits.
4. Books are charged to a part's tiles by row share during the pick; the exact count afterwards can differ slightly (a
   book used by one tile is still a whole book), so the budget shrinks by the overshoot and the pick runs again, up to six
   times, until the plan fits.

The 4B model has 152 coded parts and about 22,000 tiles, so the exact knapsack with swaps (`bits_pick.pick`) is too
slow; the greedy hull pick is what runs.

**The Lab program's planner is simpler, and that mattered.** The study kit above weighs each tile's error by the output
side (`H_out`). The Lab program that made the 7 December files (`squeeze/lab_wickbook.py`) uses `tr(ΔW_t · H_in · ΔW_tᵀ)`
only: every output row, and every part, weighed the same, with no measure of how much a part matters to the model's
output. Section 7.2 shows the cost: it spent 40% or more of the weights at 1.5 bits and lost to uniform 2 bits.

**What the planner cannot see.** It uses only `H_out`'s 128-row diagonal blocks, so error interactions between tiles are
ignored. At write time the study measures the true drift with the whole `H_out` and reports true over estimate per arm.

**Ablation arms**, all spending the same bytes (study kit, `run.ps1`):

| Arm | What it is |
|---|---|
| BOOK-S2 | scalar 2-bit, rotated, LDLQ (the floor); spare bytes buy whole parts at 3-bit scalar |
| BOOK-U2 | 4-weight books at 2.0 bits everywhere; spare bytes buy whole parts at 2.25 |
| BOOK-T | books, planner picks one width per part |
| BOOK-R | books, planner picks a width per 128-row tile (WickBook) |

A note on budgets: at "size 2", llama.cpp's IQ2_XXS mix spends 737.5 MB on the 152 coded parts, about 2.10 bits a
weight, because its mix raises some parts above IQ2_XXS. WickBook's 2-bit rung is planned at 2.0625 bits, so it gets
about 1.8% fewer bytes than WICK-2 and stock in the same comparison. The gap works against WickBook, not for it.

## 5. How it compares

| | **WickBook** | **NariQ** (trellis + YAQA) | **llama.cpp IQ types** | **llama.cpp K-quants** |
|---|---|---|---|---|
| Rotation | Hadamard + random signs, input side | Hadamard + signs, both sides | none | none |
| What is stored | int8 index into a learned 4- or 2-weight book | bit stream; each weight from a 16-bit window by a fixed rule | index into a fixed lattice grid (8-weight entries at 2 bits) plus sign bits | small integers with sub-block scales and minimums |
| Code book | learned per part | none (computed code) | fixed, shared by every model | none |
| Rounding | LDLQ (input side) | YAQA (input and output side) | importance-weighted search, no error feedback | importance-weighted, no error feedback |
| Width chosen | per 128-row tile, exact byte budget, measured drift | per part, measured loss | per part, by a fixed recipe | per part, by a fixed recipe |
| Widths | 1.5 to 6.0 bits, 13 steps | TRL1 to TRL6 | about 1.56 to 4.5 | about 2.6 to 6.6 |
| Decode | one table read per 4 weights | shift, multiply, add per weight | grid read plus signs plus scale | shift, mask, scale |
| Runs where | reference decoder only; kernel not built | Lamplight (all back ends), NariQ fork | everywhere llama.cpp runs | everywhere llama.cpp runs |

### 5.1 The code book gap, on random data

Before any spending, a processor check on Gaussian weights at 2 bits a weight (*measured*, 4 December):

| Code at 2 bits a weight | Mean squared error |
|---|---|
| Best scalar quantiser (Lloyd-Max, theory) | 0.118 |
| WickBook 4-weight book | 0.098 |
| 6-weight book (tested, not used) | 0.095 |
| Trellis (QTIP-style) | 0.069 |
| Rate-distortion limit for a Gaussian (theory, 2^-4) | 0.0625 |

On data that is exactly Gaussian, a learned 4-weight book is 42% worse than trellis. The rotation makes real weights
close to Gaussian, so this gap does not simply vanish on real models. WickBook's case rests on three things trellis does
not have: tile-level bit allocation, books learned on each part's real shape (which is never exactly Gaussian), and a
cheaper decode. Whether those win the gap back is tonight's question.

### 5.2 WickTrim and WickBook: what differs

WickTrim came first and WickBook is built on it, so they are easy to mix up. WickTrim is a **planner**: it decides how
many bits (and, on mixture-of-experts models, how many experts) each part gets under one byte budget, and writes the
result in an existing format, trellis codes. WickBook is a **format plus that planner**, made finer.

| | **WickTrim** (WICK-2 and friends) | **WickBook** |
|---|---|---|
| What it is | a planner over trellis codes | its own format, with WickTrim's planner at a finer grain |
| How weights are stored | trellis codes (QTIP-style), Lamplight types TRL1 to TRL6 | int8 index into a learned 4- or 2-weight book |
| Rotation | Hadamard + random signs, both sides | Hadamard + random signs, input side only |
| Rounding | YAQA (input and output side) | LDLQ (input side); YAQA not yet |
| Width chosen per | part (whole tensor) | 128-row tile |
| Widths | 1 to 6 bits a weight | 1.5 to 6 bits, 13 steps |
| Expert cuts (MoE) | yes: 0 bits is a choice, scored from REAP | not in version 1 (experts keep the base type) |
| Statistics | masked: tokens the model chose itself, half tool work | the same |
| Heal | scales and norms | scales and norms, then book values (planned, not built) |
| Decode | shift, multiply, add per weight | one table read per 4 weights |
| Runs in Lamplight | yes, every back end | not yet (reference decoder only) |
| Measured | 4B at two sizes, KLD and held-out jobs | nothing on a real model yet (pending) |
| Can load in stock llama.cpp | no (Lamplight only) | no (Lamplight only, once the kernel exists) |

**Cutting experts as 0 bits.** WickTrim's design (30 November) treats cutting a mixture-of-experts expert as squeezing
it to 0 bits, so one planner chooses both which experts to cut and how many bits every other part gets. It cuts each
layer's cheapest experts, then spreads bits so the file lands exactly on a stock size such as IQ2_XXS, picking the mix
that changes the model's answers least. It measures that change on the model's own tool work and counts experts by how
much that work uses them. The owner's rule of 3 December adds to it: busy, sensitive experts get higher-bit I-quants,
busy, insensitive ones get K-quants for speed, and rarely used ones drop to 1 bit or to 0 (cut). **None of the 0-bit
part has been tested.** The only measured WickTrim run is the no-cut 4B above (dense, so no experts); the planner's
estimate on Inkling 2 Mini preferred keeping 115 of 128 experts (dissertation 6.10, an estimate, not a measurement),
and the Qwen 4 35B run was stopped on 4 December by bugs. Spec: `specs/wicktrim.md`; code: draft PR 452.

The planner code is shared (`bits_pick`'s convex-hull pick), and so are the masked statistics. What WickBook changes is
the unit the planner spends bytes on (a 128-row tile instead of a tensor) and the code those bytes buy (a learned table
instead of a trellis). The two can combine later: WickTrim's expert cuts with WickBook's tiles for a mixture-of-experts
model.

## 6. Decode and kernel cost

Lamplight implemented the format as patch 0304 (Lamplight PR 79): a processor path and a CUDA path, with no new ggml
type in the file. Section 6.1 is the cost model we wrote before the kernel existed; 6.2 is what the first card run
measured; 6.3 is the lookup-table plan; 6.4 is the speed math we use to predict and check every speed number.

### 6.1 The cost model

- **Bytes read per weight** are the bits a weight, plus row scales (under 0.01 bits) and the book (read once per tile
  into fast on-chip memory: 1 KB at 2 bits, 16 KB at 3 bits, 8 KB at 6 bits). Single-token writing is bound by bytes
  read, so at the same bits WickBook should write at about IQ2_XXS's speed if the table reads are cheap.
- **Arithmetic per weight** is one table read per 4 weights and one `dp4a` against 4 int8 activations. IQ2_XXS does a
  grid read per 8 weights plus a sign lookup and a sub-block scale; trellis does a shift, a multiply and an add per
  weight. So WickBook should be cheaper on prompt reading, where arithmetic matters.
- **The input transform** costs 7 add-or-subtract steps per input value per coded part (log2 128), against N
  multiply-adds per input value for the product itself: under 0.3% of the arithmetic for N of 2,560 or more. It is a
  separate pass over the input, though, and each part has its own signs, so the query, key and value parts of one layer
  each need their own. In prompt reading that pass costs memory traffic. Folding the rotation into the previous layer
  would remove it and is planned for a later version.
- **Index unpacking.** Widths of 8 and 12 bits sit on byte or half-byte boundaries; 6, 7, 9, 10 and 11 bits cross bytes
  and need a 32-bit read and a shift. Each tile is one width, so a thread block compiles to one of 13 code paths.
- **Odd sizes.** Tiles are 128 rows; a part whose N is not a multiple of 128 has a short last tile. K must be a multiple
  of 128.

**Gate** (owner, reset 8 December): a WickBook file must read prompts at least 0.95 times as fast as the same model at
IQ2_XXS on the home PC; over 1.2 times is a stretch goal. The gate was 1.2 times until the speed math of 6.4 showed
that to be the top of the predicted range. Home PC: RTX 5070 Ti, Windows, CUDA. For reference, *measured* on that card: IQ2_XXS 10,726 tokens a second, trellis WICK-2
12,461 (1.16 times). On a rented L40S with an earlier build the same trellis file read at about half IQ2_XXS's speed,
so the gate must be checked on more than one card.

### 6.2 First measurements on a card

*Measured*, first canary rental (1 x L40S, Lamplight PR 79 at `5ece0ac8`, CUDA; Qwen3.5 4B Heretic with only 2 of its
32 layers WickBook-coded, the rest stock):

| Check | Result |
|---|---|
| Lamplight op tests (`test-backend-ops -o WICKBOOK`, CUDA0) | 24 of 24 pass |
| 4B file against its own decoded BF16 twin, CUDA | KLD 0.0015, same words |
| Writing speed (llama-bench tg128) | 16 t/s, against 266 for the same model fully stock |
| Prompt speed (pp) | 12,646 t/s, against 16,168 for stock IQ2_XXS (11,325 on the q8 path) |
| Kernel bandwidth, one token (`test-backend-ops perf`) | d4b8: 13 to 31 GB/s (22 to 45 on the q8 path); d2b12: 68 to 78 GB/s (112 to 128) |

**Full run** (*measured*, 4 x A40, Lamplight PR 79 at `52679634c` with the one-token fix, all 152 parts coded, source
`wickbook/results/full-run-2026-12-07.md`):

| Check | Result |
|---|---|
| CUDA against processor (WB-R-IQ2_XXS, 2 chunks) | KLD 0.0007, same top 98.6% (stock IQ2_XXS's own CUDA-vs-processor gap: 0.0033, 97.3%) |
| 4B file against its F32 twin, CUDA (8 chunks) | mean KLD 0.00008, same top 99.4%, same words |
| Real kernel against the fake-quant twin, full ladder | mean KLD 0.6110 both, median 0.3078 against 0.3077 |
| Writing (tg128) | **4.3 t/s** against stock IQ2_XXS's 191.7 (0.02 times) |
| Prompt (pp512) | **2,175 t/s** (2,350 on the q8 path) against 7,321 (0.30 times; gate 0.95 times) |
| **Recheck, parts on the card** (1 x A40, Lamplight `8e2f916a8`): writing | **108.7 t/s** against 191.3 (0.57 times) |
| Recheck: prompt (pp512, default decode-then-multiply path) | **6,105 t/s** against 7,207 (0.85 times) |
| Fused int8 prompt path (`f37a4c46`, MM=mmq, 3 runs) | **7,047 ± 145 t/s** against 7,338 ± 210 (0.96 times; gate 0.95) |
| Recheck: second one-token kernel (`d013ff5c0`, now default), d4b8 / d2b12 | 159.9 / 145.4 us and 191.9 us: *slower* than the first kernel (99.9 / 139.0 and 186.9 us); IQ2_XXS 62.2 / 53.9 us |
| One product, one token, d4b8 5,120 x 17,408 / 17,408 x 5,120 | 98.9 / 139.2 us (211 / 150 GB/s), against IQ2_XXS's 62.5 / 54.4 us |
| d2b12, same shape | 185.9 us (336 GB/s) |

- **Correct.** The kernel gives the same numbers as the reference, on the card, on a real model, and the fake-quant
  numbers of this report match the real kernel's.
- **Far too slow at writing, and not because of the product.** Our speed check (section 6.4) predicted about 7 to 9 ms
  a token from the op timings; the run took about 234 ms. That gap sent Lamplight looking outside the product, and it
  found the cause: the loader placed every WickBook part in host memory, so each of the 152 coded products ran on the
  processor (Lamplight `8e2f916a8`, which now places them on the card and fails its test if any part runs on the
  processor). The op timings above come from `test-backend-ops`, which runs on the card directly, so they were real card
  numbers all along. The fix is not yet measured on a card. The product itself is still 1.6 to 2.6 times slower than
  IQ2_XXS's on the same shapes; Lamplight's second one-token kernel (`d013ff5c0`) goes after that, also unmeasured.
  In the canary, two coded layers out of 32 had cut writing speed 16-fold; most of that was likely the same placement
  fault. The one-token product (`wb_mv`) also read the rotated input `x'` again for every output row; Lamplight's fix
  (`52679634c`) loads `x'` into shared memory once per block of 64 rows, and the full run used it.
- **Prompt speed is next.** 0.78 times IQ2_XXS in the canary, 0.30 times fully coded: far under the 0.95 times gate. The
  0.30 is mostly the same placement fault. Section 6.4 shows why even a correctly placed decode-then-multiply prompt
  path should land near 0.8 to 0.9 times, short of the gate.
- **The first canary's bad quality was our bug, not the kernel's.** With 2 layers coded, median KLD rose from 0.34 to
  4.9 and the model answered neither "Paris" nor "42". Lamplight's converter reorders one linear-attention part's input
  columns (`ssm_out`), and our Lab code rounded that part against statistics in the original order. The WickTrim kit had
  fixed the same trap on 1 December; the new Lab code missed it. Fixed in Bob PR 475 (`6f5e72d7`), with a new sanity gate
  (WickBook at Q4_K_M's size must land within 2 times stock) that stops a run before it spends money on bad coding. The
  canary is running again on the fix.

### 6.3 Planned: lookup-table products (T-MAC / LUT-GEMM style)

With a learned book, the product can skip multiplying altogether. For one input vector, compute once the dot product of
every input group with every book entry, `T[j][e] = dot(x'[j*dim:(j+1)*dim], E_b[e])`. Then each output is

    y[n] = c_b * r[n] * Σ_j T[j][ index(n, j) ]

one table read and one add per group of 4 weights, no multiplies. This is the idea of T-MAC and LUT-GEMM, applied to our
learned books instead of bit planes.

| Book | Table per token, one 5,120-input part (fp32) | Fits on-chip? | Building the table vs the product (N = 5,120 rows) |
|---|---|---|---|
| d4b8 (2 bits) | about 1.3 MB | no on GPUs; yes in a CPU's L2/L3 | about 5% |
| d4b12 (3 bits) | about 21 MB | no | about 80% |

- **Where it should win:** small books (8-bit indices and under) on processors and phones, where arithmetic, not memory,
  limits a small model. That is the Nanolisk case.
- **Where it won't:** CUDA writing is limited by reading the weights from memory, not by arithmetic, and the table does
  not fit on-chip, so the gain there should be small. Large books cost almost as much to tabulate as the product itself.
- **Status:** Lamplight has queued it after the one-token and prompt fixes, off by default, and only on after a test on a
  real card. A later step could make the planner aware of it (prefer small books where speed matters). All of this is
  unproven in our lab, as we have yet to test.

### 6.4 The speed math: how we predict a token's time, and how it caught tonight's gap

We predict speed before trusting a speed measurement, so a number that cannot be right is caught instead of reported.
The math is simple, and every input is either a card's data sheet or a measured op timing.

**Writing one token is limited by reading weights.** Each weight is read once a token, and there is almost no arithmetic
to hide behind, so

    t_token  ≈  Σ_parts  bytes(part) / BW_eff(kernel)  +  t_rest
    tokens a second  =  1 / t_token

where `BW_eff` is the bandwidth a kernel actually reaches (measured with `test-backend-ops perf`, never the data sheet)
and `t_rest` is everything that is not a coded product: the output head, the 24 linear-attention input parts, attention,
norms and kernel launches. We fit `t_rest` once from the stock file and reuse it, because a WickBook file copies every
uncoded tensor from the stock file of the same size.

Inputs (*measured*, A40, full run; data sheet bandwidth 696 GB/s):

| Input | Value | Where from |
|---|---|---|
| Coded bytes, the 152 parts at IQ2_XXS's size | 737.5 MB (WickBook spends exactly the same) | kit size log |
| Stock IQ2_XXS one-token product, both shapes | 368 to 423 GB/s (53 to 61% of the data sheet) | 62.5 / 54.4 us on 23 MB |
| WickBook d4b8 one-token product (first kernel) | 150 to 211 GB/s (22 to 30%) | 139.2 / 98.9 us |
| Stock IQ2_XXS token | 5.22 ms (191.7 t/s) | llama-bench tg128 |
| So `t_rest` | 5.22 − 737.5 MB / (368 to 423 GB/s) = 3.2 to 3.5 ms | fit |
| Input transforms, one small pass per coded part | 152 x 3 to 5 us = 0.5 to 0.8 ms | launch-bound estimate |

Predicted against measured:

| File | Coded products | Transforms | Rest | Predicted token | Predicted t/s | Measured t/s |
|---|---|---|---|---|---|---|
| Stock IQ2_XXS | 1.7 to 2.0 ms | none | 3.2 to 3.5 ms | 5.2 ms (fit) | 192 (fit) | **191.7** |
| WickBook, parts on the processor (the fault) | | | | | | **4.27** (234 ms) |
| WickBook, first kernel, parts on the card | 3.5 to 4.9 ms | 0.5 to 0.8 ms | 3.2 to 3.5 ms | 7.2 to 9.2 ms | **109 to 139** | **108.7** (9.2 ms; recheck, second kernel) |
| WickBook, product at IQ2_XXS's bandwidth | 1.7 to 2.0 ms | 0.5 to 0.8 ms | 3.2 to 3.5 ms | 5.5 to 6.3 ms | 159 to 183 | not run yet |
| Floor: coded parts at the data sheet, no transforms | 1.06 ms | none | 3.2 to 3.5 ms | 4.3 to 4.6 ms | 217 to 233 | |

- **The check.** The full run took 234 ms a token where the math allowed at most about 9 ms. A gap of 25 times cannot be
  a slow kernel (the kernel's own timings were in hand), so the time had to be outside the product. If the 152 parts had
  run on the processor instead, 737.5 MB in about 228 ms is an effective 3.2 GB/s, a plausible speed for an unoptimised
  processor path. That is what Lamplight found: the parts were placed in host memory and ran on the processor
  (`8e2f916a8`). The earlier, rougher version of this check in 6.2 multiplied 152 by the op times of a larger test shape
  (5,120 x 17,408, four times the 4B's largest parts) and got 15 to 30 ms; scaling by bytes gives the 3.5 to 4.9 ms above.
- **What it predicted, scored.** With the parts on the card and the first kernel, about 110 to 140 t/s (0.57 to 0.72
  times stock). *Measured* in the recheck: 108.7 t/s (0.57 times), at the low end. The recheck ran Lamplight's second
  one-token kernel, which timed slower than the first (145 to 160 us against 100 to 139 for d4b8), which is why it sits
  at the slow end; the first kernel should land a little higher. With a product as fast as IQ2_XXS's, 160 to 183 t/s (0.83 to 0.95 times): the 152 input transforms alone keep
  WickBook a little behind stock unless the rotation is folded into the previous layer (6.1). Writing faster than stock
  at the same bytes is not on the table for this format; equal is the best case. All of this is unproven in our lab, as
  we have yet to test.
- **A standing gate.** The kit should stop and flag any run whose measured token time is more than twice the predicted
  one, the same way the quality sanity gate (WickBook at Q4_K_M's size within 2 times stock) stops bad coding. Lamplight's
  test now fails if any part runs on the processor, which covers this particular fault.

**Reading a prompt is limited by arithmetic, not bytes.** With 512 tokens a batch, each weight is used 512 times, so the
weight bytes barely matter. Lamplight's prompt path for WickBook decodes each coded part to fp16 (or q8_0) in memory,
then runs the ordinary product. That decode is extra memory traffic for every batch:

    extra per token  ≈  W_coded x bytes_decoded x 2 (write, then read)  /  (BW_eff x 512)

with W_coded = 2.81 billion weights. Stock IQ2_XXS reads its prompt at 7,321 t/s (137 us a token).

| Prompt path | Extra per token (BW_eff 500 to 650 GB/s) | Predicted t/s | Times stock | Measured |
|---|---|---|---|---|
| Decode to fp16 (2 bytes a weight) | 34 to 44 us | 5,540 to 5,870 | 0.76 to 0.80 | 2,175 (parts on the processor) |
| Decode to q8_0 (1.06 bytes a weight) | 18 to 23 us | 6,250 to 6,470 | 0.85 to 0.88 | 2,350 (same fault) |
| Gate | | 6,955 | 0.95 | |
| Stretch goal | | 8,785 | 1.2 | |

*Measured* in the recheck (parts on the card, default path): **6,105 t/s, 0.85 times** stock's 7,207, inside the
predicted 0.76 to 0.88. So, as predicted, with the placement fixed decode-then-multiply falls short of the 0.95 times gate (by 7 to 20%). Passing it needs a product that
reads the indices directly inside the int8 tile loop, as stock's own quantized product does, with WickBook's lighter
arithmetic per weight (6.1) as the hoped-for edge.

**Built and measured (8 December):** Lamplight rebuilt the WickBook prompt path that way: indices read straight into the
int8 tile loop, with no unpack step. Our predicted range for it, on the A40 at 512-token batches: the unpack traffic
(18 to 44 us a token) goes away, the input transform adds under 1 us a token, and what is left is the tile loop itself.
If that loop costs what stock IQ2_XXS's does, about 7,300 t/s (1.0 times); if a book lookup per 4 weights is as much
lighter than IQ2_XXS's grid, sign and sub-block work as the trellis file was on the home PC (1.16 times), about 8,500
t/s. So we expect **6,600 to 8,800 t/s, 0.9 to 1.2 times stock**: the 0.95 times gate sits near the low end, so it
should pass unless the loop is slower than stock's; the 1.2 times stretch goal sits at the very top. The low end allows for 13 width code paths and bit reads that cross bytes. *Measured* (A40, Lamplight `f37a4c46`, 3 runs
each): fused int8 path **7,047 ± 145 t/s against stock's 7,338 ± 210, 0.96 times**: inside the predicted range at its low
end, and over the 0.95 times gate by less than the run-to-run noise. The q8 decode path read 5,619 (0.77 times) and the
default path 5,862 ± 705 (0.80 times), both inside the decode-then-multiply prediction. Output unchanged (KLD against the
twin 0.00008, same top 99.43%). The prompt gate must still be checked on the home PC's 5070 Ti. The predicted numbers
assume the ordinary product costs the same as stock's, and are unproven in our lab, as we have yet to test.

**Lookup tables (6.3).** For a book of `2^b` entries of `d` weights and a part of `K` inputs and `N` outputs:

    table bytes per token     =  (K / d) x 2^b x 4             (fp32 entries)
    building the table        =  K x 2^b multiply-adds
    the ordinary product      =  N x K multiply-adds
    the table product         =  N x K / d table reads and adds
    building / ordinary       =  2^b / N

For d4b8 at K = N = 5,120: a 1.3 MB table and a build cost of 5% of the ordinary product. For d4b12: 21 MB and 80%. The
same lines say when the table pays: small books, and parts with many outputs.

## 7. Results

### 7.1 The stock baseline

*Measured*, Qwen3.5 4B Heretic, rental L40S, wikitext-2, KLD against BF16, mean (source
`wick-tree-stock__summary.txt`). Bits a weight are the stock file's bytes on the 152 coded parts divided by their
2.81 B weights.

| Stock type | Bits a weight (coded parts) | Mean KLD | Same top word |
|---|---|---|---|
| IQ1_M | 1.81 | 1.066 | 57.8% |
| IQ2_XXS | 2.10 | 0.563 | 68.6% |
| IQ2_XS | 2.34 | 0.408 | 72.3% |
| IQ2_S | 2.40 | 0.367 | 73.5% |
| IQ2_M | 2.63 | 0.265 | 77.6% |
| Q2_K | 2.88 | 0.251 | 78.3% |
| IQ3_XXS | 3.05 | 0.152 | 82.8% |
| IQ3_S | 3.45 | 0.103 | 85.8% |
| IQ3_M | 3.51 | 0.102 | 86.0% |
| Q3_K_L | 4.07 | 0.088 | 86.6% |
| IQ4_XS | 4.26 | 0.042 | 90.5% |
| Q4_K_M | 4.78 | 0.034 | 91.5% |
| Q5_K_S | 5.50 | 0.019 | 93.6% |
| Q5_K_M | 5.65 | 0.018 | 93.8% |

Other stock rows from the same run (mean KLD): Q8_0 0.003, Q6_K 0.006, Q3_K_M 0.089, Q2_K_S 0.307, IQ1_S 1.485.

### 7.2 WickBook on Qwen3.5 4B Heretic, real kernel

*Measured* 7 December, rental (4 x A40), Lamplight PR 79 at `52679634c` on CUDA, Bob kit `cdeefabf`, KLD against BF16 on
32 chunks of 2,048 (source `wickbook/results/full-run-2026-12-07.md`; the run cost $3.69). Arms: **WB-R** width per
128-row tile (the Lab planner), **WB-T** width per part, **WB-U2** 2 bits everywhere, **WB-A** byte-aligned widths only
(2, 3, 4, 6 bits, per tile). WB-x-<T> spends exactly stock type T's coded bytes, and every other tensor is copied from
the stock file, so each pair differs only in the 152 coded parts. Stock rows are this run's own.

**At IQ2_XXS's bytes (2.10 bits a weight):**

| File | Wiki mean | Wiki median | Same top | Tools mean | Tools median |
|---|---|---|---|---|---|
| Stock IQ2_XXS | 0.562 | 0.349 | 68.5% | 1.074 | 0.492 |
| WB-R (per tile, Lab planner) | 0.611 | 0.308 | 68.2% | 0.978 | 0.371 |
| WB-T (per part) | 0.614 | 0.311 | 68.4% | 0.973 | 0.373 |
| WB-U2 (2 bits everywhere, 2.01 bits) | 0.390 | 0.192 | 74.4% | 0.740 | 0.240 |
| **WB-A (aligned widths)** | **0.342** | **0.168** | **75.6%** | **0.692** | **0.208** |
| *WICK-2, for reference (round 1, other run, L40S)* | *0.336* | *0.172* | *75.6%* | *0.781* | |

**Across sizes, mean wiki KLD** (WB-A and WB-R at each stock type's exact bytes):

| Size of | Bits | Stock | WB-A | WB-R |
|---|---|---|---|---|
| IQ1_M | 1.81 | 1.087 | (under 2 bits) | 0.845 |
| IQ2_XXS | 2.10 | 0.562 | **0.342** | 0.611 |
| IQ2_XS | 2.34 | 0.407 | **0.278** | 0.501 |
| IQ2_S | 2.40 | 0.360 | **0.265** | 0.472 |
| Q2_K | 2.88 | 0.245 | **0.200** | 0.378 |
| IQ3_XXS | 3.05 | **0.148** | 0.189 | 0.364 |
| IQ3_S | 3.45 | **0.096** | 0.175 | 0.304 |
| Q3_K_M | 3.78 | **0.090** | 0.161 | 0.263 |
| IQ4_XS | 4.26 | **0.037** | 0.140 | 0.191 |
| Q4_K_M | 4.78 | **0.029** | 0.080 | 0.111 |
| Q5_K_M | 5.65 | **0.011** | 0.024 | 0.022 |

The owner's ladder (WB-R at set bits, mean / median wiki): 1.6 bits 1.071 / 0.621, 1.75 bits 0.890 / 0.501, 2.06 bits
0.634 / 0.323, 3 bits 0.371 / 0.179, 4 bits 0.239 / 0.109, 6 bits 0.008 / 0.003 (stock Q6_K at 6.56 bits: 0.006).

What it says:

- **The format works at about 2 bits; the planner does not yet.** With aligned widths WickBook drifts 39% less than
  stock IQ2_XXS (mean) at the same bytes, level with WICK-2 on wikitext and 11% lower on tool work (WICK-2 is from
  another run, so that comparison is indicative). Uniform 2 bits alone beats stock by 31%.
- **Finer planning hurt.** WB-R and WB-T lost to uniform 2 bits at every size up to about 4.5 bits, because the Lab
  planner (input side only, every row and part weighed the same, section 4) underrates 1.5-bit damage and moved 40% or
  more of the weights there. WickTrim's output-side weighting is the obvious fix; untested.
- **From 3 bits up, stock wins**, by a widening margin (Q4_K_M's bytes: 0.029 against 0.080). Stock's rounding with an
  importance matrix is strong there, and 2-weight books at 3.5 to 6 bits look weaker than per-block scalar codes. Only
  at the top (5.6 to 6 bits) do the two come close.
- **Below 2 bits**, WB-R beat stock IQ1_M (0.845 against 1.087), but no aligned arm exists there (its narrowest width
  is 2 bits), so the 1.6 to 1.9 bit range rests on the weak planner.

**Also running: the full WickTrim ladder** (separate rental, 3 x A40, from 7 December 5:53 PM): the 12 WQH sizes not yet
made, each as STOCK, WICK and HEAL-WICK, built on Lamplight `e8a2bcb`. **PENDING.**

### 7.3 Healed against unhealed

A heal tunes only a coded file's scales and norms (never its codes) toward the full model's odds, on chats from tuning
jobs the model passed (never the held-out jobs). *Measured* on WickTrim, Qwen3.5 4B Heretic (rental: source
`4b-wicktrim-kld.tsv`; jobs: `4b-wicktrim-jobs-vs-frame.md`; home PC: 3 December runs):

| Measure | WICK, size 2 | HEAL-WICK, size 2 | Change | WICK, size 1.6 | HEAL-WICK, size 1.6 | Change |
|---|---|---|---|---|---|---|
| Mean KLD, wikitext (rental) | 0.336 | 0.321 | -4.5% | 0.606 | 0.566 | -6.6% |
| Median KLD, wikitext (rental) | 0.172 | 0.178 | +3.5% | 0.334 | 0.331 | -0.9% |
| Same top word (rental) | 75.6% | 76.0% | +0.4 pt | 68.2% | 69.3% | +1.1 pt |
| Mean KLD, tool work (rental) | 0.781 | 0.613 | -21.5% | 1.005 | 0.786 | -21.8% |
| Mean KLD, wikitext (home PC) | 0.337 | 0.323 | -4.2% | | | |
| Mean KLD, tool work (home PC) | 0.782 | 0.619 | -20.8% | | | |
| Held-out jobs passed, of 65 (one round) | 19 | 23 | +4 | | 4 of 50 run | |

What this says, and what it does not:

- **The heal helps most on what it practised.** It was healed on tool-work chats, and drift on tool work fell by about
  a fifth at both sizes, against about 5% on wikitext. The earlier Qwen3-4B heals showed the same pattern.
- **It moves the tail, not the middle.** The mean fell while the size 2 median rose slightly (0.172 to 0.178). The heal
  seems to fix the tokens that were worst, at a small cost to typical ones. That reading is ours, from two numbers; the
  per-token spread has not been studied.
- **The job gain is inside the noise.** One round of 65 jobs swings by up to 9 between identical runs, so 19 against
  23 is a hint, not a result.
- **Rental and home PC agree** on the size 2 pair to within 0.002 on wikitext and 0.006 on tool work.
- **PENDING:** tonight's run measures HEAL-WICK-2 against WICK-2 again, chunk by chunk (32 paired chunks, mean
  difference and its standard error), which says whether the wikitext gap is larger than the noise between chunks.
  WickBook has no heal yet, so it is compared unhealed against unhealed, and against HEAL-WICK-2 as the shipping bar.

### 7.4 What we expected before the result, and what happened

- *BOOK-R beats BOOK-T, and BOOK-T beats BOOK-U2.* **Wrong.** R and T tied, and both lost to uniform 2 bits.
- *BOOK-R at 2.06 bits is no worse than WICK-2.* **Wrong for R** (mean 0.611 against 0.336), **right for the aligned
  arm**, which nobody predicted (0.342 wiki, 0.692 tools).
- *True drift over planner estimate stays near 1.* **Not measured**: the Lab program does not report it.

## 8. Limits and what is untested

- **One model, one run.** The ladder is one run on one 4B model (A40 cards); no seeds were repeated in it.
- **The planner that ran is not the designed one.** It lacked output-side weighting (section 4), so the per-tile idea
  itself is not yet fairly tested.
- **Speed is short of its gate.** With Lamplight's placement fix, writing is 0.57 times and prompt reading 0.85 times
  stock IQ2_XXS (gate 0.95). Both match section 6.4's predictions. The fused int8 prompt path reads at 0.96 times (A40), a narrow pass; writing is the gap left.
- **Loses to stock from 3 bits up** in this run.
- **One small dense model.** Every planned number is on a 4B dense model. Mixture-of-experts experts keep the base type
  in version 1; per-expert tiles come with Qwen 4 35B.
- **No full WickTrim ladder yet.** WickTrim has been measured at two sizes only (IQ2_XXS's and IQ1_M's bytes). The
  rental tree run of 3 to 4 December measured every stock type but made no WickTrim files (its heal step had no lesson
  text). A full WickTrim ladder, healed and unhealed, is planned so the release can list both ladders side by side.
- **LDLQ, not YAQA.** In our 0.6B tests YAQA beat LDLQ by 10 to 21% once it had enough text and damping. WickBook does
  not use it yet.
- **Books are not healed yet.** The design trains book values during the heal (indices fixed). The format stores books
  per part so a heal changes only their values; the heal itself is not built.
- **The planner sees part of `H_out`.** Cross-tile error terms are ignored; the true-over-estimate column checks it.
- **Text closeness is not job success.** On a 4B model, a file 31% closer on text passed 2 fewer of 65 held-out jobs,
  and the best 2-bit WickTrim file kept only 49% of the full model's passes. WickBook's KLD will not say how it does on
  jobs.
- **Single runs.** The seed spread measures the coding's own noise, not the run-to-run noise of the whole pipeline.
- **Our implementations.** LDLQ, the k-means books and the NARIQ comparison row are our builds from papers.

## 8.1 Proposals that answer these limits (owner, 7 December; untested)

1. **Train on job outcomes, not only on closeness.** At size 2 the heal cut tool-work drift by about a fifth, yet
   held-out passes moved only from 19 to 23 of 65, inside one round's noise. Matching next-token odds is not enough on
   its own. The proposal: after the heal, a short reinforcement pass (GRPO-style) graded by whether tool jobs pass,
   with the loss counted only on tokens the model chose itself (the same mask as the statistics in section 3), never on
   held-out jobs. Whether this carries text closeness over to job success is the open question; it is a hypothesis.
2. **Heal the books themselves.** With every tile's indices fixed, only the book values `E_b`, the book scales, the row
   scales and the norms are trained. The trained values are exactly what the file stores, so no fresh rounding of
   weights happens after training, unlike healing a trellis or K-quant file, whose codes cannot move. One small gap
   remains in version 1: book entries are int8 with one fp32 scale a book, so trained entries are rounded to int8 when
   written (at most half a step in 254 of the book's range). The plan is to close it without leaving int8: train the
   books knowing they will be rounded (round in the forward pass, pass gradients straight through), so trained values
   already sit on the int8 grid. fp16 books would also close it, but would give up the int8 dot-product fast path for a
   gain that is small next to the gaps between book entries; the check has now run (*measured*, WB-R plan at IQ2_XXS's bytes, all else equal):
   float books gave mean wiki KLD 0.599 against int8's 0.614 (2.4% lower), median 0.310 against 0.312, tools mean 0.952
   against 0.966. So int8 rounding of the books costs about 1 to 2%: small, but not nothing, and a rounding-aware heal
   should recover most of it. The book heal is designed, not built.
3. **Qwen 4 35B: hit the two largest pieces at once.** The routed experts (about 57% of the weights) and the word-pair
   table (about 36%) are where the bytes are. 0-bit cuts or folding of rarely used experts, per-expert tile widths for
   the rest, and WickBook on the 128-wide table rows (about 11.5 GB down to about 5 to 7.7 GB) together act on both.
   See section 10 for the build order.

## 9. Release gates

WickBook is published, quantizer included, only if it passes these, in order. Status on 7 December: gate 1 passes only
for the aligned arm (mean 0.342 against WICK-2's 0.336 on wiki, a tie, and better on tools; same-run WICK-2 not
measured); gate 3 fails (0.30 times).

1. **Quality, fake quant (tonight).** The best arm, on every seed, at or below WICK-2 from the same run on both wikitext
   and tool-work mean KLD. Passing means "worth a kernel and a heal", not "the format wins".
2. **Quality after the heal.** At or below HEAL-WICK-2 (home PC means: 0.323 wiki / 0.619 tools). The design's earlier
   gate of 0.13 was set against the rental *median*; the home PC reports means, so the same-run controls decide.
3. **Speed.** Prompt reading at least 0.95 times IQ2_XXS on the RTX 5070 Ti (owner, 8 December); over 1.2 times is a
   stretch goal, not a gate.
4. **In the app.** A person runs a WickBook file in Lightsmith and says it works.

## 10. Next: mixture-of-experts models and other targets

Untested, in the order we expect to build it:

1. **Per-expert tiles.** Each expert is one WickBook part, laid out `[K, N, n_expert]` as Lamplight's trellis experts
   are, so the planner can give busy and rare experts different widths.
2. **WickTrim's 0-bit cuts inside WickBook.** Add "cut" as the zero-byte rung of each expert's ladder, so one plan
   picks cuts, expert widths and tile widths under one byte budget (section 5.2).
3. **The word-pair table of Qwen 4** (20.5 B weights, 128-wide rows, 11.5 GB today). Its rows fit WickBook's tile
   layout exactly: about 5 GB at 2 bits, about 7.7 GB at 3. It is looked up, not multiplied, so the planner needs a
   different measure of what each row is worth (how often rows are read, for a start), and Lamplight must learn to
   read a coded table.
4. **A short Qwen 4 35B test rental** to measure real cost before the full run.

Other models we plan to try, all untested:

- **Haru-4B (voice).** WickBook the language backbone only; keep the audio parts (encoders, decoders, codec) at high
  precision, since small errors there are heard directly.
- **Ergo (1.1T total, 55B active, 256 experts).** WickTrim's 0-bit cuts plus merging similar experts to bring it within
  reach of a home PC, with WickBook on what is kept. No llama.cpp or Lamplight support for Ergo yet.

## 11. Reproduce

    # study kit (home PC, Windows): app/model-lab/forge/pod/trellis/book/
    powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin folder> [-Wick <folder>] [-Seeds 2]

    # format check, any machine with numpy: app/model-lab/specs/squeeze/
    python wb_format.py check   --wb ../wickbook/test/tiny-wb.gguf
    python wb_format.py dequant --wb ../wickbook/test/tiny-wb.gguf --out twin.gguf

## Credits

WickBook builds on others' work: randomised Hadamard incoherence and LDLQ from QuIP and QuIP# (Chee et al., 2023;
Tseng et al., 2024), the learned-book refit from GPTVQ (van Baalen et al., 2024), the drift estimate and output-side
statistics from YAQA (Tseng et al., 2025), trellis codes from QTIP (Tseng et al., 2024), per-part widths from NariQ
(2026), table-lookup products from LUT-GEMM and T-MAC, and the GGUF format and quantisation types of llama.cpp (ggml-org, MIT licence).

## References

- Chee, J., Cai, Y., Kuleshov, V. and De Sa, C. (2023). QuIP: 2-Bit Quantization of Large Language Models With
  Guarantees. arXiv:2307.13304.
- Frantar, E., Ashkboos, S., Hoefler, T. and Alistarh, D. (2022). GPTQ. arXiv:2210.17323.
- Kim, D. (2026). NariQ: Sub-3-Bit Quantization for Long-Horizon Agentic Tasks. arXiv:2611.26157. Its claims are
  unproven in our lab, as we have yet to test.
- Tseng, A., Chee, J., Sun, Q., Kuleshov, V. and De Sa, C. (2024). QuIP#. arXiv:2402.04396.
- Tseng, A., Sun, Q., Hou, D. and De Sa, C. (2024). QTIP. arXiv:2406.11235.
- Tseng, A. et al. (2025). Model-Preserving Adaptive Rounding (YAQA). arXiv:2505.22988.
- Park, G. et al. (2022). LUT-GEMM: Quantized Matrix Multiplication based on LUTs for Efficient Inference in Large-Scale
  Generative Language Models. arXiv:2206.09557.
- Wei, J. et al. (2024). T-MAC: CPU Renaissance via Table Lookup for Low-Bit LLM Deployment on Edge. arXiv:2407.00088.
- van Baalen, M. et al. (2024). GPTVQ: The Blessing of Dimensionality for LLM Quantization. arXiv:2402.15319.
- llama.cpp (ggml-org). https://github.com/ggml-org/llama.cpp

## Where each number comes from

| Claim | Source |
|---|---|
| Section 1 table (means, medians, tool work) | `4b-wicktrim-kld.tsv`, quoted in docs/papers/quantization-on-a-budget.md table 5 (branch claude/project-thread-c57oul) and specs/kld.md |
| Section 7.3 heal table | `4b-wicktrim-kld.tsv` (table 5 of the budget paper), `4b-wicktrim-jobs-vs-frame.md`, home PC runs of 3 December |
| Section 7.1 stock ladder, coded bytes | `wick-tree-stock__summary.txt` (Models project files) |
| Home PC means (WICK-2, HEAL-WICK-2, IQ2_XXS, Q3_K_M) | dissertation 6.11; Models notes of 3 December |
| 5070 Ti read speeds | dissertation 6.11 |
| L40S speeds (8.1K vs 15.5K read, 247 vs 266 write) | rentals handoff notes of 3 December (Models project uploads) |
| Gaussian errors 0.098 / 0.095 / 0.069 | dissertation 6.12 (processor check, 4 December) |
| Lloyd-Max 0.118, limit 0.0625 | textbook theory for a unit Gaussian at 2 bits, not measured |
| Section 6.2 full-run table, 7.2, 7.4, 8.1 int8 check | `wickbook/results/full-run-2026-12-07.md` (Models project files), WickBook full run, 7 December |
| Fused int8 prompt speeds (8 December) | `wickbook-speed2__8a9410c4.tgz` (Models project files): 1 x A40, Lamplight `f37a4c46`, 3 runs each |
| Recheck speeds in 6.2 and 6.4 (8 December) | `wickbook-speed__c5ed0a06.tgz` (Models project files): 1 x A40, Lamplight `8e2f916a8`, Bob kit `c5ed0a06` |
| Section 6.2 canary checks and speeds | WickBook canary 1 report (1 x L40S, Lamplight PR 79 at 5ece0ac8), relayed in the Models thread "Get WickBook running", 7 December |
| Speed math in 6.4 | A40 data sheet (696 GB/s); op timings and token speeds from the full run; coded bytes from the WickTrim tree kit's size log; placement fault from Lamplight `8e2f916a8` |
| Lookup-table sizes in 6.3 | arithmetic: (5,120 / 4) groups x 2^bits entries x 4 bytes |
| Reference product matches dequant to 1e-7 | FORMAT.md, `wb_format.py check` on tiny-wb.gguf |
| Method details (k-means rounds, damping, sample size, planner) | `wickbook_quant.py` in the study kit |
