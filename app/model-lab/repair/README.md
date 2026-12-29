# The repair loop

Some models get stuck: they repeat the same words until they run out of room. In a mixture of experts model the cause can be a
few experts. This program finds them, fixes their weights in the model's LoRA, and saves the fix as a new checkpoint. It keeps
the fix only if it does better on questions it has never seen. It repairs; it doesn't teach anything new.

The model file and the LoRA you start from are never changed. Every fix is a new file beside its parent, with a record of
where it came from.

## What one round does

1. **Runs jobs** and collects the replies that get stuck. Fewer than 6, and it stops: there is nothing to judge a fix by.
2. **Restarts them** and counts how many get stuck again, with the LoRA and with it off. Just before the loop the text itself can
   carry any model on, so for each reply it looks for the latest point (just before the loop, then 75%, 50% and 25% of the way
   to it) where the LoRA gets stuck and the model without it doesn't. If they get stuck without the LoRA everywhere, the fault
   is in the model file.
3. **Finds the experts.** It switches off halves of the LoRA's pieces, then halves of those, until it has the smallest set
   that stops the loops. It then switches off other, equally busy experts. If that helps as much, the find is not proven and
   it stops. How often an expert fires is not proof: repeated text makes the same experts fire by itself.
4. **Fixes them, the gentlest way first:**
   - turns the experts' own LoRA pieces to 75%, 50%, 25%, then 0, then up to 150% and 200% (exact, no training);
   - if that isn't enough, trains only those experts for a short while on good replies (`train.py`);
   - if their weights can't be fixed, chooses them less (`less.py`).
5. **Tests the fix** on new jobs of every kind, against the parent and against the same change made to other experts.

The rule is the self-improvement loop's own, in [RULES.md](../specs/self-improve/RULES.md) (`answers.py` does the sums): nothing
clearly worse, and the part it was made for clearly ahead, which here is not getting stuck. A fix is:

- **better**: the rule holds. It is saved and becomes the active checkpoint.
- **promising**: nothing clearly worse, and something leans ahead. It is saved. Write new final questions and run `again`, at most twice; it is judged on all its answers together.
- **held**: it won, but another kind of job got worse. It is saved with the fix it needs: a skill edit, a fact, the tool grammar, weight programming, more bits or training (`needs.py`, from the list of problems and fixes in `fixes.json`; how well it predicts is unproven in our lab, as we have yet to test). When a fix has been tested, tell it with `tried`: a failed one moves the label to the next best.
- **uncertain**: no clear sign either way. It is saved and left alone.
- **worse**: right answers as a whole, or stuck replies, are clearly worse. Only its record is kept, so it isn't tried again.

From the second round on, the very first LoRA answers the final questions too. If a kind of job is clearly below it, by 15 points or more, the fix is held back: small drops that each pass can add up.

After every 3 kept checkpoints the next round first looks back: the active one against the last one proven good. It goes back only if it is clearly worse.

`checkpoints/active.json` names the one LoRA file to load, with its sha256, and the one before it. `back` makes the one before it active
again. The app's undo button does the same: the app lists the sha256 of an undone checkpoint under `"undone"` in `lora.json` in the `out`
folder, and `run`, `again` and `look` then go back to before it, and before anything built on it. If it is undone while one of them runs, nothing is saved. Each checkpoint already holds every kept fix before it, so LoRAs are never stacked. The file keeps its parent's rank, so
it doesn't grow: turning a piece changes numbers in place, and a trained piece is folded in before the test (untouched experts stay exact).

If nothing works, the round lists the stuck questions for lessons.

## Running it

You need Lamplight, Python with `numpy` and `gguf`, and for `train.py` also `torch` and `transformers`.

    python repair.py run config.json      one round; run it again to carry on after a stop
                                          (a finished round starts anew when the questions or settings change)
    python repair.py show config.json     the checkpoints and which one is active
    python repair.py back config.json     go back to the checkpoint before the active one
    python repair.py again config.json 3  ask promising checkpoint 3 more questions; give the config new final questions first
    python repair.py tried config.json 3 "weight programming" failed
                                          what came of a fix tried on held checkpoint 3 (passed or failed)
    python repair.py look config.json     look back now
    python answers.py old.jsonl new.jsonl compare two sets of marked answers
    python test_repair.py                 checks the program's decisions, with no model

    {
      "engine": "folder with llama-server",
      "model": "model.gguf",
      "lora": "addon.gguf",
      "out": "repair-out",
      "find": "find.jsonl", "practice": "practice.jsonl", "final": "final.jsonl",
      "at_once": 8, "room": 2048, "engine_args": ["-ngl", "99"],
      "train": ["folder with the Hugging Face weights"],
      "less": ["folder with llama-act-dump"]
    }

