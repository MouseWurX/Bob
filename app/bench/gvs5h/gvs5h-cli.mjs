// Bob's GVS5H port (src/gvs5h.js) on one problem, for the paper's own benchmark driver (bob_bench.py).
// Reads one JSON object on stdin: { problem, kind: 'code'|'math', tests: [{ input, output, testtype }], ws }.
// Talks to any OpenAI-style server (Lamplight's llama-server): GVS5H_URL (default http://127.0.0.1:8080), GVS5H_MODEL.
// GVS5H_THINK: 'paper' (the default: reasoning on for every call, as the paper ran) or 'bob' (the manager and the
// brainstorm think, the worker, finisher and cut-off summary don't: Bob's rule).
// No reply cap (the server's chat memory is the only limit) and no time limit on a call.
// Writes one JSON line on stdout: { answer, calls, truncated, finish, iters, stop, ws }.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { runGvs5h, CODE_SPEC, MATH_SPEC, Ledger, gvs5hThink } from '../../src/gvs5h.js';

const URL0 = (process.env.GVS5H_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const MODEL = process.env.GVS5H_MODEL || 'local';
const THINK = process.env.GVS5H_THINK === 'bob' ? 'bob' : 'paper';
const PY = process.env.GVS5H_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const input = JSON.parse(await new Promise((ok) => { let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', () => ok(s)); }));
const spec = input.kind === 'math' ? MATH_SPEC : CODE_SPEC;

async function ask({ role, messages, temperature }) {
  const think = gvs5hThink(role, { paper: THINK === 'paper' });
  const body = { model: MODEL, messages, temperature, stream: false, chat_template_kwargs: { enable_thinking: think !== false } };
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${URL0}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok || !out.choices?.length) throw new Error(`HTTP ${res.status}: ${JSON.stringify(out.error || out).slice(0, 200)}`);
      const c = out.choices[0], msg = c.message || {};
      const reasoning = msg.reasoning_content || msg.reasoning || '';
      // As the paper's own client does (orchestrator.py openai_chat): an empty reply with reasoning counts as the reasoning.
      const content = msg.content || reasoning || '';
      return { content, reasoning, finish: c.finish_reason === 'length' ? 'length' : c.finish_reason, promptTokens: out.usage?.prompt_tokens, completionTokens: out.usage?.completion_tokens };
    } catch (e) {
      if (attempt >= 4) throw e;
      process.stderr.write(`[gvs5h-cli] ${role}: ${e.message}; trying again (${attempt})\n`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// The paper's tester (multiagent.py _run_samples): the stdin public tests, 10 s each, stripped stdout compared.
function runOne(file, stdin) {
  return new Promise((ok) => {
    const ch = spawn(PY, [file], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '', err = '', done = false;
    const t = setTimeout(() => { if (!done) { done = true; try { ch.kill(); } catch {} ok({ got: '<timed out (>10s)>' }); } }, 10000);
    ch.stdout.on('data', (d) => { out += d; }); ch.stderr.on('data', (d) => { err += d; });
    ch.on('error', (e) => { if (!done) { done = true; clearTimeout(t); ok({ got: `<error: ${e.message}>` }); } });
    ch.on('close', (code) => { if (done) return; done = true; clearTimeout(t); let got = out.replace(/\r\n/g, '\n').trim(); if (code !== 0 && !got) got = `<runtime error: ${err.slice(0, 200)}>`; ok({ got }); });
    ch.stdin.end(stdin || '');
  });
}
async function runSamples(ws) {
  const code = ws.read('solution.py');
  const tests = (input.tests || []).filter((t) => /stdin/i.test(String(t.testtype || '')));
  if (!code.trim() || !tests.length) return { ran: false };
  const file = ws.file('solution.py');
  let passed = 0, fail = null;
  for (const t of tests) {
    const exp = String(t.output || '').replace(/\r\n/g, '\n').trim();
    const { got } = await runOne(file, t.input || '');
    if (got === exp) passed++;
    else if (!fail) fail = { input: String(t.input || '').slice(0, 600), expected: exp.slice(0, 400), got: String(got).slice(0, 400) };
  }
  return { ran: true, passed, total: tests.length, fail };
}

const ws = new Ledger(path.resolve(input.ws));
const r = await runGvs5h({ problem: input.problem, spec, ask, runSamples: spec.kind === 'code' ? runSamples : null, ws, log: (m) => process.stderr.write(`    ${m}\n`), meta: { model: MODEL, think: THINK, port: 'bob' } });
process.stdout.write(JSON.stringify({ answer: r.answer, calls: r.calls, truncated: r.truncated, finish: r.finish, iters: r.iters, stop: r.stop, ws: ws.dir }) + '\n');
