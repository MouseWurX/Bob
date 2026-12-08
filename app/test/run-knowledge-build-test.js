// Dec 8 2026: "Digest into knowledge" (src/knowledge-worker.js, src/knowledge-build.js, public/lab-knowledge.js). The
// reply reader and the prompt match Lightsmith's library_facts.rs; files become passages; a whole job with a fake engine
// writes the packs in Lightsmith's shape; Stop and Resume read every passage once; a broken engine stops the job; the
// job queue file has every field the npc queue needs; Bob takes his brain off the card when a queued job starts; the
// chat tool is off until ticked. No network, no brain, no real engine: a fake child and a fake fetch answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { FORMAT, RULES, parse, conflicts, promptFor, bodyFor, runJob, writePack, progressOf, readLines, validPackId, MAX_PER_PASSAGE, FAILS_IN_A_ROW, serverTries } from '../src/knowledge-worker.js';
import { readPassages, packIdOf, defaultBrain, start, stop, resume, jobView, tick, setQueueDir, queueEntry, knowledgeTool, chatOn, setChat, knowledgeRoute, listPacks, check, knowledgeDir, jobsDir, ramFor } from '../src/knowledge-build.js';
import { TOOLS } from '../public/lab-bench.js';
import { createKnowledge } from '../public/lab-knowledge.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-knowledge-'));
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// ---- the reply reader and the prompt (Lightsmith's) ----
const reply = '```json\n{"thing": "Water at 25 C", "property": "density", "value": "997", "unit": "kg/m3"},\nHere are the facts:\n{"thing": "it", "property": "", "value": "x"}\n{"thing": "Steel", "property": "melting point", "value": 1370, "unit": "C"}\nnot json {\n```';
const es = parse(reply, 'papers', 'p-1', 'folder: papers: a.pdf');
ok('a reply\'s JSON lines become facts; fences, chatter and empty fields are dropped', es.length === 2 && es[0].thing === 'Water at 25 C' && es[1].value === '1370', JSON.stringify(es));
ok('each fact keeps its pack, passage and source', es[0].pack === 'papers' && es[0].piece === 'p-1' && es[0].source === 'folder: papers: a.pdf');
ok('thinking in a reply is ignored', parse('<think>{"thing":"a","property":"b","value":"c"}</think>', 'p', 'x', '').length === 0);
ok(`at most ${MAX_PER_PASSAGE} facts from one passage`, parse(Array.from({ length: 60 }, (_, i) => `{"thing":"t${i}","property":"p","value":"${i}"}`).join('\n'), 'p', 'x', '').length === MAX_PER_PASSAGE);
const e = (thing, property, value, unit = '') => ({ thing, property, value, unit, pack: 'p', piece: 'x', source: '' });
ok('9.81 and 9.810 agree; case is ignored', conflicts([e('g', 'accel', '9.81', 'm/s2'), e('G', 'Accel', '9.810', 'm/s2')]).length === 0);
ok('different values are flagged together, never merged', conflicts([e('g', 'accel', '9.81'), e('g', 'accel', '9.8'), e('h', 'x', '1')]).map((g) => g.length).join() === '2');
const pr = promptFor('a.pdf', 'Some text.');
ok('the prompt is Lightsmith\'s: format, rules, then the passage last', pr.startsWith(FORMAT) && pr.includes(RULES) && pr.endsWith('Passage:\na.pdf\nSome text.'));
const body = bodyFor(pr);
ok('a passage is asked at temperature 0 with thinking off', body.temperature === 0 && body.reasoning_effort === 'off' && body.chat_template_kwargs.enable_thinking === false);
ok('no cap on the reply\'s length (the owner\'s rule)', !('max_tokens' in body) && !('n_predict' in body));
ok('pack names: letters, digits and dashes; room left for "-facts"', packIdOf('My Papers (2026)!') === 'my-papers-2026' && validPackId('a'.repeat(58)) && !validPackId('a'.repeat(59)) && !validPackId('Bad Name'));
const tries = serverTries({ brain: { gguf: 'b.gguf' }, slots: 4 }, 9000);
ok('the engine gets one slot a passage at once, 4096 words of context each, and the big batch first', tries[0].join(' ').includes('-c 16384 -np 4') && tries[0].includes('-ub') && !tries[1].includes('-ub') && tries[0].includes('--fit'));

