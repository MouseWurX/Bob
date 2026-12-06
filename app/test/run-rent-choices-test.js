// Dec 6 2026: the one rent-a-brain picker (src/rent-choices.js, public/rent-pick.js). Fakes only: a made-up catalogue,
// a fake service list and fake keys. No network, no real settings file, nothing rented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rentBrains, fitCards, capsFor, serviceHas, forgetLists, rentChoicesRoute, GOOD_AT } from '../src/rent-choices.js';
import { teachWhy } from '../src/lab-agents.js';
import { newRentPick, rentPickHtml, rentPickEvent, brainWhy, needOf, fitCards as fitClient } from '../public/rent-pick.js';

let pass = 0, fail = 0;
const ok = (name, cond, more = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${more ? ` ${more}` : ''}`); } };
const sha = 'a'.repeat(40);
const catalog = {
  bigBrains: [
    { id: 'glm-5.3', name: 'GLM-5.3', by: 'Z.ai', published: '2026-08-25', license: 'MIT', hf: 'zai-org/GLM-5.3', rent: { card: '141', cards: 8 }, what: 'Long coding jobs.' },
    { id: 'kimi-k3', name: 'Kimi K3', published: '2026-07-27', license: 'Kimi licence', hf: 'moonshotai/Kimi-K3', rent: { answerOnly: true } },
    { id: 'gpt-oss-120b', name: 'GPT-OSS 120B', published: '2025-08-05', license: 'Apache 2.0', hf: 'openai/gpt-oss-120b', rent: { card: '80', cards: 1 } }],
  models: [
    { id: 'qwen4-35b', name: 'Qwen 4 35B', category: 'chat', published: '2026-12-03', vramGB: 24, license: 'Apache 2.0', files: [{ role: 'gguf', bytes: 22e9, url: `https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/${sha}/Qwen4-35B-A3B-UD-Q4_K_XL.gguf` }] },
    { id: 'wild', name: 'Wild', category: 'chat', naughty: true, vramGB: 8, files: [{ role: 'gguf', url: `https://huggingface.co/x/y/resolve/${sha}/w.gguf` }] },
    { id: 'tts', name: 'Voice', category: 'voice', vramGB: 2, files: [{ role: 'gguf', url: `https://huggingface.co/x/v/resolve/${sha}/v.gguf` }] }]
};

// ---- the list ----
const B = rentBrains(catalog);
ok('big brains and Bob\'s own running files are offered, newest first', B.map((b) => b.id).join() === 'qwen4-35b,glm-5.3,kimi-k3,gpt-oss-120b');
ok('naughty and non-chat brains are left out', !B.some((b) => b.id === 'wild' || b.id === 'tts'));
ok('a big brain needs its cards\' memory; a pay-per-answer-only one needs none', B.find((b) => b.id === 'glm-5.3').needGB === 1128 && B.find((b) => b.id === 'kimi-k3').answerOnly === true);
ok('a running file brings its repo and file name', B[0].ggufRepo === 'unsloth/Qwen4-35B-A3B-GGUF' && B[0].ggufFile === 'Qwen4-35B-A3B-UD-Q4_K_XL.gguf' && B[0].needGB === 27);
ok('the good-at lists name catalogue brains', GOOD_AT.code.includes('glm-5.3') && GOOD_AT.lookup.length > 2);

