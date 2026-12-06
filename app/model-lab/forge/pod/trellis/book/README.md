# WickBook step 0: free study on npc (Dec 4 2026)

Our own code (design: /mnt/project-files/quant-format/wickbook-design.md) on Qwen3.5 4B Heretic, at the exact bytes of
WQH2-XXS / stock IQ2_XXS (2.0625 bits a coded weight), measured with Lamplight's KLD on the same base.kld as the
I-vs-K run, so the rows sit next to WICK-2 (0.337 wiki) and stock IQ2_XXS (0.559).

Arms (all the same bytes, books and row scales counted):
- BOOK-S2: scalar 2-bit, rotated, LDLQ (the floor)
- BOOK-U2: 4-weight learned books, 2.0 bits everywhere
- BOOK-T: books, the WickTrim planner picks a width per tensor (1.5 to 4 bits in 0.25 steps)
- BOOK-R: books, the planner picks a width per 128-row tile (WickBook's design)

Gate: BOOK-R wiki KLD at or below WICK-2's 0.337 (both unhealed) means the code is good enough to build kernels for.
Weights are stored back as BF16 (fake quant), so speed is not measured here; that's step 2.
Not here yet: YAQA rounding, sorted rows, heal of books and indices (all expected to add quality).

Run (Lamplight bin folder; the I-vs-K folder must still hold hf\, the BF16 gguf and kit\out\base-*.kld):

    powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin>

Waits for 3 quiet minutes on the card, makes its own Python venv (torch cu128), then: masked Hessians (2 layers a
process, ~1.5 h), ladder (~2-3 h), 4 arms (write, frame, KLD; each 8 GB file deleted after). Needs ~40 GB free.
Resumable: rerun the same command. Send back out\results.tsv and out\steps.log. Measure only.
Unproven in our lab, as we have yet to test.
