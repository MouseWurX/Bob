# Merge bits: fold experts and spend the bytes on more bits?

The owner's question (7 Dec 2026): "pack the right amount of 2b experts into the same size as you would have bits in a
4b and turn all those experts into one 4b expert?" ("two heads is better than one"). In WickTrim terms
([../wicktrim.md](../wicktrim.md)), each expert has three options: keep it, cut it (0 bits), or fold it into its
nearest twin and raise that twin's bits.

## The test

Brain: Qwen3.6 35B-A3B (`Qwen/Qwen3.6-35B-A3B` @ 345d467b, official BF16; 256 experts, 8 per word, the same layout as
Qwen 4 35B). The 1.7B (Spark X2.5) and 9B (Qwen3.5 9B) are dense, so they have no experts to fold. Inkling 2 Mini is
a MoE, but the Forge's fold reads Qwen weight names only, and its looped layers run each expert three times. Engine:
Lamplight a3a5765c (version 50), on a rented 48 GB card.

All arms keep the non-expert tensors at Q8_0, so the drift comes from the experts alone:

| Arm | Experts | Expert bits |
|---|---|---|
| all-iq2xxs | all 256 | IQ2_XXS, 2.06 |
| cut-iq4xs | the 128 busiest (llama-imatrix counts), the rest cut | IQ4_XS, 4.25 |
| fold-iq4xs | the same 128, each cut expert folded into its nearest kept twin first | IQ4_XS, 4.25 |
| all-iq4xs | all 256 (ceiling, twice the expert bytes) | IQ4_XS |
| cut-q8, fold-q8 | the cut and folded brains, almost no rounding | Q8_0 |

The first three arms have about the same expert bytes. The fold is the Forge's own `fold.py` (Lightsmith
`model-lab/forge/pod/fold.py` at 32a9376b, copied unchanged into `kit/`). It finds the nearest kept expert by router
row (cosine), lines up the neurons, and averages them weighted by use; the router row is averaged the same way. A fold
gathers every cut expert into its nearest kept one, so groups are not strictly pairs. Drift is KLD against the full
brain at Q8_0 over 32 x 2048 tokens of wikitext-2 test and of the Bob lessons' drift half (the other half makes the
imatrix). Speed is llama-bench pp512 / tg128. Held-out jobs are not used.

Run it with `kit/merge-bits-pod.sh`, zipped with kit-common (`kit-common/make-kit-zip.sh kit <zip>`). Dry test (no
card or network): `GGUF_PY=<lamplight>/gguf-py bash kit/test-dry.sh`.

## Before the run

- Flash-Next cuts, November (dissertation ch11): sending cut experts' work to their most alike kept expert lost on
  inbox jobs, 64 of 117 against 85 for a plain cut. That measure of likeness was 0.02.
- Cerebras' REAP study found cutting experts beat merging them for generating text.
- Hugging Face's MoE training handbook (Tazi, von Werra, Wolf, 5 Nov 2026,
  huggingface.co/spaces/huggingface/moe-blogpost), section 4 "Low-bit experts": gpt-oss, Kimi K3, DeepSeek-V4 and
  GLM-5 store only the routed experts at about 4 bits and keep the router at higher precision, as these arms do. It
  covers no merging or cutting. It suggests plotting each expert's rounding error against its token count, since rare
  experts suffer most (a follow-up here).

## Run 1 (8 Dec 2026, L40S, 32 min, $0.65)

| Arm | File GB | Expert GB | KLD wiki (mean / median) | Same top wiki | KLD lessons (mean / median) | Same top lessons | pp512 | tg128 |
|---|---|---|---|---|---|---|---|---|
| cut-q8 | 20.22 | 17.54 | 0.506 / 0.132 | 75.8% | 0.517 / 0.080 | 77.5% | 9991 | 150 |
| fold-q8 | 20.22 | 17.54 | 0.782 / 0.289 | 68.6% | 0.773 / 0.199 | 70.5% | 8010 | 150 |

- **Folding was worse than cutting**, by about half again in mean drift on both texts, with the same file and
  writing speed. Prompt reading was 20% slower on the folded file, from one bench of two repeats, so it may be noise.
- The cut experts were more alike than on Flash-Next: router likeness to their kept twin averaged 0.638.
  Folding still lost.
- Cutting half the experts alone costs a mean KLD of about 0.5 before any rounding.
- Imatrix counts: the busiest expert in a layer was 3.5x to 19.9x the layer's mean; 3 of 10,240 expert slots were
  never picked. The MTP layer (40) had no counts and kept by the other layers' average.
- The four 4-bit arms failed on two kit faults, both fixed in this version. The "all" arms looked for
  `all-bf16.gguf` (the file is `full-bf16.gguf`), and the dry test's fake quantizer hid that. The 270 GB disk also
  filled during the cut and fold quantizing. The kit now frees each full-size file once no later arm needs it,
  asks for 300 GB, and its dry test checks both. The laptop relaunched only the 4 failed arms with the first fix
  (400 GB disk, cap $3.30).

## Run 2 (8 Dec 2026, the four 4-bit arms, 85 min, $1.58; both runs $2.23)

| Arm | File GB | Expert GB | KLD wiki (mean / median) | Same top wiki | KLD lessons (mean / median) | Same top lessons | pp512 | tg128 |
|---|---|---|---|---|---|---|---|---|
| cut-iq4xs | 11.45 | 8.77 | 0.511 / 0.134 | 75.7% | 0.527 / 0.084 | 77.3% | 11582 | 159 |
| fold-iq4xs | 11.45 | 8.77 | 0.788 / 0.293 | 68.5% | 0.786 / 0.206 | 70.2% | 6744 | 161 |
| all-iq4xs | 20.26 | 17.54 | 0.017 / 0.006 | 95.1% | 0.123 / 0.010 | 90.7% | 9666 | 160 |
| all-iq2xxs | failed | | | | | | | |

- At 4 bits the cut and fold arms drift almost exactly as they did at Q8_0 (0.511 against 0.506, 0.788 against
  0.782). With half the experts gone, losing those experts is nearly all the drift; the rounding adds almost none.
- Folding lost again, and its prompt reading was slower on both runs (6744 against 11582 here, 8010 against 9991 in
  run 1) with the same shapes and bytes. A guess, unproven in our lab, as we have yet to test: the averaged router rows
  spread a batch's words over more experts.
- all-iq4xs: lessons mean KLD 0.123 against a median of 0.010. A few words drift far (99.9th percentile 9.7), so the
  mean there is mostly a tail.
- all-iq2xxs failed: "Missing importance matrix for tensor blk.40.ffn_down_exps.weight". Layer 40 is the MTP layer,
  which llama-imatrix never runs. The kit now gives any expert layer without imatrix numbers Q2_K on IQ2 arms
  (`kit/missing_im.py`; that layer never runs in these tests), and skips the cut and fold steps when no arm needs them.

## Still open

The deciding arm, all-iq2xxs (all 256 experts at about the same expert bytes as cut-iq4xs), has not run. Run it with
`ARMS=all-iq2xxs`, about 45 minutes and about $1. It wins if its mean KLD is under about 0.51.
