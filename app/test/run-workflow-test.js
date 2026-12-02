// 30 Nov 2026: Maximus's parts as switches (src/workflow.js) and quick subagent switching (llamacpp.js parkReading),
// all off unless set. Fake brains only: nothing here reads the real computer.
import fs from 'node:fs';
import { WORKFLOW_PARTS, cleanWorkflow, parseWorkflow, workflowFor, workflowName, turnCalls, endChecks, bestDraft, pickNumber, fixNote, FIX_ROUNDS } from '../src/workflow.js';
import { soloRun, teamNotes, subagentNote, subagentSwapOn } from '../src/solo-effort.js';
import { OPT_IN, OPT_IN_GROUPS } from '../src/crash-catch.js';
import { SETTING_KEYS } from '../src/config.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- the setting ----
check('twelve parts, the owner\'s team and the 2 Dec three among them', WORKFLOW_PARTS.length === 12 && ['team', 'grounded', 'keep', 'gate'].every((p) => WORKFLOW_PARTS.includes(p)));
check('off unless switched on: no workflow without on: true', cleanWorkflow(null) === null && cleanWorkflow({ plan: true }) === null && cleanWorkflow({ on: true, plan: true, bogus: true })?.plan === true && !('bogus' in cleanWorkflow({ on: true, bogus: true })));
check('only at Maximus, only with Effort on one brain', workflowFor({ soloEffort: true, workflow: { on: true } }, 'max') && !workflowFor({ soloEffort: true, workflow: { on: true } }, 'high') && !workflowFor({ workflow: { on: true } }, 'max') && !workflowFor({ soloEffort: true }, 'max'));
{
  const w = parseWorkflow('plan, review,bestOf');
  check('the lab flag: a comma list, "none" is all off', w.on && w.plan && w.review && w.bestOf && !w.checks && WORKFLOW_PARTS.every((k) => parseWorkflow('none')[k] === false));
  let threw = false; try { parseWorkflow('plan,revue'); } catch { threw = true; }
  check('a misspelt part is an error, never a quiet wrong test', threw);
  check('the name of a mix', workflowName(w) === 'plan,review,bestOf' && workflowName(null) === 'default' && workflowName(parseWorkflow('none')) === 'none');
}
check('saved settings, turned off by safe start', SETTING_KEYS.includes('workflow') && SETTING_KEYS.includes('subagentSwap') && OPT_IN.includes('subagentSwap') && OPT_IN_GROUPS.workflow?.[0] === 'on' && !subagentSwapOn({}));

