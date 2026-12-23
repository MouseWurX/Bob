// Tier sweep (Forge build 23): one table from every tier's row.json, for the README and the dissertation.
//   node table.mjs <folder with <tier>/row.json, or unzipped pods' folders> [more folders]  -> markdown on stdout
import fs from 'node:fs';
import path from 'node:path';

const rows = [];
const walk = (d, depth = 0) => {
  let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    const p = path.join(d, e.name);
    if (e.isFile() && e.name === 'row.json') { try { rows.push(JSON.parse(fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))); } catch {} }
    else if (e.isDirectory() && depth < 4) walk(p, depth + 1);
  }
};
for (const d of process.argv.slice(2)) walk(path.resolve(d));
const order = ['t08-sim', 't12-sim', 't24-ampere', 't24-ada', 't32', 't48', 'tcpu'];
rows.sort((a, b) => ((order.indexOf(a.tier) + 1 || 99) - (order.indexOf(b.tier) + 1 || 99)) || String(a.arm || 'cuda').localeCompare(String(b.arm || 'cuda')));
const t = (x) => (x === undefined || x === null || x === '' ? '-' : x);
const out = ['# Card size test: Bob\'s defaults, CUDA and Vulkan', '', `Rows: ${rows.length}. Simulated rows: fit, pick, spill and crashes are real; their speeds are the bigger card's and are left out.`, '',
  '| Tier | Engine | Card | Pod RAM | Set | Brain | Context | Read t/s | Write t/s | Peak / budget MiB | Spill | Reloads / crashes | Tool job | Result | Slowed s | Minutes | $ | Bob / engine |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
for (const r of rows) {
  const c = r.card_log || {}, s = r.steps || {}, e = r.engine || {};
  const sim = r.simulated;
  out.push(`| ${t(r.label || r.tier)} | ${r.arm === 'vulkan' ? 'Vulkan' : r.card?.real_mib ? 'CUDA' : 'processor'} | ${t(r.card?.name)}${sim ? ` (as ${r.card_gb_sim} GB)` : ''} | ${t(r.pod_ram_gb)} GB | ${t(r.hardware?.suggestedPack)} | ${t(r.brain?.name)} | ${t(e.ctx)} | ${sim ? '(sim)' : t(s.long_read?.read_tps)} | ${sim ? '(sim)' : t(s.everyday?.write_tps_median)} | ${t(c.peak_mib)} / ${t(c.budget_mib)} | ${t(e.spill)} | ${r.engine_reloads || 0} / ${r.engine_crashes || 0} | ${s.tool_job?.pass === true ? 'pass' : s.tool_job?.pass === false ? 'fail' : '-'} (${t(s.tool_job?.bad_calls)} bad) | ${String(t(r.result)).toUpperCase()}${r.failed_at ? ` (${r.failed_at})` : ''}${r.standin ? ` (stand-in: ${r.standin})` : ''} | ${t(c.slowed_seconds)} | ${t(r.minutes)} | ${r.dollars_per_hour ? (r.dollars_per_hour * (r.minutes || 0) / 60).toFixed(2) : '-'} | ${t(r.bob_release)} / ${t(e.build || e.build_info)} |`);
}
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
console.log(out.join('\n'));