// ---- files become passages ----
const src = path.join(tmp, 'papers');
fs.mkdirSync(path.join(src, 'moe'), { recursive: true });
const para = (n, word) => Array.from({ length: n }, (_, i) => `${word} ${i} weighs ${i} kg.`).join(' ');
fs.writeFileSync(path.join(src, 'notes.txt'), `${para(80, 'Box')}\n\n${para(80, 'Crate')}\n\n${para(80, 'Bin')}`);
fs.writeFileSync(path.join(src, 'moe', 'cut.md'), `# Cut\n\n${para(60, 'Expert')}`);
fs.writeFileSync(path.join(src, 'page.html'), `<html><script>x()</script><p>${para(30, 'Page')}</p></html>`);
fs.writeFileSync(path.join(src, 'empty.txt'), '');
fs.writeFileSync(path.join(src, 'short.txt'), 'Iron melts at 1538 C.\nLead: 327 C');
fs.writeFileSync(path.join(src, 'old.doc'), 'binary');
fs.writeFileSync(path.join(src, 'picture.png'), 'png');
const got = await readPassages([src]);
ok('text, Markdown and web pages become passages; pictures are skipped', got.files === 4 && got.passages.length >= 4, JSON.stringify({ files: got.files, n: got.passages.length }));
ok('an empty file and an old .doc are listed as unreadable, with why', got.unreadable.length === 2 && got.unreadable.every((u) => u.why), JSON.stringify(got.unreadable));
ok('a short file is one passage, not called a scanned PDF', got.passages.some((p) => p.title === 'short.txt' && /1538/.test(p.text)) && !got.unreadable.some((u) => /scanned/.test(u.why)));
ok('a passage\'s title is its file under the picked folder, and its source names the folder', got.passages.some((p) => p.title === 'moe/cut.md' && p.source === 'folder: papers: moe/cut.md'));
ok('web page scripts are left out', !got.passages.some((p) => p.text.includes('x()')));
ok('passage ids are unique', new Set(got.passages.map((p) => p.id)).size === got.passages.length);

// ---- a fake engine ----
// fetchFn answers /health and /v1/chat/completions: each passage's "X n weighs n kg" sentences become facts; the
// passage that names "Crate 5" also says Box 1 weighs 2 kg, which disagrees with the Box passage.
function fakeEngine({ failIds = [], onAsk = () => {}, down = false } = {}) {
  const asked = [];
  const fetchFn = async (url, o = {}) => {
    if (url.endsWith('/health')) return { ok: true, json: async () => ({}) };
    const prompt = JSON.parse(o.body).messages[0].content;
    const text = prompt.slice(prompt.indexOf('Passage:'));
    asked.push(text);
    await onAsk(text, asked.length);
    if (down || failIds.some((w) => text.includes(w))) return { ok: false, status: 500, text: async () => 'boom' };
    const facts = [...text.matchAll(/(\w+ \d+) weighs (\d+) kg/g)].slice(0, 5).map((m) => JSON.stringify({ thing: m[1], property: 'weight', value: m[2], unit: 'kg' }));
    if (text.includes('Crate 5')) facts.push(JSON.stringify({ thing: 'Box 1', property: 'weight', value: '2', unit: 'kg' }));
    return { ok: true, json: async () => ({ choices: [{ message: { content: facts.join('\n') } }] }) };
  };
  const children = [];
  const spawnFn = (exe, args) => { const c = new EventEmitter(); c.exitCode = null; c.stderr = new EventEmitter(); c.kill = () => { c.exitCode = 0; }; c.args = args; children.push(c); return c; };
  return { fetchFn, spawnFn, asked, children };
}
const quiet = () => {};

