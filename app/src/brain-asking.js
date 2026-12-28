// Talking to the brain safely and asking the person: retries, Make another picture?, approval cards, questions, and
// what happens when something throws. Methods of the Brain class. Split out of brain.js.
import crypto from 'node:crypto';
import { bigSession, chatBrain, sameModel } from './brain-mode.js';
import { turnNow } from './turn-log.js';
import { guppiNotesOn, guppiListener } from './guppi-notes.js'; // Nov 23: GUPPI's records in the chat, display only
import { traced, engineAttrs, lastAsked } from './trace-log.js'; // Nov 16 Monitoring log
import { carryOnTokens, engineFailKind, backoffMs, causeLine, pause } from './retry.js';
import { memoryFailure } from './engine-care.js';
import { todayOn } from './hands-settings.js';
import { awakeTimeout, timersFor } from './hang-guard.js';
import { noteWait } from './loop-guard.js';
import { saveSettings } from './config.js';
import { pickedCtx, GAMING_CTX } from './model-ctx.js';
import { gaming, brainDefaults, BIGGEST_STEPS } from './sessions.js';
import { cleanWalk, walkResult, WALK_TIMEOUT_MS } from './walk.js'; // Dec 10 2026 Wizard card
import { MORE_SECONDS, thinkStream, fitContext, TOO_LONG, APPROVAL_TIMEOUT_MS, UNCAUGHT_QUIET_MS } from './brain-words.js';
import { apuRoom, APU_MIN_CTX, memGrowCtx } from './brain-lanes.js';

// Nov 22: the engine's "exceeds the available context size" in plain words, so the chat says why instead of staying empty.
export function tooLongError(e, ctx) {
  const asked = Number(String(e?.message).match(/\((\d+) tokens\)/)?.[1]) || 0;
  const err = new Error(`That's more than this brain can hold in its chat memory right now (${asked ? `about ${asked} tokens, with room for ${ctx}` : `room for ${ctx} tokens`}). Try a shorter paste or split it into parts, or start a new chat, or free some memory and ask again.`);
  err.code = 'too_long'; err.cause = e;
  return err;
}

