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

## In small steps, so a dud costs little
Practice first, on questions the loop may see: 2 rounds of the weak point's 20 questions. It goes on with at least 2 more right in a round. Then the hidden set, 200 questions from 100 stories, 20 of each kind:

1. **Is it ahead?** Only the weak point's 20 questions, 2 rounds at a time, at most 8. Stop with a win as soon as it is clearly ahead (range above 0, luck at most 3%). Stop without one when it isn't ahead after 2 rounds, or luck is over 55% after 4 or over 25% after 6.
2. **Does it harm?** Only for a win. The other 180 questions, 1 round and then 2 more. Stop when a kind is clearly behind (luck at most 3%), or all of them together are behind with luck at most 10%.

The parent's answers are kept, so only the new version has to answer. Both use the same seeds, and each round has its own.

| | New answers | At 25 seconds each, one at a time | At 7 seconds |
|---|---|---|---|
| A dud, usual | 40 to 80 | half an hour | under 10 minutes |
| A good change, usual | 500 to 600 | about 4 hours | about 1 hour |
| The most there can be | 700 | 5 hours | 1.4 hours |

The seconds are worked out from one model at 19 and at 72 tokens a second and 500 tokens an answer. The loop measures its own on its first run and shows the hours before it starts. Answers are saved one by one, so a run can stop at any moment and go on later.

## What happens to the change
| Tier | When | What is saved |
|---|---|---|
| Active | The rule above holds | The change. It is live, and the next tries build on it |
| Promising | Nothing clearly worse, and something leans ahead (luck at most 20%) | The change, first in line for more questions |
| Uncertain | No sign either way, or something else got worse | The change, left alone |
| Clearly worse | Its own part or all questions together are clearly behind | Only a record, so it isn't tried again |

- **Active checkpoints of the model go live.** The app loads the active one in the next new chat, never in the middle of one, and it is then the main model. A skill edit still waits for the owner's tap.
- **One LoRA, never a stack.** Each checkpoint is one file that holds every kept fix before it. Its rank stays at its parent's, so it doesn't grow or slow down with the rounds. A trained fix is folded into that rank before it is tested, so what is tested is what is kept.
- A promising change gets at most 2 more tests, on questions it has not met, and is judged on all its answers together. Then it is active, or uncertain. If the active one has moved on, the fix is made again on that one and tested afresh.
- Every saved change names its parent and the parent's fingerprint. Going back is one step. What was undone isn't tried again.

## Looking back
Small harms that no single test shows can add up. So after every 3 kept changes, the active version is compared with the last one proven good, on 200 questions of every kind. Clearly worse: go back to that one. Clearly better: the active one is now the one proven good. Can't tell: go on. It never holds up a change.

A hidden set is retired after 5 changes have been tested on it, and Models makes a new one.

## A repair of the weights
The same rule, in one test. The part is not getting stuck. It is clearly ahead when the whole range shows fewer stuck replies, luck is at most 5%, the same change to other, equally busy experts leaves more stuck, and no more replies run out of room.

## Before the loop rewrites anything
1. Compare the app with itself on practice, with two different seeds and nothing changed. It should not pass. If it does, repeat it once; twice means something is wrong with the test.
2. Compare skills off (old) with skills on (new) on practice, then on the hidden set, all questions, 4 rounds. That uses one of the 5 hidden tests.
3. If more than 90% of practice answers are right with nothing changed, the questions are too easy to show a gain. Tell Models.

## Keeping the hidden set hidden
- Models holds the hidden questions. They are not in this folder or in any repository. They go somewhere the loop, its model and its tools cannot read.
- The hidden test tells the loop only the tier. Fixed, broke, range, luck and the kinds go into a result file for the owner, which the loop cannot read. No question, answer or score from it goes into a log, a handoff, a lesson or the rewriting model.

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

The first hidden set had 100 questions but only 23 stories, about 2 for each kind. That is too few to call any kind ahead, so it is replaced.
