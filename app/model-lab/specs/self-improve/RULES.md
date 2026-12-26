# What counts as a win

The old version is the skill in use now. The new version is the loop's rewrite. Both run on the same model file, engine, app build, settings and random seed, the same number at a time, with `--saving off`.

The numbers are in `rules.json`, in Lightsmith's format:

| Step | Questions | Goes on when |
|---|---|---|
| Practice | 200 | at least 4 more right than wrong among the answers that changed, and luck alone would do that at most 20% of the time |
| Hidden | 100 | at least 5 more, and luck alone would do that at most 5% of the time |

The new version may use at most 1.25 times the tokens. A win waits for the owner's tap. It never goes live by itself.

## Before the loop rewrites anything
1. Compare the app with itself on practice, with two different seeds and nothing changed. It should not pass. If it does, repeat it once; twice means something is wrong with the test.
2. Compare skills off (old) with skills on (new) on practice, then on hidden if practice passes.
3. If more than 90% of practice answers are right with nothing changed, the questions are too easy to show a gain. Tell Models.

## Keeping the hidden set hidden
- Models holds the 100 hidden questions. They are not in this folder or in any repository. They go somewhere the loop, its model and its tools cannot read.
- The hidden test reports only WIN or NO WIN. No question, answer or score from it goes into a log, a handoff, a lesson or the rewriting model.
- One rewrite, one hidden test. After 5 hidden tests the set is retired and Models makes a new one.

## How sure this is
Simulated with assumed answer rates, not measured on a model:

| True gain | Wins with each question asked once | Wins with 2 practice and 4 hidden rounds |
|---|---|---|
| None | under 1% | under 1% |
| 5 answers in 100 | about 15% | about 50% |
| 7.5 in 100 | about 45% | about 85% |
| 10 in 100 | about 65% | about 99% |

The last column also needs the score to be the net difference on each question over all its rounds, tested by flipping the signs at random (an exact sign-flip test) instead of the plain sign test. So `rounds` and that test are worth adding to the runner. Until then, small real gains will often be missed, but useless edits rarely get through.
