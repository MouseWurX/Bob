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

// Dec 25 2026 (the owner: "for our stuff only our recent wicktrims, not the 3.5 4b file"): only the four WickTrim models.
const LINES = {
  'Qwen 4 35B WickTrim': ['WICK-24GB-R-IQ2_M', 'WICK-25GB-R-Q2_K', 'WICK-3-R-IQ3_XXS', 'WICK-27GB-R-IQ3_S', 'WICK-29GB-R-Q3_K_M', 'WICK-4-R-IQ4_XS', 'WICK-4-R-Q4_K_M', 'WICK-5-R-Q5_K_M'],
  'Cascade 3 30B WickTrim': ['WICK-14GB-R-MXFP4', 'WICK-15GB-R-MXFP4', 'WICK-16GB-R-MXFP4', 'WICK-17GB-R-MXFP4', 'WICK-18GB-R-MXFP4', 'WICK-19GB-R-IQ4_NL', 'WICK-23GB-R-Q5_0'],
  'Muse Glimmer 1.5 30B WickTrim': ['WICK-10.7GB-IQ2_XXS', 'WICK-11.5GB-IQ3_XXS', 'WICK-14.1GB-R-Q3_K_M', 'WICK-4-R-IQ4_XS', 'WICK-4-R-Q4_K_M', 'WICK-5-R-Q5_K_M'],
  'NemoChonk 95B WickTrim': ['WICK-27GB-R-IQ2_XXS', 'WICK-2-R-IQ2_XXS', 'WICK-34GB-R-IQ2_M', 'WICK-40GB-R-IQ3_XXS', 'WICK-46GB-R-IQ3_M'],
};
check('every model and quant the owner listed is in, once', Object.entries(LINES).every(([line, qs]) => qs.every((q) => ours.filter((m) => m.ours.line === line && m.ours.quant === q).length === 1)) && ours.length === Object.values(LINES).flat().length, String(ours.length));
const want = { 'qwen4-35b-wicktrim-3-r-iq3-xxs': '26,092 MB', 'cascade-3-30b-wicktrim-14gb-r-mxfp4': '14,308 MB', 'muse-glimmer-1.5-30b-wicktrim-10-7gb-iq2-xxs': '10,674 MB', 'nemochonk-95b-wicktrim-46gb-r-iq3-m': '45,921 MB' };
check('sizes in MB add up every part of a quant (the owner\'s list)', Object.entries(want).every(([id, s]) => mb(models.find((m) => m.id === id)) === s), Object.keys(want).map((id) => mb(models.find((m) => m.id === id))).join(' '));
check('every file is pinned to an exact commit with size and sha256, parts named in order', ours.every((m) => !badModel(m) && m.files.every((f, i) => f.role === (i ? `gguf-part-${i + 1}` : 'gguf') && f.verify === true)));
check('each quant is one whole file', ours.every((m) => m.files.length === 1));
// Dec 24 2026 (the owner): the earlier 35Bob, 28Bob and 20Bob were deleted from Hugging Face, so nothing may link to them.
check('the deleted earlier Bobs are not in the list', !/35Bob-Bobert|28Bob-Riker|20Bob-Bill/.test(read('catalog.json')) && !OURS_LINES['Riker 28Bob']);
check('none is recommended: all untried and optional', ours.every((m) => m.trial === true && m.pick === 'optional' && !m.bobPick));
check('every group has its one-line description, and the family blurb names the section', Object.keys(LINES).every((l) => OURS_LINES[l]) && /Our Models/.test(FAMILIES.MouseWurX));
check('no emoji in the section text', !/\p{Extended_Pictographic}/u.test(oursHtml({ ...ctx, naughtyOn: true }) + Object.values(OURS_LINES).join(' ')));

const page = catalogueHtml(ctx);
const sec = page.slice(page.indexOf('id="catjob-ours"'));
check('the catalogue has an Our Models section, closed to start with, after the job lists', /<details class="cat-job our-models" id="catjob-ours" data-fam="ours:section"><summary><h3>Our Models/.test(page) && page.indexOf('id="catjob-ours"') > page.indexOf('id="catjob-brains"'));
check('one closed group per model, one row per quant with its size', (sec.match(/class="cat-fam ours-line"/g) || []).length === 4 && /<span class="kit-name">WICK-3-R-IQ3_XXS<\/span><span class="muted">26,092 MB<\/span>/.test(sec));
check('opened groups stay open (remembered like the families)', /data-fam="ours:Qwen 4 35B WickTrim" open/.test(catalogueHtml({ ...ctx, famOpen: { 'ours:section': true, 'ours:Qwen 4 35B WickTrim': true } })) && /id="catjob-ours" data-fam="ours:section" open/.test(catalogueHtml({ ...ctx, famOpen: { 'ours:section': true } })));
check('they stay out of the job lists above', !ours.some((m) => page.slice(0, page.indexOf('id="catjob-ours"')).includes(`data-get="${m.id}"`)) && sec.includes('data-get="qwen4-35b-wicktrim-3-r-iq3-xxs"'));
// Dec 25 2026 (the owner): the old Flash-Next cuts and the Qwen3.5 4B WickTrim (the old trellis kind) are out.
check('the old ones are gone: no Flash-Next cuts, no 4B WickTrim', !/Bobert-101Bob|Riker-89Bob|Bill-77Bob|Qwen3\.5-4B-heretic-WickTrim/.test(read('catalog.json')) && !ours.some((m) => m.naughty || m.notYet) && !/uncensored model/.test(sec));
check('every quant has its Get, and each model a model page link', ours.every((m) => sec.includes(`data-get="${m.id}"`)) && ['Qwen4-35B-A3B', 'Nemotron-Labs-Cascade-3-30B-A3B', 'Muse-Glimmer-1.5-30B', 'NemoChonk-Nano-95B-A7B-Preview'].every((r) => sec.includes(`href="https://huggingface.co/MouseWurX/${r}-WickTrim-GGUF"`)));
check('the server refuses to download a model that is not available yet', /if \(typeof entry\.notYet === 'string' && entry\.notYet\) throw new Error/.test(read('src/models.js')));

check('they need this Bob (older ones have no Our Models section and may not load them), so an older Bob leaves them out of the published list', ours.every((m) => m.minBob === '1.5.257') && (() => { const r = checkList({ ...catalog, updated: '2099-01-01' }, { version: '1.5.256', shipped: catalog }); return r.ok && !r.list.models.some(isOurs) && r.list.models.some((m) => m.id === 'qwen4-35b-a3b'); })());
check('the publish step takes the list with them in it', publishPlan(catalog, null).ok);
check('Help: a FAQ, a line in the catalogue help and a glossary entry', /Our Models/.test(HELP.find((e) => e.id === 'faq-our-models')?.html || '') && /<strong>Our Models<\/strong>/.test(HELP.find((e) => e.id === 'catalogue').html) && /<dt>Our Models<\/dt>/.test(HELP.find((e) => e.id === 'glossary').html) && /<dt>WickTrim<\/dt>/.test(HELP.find((e) => e.id === 'glossary').html));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
