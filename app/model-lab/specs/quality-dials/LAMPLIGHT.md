# What the quality dials need from Lamplight

For the Lamplight project. Background: [README.md](README.md). The Lab puts files together from pieces coded once
(every part at every width) and scores each setting with a quick drift test on Lamplight. Most of it works on today's
Lamplight. These five asks fill the gaps, in the order we would use them. All new behaviour off by default, as your
rules say. Nothing here is measured: unproven in our lab, as we have yet to test.

## Where they stand (Lamplight's answers, 7 Dec 8:41 and 8:58 PM Edmonton; Lamplight PR 84, all off by default)

| Ask | Patch | Key or writer | State |
|---|---|---|---|
| A3 expert groups | 0307 | `LAMPLIGHT_EXPERT_GROUPS=1`; tensors `blk.N.ffn_*_exps.g<g>.weight`, key `lamplight.expert_group.<il>`; writer `lamplight/expert-groups.py` (groups an imatrix too) | processor tests pass; replaces PR 46 (0172) |
| A4 expert skip at load | 0308 | `LAMPLIGHT_EXPERT_SKIP=<keep.json>` (0001's keep shape) | processor tests pass: same words and odds as 0001's live mask, RAM drops by exactly the cut bytes |
| A5 row tiers | 0310 | `LAMPLIGHT_ROW_TIERS=1`; tensors `<table>.t<k>.weight`, map `<table>.tier_map` (I32, slot << 2 \| tier); writer `lamplight/row-tiers.py`; `token_embd` and qwen4exp's `per_layer_token_embd` | processor tests pass |
| A2 WickBook experts | 0309 | file format: `wickbook.shape.<stem>` = [K, N, E]; `wb_idx` and `wb_book` hold every expert's bytes back to back; `wickbook.books` offsets into the whole `wb_book`; `wickbook.desc` lists every expert's tiles in expert order (offsets into the whole `wb_idx`, no gaps); `wb_book_scale` one a book; `wb_row_scale` F16 [N*E]; `wb_sign` I8 [K*E] | processor and CUDA; tiny 8-expert file: same words as its F32 twin, KLD 0. Vulkan falls back to the processor. Not yet with groups or skip (refused with a message) |
| A1 mixed-file check | 0311 | `lamplight/tests/quality-mix.py` | passes: one tiny file with WickBook, TRL3, Q4_K and Q8_0 parts (dense and experts) writes its twin's words; KLD 0.00015 against the twin with stock parts kept, 0.0084 against an all-F32 twin (stock parts round the input to 8 bits) |

First rented-card run (RTX 5090, PR 84 at 668b766, 7 Dec night):
- WickBook op tests with experts: 36/36 on CUDA and Vulkan.
- A2: the F32 twin's words, KLD 0.00006 (CUDA) and 0.00009 (Vulkan); swapping two experts' tables gives KLD 4.35, so
  each expert reads its own table.
- A1: the twin's words; KLD 0.0005 (Vulkan), 0.0069 (CUDA, which rounds the input to 16 bits).
- A3 and A4: match 0001's live mask on both. In F32 the words differ on CUDA only (likely a different F32 kernel for
  the smaller group); a rerun checks it by KLD.
- A5: same words.
- One-token expert product at the 35B shape: Vulkan 20 us; CUDA 87 us, moved to Vulkan's method, rerun queued.
Second run (RTX 5090, PR 84 at 5293453): CUDA's one-token WickBook expert product at the 35B shape is 17.8 us (was
80.7; Vulkan 20), faster at every prompt length up to 512; all model tests pass on CUDA; A3 F32 groups now KLD 0 (the
earlier word change was a tie).

Third run (RTX 5090, PR 84 at 86710ea): every test passes on CUDA and Vulkan (WickBook op tests 36/36 each; A2 same
words, KLD 0.00009 on Vulkan; A1 same words, KLD 0.0005; A3 F32 KLD 0, Q8_0 same words; A4 matches 0001's mask; A5
passes). Still to do in Lamplight: WickBook experts with groups or skip, and a faster expert product for long prompts.
- Not in a Lamplight release yet. WickBook experts with groups or skip are still refused. Speed with groups or tiers (each group or tier runs every pick): unproven in our lab, as we
have yet to test.

## The asks as sent

| Ask | What | Why | Already there |
|---|---|---|---|
| **A1** | A test that one file mixing stock types, TRL2-4 (0139) and WickBook parts (0304) loads and gives the same words as its F32 twin, on CPU, CUDA and Vulkan | Every dial setting is such a mix | Each alone works; the mix is untested |
| **A2** | WickBook experts: a coded `[K, N, n_expert]` expert tensor, each expert with its own tile table (so its own books and widths) | Per-expert bits for WickBook come free from per-tile books; also needed for WickBook on Qwen 4 35B | v1 refuses experts with a message |
| **A3** | Expert groups: 0172 expert-split (PR 46) widened from two groups (busy, rare) to up to 8, each its own stock or TRL type, same slot table idea | Per-expert bits for stock and trellis | PR 46, two groups, needs renumbering |
| **A4** | Load-time expert skip: `LAMPLIGHT_EXPERT_SKIP=<keep.json>` (the same `keep` shape as 0001's `POST /expert-mask`): cut experts are never picked and their bytes are never read into RAM or copied to the card; the load log says how much was skipped | A cut must save memory, not only change the words, for the size and speed numbers to be real | 0001 masks live but the bytes stay loaded |
| **A5** | Row tiers for tables: the word-pair (n-gram) table and the token table split by row into up to 4 tier tensors, each its own type, with an int32 row map (row to tier and slot) | Busy rows of Qwen 4's 20.5B word-pair table can keep more bits than rare ones | Tables are one tensor, one type; a trellis table can't be read yet |

Checks we suggest (your choice):

- A1: build a tiny mixed file (the WickBook test file plus some parts in Q4_K and TRL3), then words and KLD against
  the F32 twin, as in `specs/wickbook/FORMAT.md`.
- A2: the same test as 0304's, with experts; one expert's tiles at two widths.
- A3: PR 46's tests, with 3 and 8 groups.
- A4: same words and odds as 0001's live mask with the same keep list; RAM and card memory down by the cut bytes.
- A5: same words as the whole table at one type when every tier has that type; a wrong row map changes the words.

What the Lab will do with them, so you can see the shapes: [README.md](README.md), sections "Assembling a file" and
"Scoring". Experts cut for a quick test use 0001's live mask and need nothing new.

## Paste for the Lamplight project

    From the Models project (8 Dec): the Lab is getting "quality dials": per-part bits, expert cut/merge, table
    tiers, assembled from pieces coded once and scored with a quick drift test on Lamplight. Spec:
    MouseWurX/Bob app/model-lab/specs/quality-dials/ (README.md, and LAMPLIGHT.md for you). Five asks, all off by
    default, in our order of need:
    A1 test that one file mixing stock, TRL (0139) and WickBook (0304) parts loads and matches its F32 twin;
    A2 WickBook experts ([K,N,n_expert], own tile table per expert);
    A3 widen 0172 expert-split (PR 46) to up to 8 type groups;
    A4 load-time expert skip, LAMPLIGHT_EXPERT_SKIP=keep.json (0001's keep shape), cut bytes never loaded;
    A5 row tiers for the word-pair and token tables (up to 4 tier tensors with a row map).
    Cuts for quick tests already work through 0001's live mask. Checks for each are in LAMPLIGHT.md.