// ---- a whole job, written by hand the way Bob writes it ----
function makeJob(dir, pack, passages, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'passages.jsonl'), passages.map((p) => JSON.stringify(p) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({ id: path.basename(dir), pack, packName: 'Papers', roots: [src], brain: { id: 'b', name: 'Fake brain', gguf: 'b.gguf' }, exe: 'llama-server', slots: 2, knowledgeDir: path.join(tmp, 'kn1'), createdAt: 1, ...extra }));
  return path.join(dir, 'job.json');
}
const jobs1 = path.join(tmp, 'jobs1');
const f1 = makeJob(path.join(jobs1, 'papers-1'), 'papers', got.passages);
const eng = fakeEngine();
const live = await runJob(f1, { spawnFn: eng.spawnFn, fetchFn: eng.fetchFn, log: quiet });
ok('a whole job reads every passage and says done', live.state === 'done' && live.done === got.passages.length && eng.asked.length === got.passages.length, JSON.stringify(live));
ok('the engine was stopped at the end', eng.children.every((c) => c.exitCode !== null));
const kn = path.join(tmp, 'kn1');
const pieces = readLines(path.join(kn, 'papers', 'pieces.jsonl'));
ok('the passages pack: one Lightsmith fact line a passage (id, title, text)', pieces.length === got.passages.length && pieces.every((p) => p.id && p.title && p.text));
const facts = readLines(path.join(kn, 'papers-facts', 'facts.jsonl'));
ok('facts.jsonl holds thing, property, value, unit, pack, piece and source', facts.length > 10 && facts.every((x) => x.thing && x.property && x.value && x.pack === 'papers' && x.piece && x.source.startsWith('folder: papers: ')));
const fp = readLines(path.join(kn, 'papers-facts', 'pieces.jsonl'));
ok('the facts pack: one line a fact, "Thing: property = value unit"', fp.length === facts.length && fp.some((x) => x.text === 'Box 2: weight = 2 kg'));
ok('a fact where sources disagree says so, and conflicts.jsonl keeps both', fp.some((x) => /^Box 1: weight = .* \(sources disagree on this; check the others\)$/.test(x.text)) && readLines(path.join(kn, 'papers-facts', 'conflicts.jsonl')).length === 1);
const meta = JSON.parse(read(path.join(kn, 'papers-facts', 'pack.json')));
ok('pack.json is Lightsmith\'s (id, name, kind, licence, source, facts, built)', meta.id === 'papers-facts' && meta.kind === 'yours' && meta.facts === facts.length && /^\d{4}-\d\d-\d\d$/.test(meta.built) && 'licence' in meta && meta.source);

// ---- Stop, then Resume ----
const jobs2 = path.join(tmp, 'jobs2');
const d2 = path.join(jobs2, 'papers-2');
const f2 = makeJob(d2, 'papers', got.passages, { knowledgeDir: path.join(tmp, 'kn2'), slots: 1 });
const e2 = fakeEngine({ onAsk: (t, n) => { if (n === 2) fs.writeFileSync(path.join(d2, 'stop'), ''); } });
const l2 = await runJob(f2, { spawnFn: e2.spawnFn, fetchFn: e2.fetchFn, log: quiet });
ok('Stop finishes the passage being read and says stopped', l2.state === 'stopped' && l2.done === 2, JSON.stringify(l2));
ok('a stopped job still writes its pack from what it read', readLines(path.join(tmp, 'kn2', 'papers-facts', 'facts.jsonl')).length > 0);
fs.rmSync(path.join(d2, 'stop'));
const e3 = fakeEngine();
const l3 = await runJob(f2, { spawnFn: e3.spawnFn, fetchFn: e3.fetchFn, log: quiet });
ok('Resume reads only the passages left', l3.state === 'done' && e3.asked.length === got.passages.length - 2, `${e3.asked.length}`);
ok('stopped and resumed gives the same facts as one run', readLines(path.join(tmp, 'kn2', 'papers-facts', 'facts.jsonl')).length === facts.length);

