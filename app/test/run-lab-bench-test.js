// Dec 6 2026: the Lab's Workbench (public/lab-bench.js), the one-page Lab as simple as Paint. A fake api answers every
// call: no server, no network, no real brain. Checks that each tool shows the right settings, greys out with a reason
// where it can't work on the brain in the middle, and sends the job the server expects.
import { createBench, TOOLS, chatStream } from '../public/lab-bench.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const view = { runs: [], brains: [
  { id: 'q', name: 'Plain', facts: { arch: 'qwen3', layers: 36, sizeGB: 16, fullSize: true, fileType: 'BF16', experts: 0, sight: false } },
  { id: 'v', name: 'Seer', facts: { arch: 'gemma3', layers: 30, sizeGB: 5, fileType: 'Q4_K_M', experts: 0, sight: true } }] };
const calls = [];
// what /api/lab/rent-choices answers: one big brain (full-size on Hugging Face) and one running file from Bob's list
const CHOICES = { spend: [2, 5, 20, 50], goodAt: { code: ['big-1'] }, services: [], cards: [], brains: [
  { id: 'big-1', name: 'Big One', big: true, hf: 'Org/Big-One', needGB: 1128, answerOnly: false, published: '2026-11-01', license: 'MIT', what: 'Huge.' },
  { id: 'mid-1', name: 'Mid', big: false, gguf: 'Org/Mid-GGUF/Mid-Q4_K_M.gguf', ggufRepo: 'Org/Mid-GGUF', ggufFile: 'Mid-Q4_K_M.gguf', ggufBytes: 30e9, needGB: 34, published: '2026-10-01', license: 'Llama 4 licence', what: 'Middling.' }] };
let allowed = false, rentJobs = [];
const api = async (u, d) => {
  calls.push([u, d]);
  if (u === '/api/lab/rent-choices') return CHOICES;
  if (u === '/api/lab/rent') return { allowed, hasRunpod: true, hasHf: true, jobs: rentJobs, sets: [] };
  if (u === '/api/lab/rent/check' && d.job.kind === 'chat') return { ok: true, problems: [], steps: [], files: [{ name: 'B-Q8_0.gguf', bytes: 9e9 }, { name: 'B-Q4_K_M.gguf', bytes: 5e9 }], est: { startMin: 14, startUsd: 0.2, perHour: 0.86, chatHours: 5.5 } };
  if (u === '/api/lab/rent/mark') return { saved: d.kind, count: 3, set: 'rental-chat' };
  if (u === '/api/lab/rent/check') return { ok: true, problems: [], steps: [{ ok: true, what: 'The upload works' }], est: { hours: 0.6, usd: 0.52 }, price: 0.86 };
  if (u === '/api/lab/senses/match') return { here: [{ id: 'h1', name: 'Seer reader' }], catalog: [{ id: 'cat-1', name: 'Other reader', sizeGB: 0.8 }] };
  if (u === '/api/lab/senses') return { brains: [{ id: 'v', noEyes: false }] };
  if (u === '/api/lab/senses/noeyes') return { noEyes: d.on };
  return { problems: [], notes: [], steps: [] };
};
const opened = [];
let streamed = null;
const bn = createBench({ api, view: () => view, reload: async () => {}, openPage: (...a) => opened.push(a), streamFn: async (body, onText) => { streamed = body; onText('Hel'); return { text: 'Hello there', tps: 142.5 }; } });
const btn = (ds) => ({ dataset: ds, getAttribute: () => null, title: '' });
const last = () => calls.at(-1);
const lastTo = (u) => calls.filter((c) => c[0] === u).at(-1) || [];

