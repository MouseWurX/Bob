// Tier sweep (Forge build 23): one table from every tier's row.json, for the README and the dissertation.
//   node table.mjs <folder with <tier>/row.json, or unzipped pods' folders> [more folders]  -> markdown on stdout
import fs from 'node:fs';
import path from 'node:path';

// Dec 23 2026 (step 2's 4090: card busy ~8%, CUDA read 177 t/s, Vulkan wrote 3.5 t/s, a slow host link on that machine):
// a pod's speeds can be marked invalid, with the reason, by a SPEEDS-INVALID.txt in its folder (or above its rows), or
// by --speeds-invalid <part of the folder path>=<reason>. Those rows keep fit, peak, crashes and tool jobs, not speeds.
const args = process.argv.slice(2), marks = [];
for (let i = 0; i < args.length; i++) if (args[i] === '--speeds-invalid') { const [k, ...w] = String(args[i + 1] || '').split('='); if (k) marks.push([k, w.join('=') || 'marked invalid']); args.splice(i, 2); i--; }
const rows = [];
const walk = (d, depth = 0, invalid = '') => {
  let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  try { invalid = fs.readFileSync(path.join(d, 'SPEEDS-INVALID.txt'), 'utf8').replace(/\r\n/g, '\n').trim().split('\n')[0] || 'marked invalid'; } catch {}
  for (const e of list) {
    const p = path.join(d, e.name);
    if (e.isFile() && e.name === 'row.json') {
      try { const r = JSON.parse(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')); const m = marks.find(([k]) => p.includes(k)); r.speeds_invalid = invalid || (m ? m[1] : ''); rows.push(r); } catch {}
    // Dec 24 (Gemma 8 GB on Lamplight 55): a Vulkan-first tier keeps its Get Bob ready run in <row>/get-ready/row.json,
    // which is not a test row; it showed up as an empty Vulkan READY row
    } else if (e.isDirectory() && e.name !== 'get-ready' && depth < 4) walk(p, depth + 1, invalid);
  }
};
for (const d of args) walk(path.resolve(d));
const order = ['t08-sim', 't12-sim', 't24-ampere', 't24-ada', 't32', 't48', 'tcpu'];
rows.sort((a, b) => ((order.indexOf(a.tier) + 1 || 99) - (order.indexOf(b.tier) + 1 || 99)) || String(a.arm || 'cuda').localeCompare(String(b.arm || 'cuda')));
const t = (x) => (x === undefined || x === null || x === '' ? '-' : x);
const out = ['# Card size test: Bob\'s defaults, CUDA and Vulkan', '', `Rows: ${rows.length}. Simulated rows: fit, pick, spill and crashes are real; their speeds are the bigger card's and are left out.`, '',
  '| Tier | Engine | Card | Pod RAM | Set | Brain | Context | Read t/s | Write t/s | Peak / budget MiB | Spill | Reloads / crashes | Tool job | Result | Slowed s | Minutes | $ | Bob / engine |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const r of rows) {
  const c = r.card_log || {}, s = r.steps || {}, e = r.engine || {};
  const sim = r.simulated;
  out.push(`| ${t(r.label || r.tier)} | ${r.arm === 'stock-cuda' ? 'stock llama.cpp CUDA' : r.arm === 'stock-vulkan' ? 'stock llama.cpp Vulkan' : r.arm === 'vulkan' ? 'Vulkan' : r.card?.real_mib ? 'CUDA' : 'processor'} | ${t(r.card?.name)}${sim ? ` (as ${r.card_gb_sim} GB)` : ''} | ${t(r.pod_ram_gb)} GB | ${t(r.hardware?.suggestedPack)} | ${t(r.brain?.name)} | ${t(e.ctx)} | ${sim ? '(sim)' : r.speeds_invalid ? '(invalid)' : t(s.long_read?.read_tps)} | ${sim ? '(sim)' : r.speeds_invalid ? '(invalid)' : t(s.everyday?.write_tps_median)} | ${t(c.peak_mib)} / ${t(c.budget_mib)} | ${t(e.spill)} | ${r.engine_reloads || 0} / ${r.engine_crashes || 0} | ${s.tool_job?.pass === true ? 'pass' : s.tool_job?.pass === false ? 'fail' : '-'}${s.tool_job?.jobs > 1 ? ` ${s.tool_job.passed}/${s.tool_job.jobs}` : ''} (${t(s.tool_job?.bad_calls)} bad${s.tool_job?.ran_away ? `, ${s.tool_job.ran_away} ran away` : ''}) | ${String(t(r.result)).toUpperCase()}${r.failed_at ? ` (${r.failed_at})` : ''}${r.standin ? ` (stand-in: ${r.standin})` : ''} | ${t(c.slowed_seconds)} | ${t(r.minutes)} | ${r.dollars_per_hour ? (r.dollars_per_hour * (r.minutes || 0) / 60).toFixed(2) : '-'} | ${t(r.bob_release)} / ${t(e.build || e.build_info)} |`);
}
{ const bad = rows.filter((r) => r.speeds_invalid), idle = rows.filter((r) => !r.speeds_invalid && !r.simulated && r.card?.real_mib && r.card_log?.busy_pct != null && r.card_log.busy_pct < 25 && r.result !== 'ready');
  if (bad.length || idle.length) out.push('', '## Speeds left out or in doubt', '', ...bad.map((r) => `- ${r.label || r.tier} (${r.arm || 'cuda'}, ${r.card?.name || '?'}): speeds invalid: ${r.speeds_invalid}`),
    ...idle.map((r) => `- ${r.label || r.tier} (${r.arm || 'cuda'}, ${r.card?.name || '?'}): the card was busy only ${r.card_log.busy_pct}% of the time, so its speeds may be the machine's, not the card's`)); }
const fails = rows.filter((r) => r.result !== 'pass');
if (fails.length) { out.push('', '## Not passed', ''); for (const r of fails) out.push(`- ${r.label || r.tier} (${r.arm || 'cuda'}): ${r.failed_at ? `stopped at ${r.failed_at}: ${r.why || ''}` : Object.entries(r.checks || {}).filter(([, v]) => !v).map(([k]) => k).join(', ')}`); }
// Dec 20: the engine parts Lightsmith counts on this run to cover (patches.mjs, from each row's engine output)
const parts = { '0339': 'Vulkan long reads through pinned memory', '0344': 'word-table rows read ahead', '0359': 'Linux CUDA build Bob can install' };
out.push('', '## New engine parts', '', '| Part | What | Used in | Not used / not working in |', '|---|---|---|---|');
for (const [k, what] of Object.entries(parts)) {
  const seen = rows.filter((r) => r.patches?.[k]), name = (r) => `${r.label || r.tier} ${r.arm || ''}${r.brain?.own ? ` (${r.brain.name})` : ''}`;
  const used = seen.filter((r) => r.patches[k].state === 'used').map(name), other = seen.filter((r) => r.patches[k].state !== 'used').map((r) => `${name(r)}: ${r.patches[k].state}`);
  out.push(`| ${k} | ${what} | ${used.join('; ') || 'none'} | ${other.join('; ') || (seen.length ? '-' : 'no row reported it')} |`);
}
// Dec 23 2026: where one card and brain write much faster on one engine than the other (step 1: Qwen 4 on the 24 GB
// card, CUDA 93 vs Vulkan 54.5 t/s), say so under the table. Real cards only (a simulated row's speed is the bigger card's).
{ const by = new Map();
  for (const r of rows) {
    const w = r.steps?.everyday?.write_tps_median, eng = r.arm === 'vulkan' ? 'Vulkan' : r.card?.real_mib ? 'CUDA' : null;
    if (r.simulated || r.speeds_invalid || !eng || !(w > 0) || r.result === 'ready') continue;
    const k = `${r.label || r.tier}|${r.brain?.name || ''}`; by.set(k, { ...(by.get(k) || {}), [eng]: { w, read: r.steps?.long_read?.read_tps, ctx: r.engine?.ctx, row: r } });
  }
  const gaps = [];
  for (const [k, v] of by) {
    if (!v.CUDA || !v.Vulkan) continue;
    const [tier, brain] = k.split('|'), hi = v.CUDA.w >= v.Vulkan.w ? 'CUDA' : 'Vulkan', lo = hi === 'CUDA' ? 'Vulkan' : 'CUDA', pct = Math.round((v[hi].w / v[lo].w - 1) * 100);
    if (pct < 25) continue;
    const ctx = v.CUDA.ctx && v.Vulkan.ctx && v.CUDA.ctx !== v.Vulkan.ctx ? ` GUPPI gave them different chat sizes (CUDA ${v.CUDA.ctx}, Vulkan ${v.Vulkan.ctx}), so part of the gap may be that.` : '';
    gaps.push(`- ${tier}, ${brain}: ${hi} writes ${pct}% faster than ${lo} (${v[hi].w} vs ${v[lo].w} t/s; reads ${t(v[hi].read)} vs ${t(v[lo].read)} t/s).${ctx}`);
  }
  if (gaps.length) out.push('', '## Engine speed gaps (25% or more)', '', ...gaps);
}
// Dec 24 2026: rows that ran a whole jobs file several times (Lamplight CUDA and Vulkan, stock llama.cpp beside them)
// get one line per job, so an engine fault (fails on one engine, passes on stock) stands apart from the brain's mistakes
{ const many = rows.filter((r) => r.steps?.tool_job?.jobs > 1 && r.steps.tool_job.per_job);
  if (many.length) {
    const eng = (r) => (r.arm === 'stock-cuda' ? 'stock CUDA' : r.arm === 'stock-vulkan' ? 'stock Vulkan' : r.arm === 'vulkan' ? 'Vulkan' : 'CUDA');
    const ids = [...new Set(many.flatMap((r) => Object.keys(r.steps.tool_job.per_job)))];
    out.push('', '## Tool jobs, run by run', '', `| Job | ${many.map((r) => `${t(r.label || r.tier)} ${eng(r)}`).join(' | ')} |`, `|---|${many.map(() => '---').join('|')}|`);
    for (const id of ids) out.push(`| ${id} | ${many.map((r) => { const v = r.steps.tool_job.per_job[id] || []; return v.length ? `${v.filter((x) => x === 'pass').length}/${v.length}${v.some((x) => x !== 'pass') ? ` (${v.filter((x) => x !== 'pass').join(', ')})` : ''}` : '-'; }).join(' | ')} |`);
    out.push(`| **all** | ${many.map((r) => `**${r.steps.tool_job.passed}/${r.steps.tool_job.jobs}**, ${t(r.steps.tool_job.bad_calls)} broken calls, ${r.steps.tool_job.ran_away ?? 0} ran away`).join(' | ')} |`);
  }
}
console.log(out.join('\n'));
