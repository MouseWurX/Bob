# I-quant vs K-quant A/B, 4B Heretic, on the home PC (Dec 3 2026)

> **24 Dec 2026:** the scripts named here that planned or rounded a model (`ik_plan.py`, `run.ps1`) are gone. They did it without testing every part alone at every size first. The results stay. New plans go through WickTrim's part_sweep.py and plan_gate.py.

The owner's WickTrim format rule: sensitive parts get I-quant at higher bits, the rest K-quant for speed, the least used
down to 1-bit I-quant. The 4B is dense (no experts, nothing routed), so this tests only the sensitivity and speed half.

Files (all from the same BF16 brain and one imatrix made from Bob's tool work):
- STOCK-IQ2_XXS: plain llama-quantize, the 2-bit yardstick (1,536 MB on the rental)
- RULE2-K / RULE2-I: same size as STOCK-IQ2_XXS; 15 most sensitive tensors iq3_xxs, a middle tier q2_K (K) or iq2_s (I), rest iq2_xxs / iq1_m
- RULE35-K / RULE35-I: about 3.5 bits on the squeezed parts; identical split, 86 middle tensors q3_K (K) vs iq3_s (I, same bytes): the clean speed vs quality check
- STOCK-Q3_K_M: reference at its own size
- WICK-2, HEAL-WICK-2 (if -Wick is given): the rental's trellis files, from the private HF repo

Tiers come from ik_plan.py (Bob app/model-lab/forge/pod/trellis) on the rental's per-tensor drift (report-codes-ldlq-*.tsv).

calib.txt and calib-test.txt (Bob tool-work text from the rental) are not in git: get them from /mnt/project-files/wicktrim__ik-ab-kit.zip.

Run (PowerShell, Lamplight build folder, no other llama-quantize/imatrix/perplexity/bench running):

    powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin> -Bf16 <tvall43/Qwen3.5-4B-heretic BF16 gguf> -Wick <folder with WICK-2.gguf, HEAL-WICK-2.gguf>

Make the BF16 gguf with Lamplight's convert_hf_to_gguf.py --outtype bf16 (about 8.4 GB). Needs about 25 GB free disk.
Takes about 1-2 hours on the 5070 Ti. Resumable: rerun the same command. Send back out\results.tsv and out\steps.log.
Measure only. Job rounds (Bob's 65 held-out jobs) come after, for the best RULE file vs WICK-2.
Unproven in our lab, as we have yet to test.
