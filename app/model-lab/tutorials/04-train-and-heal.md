# 4. Train or heal a model

Two places:

- **Teach** tab: fine-tunes a model **on this computer**, free, when it fits the graphics card (a LoRA adapter on a
  4-bit copy). On a 16 GB card: dense models up to about 9B, mixture-of-experts up to about 15B total.
- **Forge** tab: bigger jobs on a **rented card**: healing a cut model, teaching a big model a lesson set. You write a
  plan; nothing rents until you type caps and press Start on its purchase card yourself.

## A. Teach it here (free)

**1.** Tab **Teach** (1), page **Teach it** (2). The first time, press **Get the Trainer pack** (3): about 7 GB, in
its own folder; Settings can remove it.

![Teach tab and the Trainer pack](img/04-t-tab.png)

**2.** Type a **Name for the new brain** (1), pick **The brain to teach** (2), and under **The lessons** pick a lesson
set from the Lab (3). Only filtered lessons (guide 3).

![Name, model, lessons](img/04-t-form.png)

Bob teaches the full-weight original when the model's file says where it is. For a cut model, pick **Somewhere else**
and give its own full-size folder.

**3.** **How it learns: From its lessons** (1). **Times through the lessons: 1** to start (2). Press **Check where it
goes** (3). If it fits, it runs here. If not, Bob offers the same choices as a Forge plan.

![How it learns, times, Check where it goes](img/04-t-go.png)

**From its full-size self (squeeze-aware)** is for a model you'll run squeezed small: it learns with its weights
rounded like the small file. Here only, at 16-bit, so about half the sizes.

**Best answers** (second page on Teach): the model answers each question a few times, a bigger model judges, and it
learns from its own best answers. Good for mending what a cut or squeeze broke. Check the judge first (guide 5, part C).

## B. Heal a cut model on a rented card (Forge plan)

**1.** Tab **Forge**. Under **Ways to make a brain**, find **Teach a cut brain back** and press **Write a plan for
it**.

![Teach a cut brain back](img/04-f-heal.png)

**2.** **The brain to start from**: pick it (1), or pick **Another brain** and paste its Hugging Face name or a link
(2). **Forge settings to copy** (3): a past plan to copy the skills list and card settings from. **Run name** (4).

![Forge plan: brain, settings, run name](img/04-f-plan.png)

**3.** Under **Lessons to teach**, tick your filtered lesson sets (1). **Add a lesson set from somewhere else** (2)
takes one from Hugging Face or a link. Never a Nov 8 to 14 set.

![Lessons to teach](img/04-f-lessons.png)

**4.** In Professional mode, **Brain 1** lets you choose how the experts are taught: **Light (recommended)** teaches
small add-ons to every layer and the experts; **Full** teaches every weight (small models only); **Experts left
alone** teaches only the rest.

**5. Caps.** **Hours, at most** (1) and **Dollars, at most** (2) start at 0, and Bob never suggests a number. A plan
with a 0 cap can be saved and read but never started. Press **Save the plan** (3). Saving costs nothing.

![Caps and Save the plan](img/04-f-caps.png)

**6.** To run it: type the caps you allow, then press Start on the plan's purchase card under **Start a run**. That
spends money on the rental service. Only the owner presses it.

## C. The order every run follows

Tab **Forge**, **The training protocol**: baseline and data, clean first, train the full model, one analysis pass,
cut in steps, teach it back, several targets, on-policy finish, blend, final surgery, publish. Any step can be
skipped, and there is a benchmark after each.

## In Lightsmith

**Build > Fine-tuning** (Teach it), **Build > Best-of-N answers**, **Build > Forge** (the plan form) and
**Build > Training protocol**.

![Lightsmith: Fine-tuning](img/ls-04-finetune.png)

![Lightsmith: Forge](img/ls-04-forge.png)

## Not in the tools yet

- **Our heal** (tune only a squeezed file's scales and norms toward the full model's odds, never its codes). Not in
  either app; only in the rental kits.
- **Healing from Make a brain.** After a cut, the app says the teaching back "needs a rented card, which the Lab can't
  start yet": you go to the Forge and write the plan by hand.
- Forge ways marked not ready: fold experts on a card, blend two Bobs, stitch brains in as experts, teach it to need
  fewer experts.
- **Full training of every expert on a big mixture-of-experts model.** Full is "small brains only"; big models get the
  Light (LoRA) choice.
- The rental watchdog (stop when a download crawls or nothing new is written) shown in the app. Whether Forge runs
  started from the app use it is unproven in our lab, as we have yet to test.
