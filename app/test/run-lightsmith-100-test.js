// Dec 21 2026, Lightsmith handoffs #100: limits Bob had removed elsewhere, still on in these places.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseTasks, taskBrief, planTask, TASK_STEPS, MAX_TASKS } from '../src/self-work-plan.js';
import { SELF_STEPS } from '../src/self-work.js';
import { hatRepeats, HAT_REPEAT_STOP } from '../src/hat-repeat.js';
import { isRefusal } from '../src/loop-guard.js';

const src = (f) => fs.readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };

  // 2. Repository jobs: no task cap, no steps per task.
  check('repository plans keep every task (150 here)', MAX_TASKS === Infinity && parseTasks(`TASKS\n${Array.from({ length: 150 }, (_, i) => `${i + 1}. [research] t${i}`).join('\n')}\nEND TASKS`).length === 150);
  check('no steps per task, no step cap on the job', TASK_STEPS === Infinity && SELF_STEPS === Infinity);
  const brief = taskBrief('job', 'notes', { n: 1, kind: 'edit', title: 'x' });
  check('the task brief names no step count', !/steps for it/.test(brief) && !/Infinity/.test(brief));
  check('the plan ask names no task limit', !/At most/.test(planTask('job')) && !/Infinity/.test(planTask('job')));
  check('a hat has no 100-step cap', !/Math\.min\(Number\(steps\), 100\)/.test(src('brain-hats.js')));

  // The stuck check that replaces the caps for helpers.
  const r = hatRepeats((n) => n === 'read_file');
  let a = r.check('run_command', { command: 'npm test' }); check('first call runs', a.said === 'new'); r.ran('run_command', { command: 'npm test' }, a.key, 'fail');
  a = r.check('edit_file', { path: 'a', text: '1' }); r.ran('edit_file', { path: 'a', text: '1' }, a.key, 'ok');
  a = r.check('run_command', { command: 'npm test' }); check('the same test run after an edit is new work', a.said === 'new'); r.ran('run_command', { command: 'npm test' }, a.key, 'ok');
  // A command counts as a change once (it may have written files); the same command again right after is not.
  a = r.check('run_command', { command: 'npm test' }); check('a command run twice in a row runs again once', a.said === 'new'); r.ran('run_command', { command: 'npm test' }, a.key, 'ok');
  a = r.check('run_command', { command: 'npm test' }); check('then the same call with nothing changed is answered from before', a.said === 'repeat' && /Not done again/.test(a.note) && /ok/.test(a.note));
  a = r.check('run_command', { command: 'npm test' }); check('and the next time stops the helper', a.said === 'stop');
  const l = hatRepeats((n) => n === 'read_file');
  let c = l.check('read_file', { path: 'a' }); l.ran('read_file', { path: 'a' }, c.key, 'text');
  c = l.check('read_file', { path: 'a' }); check('a look repeated is answered from before', c.said === 'repeat');
  c = l.check('read_file', { path: 'a' }); check('a look asked a third time stops', c.said === 'stop');
  const e = hatRepeats(() => false);
  let b = e.check('edit_file', { path: 'a', text: '1' }); e.ran('edit_file', { path: 'a', text: '1' }, b.key, 'ok');
  b = e.check('edit_file', { path: 'a', text: '1' }); e.ran('edit_file', { path: 'a', text: '1' }, b.key, 'ok');
  b = e.check('edit_file', { path: 'a', text: '1' }); check('the same edit three times running is caught', b.said !== 'new');
  check('the stop says so plainly', /same thing three times/.test(HAT_REPEAT_STOP));
  check('hats and Bob-Net helpers use the stuck check', /hatRepeats\(/.test(src('brain-hats.js')) && /hatRepeats\(/.test(src('self-work-plan.js')));

  // 3. Max's plan card doesn't hold the job with Autonomy on.
  check('Max plan card is skipped under Autonomy', /solo === 'max' && planOn\(this\.cfg\) && !freeOn\(this\.cfg\)/.test(src('brain-turns.js')));

  // 4. A switched-off tool is not a refusal.
  check('a Hand that is off does not end the tools', !isRefusal('The "Files" Hand is off. Sam can turn it on in Settings, Hands.') && !isRefusal('Hands are off in Settings.'));
  check('a real safety refusal still counts', isRefusal("Error: I'm not allowed to look in C:\\x."));

  // 5. A rented brain that can't be hired: answered here, not stopped.
  const runOn = src('brain-run-on.js');
  check('a blocked hire answers on this computer with a plain line', /if \(r\?\.blocked\) \{[\s\S]{0,400}so I'm answering this one here/.test(runOn));

  // 6. Better tool calling off: the time goes near the latest message, the instructions stay the same.
  check('plain loop keeps the instructions steady', /model, messages: \[steadySys, \.\.\.stepEnd\(view\(\)\)\]/.test(runOn) && /ask\.askNote = this\.plainLoop \? \[plainTimeNote\]/.test(runOn) && /const plainTimeNote = `Current date and time/.test(runOn));
  check('the brain already on the card gets the steady instructions too', /model: 'served', messages: \[steadySys,/.test(runOn));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
