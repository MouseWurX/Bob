// Read-only: in tool-score JSON results, count missed turns where the model called ask_specialist
// and the reference (full Qwen3.6) did not.
// Usage: node ask_specialist_misses.mjs <out dir> <bob-model-lab out/ folder> <tool-score json, relative to it> ...
import fs from 'fs';
const OUT = process.argv[2]; const B = (process.argv[3] || '.').replace(/\\/g, '/').replace(/\/?$/, '/');
const files = process.argv.slice(4);
const res = [];
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(B + f, 'utf8'));
  for (const r of j.results) {
    const rows = [];
    for (const m of r.misses) {
      let wanted = null, got = null;
      let x = m.match(/: wanted (.+?), got (.+)$/); if (x) { wanted = x[1].split(','); got = x[2].split(','); }
      x = m.match(/: expected no tool, got (.+)$/); if (x) { wanted = []; got = x[1].split(','); }
      if (got && got.map(s => s.trim()).includes('ask_specialist') && !wanted.map(s => s.trim()).includes('ask_specialist')) rows.push(m.slice(0, 160));
    }
    const o = { file: f, model: r.name, overall: `${r.rightArgs + r.rightNoTool}/${r.toolTurns + r.noToolTurns}`, misses: r.misses.length,
      ask_specialist_not_wanted: rows.length, of_which_expected_no_tool: rows.filter(s => /expected no tool/.test(s)).length, turns: rows };
    res.push(o); console.log(o.model, o.overall, 'misses', o.misses, 'ask_specialist-not-wanted', o.ask_specialist_not_wanted, '(no-tool turns:', o.of_which_expected_no_tool + ')', f);
  }
}
fs.writeFileSync(OUT + '/toolscore-ask-specialist-misses.json', JSON.stringify(res, null, 1));
