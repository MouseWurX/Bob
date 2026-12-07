# WickBook: Learned Code Books, Planned to the Byte

### A technical report on MouseWurX's own low-bit weight format: what it is, how it is made, how it compares, and what is still unmeasured

**MouseWurX Models** · Draft, 7 December 2026 · Companion to [FORMAT.md](FORMAT.md) (the file format, for engine builders)

> **Status: private draft, release-gated.** This report ships with WickBook's public release only if WickBook passes its
> gates (section 9). Every number marked *measured* comes from a named result file. Sections marked **PENDING** wait for
> the 4B ladder run on the home PC (started the evening of 7 December, full table expected about 8 AM on 8 December,
> Edmonton time). No WickBook file has been measured on a real model yet. Where this report says what WickBook should do,
> that is design intent: unproven in our lab, as we have yet to test.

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
- **Where it stands.** The format, a reference decoder and a test file are done and checked. The quality study on a real
  model runs tonight. A fast kernel in our engine (Lamplight) does not exist yet, so speed is unmeasured.
- **The honest risk.** On random numbers, our 4-weight tables lose to trellis codes at 2 bits (error 0.098 against
  0.069). WickBook only wins if the planner and real weight shapes win that gap back. Tonight's run tests exactly that.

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

No WickBook kernel exists yet; FORMAT.md is with Lamplight. What follows is the cost model, not a measurement.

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

**Gate:** a WickBook file must read prompts at least 1.2 times as fast as the same model at IQ2_XXS on the home PC
(RTX 5070 Ti, Windows, CUDA). For reference, *measured* on that card: IQ2_XXS 10,726 tokens a second, trellis WICK-2
12,461 (1.16 times). On a rented L40S with an earlier build the same trellis file read at about half IQ2_XXS's speed,
so the gate must be checked on more than one card.

**PENDING:** kernel speed, reading and writing, against IQ2_XXS and WICK-2. Needs Lamplight's kernel.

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

### 7.2 WickBook on Qwen3.5 4B Heretic: **PENDING**

The home PC run (Lamplight's `llama-perplexity`, same reference `.kld` as the 3 December runs there, 2,048-token
context) reports **mean** KLD on wikitext and on held-out tool-work chats, same top word, and true drift over planner
estimate, for:

- the four arms at 2.06 bits, with WICK-2, HEAL-WICK-2 and stock IQ2_XXS measured again in the same run;
- the winning arm again with other rotation signs and k-means starts (spread over seeds);
- BOOK-R at 1.6, 1.7, 1.75, 1.8, 1.9, 2.2, 2.4, 2.6, 2.8, 3.0, 3.3, 3.6, 3.8, 4.0, 4.4, 4.8, 5.2 and 6.0 bits.

For comparison on the same machine (*measured* 3 December, means): WICK-2 0.337 wiki / 0.782 tools, HEAL-WICK-2
0.323 / 0.619, stock IQ2_XXS 0.559 / 1.121, stock Q3_K_M 0.0895 / 0.648.

The home PC's means are compared with home PC means only. The rental table in 7.1 used the same settings and agrees
with the home PC on the rows both measured (IQ2_XXS 0.563 rental, 0.559 home), so the WickBook ladder will be drawn
against it, with that caveat.

These are fake-quant numbers: coded weights stored back as BF16, so they show the format's quality, not its speed. They
are the best case for the rotation (the real kernel adds one fp16 rounding of the rotated input).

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

### 7.4 What we expect, stated before the result

Written before the run, so the result can prove it wrong:

- BOOK-R beats BOOK-T, and BOOK-T beats BOOK-U2, at 2.06 bits (finer planning helps).
- BOOK-R at 2.06 bits is no worse than WICK-2 (mean 0.337 on the home PC). Not certain: section 5.1's gap says trellis
  starts 42% ahead on random data.
- True drift over planner estimate stays near 1 (the block-diagonal view is close enough).

## 8. Limits and what is untested

- **Nothing measured on a real model yet.** The format and reference decoder are checked on a tiny random model only.
- **No kernel, so no speed.** All of section 6 is a cost model.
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

## 9. Release gates

WickBook is published, quantizer included, only if it passes these, in order:

1. **Quality, fake quant (tonight).** The best arm, on every seed, at or below WICK-2 from the same run on both wikitext
   and tool-work mean KLD. Passing means "worth a kernel and a heal", not "the format wins".
2. **Quality after the heal.** At or below HEAL-WICK-2 (home PC means: 0.323 wiki / 0.619 tools). The design's earlier
   gate of 0.13 was set against the rental *median*; the home PC reports means, so the same-run controls decide.
3. **Speed.** Prompt reading at least 1.2 times IQ2_XXS on the RTX 5070 Ti.
4. **In the app.** A person runs a WickBook file in Lightsmith and says it works.

## 10. Next: mixture-of-experts models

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
(2026), and the GGUF format and quantisation types of llama.cpp (ggml-org, MIT licence).

## References

- Chee, J., Cai, Y., Kuleshov, V. and De Sa, C. (2023). QuIP: 2-Bit Quantization of Large Language Models With
  Guarantees. arXiv:2307.13304.
- Frantar, E., Ashkboos, S., Hoefler, T. and Alistarh, D. (2022). GPTQ. arXiv:2210.17323.
- Kim, D. (2026). NariQ: Sub-3-Bit Quantization for Long-Horizon Agentic Tasks. arXiv:2611.26157. Its claims are
  unproven in our lab, as we have yet to test.
- Tseng, A., Chee, J., Sun, Q., Kuleshov, V. and De Sa, C. (2024). QuIP#. arXiv:2402.04396.
- Tseng, A., Sun, Q., Hou, D. and De Sa, C. (2024). QTIP. arXiv:2406.11235.
- Tseng, A. et al. (2025). Model-Preserving Adaptive Rounding (YAQA). arXiv:2505.22988.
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
| Reference product matches dequant to 1e-7 | FORMAT.md, `wb_format.py check` on tiny-wb.gguf |
| Method details (k-means rounds, damping, sample size, planner) | `wickbook_quant.py` in the study kit |
