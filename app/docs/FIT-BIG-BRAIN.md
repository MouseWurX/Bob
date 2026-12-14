# Fit a big brain: experts from the SSD, rerouting and a heal, step by step

Some brains are made of **experts**: many small parts, of which only a few work on each word. When such a brain is
bigger than your graphics card, the busiest experts sit on the card and the rest in RAM, and if it is bigger than the
card and RAM together, the coldest ones are read from the SSD when a word picks them.

**Fit a big brain** works out where a brain's experts go on this computer, then runs one job that answers this:
*if a missing expert is replaced by the best one already loaded (rerouting), and that stand-in is taught to answer
more like the one it replaces (the heal), what happens to the answers and the speed?* At the end it shows a
**Before and after** table. The heal is saved as a separate adapter file; the brain file is never changed.

Anyone can do this in Bob's window. You don't need any commands. The same steps are in Bob's Help (F1): search for
**fit a big brain**.

## Before the first time

1. **Bob 1.5.257 or newer.** The tool is in the Lab's Workbench.
2. **The Lab is on.** It is unless you turned it off. If 🧪 **Lab** isn't in the menu, go to **Settings, How Bob works,
   Brains** and turn on the Computer Science Lab.
3. **A brain made of experts.** For example the uncensored **Qwen 4 35B** (the IQ4_XS file). Get it in **Get models** if
   you don't have it. A brain without experts can't use this tool, and Check says so.
4. **The Lab's engine.** If Check says "The Lab's engine (llama-server) isn't here", get it in **Settings, Engines**.
5. **Bob knows your graphics card.** If Check says it doesn't, set it in **Settings, Brains**.
6. **Time.** About an hour and a half on a 16 GB card with 32 GB RAM; longer when experts come from the SSD. Check
   says about how long.

## Do it

1. Open the Lab: 🧪 **Lab** in the menu. It opens on the **Workbench**.
2. In the tool list on the left, press 🔀 **Fit a big brain**. Its settings open on the right.
3. **Brain**: pick the brain. The suggested one is marked **(suggested)**.
4. **Heal settings** (folded): leave **Rank** at **8** and **Strength** at **0.25** the first time.
   Rank is how much the adapter can change; Strength is how much of the fit goes to the stand-in work against keeping
   each expert's own work the same.
5. Press **Check**. Bob reads the brain's file and says in plain words where its experts go:
   - **all on the card**: everything is loaded, nothing is rerouted;
   - **card and RAM**: the busiest experts on the card, the rest in RAM, nothing from the SSD
     (Qwen 4 35B on a 16 GB card with 32 GB RAM is this one);
   - **card, RAM and the SSD**: it doesn't fit in both, so the cold experts are read from the SSD when picked.
   It also says about how long the job takes. Fix anything in red, then press **Check** again.
6. Press **Start**. Bob takes his own brain off the graphics card first, then the job starts.

The job runs these steps, in order, by itself:

| Step | What it does |
|---|---|
| **Reroute off** | Eight short jobs, each with one right answer (a sum, a fact, a bit of code, a list in order and so on), answered plainly. |
| **Reroute on** | The same eight, but when an expert isn't loaded, the best loaded one stands in for it for that word. |
| **Count** | The same jobs again, while the engine writes down which expert stood in for which. |
| **Read what each expert sees** | The asks and the rerouted answers are read again a word at a time, with rerouting on, while the engine writes down what each expert really read. Only when Brain Engine's `llama-act-dump` with expert files (Lamplight 0327 or newer) is beside the engine; without it this step is skipped and the heal uses made-up inputs. |
| **Heal** | On the processor, each busy stand-in is taught to answer more like the experts it stood in for, while its own work moves as little as possible. A change is kept only if it helps on fresh samples. Saved as an adapter file. |
| **Reroute on + heal** | The eight jobs with rerouting and the adapter. |
| **Heal alone** | The eight jobs with the adapter and no rerouting. |

## While it runs

- The bar at the bottom of the Workbench shows **Fit: your brain**, and which step it's on. The **Jobs** list on the
  right shows the same.
- You can close the Lab. The job keeps going, even if you close Bob.
- Chatting with Bob loads his brain again, which slows both down. For the fastest run, leave him be.
- **Stop** (in the bar or the Jobs list) stops after the answer it's on. Everything done so far is kept.
- **Resume** (in the Jobs list) carries on from the step that was going. A heal carries on from its last finished
  layer.