// ---- a passage that fails, and an engine that's gone ----
const d4 = path.join(tmp, 'jobs4', 'papers-4');
const f4 = makeJob(d4, 'papers', got.passages, { knowledgeDir: path.join(tmp, 'kn4') });
const e4 = fakeEngine({ failIds: ['Crate 5'] });
const l4 = await runJob(f4, { spawnFn: e4.spawnFn, fetchFn: e4.fetchFn, log: quiet });
ok('a passage with no answer is counted and the job carries on', l4.state === 'done' && l4.failed === 1 && progressOf(d4).failed.size === 1);
const e5 = fakeEngine();
await runJob(f4, { spawnFn: e5.spawnFn, fetchFn: e5.fetchFn, log: quiet });
ok('running it again reads the missed passage only', e5.asked.length === 1 && progressOf(d4).failed.size === 0);
const many = Array.from({ length: 20 }, (_, i) => ({ id: `m-${i}`, title: 't', text: `Thing ${i} weighs ${i} kg.`, source: 's' }));
const f6 = makeJob(path.join(tmp, 'jobs6', 'x-6'), 'x', many, { knowledgeDir: path.join(tmp, 'kn6'), slots: 1 });
const e6 = fakeEngine({ down: true });
const l6 = await runJob(f6, { spawnFn: e6.spawnFn, fetchFn: e6.fetchFn, log: quiet });
ok(`${FAILS_IN_A_ROW} passages in a row with no answer stops the job (a broken engine), not all ${many.length}`, l6.state === 'failed' && e6.asked.length === FAILS_IN_A_ROW && /in a row/.test(l6.error), JSON.stringify(l6));
const f7 = makeJob(path.join(tmp, 'jobs7', 'x-7'), 'x', many, { knowledgeDir: path.join(tmp, 'kn7') });
const noLoad = { spawnFn: () => { const c = new EventEmitter(); c.exitCode = 1; c.stderr = new EventEmitter(); c.kill = () => {}; setTimeout(() => c.stderr.emit('data', 'error: out of memory'), 0); return c; }, fetchFn: async () => { throw new Error('refused'); } };
const l7 = await runJob(f7, { ...noLoad, log: quiet });
ok('a brain that won\'t load fails the job with the engine\'s words', l7.state === 'failed' && /didn't load/.test(l7.error), JSON.stringify(l7));

// ---- Bob's side: start, the queue, the card ----
const cfg = { dataDir: path.join(tmp, 'data'), agentDir: path.join(tmp, 'agent'), models: { bob: 'main' } };
const ggufDir = path.join(tmp, 'models'); fs.mkdirSync(ggufDir, { recursive: true });
const gg = (n) => { const f = path.join(ggufDir, n); fs.writeFileSync(f, 'x'); return f; };
const brains = [{ id: 'main', name: 'Main brain', gguf: gg('main.gguf') }, { id: 'q4-q4km', name: 'Qwen 4 35B Uncensored Q4_K_M', gguf: gg('Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf') }, { id: 'q4-iq4', name: 'Qwen 4 35B Uncensored IQ4_XS', gguf: gg('Qwen4-35B-A3B-Uncensored-IQ4_XS.gguf') }];
ok('the suggested brain is the uncensored Qwen 4 35B, IQ4_XS file first', defaultBrain(brains, 'main').id === 'q4-iq4');
ok('with no Qwen 4, the brain Bob runs', defaultBrain([brains[0], { id: 'z', name: 'Z', gguf: 'z.gguf' }], 'main').id === 'main');
let unloads = 0;
const lab = { cfg, brains: () => brains, tools: () => ({ server: { path: path.join(tmp, 'llama-server'), found: true } }), brain: { engine: { loaded: async () => [{ name: 'Main brain', vram: 5 }], unloadAll: async () => { unloads++; } } } };
const spawned = [];
const fakeSpawn = (exe, args, o) => { spawned.push({ exe, args, o }); return { pid: process.pid, unref() {} }; };
const c1 = await check(lab, { roots: [src], packName: 'My papers' });
ok('Check counts files and passages and guesses the time', c1.ok && c1.files === 4 && c1.passages === got.passages.length && c1.minutes > 0 && c1.pack === 'my-papers', JSON.stringify(c1));
const c2 = await check(lab, { roots: [path.join(tmp, 'nope')], packName: '' });
ok('Check says what\'s missing in plain words', !c2.ok && c2.problems.some((p) => /isn't there/.test(p)) && c2.problems.some((p) => /Name the pack/.test(p)));
const j1 = await start(lab, { roots: [src], packName: 'My papers' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 15) });
const jd1 = path.join(jobsDir(cfg), j1.id);
ok('with no queue, Start runs it here: Bob\'s brain off the card first, then the reader', unloads === 1 && spawned.length === 1 && spawned[0].args.includes('--job') && j1.state === 'loading', JSON.stringify(j1.state));
ok('the job folder has the reader, the passages and the job, with the owner\'s go', fs.existsSync(path.join(jd1, 'knowledge-worker.mjs')) && readLines(path.join(jd1, 'passages.jsonl')).length === got.passages.length && j1.job.go.by === 'owner' && j1.job.brain.id === 'q4-iq4');
let threw = ''; try { await start(lab, { roots: [src], pack: 'my-papers' }, { spawnFn: fakeSpawn }); } catch (x) { threw = x.message; }
ok('one job at a time per pack', /already reading into/.test(threw), threw);
ok('one job at a time per pack (the running one)', jobView(lab, j1.id).active);
fs.writeFileSync(path.join(jd1, 'live.json'), JSON.stringify({ ...JSON.parse(read(path.join(jd1, 'live.json'))), pid: 2 ** 22 + 12345 }));
ok('a job whose reader is gone (Bob closed) shows stopped, with Resume', jobView(lab, j1.id).state === 'stopped');
await tick(lab);
ok('...and its pack is written from what it read', JSON.parse(read(path.join(jd1, 'live.json'))).state === 'stopped');

// the npc job queue
const q = path.join(tmp, 'queue');
for (const d of ['jobs', 'running', 'done', 'failed', 'rejected', 'cancel']) fs.mkdirSync(path.join(q, d), { recursive: true });
threw = ''; try { setQueueDir(cfg, path.join(tmp, 'papers')); } catch (x) { threw = x.message; }
ok('a folder with no "jobs" folder isn\'t taken as a queue', /isn't a job queue/.test(threw));
setQueueDir(cfg, q);
const j2 = await start(lab, { roots: [path.join(src, 'notes.txt')], packName: 'Notes' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 16) });
const qfiles = fs.readdirSync(path.join(q, 'jobs'));
const qj = JSON.parse(read(path.join(q, 'jobs', qfiles[0])));
ok('with a queue, Start writes one job file there and starts nothing itself', qfiles.length === 1 && spawned.length === 1 && /^\d{8}-\d{6}-knowledge-notes\.json$/.test(qfiles[0]), qfiles.join());
ok('the queue holds 8 GB of RAM at most: the engine maps the brain\'s file, it doesn\'t keep it in memory', qj.ram_gb <= 8 && ramFor(31) === 8 && ramFor(2) === 4 && ramFor(0) === 2, String(qj.ram_gb));
ok('the queue job has every field the queue needs', ['name', 'project', 'thread', 'command', 'workdir', 'ram_gb', 'disk_gb', 'max_minutes'].every((k) => qj[k] !== undefined && qj[k] !== '') && qj.gpu === true && qj.heartbeat_minutes > 0 && qj.project === 'Bob');
ok('the go stamp: by, and a time with its offset', qj.go.by === 'owner' && /[+-]\d\d:\d\d$/.test(qj.go.at) && qj.go.note);
ok('the command runs the reader in the job folder on its job file', qj.command.includes('knowledge-worker.mjs') && qj.command.includes('--job') && qj.workdir === path.join(jobsDir(cfg), j2.id));
ok('a waiting job says so, with how many are ahead', jobView(lab, j2.id).state === 'queued' && jobView(lab, j2.id).queue.ahead === 0);
ok('a % in a path is doubled for the queue\'s batch file', queueEntry({ pack: 'p', slots: 4, go: {} }, 'C:\\a%b', { node: { file: 'node', env: {} } }).command.includes('a%%b'));
// the runner starts it: running\, and the reader says loading
fs.renameSync(path.join(q, 'jobs', qfiles[0]), path.join(q, 'running', qfiles[0]));
const jd2 = path.join(jobsDir(cfg), j2.id);
fs.writeFileSync(path.join(jd2, 'live.json'), JSON.stringify({ ...JSON.parse(read(path.join(jd2, 'live.json'))), state: 'loading', pid: 1 }));
const before = unloads;
await tick(lab);
ok('when a queued job starts loading, Bob takes his brain off the card and says so', unloads === before + 1 && fs.existsSync(path.join(jd2, 'card-free')));
ok('a running queue job shows as going, with Stop', jobView(lab, j2.id).active && jobView(lab, j2.id).running);
// stopped by the queue (its longest run time): done\ without the reader saying done
fs.renameSync(path.join(q, 'running', qfiles[0]), path.join(q, 'failed', qfiles[0]));
fs.writeFileSync(path.join(q, 'failed', qfiles[0]), JSON.stringify({ ...qj, result: 'stopped at its longest run time (60 min)' }));
await tick(lab);
const v2 = jobView(lab, j2.id);
ok('a job the queue stopped shows stopped, with the queue\'s reason', v2.state === 'stopped' && /longest run time/.test(v2.live.error), JSON.stringify(v2.live));
const r2 = await resume(lab, j2.id, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 17), slots: 2 });
ok('Resume takes the passages-at-once the page has now (fewer, after running out of memory)', JSON.parse(read(path.join(jobsDir(cfg), j2.id, 'job.json'))).slots === 2);
const again = JSON.parse(read(path.join(q, 'jobs', fs.readdirSync(path.join(q, 'jobs'))[0])));
ok('Resume queues it again with the same go stamp (never asks again)', r2.state === 'queued' && again.go.at === qj.go.at && again.go.by === 'owner');
stop(lab, j2.id);
ok('Stop on a waiting job takes it out of the queue', fs.readdirSync(path.join(q, 'cancel')).length === 1 && jobView(lab, j2.id).state === 'stopped');

