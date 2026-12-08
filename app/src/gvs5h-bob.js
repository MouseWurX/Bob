// Magnus and Maximus as the GVS5H paper (gvs5h.js, maximus-judge.js) inside Bob's chat. Off unless switched on
// (Settings, How Bob works, "Magnus and Maximus by the GVS5H paper"; cfg.gvs5hEffort). With it on:
//   Magnus   one GVS5H run on the main brain: plan, brainstorm, manager, worker rounds, tester, finisher.
//   Maximus  the same run, then a judge from a different model family reads the whole job record. A fail sends the
//            job back for another GVS5H run with the judge's findings. Real tests beat the judge.
// Where Bob differs from the paper, and why (each said in Help too):
//   - The worker can use Bob's tools (the paper's worker only writes one Python program). Bob's jobs need files.
//   - The tester runs the project's own tests (the paper runs public sample inputs). Through run_command, so the usual
//     approval rules apply.
//   - Thinking: the manager and the brainstorm think at medium; the worker, finisher and cut-off summary don't (the
//     owner's rule: thinking is for planning, never at its maximum). The paper had reasoning on for every role.
//   - The problem the team gets is this turn's ask, with the recent chat above it for context.
import fs from 'node:fs';
import path from 'node:path';
import { runGvs5h, jobSpec, Ledger, gvs5hThink, slug } from './gvs5h.js';
import { runMaximus, pickJudge, JUDGE_SYSTEM, judgeUser, JUDGE_ANSWER_ROOM, familyKey } from './maximus-judge.js';
import { cleanEffort, draftBrain } from './moot.js';
import { modelFor } from './sessions.js';
import { soloLedger } from './solo-effort.js';
import { testCommandFor } from './job-helps.js';
import { findTool, runTool } from './llama-tools.js';
import { gatherBrains } from './self-work.js';
import { catalogFileFor } from './llamacpp.js';
import { brainBillions } from './bob-net-check.js';
import { ggufInfo } from './gguf.js';
import { newMsgId } from './chats.js';

export const gvs5hOn = (cfg) => cfg?.gvs5hEffort === true;
// 'magnus' or 'maximus' for the owner's own jobs at High or Max; null otherwise (side jobs and guests keep their way).
export function gvs5hLevel(cfg, job) {
  if (!gvs5hOn(cfg) || !job || job.side || job.guest) return null;
  const e = cleanEffort(job.effort);
  return e === 'high' ? 'magnus' : e === 'extreme' ? 'maximus' : null;
}
export const gvs5hOpening = (level) => (level === 'maximus'
  ? '🛰 Maximus: a GVS5H team works it (manager, workers, tests), then a judge from another brain family checks the whole job. A fail goes back to the team.'
  : '🛰 Magnus: a GVS5H team works it: a manager plans and hands out tasks, workers do them one at a time, tests check, a finisher writes it up.');

const CHAT_ROOM = 6000; // characters of the earlier chat put above the ask, for context
// The problem the GVS5H team gets: the ask, with the recent chat above it (Bob's chats carry on; the paper's
// problems are each complete on their own).
export function teamProblem(msgs, text) {
  const said = (msgs || []).filter((m) => (m.role === 'user' || (m.role === 'assistant' && !m.tool_calls?.length)) && !m.hidden && String(m.content || '').trim());
  let room = CHAT_ROOM; const kept = [];
  for (const m of said.slice().reverse()) {
    const line = `${m.role === 'user' ? 'User' : 'Bob'}: ${String(m.content).replace(/\s+/g, ' ').trim()}`;
    if (line.length > room) break;
    kept.unshift(line); room -= line.length;
  }
  return `${kept.length ? `### Conversation so far (for context)\n${kept.join('\n')}\n\n### The ask\n` : ''}${String(text || '').trim()}`;
}