`lora`, `train` and `less` can be left out. The three question files must not share a question. One question per line:

    {"id": "a1", "kind": "maths", "prompt": "the whole prompt, chat format included", "check": {"kind": "number", "answer": 42}, "max": 500}

If you already have stuck replies, give `"stuck": "stuck.jsonl"` instead of `find`, one per line: `{"id", "ids": [every token], "loop": 1234}`,
where `loop` is the place the repeating begins. Add `"start"`, the place the answer begins, or put the number of the model's
`<think>` token in the config as `"think"`; without either, restarts begin only just before the loop. Keep their questions out of `practice` and `final`.

With `"only_find": true` it stops once it knows the experts at fault and how far to turn them; take it out to go on from there.
`"suspects": [[layer, expert], ...]` are tried before the search, and with `"suspects_up": [1.5, 2]` turned up as well.

Checks: `number`, `text` (`"accept": [...]`), `tool` (`"call": {"name", "arguments"}`, or `null` when no tool is needed) and
`ends` (it must end by itself). Have ordinary questions, tool calls and questions that need no tool in `practice` and `final`:
a repair learned on one kind can break another.
Only use questions the healthy model can do. A question it always gets wrong makes a good repair look like harm. Set `max`
high enough for the healthy model to finish, for the same reason. Have 150 to 300 final questions: with fewer, harm in one
kind is easily missed. Questions that are one story with other numbers get the same `"group"`. The final
questions are worn out after 5 tests.

With `"kld_text": "text.txt"` and `llama-perplexity` beside the engine, it also measures KLD from the parent: how far the fix moved
the model. It has no say in the verdict.

It never runs by itself. It uses the graphics card like any other job, so run it when you don't need the computer. Newest
Lamplight loads LoRAs live (`--live-lora`); an older one is restarted for each try, which is slower and gives the same result.

## Limits

- Turning a piece down works for LoRA experts of any model Lamplight runs. `train.py` only knows Granite MoE so far.
- It finds experts whose absence stops the loops. A fault spread over many experts needs training, and it says so.
- After a fix, start a new chat. Don't switch LoRAs in the middle of one.
- Windows, Mac and Linux, wherever Lamplight and Python run. Not Android.

## Checked so far

On Granite 3.1 1B (32 experts in each of 24 layers), on a processor, with Lamplight's newest code. Real faults in real models:
unproven in our lab, as we have yet to test.

| Test | What happened |
|---|---|
| A fault planted in one expert's LoRA piece | Found that one out of 751 pieces, turned it to 50%, and won. On 144 fresh questions, stuck replies went from 21 to 0 and right answers from 38 to 113. The same change to another expert: 26 stuck. |
| The same fault in the model file, with no LoRA | Its slope was 9 times the next expert's, so `train.py` trained that one alone: 30 steps on 38 good replies from the undamaged model. It won: stuck replies 18 to 3, right answers 39 to 94. A random change of the same size to another expert: 26 stuck. |
| Choosing an expert less (`less.py`) | Picks of that expert fell from 18% to 7%, 2% or 0.7% of words, by strength, and others were hardly touched. Not yet needed in a full round. |
| The same planted fault, judged by the new rules | Better: right answers +52 points (+44 to +60), stuck replies -15 points (-21 to -9), 75 fixed and 0 broke. KLD from the parent 0.64, measured on 24 KB of plain text: a big move that was a big gain. |
| Nothing wrong | 0 of 72 replies stuck. It changed nothing. |

The first go at the planted fault was refused twice, both times because of our questions: some the healthy model can't do, and an
answer limit too short for it. The rules were not changed; the questions were.
