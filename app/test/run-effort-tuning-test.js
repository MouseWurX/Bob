// 30 Nov 2026 (the owner: "do it elegantly"): Magnus and Maximus carry a small "being tuned" tag and their tips
// recommend Medius. They stay pickable and work as before. Fakes only: nothing here reads the real computer.
import fs from 'node:fs';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- the Effort button, with a fake page ----
const el = () => { const e = { hidden: true, textContent: '', dataset: {}, style: {}, attrs: {}, classes: new Set(), setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, addEventListener() {}, contains: () => false, focus() {} }; e.classList = { toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)) }; return e; };
const btns = ['low', 'medium', 'high', 'extreme'].map((v) => { const b = el(); b.dataset.effort = v; b.b = el(); b.small = el(); b.querySelector = (q) => (q === 'b' ? b.b : b.small); return b; });
const box = el(); box.querySelectorAll = () => btns;
const ids = { effort: box, effortBtn: el(), effortChoices: el(), effortNow: el(), effortHint: el(), effortArrow: el() };
ids.effortChoices.parentElement = el();
globalThis.document = { getElementById: (id) => ids[id], addEventListener() {}, body: { appendChild() {} } };
globalThis.addEventListener = () => {};
globalThis.sessionStorage = { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } };
globalThis.getComputedStyle = () => ({ overflowX: 'visible' });
const { createEffort, TUNING, TUNING_TAG, TUNING_HINT } = await import('../public/effort.js');
const effort = createEffort();
const [low, med, high, max] = btns;
check('Magnus and Maximus carry the small "being tuned" tag; Minimus and Medius don\'t', TUNING.join() === 'high,extreme' && high.classes.has('effort-tuning') && new RegExp(TUNING_TAG).test(max.small.textContent) && /^High/.test(high.small.textContent) && !low.classes.has('effort-tuning') && !new RegExp(TUNING_TAG).test(med.small.textContent));
check('their tips recommend Medius in one line, then say what the level does', /^High: Being tuned: Medius is recommended for now\. /.test(high.dataset.tip) && TUNING_HINT.split('.').filter((x) => x.trim()).length === 1 && !/Medius is recommended/.test(med.dataset.tip));
check('still pickable, and they work as before (nothing greyed, nothing remapped)', !high.disabled && !max.disabled && (effort.set('extreme'), effort.get() === 'extreme') && max.attrs['aria-checked'] === 'true' && /Medius is recommended/.test(ids.effortBtn.dataset.tip));
check('the Gaming lock still greys them as before', (effort.lock(true), high.disabled && max.disabled && effort.get() === 'low'));
check('the style: a dashed edge and the tag in italics, not greyed', /\[data-effort\]\.effort-tuning \{ border-style: dashed; \}/.test(read('public/style.css')) && !/effort-tuning \{[^}]*opacity/.test(read('public/style.css')));
check('the server is untouched: every level runs as asked', !/allowedEffort|bigEfforts/.test(read('src/brain-queue.js')) && !/bigEfforts/.test(read('src/moot.js')));
{
  const all = HELP.map((h) => `${h.title} ${h.html}`).join('\n');
  check('Help, a glossary entry and an FAQ', HELP.some((h) => h.id === 'faq-being-tuned') && /<dt>Being tuned \(Magnus, Maximus\)<\/dt>/.test(all) && /Magnus and Maximus are being tuned/.test(HELP.find((h) => h.id === 'effort')?.html || '') && /Nothing is switched off/.test(HELP.find((h) => h.id === 'faq-being-tuned')?.html || ''));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