// ---- the end-state checks ----
const call = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
{
  const msgs = [
    { role: 'assistant', content: '', tool_calls: [call('a', 'edit_file', { path: 'src/app.py' })] },
    { role: 'tool', tool_call_id: 'a', content: 'Saved src/app.py' }
  ];
  const calls = turnCalls(msgs);
  check('the turn\'s calls with what came back', calls.length === 1 && calls[0].name === 'edit_file' && calls[0].args.path === 'src/app.py' && /Saved/.test(calls[0].result));
  const good = 'I changed app.py so the port is 8080, and ran its test: it passed. Nothing else needed changing.';
  check('code changed and never run: a fault, only when a run tool is on offer', endChecks({ calls, answer: good, canRun: true }).some((f) => /never run/.test(f)) && !endChecks({ calls, answer: good, canRun: false }).some((f) => /never run/.test(f)));
  const ran = turnCalls([...msgs, { role: 'assistant', content: '', tool_calls: [call('b', 'run_command', { command: 'python -m pytest' })] }, { role: 'tool', tool_call_id: 'b', content: '3 passed' }]);
  check('run after the change: no fault', endChecks({ calls: ran, answer: good, canRun: true }).length === 0);
  check('a changed file the answer never names', endChecks({ calls: ran, answer: 'Done: the port is 8080 now and the tests pass, so you can start it.', canRun: true }).some((f) => /doesn't name a file/.test(f)));
  const failed = turnCalls([...msgs, { role: 'assistant', content: '', tool_calls: [call('c', 'run_command', { command: 'npm test' })] }, { role: 'tool', tool_call_id: 'c', content: 'Error: Cannot find module x' }]);
  check('a failed last call the answer hides', endChecks({ calls: failed, answer: good.replace('it passed', 'all good'), canRun: true }).some((f) => /failed, and the answer doesn't say so/.test(f)) && !endChecks({ calls: failed, answer: `${good} The npm test failed: a module is missing.`, canRun: true }).some((f) => /doesn't say so/.test(f)));
  check('an answer with no result is a fault', endChecks({ answer: 'See above.' }).some((f) => /doesn't hold the result/.test(f)));
  check('the fix note lists the faults and keeps the turn\'s record', /- Code was changed/.test(fixNote(['Code was changed (a.py) but never run'], '- edit_file → saved')) && /What YOU did this turn/.test(fixNote(['x'], '- edit_file → saved')));
}
check('best of three: fewest faults wins, a tie goes to a review', bestDraft([2, 0, 1]) === 1 && bestDraft([0, 0, 1]) === null && pickNumber('Draft 2 is best', 3) === 1 && pickNumber('none', 3) === -1 && pickNumber('7', 3) === -1);

// ---- the loop, with a fake brain ----
async function fake(wf, { plan = '1. Read the file\n2. Change the port', reports = [], answers = [], canRun = false, pick = '1', fixed = 'Fixed: the port is 8080 in config.json, and the npm test failed before; now it passes.' } = {}) {
  const msgs = [{ role: 'user', content: 'change the port' }];
  const calls = [];
  let a = 0;
  const run = async (note, o = {}) => {
    calls.push({ note: note || '', ...o });
    const n = note || '';
    if (/planning/.test(n)) msgs.push({ role: 'assistant', content: plan });
    else if (o.phase === 'answer') msgs.push({ role: 'assistant', content: answers[a++] ?? 'Final answer: the port is now 8080 in config.json, read back to check.' });
    else if (o.phase === 'do' && /check of your work found/.test(n)) msgs.push({ role: 'assistant', content: o.model ? 'Fixed on the bigger brain: the port is 8080 in config.json, read back.' : fixed });
    else msgs.push({ role: 'assistant', content: 'Did the step: the port is 8080 in config.json.' });
    return {};
  };
  const review = async (task, o = {}) => { calls.push({ review: task, ...o }); return /Which draft/.test(task) ? pick : 'Looks right.'; };
  let k = 0;
  const sub = wf.subagents ? async (note, o) => { calls.push({ sub: note, ...o }); const r = reports[k++] ?? 'Done.'; return { report: r, calls: 2, ledger: '', toolCalls: [] }; } : null;
  const res = await soloRun({ cfg: {}, log: () => {} }, 'max', { run, review, emit: () => {}, signal: { aborted: false }, msgs, turnText: 'change the port', sub, wf: cleanWorkflow({ on: true, ...wf }), canRun: () => canRun });
  return { res, calls, msgs };
}
{
  const { calls, res } = await fake({ review: true });
  check('plan off: the ask is one job, no plan and no plan check', !calls.some((c) => c.phase === 'plan') && calls.filter((c) => c.phase === 'do').length === 1 && /done as one job, no plan/.test(res.minutes));
}
{
  // Dec 1 Medius-DR run: with no plan, the job's own reply is the answer (asking again with no tools lost it in 8 inbox jobs)
  const { calls, msgs } = await fake({ review: true });
  check('plan off: the job\'s own reply is the answer, reviewed, with no second answer turn', !calls.some((c) => c.phase === 'answer') && calls.some((c) => c.review && /Review your own work|review/i.test(c.review)) && /Did the step: the port is 8080/.test(msgs.filter((m) => m.role === 'assistant' && !m.moot).at(-1)?.content || ''));
}
{
  const { calls } = await fake({ review: true, subagents: true });
  check('plan off with a subagent: the main chat still writes the answer', calls.some((c) => c.phase === 'answer'));
}
{
  const hats = fs.readFileSync(new URL('../src/brain-hats.js', import.meta.url), 'utf8');
  check('Bob\'s own review runs each call once, at most MAX_CALLS_PER_REPLY a reply', /capCalls: force\?\.solo === true/.test(hats) && /keys\.size >= MAX_CALLS_PER_REPLY/.test(hats) && /if \(capCalls\)/.test(hats));
}
{
  const { calls } = await fake({ plan: true });
  check('review off: no review of the answer', !calls.some((c) => c.review && /Review your own work/.test(c.review)) && calls.some((c) => c.phase === 'answer'));
}
{
  const { calls } = await fake({ plan: true, review: true, narrow: true });
  const steps = calls.filter((c) => c.phase === 'do');
  check('fewer tools: each step loads the tools its own words call for', steps.length === 2 && steps[0].narrow === 'Read the file' && steps[1].narrow === 'Change the port');
}
{
  const { calls, msgs, res } = await fake({ plan: true, bestOf: true }, { answers: ['See above.', 'The port is now 8080 in config.json; I read it back and it shows 8080.', 'The port is 8080 now in config.json, checked by reading the file back again.'], pick: '2' });
  const drafts = calls.filter((c) => c.phase === 'answer');
  const shown = msgs.filter((m) => m.role === 'assistant' && !m.moot).at(-1)?.content;
  check('best of three: three drafts, kept out of sight', drafts.length === 3 && msgs.filter((m) => m.moot === 'draft').length === 3);
  check('the tie between the two good drafts goes to a short review, which picks one', calls.some((c) => c.review && /Which draft/.test(c.review) && c.noTools) && /checked by reading the file back again/.test(shown) && /best of 3 drafts \(draft 3\)/.test(res.minutes));
}
{
  const answers = ['I changed the port to 8080 and all is good.'];
  const wf = { plan: true, checks: true, retry: true, subagents: true };
  const msgsCalls = [{ name: 'run_command', args: {}, result: 'Error: tests failed' }];
  const run = await (async () => {
    const msgs = [{ role: 'user', content: 'change the port' }];
    const calls = [];
    const r = await soloRun({ cfg: {}, log: () => {} }, 'max', {
      run: async (note, o = {}) => { calls.push({ note: note || '', ...o }); msgs.push({ role: 'assistant', content: /planning/.test(note || '') ? '1. Change it\n2. Test it' : o.phase === 'answer' ? answers[0] : 'Still all good, the port is 8080 now in config.' }); return {}; },
      review: async () => 'Looks right.', emit: () => {}, signal: { aborted: false }, msgs, turnText: 'change the port',
      sub: async () => ({ report: 'Ran the tests.', calls: 1, ledger: '', toolCalls: msgsCalls }), wf: cleanWorkflow({ on: true, ...wf }), canRun: () => true
    });
    return { r, calls };
  })();
  const fixes = run.calls.filter((c) => /check of your work found/.test(c.note));
  check('checks and fix again: a fault the brain never fixes gets 1 + 2 rounds, then is said plainly', fixes.length === 1 + FIX_ROUNDS && /3 fix rounds/.test(run.r.minutes) && /the checks still find a problem/.test(run.r.minutes) && /run_command\) failed/.test(run.r.minutes));
  check('the subagents\' failed call counts in the checks', /run_command/.test(fixes[0].note));
}
{
  const { calls, res } = await fake({ plan: true, checks: true, escalate: true, escalateTo: 'big-brain.gguf' }, { answers: ['See above.', 'See above.'], fixed: 'See above.' });
  const fixes = calls.filter((c) => /check of your work found/.test(c.note));
  check('a bigger brain takes one more fix round, named in the setting', fixes.length === 2 && !fixes[0].model && fixes[1].model === 'big-brain.gguf' && /one on a bigger brain/.test(res.minutes));
}
{
  const { calls, res } = await fake({ plan: true, checks: true });
  check('checks that find nothing: no fix round, said so', !calls.some((c) => /check of your work found/.test(c.note)) && /checks find nothing open/.test(res.minutes));
}

// ---- the team (part I) ----
check('team notes: at most 2, each short', teamNotes('Done.\nNote for the team: port is 8080\nNote for the team: Needs: update the README\nNote for the team: third').length === 2 && teamNotes(`Note for the team: ${'x'.repeat(500)}`)[0].length === 200 && teamNotes('No notes.').length === 0);
check('the brief shows the board only with the team on', /notes board/.test(subagentNote(1, 2, 'a', 'b', [], ['Job 1: hi'])) && /- Job 1: hi/.test(subagentNote(1, 2, 'a', 'b', [], ['Job 1: hi'])) && !/notes board/.test(subagentNote(1, 2, 'a', 'b', [])));
{
  const { calls, res } = await fake({ plan: true, subagents: true, team: true }, { reports: ['Read it: port 3000.\nNote for the team: Needs: update the README port too', 'Changed the port to 8080.\nNote for the team: the README still says 3000', 'Updated the README to 8080.'] });
  const subs = calls.filter((c) => c.sub);
  check('the team: the second subagent reads the first one\'s note', subs.length === 3 && /Job 1: Needs: update the README/.test(subs[1].sub));
  check('after the circle, one more round does the work the notes asked for', /Your job, and only this job: update the README port too/.test(subs[2].sub) && /1 more job the team's notes asked for/.test(res.minutes));
}
{
  const { calls } = await fake({ plan: true, subagents: true }, { reports: ['Note for the team: Needs: more'] });
  check('without the team part: no board and no extra round', calls.filter((c) => c.sub).length === 2 && !calls.some((c) => c.sub && /notes board/.test(c.sub)));
}

// ---- wired in ----
{
  const bt = read('src/brain-turns.js'), ro = read('src/brain-run-on.js'), lc = read('src/llamacpp.js');
  check('wired in: the workflow, its narrow tools and its bigger brain', /const wf = workflowFor\(this\.cfg, solo\)/.test(bt) && /wf \? wf\.subagents : subagentsOn/.test(bt) && /startGroups\(sessionId, job\?\.soloNarrow \|\| text\)/.test(ro) && /if \(job\?\.soloModel && !job\?\.side\)/.test(ro));
  check('quick switching: park before a subagent, back after, else the old drop', /parked = await this\.engine\?\.parkReading\?\.\(\)/.test(bt) && /if \(parked\?\.ok\) \{ try \{ const back = await this\.engine\?\.restoreReading/.test(bt) && /else \{ try \{ await this\.engine\?\.forgetReading/.test(bt));
  check('quick switching keeps the same tool list and turns blocked tools away when called', /if \(job\?\.soloSub && !job\.soloKeepPrefix\) tools = tools\.filter/.test(ro) && /c\.bounce = SUB_NOT\(/.test(ro));
  check('the park goes to the drive, never while busy or the drive is low, and is removed after', /async parkReading\(\) \{[\s\S]{0,200}this\.active > 0\) return \{ ok: false/.test(lc) && /diskRoom\(this\.slotDir, 0\)/.test(lc) && /finally \{ this\.active--; try \{ fs\.rmSync\(file/.test(lc));
  check('Settings has the switches', /sswitch\('workflowOn'/.test(read('public/cellar-pages.js')) && /data-wf=/.test(read('public/cellar-pages.js')) && /el\.dataset\.wf/.test(read('public/cellar.js')) && /sswitch\('subagentSwap'/.test(read('public/cellar-pages.js')) && /'workflow' in b/.test(read('src/server.js')));
}
{
  const all = HELP.map((h) => `${h.title} ${h.html}`).join('\n');
  check('Help, glossary entries and an FAQ', HELP.some((h) => h.id === 'faq-maximus-parts') && /<dt>Maximus parts<\/dt>/.test(all) && /<dt>Quick subagent switching<\/dt>/.test(all) && /Pick Maximus's parts/.test(HELP.find((h) => h.id === 'effort')?.html || ''));
  check('the FAQ says plainly it is unproven', /unproven in our lab, as we have yet to test/.test(HELP.find((h) => h.id === 'faq-maximus-parts')?.html || ''));
}
{
  // Dec 1 Medius-DR rerun: the review saw 600 characters of each tool result and called the rest of a right answer made up
  await import('../src/brain.js'); // brain-hats.js is loaded through brain.js (circular imports)
  const { hatParts } = await import('../src/brain-hats.js');
  const mails = Array.from({ length: 15 }, (_, i) => `${i + 1}. From Person${i + 1}: subject line number ${i + 1}, waiting on you since Monday`).join('\n');
  const msgs = [{ role: 'user', content: 'who is waiting on me?' }, { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_email', arguments: '{}' } }] }, { role: 'tool', tool_name: 'read_email', content: mails }, { role: 'assistant', content: 'Fifteen people are waiting.' }];
  const me = { cfg: { userName: 'the user' }, refs: { find: () => null } };
  const short = hatParts.handoff.call(me, { msgs, turnText: 'who is waiting on me?' }, 131072);
  const full = hatParts.handoff.call(me, { msgs, turnText: 'who is waiting on me?' }, 131072, { fullTools: true });
  check('Bob\'s own review sees this turn\'s tool results whole; other helpers keep the short form', full.includes('Person15') && !short.includes('Person15') && /\.\.\.\(cut\)/.test(short));
}

{
  // 2 Dec: grounded, keep and gate (feedback from tool results, not opinion; edit, don't rewrite; review only changed work)
  const { groundedPoints, changedWork, lostTooMuch } = await import('../src/workflow.js');
  const evidence = '1. Priya Lunnet: Coffee sometime next month?\n2. Sam Ashvale: budget sheet due Friday\n3. Wren Tamsworth: lamp parts';
  const answer = '1. Priya Lunnet, coffee\n2. Sam Ashvale, budget sheet due Friday\n3. Wren Tamsworth, lamp parts';
  const review = 'Looks wrong.\nImprove it: Items 2-3 are hallucinations, «Sam Ashvale» is not in the tool result.\nImprove it: the answer leaves out «lamp parts» detail.\nImprove it: make it friendlier.\nImprove it: the date «12 March» is wrong.';
  const kept = groundedPoints(review, { evidence, answer });
  check('grounded: a "made up" claim is dropped when the tool result shows the words', !kept.some((k) => /hallucinat/.test(k)));
  check('grounded: a point with no quote, or a quote that is nowhere, is dropped; a quoted real point stays', kept.length === 1 && /lamp parts/.test(kept[0]));
  check('grounded: a made-up claim stands when the quoted answer words are in no tool result', groundedPoints('Improve it: «Omar Velloran» is made up, no tool result has it.', { evidence, answer: answer + '\n4. Omar Velloran' }).length === 1);
  check('gate: reads and lookups are not changes; a write, a run or a mail action is', !changedWork([{ name: 'read_email', result: 'x' }, { name: 'list_folder', result: 'x' }, { name: 'web_search', result: 'x' }]) && changedWork([{ name: 'edit_file', result: 'ok' }]) && changedWork([{ name: 'manage_email', result: 'drafted' }]) && !changedWork([{ name: 'write_file', result: 'Error: denied' }]));
  check('keep: an improve round that loses over 40% with no ask to cut keeps the old answer', lostTooMuch('x'.repeat(1000), 'x'.repeat(300), 'Improve it: name the date') && !lostTooMuch('x'.repeat(1000), 'x'.repeat(300), 'Improve it: cut the extra rows'));
  const g = await fake({ review: true, gate: true });
  check('gate: a job that changed nothing gets no review', !g.calls.some((c) => c.review) && g.res.rounds.some((r) => r.kind === 'gated'));
  const r = await fake({ review: true, grounded: true });
  check('grounded: the review is asked for quoted faults only', r.calls.some((c) => c.review && /«»/.test(c.review)));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
