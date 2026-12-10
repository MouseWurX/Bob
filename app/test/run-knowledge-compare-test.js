// Dec 10 2026 (Squeak: run the brain comparisons from the Lab): any .gguf can read or answer, a pack can reuse another
// pack's questions, the A/B test's answering brain is picked apart from the reading brain, and each pack says who read it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brainFileOf, packTest, startAbTest, listPacks, knowledgeDir, jobsDir, check, setEngine, chosenEngine, knowledgeEngines } from '../src/knowledge-build.js';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kn-compare-'));
const cfg = { dataDir: path.join(tmp, 'data'), agentDir: path.join(tmp, 'agent'), models: { bob: 'main' }, lab: { on: true }, labOn: true };
const gg = (n) => { const f = path.join(tmp, n); fs.writeFileSync(f, 'x'); return f; };
const brains = [{ id: 'main', name: 'Main brain', gguf: gg('main.gguf') }, { id: 'q4-iq4', name: 'Qwen 4 35B Uncensored IQ4_XS', gguf: gg('Qwen4-35B-A3B-Uncensored-IQ4_XS.gguf') }];
const lab = { cfg, brains: () => brains, tools: () => ({ server: { path: gg('llama-server'), found: true } }), brain: { engine: { loaded: async () => [], unloadAll: async () => {} } } };
const nx = gg('Other-Brain-Q8_0.gguf');

const b = brainFileOf(nx);
ok('a .gguf file on this computer can be a brain', b && b.gguf === nx && b.name === 'Other-Brain-Q8_0' && /^file-/.test(b.id));
ok('a missing file, a relative path or another kind of file is not', !brainFileOf(path.join(tmp, 'nope.gguf')) && !brainFileOf('x.gguf') && !brainFileOf(gg('notes.txt')));
ok('a split file shows its plain name', brainFileOf(gg('Big-Q4-00001-of-00003.gguf')).name === 'Big-Q4');

