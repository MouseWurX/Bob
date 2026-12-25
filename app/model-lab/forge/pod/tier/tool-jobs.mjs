// Card size test: the held-out tool jobs through Bob's real turn loop (do-jobs.mjs), against an engine already running.
// drive.mjs runs them on Bob's own engine; stock-jobs.mjs runs the same jobs on stock llama.cpp, to tell a brain's
// mistakes from an engine's faults.
// Dec 24 2026 (Gemma 8 GB on Lamplight 55: one job, once, failed on both engines, which can't tell bad luck from a
// fault): any jobs file and any number of runs. Run k goes to <dir>-r<k> (do-jobs skips jobs already in a folder), each
// is scored on its own, and the result keeps every job's verdict per run. No time or token limits (the owner's rule).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const BROKEN = ['text_lost', 'in_thinking', 'call_cut', 'bad_json', 'double_encoded', 'args_not_object', 'unknown_tool', 'not_offered', 'bounced_inputs', 'missing_input', 'extra_input_name', 'input_problem'];
const lines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// The do-jobs command line: Bob under test (--bob), the brain named (LAB_MODEL_NAME), Effort medium, no limits.
export function doJobsArgs({ url, bob, jobs, dir, out }) {
  return ['do-jobs.mjs', '--url', url, '--bob', bob, '--jobs', jobs, '--dir', dir, '--out', out, '--effort', 'medium', '--solo-effort', '--parallel', '1', '--want-shapes', '4', '--max', 'bob', '--job-minutes', '0', '--hours', '0', '--world-stop', 'off', '--search-stop', 'off'];
}

// Totals over the runs: passes per job, calls, broken calls (a call the brain wrote wrong), the fault kinds.
export function sumRuns(runs) {
  const per = {}, kinds = {};
  let passed = 0, total = 0, calls = 0, bad = 0, world = 0, away = 0;
  for (const r of runs) {
    for (const s of r.scores) { const v = (r.ran_away || []).includes(s.id) ? 'ran away' : s.verdict || '?'; (per[s.id] ||= []).push(v); total++; if (v === 'pass') passed++; if (v === 'world') world++; if (v === 'ran away') away++; }
    calls += r.calls; bad += r.bad_calls ?? 0;
    for (const [k, v] of Object.entries(r.kinds || {})) kinds[k] = (kinds[k] || 0) + v;
  }
  return { runs: runs.length, jobs: total, passed, world, ran_away: away, calls, bad_calls: bad, pass: total > 0 && passed === total, pass_share: total ? +(passed / total).toFixed(3) : null, per_job: per, fault_kinds: kinds };
}

export async function runToolJobs({ lab, bob, url, jobs, out, dir, count = 1, modelName = '', say = console.log, post = () => {}, mock = false }) {
  const runs = [];
  const t0 = Date.now();
  for (let k = 1; k <= count; k++) {
    const d = count > 1 ? `${dir}-r${k}` : dir;
    const log = fs.openSync(path.join(out, 'tool-job.log'), 'a');
    const code = await new Promise((res) => {
      const c = spawn(process.execPath, doJobsArgs({ url, bob, jobs, dir: d, out }), { cwd: lab, env: { ...process.env, LAB_MODEL_NAME: modelName }, stdio: ['ignore', log, log] });
      c.on('exit', (x) => res(x));
    });
    const file = path.join(out, d, 'runs.jsonl'), rows = lines(file);
    // Dec 24 (dry run): do-jobs stopped at its own pre-flight (its self-test failed), so nothing ran, and the row went on as
    // a plain fail. A harness that runs nothing is a failed check: it stops the run (the owner's rule), with the reason.
    if (code !== 0 && !rows.length) { const t = fs.readFileSync(path.join(out, 'tool-job.log'), 'utf8').replace(/\r\n/g, '\n').trim().split('\n').filter((l) => /FAIL|Error|error/.test(l)).slice(-3).join(' | '); throw new Error(`do-jobs ran no job (exit ${code}): ${t.slice(0, 300)}`); }
    const one = { run: k, dir: d, exit: code, rows: rows.length, calls: rows.reduce((n, x) => n + (x.steps || []).reduce((m, s) => m + (s.calls || []).length, 0), 0), scores: [], first: rows[0] || null,
      // Dec 24: a job the harness stopped because its reply looped or stalled (do-jobs postWatched): its own kind of fail
      ran_away: rows.filter((x) => x.ran_away).map((x) => x.id), away: rows.filter((x) => x.ran_away).map((x) => ({ id: x.id, ...x.ran_away })) };
    try {
      execFileSync(process.execPath, ['repo-score.mjs', '--runs', file, '--out', path.join(out, `repo-score-${d}`)], { cwd: lab, stdio: 'ignore' });
      const sc = JSON.parse(fs.readFileSync(path.join(out, `repo-score-${d}`, 'repo-score.json'), 'utf8'));
      one.scores = (sc[d]?.scores || Object.values(sc)[0]?.scores || []).map((s) => ({ id: s.id || s.job || null, verdict: s.verdict || null, work: s.work ?? null, why: (s.why || []).slice(0, 4) }));
    } catch (e) { one.score_error = String(e.message).slice(0, 200); }
    try {
      execFileSync(process.execPath, ['tool-faults.mjs', '--runs', `tier=${file}`, '--out', path.join(out, `tool-faults-${d}`)], { cwd: lab, stdio: 'ignore' });
      const tf = JSON.parse(fs.readFileSync(path.join(out, `tool-faults-${d}`, 'tool-faults.json'), 'utf8'));
      const kk = tf.sets?.[0]?.kinds || {};
      one.bad_calls = BROKEN.reduce((n, x) => n + (Number(kk[x]) || 0), 0);
      one.kinds = Object.fromEntries(Object.entries(kk).filter(([, v]) => v));
      one.shape_mismatch = tf.sets?.[0]?.shape_mismatch ?? null;
    } catch (e) { one.faults_error = String(e.message).slice(0, 200); }
    say(`tool jobs run ${k}/${count}: ${one.rows} jobs, ${one.calls} calls, ${one.scores.filter((s) => s.verdict === 'pass').length} pass, ${one.bad_calls ?? '?'} broken calls${one.ran_away.length ? `, ${one.ran_away.length} ran away (${one.away.map((x) => `${x.id}: ${x.kind} after ${x.tokens} tokens, ${x.seconds} s, step ${x.step}`).join('; ')})` : ''}`);
    // Dec 25: a line per run in the pod's summary too (it goes to STATUS), so a long row isn't hours of silence
    post(`${path.basename(out)} tool jobs run ${k}/${count}: ${one.scores.filter((x) => x.verdict === 'pass' && !one.ran_away.includes(x.id)).length}/${one.rows} pass, ${one.ran_away.length} ran away, ${Math.round((Date.now() - t0) / 60000)} min so far`);
    runs.push(one);
    if (mock && !one.rows) break;
  }
  const s = sumRuns(runs);
  const f = runs.find((r) => r.first)?.first;
  return { ...s, exit: runs.map((r) => r.exit), seconds: Math.round((Date.now() - t0) / 1000), job: s.jobs === s.runs ? f?.id || null : `${Object.keys(s.per_job).length} jobs x ${count}`,
    family: f?.family, bob_src: f?.bob_src, brain_named: f?.brain, ...(runs.some((r) => r.score_error) ? { score_error: runs.find((r) => r.score_error).score_error } : {}),
    ...(runs.some((r) => r.faults_error) ? { faults_error: runs.find((r) => r.faults_error).faults_error } : {}), each: runs.map(({ first, ...r }) => r) };
}
