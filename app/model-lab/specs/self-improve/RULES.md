# When a change is kept

One check decides for every change the loop makes: a skill edit, a fact, or a repair of the model's weights. It asks both versions the same questions and marks the answers. It is the check from the report [Different is not worse](https://huggingface.co/spaces/MouseWurX/Different-is-not-worse) (section 3.5), joined with the owner's rule for keeping a change: no part worse, and one part ahead. The program is [`answers.py`](../../repair/answers.py).

## The check
1. Both versions get the same questions, model file, engine, app build, settings and random seeds, the same number at a time, with `--saving off`. Only the change differs. The settings are the ones the model's makers recommend.
2. A program marks every answer. No answer, stuck or out of room counts as wrong. If the marking itself fails, the question is left out for both versions and listed. No question is left out for any other reason.
3. A question's score is its share of tries that were right. The change is the new score minus the old one, averaged over the questions.
4. Always given together: how many questions the change **fixed**, how many it **broke**, the change in points with its **95% range**, and **luck**.
   - Range: draw the questions again at random 10,000 times and keep the middle 95%.
   - Luck: flip each change's sign with a coin 10,000 times and count how often the total is at least as big, in either direction.
   - Questions with the same `group` are one story with other numbers. They are drawn and flipped together, so ten copies don't pass for ten pieces of evidence.
5. The verdict comes from the range: wholly above 0 is **better**, wholly below 0 is **worse**, wholly within 5 points of 0 is **same**, anything else is **can't tell**. "Can't tell" means the test was too small to see it, not that there is no harm. The look back is there for harm that a test missed.
6. Beside it, never mixed in: stuck and empty replies, out of room, length. For a change to weights, also KLD from its parent. KLD says how far the model moved, not whether it got better, so it has no say.
7. Each kind of question gets the same sums. A kind is **clearly ahead** when its whole range is above 0 and luck is at most 5%, and **clearly worse** the other way round.

## The rule: no part worse, and the part it was made for ahead
Every change is made for one part, named before the test: a weak point, or for a repair, not getting stuck. The change is kept when that part is clearly ahead and nothing else is clearly worse. Not everything has to improve. If all questions together come out clearly ahead, that counts too. The change may use at most 1.25 times the tokens.

Another kind that comes out ahead by surprise makes the change promising. With ten kinds, one looks ahead by luck in about 1 test of 6, and useless changes would pile up, because every kept change is built on.

