# Spec: quality dials (see where a model loses quality, part by part)

For Lightsmith's Lab. Written 8 December 2026 by the Models project, from the owner's ask the evening before: "I want
to watch this too, see where we lose quality on the model. It's a shame all of this can't be switches or dials we could
test." Specs only: Lightsmith builds the screen and the jobs, Lamplight builds the engine pieces
([LAMPLIGHT.md](LAMPLIGHT.md)). Data formats: [setting.schema.json](setting.schema.json),
[example-setting.json](example-setting.json), [example-pieces.json](example-pieces.json). The long job that fills
the cache: [dials-cache.json](dials-cache.json) (Lightsmith recipe contract, `ready: false`) and its draft program
[dials_cache.py](dials_cache.py). The quick-drift text, scoring with experts cut before Lamplight's A4 (the server
path, [cut_drift.py](cut_drift.py)) and what the assembler does with each piece: [SCORING.md](SCORING.md).

Nothing here is measured yet. Every time and size below is an estimate from our earlier runs: unproven in our lab, as
we have yet to test.

## The idea in one paragraph

Today every cut, squeeze or heal is one long job that ends in one file and one score. If a file loses quality we don't
know which part lost it. The trick that makes dials possible: WickBook's ladder already codes **every part at every
width once** (Bob PR 475, `lab_wickbook.py --stage ladder`). If we keep those coded pieces, plus each stock and trellis
type of each part, then **any setting of the dials is just a choice of pieces**. Putting a file together from pieces is
a copy, not a squeeze: seconds for a 4B. The quick drift test (Bob PR 472: 4 chunks) takes seconds more. So the person
moves a dial and sees the size and the quality change in about ten seconds, and the Lab can sweep one part at a time to
draw a map of where the quality goes.

## The dials

One plain control per thing (rule one: no options inside options). Every dial starts at the **base**: a stock type for
the whole model that the person picks (default Q8_0), so a fresh screen is a known-good file.

| Dial | Values | What it does to the file | Needs from Lamplight |
|---|---|---|---|
| **Bits, per part** | method (stock, trellis, WickBook) and bits | swaps that part's piece | stock and trellis: nothing new; WickBook: 0304 (Lamplight PR 79) |
| Bits, a whole group at once | the same, set on "all attention", "all feed-forward", "layer 12", ... | sets every part in the group; a part set on its own wins | as above |
| **Bits, per expert** | the same, per expert of a mixture-of-experts layer | swaps that expert's slice | A3 (0307, stock and trellis); A2 (0309, WickBook; not with A3 or A4 yet) |
| **Cut expert** (0 bits) | on / off, per expert | the router never picks it | none for testing (0001 expert mask, live); A4 (Lamplight 0308) scores it exactly and saves the memory |
| **Merge expert** | into: another expert of the same layer | the target's weights become the mass-weighted mean of both; the source is cut | none beyond cut; the merged piece is coded on demand |
| **Word-pair table, by row tier** | method and bits per tier (busiest rows, middle, rare) | swaps each tier's rows | A5 (0310) |
| **Word-pair table, rows kept** | 1 to 99% (busiest first) | the other rows read as zeros, set at load with no new file | A11 (0305, PR 83: `LLAMA_TABLE_KEEP` + `LLAMA_TABLE_KEEP_TOP`) |
| **Token table and output head** | method and bits | swaps the piece | nothing new (stock); WickBook refuses a coded token table in v1 |
| **Heal** | on / off | uses a healed copy of exactly this setting, if one exists | none |
| **Knowledge lookup** | on / off | jobs run with or without the lookup tool | none |

"Part" means one weight matrix: `blk.N.attn_q`, `blk.N.ffn_down`, and so on (the 4B Qwen3.5 has 152 coded parts,
linear attention included). Methods per part:

