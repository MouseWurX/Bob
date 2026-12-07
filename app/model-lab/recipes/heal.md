# Recipe: our heal

A spec for the Lab to run as a job. It covers what the job takes, what it does, what it writes, what it costs and when
it must refuse or stop. No Lab code here: Lightsmith builds the screen and the job runner. Today this lives only in
rental kits: `forge/pod/trellis/heal_lessons.py` and `heal_trl.py` (Bob draft PR #452, branch
`claude/project-thread-ouaxud`). Fills gaps 11 and 12 in [tutorials/gaps.md](../tutorials/gaps.md).

## What it does

It makes a squeezed file act more like the full model. Only the small scale vectors of each squeezed tensor learn (one
scale per column before the turn and one per row after it, per expert for expert blocks). The codes never change. So the
healed file is the same size and the same speed, and Lamplight runs it as it is. The target is the full model's
next-word odds on checked lessons. Idea credited: the sign/scale fine-tune of QuIP# (Tseng et al. 2024) on QTIP trellis
codes.

Norms: model-lab AGENTS.md says "scales and norms". The kit tunes the scales only. Tuning the norm weights as well is an
added setting, off by default, unproven in our lab, as we have yet to test it.

## When the Lab offers it

- On any finished WickTrim or trellis job (WQH or TRL files): a **Heal it** button on the result, with the form filled
  from that job (model, codes, size).
- Right after a cut: Make a brain's cut result offers **Squeeze and heal**, which runs [WickTrim](wicktrim.md) on the cut
  model with the heal step on. A cut model kept in BF16 or a stock type can't take this heal (see Limits); for those the
  Forge's LoRA "Teach a cut brain back" stays the path.

## Inputs

| Field | What | Default |
|---|---|---|
| Full model | The parent the file was squeezed from, BF16, Hugging Face folder or name. For a cut model, the cut BF16 model, not the uncut one. | from the squeeze job |
| Squeezed codes | The squeeze job's codes folder (`.npz` per tensor plus `report.tsv`) | from the squeeze job |
| Lessons | One or more Lab lesson sets. Only the heal two-thirds of our split. | the heal two-thirds set |
| Neutral text share | Plain wiki text mixed in so it doesn't learn only tool talk | 0.25 |
| Plain-text ceiling | Plain-text drift may rise at most this much | 1.10 times |

Settings in Professional mode only (one plain field each, no sub-menus): context 2048 tokens (falls back to 512 when
there is little text), chunks 128, top 32 odds kept, learning rate 3e-4, 1 pass, 8 checks, every 8th lesson held back.

## Steps

1. **Build the heal text** (`heal_lessons.py`). Drop a lesson if it is held out (job id `mail-h-`, `office-h-`,
   `repo-h-` or `held: true`), failed (`passed: false` or a verdict that isn't pass), has no messages, doesn't end in an
   answer, or the chat template refuses it. Every 8th kept lesson goes to the held-back check. Add neutral text to make
   up the share. Show the counts by reason.
2. **Read the teacher.** The full model reads the text once and keeps its top 32 next-word odds at every position.
3. **Learn.** Swap in the squeezed weights; only the log-scales learn, starting at zero, to match the teacher's odds.
4. **Check as it goes.** 8 times in the run, measure drift on the held-back lessons; keep the best point, not the last.
5. **Gate** (below), then write the healed codes and the GGUF (`trl_write.py`).
6. **Measure** the healed file next to the unhealed one: drift (KLD) against BF16 on wikitext-2 and on tool work,
   speed. Then offer the 65 held-out jobs, 3 rounds, on the home PC.

Progress lines to show (the job prints them): `heal_trl: epoch E step S/N KL x`, `heal_trl: step S/N: held-back KL x
(best y)`, and the last line, `heal_trl: healed ...` or `heal_trl: NOT healed (<why>) ...`.

## Outputs

- The healed GGUF, named after its parent with `-HEAL` (a WickTrim file healed is the WQH file itself).
- `heal-report.json`: tensors, values learned, chunks, held-back drift before and after, best step, plain-text drift
  before and after, kept yes or no, seconds.
- Lineage on the result card: parent file, full model, lesson sets and their sha256, settings, cost.

## Gates (hard, no override)

- **Refuse to start:** any Nov 8 to 14 lesson set; a lesson set with no date or source; under 2 chunks of text after
  filtering; a teacher that isn't the squeezed file's own parent.
- **Keep the heal only if** the held-back drift went down, and plain-text drift stayed under the ceiling. Otherwise the
  job writes the codes unchanged and says why. That is a result, not a failure.
- **Judged by jobs, not drift.** A heal is "better" only after 3 rounds of the 65 held-out jobs. Job gains so far are
  inside the noise, and each heal helps most on what it practised.

## Cost and where it runs

- Needs the full model in BF16 on the card plus the squeezed one: a 4B fits an L40S (about $1.10 an hour). A 35B MoE
  needs an H200 class card. The heal alone has never been timed apart from a full WickTrim run (the 4B small test, heal
  included, was about $17 before job rounds). Unproven in our lab, as we have yet to test it: whether a 4B heal fits a
  16 GB home card.
- On a rented card it goes through kit-common: dollar cap only (no time limits), live pack every 90 s, stall watchdog,
  never deletes its own pod. The owner types the cap and presses Start.

## Limits

- Trellis-coded files only (WQH, TRL types). Stock types (Q4_K_M, IQ2_XXS and so on) have no side vectors this can
  tune; healing their block scales is not built.
- Not with LoRA add-ons on the same file (Lamplight refuses add-ons on trellis files).
