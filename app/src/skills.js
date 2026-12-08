// Dec 6 2026 (the owner: "bob should get skills for python, c++, javascript, rust, godot, unreal, blender if he doesnt
// have them already", then: "skills for any tool call type that he might need help with. dont overcomplicate it. if he
// does good with a tool or skill he shouldnt get one"). So a skill is added only where our own tests or his logs show
// him failing, and kept short:
//   - Godot: 0 of 18 held-out Godot games passed (Nov 23): scripts without a main scene, Godot 3 code in Godot 4,
//     "done" without running it. -> the Godot sheet below.
//   - edit_file "The find text isn't in the file" 12 times on Dec 4 (Windows line endings): fixed in the tool itself
//     (tools.js applyEdits), not with a sheet.
//   - run_command "Couldn't find the program mkdir/start/type/npm": fixed in the tool (hands-run.js launchPlan).
//   - From every graded run we kept (about 19,000 runs over many brains, Nov-Dec 2026): code and repository jobs
//     16-59% by kind, web lookups 51%, Blender 61%, Office 67% -> one sheet each, written from their top misses.
//     Mail passes 96% -> no sheet. Unreal: no runs yet. Add a sheet here when a test shows a need, and drop one
//     when tests show it no longer helps.
// A job type can have several sheets if it fails in different ways. A sheet is plain text that goes into his instructions for that turn only, when the request is about it (its words,
// a file name, or a project file), and the chat shows one line saying so. It never runs anything; every Hand still
// asks or follows Autonomy as before. On unless "Skills" is switched off (Settings, How Bob works): the owner asked for
// them. Works the same on Windows, Mac, Linux and Android (no run_command there: the sheet says how to test instead).

export const skillsOn = (cfg) => cfg?.skills !== false;
const MAX_SKILLS = 3; // more would crowd the brain's instructions

