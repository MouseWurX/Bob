// Card size test (the GPU tier sweep) pre-flight. Forge build 23 (26 Nov 2026), reworked Dec 20 2026.
// Checks the plan (plans/tier-sweep.json) and the pod kit (pod/tier/), rents nothing, and prints each pod's start line,
// card choice and cap.   node forge.mjs --plan plans/tier-sweep.json --preflight   ->  ends "pre-flight OK: nothing rented"
//
// Why the start line (Dec 20): the Nov 26 kit was sent inside the pod request (about 200 KB with the long-read text),
// and every request failed with "413 request too large" (RunPod takes about 100 KB). Now the request carries only a
// short start line: the pod fetches this kit by its commit from GitHub, checks the commit, and runs
// pod/tier/tier-sweep-pod.sh. Pre-flight refuses a whole pod request over START_MAX bytes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const KIT = ['pod/tier/tier-sweep-pod.sh', 'pod/tier/standin-run.sh', 'pod/tier/check-downloads.mjs', 'pod/tier/drive.mjs', 'pod/tier/tool-jobs.mjs', 'pod/tier/stock-jobs.mjs', 'pod/tier/vk-engine.mjs', 'pod/tier/table.mjs', 'pod/tier/nvsmi-shim.py', 'pod/tier/ballast.py', 'pod/tier/fake-engine.py', 'pod/tier/fake-nvsmi.py', 'pod/tier/long-text.md', '../kit-common/safety.sh', '../kit-common/safety_check.py'];
export const START_MAX = 16 * 1024; // the whole pod request body, with room to spare under RunPod's limit
export const ARMS = ['vulkan', 'cuda'];

// The problems with a plan, as plain lines ([] = fine). Pure: no files, no programs.
export function planProblems(plan) {
  const out = [];
  const tiers = plan.tiers || [], pods = plan.pods || [];
  const ids = new Set(tiers.map((t) => t.id));
  const never = new Set(plan.never_cards || []);
  if (!tiers.length) out.push('the plan has no tiers');
  if (!pods.length) out.push('the plan has no pods (which tiers run on which card)');
  if (!/^[0-9a-f]{40}$/.test(String(plan.bob_sha || ''))) out.push('bob_sha must be a full 40-character commit');
  if (!/^[0-9a-f]{40}$/.test(String(plan.harness_sha || ''))) out.push('harness_sha must be a full 40-character commit');
  for (const a of plan.arms || []) if (!ARMS.includes(a)) out.push(`arm ${a} is not one of ${ARMS.join(', ')}`);
  if (plan.hours_max || plan.run_caps?.hours || pods.some((p) => p.hours)) out.push('the plan sets an hours limit: only dollar caps are allowed (kit-common rule)');
  const seen = new Map();
  for (const p of pods) {
    for (const t of p.tiers || []) { if (!ids.has(t)) out.push(`pod ${p.id}: ${t} is not a tier`); if (seen.has(t)) out.push(`${t} is on pods ${seen.get(t)} and ${p.id}`); seen.set(t, p.id); }
    if (!p.cpu_pod && !(p.gpus || []).length) out.push(`pod ${p.id}: no card listed`);
    for (const g of [...(p.gpus || []), ...(p.or_gpus || [])]) if (never.has(g)) out.push(`pod ${p.id}: ${g} is on the never list`);
    if (!(p.dollars > 0)) out.push(`pod ${p.id}: needs a dollar cap`);
    for (const t of p.tiers || []) { const tt = tiers.find((x) => x.id === t); if (tt?.simulated && !(tt.card_gb > 0)) out.push(`${t}: a simulated tier needs card_gb`); if (tt?.simulated && p.cpu_pod) out.push(`${t}: a simulated tier needs a card`); }
  }
  for (const t of ids) if (!seen.has(t)) out.push(`${t} is on no pod`);
  const sum = pods.reduce((n, p) => n + (Number(p.dollars) || 0), 0);
  if (plan.dollars_max && sum > plan.dollars_max) out.push(`the pods' caps add up to $${sum.toFixed(2)}, more than the sweep's $${plan.dollars_max}`);
  return out;
}

// Expected cost of a pod at the plan's seen prices: [low, high] dollars, or null when a price isn't known.
// About 25 minutes an engine run (get ready, warm-up, tool job, long read, everyday, cool-downs), from the Nov 26 dry
// run's steps; a projection until the first pod measures it.
export function podCost(plan, pod) {
  const prices = [...(pod.gpus || []), ...(pod.or_gpus || [])].map((g) => plan.prices_seen?.[g]?.price).filter((x) => Number.isFinite(x));
  if (!prices.length) return null;
  const runs = (pod.tiers || []).reduce((n, t) => n + (plan.tiers?.find((x) => x.id === t)?.cpu_pod ? 1 : (plan.arms || ['cuda']).length), 0);
  // the extra brain (plan.extra_brain): one more run per engine on each tier it covers, and its download once per pod
  const ex = extraTiers(plan, pod), exRuns = ex.length * (plan.arms || ['cuda']).length;
  const hours = 0.25 + (runs + exRuns) * 25 / 60 + (ex.length ? (plan.extra_brain.download_minutes || 15) / 60 : 0);
  return [Math.min(...prices) * hours, Math.max(...prices) * hours, hours];
}

