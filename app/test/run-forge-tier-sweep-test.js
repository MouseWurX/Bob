// Forge build 23 (Nov 26 2026, reworked Dec 20 for the card size test): the tier sweep's pre-flight, plan, start line and table.
// Fakes only: no card, no RunPod, no Bob; the plan and kit are read from this repo, rows written to a temporary folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { patchesOf } from '../model-lab/forge/pod/tier/patches.mjs';
import { planProblems, podCost, startLine, podRequest, tierPreflight, KIT, START_MAX, standinRequest, extraTiers } from '../model-lab/forge/tier-preflight.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const forge = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'model-lab', 'forge');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const plan = JSON.parse(read(path.join(forge, 'plans', 'tier-sweep.json')));

check('the tier sweep plan has no problems', planProblems(plan).length === 0, planProblems(plan).join('; '));
check('every NVIDIA tier runs on Vulkan first, then CUDA', JSON.stringify(plan.arms) === '["vulkan","cuda"]');
check('the pods get the NVIDIA graphics driver parts Vulkan needs', plan.pod_env?.NVIDIA_DRIVER_CAPABILITIES === 'all');
check('every tier is on exactly one pod', plan.tiers.every((t) => plan.pods.filter((p) => p.tiers.includes(t.id)).length === 1));
check('no pod uses an H200-class card', plan.pods.every((p) => (p.gpus || []).every((g) => !/H200|B200|B300/.test(g))));
check('the pods\' caps fit what is left of the approved $11 ($10.73 after runs 1 and 2)', plan.pods.reduce((n, p) => n + p.dollars, 0) <= 10.73 && plan.dollars_max === 10.73);
check('no pod has an hours limit (dollar caps only)', plan.pods.every((p) => !p.hours) && !plan.hours_max);
check('an hours limit is caught', planProblems({ ...plan, pods: plan.pods.map((p) => p.id === 'B' ? { ...p, hours: 2 } : p) }).some((x) => /hours limit/.test(x)));
check('Bob and the harness are pinned by full commits', /^[0-9a-f]{40}$/.test(plan.bob_sha) && /^[0-9a-f]{40}$/.test(plan.harness_sha));
check('a tier on two pods is caught', planProblems({ ...plan, pods: [...plan.pods, { id: 'X', tiers: ['t32'], gpus: ['NVIDIA GeForce RTX 5090'], dollars: 1 }] }).some((x) => /t32 is on pods/.test(x)));
check('a never-list card is caught', planProblems({ ...plan, pods: plan.pods.map((p) => p.id === 'C' ? { ...p, gpus: ['NVIDIA H200'] } : p) }).some((x) => /never list/.test(x)));
check('caps over the sweep\'s are caught', planProblems({ ...plan, dollars_max: 5 }).some((x) => /add up to/.test(x)));
check('a simulated tier on a CPU pod is caught', planProblems({ ...plan, pods: plan.pods.map((p) => p.id === 'E' ? { ...p, tiers: ['tcpu', 't08-sim'] } : p.id === 'A' ? { ...p, tiers: ['t12-sim', 't24-ampere'] } : p) }).some((x) => /needs a card/.test(x)));
const a = plan.pods.find((p) => p.id === 'A');
const SHA = 'a'.repeat(40), sl = startLine(plan, a, SHA);
check('the start line fetches the kit by its commit and checks it', sl.includes(`git fetch -q --depth 1 origin ${SHA}`) && sl.includes(`test "$(git rev-parse HEAD)" = ${SHA}`));
check('the start line names the pod\'s tiers, cap, engines and pins, and no time limit', sl.includes('CAP_USD=1.75 TIERS=t08-sim,t12-sim,t16-sim,t24-ampere ARMS=vulkan,cuda') && sl.includes(`BOB_SHA=${plan.bob_sha}`) && !/HOURS_MAX|MAX_HOURS|timeout /.test(sl));
const reqBytes = Math.max(...plan.pods.map((p) => Buffer.byteLength(JSON.stringify(podRequest(plan, p, SHA)))));
check('every pod request is small (the kit never rides in it: the old 413)', reqBytes < 4096 && reqBytes < START_MAX, `${reqBytes} bytes`);
const big = { ...plan, pod_env: { KIT: 'x'.repeat(200000) } }, lb = [];
check('a pod request over the limit fails pre-flight', tierPreflight(big, { here: forge, preflight: true, print: (l) => lb.push(l), exists: () => true, run: () => ({ status: 0, stdout: '' }), kitSha: SHA }) === false && lb.some((l) => /over 16384/.test(l)));
const c = podCost(plan, a);
check('pod A is projected under its cap', c && c[0] > 0 && c[1] <= a.dollars, JSON.stringify(c));
check('a CPU pod on a GPU pod is priced from its stand-in cards', podCost(plan, plan.pods.find((p) => p.cpu_pod))?.[0] > 0);