- **Stock**: llama.cpp's own types, Q2_K to Q8_0 and the IQ types (IQ types made with the parent's importance matrix).
- **Trellis**: TRL2, TRL3, TRL4 from `lab_trellis.py` (Bob PR 473); runs on Lamplight 0139.
- **WickBook**: the 13 ladder widths, 1.5 to 3.0 bits a weight in quarter steps (4-weight books) and 3.5 to 6.0 in
  half steps (2-weight books) (`specs/wickbook/FORMAT.md` in Bob PR 475). A part's WickBook dial can
  also say **planned at N bits**: the WickBook planner spends N bits a weight on that part's 128-row tiles (different
  widths per tile), the same thing the full WickBook job does across the whole model.

Heal and the knowledge lookup are not pieces:

- **Heal** is a training run (minutes to hours, [../heal.md](../heal.md)), so it can't be live. With heal on, the screen
  shows the healed result if this exact setting (same hash, below) was healed before, and otherwise a "Heal this
  setting" button that queues the heal job. Healed copies are kept in the cache under the setting's hash. Heal only
  applies when every changed part is trellis or WickBook (stock parts have no scales to tune), as in heal.md.
- **Knowledge lookup** changes how jobs run, not the file. It has no effect on drift. With it on, the jobs tier runs
  with the knowledge lookup tool offered; off, without. The screen shows the jobs score for each state it has run.

## Three speeds of answer

| Tier | What | Time on the owner's 16 GB card, 4B (estimate) | When |
|---|---|---|---|
| **Predicted** | each part's error from the ladder (`ladder/<part>.json`, the Hessian-weighted error each width adds), summed | instant, no card | every dial move |
| **Quick drift** | assemble the file, load it on Lamplight, 4-chunk KLD against the parent ([../kld.md](../kld.md) settings, quick reference as in quick-check.md) | about 10 s: write 2 to 4 GB, load, 4 chunks at about 0.64 s each | about a second after the person stops moving dials |
| **Quick jobs** | the 12 quick-check jobs (Bob PR 472), knowledge lookup as set | about 20 to 30 minutes | on a button, never automatic |

Predicted numbers are an estimate and are shown as such (a light colour and the word "predicted"). Only measured drift
on Lamplight counts as a result (the owner's real-kernel rule: a fake-quant score is a side check only). The screen
always shows the exact size in bytes, which needs no test: it is the sum of the chosen pieces.

Stale answers are dropped: while a drift run is going, a new dial move cancels it and starts the new setting.

## The screen

Lightsmith designs it; the model side asks for these parts:

1. **The model map.** A grid: one row per layer, one column per part kind (attention q, k, v, out, gate, linear
   attention, feed-forward gate, up, down, experts, plus the tables as one row at the top). Each cell shows its
   current method and bits as text and is coloured by the **quality it costs** (below). Clicking a cell opens that
   part's dial. For a mixture-of-experts layer, the experts cell opens a second grid: experts across, with a cut and
   a merge switch and a bits dial per expert, coloured the same way, with each expert's REAP mass (how much it is used,
   Lamplight 0009) beside it.
2. **The totals bar**, always on screen: size (GB and bits a weight), predicted drift, measured drift with its ± and
   the base file's drift beside it, and the quick jobs score when one was run. Same-top-word % next to drift.
3. **The bar file.** As in quick-check.md: a stock file of the same size, measured the same way, so the person sees
   whether the dials beat stock at that size. The Lab finds the nearest stock size from the pieces it has.
4. **Save as file.** Writes the assembled GGUF with a name in our naming (method and bits), and the setting JSON beside
   it. From there it goes to the full checks like any made model.
5. **Undo and named settings.** Every measured setting is kept (hash, numbers). The person can name one, return to
   it, and compare any two side by side.

### The quality map (heatmap)

Colour is "how much drift this part adds", found three ways (the person picks one; the first is free):

