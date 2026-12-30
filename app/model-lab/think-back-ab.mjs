// Dec 30 2026 (handoffs #202): Qwen 4 with and without its own thinking sent back, on the jobs that take several steps,
// at High effort. Runs loop-test.mjs twice on the same brain and engine (off first, then on) and writes one table: steps
// that skipped thinking, tokens written and read, and jobs done. The tools are the loop test's fakes; nothing on the PC
// is touched, and the reply length is not capped. For the npc queue: free, local, one card job.
//
// node think-back-ab.mjs [--model <Qwen 4 .gguf>] [--llama <engine folder>] [--effort high] [--ctx 32768] [--rounds 1]
// Without --model, the first Qwen 4 file under <Bob's data folder>\models is used (the joined GSQ-RCO teacher first).
// Without --llama, Bob's own Lamplight (<Bob's data folder>\brain-engine).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AGENT, opts, ggufRead, stamp } from './common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const o = opts({ effort: 'high', ctx: 32768, rounds: 1 });
const isQwen4 = (f) => { try { return /^qwen4/i.test(String(ggufRead(f).kv['general.architecture'] || '')); } catch { return false; } };
const all = [];
const walk = (d, depth) => { let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of list) { const p = path.join(d, e.name); if (e.isDirectory() && depth < 5) walk(p, depth + 1); else if (e.isFile() && /\.gguf$/i.test(e.name) && !/mmproj|-0000[2-9]-of-/i.test(e.name)) all.push(p); } };
let model = o.model ? String(o.model) : '';
if (!model) { walk(path.join(AGENT, 'models'), 0); all.sort((a, b) => Number(/teacher/i.test(b)) - Number(/teacher/i.test(a))); model = all.find(isQwen4) || ''; }
if (!model || !fs.existsSync(model)) { console.error('No Qwen 4 brain found. Pass --model <file.gguf>.'); process.exit(1); }
if (!isQwen4(model)) { console.error(`${model} isn't a Qwen 4 brain (its architecture isn't qwen4*), so the test means nothing.`); process.exit(1); }
const llama = o.llama ? String(o.llama) : path.join(AGENT, 'brain-engine');
const out = o.out ? String(o.out) : path.join(AGENT, 'bob-model-lab', 'out', `think-back-${stamp()}`);
fs.mkdirSync(out, { recursive: true });
console.log(`brain ${model}\nengine ${llama}\neffort ${o.effort}, chat memory ${o.ctx}, ${o.rounds} round(s) each way\nresults ${out}`);

const runs = [];
for (let r = 0; r < Number(o.rounds); r++) for (const mode of ['off', 'on']) {
  const args = [path.join(here, 'loop-test.mjs'), '--model', model, '--llama', llama, '--multi-only', '--effort', String(o.effort), '--think-back', mode, '--ctx', String(o.ctx), '--out', out, '--mmproj', 'none', ...(o.bob ? ['--bob', String(o.bob)] : [])];
  console.log(`\n== round ${r + 1}, thinking sent back ${mode}`);
  const t0 = Date.now();
  const res = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true });
  if (res.status !== 0) { console.error(`the loop test stopped (code ${res.status}); nothing more is run.`); process.exit(res.status || 1); }
  const file = fs.readdirSync(out).filter((f) => f.startsWith(`loop-test-think-${mode}-`) && f.endsWith('.json')).map((f) => path.join(out, f)).sort().at(-1);
  runs.push({ mode, round: r + 1, mins: (Date.now() - t0) / 60000, results: JSON.parse(fs.readFileSync(file, 'utf8')) });
}

const sum = (rs, f) => rs.reduce((a, x) => a + f(x), 0);
const row = (mode) => {
  const rs = runs.filter((x) => x.mode === mode).flatMap((x) => x.results), n = rs.length;
  const th = sum(rs, (x) => x.think.thinking), sk = sum(rs, (x) => x.think.skipped), later = sum(rs, (x) => x.think.laterSkipped), laterN = sum(rs, (x) => Math.max(0, x.think.thinking - 1));
  const pc = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
  return `| ${mode} | ${sum(rs, (x) => (x.needs ? 1 : 0))}/${n} | ${sum(rs, (x) => (x.answered ? 1 : 0))}/${n} | ${sk}/${th} (${pc(sk, th)}) | ${later}/${laterN} (${pc(later, laterN)}) | ${sum(rs, (x) => x.think.wrote).toLocaleString('en')} | ${sum(rs, (x) => x.think.read).toLocaleString('en')} | ${(sum(rs, (x) => x.steps) / Math.max(1, n)).toFixed(1)} | ${sum(runs.filter((x) => x.mode === mode), (x) => x.mins).toFixed(1)} |`;
};
const lines = [`# Qwen 4 thinking sent back (#202), ${new Date().toISOString().slice(0, 16)}`, '',
  `Brain: ${path.basename(model)}. Engine: ${llama}. Effort ${o.effort}, chat memory ${o.ctx}. The loop test's ${runs[0]?.results.length || 0} jobs with several steps, ${o.rounds} round(s) each way; replies not capped.`, '',
  '| Thinking sent back | Jobs done | Answered | Steps that skipped thinking | ...after the first step | Tokens written | Tokens read | Steps per job | Minutes |', '|---|---|---|---|---|---|---|---|---|',
  row('off'), row('on'), '', 'Per job (off -> on): done, skipped/thinking steps, tokens written', '',
  ...(runs.find((x) => x.mode === 'off')?.results || []).map((a, i) => { const b = runs.find((x) => x.mode === 'on')?.results[i];
    return `- "${a.text}": ${a.needs ? 'done' : 'miss'} ${a.think.skipped}/${a.think.thinking} ${a.think.wrote} -> ${b?.needs ? 'done' : 'miss'} ${b?.think.skipped}/${b?.think.thinking} ${b?.think.wrote}`; })];
const file = path.join(out, 'think-back-ab.md');
fs.writeFileSync(file, lines.join('\n') + '\n');
console.log('\n' + lines.join('\n') + `\n\nReport: ${file}`);
