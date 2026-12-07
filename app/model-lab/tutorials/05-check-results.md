# 5. Check the results

Every model the Lab makes takes the Lab test before it can go into Bob. These are the ways to look closer.

## A. Challenges (scores out of 100)

**1.** Tab **Test** (1), page **Challenges** (2).

![Test, Challenges](img/05-ch-tab.png)

**2.** Tick the model (1). The first six packs start ticked, with **Quick quiz** (2), the Lab test, among them. For agent
work also tick **Use the tools** (3) and **Agent errand** (4). Each line says how many questions and about how long.

![Pick the model and the packs](img/05-ch-pick.png)

**3.** Tick **Show the wobble** (1) when you compare two close models: it runs each pack three times and shows ±, so
a small win isn't taken for a real one. Press **Run the challenges** (2).

![Show the wobble, Run the challenges](img/05-ch-go.png)

**4.** Scores land on the **Scoreboard** below. Run the parent model too, with the same packs, and compare.

![Scoreboard](img/05-ch-board.png)

## B. The size ladder (Surprise)

After **Test > Smaller** (guide 1, part B), the table shows each size with Lab score, words a second and Surprise
(perplexity). Lower Surprise is better; the full-size model is the mark.

Our rule: one level down passes if Surprise is at most 3% worse than the level above. 3 to 5% worse passes only after
a real-jobs check, as a smaller option, never the default. Over 5% fails.

## C. Taste test (blind, side by side)

**1.** Tab **Test**, page **Taste test** (1). Pick the **First brain** (2) and **Second brain** (3). Questions are
optional (empty uses Bob's 12 everyday ones). Press **Start** (4). You pick the better answer without seeing names.

![Taste test](img/05-taste.png)

**2.** **Check the judge first** (same page): after 20 of your picks, a judging model picks between the same pairs, both
ways round, and you see how often it agrees with you. Do this before trusting **Best answers** on the Teach tab.

## D. Everything in one place

Tab **My Lab**: models you made, scores, fNRI scans, size ladders, lesson sets, saved recipes and recent jobs. Each
list opens the page it lives on.

![My Lab](img/05-mylab.png)

## In Lightsmith

**Evaluate > Benchmarks** (Challenges), **Pairwise evaluation** (Taste test), **Quantization ladder**,
**Context length** and **Speculative decoding**.

![Lightsmith: Benchmarks](img/ls-05-evals.png)

## Not in the tools yet

- **KLD** (drift of next-word odds from the full-size model) and "same top word". The Lab measures Surprise only.
- **The 65 held-out Bob jobs**, three rounds, as one test. Challenges has its own packs (Agent errand, Job speed,
  Use the tools), not our held-out jobs.
- **The 3% / 5% Surprise rule** applied for you: the ladder shows the numbers, you do the sums.
- **Side-by-side run comparison** with lineage (which lessons and which parent made each model).