// The tiers of a pod the extra brain runs on: real rented cards (24 GB and up) and simulated ones of min_gb or more.
export function extraTiers(plan, pod) {
  const x = plan.extra_brain; if (!x || x.on === false) return [];
  return (pod.tiers || []).map((id) => plan.tiers?.find((t) => t.id === id)).filter((t) => t && !t.cpu_pod && (t.card_gb ? t.card_gb >= (x.min_gb || 16) : (t.gpus || []).length)).map((t) => t.id);
}

// Lamplight's stand-in request (Dec 20: rentals run on Lamplight's dispatcher). One pod per Standin-Card comma group
// (0360); each pod fetches standin-run.sh by its pinned URL and sha256 (0358), which fetches the kit by commit and runs
// the plan pod whose card it got. Each group carries its pod's own cap (@USD); Standin-Cap, the fallback for a group
// without one, is the smallest pod cap.
const SHORT = { 'NVIDIA RTX A5000': 'a5000', 'NVIDIA GeForce RTX 3090': '3090', 'NVIDIA GeForce RTX 4090': '4090', 'NVIDIA GeForce RTX 5090': '5090', 'NVIDIA A40': 'a40', 'NVIDIA RTX A6000': 'a6000' };
export function standinRequest(plan, kitSha, pinSha) {
  const cards = (plan.pods || []).map((p) => `${p.cpu_pod ? 'none' : (p.gpus || []).map((g) => SHORT[g] || g).join('|')}@${p.dollars}`); // @ = that pod's own cap (0360)
  const rows = [`pin|https://raw.githubusercontent.com/MouseWurX/Bob/${kitSha}/app/model-lab/forge/pod/tier/standin-run.sh|${pinSha}|standin-run.sh`, `bobkit|${kitSha}`];
  if (plan.engine?.tag && /^[0-9a-f]{64}$/.test(plan.engine?.linux_sha256 || '')) rows.push(`engine|${plan.engine.tag}|${plan.engine.linux_sha256}`);
  return ['Standin: go', 'Standin-Runs: kit:pinned', `Standin-Card: ${cards.join(', ')}`, `Standin-Rows: ${rows.join(';')}`, `Standin-Cap: ${Math.min(...(plan.pods || []).map((p) => Number(p.dollars) || 0))}`].join('\n');
}

// The pod's whole start command: fetch the kit at its commit, check it, run the pod script in the background.
export function startLine(plan, pod, kitSha) {
  const tiers = (pod.tiers || []).join(',');
  // The pod stays up after the script ends (sleep infinity) until the launcher has pulled and deletes it. If the kit
  // can't be fetched, tier-start-failed.txt says so and no live delta ever appears: the launcher deletes at once.
  const fetch = ['(command -v git >/dev/null || (apt-get update -qq && apt-get install -y -qq git)) >/dev/null 2>&1',
    'mkdir -p /workspace/tier-kit && cd /workspace/tier-kit && git init -q . && (git remote add origin https://github.com/MouseWurX/Bob.git || true)',
    `git fetch -q --depth 1 origin ${kitSha} && git checkout -q FETCH_HEAD && test "$(git rev-parse HEAD)" = ${kitSha}`].join(' && ');
  const runIt = `CAP_USD=${pod.dollars} TIERS=${tiers} ARMS=${(plan.arms || ['cuda']).join(',')} BOB_SHA=${plan.bob_sha} HARNESS_SHA=${plan.harness_sha} nohup bash app/model-lab/forge/pod/tier/tier-sweep-pod.sh > /workspace/tier-run.log 2>&1 &`;
  return `if ${fetch}; then ${runIt} else echo "kit ${kitSha} could not be fetched" > /workspace/tier-start-failed.txt; fi; sleep infinity`;
}
// The pod request a launcher sends (RunPod v2 shape, as runpod-v2.mjs builds it), to measure its size.
export function podRequest(plan, pod, kitSha) {
  return { name: `bob-tier-${pod.id}`, image: plan.image, cloud: 'SECURE', gpu: { id: (pod.gpus || pod.or_gpus || [])[0] || null, count: 1 }, disk: plan.disk_gb || 60,
    env: { ...(plan.pod_env || {}) }, ports: [], entrypoint: ['bash', '-c'], cmd: [startLine(plan, pod, kitSha)], mounts: { persistent: { size: 20, path: '/workspace' } } };
}

