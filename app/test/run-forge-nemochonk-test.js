// 22 Dec 2026: NemoChonk (Mistral 5 Nano) in the Forge (model-lab/forge README "Build 26"). The Python side is proved by
// model-lab/forge/pod/selftest_nemochonk.py on a tiny made-up NemoChonk (it needs torch, so it runs on the pod image, not here).
// This suite checks what Node can: the scripts go through family.py, the ones that can't take it say so, and Help explains it.
import fs from 'node:fs';
import { HELP } from '../public/help-content.js';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pod = (f) => read(`model-lab/forge/pod/${f}`);

const fam = pod('family.py'), lora = pod('lora.py'), heal = pod('heal.py'), nc = pod('nemochonk.py'), sh = pod('run.sh');
check('family.py knows it by params.json, before it looks for config.json', /def family\(path_or_cfg\):\n    if not isinstance\(path_or_cfg, dict\) and is_nemochonk\(path_or_cfg\): return NEMOCHONK/.test(fam));
check('it is loaded, taught and folded by nemochonk.py', /return nemochonk\.load\(path, dev/.test(fam) && /return nemochonk\.attach\(model/.test(lora) && /return nemochonk\.merge_all\(model\)/.test(lora));
for (const f of ['heal.py', 'teacher.py', 'count.py', 'countskills.py']) check(`${f} takes its tokenizer from family.py`, /FAM\.tokenizer\(a\.model\)/.test(pod(f)) && !/AutoTokenizer/.test(pod(f)));
check('the packed model is measured again and the surviving share reported', /report\["after_rounding"\] = score\(\)/.test(heal) && /report\["expert_change_kept"\] = kept/.test(heal));
check('it is saved in Mistral\'s layout, never over the source', /nemochonk\.save\(model, a\.save, a\.model\)/.test(heal) && /save to a new folder, not over the source/.test(nc));
const pin = nc.match(/^TRANSFORMERS_PIN = "([0-9a-f]{40})"$/m)?.[1];
check('the draft class is pinned to one commit, and run.sh reads that pin', !!pin && nc.includes(`transformers@${pin}`) && sh.includes("sed -n 's/^TRANSFORMERS_PIN"));
check('what it can\'t do yet is refused in plain words', /cutting its experts is not supported yet/.test(pod('prune.py')) && /NEMOCHONK: raise SystemExit/.test(pod('rebuild.py')) && ['grpo.py', 'fold.py', 'surgery.py', 'merge.py'].every((f) => /FAM\.family\([^)]*\) != FAM\.QWEN/.test(pod(f))));
const sup = JSON.parse(read('model-lab/forge/train-support.json')).families.nemochonk;
check('the Lab is told: LoRA yes, whole training no, and not yet tried for real', sup?.lora === true && sup.full === false && /as we have yet to test/.test(sup.note));
check('Hugging Face\'s draft and NVIDIA\'s idea are credited', /PR 52217 by vasqu, Apache-2\.0/.test(nc) && /Automodel PR 5221/.test(read('model-lab/forge/README.md')));
const faq = HELP.find((e) => e.id === 'faq-forge-nemochonk'), gl = HELP.find((e) => e.id === 'glossary');
check('an FAQ says what works, what is untested and where it runs', faq && /as we have yet to test/.test(faq.html) && /isn't built yet/.test(faq.html) && /Windows, Mac or Linux/.test(faq.html) && /phone/.test(faq.html));
check('the glossary explains NemoChonk', /<dt>NemoChonk \(Mistral 5 Nano\)<\/dt>/.test(gl.html));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
