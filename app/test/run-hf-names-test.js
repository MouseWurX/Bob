// GGUF names on Hugging Face (owner, 20 Dec 2026): every GGUF we upload carries a standard quant type in its name
// (Q4_K_M, IQ2_XXS, Q8_0, MXFP4 ...) with our own tags beside it, or the repo page says "We're not able to determine the
// quantization variants". kit-common/hf_names.py holds the rule; safety.sh's kc_hf_name_ok, the kit check, the quants
// pod and the Forge publish step all use it. Reads text, and runs the Python self-test only where Python is installed.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const ml = path.join(here, '..', 'model-lab');
const read = (...f) => fs.readFileSync(path.join(ml, ...f), 'utf8').replace(/\r\n/g, '\n');

for (const kc of [['kit-common'], ['forge', 'kit-common']]) {
  const where = kc.join('/');
  check(`${where} has hf_names.py`, fs.existsSync(path.join(ml, ...kc, 'hf_names.py')));
  check(`${where}/safety.sh has kc_hf_name_ok`, /^kc_hf_name_ok\(\) \{/m.test(read(...kc, 'safety.sh')));
  check(`${where}/safety_check.py refuses an upload with no name check`, /without kc_hf_name_ok/.test(read(...kc, 'safety_check.py')));
}
check('the two copies of hf_names.py match', read('kit-common', 'hf_names.py') === read('forge', 'kit-common', 'hf_names.py'));
const pod = read('forge', 'jobs', 'quants-pod.sh');
check('the quants pod checks the names before any work and before each upload', /kc_hf_name_ok \$\(for q in \$LEVELS/.test(pod) && /kc_hf_name_ok "\$f"/.test(pod));
check('the PC sends hf_names.py with the pod kit', /'kit-common\/hf_names\.py': read\('kit-common', 'hf_names\.py'\)/.test(read('forge', 'rent-job.mjs')));
check('the Forge publish step checks the names', /hf_names\.py" check/.test(read('forge', 'pod', 'run.sh')));

const py = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
if (py) {
  const r = spawnSync(py, [path.join(ml, 'kit-common', 'hf_names.py'), 'self-test'], { encoding: 'utf8' });
  check('hf_names.py self-test passes', r.status === 0 && /self-test ok/.test(r.stdout));
  const c = spawnSync(py, [path.join(ml, 'kit-common', 'hf_names.py'), 'check', 'WICK-2.gguf', 'x-IQ2_XXS.gguf'], { encoding: 'utf8' });
  check('a name with only our own tag is refused, a standard one passes', c.status === 1 && /WICK-2\.gguf/.test(c.stdout) && !/IQ2_XXS\.gguf/.test(c.stdout));
} else console.log('SKIP the Python self-test (no Python on this computer)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
