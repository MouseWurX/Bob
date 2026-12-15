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

Gate for any arm, in order: identical-to-stock at gate 0 (token for token); then calib/held-out-job drift must fall;
wiki drift measured last and reported, never used to choose.

## Open items

- The occupancy pass and free-set definition as a Lab step (needs Lamplight to expose per-head bucket hits).
- The second-hash routing for code n-grams into the free set (builds on Lamplight's row-mask loader, PR 83).
- A tiny-model proof of CONV-FIT end to end before any rented run.
