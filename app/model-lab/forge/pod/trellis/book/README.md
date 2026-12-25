# WickBook step 0: free study on npc (Dec 4 2026, review fixes Dec 6)

> **24 Dec 2026:** the scripts named here that planned or rounded a model (`wickbook_quant.py`, `run.ps1`) are gone. They did it without testing every part alone at every size first. The results stay. New plans go through WickTrim's part_sweep.py and plan_gate.py.

Our own code (design: /mnt/project-files/quant-format/wickbook-design.md) on Qwen3.5 4B Heretic, at the exact bytes of
WQH2-XXS / stock IQ2_XXS (2.0625 bits a coded weight), measured with Lamplight's KLD on the same base.kld as the
I-vs-K run, so the rows sit next to WICK-2 and stock IQ2_XXS.

Arms (all spend the same bytes, books and row scales counted):
- BOOK-S2: scalar 2-bit, rotated, LDLQ (the floor); left-over bytes buy whole tensors at 3-bit scalar
- BOOK-U2: 4-weight learned books, 2.0 bits everywhere; left-over bytes buy whole tensors at 2.25 bits
- BOOK-T: books, the WickTrim planner picks a width per tensor (1.5 to 4 bits in 0.25 steps)
- BOOK-R: books, the planner picks a width per 128-row tile (WickBook's design)

The frame is WICK-2's own: every tensor outside the 152 coded ones gets the type it has in WICK-2.gguf (token table
q4_K, attn_qkv_gate q4_K, ssm_beta_alpha iq2_xxs, next-word layer q8_0), checked on every arm's file. Before Dec 6 the
frame put all of those at Q8_0, which gave the books ~360 MB more (24 attn_qkv_gate tensors at q8_0 instead of q4_K).

The controls (STOCK-IQ2_XXS, WICK-2, HEAL-WICK-2) are measured again in the same run with the same engine.

Gate (two-sided, against WICK-2 unhealed from this run): the best arm, on every seed, at or below WICK-2 on BOTH the
wikitext KLD and the tool-work KLD (calib-test.txt, held out). Passing means "worth a kernel prototype and a heal test",
not "the format wins": the shipping bar is HEAL-WICK-2 (0.323 wiki / 0.619 tools on Dec 3).
verdict.txt also has the best arm against WICK-2 and HEAL-WICK-2 chunk by chunk (32 chunks, paired: mean difference
and its standard error; within 2 standard errors is a tie), the spread over -Seeds more seeds (other rotation signs and
k-means starts, same plan), and true drift / planner estimate per arm (the planner sees only H_out's 128-row blocks).

Weights are stored back as BF16 (fake quant), so speed is not measured here; that's step 2. The engine can't fold a
per-tensor random-sign rotation into the weights alone: it must turn each coded matmul's input first (one more pass, one
more fp16 rounding), so this KLD is the best case.
Not here yet: YAQA rounding, sorted rows, heal of books and indices (all expected to add quality), and an arm planned on
the plain (unmasked) H_out.

Run (Lamplight bin folder; -Ik must still hold hf\, the BF16 gguf and kit\out\ base-*.kld, imatrix.gguf,
STOCK-IQ2_XXS.gguf; -Wick holds WICK-2.gguf and HEAL-WICK-2.gguf):

    powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin> -Ik <ik folder> -Wick <folder> [-Seeds 2]

Waits for 3 quiet minutes on the card, makes its own Python venv (torch cu128), then: masked Hessians (2 layers a
process, ~1.5 h), ladder (~1.5-2 h: the rotation and Cholesky are now made once a tensor), controls, 4 arms + 2 seeds
(write, frame, KLD; each file deleted after). Needs ~60 GB free (the whole H_out is kept for the true drift).
Resumable: rerun the same command. A ladder made before Dec 6 is extended (S2's 3-bit step). Send back out\results.tsv,
out\verdict.txt and out\steps.log. Measure only. Unproven in our lab, as we have yet to test.
