// Dec 3 2026 (the owner): Our Models, an expandable section at the end of the Brain catalogue with the models MouseWurX
// made, one row per quant with its file size in MB. Made-up computer; nothing read from this one.
// Run: node test/run-our-models-test.js
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { catalogueHtml, oursHtml, isOurs, mb, OURS_LINES, FAMILIES } from '../public/catalogue.js';
import { badModel, checkList } from '../src/catalog-update.js';
import { publishPlan } from '../installer/publish-catalog.mjs';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const read = (rel) => fs.readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const catalog = JSON.parse(read('catalog.json'));
const models = catalog.models.map((m) => ({ ...m, status: { state: 'missing', canDownload: true } }));
const ours = models.filter(isOurs);
const ctx = { roles: { current: {}, options: { llm: [] } }, models, brains: {}, active: {}, vramGB: 16, ramGB: 32, freeGB: 500, packs: catalog.packs, platform: 'win32', now: Date.parse('2026-12-03T12:00:00Z') };

const LINES = { 'Bobert 101Bob': ['IQ2_XXS', 'IQ2_M', 'Q3_K_M'], 'Riker 89Bob': ['IQ2_XXS', 'IQ2_M', 'Q3_K_M', 'IQ4_XS', 'Q4_K_M'], 'Bill 77Bob': ['IQ2_M', 'Q3_K_M', 'IQ4_XS', 'Q4_K_M'], 'WickTrim 4B': ['HEAL-WICK-2'] };
check('every model and quant the owner listed is in, once', Object.entries(LINES).every(([line, qs]) => qs.every((q) => ours.filter((m) => m.ours.line === line && m.ours.quant === q).length === 1)) && ours.length === Object.values(LINES).flat().length, String(ours.length));
const want = { 'bobert-101bob-iq2-xxs': '56,746 MB', 'riker-89bob-q4-k-m': '95,011 MB', 'bill-77bob-q4-k-m': '86,964 MB', 'wicktrim-4b-heal-wick-2': '1,536 MB' };
check('sizes in MB add up every part of a quant (the owner\'s list)', Object.entries(want).every(([id, s]) => mb(models.find((m) => m.id === id)) === s), Object.keys(want).map((id) => mb(models.find((m) => m.id === id))).join(' '));
check('every file is pinned to an exact commit with size and sha256, parts named in order', ours.every((m) => !badModel(m) && m.files.every((f, i) => f.role === (i ? `gguf-part-${i + 1}` : 'gguf') && f.verify === true)));
check('a model in parts carries every part', models.find((m) => m.id === 'riker-89bob-q4-k-m').files.length === 3 && models.find((m) => m.id === 'wicktrim-4b-heal-wick-2').files.length === 1);
// Dec 24 2026 (the owner): the earlier 35Bob, 28Bob and 20Bob were deleted from Hugging Face, so nothing may link to them.
check('the deleted earlier Bobs are not in the list', !/35Bob-Bobert|28Bob-Riker|20Bob-Bill/.test(read('catalog.json')) && !OURS_LINES['Riker 28Bob']);
check('none is recommended: all untried and optional', ours.every((m) => m.trial === true && m.pick === 'optional' && !m.bobPick));
check('every group has its one-line description, and the family blurb names the section', Object.keys(LINES).every((l) => OURS_LINES[l]) && /Our Models/.test(FAMILIES.MouseWurX));
check('no emoji in the section text', !/\p{Extended_Pictographic}/u.test(oursHtml({ ...ctx, naughtyOn: true }) + Object.values(OURS_LINES).join(' ')));

const page = catalogueHtml(ctx);
const sec = page.slice(page.indexOf('id="catjob-ours"'));
check('the catalogue has an Our Models section, closed to start with, after the job lists', /<details class="cat-job our-models" id="catjob-ours" data-fam="ours:section"><summary><h3>Our Models/.test(page) && page.indexOf('id="catjob-ours"') > page.indexOf('id="catjob-brains"'));
check('one closed group per model, one row per quant with its size', (sec.match(/class="cat-fam ours-line"/g) || []).length === 3 && /<span class="kit-name">Q4_K_M<\/span><span class="muted">95,011 MB<\/span>/.test(sec));
check('opened groups stay open (remembered like the families)', /data-fam="ours:Riker 89Bob" open/.test(catalogueHtml({ ...ctx, famOpen: { 'ours:section': true, 'ours:Riker 89Bob': true } })) && /id="catjob-ours" data-fam="ours:section" open/.test(catalogueHtml({ ...ctx, famOpen: { 'ours:section': true } })));
check('they stay out of the job lists above', !ours.some((m) => page.slice(0, page.indexOf('id="catjob-ours"')).includes(`data-get="${m.id}"`)) && sec.includes('data-get="riker-89bob-q4-k-m"'));
check('the uncensored WickTrim build shows only with the naughty list on; otherwise one line says so', !sec.includes('HEAL-WICK-2') && /1 more is an uncensored model, listed here when the naughty list is on\./.test(sec));
const on = oursHtml({ ...ctx, naughtyOn: true });
check('with the list on it says Not available yet, with no Get, while its files are private', /HEAL-WICK-2<\/span><span class="muted">1,536 MB<\/span>.*Not available yet/s.test(on) && !on.includes('data-get="wicktrim-4b-heal-wick-2"') && !/Qwen3\.5-4B-heretic-WickTrim-GGUF" target/.test(on));
check('a model page link for the public ones', /href="https:\/\/huggingface\.co\/MouseWurX\/Riker-89Bob-A6B-Flash-Next-REAP70-GGUF"/.test(on));
check('the server refuses to download a model that is not available yet', /if \(typeof entry\.notYet === 'string' && entry\.notYet\) throw new Error/.test(read('src/models.js')));

const wick = models.find((m) => m.id === 'wicktrim-4b-heal-wick-2');
check('the WickTrim entry needs a newer Bob (older ones would offer a Get that fails), so an older Bob leaves just it out of the published list', wick.minBob === '1.5.257' && (() => { const r = checkList({ ...catalog, updated: '2099-01-01' }, { version: '1.5.256', shipped: catalog }); return r.ok && !r.list.models.some((m) => m.id === wick.id) && r.list.models.some((m) => m.id === 'bill-77bob-q4-k-m'); })());
check('the publish step takes the list with them in it', publishPlan(catalog, null).ok);
check('Help: a FAQ, a line in the catalogue help and a glossary entry', /Our Models/.test(HELP.find((e) => e.id === 'faq-our-models')?.html || '') && /<strong>Our Models<\/strong>/.test(HELP.find((e) => e.id === 'catalogue').html) && /<dt>Our Models<\/dt>/.test(HELP.find((e) => e.id === 'glossary').html));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