| Map | How it is found | Cost for a 4B (estimate) |
|---|---|---|
| **Predicted** | ladder error of the part at its current setting, scaled so the sum matches the measured total | none |
| **Lower one** | from the current setting, drop one cell to a chosen low width (default WickBook 2 bits), measure, put it back; the added drift is the cell's colour | one quick drift per cell: 32 layers x 6 kinds = 192 cells, about 30 to 40 minutes |
| **Raise one** | the other way: from a low setting, raise one cell to the base, measure the drift saved | the same |

To keep sweeps short, a sweep runs coarse first (one run per layer, 32 runs, about 5 minutes; then one per kind, 6
runs) and the person drills into the layers that light up. Each sweep is one Lab job, restartable, and its numbers are
kept with the setting, so a map is drawn once. Lower one and raise one also check the predicted map: the screen shows
how well predicted matched measured (one number, the rank correlation), so we learn how far the free map can be
trusted.

**Not assumed:** that drifts add up. The totals bar shows the measured total of the setting, never the sum of cell
colours. How well cells add up is one of the things this screen will tell us.

## The cache (the pieces)

One folder per parent model. Pieces are filled lazily: the cache job ([dials-cache.json](dials-cache.json)) fills
the widths the person asks for, and a dial that needs a missing piece says so and offers to fill it.

    <lab>/dials/<model-sha256-16>/
      manifest.json               the parent: sha256, architecture, every part (name, shape, kind, layer, expert count)
      hess/<part>.pt              each part's input Hessian on the lesson text (WickBook --stage hess; reused)
      ladder/<part>.json          WickBook ladder errors: per width, the error of each 128-row tile (predicted map)
      pieces/stock/<TYPE>/<part>.bin           the part's bytes in that type, as llama-quantize wrote them
      pieces/trellis/<TRL2|3|4>/<part>.bin
      wickbook/                lab_wickbook.py's work folder, kept whole: ladder/<part>.json (the error of each tile
                               at each width), codes/<part>/<d4b8 ...>.pt (the codes; the assembler packs any tile
                               plan from them with wb_format.pack_part)
      pieces/merge/<layer>-<from>-into-<to>/   a merged expert, coded on demand, laid out as pieces/ above
      pieces.json                 index of every piece: path, bytes, GGUF type, sha256 (example-pieces.json)
      ref/quick.kld               4-chunk reference (quick-check.md: sliced from the 32-chunk one when it exists)
      ref/full.kld                32-chunk reference ([../kld.md](../kld.md))
      ref/bar/<TYPE>.json         quick drift and quick jobs of each stock bar file
      runs/<setting-sha256-16>.json      every measured setting: the setting, size, drift, same top, jobs, times
      healed/<setting-sha256-16>/        a healed copy's changed pieces (scales only)
      sweeps/<sweep-id>.json             a heatmap sweep: base setting, mode, width, one number per cell

Rules for the cache:

- **Keyed by the parent's sha256.** A different parent file (even another quant of the same model) is a different
  cache. Pieces are never mixed across parents.
