# Ergo: numbers for the Lab and the Forge

For Lightsmith PR 93 (`docs/handoffs/lab-ergo.md`, "What is left" item 3). Written 8 December 2026 by the Models project.
These replace Lightsmith's placeholders. They are starting values, unproven in our lab, as we have yet to test: the
canary (2 layers, one H200) measures memory and time and may move them. The Ergo build itself is parked by the owner
until WickBook's results are in; nothing here starts a rental.

| Setting | Lightsmith's value | Ours | Why |
|---|---|---|---|
| Heal headroom (BF16 LoRA heal) | weights x 1.2 | **x 1.2**, plus a fixed 6 GB a card for the batch | LoRA states are small (below); activations at 2,048 words with checkpointing are the rest. The canary measures it; refuse a plan above x 1.25 measured. |
| Similarity sample | 256 words a layer | **2,048 words a layer** | 256 is noisy for telling near-twins apart. Cost stays small: run every expert on the sample, keep only each expert's 8 most alike and the 256 x 256 table, never the raw outputs (2,048 x 8,192 x 256 in BF16 is 8.6 GB a layer). |
| Counting text (picks, REAP, similarity) | 600 lessons | **1,024 chunks of 2,048 words (about 2.1M words)**: 60% scorer-passed lessons from the heal two-thirds, 40% the neutral mix in [../open-sets.md](../open-sets.md) (wiki, code, science, medical) | Ergo is a code model; REAP's own runs used about 1,024 samples. Never held-out jobs, never never-train sets. Same seed every run. |
| Heal text | | all scorer-passed lessons of the heal two-thirds (2,114 today), plus 25% neutral wiki text (as [../heal.md](../heal.md)); 1 pass; every 8th lesson held back for the check | Same rules as every heal |
| LoRA rank, routed experts | 8 | **8** (multiple of 8 for the grouped matmul) | About 2.7B trained weights across 13,000 to 16,000 experts; more would be mostly memory |
| LoRA rank, shared expert | 32 | **32** | Used by every word |
| LoRA rank, attention (q, k, v, o) | 32 | **16** | Attention is about 9.7B weights; the cut hurts experts, not attention |
| LoRA alpha | 2 x rank | **2 x rank** | |
| Learning rate | | **1e-4**, cosine to 0, 30 warm-up steps | Lower than usual because the heal aims only at the full model's odds |
| Router | trained in float32, bias frozen | **same** | Keeps masks holding |
| Teacher | | **the full Ergo's top-32 odds, saved once in the measuring run** | So the 2.2 TB teacher never loads again in the heal |

## Merge grouping rule

1. Layers 1, 2, 62 and 63 keep more than the rest (Nota's cut found the edge layers most sensitive): the plan's highest
   keep count, not all 256. (Changed 8 Dec: Lightsmith found that keeping them whole makes every masked cut store all
   256 slots in every layer, so no BF16 heal could ever fit.) Layer 0 is dense.
2. Pick the kept experts of each layer by REAP mass first.
3. Each dropped expert folds into the kept expert of the **same layer** with the most alike output, as Lightsmith built,
   but only when that similarity is **at least 0.60**. Below 0.60 it is a plain 0-bit cut (masked), not a fold.
4. A kept expert takes at most **3** folded experts. If its best match is full, the dropped expert goes to its next best
   match above 0.60, else it is cut.
5. Blend by REAP mass (how much each expert actually does), not 50/50. The kept expert's router bias stays (as built).
6. Write the groups to the run's report (layer, kept, folded in, similarity), so a person can check them.

## The heal fit and our two-card arms

Lightsmith's limit is right for a BF16 LoRA heal: about 105 experts a layer or fewer on one 8 x H200. Our two-card
arms keep 200 to 215 (2-bit arm) or 128 (50% REAP arm), so a BF16 heal does not fit one machine. Our order:

1. **Heal the squeezed file, not BF16.** Our heal ([../heal.md](../heal.md)) tunes only the WickBook or trellis scales
   against the saved teacher odds. The file is 216 to 236 GB, so it fits one 8 x H200 with room. This is the default
   heal for Wicked Ergo.
2. **LoRA with experts frozen in 4 bits** (QLoRA-style, Dettmers et al. 2023) if the scale heal is not enough: 200 to
   215 experts kept is about 900B to 930B weights, about 465 GB at 4 bits, x 1.2 = about 560 GB. Fits one machine.
   Needs a frozen 4-bit expert path in `lora.py`.
3. Two machines only if both fail.

## Export

llama.cpp `b11669` predates the `ergo` arch. Use the first llama.cpp tag that has `src/models/ergo.cpp` and the
per-layer expert counts (upstream PR 33735), or Lamplight's build once it has ported both. The Lamplight project picks
the tag.

## Cost change from the BF16-only rule

The cost tables in [README.md](README.md) assumed the 626 GB MXFP4 download. The Forge reads only BF16 (2.2 TB): add
about 2 to 3 hours of download (about $85 to $125) and a 4 TB disk to each table. The Nota and goutam MXFP4 cuts can
be cut but not counted or healed by the Forge, so the BF16 model is the start; their kept-expert lists are a check on
ours.

## Update, 8 December 2026 (from Lightsmith's handshake)

- Until the Forge can export an Ergo GGUF (needs Lamplight's release with the `ergo` arch), every Ergo cut heals with
  the frozen-4-bit LoRA fallback (now in `lora.py`, Lightsmith PR 93). Our scale heal on the squeezed file needs that
  export first, so it becomes the default only after it.
- The Forge plan asks for a drive of about 7,000 GB (BF16 2.2 TB, the cut BF16, the 4-bit copy, outputs). On RunPod
  network volume pricing (about $0.07 per GB a month, check on the day) that is about $16 a day, about $50 to $80 for a
  3 to 5 day build. Add it to each cost table in [README.md](README.md), with the BF16 download time above.

## Update, 8 December 2026 (from Lamplight's handshake)

- **Lamplight runs Ergo and cut Ergo**: Lamplight PR 85 (patch 0312). Not yet tested on a card at real size. It goes in
  the release after 50 once the card check passes; that release is the GGUF export tag for the Forge.
- **Cut-Ergo layout for export**: store only the kept experts of each layer, in kept order (up_proj, down_proj,
  expert_output_norm.scale, gate_kernel columns, router_bias). Optional `num_experts_per_layer` in `config.json`
  (one per layer, 0 for the dense layer); otherwise the counts come from the tensors. Convert with `--outtype bf16`.
  So uneven cuts no longer cost disk once exported: only training needs padding.
- **Training a cut**: stock transformers can't load uneven counts. Pad each layer to the largest count with
  never-picked experts (router_bias -1e4); Lamplight checked the odds are the same. This is what Lightsmith's `--mask`
  already does.
- **Round trip** GGUF to safetensors: bit for bit, except merged residual gates (within 2.5e-6). For exact gates keep
  each layer's post_*_norm and post_*_residual.scale beside the GGUF (about 8 MB for the 1.1T). Lamplight
  `TRAINABLE-ARCH-MAP.md`, section "Ergo".
- **Trying cuts without writing a file**: `LAMPLIGHT_EXPERT_SKIP=keep.json` (patch 0308, PR 84, off by default) never
  loads cut experts, so memory drops by the cut's bytes and the answers match the live mask. One uncut GGUF can be
  tried at several cut levels on a real card before a cut file is written (the idea in [README.md](README.md)).
- Once the export tag exists, the heal order in "The heal fit" above applies again: scale heal on the squeezed file
  first, frozen-4-bit LoRA second.
