// Dec 6 2026: the Lab's Workbench (public/lab-bench.js), the one-page Lab as simple as Paint. A fake api answers every
// call: no server, no network, no real brain. Checks that each tool shows the right settings, greys out with a reason
// where it can't work on the brain in the middle, and sends the job the server expects.
import { createBench, TOOLS } from '../public/lab-bench.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const view = { runs: [], brains: [
  { id: 'q', name: 'Plain', facts: { arch: 'qwen3', layers: 36, sizeGB: 16, fullSize: true, fileType: 'BF16', experts: 0, sight: false } },
  { id: 'v', name: 'Seer', facts: { arch: 'gemma3', layers: 30, sizeGB: 5, fileType: 'Q4_K_M', experts: 0, sight: true } }] };
const calls = [];
let allowed = false;
const api = async (u, d) => {
  calls.push([u, d]);
  if (u === '/api/lab/rent') return { allowed, hasRunpod: true, hasHf: true, jobs: [] };
  if (u === '/api/lab/rent/check') return { ok: true, problems: [], steps: [{ ok: true, what: 'The upload works' }], est: { hours: 0.6, usd: 0.52 }, price: 0.86 };
  if (u === '/api/lab/senses/match') return { here: [{ id: 'h1', name: 'Seer reader' }], catalog: [{ id: 'cat-1', name: 'Other reader', sizeGB: 0.8 }] };
  if (u === '/api/lab/senses') return { brains: [{ id: 'v', noEyes: false }] };
  if (u === '/api/lab/senses/noeyes') return { noEyes: d.on };
  return { problems: [], notes: [], steps: [] };
};
const opened = [];
const bn = createBench({ api, view: () => view, reload: async () => {}, openPage: (...a) => opened.push(a) });
const btn = (ds) => ({ dataset: ds, getAttribute: () => null, title: '' });
const last = () => calls.at(-1);

let h = bn.html();
ok('ten tools down the left, nothing running', TOOLS.length === 10 && (h.match(/data-benchtool=/g) || []).length === 10 && /Nothing running/.test(h));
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
bn.input({ dataset: { bench: 'rj-source' }, value: 'Org/Brain-8B' });
bn.input({ dataset: { bench: 'rj-upload' }, value: 'Me/Brain-8B-GGUF' });
bn.input({ dataset: { bench: 'rj-cap' }, value: '10' });
await bn.click(btn({ benchrent: 'check' }), () => {});
ok('Check everything sends the job with source, upload, sizes, card and cap', last()[0] === '/api/lab/rent/check' && last()[1].job.source.repo === 'Org/Brain-8B' && last()[1].job.upload.repo === 'Me/Brain-8B-GGUF' && last()[1].job.cap_usd === 10 && last()[1].job.name === 'Brain-8B' && last()[1].job.levels.length === 2);
h = bn.html();
ok('the estimate shows in minutes and dollars', /about 36 minutes, about \$0\.52/.test(h));
ok('Rent stays off while renting is not allowed', /data-benchrent="go" disabled/.test(h));
allowed = true; await bn.loadRent(); h = bn.html();
ok('once allowed and checked, Rent and run names the cap', /data-benchrent="go" >Rent and run \(stops at \$10\)/.test(h));
bn.input({ dataset: { bench: 'rj-cap' }, value: '12' });
ok('changing anything asks for a new check', /data-benchrent="go" disabled/.test(bn.html()));
await bn.click(btn({ benchtool: 'cut' }), () => {});
ok('Cut experts opens Make a brain on the cut job with this brain', JSON.stringify(opened.at(-1)) === JSON.stringify(['make', 'cut', 'q']));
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
