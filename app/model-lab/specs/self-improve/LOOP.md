# The loop: weak points first

The owner picked this order on December 26, 2026. It replaces "skills, then weight training, then weak points".

The owner starts or schedules each run. There is no fixed nightly run. Work waits in a list until then.

## What one run does
1. Read `progress.json`. Carry on with the open weak point, or take the worst one that isn't finished. A kind that has fallen below the first version, or that the trend points at, goes first, then a kind clearly behind the plain model (RULES.md).
2. Pick its fix, cheapest first:
   - doesn't know how to do the job: a skill edit
   - missing fact: a Lightwell entry, looked up and sourced
   - still can't do it after 3 failed skill edits: checked lessons go in the lesson queue
3. For a skill edit, make at most 3 small changes (add, remove or replace a line). Show the writer the edits that already failed, with how many practice answers each one won and broke. When the text has grown to 1.5 times its first length, the next edit may only take lines out.
4. Try the edit on the questions of that kind it got wrong, plus as many it got right. Drop it if it doesn't gain at least 2 answers net.
5. An edit that passes takes the practice and hidden tests in RULES.md, and lands in one of that file's tiers:
   - active: saved and live from the next new chat, and the next weak point builds on it. The owner gets a notice, not a question (RULES.md). Each one is saved on its own, so one can be undone without losing the others;
   - promising: saved, and tested again before new ideas are tried;
   - needs a fix: it won but hurt another kind. Saved with the fix most likely to help as its label, which goes on that fix's list; it is tested again when the fix is made (RULES.md);
   - uncertain: saved and left alone;
   - clearly worse: only a record of it.
6. Save progress after every step.

Changing the model's weights is a separate repair, not a stage of the loop. The app needs one new thing for it: when a new chat starts, load the LoRA that `checkpoints/active.json` names, after checking its sha256. If the file is missing or its sum is wrong, keep the last good one and say so.
- For a mixture-of-experts model that gets stuck repeating itself: the repair loop in [`model-lab/repair/`](../../repair/README.md). It finds the experts at fault, fixes their weights in the LoRA and saves the fix as a new checkpoint beside its parent. The same check in RULES.md decides whether it is kept. The active checkpoint is the one the app loads in new chats. It is one LoRA file that holds every kept fix, never a stack.
- Best candidate so far: small scale changes that pull a squeezed file back towards its own 8-bit version. On Qwen3 0.6B at IQ3_XXS, loops fell from 39 to 2 of 96 fresh maths replies, and right answers went from 12 to 21, which may be partly luck (8-bit file: 0 loops, 51 right). One small model, one try. On a mixture-of-experts model it is unproven in our lab, as we have yet to test.
- It can't add a skill the 8-bit file lacks. Lessons are for that.
- Models makes the repaired file outside the app, as a new file of the same size. The original stays. To the loop it is a changed model file, so finished weak points are measured again.
- The R3 way (arXiv 2612.35479, random patches picked by score) is set aside: its gains on fresh tests could not be told from chance.

## Never starting over
`progress.json` holds one entry for each weak point (`kind`):

    {"kind": "order", "state": "open", "right": 21, "asked": 40, "fix": "skill",
     "tried": [{"edit": "...", "result": "failed first try", "at": "2026-12-26T02:00:00-06:00"}],
     "for": {"model_sha256": "...", "app": "0fd2ba05", "skill_sha256": "..."}}

- An edit in `tried` also keeps its result (`active`, `needs ...`, `promising`, `uncertain` or `worse`), its parent's fingerprint and its practice numbers: fixed, broke, range and luck. Of the hidden test it keeps only the tier, and the hurt kinds when a fix is needed.
- States: `open`, `won`, `lessons queued`, `nothing helped`. The last three are finished. An older file may still say `waiting for tap`: read it as `open`, and test its edit by today's rule before it goes live.
- The weak point is the `<kind>` in a practice id: `p-<kind>-01`. There are 10 kinds, 20 questions each.
- A finished weak point is not tried again unless the model file, the app's chat loop or tools, or the practice questions change. Then only its score is measured again, and it reopens only if it got worse: at least 3 fewer right of its 20, averaged over 2 rounds. In our simulation luck alone does that about 2% of the time (a drop of 2 is about 8%).
- An edit already in `tried` is never tested twice.
- When every weak point is finished, the run says so and stops. It needs new practice questions from Models; it does not go round again.

## The lesson queue
- `lesson-questions.jsonl` holds the questions lessons are made from: 600, 60 for each weak point, ids `l-<kind>-01`. Use only the kinds that are marked as needing lessons.
- The model may answer them itself. Ask each one 4 times. Keep a question only if it got 1, 2 or 3 of the 4 right: with 4 it can already do it, with 0 there is nothing to learn from.
- From a kept question, save one right reply, the shortest, with its tool calls. A program checks the answer and the tool rules. The model's own say-so is not a check.
- Questions it got 0 of 4 on go in a separate list. They need a stronger teacher, which Models picks.
- Format: one line of `messages` and `tools`, as in [the lesson scorer's rules](../lesson-scorer/RULES.md), which also hold the never-train list. A lesson must pass that scorer.
- How many lessons make a training run worth it is unproven in our lab, as we have yet to test. Models checks the queue before any training.
- Missing facts go to Lightwell, not into lessons.
- No practice question, hidden question or benchmark question becomes a lesson, reworded or not.
- The owner can see the queue. Training on it runs only when the owner schedules it.

## Where it comes from
- Small edits, a gate and a memory of failed edits: SkillOpt (arXiv 2605.23904).
- Lessons from the model's own weak spots: SwS (arXiv 2506.08989).
- The numbers 3 changes, 3 failed edits, 2 answers, 3 fewer right and 4 tries are our starting guesses, unproven in our lab, as we have yet to test.
