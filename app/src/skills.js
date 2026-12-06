// Dec 6 2026 (the owner: "bob should get skills for python, c++, javascript, rust, godot, unreal, blender if he doesnt
// have them already", then: "skills for any tool call type that he might need help with. dont overcomplicate it. if he
// does good with a tool or skill he shouldnt get one"). So a skill is added only where our own tests or his logs show
// him failing, and kept short:
//   - Godot: 0 of 18 held-out Godot games passed (Nov 23): scripts without a main scene, Godot 3 code in Godot 4,
//     "done" without running it. -> the Godot sheet below.
//   - edit_file "The find text isn't in the file" 12 times on Dec 4 (Windows line endings): fixed in the tool itself
//     (tools.js applyEdits), not with a sheet.
//   - run_command "Couldn't find the program mkdir/start/type/npm": fixed in the tool (hands-run.js launchPlan).
//   - Python, JavaScript, Rust, C++, Unreal, Blender, mail, office: no test shows him failing at these now (Python he
//     does well; Blender has its own Python help in PR #397), so no sheet. Add one here when a test shows a need.
// A sheet is plain text that goes into his instructions for that turn only, when the request is about it (its words,
// a file name, or a project file), and the chat shows one line saying so. It never runs anything; every Hand still
// asks or follows Autonomy as before. On unless "Skills" is switched off (Settings, How Bob works): the owner asked for
// them. Works the same on Windows, Mac, Linux and Android (no run_command there: the sheet says how to test instead).

export const skillsOn = (cfg) => cfg?.skills !== false;
const MAX_SKILLS = 2; // more would crowd the brain's instructions

const SKILLS = [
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
