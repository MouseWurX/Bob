# Digest into knowledge: turn your files into facts, step by step

A brain reads your files one passage at a time and writes down the facts in them: **thing, property, value, unit**
("Water at 25 C: density = 997 kg/m3"), each pointing back at the file it came from. Bob looks these facts up later.
Nothing is trained on them. Facts that disagree are kept side by side and marked, never mixed.

Anyone can do this in Bob's window. You don't need any commands. The same steps are in Bob's Help (F1): search for
**knowledge**.

## Before the first time

1. **Bob 1.5.257 or newer.** The tool is in the Lab's Workbench.
2. **The Lab is on.** It is unless you turned it off. If 🧪 **Lab** isn't in the menu, go to **Settings, How Bob works,
   Brains** and turn on the Computer Science Lab.
3. **A brain to read with.** The best one we have tried is the uncensored **Qwen 4 35B** (the IQ4_XS file). In one trial
   it pulled 1,582 facts out of 200 passages in 14 minutes; a 4B brain alone wasn't good enough. Get it in
   **Get models** if you don't have it. Any brain on this computer works, slower or faster.
4. **The Lab's engine.** If Check says "The Lab's engine (llama-server) isn't here", get it in **Settings, Engines**.
5. **Nothing else for PDFs with maths.** Bob reads every PDF with his **maths reader** (see
   [Maths in PDFs](#maths-in-pdfs)), built in, on Windows, Mac and Linux. Docling (Python 3.13 and
   `python -m pip install -r docling-requirements.txt` in Bob's `src` folder) is only a fallback for a PDF the maths
   reader can't open, and the reader for **Formulas read by**. Not on Android.

## Read your files

1. Open the Lab: 🧪 **Lab** in the menu. It opens on the **Workbench**.
2. In the tool list on the left, press 📚 **Digest into knowledge**. Its settings open on the right.
3. **Add what to read.** Press **Add a folder…** and pick a folder (everything inside it is read, folders inside it too),
   or **Add a file…** for one file. You can also type a path in **Or type a path** and press **Add**. Add as many as
   you like; the ✕ beside one takes it off the list.
   Bob reads text, Markdown, web pages, Word, OpenDocument, RTF, e-books and PDFs.
4. **Pick the pack.** Leave **Pack** on **A new pack…** and type a name in **New pack's name** (like `Papers`), or pick a
   pack you already have to add these files to it (see [Add to a pack later](#add-to-a-pack-later)).
5. **Pick the brain that reads.** The suggested one is marked **(suggested)**.
6. **Passages at once**: leave it at **4**. If the brain won't load (not enough memory), try **2**.
7. **Where it runs.** Leave **Job queue folder** empty to start right away on this computer. (To use a job queue
   instead, see [With a job queue](#with-a-job-queue) below.)
8. Press **Check**. Bob reads the files (this can take a minute for many PDFs) and says how many files and passages
   there are and about how long it will take. Files he can't read are listed under **files Bob can't read**, with why.
   Fix anything in red, then press **Check** again.
9. Press **Start**. Bob takes his own brain off the graphics card first, then the reading brain loads.

## While it runs

- The bar at the bottom of the Workbench shows **Knowledge: your pack**, what it's doing, how many passages are read
  and how many facts it found. The **Jobs** list on the right shows the same.
- You can close the Lab. The job keeps going, even if you close Bob.
- Chatting with Bob loads his brain again, which slows both down. For the fastest run, leave him be.
- **Stop** (in the bar or the Jobs list) finishes the passages being read, keeps everything read so far, and writes
  the pack from it.
- **Resume** (in the Jobs list) picks up where it stopped and reads only what's left.
- When it's done, if some passages got no answer, **Read the missed passages again** tries just those.

## Add to a pack later

You don't have to read everything at once. A pack grows each time you add to it.

1. Add the files or folders as in step 3. You can add the same folder again after putting new files in it.
2. In **Pack**, pick the pack you already have, instead of **A new pack…**.
3. Press **Check**. Bob says **Adding to the pack** and how many files it already holds. Those are skipped: they aren't
   opened or read again. Only the new files count toward the passages and the time.
4. Press **Start**. When it's done, the pack holds the old facts and the new ones together, and facts that disagree
   across old and new files are marked like any others.

- A file that changed since it was read (a new size or date) is read again, and its new facts replace its old ones.
- A file whose job was stopped part way is skipped too: press **Resume** on that job to finish it.
- If every file is already in the pack, Check says **Nothing new** and there is nothing to start.

## Files on another computer

Bob reads files on the computer Bob runs on, when you press **Check** and **Start**. At **Start** he copies the
passages into the job's folder, so the brain that reads (and a job queue) never needs the files again.

So if your files are on another computer:

- **Copy them over** (the surest way), then add the copied folder. Or
- **Share the folder** on the other computer and add it by its network path, like `\\other-pc\Books`, or map it to a drive
  letter on this computer first. Both computers must be on, and the share open, while Check and Start read the files.
- A drive letter only means something on the computer it belongs to: a `D:\` on the other computer is not `D:\` here.

## A big library

- Thousands of PDFs make tens of thousands of passages. Check says about how long. With the suggested brain on a
  16 GB card that's roughly 4 seconds a passage, so a big library runs for many hours or days.
- Start with one subject folder to see the facts are useful, then add the rest a folder at a time with
  [Add to a pack later](#add-to-a-pack-later). Each job can be stopped and resumed.
- Scanned PDFs (pictures of pages) have no words to read and are listed as unreadable.

## Where the facts are

The **Packs** list at the bottom of the tool shows each pack: how many facts, from how many passages, how many places
where sources disagree, and its folder. Each pack is two folders in the `knowledge` folder in Bob's folder:

| Folder | What's in it |
|---|---|
| `<pack>` | `pack.json` and `pieces.jsonl`: the passages that were read |
| `<pack>-facts` | `pack.json`; `facts.jsonl` (one fact a line: thing, property, value, unit, scope, where it came from, and the `quality` of the text it was read from, 1 = clean); `conflicts.jsonl` (each group of facts that disagree); `pieces.jsonl` (one line a fact, for lookup); `pack.db` (the same facts, ready for fast lookup); `rejects.jsonl` (facts left out, each with why); `golden.jsonl` (the facts you checked against the pages) |

A fact read from text that looks damaged (a formula the sentence talks about that isn't there, superscripts run
together, a sentence cut off) is marked **low confidence** wherever Bob reads it, so he can say he isn't sure.

These are the same files Lightsmith uses, so packs carry over. Copy both folders into Lightsmith's own `knowledge`
folder; Lightsmith builds its search index for a pack when it imports that pack's `pieces.jsonl`.

## Maths in PDFs

Bob's maths reader is Lightsmith's PDF reader, built into Bob as WebAssembly (`src/pdf-reader.wasm`, made from
`app/pdf-reader/`). It is on for every PDF and needs nothing installed.

- **Equations come out whole**: powers and indexes where the page puts them (`a^2 + b^2 = c^2`), fractions, roots,
  accents and bars, and equations a PDF draws as shapes.
- **Never guessed**: an equation it can't read for certain is written `[equation not readable in this PDF]`. Check and
  the job say how many each book has (under **notes on how the files are read**). A fact that rests on one is dropped.
- **Never cut**: a passage never ends inside an equation, a derivation, a table or a block of code.
- **Facts are checked against their words**: each fact keeps its passage, and a fact whose numbers, names or formulas
  aren't in that passage whole is dropped (kept in the job's `rejects.jsonl` with the reason).
- **A book's own source beats its PDF.** LaTeX (`.tex`), web pages (`.html`, `.xhtml`), OpenStax's `.cnxml` files,
  Markdown and reStructuredText are read by the same reader. Add the source folder instead of the PDF; a PDF with a
  source file of the same name beside it is left out and Check says so.

On Lightsmith's checks against the publishers' own files (every one-line formula of the source looked for, whole, in
the reader's text): Prealgebra 2e 98.5%, Intermediate Algebra 2e 95.2%, Algebra and Trigonometry 2e 91.3%, Judson's
Abstract Algebra 88.1%. Bob runs the same code, so it gives the same text. Known limits: some books print powers flat
("x3" for x cubed; the PDF itself has lost them), and matrices, sums with limits and braced systems are often marked
rather than read.

## Formulas: try PaddleOCR-VL

Docling reads the formulas in a PDF with its own small model. **PaddleOCR-VL** (about 1B, Apache 2.0) scores higher on
maths in the published tests. Bob can have it read every formula Docling finds, so you can see which keeps more facts.
It runs on this computer. Your files never leave it; the model is downloaded once from Hugging Face (about 2 GB).

**Set it up once** (Windows, in a command window; it gets its own Python folder, so Docling's stays as it is):

1. `python -m venv C:\PaddleOCR-VL`
2. `C:\PaddleOCR-VL\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cu128`
   (the build for NVIDIA cards, 50-series included; leave out `--index-url ...` on a computer without one).
3. `C:\PaddleOCR-VL\Scripts\python.exe -m pip install "transformers[torch,vision]==5.25.0"`

On Mac or Linux it's the same with `python3` and that folder's `bin/python`.

**Compare it with the maths reader on one book:**

1. Leave **Formulas read by** empty. Read the book into a pack named, say, *Algebra maths reader*.
2. Type `C:\PaddleOCR-VL\Scripts\python.exe` in **Formulas read by** and press **Save**. Read the same book, with the
   same brain, into a new pack, *Algebra PaddleOCR-VL*. Its job line says how many formulas it found, how many
   PaddleOCR-VL read, and how many came out different from Docling's.
3. To see them side by side, press **Open folder** on that job: `formulas.jsonl` has each formula's page, Docling's
   reading and PaddleOCR-VL's.
4. On each pack, press **Check facts against the pages**. Compare the books' % true and the passages that lost their
   maths.
5. Press **Make a test from this pack** on one, and on the other pick *or the questions of* that pack and **Use them**.
   Run the A/B test on both with the same answering brain. The higher B keeps more facts.

A formula PaddleOCR-VL can't read keeps Docling's reading, and the job's list of problem files says why. Empty the box
and press **Save** to go back to the maths reader.

## Before Bob uses a pack

A pack is only used in Bob's chat after two checks. You do both yourself, in the **Packs** list.

**1. Check facts against the pages.** This proves the facts say what the books print.

1. Press **Check facts against the pages** on the pack. Bob picks about 30 passages from each book (passages whose
   text looks damaged on purpose) and up to 3 facts from each, and makes a picture of each one's printed page.
   No brain is needed.
2. For each fact, look at the page and press **True**, **False**, or **Can't tell**. **Go on checking** picks up
   where you left off.
3. Each book needs **90%** of its checked facts true. A book under that should be read again (after a reader fix) or
   left out of the pack. The list also says how many of each book's passages lost their maths in reading.

**2. The A/B test.** This proves the pack helps. Press **Make a test from this pack**, then **Run the A/B test**:
the brain answers each question alone (A), then with the pack (B).

When both have passed, **Use in Bob** shows. A pack read again later (files added or changed) needs both checks again.

## Ask Bob in chat

1. In the tool, tick **Let Bob start these from chat**. It's off until you do.
2. In chat, ask something like: *"Read my papers folder (C:\Users\you\Documents\papers) into a knowledge pack called
   Papers."* Bob starts the same job, with the suggested brain.
3. Ask *"How is the knowledge job going?"* for its progress, or *"Stop the knowledge job"* to stop it. Resume it in
   the Lab.

## With a job queue

A job queue is a folder where long jobs wait their turn, and a runner starts each one when the graphics card is
free (Bob's own builders use one on their Windows desktop). To use one:

1. In **Job queue folder**, type the queue's folder (the one with a `jobs` folder in it) and press **Save**.
2. Check and Start as usual. The job is written into the queue's `jobs` folder and shows **waiting in the job queue**,
   with how many jobs are ahead of it.
3. When the runner starts it, Bob takes his own brain off the card, and it reads as usual.
4. Pressing **Start** is your go for that job. **Resume** uses the same go, so you're never asked twice.
5. **Stop** on a waiting job takes it out of the queue.
6. If the queue stops a job at its longest run time, the Jobs list says so. Press **Resume** to carry on.

To go back to running here, empty **Job queue folder** and press **Save**.

## If something goes wrong

| What you see | What to do |
|---|---|
| **The brain didn't load. The engine said: ...** | Usually not enough memory. Set **Passages at once** to 2 (or 1), press **Check**, then **Resume**. Or pick a smaller brain. |
| **N passages in a row got no answer** | The engine stopped answering, so the job stopped itself. Press **Resume**. If it happens again, try another brain. |
| **No words found. A scanned PDF is only pictures of pages.** | That PDF is pictures of pages. Bob can't read it here yet. |
| **The file is empty** | There's nothing in it to read. Short files are fine: a file with only a line or two is read as one passage. |
| **An old .doc file is a closed format** | Save it as .docx in Word or LibreOffice, then add it again. |
| **That folder has no "jobs" folder in it** | That isn't a job queue folder. Check the path, or leave it empty to run here. |
| **A job is already reading into this pack** | Wait for it, or Stop it, then Start again. |
| **stopped** with no reason (Bob or the computer closed) | Press **Resume**. Nothing read is lost. |

Nothing here goes online: files are read on this computer, and the reading brain runs on this computer too.