let h = bn.html();
ok('thirteen tools down the left (Chat on a rented card is gone: Settings, Rent a brain does it; Dec 8 Digest into knowledge and Fit a big brain added), nothing running', TOOLS.length === 14 && (h.match(/data-benchtool=/g) || []).length === 13 && !/data-benchtool="chat"/.test(h) && /Nothing running/.test(h));
ok('every tool says what it does in one line', TOOLS.every((t) => t.what.length > 20 && t.what.length < 140));
await bn.change({ dataset: { bench: 'brain' }, value: 'v' });
h = bn.html();
ok('Add eyes greys out on a brain that already sees, with the reason', /data-benchtool="eyes"[^>]*aria-disabled="true" title="Seer can already see\."/.test(h));
ok('the brain card shows its size and eyes in plain words', /5 GB/.test(h) && /yes, it can see pictures/.test(h));
await bn.click(btn({ benchtool: 'noeyes' }), () => {});
ok('Eyes off offers to switch them off', /Turn its eyes off/.test(bn.html()));
await bn.click(btn({ benchnoeyes: 'off' }), () => {});
ok('Eyes off sends the brain and on:true, then offers them back', last()[0] === '/api/lab/senses/noeyes' && last()[1].brain === 'v' && last()[1].on === true && /Turn its eyes back on/.test(bn.html()));
await bn.click(btn({ benchtool: 'smaller' }), () => {});
ok('Make it smaller here says a running file needs its full-size copy', /already a running file/.test(bn.html()));
await bn.change({ dataset: { bench: 'brain' }, value: 'q' });
await bn.click(btn({ benchhere: 'go' }), () => {});
ok('Make them sends a Make recipe with the ticked sizes and no cut', last()[0] === '/api/lab/start' && last()[1].recipe.from === 'q' && last()[1].recipe.smaller.files.join() === 'Q4_K_M' && last()[1].recipe.smaller.cut === null && last()[1].recipe.lessons.kind === 'none');
await bn.click(btn({ benchwhere: 'rented' }), () => {});
h = bn.html();
ok('rented: the Let the Lab rent cards switch shows, and Rent stays off until checked', /Let the Lab rent cards/.test(h) && /data-benchrent="go" disabled/.test(h));
ok('rented: the brain is a drop-down of Bob\'s list, with spend buttons', /data-rp="brain" data-rpp="rj"/.test(h) && /Big One/.test(h) && /data-rpspend="20"/.test(h) && !/data-bench="rj-source"/.test(h));
await bn.change({ dataset: { rp: 'brain', rpp: 'rj' }, value: 'big-1' });
h = bn.html();
ok('picking a big brain fills its Hugging Face name and the cheapest card (the job needs no fit)', /aria-checked="true" data-rpcard="NVIDIA RTX A5000"/.test(h) && /cheapest card is fine/.test(h));
await bn.change({ dataset: { rp: 'brain', rpp: 'rj' }, value: 'other' });
ok('Another brain shows the Hugging Face box', /data-bench="rj-source"/.test(bn.html()));
bn.input({ dataset: { bench: 'rj-source' }, value: 'Org/Brain-8B' });
bn.input({ dataset: { bench: 'rj-upload' }, value: 'Me/Brain-8B-GGUF' });
await bn.click(btn({ rpspend: '50', rpp: 'rj' }), () => {});
await bn.click(btn({ benchrent: 'check' }), () => {});
ok('Check everything sends the job with source, upload, sizes, card and cap', last()[0] === '/api/lab/rent/check' && last()[1].job.source.repo === 'Org/Brain-8B' && last()[1].job.upload.repo === 'Me/Brain-8B-GGUF' && last()[1].job.cap_usd === 50 && last()[1].job.cards[0] === 'NVIDIA RTX A5000' && last()[1].job.name === 'Brain-8B' && last()[1].job.levels.length === 2);
h = bn.html();
ok('the estimate shows in minutes and dollars', /about 36 minutes, about \$0\.52/.test(h));
ok('Rent stays off while renting is not allowed', /data-benchrent="go" disabled/.test(h));
allowed = true; await bn.loadRent(); h = bn.html();
ok('once allowed and checked, Rent and run names the cap', /data-benchrent="go" >Rent and run \(stops at \$50\)/.test(h));
await bn.click(btn({ rpspend: '20', rpp: 'rj' }), () => {});
ok('changing anything asks for a new check', /data-benchrent="go" disabled/.test(bn.html()));
await bn.click(btn({ benchwhere: 'here' }), () => {});
await bn.click(btn({ benchtool: 'cut' }), () => {});
ok('Cut experts here says a dense brain has no experts', /Plain has no experts to cut/.test(bn.html()));
view.brains[0].facts.experts = 128;
await bn.click(btn({ benchcuthere: '' }), () => {});
ok('Cut experts here opens Make a brain on the cut job with this brain', JSON.stringify(opened.at(-1)) === JSON.stringify(['make', 'cut', 'q']));
await bn.click(btn({ benchwhere: 'rented' }), () => {});
h = bn.html();
ok('a rented cut asks for experts to keep, what to count on, an optional repo and how long to wait', /data-bench="rj-keep"/.test(h) && /name="bench-counton"/.test(h) && /leave empty to only download/.test(h) && /data-bench="rj-wait"/.test(h));
bn.input({ dataset: { bench: 'rj-keep' }, value: '64' });
await bn.click(btn({ benchrent: 'check' }), () => {});
ok('Check sends a cut job with the experts and the wait', last()[1].job.kind === 'cut' && last()[1].job.cut.keep === 64 && last()[1].job.cut.count_on === 'general' && last()[1].job.wait_min === 60 && last()[1].job.name === 'Brain-8B-64e');
await bn.click(btn({ benchrent: 'go' }), () => {});
ok('Rent and run starts the cut', lastTo('/api/lab/rent/start')[1]?.job.kind === 'cut');
rentJobs = [{ id: 'cut-1', running: true, job: { name: 'Brain-8B-64e', cap_usd: 12 }, live: { phase: 'waiting', step: 'Ready', cost: 3.1, ready: [{ name: 'a.gguf', bytes: 5e9 }], canUpload: true } }];
await bn.loadRent(); h = bn.html();
ok('a waiting cut shows Download, Upload and Both in the bar', /data-benchpick="download"/.test(h) && /data-benchpick="upload"/.test(h) && /data-benchpick="both"/.test(h) && /5 GB/.test(h));
await bn.click(btn({ benchpick: 'download' }), () => {});
ok('Download sends the pick for that job', lastTo('/api/lab/rent/pick')[1]?.id === 'cut-1' && lastTo('/api/lab/rent/pick')[1]?.pick === 'download');
rentJobs = [{ id: 'cut-1', running: false, job: {}, live: { state: 'done', downloaded: [{ name: 'a.gguf', path: '/x/a.gguf', bytes: 5e9 }] } }];
await bn.loadRent(); h = bn.html();
await bn.click({ dataset: { benchuse: 'cut-1', file: 'a.gguf' }, getAttribute: () => null }, () => {});
ok('a downloaded file can go into Bob', /data-benchuse="cut-1"/.test(h) && lastTo('/api/lab/rent/use')[1]?.file === 'a.gguf' && /is in Bob now/.test(bn.html()));
await bn.click(btn({ benchtool: 'cut' }), () => {});
await bn.click(btn({ benchtool: 'mix' }), () => {});
h = bn.html();
ok('Mix shows the mixing form only', /data-home="mix-a"/.test(h) && /data-homeclose/.test(h));
await bn.change({ dataset: { bench: 'brain' }, value: 'v' });
await bn.click({ dataset: { benchtool: 'eyes' }, getAttribute: (k) => (k === 'aria-disabled' ? 'true' : null), title: 'Seer can already see.' }, () => {});
ok('a greyed tool says why instead of opening', /role="alert">Seer can already see\./.test(bn.html()) && !/Find readers that fit/.test(bn.html()));
const lab = { ...view.brains[1], facts: { ...view.brains[1].facts, sight: false } }; view.brains[1] = lab;
await bn.click(btn({ benchtool: 'eyes' }), () => {});
await bn.click(btn({ benchfind: '1' }), () => {});
h = bn.html();
ok('Add eyes lists readers here and in Bob\'s list', /Seer reader/.test(h) && /Other reader/.test(h) && /0\.8 GB download/.test(h));
await bn.click(btn({ benchattach: 'cat:cat-1' }), () => {});
ok('Add these eyes sends the catalogue reader', last()[0] === '/api/lab/senses/attach' && last()[1].catalog === 'cat-1' && last()[1].brain === 'v');
view.runs = [{ id: 'r1', name: 'Plain small', state: 'running', stepLabel: 'Making Q4', progress: 40 }];
h = bn.html();
ok('the bottom bar shows the running job with a Stop button', /Plain small/.test(h) && /value="40"/.test(h) && /data-benchstop="here"/.test(h));