- **Stock pieces come from whole-model llama-quantize runs**, one per type, with the same importance matrix, and the
  tensors are cut out of the result (the bytes of a tensor don't depend on its neighbours). That way a stock piece is
  byte for byte what a stock file has.
- **WickBook codes are kept per part and width**, so "planned at N bits" (different widths per tile) is put together
  from tiles of different widths without coding anything again. The planner reads only `ladder/*.json`.
- **Keep the ladder.** `lab_wickbook.py` deletes its `ladder/` and `codes/` folders when it finishes unless
  `--keep-work` is given. The cache job must pass it (or read the pieces out before cleanup).
- **Disk, estimated for a 4B (4.2 billion coded weights):** every WickBook width is about 44 bits a weight in total
  (1.5 + 1.75 + ... + 6), about 23 GB; the stock types Q2_K to Q8_0 and the IQ types about 25 GB; trellis about 5 GB.
  About 55 GB for everything; most people will fill only a few widths. For Qwen 4 35B (about 57 billion weights)
  everything would be about 650 GB, so there the cache fills only what is asked, and the coarse groups first.
- **Where it is made.** Filling WickBook and trellis widths is the long part (the ladder of a 4B is hours on one L40S),
  so the cache job runs on a rented card through the Forge (kit-common safety: dollar cap, stall watchdog) and the
  pieces come down to the owner's PC. Stock pieces can be made on the PC (llama-quantize, no card needed). The
  interactive part (assemble, load, drift) runs where the model will run: the owner's card for 4B and 9B.

## Assembling a file

`assemble`: setting + manifest + pieces in, one GGUF out.

1. Check the setting against [setting.schema.json](setting.schema.json) and the manifest. Every part resolves to
   exactly one piece: the base, then group dials, then part dials, then per-expert dials (the most specific wins).
2. Size first: sum the pieces' bytes. Shown at once, before any file is written.
3. Write the GGUF: the parent's keys and non-coded tensors (norms, biases, routers) copied as they are, each part's
   piece copied in, WickBook keys added for WickBook parts, expert-split or row-tier keys where those dials are used
   (asks A3, A5). Pieces are copied, never re-quantized. A setting whose pieces all exist takes as long as writing the
   file: about 2 to 5 seconds for a 4B on an NVMe drive (estimate).
4. Cut and merged experts: merged weights are already in their piece. Cuts are not written into the file for a test:
   they go to the engine as a keep list (Lamplight 0001 `POST /expert-mask`, live, no reload), so turning a cut on or
   off doesn't even need a new file. With ask A4, Save as file can also write the keep list into the file so the
   engine never loads the cut experts' bytes.
5. Write `<file>.dials.json` beside it: the setting and its hash.

A small speed-up for later, if loading becomes the slow part: keep the engine running and only rewrite the parts that
changed (not asked of Lamplight now; reload is a few seconds on a 4B).

## The setting

One JSON file ([setting.schema.json](setting.schema.json), example [example-setting.json](example-setting.json)).
Its **hash** is the sha256 of the canonical JSON (keys sorted, no spaces, `name` and `note` left out), first 16 hex.
The same dials always give the same hash, so every measured result is found again.

## Scoring

- **Quick drift**: `llama-perplexity -m ASSEMBLED.gguf -f wiki.test.raw -c 2048 --kl-divergence-base ref/quick.kld
  --kl-divergence` ([SCORING.md](SCORING.md) section 1). With cuts on, the server path (section 2) until Lamplight's
  A4, then the keep list at load. Record mean KLD with its ±, same top %, and the drift of the bar file.
- **Quick jobs**: the 12 quick-check jobs, knowledge lookup as the dial says, results kept by setting hash and lookup
  state. Same verdict rules as quick-check.md.
- **Full checks**: from Save as file, the usual way (32-chunk drift, 65 held-out jobs, three rounds). Never from the
  dials screen directly.

A dials result is a screen, like the quick check: never shown as a held-out jobs score or used in the catalogue.

## Build order (suggested)

1. **Stock only, 4B, no engine work.** Pieces from llama-quantize runs, per-part bits dial, assemble, quick drift,
   lower-one map. This alone answers "where do we lose quality" for stock types.
2. **WickBook and trellis per part.** Needs the cache job and Lamplight 0304 (PR 79) and 0139; ask A1 checks a file
   can mix them.
3. **Experts.** Cut and merge first (live mask, no engine work), then per-expert bits (asks A2, A3), then A4 so cut
   files save memory.
4. **Tables.** Word-pair table tiers (ask A5) for Qwen 4.
5. **Heal and knowledge lookup switches.**

## What this does not do

- It does not search for the best setting by itself. That is WickTrim's planner ([../wicktrim.md](../wicktrim.md)).
  The dials screen can start from a WickTrim or WickBook plan (load its setting) and let the person change it by hand.
- It does not change the model's architecture (layer drops, vocabulary trims).
- Predicted drift is never a result.