const src = path.join(tmp, 'book'); fs.mkdirSync(src); fs.writeFileSync(path.join(src, 'a.txt'), 'Steel melts at 1370 C.');
const c = await check(lab, { roots: [src], packName: 'Book NX', brainFile: nx });
ok('Check takes a brain file to read with', !c.problems?.some((p) => /brain/i.test(p)), JSON.stringify(c.problems));
const c2 = await check(lab, { roots: [src], packName: 'Book NX', brainFile: path.join(tmp, 'gone.gguf') });
ok('a brain file that isn\'t there is said plainly', c2.problems?.some((p) => /isn't a \.gguf brain file/.test(p)), JSON.stringify(c2.problems));

// two packs of the same book, read by two brains
const kn = knowledgeDir(cfg), jd = jobsDir(cfg);
for (const id of ['book-q4', 'book-nx']) { fs.mkdirSync(path.join(kn, id), { recursive: true }); fs.mkdirSync(path.join(kn, `${id}-facts`), { recursive: true }); fs.writeFileSync(path.join(kn, id, 'pack.json'), JSON.stringify({ id, name: id, facts: 1 })); fs.writeFileSync(path.join(kn, `${id}-facts`, 'pack.json'), JSON.stringify({ id: `${id}-facts`, facts: 1 })); }
fs.writeFileSync(path.join(kn, 'book-q4-facts', 'test.json'), JSON.stringify({ pack: 'book-q4', made: '2026-12-09', questions: [{ id: 'q1', question: 'At what temperature does steel melt?', answer: '1370 C' }] }));
fs.writeFileSync(path.join(kn, 'book-nx-facts', 'test-results.json'), JSON.stringify({ n: 9, a: 1, b: 2 }));
for (const [id, brain, at] of [['book-q4-1', 'Qwen 4 35B Uncensored IQ4_XS', 1], ['book-nx-1', 'Other-Brain-Q8_0', 2], ['book-nx-abtest-1', 'Qwen 4 35B Uncensored IQ4_XS', 3]]) {
  fs.mkdirSync(path.join(jd, id), { recursive: true });
  fs.writeFileSync(path.join(jd, id, 'job.json'), JSON.stringify({ id, pack: id.startsWith('book-q4') ? 'book-q4' : 'book-nx', kind: /abtest/.test(id) ? 'abtest' : undefined, brain: { name: brain }, createdAt: at }));
}
const packs = listPacks(cfg);
ok('each pack says which brain read it (not the A/B test\'s brain)', packs.find((p) => p.id === 'book-nx')?.readBy === 'Other-Brain-Q8_0' && packs.find((p) => p.id === 'book-q4')?.readBy === 'Qwen 4 35B Uncensored IQ4_XS', JSON.stringify(packs.map((p) => [p.id, p.readBy])));

const t = packTest(lab, 'book-nx', 'book-q4');
const copied = JSON.parse(fs.readFileSync(path.join(kn, 'book-nx-facts', 'test.json'), 'utf8'));
ok('a pack can take another pack\'s questions, word for word', t.questions === 1 && copied.questions[0].question === 'At what temperature does steel melt?' && copied.pack === 'book-nx' && copied.copiedFrom === 'book-q4');
ok('its old A/B result goes, since the questions changed', !fs.existsSync(path.join(kn, 'book-nx-facts', 'test-results.json')));
let threw = ''; try { packTest(lab, 'book-q4', 'book-q4'); } catch (e) { threw = e.message; }
ok('a pack can\'t copy its own questions', /no test to copy/.test(threw));

const spawned = [];
const fakeSpawn = (exe, args) => { spawned.push({ exe, args }); return { pid: process.pid, unref() {} }; };
const j1 = await startAbTest(lab, { pack: 'book-nx' }, { spawnFn: fakeSpawn, unload: async () => {} });
const job1 = JSON.parse(fs.readFileSync(path.join(jd, j1.id, 'job.json'), 'utf8'));
ok('the A/B test answers with the suggested brain by default (Qwen 4), not the brain that read the pack', job1.kind === 'abtest' && job1.brain.id === 'q4-iq4', JSON.stringify(job1.brain));
fs.rmSync(path.join(jd, j1.id), { recursive: true, force: true });
const j2 = await startAbTest(lab, { pack: 'book-nx', answerFile: nx }, { spawnFn: fakeSpawn, unload: async () => {} });
const job2 = JSON.parse(fs.readFileSync(path.join(jd, j2.id, 'job.json'), 'utf8'));
ok('or with any brain file picked for answering', job2.brain.gguf === nx, JSON.stringify(job2.brain));

// Dec 10 2026 (the owner: "install the latest lamplight by default, and let you point to an engine of your choice")
{
  const own = path.join(tmp, 'mine', 'llama-server.exe'); fs.mkdirSync(path.dirname(own), { recursive: true }); fs.writeFileSync(own, '');
  ok('by default no engine is picked (Bob\'s Brain Engine reads)', chosenEngine(cfg) === '');
  ok('with no pick, Brain Engine comes before the Lab\'s llama-server', knowledgeEngines(cfg, { brainEngine: own, server: { path: 'x', found: true } }, (f) => f === own || f === 'x')[0] === own);
  let threw = ''; try { setEngine(cfg, path.join(tmp, 'nope.exe')); } catch (e) { threw = e.message; }
  ok('a path that isn\'t a llama-server on this computer is refused', /isn't a llama-server/.test(threw), threw);
  ok('a llama-server of your choice is kept', setEngine(cfg, own) === own && chosenEngine(cfg) === own);
  ok('...and is tried first', knowledgeEngines(cfg, { brainEngine: 'be', server: { path: 'x', found: true } }, () => true, own)[0] === own);
  fs.rmSync(own);
  const c = await check(lab, { roots: [], pack: 'p1', brain: brains[0]?.id });
  ok('a picked engine that went away is a problem the page shows', c.problems.some((p) => /isn't there any more/.test(p)), JSON.stringify(c.problems));
  ok('empty goes back to Bob\'s Brain Engine', setEngine(cfg, '') === '' && chosenEngine(cfg) === '');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
