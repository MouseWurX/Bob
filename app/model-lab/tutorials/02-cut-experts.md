# 2. Cut experts (prune a mixture-of-experts model)

For mixture-of-experts models only (like Qwen3 30B-A3B: 128 experts in each layer, 8 used for each word). The cut
keeps the experts your work uses and drops the rest. It loses some general knowledge, so always test it (guide 5).

## A. See which experts it uses first (free, a few minutes)

**1.** Tab **Make a brain**, card **Cut experts**, tick the model. Scroll down to **Usage map: which experts does it
use?**. Tick what to test it on (the four Lab test parts are ticked already; add **My chats with Bob** or **A file
or folder of my own** if you like). Press **Count**.

![Usage map and Count](img/02-c-usage.png)

**Then try it without the cold and faint experts** switches them off for a moment and gives the Lab test with and
without them. Nothing is written to disk. It needs Brain Engine (Lamplight).

## B. Make the cut

**1.** Tab **Make a brain**, press **Cut experts**.

![Cut experts card](img/02-c-job.png)

**2.** Tick the model (1), type a name (2), press **Next** (3).

![Pick, name, Next](img/02-c-pick.png)

**3. Lessons.** Pick what the cut should keep good at: **My chats with Bob**, or **A lesson set I have** (a
`lessons.jsonl`), or **A lesson set I wrote or built here** once you have one (guide 3). Only use lessons that pass
the filter; never the Nov 8 to 14 sets, never held-out jobs.

![Lessons choices](img/02-c-lessons.png)

**4.** Press **Next**. Tick **Cut experts**, then pick:

1. **Keep every skill covered (recommended)**: keeps the experts each skill needs, not only the busiest.
2. **95% (recommended)**: each skill keeps the experts doing 95% of its work.
3. **As many as the skills need (recommended)**: Bob works out the number. Or pick a fixed number per layer; each
   line shows the size it makes.
4. **Try it first, before cutting**: scores the model with only the kept experts switched on, before anything is
   cut. Tick it, and tick **Stop if it scores more than 10 points lower on the Lab test** under it.

![Cut settings](img/02-c-how.png)

**Fold the rest in, instead of dropping them** merges each dropped expert into the kept one most like it. Slower,
needs the full-size file, and still needs healing after.

**5.** Press **Next**. **Where it runs: This replicant matrix** (this computer, free).

![Where it runs](img/02-c-where.png)

**6.** Press **Next**. Read the **Ready** line (1) and **What it takes** (2). The right column is the healing run on a
rented card: it is only a plan, with caps of 0, and nothing rents. Press **Start** (3).

![Ready, What it takes, Start](img/02-c-start.png)

**7.** When it's done, the job under **Lab jobs** shows how many experts it kept for each skill and the worst layer.
Check it with guide 5, then heal it with guide 4.

## C. Cut from what you saw inside (fNRI)

Tab **Look inside**, page **fNRI**: pick the model, ask it something, and see which experts light up. **Cut these
out** opens Make a brain at step 3 with that keep list filled in. **Send to the Forge** puts the list in the Forge's
keep-file list for a rented cut.

## In Lightsmith

**Build > Model builder > MoE expert pruning** (same steps), **Interpretability > MoE router tracing** (fNRI) and
**Router statistics** (the usage map).

![Lightsmith: MoE expert pruning](img/ls-02-build.png)

![Lightsmith: MoE router tracing](img/ls-02-peek.png)

## Not in the tools yet

- **REAP scoring** (router weight times what each expert adds) as a cut method. Steps lists it as "Runs here only,
  until its smoke test is built"; Make a brain cuts by coverage or by how busy each expert is.
- **Cutting in steps** (one rung at a time, folding as it goes) and cutting on a rented card from Make a brain.
  The Forge plan has rungs, but "Fold experts" on a card waits for the next Forge build.
- WickTrim's planner (cuts and bits under one byte budget).