export function tierPreflight(plan, { here, preflight = false, print = console.log, run = spawnSync, exists = fs.existsSync, kitSha = null } = {}) {
  if (!preflight) {
    print('This is a card size test plan: Forge does not rent for it. Each pod gets the short start line from --preflight and fetches the kit itself.');
    print('Check the kit first: node forge.mjs --plan plans/tier-sweep.json --preflight');
    return false;
  }
  const bad = planProblems(plan);
  for (const f of KIT) if (!exists(path.join(here, f))) bad.push(`missing ${f}`);
  for (const f of ['pod/tier/drive.mjs', 'pod/tier/table.mjs', 'pod/tier/vk-engine.mjs']) {
    const r = run(process.execPath, ['--check', path.join(here, f)], { encoding: 'utf8' });
    if (r.status !== 0) bad.push(`${f} does not parse: ${String(r.stderr || '').split('\n').slice(0, 2).join(' ')}`);
  }
  const pod = path.join(here, 'pod', 'tier', 'tier-sweep-pod.sh');
  const sh = run('bash', ['-n', pod], { encoding: 'utf8' });
  if (sh.error) print('note: no bash on this PC, so the pod script was not syntax-checked here (the pod has bash)');
  else {
    if (sh.status !== 0) bad.push(`tier-sweep-pod.sh does not parse: ${String(sh.stderr || '').trim().slice(0, 200)}`);
    const sc = run('python3', [path.join(here, '..', 'kit-common', 'safety_check.py'), pod], { encoding: 'utf8' });
    if (sc.error) print('note: no python3 on this PC, so the kit safety check runs on the pod first');
    else if (sc.status !== 0) bad.push(`kit-common safety check refused the pod script: ${String(sc.stdout || '').trim().replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  // the kit's commit: what the pod will fetch. It must be on GitHub (pushed) for the pod to find it.
  let sha = kitSha;
  if (!sha) { const g = run('git', ['-C', here, 'rev-parse', 'HEAD'], { encoding: 'utf8' }); sha = g.status === 0 ? String(g.stdout).trim() : null; }
  if (!/^[0-9a-f]{40}$/.test(String(sha || ''))) bad.push('the kit\'s commit could not be read (run from a git checkout, or pass the commit)');
  print(`Card size test ${plan.run}: Bob ${plan.bob_sha}, engine ${plan.engine?.repo || '?'} ${plan.engine?.tag || '?'}, harness ${plan.harness_sha}, kit ${sha || '?'}`);
  print(`  ${plan.tiers?.length || 0} tiers on ${plan.pods?.length || 0} pods, one pod at a time; engines per NVIDIA tier: ${(plan.arms || ['cuda']).join(' then ')}; caps add up to $${(plan.pods || []).reduce((n, p) => n + (Number(p.dollars) || 0), 0)} of $${plan.dollars_max}`);
  for (const p of plan.pods || []) {
    const c = podCost(plan, p);
    print(`  pod ${p.id}: ${p.cpu_pod ? `CPU pod ${p.cpu_pod.vcpus} vCPU / ${p.cpu_pod.ram_gb} GB${p.or_gpus ? ` (or ${p.or_gpus.join(' or ')} with the card hidden)` : ''}` : (p.gpus || []).join(' or ')}; ${p.tiers.join(', ')}; cap $${p.dollars}${c ? `; projected $${c[0].toFixed(2)}-${c[1].toFixed(2)} (~${c[2].toFixed(1)} h, not yet measured)` : ''}`);
    if (sha) {
      const body = JSON.stringify(podRequest(plan, p, sha)), n = Buffer.byteLength(body);
      if (n > START_MAX) bad.push(`pod ${p.id}: the pod request is ${n} bytes, over ${START_MAX} (the kit must not ride in the request)`);
      print(`    request ${n} bytes; env ${Object.entries(plan.pod_env || {}).map(([k, v]) => `${k}=${v}`).join(' ') || 'none'}; start line:`);
      print(`    ${startLine(plan, p, sha)}`);
      const syn = run('bash', ['-n', '-c', startLine(plan, p, sha)], { encoding: 'utf8' });
      if (!syn.error && syn.status !== 0) bad.push(`pod ${p.id}: the start line is not valid shell: ${String(syn.stderr || '').trim().slice(0, 200)}`);
    }
  }
  if (sha) {
    const g = run('git', ['-C', here, 'show', `${sha}:app/model-lab/forge/pod/tier/standin-run.sh`], { encoding: 'buffer' });
    const pin = g.status === 0 ? crypto.createHash('sha256').update(g.stdout).digest('hex') : null;
    if (!pin) bad.push('standin-run.sh is not in the kit commit');
    else {
      if (plan.engine?.tag && !/^[0-9a-f]{64}$/.test(plan.engine?.linux_sha256 || '')) print(`note: engine ${plan.engine.tag} has no linux_sha256 yet, so the request uses Bob's own pin`);
      print('  Lamplight stand-in request (commit message lines):'); for (const l of standinRequest(plan, sha, pin).split('\n')) print(`    ${l}`);
    }
  }
  if (bad.length) { for (const b of bad) print(`PROBLEM: ${b}`); print('pre-flight FAILED: nothing rented'); return false; }
  print('pre-flight OK: nothing rented');
  return true;
}
