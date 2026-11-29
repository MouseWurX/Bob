// Runs Bob's Unreal Python wrapper (src/unreal-python.js) in Python against the stand-in "unreal" module
// (test/unreal-stub/unreal.py): the helpers, the level change list, a wrong label and an error part way. One Python
// runs every step, as one open editor would. Not part of npm test: it needs python3. A stand-in is not proof that it
// works in a real editor.
//   node test/unreal-python-stub-check.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { wrapUnrealCode, CHANGES } from '../src/unreal-python.js';

const stub = path.join(path.dirname(fileURLToPath(import.meta.url)), 'unreal-stub');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + String(extra).slice(0, 600) : ''}`); };
const SPLIT = '=====BOB-STEP=====';
const steps = [
  `bob.spawn("cube", "Crate", at=(0, 0, 50))\nprint("made it")`,
  `bob.size("Crate", (200, 100, 50))`,
  `bob.material("Crate", "M_Crate_Red", color="red")`,
  `bob.light("Lamp", "point", at=(0, 0, 400), intensity=8000)\nbob.spawn("camera", "Cam", at=(-500, 0, 200))\nbob.aim("Cam", "Crate")`,
  `bob.move("Crate", by=(100, 0, 0))\nbob.folder("Crate", "Props")`,
  `print(bob.labels())`,
  `bob.move("Crat", at=(0, 0, 0))`,
  `bob.spawn("sphere", "Ball", at=(0, 300, 50))\nraise RuntimeError("oops after the ball")`,
  `x = (`,
  `bob.spawn("cube", "Crate")`,
  `unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors()[0].set_actor_label("Ground")`,
  `bob.save()`,
  `import json\nfrom unreal import EditorActorSubsystem as E\nimport unreal as u\nm = [a for a in u.get_editor_subsystem(E).get_all_level_actors() if a.get_actor_label() == "Crate"][0]\nc = m.get_component_by_class(u.StaticMeshComponent).get_materials()[0]\nprint("STATE", json.dumps({"scale": [m.get_actor_scale3d().x, m.get_actor_scale3d().y, m.get_actor_scale3d().z], "x": m.get_actor_location().x, "mat": c.p, "color": c.vectors.get("Color"), "parent": c.parent.p, "folder": m.get_folder_path(), "saved": u.LevelEditorSubsystem.saved}))`
];
// each step: its own wrapped run; a separator between their outputs (in a real editor each is its own command)
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bob-uepy-')), 'run.py');
fs.writeFileSync(file, steps.map((c) => wrapUnrealCode(c)).join(`\nprint(${JSON.stringify(SPLIT)})\n`));
const out = execFileSync('python3', [file], { env: { PYTHONPATH: stub, PATH: process.env.PATH }, encoding: 'utf8' }).split(SPLIT).map((x) => x.trim());
const ch = (i) => out[i].slice(out[i].indexOf(CHANGES));

check('a spawn shows his print and the new actor', /^made it/.test(out[0]) && /\+ "Crate" \(StaticMeshActor\) at \[0\.0, 0\.0, 50\.0\]/.test(ch(0)), out[0]);
check('an exact size is a scale change on the 100 cm cube', /~ "Crate": scale \[1\.0, 1\.0, 1\.0\] -> \[2\.0, 1\.0, 0\.5\]/.test(ch(1)), out[1]);
check('a new named material shows on the actor', /~ "Crate": materials .* -> \['\/Game\/Bob\/Materials\/M_Crate_Red'\]/.test(ch(2)), out[2]);
check('a light and an aimed camera', /\+ "Lamp" \(PointLight\)/.test(ch(3)) && /\+ "Cam" \(CameraActor\) at \[-500\.0, 0\.0, 200\.0\], turned \[0\.0, -16\.7, 0\.0\]/.test(ch(3)), out[3]);
check('a move by and a folder', /~ "Crate": place \[0\.0, 0\.0, 50\.0\] -> \[100\.0, 0\.0, 50\.0\]; folder  -> Props/.test(ch(4)), out[4]);
check('a look changes nothing, and says so', /'Crate'/.test(out[5]) && /nothing in the level changed\./.test(out[5]), out[5]);
check('a wrong label lists the labels there are', /Error in your code:[\s\S]*there is no actor labelled "Crat"\. Actors: Floor, Crate, Lamp, Cam/.test(out[6]) && /nothing in the level changed/.test(out[6]), out[6]);
check('an error part way still shows what the part that ran did', /oops after the ball/.test(out[7]) && /\+ "Ball" \(StaticMeshActor\)/.test(ch(7)), out[7]);
check('a syntax error is his own line, and nothing changed', /Error in your code:[\s\S]*SyntaxError/.test(out[8]) && /<your code>/.test(out[8]) && /nothing in the level changed/.test(out[8]), out[8]);
check('a label that is taken is refused', /already labelled "Crate"/.test(out[9]) && /nothing in the level changed/.test(out[9]), out[9]);
check('plain unreal works too, and a relabel shows as one', /~ "Floor" relabelled "Ground"/.test(ch(10)), out[10]);
const st = JSON.parse((/STATE (\{.*\})/.exec(out[12]) || [, '{}'])[1]);
check('the level ends as asked: size, place, red material on its own instance, folder, saved', JSON.stringify(st.scale) === '[2,1,0.5]' && st.x === 100 && st.mat === '/Game/Bob/Materials/M_Crate_Red' && st.color?.[0] === 0.8 && st.parent === '/Engine/BasicShapes/BasicShapeMaterial' && st.folder === 'Props' && st.saved === 1, out[12]);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
