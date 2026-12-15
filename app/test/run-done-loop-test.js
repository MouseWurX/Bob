// Review -> fix -> test until done (the owner, Dec 14 2026) and its careful stuck rule (src/done-loop.js).
import { roundPrint, samePrint, stuckStep, doneLoop, stuckLine, roundWork, TACTIC_NOTE, judgeSaysGo } from '../src/done-loop.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${extra ? ` -> ${extra}` : ''}`); } };

const p = (f, w = 'w', t = '') => roundPrint({ findings: f, work: w, tests: t });
check('prints compare exactly; only spaces and line breaks are folded', samePrint(p('a  b\n'), p('a b')) && !samePrint(p('a b'), p('a b.')) && !samePrint(p('A b'), p('a b')));
check('all three parts must match: a new finding, new work or a new test result is progress', !samePrint(p('x', 'w1'), p('x', 'w2')) && !samePrint(p('x', 'w', 't1'), p('x', 'w', 't2')) && !samePrint(p('x'), p('y')));
check('one round: go', stuckStep([p('x')]) === 'go');
check('a changed round: go', stuckStep([p('x'), p('y')]) === 'go');
check('the first repeat asks for a different approach, never a stop', stuckStep([p('x'), p('x')]) === 'tactic');
check('after the change of tactic, progress goes on', stuckStep([p('x'), p('x'), p('z')], { tacticAt: 1 }) === 'go');
check('a repeat after the change of tactic stops', stuckStep([p('x'), p('x'), p('x')], { tacticAt: 1 }) === 'stuck');
check('going round in circles (back to an earlier round) counts as a repeat', stuckStep([p('a'), p('b'), p('a')]) === 'tactic');
check('the round work comes from tool calls and results only', JSON.stringify(roundWork([{ role: 'user', content: 'u' }, { role: 'assistant', tool_calls: [{ function: { name: 'run_command', arguments: '{"c":"npm test"}' } }] }, { role: 'tool', content: '3 passed' }], 1, 'ans')) === JSON.stringify({ work: ['ans', 'run_command({"c":"npm test"})'], tests: ['3 passed'] }));
check('the stuck line is loud and names what is open', /⚠️ \*\*Stopped: stuck\.\*\*/.test(stuckLine('Improve it: the date')) && /Still open:\nthe date/.test(stuckLine('Improve it: the date')));
{
  const verdicts = ['fix', 'fix', 'fix', 'ok'];
  const fixes = [];
  const out = await doneLoop({ review: async () => ({ text: `f${fixes.length}`, v: verdicts.shift() }), fix: async (t, o) => fixes.push(o), print: (t) => p(t) });
  check('no round count: it runs until the review says right', out.end === 'done' && fixes.length === 3 && fixes.every((o) => !o.tactic));
}
{
  const fixes = [], said = [];
  const out = await doneLoop({ review: async () => ({ text: 'Improve it: same', v: 'fix' }), fix: async (t, o) => fixes.push(o), print: (t) => p(t), say: (x) => said.push(x) });
  check('the same round twice: a different approach once, then a loud stop', out.end === 'stuck' && fixes.length === 2 && !fixes[0].tactic && fixes[1].tactic && said.some((x) => /Stopped: stuck/.test(x)));
}
{
  let stop = false; const fixes = [];
  const out = await doneLoop({ review: async () => ({ text: 'x', v: 'fix' }), fix: async () => { fixes.push(1); stop = true; }, print: (t) => p(t), stopped: () => stop });
  check('Stop ends it', out.end === 'stopped' && fixes.length === 1);
}
{
  const fixes = [], asked = [], said = [];
  const verdicts = ['fix', 'fix', 'fix'];
  const out = await doneLoop({ review: async () => ({ text: `Improve it: point ${fixes.length}`, v: verdicts.shift() || 'fix' }), fix: async () => fixes.push(1), print: (t) => p(t), judge: async (task) => { asked.push(task); return asked.length < 2 ? 'Another round: yes\nA real error is left.' : 'Another round: no\nOnly wording is left.'; }, say: (x) => said.push(x) });
  check('Bob judges from the second finding on; yes goes on, no settles with his reason and the open points', out.end === 'settled' && fixes.length === 2 && asked.length === 2 && /point 0/.test(asked[1]) && /point 2/.test(asked[1]) && said.some((x) => /Stopped here: I judged another round wouldn't improve it\.\*\* Only wording is left\.[\s\S]*point 2/.test(x)));
}
check('an unclear judgement means go on (the safety net still stands)', judgeSaysGo('Hmm, hard to say.') && judgeSaysGo('Another round: yes') && !judgeSaysGo('Another round: no\nfine') && !judgeSaysGo('another round: No.'));
check('his "no" is read through bold and quotes', !judgeSaysGo('**Another round:** no\nfine') && !judgeSaysGo('"Another round: no"') && judgeSaysGo('**Another round:** yes'));
{
  // Dec 15 npc check: one early repeat, then real progress, then one later repeat must not stop him at once.
  const seq = ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'b', 'i', 'ok'];
  const fixes = [];
  const out = await doneLoop({ review: async () => { const t = seq.shift(); return { text: t, v: t === 'ok' ? 'ok' : 'fix' }; }, fix: async (t, o) => fixes.push(o.tactic), print: (t) => p(t) });
  check('progress after a change of tactic resets it: a later repeat gets another different approach, not a stop', out.end === 'done' && fixes.filter(Boolean).length === 2);
}
check('the change-of-tactic note says what changed nothing and asks for another way', /changed nothing/.test(TACTIC_NOTE) && /different approach/.test(TACTIC_NOTE));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