const READS = new Set(['read_file']), CHANGES = new Set(['edit_file', 'write_file']);
const CODE_EXT = /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|kts|cs|cpp|cc|c|h|hpp|rb|php|swift|dart|lua|scala|ex|exs|vue|svelte)$/i;
// Files a worker's run read and changed, from its own tool calls.
export function filesTouched(msgs) {
  const out = new Map();
  for (const m of msgs || []) for (const c of m.tool_calls || []) {
    const name = String(c.function?.name || '');
    let a = c.function?.arguments; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = {}; } }
    const p = a?.path || a?.file;
    if (!p || !(READS.has(name) || CHANGES.has(name))) continue;
    const was = out.get(p);
    out.set(p, { path: p, how: CHANGES.has(name) || was?.how === 'changed' ? 'changed' : 'read' });
  }
  return [...out.values()];
}
export const testsPassed = (text) => /Finished with exit code 0\b/.test(String(text || ''));

// Methods of the Brain class.
export const gvs5hParts = {
  // The brain the team runs on, and the chat memory it already has (no reload between the team's calls).
  async gvs5hBrain(job) {
    const b = draftBrain(this.cfg, job.effort) || modelFor(this.cfg, 'bob');
    const model = b.model;
    const ctx = this.engine?.current === model && this.engine.currentCtx ? this.engine.currentCtx : await this.fitCtx(model, b.ctx ?? null);
    return { model, ctx };
  },
  // A count of `text` in `model`'s own tokens: the engine's /tokenize when that brain is the one running, otherwise
  // llama-tokenize reading only the brain file's word list. null when neither can count it (never a guess).
  async gvs5hCount(model, text, dir, signal) {
    if (this.engine?.current === model && this.engine.url) {
      try {
        const res = await fetch(this.engine.url + '/tokenize', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: text }), signal: AbortSignal.timeout(60e3) });
        const n = res.ok ? (await res.json())?.tokens?.length : 0;
        if (n > 0) return n;
      } catch {}
    }
    const tool = findTool(this.cfg, 'tokenize');
    if (!tool.found) return null;
    let gguf; try { gguf = this.engine.resolve(model).gguf; } catch { return null; }
    const f = path.join(dir, `judge-count-${slug(model)}.txt`);
    fs.writeFileSync(f, text);
    try {
      const r = await runTool(tool.path, ['-m', gguf, '-f', f, '--ids', '--show-count', '--log-disable'], { signal });
      const m = /Total number of tokens:\s*(\d+)/.exec(`${r.out}\n${r.err}`);
      return m ? Number(m[1]) : null;
    } catch { return null; } finally { try { fs.rmSync(f, { force: true }); } catch {} }
  },
  // The chat memory a brain loads with on this computer, and whether it fits (measured, not guessed).
  async gvs5hRoom(model, need) {
    const max = await this.engine.maxCtx?.(model).catch?.(() => null) ?? null;
    if (!(max > need)) return { ctx: max || 0, fits: false };
    const ctx = await this.fitCtx(model, max);
    const r = await Promise.resolve(this.engine.roomFor?.(model, Math.min(ctx, roundUp(need)))).catch(() => null);
    return { ctx, fits: r?.fits === true };
  },
  // Every brain on this computer that could judge, with its size and family.
  gvs5hCandidates() {
    let list = [];
    try { list = gatherBrains(this.cfg, { catalogFile: (id) => catalogFileFor(this.cfg, id) }).filter((b) => b.here); } catch {}
    return list.map((b) => {
      let info = {}; try { info = ggufInfo(this.engine.resolve(b.id).gguf) || {}; } catch {}
      return { model: b.id, name: b.name, info, billions: brainBillions(b.name) || brainBillions(b.id) || null };
    });
  },

  // One GVS5H job (Magnus) or GVS5H plus the judge (Maximus) for this turn. Puts the ask and the answer in msgs.
  async gvs5hTurn(level, { msgs, text, emit, signal, job, sessionId, out }) {
    const user = { role: 'user', content: text, at: Date.now(), id: newMsgId() };
    const problem = teamProblem(msgs, text);
    msgs.push(user);
    if (!job?.guest) emit({ type: 'asked', id: user.id });
    const say = (t) => emit({ type: 'announce', text: t });
    const log = (t) => this.log('effort', `GVS5H ${t}`);
    const root = path.join(this.cfg.dataDir || this.cfg.agentDir || '.', 'gvs5h', `${new Date().toISOString().replace(/[:.]/g, '-')}-${slug(text)}`);
    const { model, ctx } = await this.gvs5hBrain(job);
    await this.ensureModel(model, emit, signal, 'bob', { cpu: false, ctx });
    // The team's calls with no tools: plan, brainstorm, manager, cut-off summary.
    const ask = async ({ role, messages, temperature }) => {
      let reasoning = '';
      const r = await this.chatSafe({ model, messages, signal, cpu: false, think: gvs5hThink(role), ctx, temperature, onThink: (x) => { reasoning += x; } }, { emit, who: 'bob' });
      return { content: String(r?.content || ''), reasoning, finish: r?.cut ? 'length' : null };
    };
    let lastFiles = [], allFiles = new Map();
    // The worker and the finisher: Bob's own loop, fresh chat, his tools, no thinking.
    const worker = async ({ system, user: ask2, role }) => {
      const fresh = [];
      const keep = (ev) => (ev?.type === 'asked' ? undefined : emit(ev));
      Object.assign(job, { soloStep: system, soloAgain: false, soloPhase: null, soloNoTools: false, gvs5hThink: false });
      const wOut = {};
      try { await this.runOn(fresh, ask2, keep, signal, [], job, sessionId, wOut); }
      finally { Object.assign(job, { soloStep: '' }); delete job.gvs5hThink; }
      if (wOut.ctx) out.ctx = wOut.ctx; // the turn's record and approvals carry on from the last worker
      lastFiles = filesTouched(fresh);
      for (const f of lastFiles) { const was = allFiles.get(f.path); allFiles.set(f.path, { ...f, how: was?.how === 'changed' ? 'changed' : f.how }); }
      const said = [...fresh].reverse().find((m) => m.role === 'assistant' && !m.tool_calls?.length && String(m.content || '').trim());
      log(`${role}: ${lastFiles.length} file(s) touched`);
      return { content: String(said?.content || ''), steps: soloLedger(fresh).split('\n').filter(Boolean) };
    };
    // The tester: the project's own tests after a worker changed code, through run_command (approval as usual).
    const runSamples = async () => {
      const code = lastFiles.filter((f) => f.how === 'changed' && CODE_EXT.test(f.path)).at(-1);
      const t = code ? testCommandFor(code.path) : null;
      if (!t || !out.ctx || (this.usable && !this.usable('run_command'))) return { ran: false };
      const r = await this.runTool('run_command', { cmd: t.cmd, args: t.args, cwd: t.root, why: 'Magnus tester: run the project\'s tests' }, out.ctx).catch((e) => ({ text: `It didn't start: ${e.message}` }));
      const said = typeof r === 'string' ? r : String(r?.text ?? '');
      if (/^It didn't start|said no/i.test(said)) return { ran: false };
      const ok = testsPassed(said);
      return { ran: true, passed: ok ? 1 : 0, total: 1, ...(ok ? {} : { fail: { input: `${t.cmd} ${t.args.join(' ')} (in ${t.root})`, expected: 'all tests pass', got: said.slice(-400) } }), name: `${t.cmd} ${t.args.join(' ')}`, output: said };
    };
    const spec = jobSpec(this.cfg.userName || 'the user');
    const team = async (task, dir) => {
      const r = await runGvs5h({ problem: task, spec, ask, worker, runSamples, ws: new Ledger(dir), log, signal, meta: { model, level } });
      const files = [...allFiles.values()].map((f) => { let t = ''; try { t = fs.readFileSync(f.path, 'utf8').replace(/\r\n/g, '\n'); } catch (e) { t = `(couldn't read it now: ${e.code || e.message})`; } return { ...f, text: t }; });
      return { ...r, files };
    };

    let answer = '', lines = [];
    if (level === 'magnus') {
      const r = await team(problem, root);
      answer = r.answer;
      lines.push(`${r.iters} worker round${r.iters === 1 ? '' : 's'}, ${r.calls} brain calls${r.stop === 'done' ? ', manager signed off' : r.stop === 'repeat' ? ', stopped: the manager gave the same task twice' : r.stop === 'budget' ? ', used all 10 rounds' : ''}${r.finalized ? ', finisher wrote it up' : ''}${r.tests.length ? `, tests ${r.tests.at(-1).passed === r.tests.at(-1).total ? 'pass' : 'FAIL'}` : ''}`);
    } else {
      const worker0 = { model, info: (() => { try { return ggufInfo(this.engine.resolve(model).gguf) || {}; } catch { return {}; } })(), billions: brainBillions(model) };
      let noJudge = null;
      const res = await runMaximus({
        task: problem, signal, log,
        gvs: ({ task, round }) => team(task, path.join(root, `round-${round}`)),
        judge: async (record, r) => {
          const p = await pickJudge({ worker: worker0, candidates: this.gvs5hCandidates(), record: JUDGE_SYSTEM + '\n' + judgeUser(record), count: (m, t) => this.gvs5hCount(m, t, root, signal), room: (m, need) => this.gvs5hRoom(m, need) });
          fs.writeFileSync(path.join(r.ws.dir, 'judge-pick.json'), JSON.stringify(p, null, 2));
          if (!p.pick) { noJudge = p; throw new Error('no judge fits'); }
          say(`⚖ Judge: ${p.pick.name || p.pick.model} (${p.pick.family}, the worker is ${p.family}); it reads the whole job, ${p.need.toLocaleString()} tokens with its answer.`);
          const jctx = Math.min(p.pick.ctx, roundUp(p.need));
          await this.ensureModel(p.pick.model, emit, signal, 'reviewer', { cpu: false, ctx: jctx });
          const reply = await this.chatSafe({ model: p.pick.model, messages: [{ role: 'system', content: JUDGE_SYSTEM }, { role: 'user', content: judgeUser(record) }], signal, cpu: false, think: 'medium', ctx: jctx }, { emit, who: 'reviewer' });
          fs.writeFileSync(path.join(r.ws.dir, 'judge.md'), String(reply?.content || ''));
          await this.ensureModel(model, emit, signal, 'bob', { cpu: false, ctx }); // the team's brain back for the next round
          return String(reply?.content || '');
        }
      }).catch((e) => { if (noJudge) return { noJudge }; throw e; });
      if (res.noJudge) {
        // The record is never cut to fit a judge: the work is given as Magnus would, and the chat says why.
        const r1 = new Ledger(path.join(root, 'round-1'));
        answer = r1.read('answer.md');
        lines.push(`no judge fits on this computer, so this wasn't judged: ${res.noJudge.ruled.slice(0, 4).map((x) => `${x.model}: ${x.why}`).join('; ')}`);
      } else {
        answer = res.result.answer;
        const n = res.rounds.length;
        lines.push(`${n} GVS5H round${n === 1 ? '' : 's'}; judge ${res.stop === 'pass' ? 'passed it' : 'still not happy: the same findings or answer came back twice, so it stopped there'}`);
        if (res.stop !== 'pass') lines.push(`Not happy with: ${res.rounds.at(-1).findings.slice(0, 600)}`);
      }
    }
    if (!String(answer).trim()) answer = 'The team finished without writing a result. The full record is in the job folder below.';
    const minutes = `🛰 **${level === 'maximus' ? 'Maximus' : 'Magnus'} (GVS5H):** ${lines.join('. ')}. Job record: ${root}`;
    msgs.push({ role: 'assistant', content: answer });
    msgs.push({ role: 'assistant', content: minutes, moot: 'minutes' }); // shown under the answer (clean-answer.js)
    emit({ type: 'token', text: answer });
    return { rounds: [], minutes, root };
  }
};

const roundUp = (n, step = 4096) => Math.ceil((Number(n) * 1.05) / step) * step;
export { familyKey, JUDGE_ANSWER_ROOM };
