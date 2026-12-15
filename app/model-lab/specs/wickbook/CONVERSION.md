# WickBook conversion: filling the free word-table rows cheaply

Status: **not ready** (`ready: false`). Spec only; nothing built, nothing measured in our lab.

New WickBook converts the unused part of Qwen 4's per-layer word-pair table into new capacity for code, tools and
structure. This note specifies the cheap way to fill those rows: a one-pass **conversion**, not a multi-epoch
distillation. It is the table analogue of our forward tune (see [../fwtune.md](../fwtune.md), FWSP).

## The table, as it really is

From Qwen 4's own config and the Lamplight reader (`src/models/qwen4exp.cpp`):

- One learned row (128 values) is added to the hidden state at layer 2 (`ple_layer_ids = [2]`), picked by a hash of
  the last 2..n tokens. There are 16 hash heads (8 for 2-grams, 8 for 3-grams); the full table is 160,003,584 rows,
  about 10 million per head. The hash runs host-side and resets on end-of-sequence.
- Because the row is picked by hash, not by language, English or code text never reaches a row that only non-Latin
  text happens to hash into. That non-Latin-keyed space, plus never-hit (dead) buckets, is the **free set** - about
  8.5B of the table's 20.5B weights.

## What "without breaking anything" means

Two hard rules keep the conversion from touching behaviour we rely on:

1. **Only write free rows.** A tokenizer/forward occupancy pass over a Latin + code corpus marks every bucket a
   real run hits. The rows code already uses - number n-grams, common ASCII-symbol n-grams, English structure - are
   **live** and are never overwritten; overwriting them is the only thing that would break the model. We write only
   rows the occupancy pass leaves unhit. A **second hash** routes code n-grams into those free rows without colliding
   with the live ones.
2. **Zero-init gate.** The new contribution is `h = h + gate * proj(row)`, with `gate` starting at 0. Before and during
   the fill the model is bit-for-bit stock. A fill is blended in and **kept only if drift and the held-out jobs
   improve**; otherwise the gate returns to 0 and the file is exactly stock again. This is the same keep-gate as the
   forward tune: wiki drift is measured last and never used to choose.

## The conversion pass, cheapest first

All three use one pass over a code corpus and cost far less than teacher distillation.

1. **Pure remap (no gradients).** For each free bucket, set its row from the model's own existing representation of that
   n-gram's tokens - a fixed projection of the stock input embeddings of the constituent tokens. One pass enumerates
   which buckets occur; the fill is algebra. Literally a conversion.
2. **Forward pass + closed-form fit (default arm).** Run the corpus through the model once, forward only, and per free
   bucket accumulate the hidden-state correction the layer-2 residual wants at that position. Solve each row by
   least-squares / ridge from those sums. No multi-epoch training; one pass plus a linear solve.
3. **One gradient-accumulation pass.** If forward-only plateaus, do a single backward pass accumulating gradient only to
   the free rows, the gate and the projection, then take one additive step. One epoch, not the full lesson corpus.

Collisions: several n-grams can hash to one free row, so a filled row is the average over the n-grams that share it.
That is acceptable only while the collision rate is low; the sizing count (see below) is the first check that it is.

## Sizing check (prerequisite)

Before filling, confirm the free rows are not already crowded. A distinct-n-gram count on our code corpus (about 20.3M
tokens, stand-in tokenizer) gave hundreds of thousands to a few million common code n-grams against roughly 66 million
free rows - comfortable headroom. The real figure needs a pass with Qwen 4's own tokenizer and hash constants on the
home PC; the sizing count is first-order, not a measured collision rate. Unproven in our lab, as we have yet to test.

## Inference cost

Near-stock, and this is the main reason to do the capacity gain as a table conversion rather than a codebook. At run
time:

- A row is **looked up and added**, not multiplied through. The filled free rows reuse Qwen 4's existing per-layer
  table path (`h = h + row` at layer 2) - the same lookup the model already does - so there is no new hot-path kernel
  and no decode-then-multiply. This is the opposite of the old codebook WickBook, whose custom kernel wrote at about
  0.57x stock.
- The only additions over stock are (a) a second hash to index the free rows (a few integer ops per token, host-side,
  like the hash already there) and (b) a small learned projection `proj` and a scalar gate. If `proj` is identity or
  diagonal it is a 128-wide add; if it is a small 128x128 matrix it is one tiny matmul per layer-2 token, negligible
  against the ~3B active parameters.
- **Memory is reused, not grown.** The non-Latin rows already exist in the file; we repurpose them. The table's bit
  budget stays under WickTrim's plan (hot free rows at higher bits, cold at IQ2), so the file can be size-neutral or
  smaller - no extra VRAM for the rows themselves.

Predicted prompt and write speed within noise of stock; the second-hash host work and the `proj` cost must be measured
on a real card before the claim stands. Unproven in our lab, as we have yet to test.

## The honest limit

A conversion pass makes the model stop being surprised by code's number, symbol and structure n-grams and reuse what
it already half-knows; it restores and sharpens behaviour. Like the forward tune, it **cannot install knowledge the
backbone never had**. So the conversion pass is the cheap first fill, and real lesson distillation is the expensive
top-up, run only where the cheap pass stops paying. That ordering is where most of the lesson budget is saved.

## Arms to compare (all off by default)

- CONV-REMAP: tier 1 above.
- CONV-FIT: tier 2 (default).
- CONV-GRAD1: tier 3.
- Baseline: stock (gate 0), to confirm each arm only ever helps or rolls back.

### Drift: where it is allowed, where it is not

The conversion **will** drift the model - that is the point on code. The gate's job is to keep only the drift we want
and reject the rest. Drift is two kinds:

- **Wanted drift**: on code / tool / structure tokens, whose n-grams the second hash newly routes into filled free
  rows. Here output *should* change, and we want it to improve.
- **Unwanted drift**: on everything else (English prose, the 65 held-out jobs, general knowledge). Stock text keeps
  hitting the live rows, which we never touch, and does not reach the filled free rows, so in principle its output is
  unchanged. In practice a filled row changes the layer-2 hidden state and can ripple, so we never assume zero; we
  measure it.

Gate for any arm, applied in this order, all required:

1. **Gate 0 is identical to stock**, token for token. (Structural guarantee, not a measurement.)
2. **Unwanted drift must not rise.** Held-out stock-text drift and the 65 held-out jobs must be no worse than stock
   (paired, within noise). An arm that improves code but drops the side tests is rejected - this is the guard against
   the drift you are worried about.
3. **Wanted drift must improve.** Calib / code-job drift must fall.
4. **Wiki drift measured last**, reported, never used to choose.

To bound the ripple in step 2, the fill magnitude per row is clamped (as the forward tune clamps its gains), and the
gate itself is trained/annealed so the contribution turns on gradually rather than as a step.

## Open items

- The occupancy pass and free-set definition as a Lab step (needs Lamplight to expose per-head bucket hits).
- The second-hash routing for code n-grams into the free set (builds on Lamplight's row-mask loader, PR 83).
- A tiny-model proof of CONV-FIT end to end before any rented run.
