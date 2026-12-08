// Dec 8 2026: the Workbench's "Digest into knowledge" (src/knowledge-build.js). Pick files or folders, the pack, the
// brain that reads them and how many passages at once; Check, then Start. The bar shows the job's progress with Stop,
// and a stopped job has Resume, which reads only what's left. Facts go in a pack Lightsmith can take over.
import { esc } from './rich.js';

export const KNOWLEDGE_TOOL = { id: 'knowledge', icon: '📚', label: 'Digest into knowledge', what: 'A brain reads your files and writes down the facts in them, into a knowledge pack. Stop and pick up again any time.' };
const STATE_WORDS = { new: 'getting ready', queued: 'waiting in the job queue', loading: 'loading the brain', reading: 'reading', building: 'writing the pack', done: 'done', stopped: 'stopped', failed: 'failed' };

export function createKnowledge({ api }) {
  let kv = null, kcheck = null, msg = '', note = '', busy = false, timer = 0, typed = '', queueTyped = null;
  const f = { roots: [], pack: '', packName: '', brain: '', slots: 0 };
  const active = () => (kv?.jobs || []).find((j) => j.active);
  async function load() { try { kv = await api('/api/lab/knowledge'); if (!f.brain) f.brain = kv.defaultBrain || ''; if (!f.slots) f.slots = kv.slots || 4; } catch (e) { kv = null; msg = e.message; } }
  // While a job goes, read its progress every 10 s and redraw.
  function watch(draw) {
    clearTimeout(timer);
    if (active()) timer = setTimeout(async () => { await load(); draw(); watch(draw); }, 10e3);
  }
  const plan = () => ({ roots: f.roots, pack: f.pack, packName: f.packName, brain: f.brain, slots: Number(f.slots) });
  const add = (p) => { p = String(p || '').trim(); if (!p || f.roots.includes(p)) return; f.roots.push(p); if (!f.pack && !f.packName) f.packName = (p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '').slice(0, 60); kcheck = null; };

  function jobLine(j) {
    const L = j.live || {}, pc = L.of ? Math.round((100 * (L.done || 0)) / L.of) : 0;
    const where = j.state === 'queued' && j.queue?.ahead ? ` (${j.queue.ahead} ahead)` : '';
    return `<li class="kn-job"><strong>${esc(j.packName)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${where} · ${esc(j.brain)}</span>
      ${L.of ? `<progress max="${L.of}" value="${L.done || 0}" aria-label="Passages read">${pc}%</progress> <span>${L.done || 0} of ${L.of} passages, ${L.facts || 0} facts${L.failed ? `, ${L.failed} got no answer` : ''}</span>` : ''}
      ${L.error ? `<span class="error">${esc(L.error)}</span>` : ''}
      ${j.active ? `<button type="button" class="link" data-knstop="${esc(j.id)}">Stop</button>` : ['stopped', 'failed'].includes(j.state) || (j.state === 'done' && L.failed) ? `<button type="button" class="link" data-knresume="${esc(j.id)}">${j.state === 'done' ? 'Read the missed passages again' : 'Resume'}</button>` : ''}</li>`;
  }

  function html() {
    const k = kv || {}, packs = k.packs || [];
    const roots = f.roots.map((r, i) => `<li><code>${esc(r)}</code> <button type="button" class="link" data-kndel="${i}" aria-label="Take ${esc(r)} off the list">✕</button></li>`).join('');
    const c = kcheck;
    return `<h3 id="bench-opt-h">${KNOWLEDGE_TOOL.label}</h3>
      <p class="muted">A brain reads every passage of your files and writes down the facts in them (thing, property, value, unit), each pointing back at its file. Facts that disagree are kept side by side and flagged, never mixed. Bob looks them up later; nothing is trained.</p>
      <fieldset><legend>Files and folders to read</legend>
        ${roots ? `<ul class="kn-roots">${roots}</ul>` : '<p class="muted">None yet. Text, Markdown, web pages, Word, OpenDocument, RTF, e-books and PDFs.</p>'}
        <div class="row"><button type="button" class="link" data-knpick="folder">Add a folder…</button><button type="button" class="link" data-knpick="file">Add a file…</button></div>
        <label>Or type a path <input data-kn="typed" value="${esc(typed)}" maxlength="400" placeholder="C:\\Users\\you\\Documents\\papers"></label><button type="button" class="link" data-knaddtyped>Add</button>
      </fieldset>
      <label>Pack <select data-kn="pack"><option value="" ${!f.pack ? 'selected' : ''}>A new pack…</option>${packs.map((p) => `<option value="${esc(p.id)}" ${f.pack === p.id ? 'selected' : ''}>${esc(p.name)} (${p.facts} facts)</option>`).join('')}</select></label>
      ${!f.pack ? `<label>New pack's name <input data-kn="packName" value="${esc(f.packName)}" maxlength="80" placeholder="Papers"></label>` : '<p class="muted">New files are added to this pack. Files it already holds are skipped, and a file changed since is read again and replaces its old facts.</p>'}
      <label>Brain that reads <select data-kn="brain">${(k.brains || []).map((b) => `<option value="${esc(b.id)}" ${f.brain === b.id ? 'selected' : ''}>${esc(b.name)}${b.id === k.defaultBrain ? ' (suggested)' : ''}</option>`).join('')}</select></label>
      <label class="forge-num">Passages at once <input data-kn="slots" type="number" min="1" max="${k.maxSlots || 8}" value="${esc(String(f.slots || k.slots || 4))}"></label>
      <fieldset><legend>Where it runs</legend>
        <label>Job queue folder (leave empty to run here) <input data-kn="queue" value="${esc(queueTyped ?? k.queueDir ?? '')}" maxlength="400" placeholder="(run here)"></label><button type="button" class="link" data-knqueue>Save</button>
        <p class="muted">${k.queueDir ? 'Jobs wait their turn in the queue, which starts each one when the graphics card is free.' : 'It starts here at once.'} Bob takes his own brain off the card while it reads. Chatting loads it again, which slows both.</p>
      </fieldset>
      <label class="lab-opt"><input type="checkbox" data-kn="chat" ${k.chat ? 'checked' : ''}> <span><strong>Let Bob start these from chat</strong><br><span class="muted">Ask him "read the papers folder into a knowledge pack" and he starts the same job.</span></span></label>
      <div class="row"><button type="button" class="link" data-kncheck ${busy ? 'disabled' : ''}>${busy ? 'Reading the files…' : 'Check'}</button></div>
      ${c ? `${(c.problems || []).length ? `<ul class="error">${c.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${c.adding ? `<p>Adding to the pack ${esc(c.packName || c.pack)}. ${c.skipped ? `${c.skipped} file${c.skipped === 1 ? ' is' : 's are'} in it already, so ${c.skipped === 1 ? 'it is' : 'they are'} skipped.` : 'None of these files are in it yet.'} A file changed since is read again.</p>` : ''}${c.passages ? `<p>${c.files} new file${c.files === 1 ? '' : 's'}, ${c.passages} passages. About ${c.minutes} minutes with ${esc(c.brain?.name || 'this brain')}${c.where === 'queue' ? ', once the queue starts it' : ''}.</p>` : ''}${c.unreadableCount ? `<details><summary>${c.unreadableCount} file${c.unreadableCount === 1 ? '' : 's'} Bob can't read</summary><ul>${c.unreadable.map((u) => `<li><code>${esc(u.file)}</code>: ${esc(u.why)}</li>`).join('')}</ul></details>` : ''}` : ''}
      <div class="row"><button type="button" class="get" data-knstart ${c?.ok && !busy ? '' : 'disabled'}>${busy ? 'Starting…' : 'Start'}</button></div>
      ${(k.jobs || []).length ? `<h4>Jobs</h4><ul class="kn-jobs">${k.jobs.map(jobLine).join('')}</ul>` : ''}
      ${packs.length ? `<h4>Packs</h4><ul class="kn-packs">${packs.map((p) => `<li><strong>${esc(p.name)}</strong>: ${p.facts} facts from ${p.passages} passages${p.conflicts ? `, ${p.conflicts} where sources disagree` : ''}${p.folder ? ` <code class="bench-path">${esc(p.folder)}</code>` : ''}</li>`).join('')}</ul>` : ''}
      ${msg ? `<p class="error" role="alert">${esc(msg)}</p>` : ''}${note ? `<p class="muted">${esc(note)}</p>` : ''}`;
  }
  // The bottom bar's part: the job going now.
  function bar() {
    const j = active(); if (!j) return '';
    const L = j.live || {};
    return `<div class="bench-job"><strong>Knowledge: ${esc(j.packName)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${L.facts ? ` · ${L.facts} facts` : ''}</span>${L.of ? `<progress max="${L.of}" value="${L.done || 0}" aria-label="Passages read">${L.done || 0} of ${L.of}</progress>` : ''}<button type="button" class="link" data-knstop="${esc(j.id)}">Stop</button></div>`;
  }
  function input(el) {
    const k = el.dataset.kn; if (!k) return false;
    if (k === 'typed') { typed = el.value; return true; }
    if (k === 'packName') { f.packName = el.value; kcheck = null; return true; }
    if (k === 'slots') { f.slots = el.value; kcheck = null; return true; }
    if (k === 'queue') { queueTyped = el.value; return true; }
    return false;
  }
  async function change(el) {
    const k = el.dataset.kn; if (!k) return false;
    msg = '';
    if (k === 'pack') { f.pack = el.value; kcheck = null; return 'draw'; }
    if (k === 'brain') { f.brain = el.value; kcheck = null; return 'draw'; }
    if (k === 'chat') { try { await api('/api/lab/knowledge/chat', { on: el.checked }); await load(); } catch (e) { msg = e.message; } return 'draw'; }
    return false;
  }
  async function pickPath(kind) {
    const r = kind === 'folder' ? await api('/api/pick-folder', { purpose: 'project' }) : await api('/api/own-models/pick', { kind: 'docs' });
    if (r.error) throw new Error(r.error);
    return r.folder || r.file || '';
  }
  async function click(b, draw) {
    const d = b.dataset;
    const has = (k) => k in d;
    if (!['knpick', 'knaddtyped', 'kndel', 'knqueue', 'kncheck', 'knstart', 'knstop', 'knresume'].some(has)) return false;
    msg = ''; note = '';
    try {
      if (d.knpick) add(await pickPath(d.knpick));
      if (has('knaddtyped')) { add(typed); typed = ''; }
      if (has('kndel')) { f.roots.splice(Number(d.kndel), 1); kcheck = null; }
      if (has('knqueue')) { await api('/api/lab/knowledge/queue', { dir: queueTyped ?? kv?.queueDir ?? '' }); queueTyped = null; await load(); kcheck = null; note = kv?.queueDir ? 'Saved. Jobs go to the queue.' : 'Saved. Jobs run here.'; }
      if (has('kncheck')) { busy = true; draw(); try { kcheck = await api('/api/lab/knowledge/check', plan()); if (kcheck.pack && !f.pack) f.packName = kcheck.packName; } finally { busy = false; } }
      if (has('knstart')) {
        busy = true; draw();
        try { const r = await api('/api/lab/knowledge/start', plan()); note = `Started. ${r.job.state === 'queued' ? 'It waits its turn in the job queue.' : 'It runs here now.'}`; kcheck = null; f.roots = []; f.pack = r.job.pack; } finally { busy = false; }
        await load(); watch(draw);
      }
      if (d.knstop) { await api('/api/lab/knowledge/stop', { id: d.knstop }); note = 'Stopping after the passages it\'s reading, so they\'re kept. Resume picks it up again.'; await load(); }
      if (d.knresume) { await api('/api/lab/knowledge/resume', { id: d.knresume, slots: Number(f.slots) || 0 }); note = 'Picking up where it stopped.'; await load(); watch(draw); }
    } catch (e) { msg = e.message; }
    return 'draw';
  }
  return { html, bar, input, change, click, load, watch, active };
}