// ---- brains and cards, both ways ----
const f80 = fitCards(80);
ok('a brain offers the cards that hold it, cheapest first', f80[0].fits && f80.filter((c) => c.fits).every((c, i, a) => !i || a[i - 1].perHour <= c.perHour));
ok('several small cards can hold a big brain on one machine', f80.some((c) => c.card === '24' && c.cards === 4));
ok('on one card only (serverless), a small card says why not', fitCards(80, { maxCards: 1 }).find((c) => c.card === '48').why === 'too small: it needs about 80 GB on one card');
const cards = [{ id: '24', name: '24 GB card', perHour: 0.7 }, { id: '48', name: '48 GB card', perHour: 1.2 }, { id: '80', name: '80 GB card', perHour: 3.5 }];
const ch = { brains: B, cards, services: [{ id: 'runpod', name: 'RunPod', kind: 'machine', keyFound: true }, { id: 'openrouter', name: 'OpenRouter', kind: 'answer', keyFound: false, keyPage: 'https://openrouter.ai/keys', what: 'Pay per answer.' }], spend: [2, 5, 20, 50], goodAt: { code: ['glm-5.3'] } };
const st = newRentPick();
rentPickEvent(st, ch, { dataset: { rp: 'service' }, value: 'runpod' });
rentPickEvent(st, ch, { dataset: { rp: 'brain' }, value: 'gpt-oss-120b' });
ok('picking a brain picks the cheapest single card that holds it, never several by itself', st.card === '80' && st.cards === 1, JSON.stringify(st));
rentPickEvent(st, ch, { dataset: { rpcard: '48', rpcards: '2' } });
ok('several cards only when you press them, with the cost warning', st.card === '48' && st.cards === 2 && st.ownCard === true && /2 cards at once: about \$2\.40 an hour/.test(rentPickHtml(st, ch, {})));
const stg = newRentPick({ service: 'runpod' }); rentPickEvent(stg, ch, { dataset: { rp: 'brain' }, value: 'glm-5.3' });
ok('a brain that needs several cards picks none and says so', stg.card === '' && /needs several cards on one machine/.test(rentPickHtml(stg, ch, {})));
const st2 = newRentPick({ service: 'runpod', card: '24', ownCard: true });
ok('a picked card greys the brains too big for it (on a one-card job)', /too big for the 24 GB card/.test(brainWhy(st2, ch, B.find((b) => b.id === 'gpt-oss-120b'), { maxCards: 1 })));
ok('a pay-per-answer-only brain is greyed for a machine', /pay per answer only/.test(brainWhy(st2, ch, B.find((b) => b.id === 'kimi-k3'))));
const st4 = newRentPick(); rentPickEvent(st4, ch, { dataset: { rp: 'service' }, value: 'runpod' });
ok('picking a service picks no card, so no brain is greyed by one', st4.card === '' && !brainWhy(st4, ch, B.find((b) => b.id === 'gpt-oss-120b')));
rentPickEvent(st4, ch, { dataset: { rpcard: '24', rpcards: '1' } }); rentPickEvent(st4, ch, { dataset: { rpcard: '24', rpcards: '1' } });
ok('pressing the picked card again unpicks it', st4.card === '' && !st4.ownCard);
ok('a job that needn\'t fit the brain on the card greys nothing for size', !brainWhy(st2, ch, B.find((b) => b.id === 'glm-5.3'), { anyCard: true, maxCards: 1 }));
ok('pay per answer lists only brains such a service serves, not Bob\'s own files', !/Qwen 4 35B/.test(rentPickHtml(newRentPick({ service: 'openrouter' }), ch, {})) && /GLM-5\.3/.test(rentPickHtml(newRentPick({ service: 'openrouter' }), ch, {})));
const st3 = newRentPick({ service: 'openrouter', have: { 'glm-5.3': 'z-ai/glm-5.3' } });
ok('on a pay-per-answer service, brains it doesn\'t have are greyed', /not on OpenRouter/.test(brainWhy(st3, ch, B[0])) && !brainWhy(st3, ch, B[1]));
const h = rentPickHtml(st3, ch, { job: 'code' });
ok('the picker is drop-downs and buttons, good-at first, with a key link when there\'s none', /<select data-rp="service"/.test(h) && /<optgroup label="Good at code/.test(h) && /data-rpspend="20"/.test(h) && /openrouter\.ai\/keys/.test(h) && !/<input/.test(h));
ok('a chat counts its chat memory on the card', needOf(B[0], { ctx: 65536 }) === 28.4 && fitClient(28.4, [{ id: 'a', gb: 24, perHour: 1, name: 'A' }], { maxCards: 1 })[0].fits === false);

// ---- limits ----
const c1 = capsFor({ month: 10, job: 1, minutes: 0 }, { cap: 5, spent: 7, perHour: 3.5, machine: true });
ok('Start raises the month, job and timer limits to fit the cap', c1.caps.month === 12 && c1.caps.job === 5 && c1.caps.minutes === 96 && c1.said.length === 3);
const c2 = capsFor({ month: 100, job: 50, minutes: 600 }, { cap: 5, spent: 1, perHour: 1, machine: true });
ok('limits already high enough are never lowered or mentioned', c2.caps.month === 100 && c2.caps.minutes === 600 && !c2.said.length);

// ---- a service's own list ----
const seen = [];
const fakeFetch = async (url, o) => { seen.push([url, o.headers.authorization]); return { ok: true, json: async () => ({ data: [{ id: 'z-ai/glm-5.3' }, { id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen4-35b-a3b' }] }) }; };
forgetLists();
const have = await serviceHas('openrouter', B, 'or-test-key', { fetchImpl: fakeFetch });
ok('the service\'s list says which brains it has, by its own names', have['glm-5.3'] === 'z-ai/glm-5.3' && have['gpt-oss-120b'] === 'openai/gpt-oss-120b' && !have['kimi-k3']);
await serviceHas('openrouter', B, 'or-test-key', { fetchImpl: fakeFetch });
ok('the list is read once, then kept for a while', seen.length === 1 && seen[0][0] === 'https://openrouter.ai/api/v1/models');

// ---- who may teach (terms, Dec 6 2026) ----
ok('closed brains can\'t teach, wherever they\'re served', ['anthropic/claude-opus-5', 'google/gemini-4-neon', 'openai/gpt-5.5', 'x-ai/grok-5'].every((m) => teachWhy({ service: 'openrouter', model: m })) && teachWhy({ service: 'gemini', model: 'anything' }));
ok('open brains can, on any host: gpt-oss, Gemma, GLM, Qwen', ['openai/gpt-oss-120b', 'google/gemma-4-31b', 'z-ai/glm-5.3', 'Qwen/Qwen4-35B-A3B'].every((m) => !teachWhy({ service: 'together', model: m })));

// ---- the routes ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-rentpick-'));
const cfg = { settingsFile: path.join(tmp, 'settings.json'), rentals: { enabled: {}, caps: { month: 0, job: 0, minutes: 0 }, list: [] } };
const env = { RUNPOD_API_KEY: 'rp-test', OPENROUTER_API_KEY: 'or-test-key' };
const rentals = { env: () => env, fetch: fakeFetch, view: () => ({ services: [{ id: 'runpod', name: 'RunPod (a machine by the minute)', kind: 'machine', enabled: false, keyFound: true }], rentals: [], spent: 0 }) };
const lab = { cfg, shop: { catalog }, brain: { rentals, broadcast: () => {} } };
const call = async (p, b, { method = 'POST', isLocal = true, url = '' } = {}) => { let got; await rentChoicesRoute({ req: { method, url: url || p }, res: {}, p, isLocal, lab, body: async () => b, send: (_r, s, j) => { got = { s, j }; } }); return got; };
const v = await call('/api/lab/rent-choices', null, { method: 'GET' });
ok('the page gets brains, cards, services and spend buttons, never a key', v.j.brains.length === 4 && v.j.cards.length === 4 && v.j.spend.join() === '2,5,20,50' && !JSON.stringify(v.j).includes('rp-test'));
const on = await call('/api/lab/rent-choices/on', null, { method: 'GET', url: '/api/lab/rent-choices/on?service=openrouter' });
ok('asking which brains a service has answers by brain', on.j.have['glm-5.3'] === 'z-ai/glm-5.3');
ok('another device can\'t add a rented brain', (await call('/api/lab/rent-quick', { service: 'runpod', brain: 'qwen4-35b', card: '48' }, { isLocal: false })).s === 403);
ok('a card size the page didn\'t offer is refused', (await call('/api/lab/rent-quick', { service: 'runpod', brain: 'qwen4-35b', card: '12' })).s === 400);
const q1 = await call('/api/lab/rent-quick', { service: 'runpod', brain: 'qwen4-35b', card: '48' });
ok('Use this brain adds it to Settings with its file and card, and switches the service on', q1.s === 200 && /^rental:[a-z0-9]{8}$/.test(q1.j.agent) && cfg.rentals.list[0].model === 'unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-Q4_K_XL.gguf' && cfg.rentals.list[0].card === '48' && cfg.rentals.enabled.runpod === true, JSON.stringify(q1));
const q2 = await call('/api/lab/rent-quick', { service: 'runpod', brain: 'qwen4-35b', card: '48' });
ok('picking the same brain again reuses it', q2.j.agent === q1.j.agent && cfg.rentals.list.length === 1);
const q3 = await call('/api/lab/rent-quick', { service: 'openrouter', brain: 'glm-5.3' });
ok('pay per answer uses the service\'s own name for the brain', q3.s === 200 && cfg.rentals.list[1].model === 'z-ai/glm-5.3' && cfg.rentals.enabled.openrouter === true);
ok('a brain the service doesn\'t have says so', /doesn't have Kimi K3/.test((await call('/api/lab/rent-quick', { service: 'openrouter', brain: 'kimi-k3' })).j.error));
ok('a brain too big for a machine says to pay per answer', /too big for one rented machine/.test((await call('/api/lab/rent-quick', { service: 'runpod', brain: 'kimi-k3', card: '80' })).j.error));
delete env.RUNPOD_API_KEY;
ok('no key: it says where to get one', /No RunPod .* key yet/.test((await call('/api/lab/rent-quick', { service: 'runpod', brain: 'qwen4-35b', card: '48' })).j.error));
ok('nothing in the settings file holds a key', !/rp-test|or-test-key/.test(fs.readFileSync(cfg.settingsFile, 'utf8')));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