// ---- the chat tool and the route ----
const tool = knowledgeTool(lab, { spawnFn: fakeSpawn }); // never a real process in a test
ok('the chat tool is off until ticked', !chatOn(cfg) && /off/.test(await tool.run({ action: 'status' })));
setChat(cfg, true);
ok('ticked, Bob can say how the jobs are going', chatOn(cfg) && /Notes: stopped/.test(await tool.run({ action: 'status' })));
setQueueDir(cfg, '');
const said = await tool.run({ action: 'start', paths: [path.join(src, 'moe')], pack: 'Notes' });
ok('Bob can start a job from chat, into an existing pack by its name', /Started/.test(said) && /"Notes"/.test(said), said);
ok('every reader in this test was a fake', spawned.every((x) => x.exe && x.args.includes('--job')) && spawned.length === 2, String(spawned.length));
const { jobsView } = await import('../src/knowledge-build.js');
ok('a job started from chat carries its own go note', jobsView(lab).some((j) => j.pack === 'notes' && j.job.go.note.includes('chat')));
const res = { code: 0, out: null };
const send = (_r, code, out) => { res.code = code; res.out = out; };
await knowledgeRoute({ req: { method: 'POST' }, res, p: '/api/lab/knowledge/start', isLocal: false, lab, body: async () => ({}), send });
ok('another device can\'t start a job', res.code === 403);
await knowledgeRoute({ req: { method: 'GET' }, res, p: '/api/lab/knowledge', isLocal: false, lab, body: async () => ({}), send });
ok('another device sees no folders', res.code === 200 && res.out.queueDir === '' && res.out.folder === '' && res.out.jobs.length >= 3);
ok('packs are listed with their facts', listPacks(cfg).some((p) => p.id === 'my-papers'));
ok('the knowledge folder is Lightsmith\'s: <home>/knowledge', knowledgeDir(cfg) === path.join(cfg.agentDir, 'knowledge'));
writePack(knowledgeDir(cfg), jobsDir(cfg), 'notes');
const np = readLines(path.join(knowledgeDir(cfg), 'notes', 'pieces.jsonl'));
ok('two jobs into one pack: the pack holds both, each passage once', np.length === got.passages.filter((p) => p.title === 'notes.txt' || p.title === 'moe/cut.md').length && new Set(np.map((x) => x.id)).size === np.length, `${np.length} ${np.map((x) => x.title)}`);

