// 30 Nov 2026 (the owner: "disable magnus and maximus until we get it sorted ... do it elegantly"): Magnus and Maximus
// are greyed with a "being tuned" tag until "Magnus and Maximus" is switched on, and the server runs a job asked at
// either at Medius. Fakes only: nothing here reads the real computer.
import fs from 'node:fs';
import { allowedEffort, bigEffortsOn } from '../src/moot.js';
import { SETTING_KEYS } from '../src/config.js';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

check('off unless switched on: Magnus and Maximus run at Medius', !bigEffortsOn({}) && allowedEffort({}, 'high') === 'medium' && allowedEffort({}, 'extreme') === 'medium');
check('Minimus and Medius are untouched, and an unknown level is still Low', allowedEffort({}, 'low') === 'low' && allowedEffort({}, 'medium') === 'medium' && allowedEffort({}, 'bogus') === 'low');
check('switched on, every level works as before', allowedEffort({ bigEfforts: true }, 'high') === 'high' && allowedEffort({ bigEfforts: true }, 'extreme') === 'extreme');
check('the queue holds the line for every way in (button, preset, schedule, Discord)', /effort: allowedEffort\(this\.cfg, effort\)/.test(read('src/brain-queue.js')));
check('the Lab still tests every level', /bigEfforts: true/.test(read('model-lab/bob-kit.mjs')));
check('a saved setting with its switch', SETTING_KEYS.includes('bigEfforts') && /sswitch\('bigEfforts'/.test(read('public/cellar-pages.js')) && /typeof b\.bigEfforts === 'boolean'/.test(read('src/server.js')) && /bob-big-efforts/.test(read('public/cellar.js')));

// ---- the Effort button, with a fake page ----
const el = () => ({ hidden: true, textContent: '', dataset: {}, style: {}, attrs: {}, classes: new Set(), setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, classList: null, addEventListener() {}, contains: () => false, focus() {} });
const mk = () => { const e = el(); e.classList = { toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)) }; return e; };
const btns = ['low', 'medium', 'high', 'extreme'].map((v) => { const b = mk(); b.dataset.effort = v; b.b = mk(); b.small = mk(); b.querySelector = (q) => (q === 'b' ? b.b : b.small); return b; });
const box = mk(); box.querySelectorAll = () => btns; box.dataset = {};
const ids = { effort: box, effortBtn: mk(), effortChoices: mk(), effortNow: mk(), effortHint: mk(), effortArrow: mk() };
ids.effortChoices.parentElement = mk();
const listeners = {};
globalThis.document = { getElementById: (id) => ids[id], addEventListener() {}, body: { appendChild() {} } };
globalThis.addEventListener = (type, fn) => { listeners[type] = fn; };
globalThis.sessionStorage = { store: { 'bob-effort': 'extreme' }, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } };
globalThis.getComputedStyle = () => ({ overflowX: 'visible' });
const { createEffort, TUNING_TAG, TUNING_HINT } = await import('../public/effort.js');
const effort = createEffort();
const [, med, high, max] = btns;
check('greyed with a small "being tuned" tag, and a one-line tip that points to Medius and the switch', high.disabled && max.disabled && high.classes.has('effort-tuning') && new RegExp(TUNING_TAG).test(max.small.textContent) && /Medius does best/.test(high.dataset.tip) && /Settings, How Bob works/.test(TUNING_HINT));
check('a Maximus left saved from before shows and sends as Medius', effort.get() === 'medium' && med.attrs['aria-checked'] === 'true' && /Medius/.test(ids.effortNow.textContent));
effort.set('high');
check('they can\'t be picked while tuned; "thinking harder" asks at Medius', effort.get() === 'medium' && effort.top() === 'medium');
listeners['bob-big-efforts']({ detail: true });
check('switched on: the saved Maximus comes back, nothing greyed, the tag gone', effort.get() === 'extreme' && !high.disabled && !max.classes.has('effort-tuning') && !new RegExp(TUNING_TAG).test(max.small.textContent) && effort.top() === 'high');
check('the style: a dashed edge, the tag in italics', /\[data-effort\]\.effort-tuning \{ border-style: dashed;/.test(read('public/style.css')));
check('"Try again, thinking harder" follows the switch', /'hard' in b\.dataset \? effort\.top\(\)/.test(read('public/app.js')));
{
  const all = HELP.map((h) => `${h.title} ${h.html}`).join('\n');
  check('Help, a glossary entry and an FAQ', HELP.some((h) => h.id === 'faq-being-tuned') && /<dt>Being tuned \(Magnus, Maximus\)<\/dt>/.test(all) && /Magnus and Maximus are being tuned/.test(HELP.find((h) => h.id === 'effort')?.html || ''));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