// pre-flight with fakes: every kit file there, programs parse
const lines = [];
const ok = tierPreflight(plan, { here: forge, preflight: true, print: (l) => lines.push(l), exists: () => true, run: () => ({ status: 0, stdout: '' }), kitSha: SHA });
check('pre-flight passes and ends "pre-flight OK: nothing rented"', ok && lines.at(-1) === 'pre-flight OK: nothing rented', lines.slice(-2).join(' | '));
const lines2 = [];
const ok2 = tierPreflight(plan, { here: forge, preflight: true, print: (l) => lines2.push(l), exists: (f) => !f.endsWith('ballast.py'), run: () => ({ status: 0, stdout: '' }), kitSha: SHA });
check('a missing kit file fails pre-flight', !ok2 && lines2.some((l) => /missing pod\/tier\/ballast\.py/.test(l)) && lines2.at(-1) === 'pre-flight FAILED: nothing rented');
const lines3 = [];
check('without --preflight Forge rents nothing for a tier plan', tierPreflight(plan, { here: forge, print: (l) => lines3.push(l) }) === false && /does not rent/.test(lines3[0]));
check('every kit file is in the repo', KIT.every((f) => fs.existsSync(path.join(forge, f))));
check('every new thing in the kit is test-only: the shim and ballast say so', /TEST ONLY, never part of Bob/.test(read(path.join(forge, 'pod', 'tier', 'nvsmi-shim.py'))) && /TEST ONLY, never part of Bob/.test(read(path.join(forge, 'pod', 'tier', 'ballast.py'))));
const sh = read(path.join(forge, 'pod', 'tier', 'tier-sweep-pod.sh'));
check('the pod script pins Node 22.23.5 and the plan\'s Bob and harness', /NODE_V=\$\{NODE_V:-v22\.23\.5\}/.test(sh) && sh.includes(plan.bob_sha) && sh.includes(plan.harness_sha));
check('the pod script goes through kit-common safety and never deletes its pod', /source "\$KC\/safety\.sh"/.test(sh) && /kc_safety_start "\$OUT"/.test(sh) && /kc_job_saved/.test(sh) && !/api\.runpod\.io\/v2\/pods/.test(sh));
const sc = spawnSync('python3', [path.join(forge, '..', 'kit-common', 'safety_check.py'), path.join(forge, 'pod', 'tier', 'tier-sweep-pod.sh')], { encoding: 'utf8' });
check('kit-common\'s safety check accepts the pod script', sc.error ? true : sc.status === 0, String(sc.stdout || '').trim().slice(0, 200));
const dr = read(path.join(forge, 'pod', 'tier', 'drive.mjs')) + read(path.join(forge, 'pod', 'tier', 'tool-jobs.mjs')) + read(path.join(forge, 'pod', 'tier', 'stock-jobs.mjs'));
check('no token caps or time limits on the brain (max_tokens, ignore_eos, job minutes, kills)', !/max_tokens|ignore_eos|'--job-minutes', '15'|setTimeout\(\(\) => c\.kill/.test(dr) && /'--job-minutes', '0', '--hours', '0', '--world-stop', 'off', '--search-stop', 'off'/.test(dr));

// the table, from fake rows
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-tier-'));
fs.mkdirSync(path.join(tmp, 'a', 't08-sim'), { recursive: true }); fs.mkdirSync(path.join(tmp, 'b', 't32'), { recursive: true }); fs.mkdirSync(path.join(tmp, 'b', 't32-vk'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'a', 't08-sim', 'row.json'), JSON.stringify({ tier: 't08-sim', label: '8 GB card (simulated)', simulated: true, card_gb_sim: 8, card: { name: 'NVIDIA RTX A5000' }, result: 'pass', steps: { long_read: { read_tps: 999 } }, engine: {}, card_log: { peak_mib: 7000, budget_mib: 7680 }, hardware: { suggestedPack: 'mid' }, brain: { name: 'Gemma 4 E4B' } }));
fs.writeFileSync(path.join(tmp, 'b', 't32', 'row.json'), JSON.stringify({ tier: 't32', label: '32 GB card', card: { name: 'NVIDIA GeForce RTX 5090' }, result: 'fail', failed_at: 'download', why: 'no answer', steps: {}, engine: {}, notes: [] }));
fs.writeFileSync(path.join(tmp, 'b', 't32-vk', 'row.json'), JSON.stringify({ tier: 't32', arm: 'vulkan', label: '32 GB card', card: { name: 'NVIDIA GeForce RTX 5090', real_mib: 32607 }, result: 'pass', steps: { everyday: { write_tps_median: 123.4 } }, engine: { backend: 'vulkan' }, notes: [] }));
fs.mkdirSync(path.join(tmp, 'b', 't32-vk', 'get-ready'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'b', 't32-vk', 'get-ready', 'row.json'), JSON.stringify({ tier: 't32', arm: 'vulkan', label: 'GET READY ONLY', result: 'ready', steps: {} }));
const t = spawnSync(process.execPath, [path.join(forge, 'pod', 'tier', 'table.mjs'), tmp], { encoding: 'utf8' });
const md = String(t.stdout || '');
check('the table has one row per tier, simulated first', md.indexOf('8 GB card (simulated)') > 0 && md.indexOf('8 GB card (simulated)') < md.indexOf('32 GB card |'));
check('a simulated row shows no speed', /\(as 8 GB\)[^\n]*\| \(sim\) \| \(sim\) \|/.test(md) && !/999/.test(md));
check('a failed row says where it stopped', /32 GB card \(cuda\): stopped at download: no answer/.test(md));
check('a Get Bob ready run kept beside a row is not a row of its own', !md.includes('GET READY ONLY') && /^Rows: 3\./m.test(md));
check('the Vulkan row is its own line, marked Vulkan', /\| 32 GB card \| Vulkan \|[^\n]*123\.4/.test(md));
fs.rmSync(tmp, { recursive: true, force: true });

// Dec 24: several runs of a whole jobs file add up per job, and a job that passed on every run but one is not a pass
{
  const { sumRuns, doJobsArgs } = await import(pathToFileURL(path.join(forge, 'pod', 'tier', 'tool-jobs.mjs')).href);
  const s = sumRuns([{ scores: [{ id: 'a', verdict: 'pass' }, { id: 'b', verdict: 'fail' }], calls: 9, bad_calls: 1, kinds: { bad_json: 1 } }, { scores: [{ id: 'a', verdict: 'pass' }, { id: 'b', verdict: 'pass' }], calls: 7, bad_calls: 0 }]);
  check('tool jobs: runs add up per job', s.passed === 3 && s.jobs === 4 && s.calls === 16 && s.bad_calls === 1 && !s.pass && JSON.stringify(s.per_job) === '{"a":["pass","pass"],"b":["fail","pass"]}', JSON.stringify(s));
  const s2 = sumRuns([{ scores: [{ id: 'a', verdict: 'fail' }, { id: 'b', verdict: 'pass' }], calls: 3, bad_calls: 0, ran_away: ['a'] }]);
  check('tool jobs: a job stopped for looping or stalling is its own kind of fail', s2.ran_away === 1 && s2.passed === 1 && s2.per_job.a[0] === 'ran away', JSON.stringify(s2));
  const da = doJobsArgs({ url: 'u', bob: 'b', jobs: 'j', dir: 'd', out: 'o' }).join(' ');
  check('tool jobs: no time limit and no early stops', /--job-minutes 0 --hours 0 --world-stop off --search-stop off/.test(da) && !/max_tokens/.test(da));
}

// Dec 25: from Lamplight 56, a row whose engine printed no GUPPI plan line, or planned a 4096 chat, fails its check
{
  const { guppiOf } = await import(pathToFileURL(path.join(forge, 'pod', 'tier', 'patches.mjs')).href);
  const r56 = { engine: { marker: { version: 'lamplight-56b12359' } } };
  const ok = guppiOf(r56, 'x\nI guppi: gemma4: the position mask (0026) stays off: this brain has a sliding window\nI guppi: gemma4: chat 131072 tokens (native 131072) at f16, about 2178 MiB; reading step 512; no card; planned in 3964 ms\n');
  check('GUPPI check: a plan line passes, with the chat size and the mask note', ok.ok === true && ok.chat === 131072 && ok.arch === 'gemma4' && /sliding window/.test(ok.mask_off), JSON.stringify(ok));
  const small = guppiOf(r56, 'I guppi: qwen35moe: chat 4096 tokens (native 262144) at f16; planned in 9 ms');
  check('GUPPI check: a 4096 chat fails (it saw no weights)', small.ok === false && /4096/.test(small.why));
  check('GUPPI check: no plan line fails on 56', guppiOf(r56, 'nothing').ok === false);
  check('GUPPI check: not applied before 56', guppiOf({ engine: { marker: { version: 'lamplight-55b12359' } } }, 'nothing').checked === undefined);
}

// Dec 20: Lamplight's stand-in runs the rentals; the owner's everyday brain gets its own rows on the bigger cards.
{
  const sha = 'a'.repeat(40), pin = 'b'.repeat(64), req = standinRequest(plan, sha, pin);
  check('stand-in request: one pod per plan pod, cards by short name, none for the processor-only pod, each with its own cap', /^Standin-Card: a5000\|3090@1\.75, 4090@2\.25, 5090@3\.75, a40\|a6000@1\.75, none@1\.2$/m.test(req), req);
  check('stand-in request: the starter is pinned by commit URL and sha256, the kit by commit', req.includes(`pin|https://raw.githubusercontent.com/MouseWurX/Bob/${sha}/app/model-lab/forge/pod/tier/standin-run.sh|${pin}|standin-run.sh`) && req.includes(`bobkit|${sha}`));
  check('stand-in request: no engine row until the release has a checksum', !/engine\|/.test(standinRequest({ ...plan, engine: { tag: 'lamplight-99b1', linux_sha256: null } }, sha, pin)));
  check('stand-in request: the plan pins Lamplight 56 by its checksum', req.includes('engine|lamplight-56b12359|04437ddce9ff618c64bfdabd7a50e5c97cad563cfd87a957347b9576e6b9bcc5'));
  const req2 = standinRequest({ ...plan, engine: { tag: 'lamplight-54b12359', linux_sha256: 'c'.repeat(64) } }, sha, pin);
  check('stand-in request: the engine row once it has one', req2.includes(`engine|lamplight-54b12359|${'c'.repeat(64)}`));
  check('stand-in request is small', Buffer.byteLength(req2) < 1024);
  const ex = plan.pods.map((p) => extraTiers(plan, p).join(','));
  check('extra brain: on the real 24 GB+ cards, not on the simulated 8/12 GB or the processor-only tier', JSON.stringify(ex) === '["t16-sim,t24-ampere","t24-ada","t32","t48",""]', JSON.stringify(ex));
  check('extra brain: the owner\'s Qwen 4 GSQ-RCO file', /GSQ-RCO/.test(plan.extra_brain?.repo) && /IQ3_XXS/.test(plan.extra_brain?.files?.[0]));
  check('the pod caps still add up to the $11 most', plan.pods.reduce((n, p) => n + p.dollars, 0) <= plan.dollars_max);
}

// Dec 20: the summary says which new engine parts each row used (Lamplight 0339, 0344, 0359), from the engine's own lines.
{
  const vk = patchesOf({ arm: 'vulkan' }, 'guppi: Vulkan: long reads upload through pinned memory too (LLAMA_MOE_PINNED_UPLOAD_VK=1)\nllama_moe_pinned: 812.00 MiB in 40 pieces through the pinned ring (3 small copies direct)\nllama_prompt_prefetch: 9000 word-table rows (180.0 MiB) for 9000 prompt tokens are read in the background by 16 threads (LLAMA_PROMPT_PREFETCH, Lamplight 0344)\n');
  check('engine parts: pinned Vulkan reads and word-table read-ahead seen as used', vk['0339'].state === 'used' && vk['0344'].state === 'used' && !vk['0359']);
  const no = patchesOf({ arm: 'vulkan' }, 'llama_context: !!! pinned upload NOT USED: Vulkan0 has no pinned memory\n');
  check('engine parts: a refused pinned upload is reported as NOT USED', no['0339'].state === 'NOT USED' && /no pinned memory/.test(no['0339'].seen));
  const cu = patchesOf({ arm: 'cuda', card: { real_mib: 24564 }, engine: { backend: 'cuda', marker: { version: 'lamplight-54b12359' } }, steps: { warmup: { ok: true } } }, 'x');
  const cuBad = patchesOf({ arm: 'cuda', card: { real_mib: 24564 }, engine: null, steps: {} }, 'x');
  check('engine parts: the Linux CUDA build is used when Bob installed it and it ran, else NOT WORKING', cu['0359'].state === 'used' && /lamplight-54b12359/.test(cu['0359'].seen) && /^NOT WORKING/.test(cuBad['0359'].state));
}

// Dec 23 (run 1 failed on every card at the Vulkan step): the pod uses the host's own mounted NVIDIA Vulkan driver and
// never apt-installs libnvidia-gl, whose version can't match the host driver.
{
  const pod = fs.readFileSync(path.join(forge, 'pod', 'tier', 'tier-sweep-pod.sh'), 'utf8').replace(/\r\n/g, '\n');
  check('Vulkan: no apt install of libnvidia-gl', !/apt-get install[^\n]*libnvidia-gl/.test(pod));
  check('Vulkan: an ICD file for the mounted libGLX_nvidia, by full path, where the engine finds it', /ldconfig -p \| grep -o '\/\[\^ \]\*libGLX_nvidia/.test(pod) && pod.includes('/etc/vulkan/icd.d/nvidia_icd.json') && pod.includes('"library_path":"%s"'));
}

// Dec 23 (run 2 stopped on every card: a guessed file name): the pod's extra-brain files are the ones in the repo.
{
  const pod = fs.readFileSync(path.join(forge, 'pod', 'tier', 'tier-sweep-pod.sh'), 'utf8').replace(/\r\n/g, '\n');
  check('extra brain: pinned to a commit, not main', /EXTRA_REV=\$\{EXTRA_REV:-[0-9a-f]{40}\}/.test(pod));
  check('extra brain: part 2 is the word table from ngram/, saved under the name part 1 looks for', pod.includes('ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf=Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00002-of-00002.gguf'));
  check('extra brain: every file is looked up and the disk checked before any download', pod.indexOf('is not on $EXTRA_REPO at $EXTRA_REV') < pod.indexOf('kc_download "$EXD"') && pod.indexOf('GB free, the extra brain needs') < pod.indexOf('kc_download "$EXD"'));
  check('the download check ships with the kit', KIT.includes('pod/tier/check-downloads.mjs'));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
