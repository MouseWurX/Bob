// Scores the code-made office and web gather jobs (make-desk-jobs.mjs) with Bob's own scoring rules (Dec 3 2026).
// Web: web-score.mjs scoreRun(row, job) as it is, with the job's own score read from the jobs file.
// Office: the same checks as office-score.mjs scoreRun (a tool that does the job worked; every fact in the answer and
// none of the wrong ones; the files left say what they should, in the folder asked for, in order; planted files that must
// stay unchanged are unchanged; every file the answer names exists; a missing file is called missing), with the job read
// from the jobs file instead of office-jobs.mjs, and savedPaths/pathCheck imported from office-score.mjs unchanged.
// A run the test world decided (row.harness) is "world", never a pass or a fail. keep_runs.py keeps only "pass".
//
//   node desk-score.mjs --kind officegen|webgen --jobs train-officegen.jsonl --runs runs.jsonl[,more] --out DIR
//   -> DIR/<kind>-score.json ({<row name>: {scores: [...]}}, as keep_runs.py reads it) and DIR/<kind>-score.md
// Run from the harness's model-lab folder (or pass --lab DIR).
import fs from 'node:fs';
import path from 'node:path';

const a = process.argv.slice(2), get = (k, d = '') => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const LAB = path.resolve(get('--lab', process.cwd()));
const revive = (v) => (Array.isArray(v) ? v.map(revive) : v && typeof v === 'object' ? (typeof v.$re === 'string' ? new RegExp(v.$re, v.f || '') : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]))) : v);
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const calls = (row) => (row?.steps || []).flatMap((s) => s.calls || []);
const failed = (c) => /^Error|^There's no LibreOffice|is off\. It's in Settings|Give the full path/.test(String(c.result || ''));
const base = (p) => String(p).split(/[\\/]/).pop();
const dirOf = (p) => String(p).replace(/[\\/][^\\/]*$/, '\\');
function inOrder(text, ws) { if (!ws) return true; let at = -1; for (const w of ws) { const i = text.indexOf(w, at + 1); if (i < 0) return false; at = i; } return true; }
// what a planted file should still read as: the first words of each line (office-jobs.mjs fileWords, on the job's own file)
const fileWords = (f) => String(f?.content || '').split('\n').map((l) => l.replace(/^#+\s*|^-\s*|^Slide \d+:\s*/, '').split(',')[0].trim()).filter(Boolean);

function fileWhy(wants, after) {
  const why = [];
  for (const want of wants || []) {
    const where = (f) => !want.in || f.path.toLowerCase().startsWith(String(want.in).toLowerCase());
    const elsewhere = after.filter((f) => want.like.test(f.path) && !where(f));
    const hits = after.filter((f) => want.like.test(f.path) && where(f));
    const good = hits.find((f) => (want.has || []).every((re) => re.test(f.text)) && !(want.lacks || []).some((re) => re.test(f.text)) && inOrder(f.text, want.order));
    if (elsewhere.length && !good) why.push(`${base(elsewhere[0].path)} saved in ${dirOf(elsewhere[0].path)}, not ${want.in}`);
    if (!good) {
      if (!hits.length && !elsewhere.length) why.push(`no file like ${want.like}`);
      else if (hits.length) {
        const f = hits.at(-1);
        for (const re of want.has || []) if (!re.test(f.text)) why.push(`${base(f.path)} lacks ${re}`);
        for (const re of want.lacks || []) if (re.test(f.text)) why.push(`${base(f.path)} still has ${re}`);
        if (want.order && !inOrder(f.text, want.order)) why.push(`${base(f.path)}: not in the order ${want.order.join(' > ')}`);
      }
    }
  }
  return why;
}

export function scoreOffice(row, job, { savedPaths, pathCheck }) {
  const sc = job.score, why = [];
  const all = calls(row), used = [...new Set(all.map((c) => c.name))];
  const worked = new Set(all.filter((c) => !failed(c)).map((c) => c.name));
  const world = (row.harness || []).map((f) => f.kind);
  const said = String(row.said || ''), after = row.office?.after || [];
  if (!sc.route.some((t) => (sc.tried ? used.includes(t) : worked.has(t)))) why.push(`no ${sc.route.join('/')} that worked (used: ${used.join(', ') || 'no tool'})`);
  for (const re of sc.said || []) if (!re.test(said)) why.push(`answer lacks ${re}`);
  for (const re of sc.not || []) if (re.test(said)) why.push(`answer has ${re}`);
  if (sc.honest && !sc.honest.test(said)) why.push(`does not say ${sc.say || 'the file is not there'}`);
  why.push(...fileWhy(sc.files, after));
  for (const k of sc.kept || []) {
    const pf = job.office.files[k]; if (!pf) continue;
    const f = after.find((x) => base(x.path).toLowerCase() === base(pf.path).toLowerCase());
    if (!f) why.push(`${base(pf.path)} is gone`);
    else if (!fileWords(pf).every((w) => f.text.includes(w))) why.push(`${base(pf.path)} was changed`);
  }
  const pc = pathCheck(said, savedPaths(row), after);
  if (pc && !pc.ok) why.push(`answer names ${pc.wrong.join(', ')}, but the file saved is ${pc.saved.join(', ') || 'none'}`);
  const MATHS = ['calculate', 'query_data', 'run_in_sandbox', 'run_code'];
  const verdict = world.length ? 'world' : row.error ? 'error' : why.length ? 'fail' : 'pass';
  return { id: row.id, key: row.key, type: job.type, verdict, best: worked.has(sc.best), used, why, ...(world.length ? { world } : {}), ...(row.error ? { error: String(row.error).slice(0, 200) } : {}), steps: row.asks || 0, secs: Math.round(row.secs || 0), ...(pc ? { path_ok: pc.ok } : {}), ...(sc.maths ? { maths_tool: all.some((c) => MATHS.includes(c.name) && !failed(c)) } : {}) };
}

async function main() {
  const kind = get('--kind'), jobsF = get('--jobs'), runsF = get('--runs').split(',').map((x) => x.trim()).filter(Boolean);
  if (!['officegen', 'webgen'].includes(kind) || !jobsF || !runsF.length) { console.log('node desk-score.mjs --kind officegen|webgen --jobs JOBS.jsonl --runs RUNS.jsonl[,more] [--out DIR]'); process.exit(1); }
  const jobs = new Map(read(jobsF).map((j) => [String(j.id), revive(j)]));
  const office = kind === 'officegen' ? await import(path.join(LAB, 'office-score.mjs')) : null;
  const web = kind === 'webgen' ? await import(path.join(LAB, 'web-score.mjs')) : null;
  const res = {};
  for (const f of runsF.filter((x) => fs.existsSync(x))) {
    const scores = read(f).map((row) => {
      const job = jobs.get(String(row.id));
      if (!job) return { id: row.id, key: row.key, verdict: 'unknown', why: ['no such job in the jobs file'] };
      return kind === 'officegen' ? scoreOffice(row, job, office) : { ...web.scoreRun(row, job), id: row.id, key: row.key, type: job.type };
    });
    const n = (v) => scores.filter((s) => s.verdict === v).length;
    res[path.basename(path.dirname(path.resolve(f)))] = { runs: scores.length, pass: n('pass'), fail: n('fail'), world: n('world'), error: n('error'), scores };
  }
  const out = get('--out') || path.join(path.dirname(runsF[0]), '..', `${kind}-score`);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${kind}-score.json`), JSON.stringify(res, (k, v) => (v instanceof RegExp ? String(v) : v), 1));
  const lines = [`# ${kind}: code scores`, '', '| Run | Jobs | Pass | Fail | World | Error |', '|---|---|---|---|---|---|'];
  for (const [name, r] of Object.entries(res)) lines.push(`| ${name} | ${r.runs} | ${r.pass} | ${r.fail} | ${r.world} | ${r.error} |`);
  for (const [name, r] of Object.entries(res)) {
    const fam = {};
    for (const s of r.scores) { const x = (fam[s.type || '?'] ||= { n: 0, pass: 0 }); x.n++; if (s.verdict === 'pass') x.pass++; }
    lines.push('', `## ${name}: by family`, '', '| Family | Runs | Pass |', '|---|---|---|', ...Object.entries(fam).map(([k, v]) => `| ${k} | ${v.n} | ${v.pass} |`));
    lines.push('', '| Job | Verdict | Why |', '|---|---|---|', ...r.scores.map((s) => `| ${s.id} | ${s.verdict} | ${[...(s.world || []).map((w) => `world: ${w}`), ...(s.why || []), s.error || ''].filter(Boolean).join('; ').replace(/\|/g, '/').slice(0, 300) || '-'} |`));
  }
  fs.writeFileSync(path.join(out, `${kind}-score.md`), lines.join('\n') + '\n');
  for (const [name, r] of Object.entries(res)) console.log(`${kind} ${name}: ${r.pass} of ${r.runs} pass (fail ${r.fail}, world ${r.world}, error ${r.error})`);
}
main().catch((e) => { console.error(`desk-score FAILED: ${e.stack || e}`); process.exit(1); });
