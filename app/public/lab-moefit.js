// Dec 8 2026: the Workbench's "Fit a big brain" (src/moe-fit-build.js). Pick a brain made of experts; Check says where
// its experts go on this PC; Start tests rerouting off and on, heals the rerouted experts on the processor, tests
// again, and shows the before and after table. Stop and Resume carry on from the step that was going. The adapter it
// makes can be put in the brain's slot from here or from the brain's Set up page.
import { esc } from './rich.js';

export const MOEFIT_TOOL = { id: 'moefit', icon: '🔀', label: 'Fit a big brain', what: 'Runs a brain made of experts that is too big for this PC: experts from the SSD, rerouting, and a heal, with a before and after table.' };
const STATE_WORDS = { new: 'getting ready', queued: 'waiting in the job queue', loading: 'loading the brain', running: 'running', done: 'done', stopped: 'stopped', failed: 'failed' };
const WHERE_WORDS = { card: 'all on the card', 'card+ram': 'card and RAM', drive: 'card, RAM and the SSD' };
const n = (v, d = 1) => (v == null ? '-' : Number(v).toFixed(d));

export function createMoefit({ api }) {
  let mv = null, mcheck = null, msg = '', note = '', busy = false, timer = 0;
  const f = { brain: '', rank: 0, strength: 0, scale: 1 };
  const active = () => (mv?.jobs || []).find((j) => j.active);
  async function load() { try { mv = await api('/api/lab/moefit'); if (!f.brain) f.brain = mv.defaultBrain || ''; if (!f.rank) f.rank = mv.heal?.rank || 8; if (!f.strength) f.strength = mv.heal?.strength || 0.25; } catch (e) { mv = null; msg = e.message; } }
  function watch(draw) { clearTimeout(timer); if (active()) timer = setTimeout(async () => { await load(); draw(); watch(draw); }, 10e3); }
  const plan = () => ({ brain: f.brain, rank: Number(f.rank), strength: Number(f.strength), scale: Number(f.scale) });

  function table(r) {
    if (!r?.rows?.length) return '';
    const rows = r.rows.map((x) => x.skipped ? `<tr><th scope="row">${esc(x.arm)}</th><td colspan="5" class="muted">${esc(x.skipped)}</td></tr>`
      : `<tr><th scope="row">${esc(x.arm)}</th><td>${x.passed} of ${x.of}${x.looped ? ` (${x.looped} looped)` : ''}</td><td>${x.compared == null ? '-' : `${x.sameAsFirst} of ${x.compared}`}</td><td>${n(x.write)}</td><td>${n(x.read, 0)}</td><td>${n(x.standinsPerWord, 2)}${x.notUsed ? ` <span class="error">${esc(x.notUsed)}</span>` : ''}</td></tr>`).join('');
    return `<table class="fit-table"><caption>Before and after</caption><thead><tr><th scope="col">Test</th><th scope="col">Right answers</th><th scope="col">Same words as reroute off</th><th scope="col">Writing (words/s)</th><th scope="col">Reading (words/s)</th><th scope="col">Stand-ins a word</th></tr></thead><tbody>${rows}</tbody></table>
      ${r.heal ? `<p class="muted">${r.heal.note ? esc(r.heal.note) : `Heal: ${r.heal.kept} of ${r.heal.tried} stand-ins got better, in ${r.heal.layers} layers, learned from ${r.heal.inputs === 'real' ? 'what the experts really read' : 'made-up inputs'}.`}</p>` : ''}`;
  }
  function jobLine(j) {
    const L = j.live || {}, slot = mv?.slots?.[j.model], a = j.report?.adapter;
    const using = a?.file && slot?.adapter?.file === a.file;
    return `<li class="kn-job"><strong>${esc(j.brain)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${j.state === 'queued' && j.queue?.ahead ? ` (${j.queue.ahead} ahead)` : ''}${j.where ? ` · ${esc(WHERE_WORDS[j.where] || j.where)}` : ''}${L.step ? ` · ${esc(L.step)}` : ''}</span>
      ${L.error ? `<span class="error">${esc(L.error)}</span>` : ''}
      ${j.active ? `<button type="button" class="link" data-mfstop="${esc(j.id)}">Stop</button>` : ['stopped', 'failed'].includes(j.state) ? `<button type="button" class="link" data-mfresume="${esc(j.id)}">Resume</button>` : ''}
      ${table(j.report)}
      ${a?.file ? `<p>${using ? '✓ In this brain\'s adapter slot.' : `<button type="button" class="link" data-mfuse="${esc(j.model)}" data-file="${esc(a.file)}">Put the adapter in ${esc(j.brain)}'s slot</button>`} <span class="muted">Rank ${a.rank}, ${a.experts} experts in ${a.layers} layers.</span></p>` : ''}
      ${j.where === 'drive' && j.state === 'done' && !slot?.stream ? `<p><button type="button" class="link" data-mfstream="${esc(j.model)}">Read ${esc(j.brain)}'s cold experts from the SSD in daily use</button> <span class="muted">The same words. Rerouting stays a Turbo switch.</span></p>` : ''}</li>`;
  }

  function html() {
    const k = mv || {}, c = mcheck, p = c?.plan;
    return `<h3 id="bench-opt-h">${MOEFIT_TOOL.label}</h3>
      <p class="muted">For a brain made of experts. Where its experts go is decided for this PC: on the card, the card and RAM, or the busiest loaded and the rest read from the SSD when picked (only when it doesn't fit). Then it tests <strong>rerouting</strong> (an expert that isn't loaded is replaced for that word by the best one that is) off and on, <strong>heals</strong> the experts that stood in, on the processor, tests again, and shows the difference. The heal is saved as an adapter; the brain file never changes.</p>
      <label>Brain <select data-mf="brain">${(k.brains || []).map((b) => `<option value="${esc(b.id)}" ${f.brain === b.id ? 'selected' : ''}>${esc(b.name)}${b.id === k.defaultBrain ? ' (suggested)' : ''}</option>`).join('')}</select></label>
      <details><summary>Heal settings</summary>
        <label class="forge-num">Rank <input data-mf="rank" type="number" min="2" max="32" value="${esc(String(f.rank))}"></label>
        <label class="forge-num">Strength <input data-mf="strength" type="number" min="0.05" max="0.75" step="0.05" value="${esc(String(f.strength))}"></label>
        <p class="muted">Rank is how much the adapter can change (8 to start). Strength is how much of the fit goes to the stand-in work against keeping each expert's own work the same (0.25 to start).</p>
      </details>
      <p class="muted">Where it runs: ${k.queueDir ? `the job queue (<code class="bench-path">${esc(k.queueDir)}</code>), when the graphics card is free` : 'here, now'}. The queue folder is set in Digest into knowledge. Bob takes his own brain off the card while it runs.</p>
      <div class="row"><button type="button" class="link" data-mfcheck ${busy ? 'disabled' : ''}>Check</button></div>
      ${c ? `${(c.problems || []).length ? `<ul class="error">${c.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${p && p.where !== 'none' ? `<p><strong>${esc(WHERE_WORDS[p.where] || p.where)}</strong>. ${esc(p.why)}${p.tableGB ? ` Its ${p.tableGB} GB phrase table stays on the drive as usual.` : ''} About ${c.minutes} minutes${c.queueDir ? ' once the queue starts it' : ''}.</p>` : ''}` : ''}
      <div class="row"><button type="button" class="get" data-mfstart ${c?.ok && !busy ? '' : 'disabled'}>${busy ? 'Starting…' : 'Start'}</button></div>
      ${(k.jobs || []).length ? `<h4>Jobs</h4><ul class="kn-jobs">${k.jobs.map(jobLine).join('')}</ul>` : ''}
      <p class="muted">Rerouting and the heal change the words, so they stay off in daily use unless you pick them: rerouting is a Turbo switch (Settings, Engine extras), the adapter has a slot on the brain's Set up page. These short tests are a first look; real jobs done right decide.</p>
      ${msg ? `<p class="error" role="alert">${esc(msg)}</p>` : ''}${note ? `<p class="muted">${esc(note)}</p>` : ''}`;
  }
  function bar() {
    const j = active(); if (!j) return '';
    return `<div class="bench-job"><strong>Fit: ${esc(j.brain)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${j.live?.step ? ` · ${esc(j.live.step)}` : ''}</span><button type="button" class="link" data-mfstop="${esc(j.id)}">Stop</button></div>`;
  }
  function input(el) {
    const k = el.dataset.mf; if (!k) return false;
    if (['rank', 'strength'].includes(k)) { f[k] = el.value; return true; }
    return false;
  }
  async function change(el) {
    const k = el.dataset.mf; if (!k) return false;
    msg = '';
    if (k === 'brain') { f.brain = el.value; mcheck = null; return 'draw'; }
    return false;
  }
  async function click(b, draw) {
    const d = b.dataset, has = (k) => k in d;
    if (!['mfcheck', 'mfstart', 'mfstop', 'mfresume', 'mfuse', 'mfstream'].some(has)) return false;
    msg = ''; note = '';
    try {
      if (has('mfcheck')) { busy = true; draw(); try { mcheck = await api('/api/lab/moefit/check', plan()); } finally { busy = false; } }
      if (has('mfstart')) {
        busy = true; draw();
        try { const r = await api('/api/lab/moefit/start', plan()); note = `Started. ${r.job.state === 'queued' ? 'It waits its turn in the job queue.' : 'It runs here now.'}`; mcheck = null; } finally { busy = false; }
        await load(); watch(draw);
      }
      if (d.mfstop) { await api('/api/lab/moefit/stop', { id: d.mfstop }); note = 'Stopping after the answer it\'s on. Resume carries on from that step.'; await load(); }
      if (d.mfresume) { await api('/api/lab/moefit/resume', { id: d.mfresume }); note = 'Carrying on from the step that was going.'; await load(); watch(draw); }
      if (d.mfuse) { await api('/api/lab/moefit/adapter', { model: d.mfuse, file: d.file, scale: 1 }); note = 'In the slot. It loads with the brain next time; take it off on the brain\'s Set up page.'; await load(); }
      if (d.mfstream) { await api('/api/lab/moefit/stream', { model: d.mfstream, on: true }); note = 'Done. Its cold experts come from the SSD next time it loads.'; await load(); }
    } catch (e) { msg = e.message; }
    return 'draw';
  }
  return { html, bar, input, change, click, load, watch, active };
}