const SKILLS = [
  {
    // Code and repository jobs (Nov-Dec test runs, ~3,000 graded): keep-tests passed 16%, add tests 20%, features 24%,
    // push 33%, fixes 38%. Top misses: never ran a check himself (629), the job's own checks still fail (645), changed
    // nothing (509), his new tests miss the planted bug (186), didn't say a push wasn't made (84).
    id: 'code', name: 'code work',
    match: /\b(?:repo(?:sitory)?|codebase|bug|failing test|unit tests?|add (?:a )?tests?|refactor|commit|git push|push it|pull request|compile|build error|stack trace|exception|function|script)\b|\.(?:js|mjs|ts|py|rs|cpp|cs|java|go|gd)\b/i,
    text: `Code and repository work:
- First find how this project checks itself (package.json scripts, Cargo.toml, pytest, a test folder, the README) and run that check BEFORE changing anything, so you know what fails now.
- Make the change in the files, then run the same check again. Never say it's fixed or done until you have run it and read the result. If you can't run it, say so plainly.
- If the check still fails, read the first error and fix that; don't stop at "should work".
- Asked to add or keep tests: a new test must fail on the broken code and pass on the fixed code. Run it both ways if you can.
- Problems with hidden checks (puzzles, "make it fast"): try your own extra inputs too (smallest, largest, empty, repeats) and time the biggest; the examples alone pass far more often than the hidden cases (Rust 8 of 20, Python 10 of 20 in our runs).
- Make a real change: re-read the file after editing to see the change is there. An edit to the same text changes nothing.
- If a push, commit or other step was refused or not done, say exactly that in the answer ("I didn't push: ..."). Don't imply it happened.`
  },
  {
    // Web lookups (2,483 graded, 51% pass). Top misses: looked nothing up (191), never opened the page that had the
    // answer (most misses), missed the newest dated page (2025/2026), didn't say something wasn't published yet.
    id: 'web', name: 'looking things up',
    match: /\b(?:look (?:it |this |that )?up|search (?:for|the web|online)|google|latest|newest|current(?:ly)?|this year|today's|right now|news|price of|how much (?:is|does)|release(?:d| date)|is it (?:out|open)|opening hours|website|online|according to)\b|https?:\/\//i,
    text: `Looking things up:
- Facts that can change (prices, hours, versions, news, who holds a job) need a real search, even if you think you know.
- Use web_search, then fetch_page. Don't use curl or other commands for web pages.
- A search result line is not the answer: open the page that has it (fetch_page) and answer from what that page says. Open a second page when two sources might disagree.
- Prefer the newest dated page and the official source; say the date of what you found. If the newest thing isn't published yet, say that plainly instead of guessing.
- Name the page you used. If nothing you opened says it, say you couldn't find it.`
  },
  {
    // Office files (3,424 graded, 67% pass). Top misses: slides in the wrong order or missing their points (420), answer
    // lacks the number in the file (answered without reading it: 88 with no read at all), edits not really made.
    id: 'office', name: 'Office files',
    match: /\b(?:word document|excel|spreadsheet|powerpoint|slides?|presentation|workbook|\.?(?:docx?|xlsx?|pptx?|csv|odt|ods))\b/i,
    text: `Office files (Word, Excel, PowerPoint):
- Read the file before answering about it (office_read), even for a quick question; quote the exact number or line it says.
- PowerPoint: each new slide needs its title and its bullet points in the same change. Put slides in the order asked, then read the file back and check the order and every point are there.
- Excel: change the cells or rows asked for (replace, set_cells, add_rows), then read it back to check the old value is gone and the new one is there.
- Word: replace needs the exact text to find. After editing, read the part you changed.
- Say what you changed and where, file by file. If something didn't go in, say so.`
  },
  {
    // Blender jobs (768 graded, 61% pass). Top misses: sizes in the wrong unit (a 0.45 m chair made 45 m), objects not
    // animated or the wrong frame range, parts not parented, names not as asked, no scene camera, not shaded smooth.
    id: 'blender', name: 'Blender',
    match: /\bblender\b|\bbpy\b|\.blend\b/i,
    text: `Blender:
- Blender units are metres: 45 cm is 0.45, 4 cm is 0.04. Set sizes with dimensions (or scale on a 1 m object), and check them with blender_look or obj.dimensions before saying done.
- Use the exact names asked for objects and materials. Set a material's colour on its Base Color.
- Animation: insert keyframes on the object (keyframe_insert) at the frames asked, and set scene.frame_end to the last frame asked.
- "Under", "grouped" or "parts of" means parenting (child.parent = parent). Rows and arrays: check the total length, not just one copy.
- A render needs a camera set as scene.camera, and lights named as asked.
- After the changes, look at the scene again and compare it with the ask, item by item.`
  },
  {
    id: 'godot', name: 'Godot',
    match: /\bgodot\b|\bgdscript\b|\bgdextension\b|\.(?:gd|tscn|tres|gdshader)\b|project\.godot/i,
    text: `Godot (4.x unless the project says 3.x; check config_version in project.godot: 5 is Godot 4):
- Scenes (.tscn) and resources (.tres) are text; scripts are GDScript (.gd) or C#. Edit .tscn by hand only for small changes, and keep the [ext_resource] ids consistent.
- Run headless from the command line to check a project (a new project needs "godot --headless --path <project> --import" once first): "godot --headless --path <project> --quit" loads it and shows script errors; "godot --headless --path <project> --script res://test.gd" runs a script. Export with "godot --headless --export-release <preset> <file>" (export templates must be installed).
- Godot 4 GDScript: typed variables (var speed: float = 200.0), @export and @onready annotations, signals as signal_name.connect(callable), move_and_slide() with no arguments (velocity is a property), get_node("Path") or $Path.
- Build the runnable part FIRST: project.godot with run/main_scene set, a Main.tscn that opens, then add scripts one at a time and run the headless check after each. Don't say it works until that check shows no errors.
- Pitfalls: Godot 3 code in a Godot 4 project (KinematicBody2D, yield, export var, connect("signal", self, "method")); accessing a node before _ready(); physics code in _process instead of _physics_process; forgetting to add an input action in Project Settings before using Input.is_action_pressed.`
  }
];

export const SKILL_LIST = SKILLS.map(({ id, name }) => ({ id, name }));

// The skills a request is about, at most MAX_SKILLS, in the order they matched first in the text.
export function skillsFor(text, { off = [] } = {}) {
  const t = String(text || '');
  if (!t.trim()) return [];
  const hits = [];
  for (const s of SKILLS) {
    if (off.includes(s.id)) continue;
    const m = t.match(s.match);
    if (m) hits.push({ s, at: m.index });
  }
  return hits.sort((a, b) => a.at - b.at).slice(0, MAX_SKILLS).map((h) => h.s);
}

export function skillsPrompt(skills, { canRun = true } = {}) {
  if (!skills.length) return '';
  const run = canRun ? 'Use run_command to build and test, and read the output before saying it works.' : 'You can\'t run commands here: say exactly how to build and test it.';
  return `Know-how for this request (from your skills; follow it where it fits the project in front of you, and check versions in the project's own files first):\n\n${skills.map((s) => s.text).join('\n\n')}\n\n${run}`;
}

export const skillsLine = (skills) => `🧰 Using my ${skills.map((s) => s.name).join(' and ')} know-how`;