// ---- the rental chat ----
rentJobs = []; await bn.loadRent();
await bn.click(btn({ benchtool: 'chat' }), () => {});
h = bn.html();
ok('the chat tool offers running files from Bob\'s list, not the big full-size ones', /data-rp="brain" data-rpp="chat"/.test(h) && /Mid/.test(h) && !/Big One/.test(h));
await bn.change({ dataset: { rp: 'brain', rpp: 'chat' }, value: 'mid-1' });
h = bn.html();
ok('a brain picks the cheapest card that holds it with its chat memory, and greys the small ones', /aria-checked="true" data-rpcard="NVIDIA RTX A6000"/.test(h) && /data-rpcard="NVIDIA RTX A5000"[^>]*disabled/.test(h) && /too small: it needs about 35 GB on one card/.test(h));
ok('a Llama brain says its name rule', /must have "Llama" at the start of its name/.test(h));
await bn.change({ dataset: { rp: 'brain', rpp: 'chat' }, value: 'other' });
h = bn.html();
ok('the chat tool asks for the repo, the chat memory, the idle minutes and the lesson set', /data-bench="chat-repo"/.test(h) && /data-bench="chat-ctx"/.test(h) && /data-bench="chat-idle"/.test(h) && /data-bench="chat-set"/.test(h) && /words don't change/.test(h));
bn.input({ dataset: { bench: 'chat-repo' }, value: 'Org/B-GGUF' });
await bn.click(btn({ benchfiles: '' }), () => {});
h = bn.html();
ok('List its files fills the file list and picks Q4_K_M', /B-Q8_0\.gguf \(9 GB\)/.test(h) && /value="B-Q4_K_M\.gguf" selected/.test(h));
await bn.click(btn({ benchrent: 'check' }), () => {});
ok('Check sends a chat job with the file, memory, idle minutes and set', lastTo('/api/lab/rent/check')[1].job.kind === 'chat' && lastTo('/api/lab/rent/check')[1].job.source.file === 'B-Q4_K_M.gguf' && lastTo('/api/lab/rent/check')[1].job.ctx === 32768 && lastTo('/api/lab/rent/check')[1].job.idle_min === 15);
ok('the chat estimate is time to ready and hours of chat for the cap', /ready in about 14 minutes, then \$0\.86 an hour: about 5\.5 hours of chat/.test(bn.html()));
rentJobs = [{ id: 'chat-1', running: true, job: { kind: 'chat', source: { file: 'B-Q4_K_M.gguf' }, idle_min: 15, cap_usd: 5 }, live: { chatReady: true, tps: 151.2, onCard: 'offloaded 49/49 layers to GPU', idleMin: 15, step: 'Ready to chat', cost: 0.4 } }];
await bn.loadRent(); h = bn.html();
ok('a ready chat shows the measured speed, the message box and End the chat', /Measured 151\.2 words a second/.test(h) && /data-bench="chat-typing"/.test(h) && /End the chat and delete the card/.test(h));
bn.input({ dataset: { bench: 'chat-typing' }, value: 'Hi' });
await bn.click(btn({ benchsend: '' }), () => {});
h = bn.html();
ok('Send streams the chat to that job and shows the answer with its words a second', streamed?.id === 'chat-1' && streamed.messages.at(-1).content === 'Hi' && /Hello there/.test(h) && /142\.5 words a second/.test(h));
await bn.click(btn({ benchmark: 'lesson', i: '1' }), () => {});
ok('👍 saves the question and that answer as a lesson', lastTo('/api/lab/rent/mark')[1].kind === 'lesson' && lastTo('/api/lab/rent/mark')[1].messages.length === 2 && /Saved as a lesson/.test(bn.html()));
{ const sse = ['data: {"choices":[{"delta":{"content":"Hel"}}]}\n', 'data: {"choices":[{"delta":{"content":"lo"}}]}\n\ndata: {"choices":[{"delta":{}}],"timings":{"predicted_per_second":188.04}}\n', 'data: [DONE]\n'];
  const enc = new TextEncoder(); let i = 0; const seen = [];
  const out = await chatStream({ id: 'x', messages: [] }, (t) => seen.push(t), { fetchFn: async () => ({ ok: true, body: { getReader: () => ({ read: async () => (i < sse.length ? { value: enc.encode(sse[i++]), done: false } : { done: true }) }) } }) });
  ok('the stream reader shows words as they come and takes the engine\'s own speed', out.text === 'Hello' && out.tps === 188 && seen.join('|') === 'Hel|Hello'); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