A skill the model wrote must also not do worse on practice than no skill at all: if no skill gets 2 more right in a round, the edit is dropped. In one [benchmark](https://arxiv.org/abs/2602.12670), skills that agents wrote for themselves scored 8 to 12 points below none. The answers without a skill are kept, so this costs 40 answers once for each weak point.

## In small steps, so a dud costs little
Practice first, on questions the loop may see: 2 rounds of the weak point's 20 questions. It goes on with at least 2 more right in a round. Then the hidden set, 200 questions from 100 stories, 20 of each kind:

1. **Is it ahead?** Only the weak point's 20 questions, 2 rounds at a time, at most 8. Stop with a win as soon as it is clearly ahead (range above 0, luck at most 3%). Stop without one when it isn't ahead after 2 rounds, or luck is over 55% after 4 or over 25% after 6.
2. **Does it harm?** Only for a win. The other 180 questions, 1 round and then 2 more. Stop when a kind is clearly behind (luck at most 3%), or all of them together are behind with luck at most 10%.

3. **Has a part slid since the start?** Only for a change that passed both. Each other kind is also compared with the very first version, on the same questions and rounds. A kind that looks clearly behind it (luck at most 5%) gets 6 more rounds. If it is still 15 points or more below, the change is held back: saved, not live, with the fix it needs (below). Smaller drops are only shown.

**The change must have been used.** A skill line, a fact or a tool rule that was never loaded or looked up in any of the new version's answers can't be what made it better. The run logs when it comes into play. Without that, the change is at most promising.

The parent's answers are kept, so only the new version has to answer. Both use the same seeds, and each round has its own. A lucky set of kept answers can't stand in the way for long: a new hidden set, after at most 5 changes, is answered afresh.

| | New answers | At 25 seconds each, one at a time | At 7 seconds |
|---|---|---|---|
| A dud, usual | 40 to 80 | half an hour | under 10 minutes |
| A good change, usual | 500 to 600 | about 4 hours | about 1 hour |
| The most there can be, no kind asked again | 700 | 5 hours | 1.4 hours |
| Each kind asked again in step 3 | 120, and once 120 by the first version | up to 1.7 hours | up to half an hour |
| The first version, once for each hidden set | 540 to 600 | about 4 hours | about 1 hour |

The seconds are worked out from one model at 19 and at 72 tokens a second and 500 tokens an answer. The loop measures its own on its first run and shows the hours before it starts. Answers are saved one by one, so a run can stop at any moment and go on later.

## What happens to the change
| Tier | When | What is saved |
|---|---|---|
| Active | The rule above holds | The change. It is live, and the next tries build on it |
| Needs a fix | It won its own part, but another kind got clearly worse or is far below the first version | The change, held back, with the fix most likely to help as its label: **needs a skill edit**, **needs a fact**, **needs weight programming**, **needs training** and so on |
| Promising | Nothing clearly worse, and something leans ahead (luck at most 20%) | The change, first in line for more questions |
| Uncertain | No clear sign either way | The change, left alone |
| Clearly worse | Its own part or all questions together are clearly behind | Only a record, so it isn't tried again |

- **Every active change goes live by itself, and the owner is told each time.** That holds for a skill edit, a fact and a checkpoint of the model alike (the owner's word, December 28, 2026). It is used from the next new chat, never in the middle of one. An active checkpoint is then the main model. Nothing waits for a tap.
- **The notice informs, it doesn't ask.** One for each change that goes live, and one when a change is taken back. It says in plain words what changed and why, what got better, whether anything leaned the wrong way, and which version it replaced, with a button to undo it. It never opens over the owner's work, and the loop doesn't wait for it to be read. All notices stay in one list, oldest to newest, so the owner can see how the model has evolved. A notice may give counts from the hidden test, never its questions or answers, and the loop can't read the list.
- **One LoRA, never a stack.** Each checkpoint is one file that holds every kept fix before it. Its rank stays at its parent's, so it doesn't grow or slow down with the rounds. A trained fix is folded into that rank before it is tested, so what is tested is what is kept.
- A promising change gets at most 2 more tests, on questions it has not met, and is judged on all its answers together. Then it is active, or uncertain. If the active one has moved on, the fix is made again on that one and tested afresh.
- Every saved change names its parent and the parent's fingerprint. Going back is one step. What was undone isn't tried again.

## A change that needs a fix
It won, so it isn't uncertain: we know what is wrong with it. It can't go further until a fix is made on it and the fixed version passes the whole rule. The loop goes on from the active version meanwhile.

**What the loop looks at.** Up to 20 practice questions of the hurt kind, never hidden ones, that the older version got right and the held one gets wrong. The older version is the parent, or the first version when the kind has slid below that. With fewer than 5 of them, it can only guess. On these it tries what is cheap, 2 rounds each:

| Trial | If the answers come back, it needs |
|---|---|
| The older version's skill text, and no skill text at all, with the present weights | a skill edit |
| The missing fact put in front of the question | a fact in Lightwell |
| The engine lets only valid tool calls through, with "no tool" left open (tool questions only) | the tool grammar, an engine setting |
| The change since the parent at 70%, 50% and 30%. For a kind that slid over many steps, the change since the first version | weight programming |
| The same LoRA on the 8-bit file | more bits: a bigger file, or a pull towards the 8-bit one |
| Nothing above brings them back | training: checked lessons in the queue |

The held version answers the same questions again as well, because some come right by luck alone. A trial counts when it brings back at least half of them and at least 25 points more than asking again. The best one names the label; when two are equal, the cheaper one.

The best strength is the best of several tries, so it proves nothing by itself: the fixed version still takes the whole test.

Without a trial that counts, the signs on the broken replies decide, such as stuck, out of room, a broken form or a tool that doesn't exist. Stuck replies need weight programming, and the repair loop looks for the experts at fault. Without a sign either, the guess is to mend what was changed: the text for a skill, the entry for a fact, the weights for a repair or training.

A clean but wrong answer looks the same for a missing fact and for forgetting. Only the trial with the fact tells them apart.

**Saved with it:** the hurt kinds, the problem type, how many answers broke and with which signs, what each trial brought back, the label, and whether it was shown by a trial, read from the signs or guessed.

**If the fix fails** the test, the label moves on to the next best fix that hasn't been tried. When every fix known for the problem has failed, the change becomes uncertain and is left alone. Training runs only when the owner schedules it.

**Keeping score.** Each case keeps its first label and the fix that worked in the end, so the loop can show how often it was right. How well it predicts, and the numbers 5, half and 25 points, are unproven in our lab, as we have yet to test: there are no real cases yet. The program is [`needs.py`](../../repair/needs.py). The problem types, their signs, the fixes for each and where that comes from are one list, [`fixes.json`](../../repair/fixes.json). New findings go in there.

## The first version, and the ones in between
- **The first version** is the model as it was when it entered the loop, with whatever training it had by then: the first skill text on the first weights. It never moves. While the weights haven't changed, that is the first skill text on the present model file. Once a LoRA has gone active, the first version runs with the LoRA it came with, if any, in an engine start of its own. A different base model starts the loop, and its first version, afresh. The parent alone is not enough: five drops of 4 points each pass five tests and add up to 20. The idea is from [TAME](https://arxiv.org/pdf/2611.40416), which compares every kind of job with a fixed starting version.
- **The plain model** it was trained from is a second reference. It is the same model file without any LoRA, so it needs no second file, only its own engine start. Until a LoRA is in use it is the present model, and there is nothing to show. It answers each question once, its scores are shown for each kind, and it never holds up a change. A kind clearly behind it goes to the front of the weak points.
- A kind that has fallen below the first version also goes to the front.
- **The trend** uses the checkpoints in between. Every kept checkpoint has answered the same hidden set, so it costs no extra answers while that set is in use. For each kind it tries every place to split the row of checkpoints and compares all those before with all those after (luck at most 0.5%). It shows which kind fell and at which checkpoint. It is only a hint: it puts that kind first and points to the change to look at, and it never holds back or undoes anything. Comparing each checkpoint with its neighbour is not done, because 20 questions a kind are too few for that. The programs are `fallen` and `trend` in `answers.py`.

## Looking back
Small harms that no single test shows can add up. So after every 3 kept changes, the active version is compared with the last one proven good, on 200 questions of every kind. Both answer them once more, with a new seed: the kept answers are the ones that got the changes in, so they flatter the active version. The hidden set may be used for it, and it doesn't count as one of the 5 uses. Clearly worse: go back to that one. Clearly better: the active one is now the one proven good. Can't tell: go on. It never holds up a change.

A hidden set is retired after 5 changes have been tested on it, and Models makes a new one.

## A repair of the weights
The same rule, in one test. The part is not getting stuck. It is clearly ahead when the whole range shows fewer stuck replies, luck is at most 5%, the same change to other, equally busy experts leaves more stuck, and no more replies run out of room.

## Before the loop rewrites anything
1. Compare the app with itself on practice, with two different seeds and nothing changed. All questions together should come out neither clearly ahead nor clearly behind. If they do, repeat it once; twice means something is wrong with the test.
   How many answers break in this plain rerun is kept, and shown beside every later count of broken answers. Some break with nothing changed.
2. Compare skills off (old) with skills on (new) on practice, then on the hidden set, all questions, 4 rounds. That uses one of the 5 hidden tests.
3. If more than 90% of practice answers are right with nothing changed, the questions are too easy to show a gain. Tell Models.

## Keeping the hidden set hidden
- Models holds the hidden questions. They are not in this folder or in any repository. They go somewhere the loop, its model and its tools cannot read.
- The hidden test tells the loop only the tier, and for a change that needs a fix the kinds it hurt. Fixed, broke, range, luck and the other kinds go into a result file for the owner, which the loop cannot read. No question, answer or score from it goes into a log, a handoff, a lesson or the rewriting model.

## How sure this is
Simulated with assumed answer rates, not measured on a model. Real flips on a real model: unproven in our lab, as we have yet to test. The hidden test by itself, on the hidden set's own shape (100 stories, two questions each). The second number assumes a change also moves single stories up and down.

| What the change really does | Active | Answers |
|---|---|---|
| Nothing | 1 to 3 in 100 | 75 |
| Weak point +10 points | 32, or 17 | 300 |
| Weak point +20 | 72, or 65 | 520 |
| Weak point +30 | 86, or 81 | 600 |
| Weak point +20, another kind -10 | 65, or 45 | 530 |
| Weak point +20, another kind -20 | 40, or 33 | 470 |
| Everything -3 | 1 | 65 |

A second simulation made many changes in a row, for the same number of answers (10,000), with questions that differ more. Gain over all kinds, in points:

| Test | 1 change in 5 helps | 1 in 20 helps | none helps |
|---|---|---|---|
| One test, any kind ahead wins, 20 questions a kind | +7.9 | -2.2 | -3.4 |
| The same with 60 questions a kind | +5.2 | -0.1 | -1.3 |
| Two big steps, 240 of the weak point, then 300 of each other kind | +2.7 | +0.4 | -0.1 |
| **Small steps, as above** | **+8.7** | **+0.6** | **-0.4** |

The weak side: harm of 10 to 20 points in one other kind still gets by in about half of the tests of a good change, because 20 questions a kind are few. More stories for each kind would help most. The look back halves the damage of a long run of bad luck at best.

A third simulation (1,200 long runs of 12,000 answers for each row) added step 3. "Fell" means that some kind was at some time that far below the first version.

| Changes on offer | Step 3 | Gain | Fell 10 or more | Fell 15 or more | Fell 20 or more |
|---|---|---|---|---|---|
| 1 in 5 helps, a third of those harm another kind | no | +7.9 | 59% | 41% | 14% |
| | yes | +6.3 | 45% | 22% | 2% |
| 1 in 3 helps, two thirds of those harm another kind | no | +5.6 | 93% | 76% | 38% |
| | yes | +4.0 | 82% | 48% | 6% |
| 1 in 20 helps | no | +1.2 | 48% | 32% | 11% |
| | yes | +1.1 | 35% | 18% | 3% |

About half of the lost gain is the time the first version needs to answer each new hidden set. Holding a change back already at 5 or 10 points below cost more gain, so it is not done. Drops of 10 points still get through often.

The trend, in a simulation of 9 checkpoints with 2 rounds each, both set to one false alarm in 10 runs:

| What happens to one kind | Seen by first against newest | Seen by the trend |
|---|---|---|
| Falls 10 points at checkpoint 3 | 12% | 24% |
| Falls 15 points at checkpoint 3 | 30% | 64% |
| Falls 20 points at checkpoint 3 | 58% | 94% |
| Slides 2 points a checkpoint | 23% | 41% |
| Slides 4 points a checkpoint | 90% | 99% |

Letting the trend undo changes by itself did not lower the drops much and cost gain, so it only points.

The first hidden set had 100 questions but only 23 stories, about 2 for each kind. That is too few to call any kind ahead, so it is replaced.