// Methods of the Brain class, put on it in its main file with the same rules as the methods written inside it.
export const askingParts = {
  // ---------- "Make another picture?" ----------
  // After a picture shown without the brain coming back, the chat box asks for 10 seconds. Yes: the picture engine
  // stays loaded for the next one (another full grace, 2 minutes or the idle time). No, no answer, or a new job: the
  // picture engine lets go and the quick brain comes back. Only when the engine is really still loaded.
  offerMore(sessionId, kind = 'image') {
    if (!this.painter?.alive?.()) return null;
    this.endMore(null, 'replaced');
    const id = crypto.randomUUID();
    const seconds = MORE_SECONDS;
    const timer = setTimeout(() => this.answerMore(id, false, 'no answer'), seconds * 1000);
    timer.unref?.();
    this.morePictures = { id, sessionId, timer, asked: true };
    this.broadcast({ type: 'more-pictures', id, sessionId, seconds, kind: kind === 'video' ? 'video' : 'image' });
    this.log('painter', 'asked "make another?"');
    return id;
  },
  // more: true (Yes), false (No). how: 'click', 'no answer', 'new job'. Returns false for an old or unknown card.
  answerMore(id, more, how = 'click') {
    const m = this.morePictures;
    if (!m || !id || m.id !== id || !m.asked) return false;
    clearTimeout(m.timer);
    this.broadcast({ type: 'more-pictures-done', id: m.id, sessionId: m.sessionId, more: Boolean(more) });
    this.log('painter', `"make another?": ${more ? 'yes' : 'no'} (${how})`);
    if (more) {
      // Held for the next picture: a fresh grace on the engine, and the brain stays away until then.
      this.painter?.armIdle?.();
      const until = setTimeout(() => this.endMore(m.id, 'grace over'), this.painter?.graceMs?.() || 120000);
      until.unref?.();
      this.morePictures = { id: m.id, sessionId: m.sessionId, timer: until, asked: false };
      return true;
    }
    this.endMore(m.id, how);
    return true;
  },
  // Let go of the picture engine and bring the brain back (No, no answer, Yes's grace over).
  endMore(id, why) {
    const m = this.morePictures;
    if (!m || (id && m.id !== id)) return;
    clearTimeout(m.timer);
    this.morePictures = null;
    if (m.asked) this.broadcast({ type: 'more-pictures-done', id: m.id, sessionId: m.sessionId, more: false });
    if (why === 'replaced' || why === 'new job') return; // the next job loads what it needs through the gate
    (async () => {
      if (this.turns.size) return;
      await this.painter?.unload?.('done making pictures').catch?.(() => {});
      if (!this.turns.size && !bigSession(this.cfg)) await this.wake('back to the quick brain after pictures');
      this.broadcast({ type: 'brain' });
    })().catch(() => {});
  },
  // The brain a job falls back to when another brain won't load.
  fallbackBrain() { return chatBrain(this.cfg); },
  // A chat call that survives the engine dropping out mid-answer: the brain is loaded again and the call made once more.
  async chatSafe(opts, { emit, who = 'bob' } = {}) {
    // 1.5.53: while a "Bob's thinking" window is open, his thinking streams to it, a few times a second (never saved).
    const mind = emit && this.mindWatchers?.() ? thinkStream(emit, who, opts.model) : null;
    // The tool record (tool-record.js): the end of this reply's thinking, word for word, for the calls it makes. Kept on
    // the turn only (the record keeps the last 800 characters of it with each call).
    { const t = turnNow(); if (t?.ctx) { const tail = (t.ctx.lastThought = { text: '' }); const push = mind?.push; opts = { ...opts, onThink: (x) => { tail.text = (tail.text + x).slice(-2000); push?.(x); } }; } else if (mind) opts = { ...opts, onThink: mind.push }; }
    // Reliability 221: a brain that loaded with a smaller chat memory (memory was short) is fitted to what it really has.
    if (!opts.beside && opts.ctx) { const real = this.engine?.realCtx?.(opts.model, opts.ctx, opts.cpu); if (real && real !== opts.ctx) opts = { ...opts, ctx: real }; }
    const per = this.engine?.charsPerToken?.(opts.model) || 3; // item 3: the brain's own figure once known
    // Nov 22 (the Conductor's memory job): a chat memory shortened so Windows keeps its share grows as the chat does
    { const cut = !opts.beside && this.memCut?.get(opts.model);
      if (cut && opts.ctx === cut.ctx) {
        const tokens = opts.messages.reduce((a, m) => a + Math.ceil(String(m.content ?? '').length / per) + 8, 0) + (opts.tools ? Math.ceil(JSON.stringify(opts.tools).length / per) : 0);
        const next = memGrowCtx(this, opts.model, cut, tokens);
        if (next) { this.log('model', `${opts.model}: the chat grew, so its chat memory grows from ${cut.ctx} to ${next} (there's room, and Windows keeps its share)`); cut.ctx = next; if (next >= cut.want) this.memCut.delete(opts.model); opts = { ...opts, ctx: next }; }
        else if (tokens > cut.ctx * 0.75 && cut.said !== cut.ctx) { cut.said = cut.ctx; this.log('model', `${opts.model}: the chat is long for its ${cut.ctx} chat memory, but there isn't room to grow it now, so older tool results are shortened`); }
      } }
    let fitted = fitContext(opts.messages, opts.ctx, opts.tools, 0.75, per);
    // Nov 24: about to cut on a guess, so ask the running engine for the exact count first (countChars)
    if (fitted !== opts.messages && !opts.beside && this.engine?.countChars) {
      const exact = await this.engine.countChars(opts.model, opts.messages, opts.tools).catch(() => 0);
      if (exact > 0) fitted = fitContext(opts.messages, opts.ctx, opts.tools, 0.75, exact);
    }
    if (fitted !== opts.messages) { this.log('chat', `shortened tool results so the chat fits in ${opts.model}'s memory (${opts.ctx} tokens)`); opts = { ...opts, messages: fitted }; }
    { const t = turnNow(); if (t) t.asks++; } // item 246: steps per job
    // Nov 23: GUPPI's records (guppi-notes.js) go to the window and on the turn, never to a brain
    const guppiBy = !opts.beside && emit && this.engine && guppiNotesOn(this.cfg) ? guppiListener(emit, turnNow()) : null;
    if (guppiBy) this.engine.guppiSay = guppiBy;
    try { const r = await this.chatRetry(opts, { emit, who }); this.engineNotes(emit); return r; }
    catch (e) {
      // Still too long (the guess at token counts was low): once more, with every tool result cut harder.
      if (opts.signal?.aborted || !TOO_LONG.test(String(e?.message)) || !(Number(opts.ctx) > 0)) throw e;
      // Nov 22 (the Go test: a 12K paste into an 8K chat memory gave an empty reply): a chat memory shortened so Windows
      // keeps its share grows to what this chat needs, up to the size picked, even when memory is tight. The estimate
      // never stops a load: if it really runs out, the brain loads again with less, as always.
      const asked = Number(String(e.message).match(/\((\d+) tokens\)/)?.[1]) || 0;
      const cut = !opts.beside && this.memCut?.get(opts.model);
      if (cut && opts.ctx === cut.ctx && cut.ctx < cut.want && asked > 0) {
        let next = cut.ctx;
        while (next < cut.want && next * 0.9 < asked) next = Math.min(cut.want, next * 2);
        if (next * 0.9 >= asked || next === cut.want) {
          this.log('model', `${opts.model}: the chat (${asked} tokens) didn't fit in its ${cut.ctx} chat memory, so it grows to ${next} even with memory tight (if it runs out, it loads again with less)`);
          cut.ctx = next; if (next >= cut.want) this.memCut.delete(opts.model);
          const grown = { ...opts, ctx: next, messages: fitContext(opts.messages, next, opts.tools, 0.75, per) };
          try { return await this.chatRetry(grown, { emit, who }); }
          catch (e2) { if (grown.signal?.aborted || !TOO_LONG.test(String(e2?.message))) throw e2; e = e2; opts = grown; }
        }
      }
      // Dec 6 (the owner: Qwen 4 stopped with "more than this brain can hold"): cut the tool results harder, and if that's
      // not enough, leave the oldest messages out of what's sent (the saved chat keeps them), so the job goes on.
      const tighter = fitContext(opts.messages, opts.ctx, opts.tools, 0.4, per, { dropShare: 0.6 });
      if (tighter === opts.messages) throw tooLongError(e, opts.ctx);
      this.log('chat', `the brain said the chat was too long (${String(e.message).slice(0, 120)}); cut the tool results harder${tighter.length < opts.messages.length ? ` and left the ${opts.messages.length - tighter.length} oldest messages out` : ''}, and asked again`);
      if (tighter.length < opts.messages.length) emit?.({ type: 'announce', text: 'This chat got longer than my memory holds, so I left the oldest messages out and carried on. They are still in the chat.' });
      try { return await this.chatRetry({ ...opts, messages: tighter }, { emit, who }); }
      catch (e3) { if (opts.signal?.aborted || !TOO_LONG.test(String(e3?.message))) throw e3; throw tooLongError(e3, opts.ctx); }
    }
    finally { mind?.flush(); if (guppiBy && this.engine.guppiSay === guppiBy) this.engine.guppiSay = null; }
  },
  // Items 193-195, 201 (retry.js): a call that fails for a reason a second try can fix goes again.
  //   busy (503, "loading model"): wait a little longer each time, with a bit of randomness, and ask again (3 tries)
  //   dropped out, or out of memory: load the brain again and ask once more
  //   that failed too: the next brain that fits takes the job, once, and says so
  // The words already shown stay on screen: the retry's words that repeat them aren't shown twice (carryOnTokens).
  async chatRetry(opts, { emit, who }) {
    const ledger = this.gate.ledgerOf(opts.signal);
    let shown = '';
    const mine = opts.onToken;
    const record = (o) => (mine ? { ...o, onToken: (t) => { shown += t; mine(t); } } : o);
    const again = (o) => {
      if (!mine || !shown) return { o: record(o), fin: () => {} };
      const was = shown;
      const c = carryOnTokens(was, (t) => { shown += t; mine(t); }, (n) => { shown = shown.slice(0, Math.max(0, shown.length - n)); emit?.({ type: 'token-undo', chars: n }); });
      shown = was; // what's on screen now; carryOnTokens adds only what's new
      return { o: { ...o, onToken: c.onToken }, fin: () => c.finish() };
    };
    // Monitoring log (trace-log.js): each engine request is one span: the brain's name, time, tokens and speed.
    const chat = (o) => traced('engine', o.model, () => this.engine.chat(o), (r, span) => engineAttrs(this.engine.lastStats, span, r, o.messages), { signal: opts.signal, before: { asked: lastAsked(o.messages) } });
    const call = async (o) => { const r = again(o); try { return await chat(r.o); } finally { r.fin(); } };
    let model = opts.model;
    let lastErr = null;
    for (let busy = 0; ; ) {
      try { return await (lastErr ? call({ ...opts, model }) : chat(record(opts))); }
      catch (e) {
        if (opts.signal?.aborted) throw e;
        const kind = engineFailKind(e);
        if (kind !== 'busy' || busy >= 2) { lastErr = e; break; }
        busy++;
        const wait = backoffMs(busy - 1, { base: 1500 });
        this.log('handoff', `${model} is busy (${causeLine(e).slice(0, 160)}); asking again in ${Math.round(wait / 100) / 10} s`);
        ledger?.step('retry', { what: model, why: e.message, attempt: busy + 1 }).done();
        await pause(wait, opts.signal);
        lastErr = e;
      }
    }
    const e = lastErr;
    let kind = engineFailKind(e);
    // Nov 12 (Legion Go): the reply only said it failed, or that its batch was out of step, but the engine's own last
    // words say it ran out of memory (vk::Device::allocateMemory): that is an out-of-memory failure.
    if (kind !== 'memory' && kind !== 'busy' && this.cfg.sharedGraphics === true && memoryFailure(this.engine.lastWords?.() || '')) kind = 'memory';
    let alive = true;
    try { alive = await this.engine.isLoaded(model, { cpu: opts.cpu, ctx: opts.ctx, beside: opts.beside }); } catch { alive = false; }
    if (alive && kind !== 'dropped' && kind !== 'memory' && kind !== 'state') throw e;
    this.log('handoff', `${model} ${kind === 'memory' ? 'ran out of memory' : kind === 'state' ? 'lost its place in the chat' : 'dropped out'} mid-answer (${causeLine(e).slice(0, 200)}); loading it again`);
    ledger?.step('retry', { what: model, why: e.message }).done();
    this.setState('loading', 'My brain dropped out; loading it again', model);
    emit?.({ type: 'retry-note', text: 'My brain dropped out there. Loading it again and carrying on.' });
    // Nov 12 (apu-fit.js): on built-in graphics the next load uses less memory (less on the graphics, then a shorter
    // chat memory), and the brain keeps that. An engine out of step starts fresh, without reusing its old reading.
    if (kind === 'memory' && !opts.beside) this.engine.apuStepDown?.(model, { cpu: opts.cpu, ctx: opts.ctx, why: causeLine(e) });
    if (kind === 'state' && !opts.beside && this.engine.noReuse && !this.engine.noReuse.has(model)) { this.engine.noReuse.add(model); this.log('handoff', `${model}: starting its engine fresh without reusing its earlier reading of the chat (until Bob restarts)`); }
    if (kind === 'memory' || kind === 'state') await this.engine.unload?.(model, { cpu: opts.cpu, ...(opts.beside ? { beside: true } : {}) })?.catch?.(() => {});
    const load = (m, o) => this.ensureModel(m, emit || (() => {}), opts.signal, who, o);
    model = (await load(model, { cpu: opts.cpu, ctx: opts.ctx, ...(opts.beside ? { beside: true } : {}) })) || model;
    // A shorter chat memory than before: the chat is fitted to it again.
    let again2 = { ...opts, model };
    const real = !opts.beside && opts.ctx ? this.engine?.realCtx?.(model, opts.ctx, opts.cpu) : null;
    if (real && real < opts.ctx) again2 = { ...again2, ctx: real, messages: fitContext(opts.messages, real, opts.tools, 0.75, this.engine?.charsPerToken?.(model) || 3) };
    try { return await call(again2); }
    catch (e2) {
      if (opts.signal?.aborted || !engineFailKind(e2)) throw e2;
      // Item 201: this brain keeps failing the job. The next brain that fits takes it, once, and says so.
      const next = !opts.beside && !ledger?.brainMoved ? this.fallbackBrain() : null;
      if (!next?.model || sameModel(next.model, model)) throw e2;
      if (ledger) ledger.brainMoved = true;
      ledger?.step('fallback', { from: model, to: next.model, why: e2.message }).done();
      this.log('handoff', `${model} failed twice in this job (${causeLine(e2).slice(0, 160)}); ${next.model} takes it over`);
      // A new brain writes its own answer: the half one on screen is taken back first, so nothing shows twice.
      if (shown) { emit?.({ type: 'token-undo', chars: shown.length }); shown = ''; }
      emit?.({ type: 'announce', text: `My ${this.brainLabel(model, who)} kept failing on this, so my ${this.brainLabel(next.model, 'bob')} is taking it over.` });
      const m2 = (await load(next.model, { cpu: next.cpu, ctx: next.ctx })) || next.model;
      return chat(record({ ...opts, model: m2, cpu: next.cpu }));
    }
  },
  // Asks the user. need: a string, or { text, diff, plan, command, cwd } (plan = rows the user can tick one by one,
  // command = the exact command line). Resolves false, true or 'all'; when the card had rows, out.picked holds
  // the ids the user ticked (null = all of them).
  // need.together (1.5.42, together.js): every OK a job needs on one card. Resolves { allow, items }, where items
  // is null for Allow all / Deny all, else the steps the person ticked ([{ n, rows? }]).
  // need.planCard (1.5.78, plan.js): Bob's plan for a big job, with any OKs it needs as need.together. Resolves
  // { allow, items, note }: note is the change the person asked for in their own words (then allow is false).
  async approve(need, emit, signal, group, { hand = false, out = {}, id = crypto.randomUUID() } = {}) {
    const prev = this.state;
    const text = typeof need === 'string' ? need : need.text;
    this.setState('waiting', text);
    const card = { type: 'approval', id, text, diff: need.diff, allowAll: Boolean(group) };
    if (Array.isArray(need.plan)) card.plan = need.plan;
    if (need.command) { card.command = need.command; card.cwd = need.cwd || ''; if (!need.pack && !need.mcp && todayOn(this.cfg)) card.today = true; if (need.where) card.where = String(need.where).slice(0, 120); if (need.mcp) card.mcp = need.mcp; if (need.pack) card.pack = need.pack; if (need.button) card.button = String(need.button).slice(0, 30); }
    if (hand) card.hand = true;
    if (Array.isArray(need.together)) card.together = need.together.map(({ key, ...it }) => it);
    if (need.planCard) { card.planCard = need.planCard; card.allowAll = false; }
    if (need.sortCard) { card.sortCard = need.sortCard; card.allowAll = false; } // Nov 13: the email sort plan (email-manage.js)
    if (need.newTool) { card.newTool = need.newTool; if (need.button) card.button = String(need.button).slice(0, 30); card.allowAll = false; } // 1.5.48 (selftools.js)
    emit(card);
    if (hand) this.handApprovals.add(id);
    let picked = null, steps = null, note = '';
    const waitFrom = Date.now(); // Reliability 163: time on a card doesn't count toward the turn's ceiling
    const allowed = await new Promise((resolve) => {
      // Item 217: the 10 minutes don't count time the PC spent asleep; item 215: the timer goes with the turn; item 196: a time-out isn't a no.
      const timer = awakeTimeout(() => { out.timedOut = true; done(false); }, this.approvalMs || APPROVAL_TIMEOUT_MS, { bag: timersFor(signal), ...(this.approvalMs ? { tick: Math.max(5, Math.round(this.approvalMs / 3)) } : {}) }); // through done(), so the card leaves the list too
      const done = (v, rows, items, said) => { timer.clear(); this.approvals.delete(id); this.waitingCards?.delete(id); this.handApprovals.delete(id); picked = rows ?? null; steps = items ?? null; note = typeof said === 'string' ? said.slice(0, 500) : ''; resolve(v); };
      this.approvals.set(id, done);
      signal.addEventListener('abort', () => done(false), { once: true });
    });
    noteWait(signal, Date.now() - waitFrom);
    if (need.sortCard) { // the person's final batches: [{ id, batch }] and each batch's action, checked by email-manage.js
      const said = note.trim();
      emit({ type: 'approval-result', id, allowed: Boolean(allowed) && !said });
      this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model);
      return { allow: Boolean(allowed) && !said, items: Array.isArray(steps) ? steps : null, ...(said ? { note: said } : {}) };
    }
    if (Array.isArray(need.together) || need.planCard) {
      const ns = new Set((need.together || []).map((i) => i.n));
      const items = Array.isArray(steps) && ns.size ? steps.filter((p) => ns.has(Number(p?.n))).map((p) => ({ n: Number(p.n), rows: Array.isArray(p.rows) ? p.rows.map(String) : undefined })) : null;
      const said = need.planCard ? note.trim() : '';
      const allow = Boolean(allowed) && !said && !(items && !items.length && !need.planCard);
      emit({ type: 'approval-result', id, allowed: allow });
      this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model);
      return { allow, items: allow ? items : null, ...(said ? { note: said } : {}) };
    }
    if (Array.isArray(need.plan)) {
      const ok = new Set(need.plan.filter((r) => !r.blocked).map((r) => r.id));
      out.picked = Array.isArray(picked) ? picked.map(String).filter((x) => ok.has(x)) : null;
      if (allowed && out.picked && !out.picked.length) { emit({ type: 'approval-result', id, allowed: false }); this.log('approval', `nothing ticked: ${text}`); this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model); return false; }
    }
    emit({ type: 'approval-result', id, allowed: Boolean(allowed) });
    const rowsNote = Array.isArray(need.plan) && out.picked ? ` (${out.picked.length} of ${need.plan.length} rows ticked)` : '';
    this.log('approval', `${allowed === 'today' ? 'allowed here for today' : allowed === 'all' ? 'allowed (rest of job)' : allowed ? 'allowed' : 'denied'}: ${text}${need.command ? ` [${need.command}]` : ''}${allowed ? rowsNote : ''}`);
    this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model);
    return allowed;
  },
  // Item 25 ask_user: one question with choices on a card. Resolves with the words of the pick (or what they typed
  // under "Something else"); nothing in 10 minutes, or Stop, and Bob carries on with his best guess.
  async askUser({ question, choices }, ctx) {
    const who = this.cfg.userName || 'the user';
    const q = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const list = [...new Set([].concat(choices || []).map((c) => String(c ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean))].slice(0, 6);
    if (!q || list.length < 2) throw new Error('ask_user needs a question and at least 2 choices.');
    if (ctx?.job?.guest) return `Not for this job: ask ${ctx.job.guest.from} in your reply instead.`;
    const id = crypto.randomUUID();
    const prev = this.state;
    this.setState('waiting', q);
    ctx.emit({ type: 'approval', id, text: q, ask: { question: q, choices: list }, sessionId: ctx.sessionId });
    const waitFrom = Date.now(); // Reliability 163
    const said = await new Promise((resolve) => {
      const timer = awakeTimeout(() => done(false), APPROVAL_TIMEOUT_MS, { bag: timersFor(ctx.signal) }); // items 215, 217
      const done = (v, rows, items, note) => { timer.clear(); this.approvals.delete(id); resolve(v ? String(note || '').trim().slice(0, 500) : ''); };
      this.approvals.set(id, done);
      ctx.signal?.addEventListener('abort', () => done(false), { once: true });
    });
    noteWait(ctx.signal, Date.now() - waitFrom);
    ctx.emit({ type: 'approval-result', id, allowed: Boolean(said) });
    this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model);
    this.log('approval', `asked a question with ${list.length} choices: ${said ? 'answered' : 'no answer'}`); // item 248: the question and answer stay in the chat
    return said ? `${who} picked: ${said}` : `${who} didn't answer in ${Math.round(APPROVAL_TIMEOUT_MS / 60000)} minutes. Decide yourself: look up what you can with read-only tools, write "Confidence: N/10" (under 7, look up more first), then pick the safest choice that can be undone and write one line: Decision: <your pick> | Others: <the other choices worth taking> | Why: <why this one> | To change: <easy, medium or hard, and how>. Carry on.`;
  },
  // Dec 10 2026 Wizard card (walk.js): steps only the person can do, one at a time on one card. Keys pasted on it go
  // straight to the locked store (server.js /api/walk-key); the brain only hears which steps were done.
  async walkMeThrough(args, ctx) {
    const who = this.cfg.userName || 'the user';
    const walk = cleanWalk(args);
    if (ctx?.job?.guest) return `Not for this job: list the steps for ${ctx.job.guest.from} in your reply instead.`;
    const id = crypto.randomUUID();
    const prev = this.state;
    (this.walks ||= new Map()).set(id, { ...walk, saved: new Set(), runs: {} });
    this.setState('waiting', walk.title);
    ctx.emit({ type: 'approval', id, text: walk.title, walk, sessionId: ctx.sessionId });
    const waitFrom = Date.now();
    const note = await new Promise((resolve) => {
      const timer = awakeTimeout(() => done(false), WALK_TIMEOUT_MS, { bag: timersFor(ctx.signal) });
      const done = (v, rows, items, n) => { timer.clear(); this.approvals.delete(id); resolve(typeof n === 'string' ? n : ''); };
      this.approvals.set(id, done);
      ctx.signal?.addEventListener('abort', () => done(false), { once: true });
    });
    noteWait(ctx.signal, Date.now() - waitFrom);
    const saved = [...(this.walks.get(id)?.saved || [])], runs = this.walks.get(id)?.runs || {};
    this.walks.delete(id);
    let a = null; try { a = JSON.parse(note); } catch {}
    const result = walkResult(walk, a ? JSON.stringify({ ...a, saved, runs }) : '', who);
    ctx.emit({ type: 'approval-result', id, allowed: Boolean(a) });
    this.setState(prev.state === 'waiting' ? 'thinking' : prev.state, '', prev.model);
    this.log('approval', `walked ${who} through ${walk.steps.length} steps: ${a ? `${Number(a.done) || 0} done${saved.length ? `, saved ${saved.join(', ')}` : ''}` : 'no answer'}`);
    return result;
  },
  // rows: for a card with a plan, the ids of the rows the user ticked.
  // items: for a card with every OK on it (together.js), the steps the person ticked: [{ n, rows? }].
  // note: on a plan card (plan.js), the change the person asked for.
  answerApproval(id, allow, rows, items, note) {
    const done = this.approvals.get(id);
    if (!done) return false;
    done(allow === 'all' || allow === 'today' ? allow : Boolean(allow), Array.isArray(rows) ? rows.slice(0, 1000).map(String) : null, Array.isArray(items) ? items.slice(0, 200) : null, typeof note === 'string' ? note : '');
    return true;
  },
  // Item 203: an error nothing caught (server.js). It used to be only logged, and a job could sit on Working for good.
  // A job on Working with no turn running is marked failed now, and its chat says so. A turn that is running gets
  // UNCAUGHT_QUIET_MS: if it shows no sign of life after the error in that time (and isn't waiting on a card), it is
  // stopped and marked failed the same way.
  onUncaught(e, { quietMs = UNCAUGHT_QUIET_MS } = {}) {
    const at = Date.now();
    const why = String(e?.message || e || 'an error').replace(/\s+/g, ' ').slice(0, 200);
    try { this.log('error', `uncaught: ${causeLine(e).slice(0, 400)}`); } catch {}
    const fail = (j) => {
      if (!j || j.state !== 'working') return;
      j.state = 'failed'; j.error = `Something broke inside Bob: ${why}`.slice(0, 200); j.doneAt = Date.now();
      for (const st of j.steps || []) if (st.state === 'in progress') st.state = 'failed';
      this.broadcast({ type: 'error', sessionId: j.sessionId, turnId: j.id, text: `⚠ ${j.error}. Try again runs it from the start.` });
      if (!j.guest) { try { const sess = this.session(j.sessionId); sess.push({ role: 'assistant', content: '', correction: `⚠ ${j.error}`, failed: true, at: Date.now() }); this.saveSession(j.sessionId); } catch {} }
      this.log('error', `job marked failed after an uncaught error: ${String(j.text || '').slice(0, 60)}`);
    };
    const running = new Set([...this.turns.values()].map((t) => t.turnId));
    let changed = false;
    for (const j of this.queue || []) if (j.state === 'working' && !j.away && !running.has(j.id)) { fail(j); changed = true; }
    if (changed) { try { this.saveQueue(); } catch {} setTimeout(() => this.pump(), 0); }
    if (!running.size) return;
    const t = setTimeout(() => {
      for (const [lane, turn] of [...this.turns.entries()]) {
        if (!running.has(turn.turnId) || (turn.lastEv || 0) > at || this.state?.state === 'waiting') continue;
        const j = (this.queue || []).find((x) => x.id === turn.turnId);
        this.log('error', `a job showed no sign of life for ${Math.round(quietMs / 60000)} minutes after an uncaught error; stopping it`);
        fail(j);
        try { turn.controller?.abort(); } catch {}
        try { this.gate.done(turn.controller?.signal); } catch {} // the card goes to the next job
        this.turns.delete(lane);
        if (!this.turns.size) this.setState('idle', '');
      }
      try { this.saveQueue(); } catch {}
      setTimeout(() => this.pump(), 0);
    }, quietMs);
    t.unref?.();
  },
  // Item 206: one more error for this tool today. Once a tool fails far more than on its usual day, the logbook says
  // so (once a day per tool), so a tool that broke after an update shows up on the Health page too.
  noteToolError(name) {
    try {
      this.errorTally?.add(name);
      const odd = this.errorTally?.unusual().find((x) => x.tool === name);
      const day = new Date().toDateString();
      if (odd && this.oddToolSaid?.get(name) !== day) {
        (this.oddToolSaid ||= new Map()).set(name, day);
        this.log('error', `${name} has failed ${odd.n} times today (usually ${odd.usual} a day); it may have broken after an update`);
      }
    } catch {}
  },
  // Stop everything: every Hand card that's waiting is answered No.
  denyHands() {
    let n = 0;
    for (const id of [...this.handApprovals]) { const done = this.approvals.get(id); if (done) { done(false); n++; } }
    this.handApprovals.clear();
    return n;
  },
  saveHands(next) {
    saveSettings(this.cfg, { hands: next });
    this.broadcast?.({ type: 'hands', settings: next });
  },
  // A session's context size, but never more than the model was made for.
  // longRun ("Work on repositories", self-work.js): want is a stretched size and is used as it is (up to the
  // most the brain stretches to), even with the Long memory switch off; it still has to fit this machine.
  async fitCtx(model, want, { longRun = false } = {}) {
    if (!model) return want || null;
    const max = await this.engine.maxCtx?.(model)?.catch?.(() => null) ?? null;
    // 1.5.87: a size picked for this brain (Settings > Brains, switch on) wins, for every copy on it: one load.
    // Long memory (YaRN, model-ctx.js): with the switch on, a stretched size picked for a brain that can take it.
    const stretch = await Promise.resolve(this.engine.stretchMax?.(model, longRun ? { evenOff: true } : undefined)).catch(() => null) ?? null;
    let pick = longRun && max && stretch && want > max ? Math.min(want, stretch) : pickedCtx(this.cfg, model, max, { stretch });
    // A stretched size that won't fit this machine (card plus RAM) isn't tried: the brain loads at what it was made for.
    if (pick && max && pick > max) {
      const r = await Promise.resolve(this.engine.roomFor?.(model, pick)).catch(() => null);
      if (r && r.fits === false) { this.log('model', `long memory: ${model} at ${pick} needs ~${r.needGB} GB, room ~${r.roomGB} GB, so it loads at ${max}`); pick = max; }
    }
    // Settings review: in Gaming the brain is on the processor beside the game, so a pick never makes it bigger there.
    want = pick && gaming(this.cfg) ? Math.min(pick, want || GAMING_CTX) : pick || want;
    if (!want) return null;
    // Dec 28 (handoffs #179): on Lamplight 60+ GUPPI sizes the chat memory himself; Bob's room sums below don't run, and
    // the engine reports the size it gave once loaded (llamacpp.js realCtx)
    if (!gaming(this.cfg) && this.engine?.guppiOwns?.()) return pick || (max ? Math.min(want, max) : want);
    // Dec 6 (the owner: "qwen4 is native 1 million"): a brain that asks for its biggest (Qwen 4) gets the biggest size,
    // up to what it was made for, that fits this computer's card and RAM. A size picked by hand is used as picked.
    if (!pick && !gaming(this.cfg) && brainDefaults(model, 'bob').biggest && want === brainDefaults(model, 'bob').ctx) {
      for (const c of BIGGEST_STEPS.filter((v) => !max || v <= max)) {
        const r = await Promise.resolve(this.engine.roomFor?.(model, c)).catch(() => null);
        if (r?.fits !== false) { if (c !== want) this.log('model', `${model}: ${c / 1024}K chat memory, the biggest that fits here${r?.needGB ? ` (~${r.needGB} GB of ~${r.roomGB} GB)` : ''}`); want = c; break; }
        want = c; // even the smallest step doesn't fit: try it anyway (the estimate never stops a load)
      }
    }
    const fit = max ? Math.min(pick && pick > max ? pick : max, want) : want;
    // 1.5.126: on built-in graphics, shorter still when the RAM says so (apuRoom above).
    // Nov 12: the estimate never stops a load. Nov 22 (a friend's Legion Go, 3 GB set aside, 4.5 GB free: 32K left
    // 0.3 GB for Windows): the chat memory is shortened to the biggest size that keeps Windows's share, and the brain
    // is still tried at that size. When even the shortest doesn't fit, the size picked is tried as before.
    let room = await apuRoom(this, model, fit);
    // Nov 23 (the owner's pick): no size keeps Windows's share: first the brain loads without its picture reader (it comes
    // back when a picture is sent), then the sums again.
    if (!room.ok && this.engine?.canShutEyes?.(model)) { this.engine.shutEyes(model); this.log('model', `${model}: loading it without its picture reader for now, so Windows keeps its share (~${room.needGB} GB needed, ~${room.roomGB} GB free); it comes back when you send a picture`); room = await apuRoom(this, model, fit); }
    if (room.ok && room.shortened && room.ctx < fit) { (this.memCut ||= new Map()).set(model, { want: fit, ctx: room.ctx }); this.log('model', `${model}: ${room.ctx} chat memory instead of ${fit}, so Windows keeps its share (~${room.needGB} GB needed, ~${room.roomGB} GB free); it grows as the chat does, when there's room`); return room.ctx; }
    // Nov 22: already loaded at a shortened size (apuRoom has nothing new to check): it stays there until the chat needs
    // more (chatSafe grows it), instead of jumping back to the full size, which is what ran out of memory
    const cut = this.memCut?.get(model);
    if (cut && cut.want === fit && room.ok && room.needGB === undefined) return cut.ctx;
    if (cut && room.needGB !== undefined) this.memCut.delete(model); // loading again and it all fits now
    // Even the shortest leaves Windows less than its share: still tried (the estimate never stops a load), at the
    // shortest, which leaves Windows the most.
    if (!room.ok && fit > APU_MIN_CTX) { (this.memCut ||= new Map()).set(model, { want: fit, ctx: APU_MIN_CTX }); this.log('model', `${model}: ${APU_MIN_CTX} chat memory instead of ${fit}: the estimate says ~${room.needGB} GB against ~${room.roomGB} GB free even then, so I try the shortest; if it runs out, it loads again with less`); return APU_MIN_CTX; }
    if (!room.ok) this.log('model', `keeping ${model}'s ${fit} chat memory: the estimate says ~${room.needGB} GB against ~${room.roomGB} GB free; if it runs out, it loads again with less`);
    return fit;
  },
};
