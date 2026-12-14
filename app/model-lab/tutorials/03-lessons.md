# 3. Make and filter lessons

A lesson is one chat: a request and the answer we want the model to learn. Our filter: a lesson is used only if its
**tool calls are clean**, the **job was done well**, and the **answer is right**. The Nov 8 to 14 lesson sets are
poisoned: never pick them. Held-out test jobs are never lessons.

## A. Write a lesson set with a teacher model (hours; start it before bed)

**1.** Tab **Make a brain**, card **Cut experts** (or **Everything, step by step**), tick a model, then step
**2 Lessons**. Press **Write a lesson set**.

![Step 2 Lessons, Write a lesson set](img/03-w-open.png)

**2.** Fill in:

1. **Name for the lesson set** (for example "Tool lessons Dec").
2. **Teacher**: the best model you have. A teacher should be at least as good as the model you'll teach.
3. and 4. Tick the **skills** you want. Untick the ones you don't (some start ticked).
5. **How many lessons**. The line beside it guesses the hours.

![The lesson writer form](img/03-w-form.png)

**3.** **Thinking: Half with thinking, half without (recommended)**. Press **Write the lessons**.

![Thinking choice and Write the lessons](img/03-w-go.png)

The teacher answers as a stand-in Bob with his real tools and instructions; tool results are played by the teacher
and nothing is really run. None of your chats, notes or names go in.

## B. Other ways to get lessons

- **Build a new set from my files** (same step 2): your documents and notes become lessons with a teacher you have.
  Bob shows a survey and 12 sample lessons before anything big runs.
- **Teach it from my mistakes** (tab **Teach**): press **Save as a test** on a reply that went wrong in a chat. Here,
  pick a teacher (2) and press **Write the lessons** (3). The teacher answers each one the right way, and they become
  the set "From my mistakes".

![Teach it from my mistakes](img/03-mistakes.png)

- **Save to Lab in the chat** (tab **My Lab**, Lab extras): a button under your messages that turns a question into
  a Lab challenge. That makes a **test**, not a lesson: keep those out of lesson sets.

![Save to Lab in the chat switch](img/03-savetolab.png)

- **A set from Hugging Face**: on the Forge tab, **Add a lesson set from somewhere else** (guide 4), or on Teach,
  **The lessons > Somewhere else**. Check the set's name and date before you add it: never a Nov 8 to 14 set.

## C. Clean the set (the filter, as far as the tools go)

**1.** Tab **Forge**. Scroll to **Free steps, on this computer**.

**2.** Tick **Clean a lesson set** (1), pick the set (2), keep **Use the hand review** ticked (3), press **Run it** (4).

![Clean a lesson set](img/03-clean.png)

It makes a new version without made-up tool calls or repeated questions. Lessons a person marked wrong in the hand
review go to the wrong side. The original set is only read.

**3.** Then tick **Make right-vs-wrong pairs** and press **Run it**. This pairs each kept answer with a wrong one, for
preference training on the Forge.

![Make right-vs-wrong pairs](img/03-pairs.png)

## In Lightsmith

**Build > Datasets**: generate a dataset (the lesson writer), build from your files, and your datasets list.
**Build > Forge console > Set up** has the same clean, pairs and personal-data scrub jobs.

![Lightsmith: Datasets](img/ls-03-datasets.png)

![Lightsmith: Forge console](img/ls-03-console.png)

## Not in the tools yet

- **The full lesson filter.** Clean drops made-up tool calls and repeats, and uses the hand review. Nothing checks
  that the job was done well or the answer is right (a scorer), so "scorer-passed" lessons can't be made in the app.
  The rules for it: [`../specs/lesson-scorer/RULES.md`](../specs/lesson-scorer/RULES.md).
- **A block on poisoned sets and held-out jobs.** No list of banned sets, no check that a lesson matches a held-out
  test job, no "never train" mark on a set.
- **The hand review itself.** Clean reads a hand review, but there is no page to read lessons and mark them right or
  wrong.
- **Lesson ledger and split.** Our deterministic split (training third, heal two-thirds) and the passed count per
  set aren't shown.
- Writing lessons on a rented card, or with a pay-per-answer teacher (shown as "Later (Lab 2)").
