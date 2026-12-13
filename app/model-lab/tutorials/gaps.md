# Not in the tools yet

Everything the guides marked **Not in the tools yet**, in one list. The Lab's code now belongs to Lightsmith, so the
block below is written for the Lightsmith project. Copy it whole.

Found on 7 December 2026 against Bob 1.5.256 and Lightsmith main (Lab page). Each item says where the guide is.
Specs for items 1, 11 and 12 (inputs, steps, outputs, costs, gates): [../specs/](../specs/README.md).

Model-side specs for these items are in [`../specs/`](../specs/README.md). Items 7 and 9 (lesson filter and guards):
[`../specs/lesson-scorer/RULES.md`](../specs/lesson-scorer/RULES.md).

```text
From the Models project: what our model work needs in the Lab, found while writing the click-by-click guides
(Bob repo, app/model-lab/tutorials/). The owner wants all real model work done in the app by hand, no scripts.
Each item is missing in both Bob's Lab and Lightsmith's Lab page unless it says otherwise.

Quantize (guide 1)
 1. WickTrim: a Make a brain job that plans expert cuts and bits per part under one byte budget, by drift, and
    writes WQH files. Today only in rental kits.
 2. More squeeze methods at the same size: GPTQ rounding, trellis codes, bits by part, Q2_0 for odd shapes, the
    busy/rare expert split (needs Lamplight 0172). The Lab makes stock types only (Q8_0 to Q3_K_M, Q2_K on the ladder).
 3. KLD (drift of next-word odds from BF16 or Q8_0, say which) and "same top word" on the ladder and on every
    made model, beside Surprise (perplexity). Spec: Bob app/model-lab/specs/kld.md.
 4. Make running files on a rented card from the Lab (started in Bob draft PR #450, the Lab Workbench).

Cut experts (guide 2)
 5. REAP scoring as a cut method in Make a brain (Steps says "runs here only, until its smoke test is built").
 6. Cut in steps (one rung at a time, folding as it goes), here or on a rented card, from Make a brain.

Lessons (guide 3)
 7. The full lesson filter: keep a lesson only if its tool calls are clean, the job was done well and the answer
    is right (a scorer, not only Clean's made-up-tool-call and repeat check). Show passed and failed counts.
 8. A hand review page: read lessons, mark right or wrong. Clean already reads a hand review; nothing writes one.
 9. Guards: a "never train" mark on a lesson set (for the poisoned Nov 8 to 14 sets), a check that no lesson
    matches a held-out test job, and a warning when a Hugging Face set is added without a date or source.
10. Show our deterministic split (training third, heal two-thirds) and each set's passed count.

Train and heal (guide 4)
11. Our heal: tune only a squeezed file's scales and norms toward the full model's odds, on scorer-passed lessons
    plus about 25% neutral wiki text.
12. Start the healing run straight from Make a brain after a cut (today it says the Lab can't start it yet).
13. Forge ways still marked not ready: fold experts on a card, blend two Bobs, stitch brains in as experts, teach it
    to need fewer experts.
14. Full training of every expert on a big mixture-of-experts model (Full is "small brains only"). The owner's rule:
    any model we can run, the Lab must fully support, including training every expert.
15. Show the rental watchdog (download floor, no-progress stop) on Forge runs started from the app, and prove it
    runs there.

Check results (guide 5)
16. The 65 held-out Bob jobs, three rounds, as one test in Challenges, with the round-to-round swing shown.
    Spec: app/model-lab/specs/heldout-jobs-pack.md.
17. Apply our quality bar for you: one level down passes at most 3% worse Surprise; 3 to 5% only after a jobs check;
    over 5% fails. Spec: app/model-lab/specs/quality-bar.md.
18. Side-by-side run comparison with lineage: parent model, lesson set and its hash, method, cost.

Ask Bob (guide 6)
19. A Lab tool for the chat model: start, stop and watch Lab jobs, fill in a Lab form, read a job's report, and
    write a Forge plan from a sentence. Spending still only from the owner's own press on the purchase card.

Lightsmith only
20. No release to install yet, so daily work happens in Bob's Lab.
21. Model builder: the job cards overflow at a 1280-wide window (MoE expert pruning and Full pipeline are cut off
    on the right). Seen in a headless picture of the page.
```