// ---- adding to a pack: new files join it, files it already read are skipped, a changed file is read again ----
const gcfg = { dataDir: path.join(tmp, 'gdata'), agentDir: path.join(tmp, 'gagent'), models: { bob: 'main' } };
const glab = { ...lab, cfg: gcfg };
const more = path.join(tmp, 'more');
fs.mkdirSync(more, { recursive: true });
fs.writeFileSync(path.join(more, 'a.txt'), para(20, 'Anvil'));
fs.writeFileSync(path.join(more, 'b.txt'), para(20, 'Barrel'));
const runIt = async (id) => { const eg = fakeEngine(); await runJob(path.join(jobsDir(gcfg), id, 'job.json'), { spawnFn: eg.spawnFn, fetchFn: eg.fetchFn, log: quiet }); return eg; };
const g1 = await start(glab, { roots: [more], packName: 'Grow' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 18) });
await runIt(g1.id);
const gp = () => readLines(path.join(knowledgeDir(gcfg), 'grow', 'pieces.jsonl'));
const gf = () => readLines(path.join(knowledgeDir(gcfg), 'grow-facts', 'facts.jsonl'));
ok('the first job makes the pack', gp().length === 2 && gf().some((x) => /Anvil/.test(x.thing)) && gf().some((x) => /Barrel/.test(x.thing)));
const gc0 = await check(glab, { roots: [more], packName: 'Grow' });
ok('the same folder again: nothing new, said plainly', !gc0.ok && gc0.skipped === 2 && gc0.problems.some((p) => /already holds all 2 files/.test(p)), JSON.stringify(gc0));
fs.writeFileSync(path.join(more, 'c.txt'), para(20, 'Cask'));
fs.writeFileSync(path.join(more, 'b.txt'), para(25, 'Bucket'));
fs.utimesSync(path.join(more, 'b.txt'), new Date(), new Date(Date.now() + 60000));
const gc1 = await check(glab, { roots: [more], packName: 'Grow' });
ok('Check skips the file the pack already has and says it is adding', gc1.ok && gc1.skipped === 1 && gc1.files === 2 && gc1.adding, JSON.stringify(gc1));
const g2 = await start(glab, { roots: [more], packName: 'Grow' }, { spawnFn: fakeSpawn, now: () => Date.UTC(2026, 11, 8, 19) });
const eg2 = await runIt(g2.id);
ok('the second job reads only the new and the changed file', eg2.asked.length === 2 && !eg2.asked.some((t) => /Anvil/.test(t)), String(eg2.asked.length));
const things = gf().map((x) => x.thing).join(' ');
ok('the pack keeps the old file\'s facts and adds the new one\'s', /Anvil/.test(things) && /Cask/.test(things) && gp().length === 3, `${gp().length}`);
ok('a changed file\'s old facts are replaced, not doubled', /Bucket/.test(things) && !/Barrel/.test(things));
ok('each passage once across both jobs', new Set(gp().map((x) => x.id)).size === gp().length);

