// 29 Nov 2026: tied experts (model-lab/forge/pod/expert_tie.py + engine patch 0166), the size half of a looped brain.
// The Python needs llama.cpp's tools, so it was proved on a tiny Flash-Next in the cloud (engine/tests/expert-tie.py,
// 21 of 21); this suite checks what Node can: the loop map (ported from expert_tie.py and run here, with the engine's
// rules), the key and refusals the patch reads, the rules (no held-out text), the credit and Help.
import fs from 'node:fs';
import { HELP } from '../public/help-content.js';
import { LAB_WORDS } from '../public/lab-words.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const py = read('model-lab/forge/pod/expert_tie.py');
const patch = read('engine/patches/0166-expert-tie.patch');
const test = read('engine/tests/expert-tie.py');

// ---- the loop map, the same steps as tie_map() in expert_tie.py ----
function tieMap(nLayer, loop) {
  const [start, end, passes] = loop.split(':').map(Number);
  if (!(start >= 0 && start < end && end <= nLayer) || passes < 2 || (end - start) % passes) return null;
  const stored = (end - start) / passes;
  return Array.from({ length: nLayer }, (_, i) => (i < start || i >= end ? i : start + ((i - start) % stored)));
}
// the engine's check (load_hparams): each entry is itself or an earlier layer that keeps its own experts
const engineOk = (m) => m.every((s, i) => s >= 0 && s <= i && m[s] === s);
const fn = tieMap(48, '6:42:3');
check('Flash-Next 6:42:3 keeps 24 layers of experts (12 shared positions, 3 passes)', fn && new Set(fn).size === 24 && fn[6] === 6 && fn[18] === 6 && fn[30] === 6 && fn[41] === 17 && fn[42] === 42);
check('the engine takes that map', engineOk(fn));
check('the tiny test brain 2:8:3 ties layers 4-7 to 2-3', JSON.stringify(tieMap(8, '2:8:3')) === '[0,1,2,3,2,3,2,3]');
check('a loop that does not divide evenly is refused', tieMap(48, '6:41:3') === null);
check('the engine refuses a tie to a later layer', !engineOk([0, 1, 2, 3, 5, 3, 2, 3]));
check('the engine refuses a tie to a tied layer', !engineOk([0, 1, 2, 3, 2, 4, 2, 3]));
check('expert_tie.py has the same map rule', py.includes('start + (i - start) % stored') && py.includes('m[s] != s'));

// ---- what the patch reads and refuses ----
check('the key is <arch>.expert_tie', patch.includes('"%s.expert_tie"') && py.includes("f'{b.arch}.expert_tie'"));
check('the key is written as 32-bit numbers, as the engine reads it', py.includes('sub_type=GGUFValueType.INT32') && patch.includes('std::vector<int32_t> tie;'));
for (const msg of ['entries for %d layers', 'which is not an earlier layer with its own experts', 'is in the file, but its layer is tied', 'the brain has no experts']) {
  check(`the engine refuses with "${msg}"`, patch.includes(msg));
}
check('only routed experts are tied (the router stays per layer)', patch.includes('LLM_TENSOR_FFN_DOWN_EXPS') && !/tn\.tensor == LLM_TENSOR_FFN_GATE_INP\b/.test(patch));
check('files without the key take the old path', patch.includes('if (ml.get_arr(LLM_KV_EXPERT_TIE, tie, false))'));

// ---- rules and credit ----
check('probe text is never held-out jobs', /never held-out jobs/.test(py));
check('ideas credited (RRT, Tying the Loop)', py.includes('Relaxed Recursive Transformers') && py.includes('Tying the Loop'));
check('the cloud test covers the processor, the stand-in card, the MoE cache and q8_0', ['stand-in card', 'MoE cache', 'q8_0', 'shuffled'].every((w) => test.includes(w)));
check('untested claims say so', py.includes('unproven in our lab, as we have yet to test'));
check('a twin for plain llama.cpp', py.includes('--twin'));

// ---- Help ----
const faq = HELP.find((h) => h.id === 'faq-expert-tie');
check('FAQ in Bob\'s voice says what loads it and where', !!faq && /Lamplight 0166/.test(faq.html) && /Windows, Mac and Linux/.test(faq.html) && /phone engine/.test(faq.html));
check('FAQ says healing is unproven', !!faq && /unproven in our lab, as we have yet to test/.test(faq.html));
const gloss = HELP.map((h) => h.html || '').join('\n');
check('glossary has Tied experts', gloss.includes('<dt>Tied experts</dt>'));
check('Lab word for tied experts', typeof LAB_WORDS['tied experts'] === 'string');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
