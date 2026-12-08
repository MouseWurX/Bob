# What the quality dials need from Lamplight

For the Lamplight project. Background: [README.md](README.md). The Lab puts files together from pieces coded once
(every part at every width) and scores each setting with a quick drift test on Lamplight. Most of it works on today's
Lamplight. These five asks fill the gaps, in the order we would use them. All new behaviour off by default, as your
rules say. Nothing here is measured: unproven in our lab, as we have yet to test.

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
