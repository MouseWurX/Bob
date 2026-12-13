// Dec 10 2026: the workspace (ICM) skill, from RinDig's icm-architect (MIT), bundled in src/skill-refs/icm-architect.
import { skillsFor, skillsPrompt } from '../src/skills.js';
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, got === undefined ? '' : `(${got})`); } };
const ids = (q) => skillsFor(q).map((s) => s.id);
for (const q of ['make this an ICM', 'build me a workspace for my podcast', 'restructure my repo for agents', 'map this repo', 'what would this change hit', 'run the walk test on it'])
  check(`"${q}" reads the workspace skill`, ids(q).includes('workspace'), ids(q).join());
for (const q of ['hi', 'tidy the desktop', 'fix this bug in my repo', 'what is a workspace in VS Code?'])
  check(`"${q}" doesn't`, !ids(q).includes('workspace'), ids(q).join());
const p = skillsPrompt(skillsFor('restructure my repo'), { text: 'restructure my repo' });
check('the method, the forms and the starter templates come with it', /## The invariants/.test(p) && /Pipeline/.test(p) && /templates\/stage-CONTEXT\.md/.test(p) && /templates\/entry\.md/.test(p));
check('a restructure waits for the OK before moving anything', /wait for their OK before you move anything/.test(p) && /never delete/.test(p));
check('no em dashes reach the brain', !/—/.test(p));
check('a repo map adds the system-map reference', /system map/i.test(skillsPrompt(skillsFor('map this repo'), { text: 'map this repo' })) && skillsPrompt(skillsFor('map this repo'), { text: 'map this repo' }).length > p.length);
check('the MIT licence is bundled', /MIT License/.test((await import('node:fs')).readFileSync(new URL('../src/skill-refs/icm-architect/LICENSE', import.meta.url), 'utf8')));
console.log(`${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
