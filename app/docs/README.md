# Bob's docs

Everything written about Bob, in one list. New here? Start with the [install guides](install/README.md) and the [user guide](USER-GUIDE.md). Inside Bob, **Help** (F1) covers every setting in his own words.

## Using Bob

| Page | What's in it |
|---|---|
| **[Install guides](install/README.md)** | Installing and setting up Bob on every kind of device: Windows, Linux, Mac, laptops, handhelds, Raspberry Pi, Android and iPhone, with [which brain for which size](install/sizes.md) and the [setup picker](https://mousewurx.github.io/Bob/). |
| **[User guide](USER-GUIDE.md)** | Everything Bob does, in plain English: setup, models, sessions, memory, Hands, voice, the Lab. |
| [Digest into knowledge, step by step](KNOWLEDGE-BUILD.md) | Turn your files into facts Bob looks up: add files, pick the pack and brain, Check, Start, Stop and Resume, and what to do when something goes wrong. |
| [How the knowledge pipeline works](knowledge-pipeline.md) | For builders: how Digest into knowledge reads PDFs, scores each passage's quality, checks facts, writes the pack and pack.db, and the two checks a pack passes before Bob uses it. |
| [Fit a big brain, step by step](FIT-BIG-BRAIN.md) | Run a brain made of experts that's too big for the card: Check where its experts go, test rerouting off and on, heal the stand-ins into an adapter, read the before and after table, and what to do when something goes wrong. |
| [Setting up Bob on a Windows handheld](HANDHELD-AGENT-SETUP.md) | Legion Go, ROG Ally and similar: step by step for a helper agent (or a person). Install, check memory, pick a brain, test, report. |
| [How Bob stays fast and light](PERFORMANCE.md) | What Bob does to answer quickly and stay out of your game's way, with measurements. |
| [Bob and similar projects](COMPARISON.md) | Bob next to other local AI apps, in their own words. |
| [Journey screenshots](JOURNEY-GALLERY.md) | Every Journey screen at full size: the world, towns, fights, every menu and every race. |
| [What's new](../../CHANGELOG.md) · [release notes](releases/) | Every release, newest first. |
| [Bug Buster](BUG-BUSTER.md) | Our worst bugs: what broke, why, the code involved, and how we fixed it. |

## Brains and benchmarks

| Page | What's in it |
|---|---|
| **[Bob's own models](BOBS-OWN-MODELS.md)** | Riker, Bobert and Bill: how they're cut and taught, every score, and what went wrong. |
| [Making smaller brains: what we've learned](MAKING-SMALLER-MODELS.md) | Every best practice so far for cutting a big brain down and teaching it back. |
| [Brain races](BRAIN-RACES.md) | Why each brain in the starter set won its slot. |
| [Test results](test-results/README.md) | Dated measurements: speed, engines, Bob-Net, small brains, gaming. |
| [Forge benchmarks](forge-runs/benchmarks/) | The raw score cards from each Forge run. |
| [What Bob costs to make](COSTS.md) | Every rental and every dollar, failures included. |
| [How we test brains](TESTING.md) | Real jobs, blind grading, self-tests and checks: how testing changed, run by run. |
| [The proposal](PROPOSAL.md) | The plan for the model family, written as a business proposal. |
| [The Forge journal](FORGE-JOURNAL.md) | The lab notebook, kept as the work happens. |
| [Roadmap to one all-round Bob](ROADMAP-ONE-MODEL.md) | The plan: a clean new Bobert first, the protocol stage by stage, then the rest of the family. |
| [Tool lessons plan](TOOL-LESSONS-PLAN.md) | Corrected tool lessons from every failed run, and "look it up when unsure". |
| [The dissertation (draft)](dissertation/README.md) | Clean lessons beat more lessons: the research written up as a CS dissertation, checked numbers only. |
| [Lab steps plan](LAB-STEPS-PLAN.md) | Design: every advanced method as a Lab step, run alone or as the whole protocol. |

**Downloads on Hugging Face:** [28Bob-Riker](https://huggingface.co/MouseWurX/28Bob-Riker) · [35Bob-Bobert](https://huggingface.co/MouseWurX/35Bob-Bobert) · [20Bob-Bill](https://huggingface.co/MouseWurX/20Bob-Bill) · the lessons, [bob-lessons](https://huggingface.co/datasets/MouseWurX/bob-lessons) · the studies (never used for training), [bob-studies](https://huggingface.co/datasets/MouseWurX/bob-studies)

## Building and helping

| Page | What's in it |
|---|---|
| [Building Bob](BUILDING.md) | Run from source, the install window, how updates and versions work. |
| [Contributing](../../.github/CONTRIBUTING.md) | House rules, and ways to help that need no code. |
| [Making a tool pack](TOOL-PACKS.md) | Give Bob new tools and jobs without changing his code. |
| [Brain Engine](../engine/README.md) · [engine map](../engine/ENGINE-MAP.md) | Bob's own engine: what it adds to llama.cpp, how it's built, and where each patch hooks in. |
| [Signing and Smart App Control](SIGNING.md) · [Mac signing](SIGNING-MAC.md) | What is signed, what isn't, and what Windows and macOS do about it. |
| [The model lab and the Forge](../model-lab/README.md) | The code that counts experts, writes lessons, and cuts and teaches a brain. |
| [Settings inventory](SETTINGS-INVENTORY.md) · [settings style](SETTINGS-STYLE.md) | Every setting with its wording, and the rules that wording follows. |
| [Security](../../.github/SECURITY.md) | How to report a security problem. |

## Legal

[Privacy policy](legal/PRIVACY.md) · [third-party parts and model licences](legal/THIRD-PARTY.md) · [art and writing licence](legal/ASSETS-LICENSE.md) · [trademarks](legal/TRADEMARKS.md) · [code licence](../../LICENSE)