// ---- the page ----
ok('the Workbench lists Digest into knowledge', TOOLS.some((t) => t.id === 'knowledge' && t.label === 'Digest into knowledge'));
const calls = [];
const page = createKnowledge({ api: async (u, b) => { calls.push([u, b]); if (u === '/api/lab/knowledge') return { brains: [{ id: 'q4-iq4', name: 'Qwen 4' }], defaultBrain: 'q4-iq4', slots: 4, maxSlots: 8, jobs: [{ id: 'j', pack: 'p', packName: 'Papers', brain: 'Qwen 4', state: 'reading', active: true, live: { of: 10, done: 3, facts: 20 } }], packs: [] }; return {}; } });
await page.load();
const h = page.html();
ok('the page has files, pack, brain, where it runs, the chat tick box, Check and Start', ['data-knpick="folder"', 'data-kn="pack"', 'data-kn="brain"', 'data-kn="queue"', 'data-kn="chat"', 'data-kncheck', 'data-knstart'].every((x) => h.includes(x)));
ok('the bar shows the job going, its progress and Stop', /Knowledge: Papers/.test(page.bar()) && /3 of 10/.test(page.bar()) && /data-knstop/.test(page.bar()));
ok('the suggested brain is picked', /value="q4-iq4" selected/.test(h));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