- If an answer gets no new word for 3 minutes, the job stops itself and says which step and which job, so it never
  sits there.

## Where the result is

- **The Before and after table**, under the job in the Jobs list. One row for each step that answers:

  | Column | What it means |
  |---|---|
  | **Right answers** | How many of the eight jobs it got right. |
  | **Same words as reroute off** | How many answers are word for word the same as the plain run. |
  | **Writing (words/s)** and **Reading (words/s)** | Speed. |
  | **Stand-ins a word** | How often an expert was replaced, on average, for each word. |

  Under the table a line says how many stand-ins the heal made better, in how many layers, and whether it learned from what the experts really read or from made-up inputs.
- **The adapter file**, in Bob's data folder under `lab/adapters`, named after the brain with `.heal-<date>.gguf` on the end.
  A `.json` beside it says how many experts it heals.
- **The job's own files**, in Bob's data folder under `lab/moefit-jobs/<job>`: `report.md` (the table in words),
  `report.json`, `state.json` (where it got to) and `log.txt`.

### Use it day to day

These change the words, so nothing is on until you pick it:

1. **The adapter.** Press **Put the adapter in *brain*'s slot** under the job. Or go to **Settings, Brains**, press
   **Set up** on the brain's row, and pick it under **Heal adapter**, with a **Strength** (1 to start). **None** takes it
   off. It takes effect the next time the brain loads.
2. **Reading cold experts from the SSD.** On the same Set up page, tick **Read cold experts from the SSD**. This one
   keeps the same words. It's only for a brain bigger than the card and RAM together; after such a job, the Jobs list
   offers it too.
3. **Rerouting in chat** is the **Turbo: stand-ins** switch in **Settings, Engine extras**, off to start with.

The eight short jobs are a first look. Whether to keep rerouting or the adapter is decided by real jobs done right.

## With a job queue

The job uses the same **Job queue folder** as **Digest into knowledge**: set it there. With a queue folder set, Start
puts the job in the queue, and it shows **waiting in the job queue** with how many jobs are ahead. Pressing **Start**
is your go for that job; **Resume** uses the same go. When the queue starts it, Bob takes his own brain off the card.
If the queue stops a job at its longest run time, press **Resume**.

## If something goes wrong

| What you see | What to do |
|---|---|
| **This brain isn't made of experts, so there's nothing to stream or reroute.** | Pick a brain made of experts (its **Set up** page in **Settings, Brains** says *made of experts*). |
| **The brain didn't load for "..." The engine said: ...** | Usually not enough memory. Close other programs that use the card, press **Resume**. If it happens again, pick a smaller file of the same brain. |
| **The engine wouldn't take the adapter: ...** | This engine can't apply an adapter to this brain. The steps without the heal still count. Don't put that adapter in the slot. |
| **"..." stalled: no new word for 3 minutes (job ...)** | The engine stopped answering. Press **Resume**; if it happens again on the same step, tell us which step and job. |
| **The engine stopped during "..."** | The engine closed. Press **Resume**. |
| **Nothing was rerouted, so there was nothing to heal.** | Every expert a word wanted was already loaded, so there was nothing to fix. That's good news; no adapter is made. |
| **No expert was helped by the heal, so there's no adapter to save.** | The heal couldn't make any stand-in better without hurting its own work. Try **Rank** 16, or leave it. |
| **Reroute on + heal** has the same words as **Reroute on** | The adapter made no difference in this engine. Don't keep it. |
| **Reading what each expert sees: llama-act-dump didn't finish** | Your Brain Engine's act-dump is older than the expert files (Lamplight 0327). The job carries on and the heal uses made-up inputs. Update Brain Engine to get the better heal. |
| **A fit job is already going.** | Wait for it, or Stop it, then Start again. |
| **stopped** with no reason (Bob or the computer closed) | Press **Resume**. Nothing done is lost. |
| **Bob doesn't know this PC's graphics card yet.** | Set it in **Settings, Brains**, then **Check** again. |

With an adapter in the slot, missed experts are copied to the card instead of worked out on the processor, which can
be slower. Check the **Writing** column before you keep one.

Nothing here goes online: the brain, the tests and the heal all run on this computer. It works on Windows, Mac and
Linux; the job queue is a Windows tool. A phone can watch but doesn't start jobs. How much rerouting and the heal help
on a real brain is unproven in our lab, as we have yet to test it.
