// Dec 8 2026: the Workbench's "Digest into knowledge" (src/knowledge-build.js). Pick files or folders, the pack, the
// brain that reads them and how many passages at once; Check, then Start. The bar shows the job's progress with Stop,
// and a stopped job has Resume, which reads only what's left. Facts go in a pack Lightsmith can take over.
import { esc } from './rich.js';

export const KNOWLEDGE_TOOL = { id: 'knowledge', icon: '📚', label: 'Digest into knowledge', what: 'A brain reads your files and writes down the facts in them, into a knowledge pack. Stop and pick up again any time.' };
const STATE_WORDS = { opening: 'reading the files', new: 'getting ready', queued: 'waiting in the job queue', loading: 'loading the brain', reading: 'reading', building: 'writing the pack', done: 'done', stopped: 'stopped', failed: 'failed' };

export function createKnowledge({ api }) {
  let kv = null, kcheck = null, msg = '', note = '', busy = false, gold = null, goldPack = '', timer = 0, typed = '', queueTyped = null, engineTyped = null, formulaTyped = null;
  const f = { roots: [], pack: '', packName: '', brain: '', brainFile: '', answer: '', answerFile: '', slots: 0, from: {} };
  const active = () => (kv?.jobs || []).find((j) => j.active);
  async function load() { try { kv = await api('/api/lab/knowledge'); if (!f.brain) f.brain = kv.defaultBrain || ''; if (!f.answer) f.answer = kv.defaultBrain || ''; if (!f.slots) f.slots = kv.slots || 4; } catch (e) { kv = null; msg = e.message; } }
  // While a job goes, read its progress every 10 s and redraw.
  function watch(draw) {
    clearTimeout(timer);
    if (active()) timer = setTimeout(async () => { await load(); draw(); watch(draw); }, 10e3);
  }
  const plan = () => ({ roots: f.roots, pack: f.pack, packName: f.packName, brain: f.brain, brainFile: f.brainFile.trim(), slots: Number(f.slots) });
  const add = (p) => { p = String(p || '').trim(); if (!p || f.roots.includes(p)) return; f.roots.push(p); if (!f.pack && !f.packName) f.packName = (p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '').slice(0, 60); kcheck = null; };

  function jobLine(j) {
    const L = j.live || {}, pc = L.of ? Math.round((100 * (L.done || 0)) / L.of) : 0;
    const where = j.state === 'queued' && j.queue?.ahead ? ` (${j.queue.ahead} ahead)` : '';
    return `<li class="kn-job"><strong>${esc(j.packName)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${where} · ${esc(j.brain)}</span>
      ${L.of ? `<progress max="${L.of}" value="${L.done || 0}" aria-label="Passages read">${pc}%</progress> <span>${L.done || 0} of ${L.of} passages, ${L.facts || 0} facts${L.failed ? `, ${L.failed} got no answer` : ''}</span>` : ''}
      ${j.formulas ? `<br><span class="muted">Formulas: ${j.formulas.read} found, ${j.formulas.byPaddle} read by PaddleOCR-VL, ${j.formulas.differ} differ from Docling's (formulas.jsonl in the job's folder)</span>` : ''}
      ${L.error ? `<span class="error">${esc(L.error)}</span>` : ''}
      ${j.active ? `<button type="button" class="link" data-knstop="${esc(j.id)}">Stop</button>` : ['stopped', 'failed'].includes(j.state) || (j.state === 'done' && L.failed) ? `<button type="button" class="link" data-knresume="${esc(j.id)}">${j.state === 'done' ? 'Read the missed passages again' : 'Resume'}</button>` : ''}${!j.active ? ` <button type="button" class="link" data-knclear="${esc(j.id)}" title="Removes this job and its facts from Bob. Your own files aren't touched.">Clear job</button>` : ''}</li>`;
  }

  // Dec 9 2026 (the owner's rule): every pack is tested before Bob uses it.
  function testLine(p) {
    const r = p.results;
    const res = r ? `<br><strong>A/B test:</strong> A (brain alone) ${r.a}/${r.n}, B (with this pack) ${r.b}/${r.n}, B wrong ${r.bWrong}${r.aClose || r.bClose ? ` <span class="muted">(close, to check by hand: A ${r.aClose}, B ${r.bClose}; see test-results.md)</span>` : ''} ${r.ready ? '<strong>Ready for Bob</strong>' : '<span class="muted">Not ready for Bob</span>'}` : '';
    const use = p.inBob ? ' <strong>Used in Bob</strong> <button type="button" class="link" data-knusebob="' + esc(p.id) + '" data-on="0">Stop using</button>' : r?.ready && p.golden?.passed ? ' <button type="button" data-knusebob="' + esc(p.id) + '" data-on="1">Use in Bob</button>' : '';
    const others = (kv?.packs || []).filter((o) => o.id !== p.id && o.test);
    const copy = others.length ? ` <label class="kn-from">or the questions of <select data-knfrom="${esc(p.id)}"><option value="">(pick a pack)</option>${others.map((o) => `<option value="${esc(o.id)}" ${f.from[p.id] === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label> <button type="button" class="link" data-kncopytest="${esc(p.id)}">Use them</button>` : '';
    // Dec 13 2026 (handoffs #47): the facts checked by a person against the printed pages, book by book.
    const g = p.golden, gl = `<br><button type="button" data-kngolden="${esc(p.id)}">Check facts against the pages</button>${g ? ` <button type="button" class="link" data-kngoldview="${esc(p.id)}">${g.left ? `Go on checking (${g.left} of ${g.rows} left)` : 'See the check'}</button><br><strong>Checked against the pages:</strong> ${g.books.map((b) => `${esc(b.book)} ${b.fidelity === null ? 'not checked yet' : `${Math.round(b.fidelity * 100)}% true of ${b.checked}`}${b.pass ? ' ✓' : ''}${b.lostMaths ? ` <span class="muted">(${b.lostMaths} of ${b.passages} passages lost their maths in reading)</span>` : ''}`).join('; ')}${g.stale ? ' <span class="muted">Read again since: check again.</span>' : g.passed ? ' <strong>Passed</strong>' : ` <span class="muted">Each book needs 90% true.</span>`}` : ''}`;
    return `${p.readBy ? `<br><span class="muted">Read by ${esc(p.readBy)}</span>` : ''}${gl}<br><button type="button" data-knmaketest="${esc(p.id)}">Make a test from this pack</button>${copy}${p.test ? ` <button type="button" data-knabtest="${esc(p.id)}">Run the A/B test</button> <span class="muted">${p.test.questions} questions, made ${esc(p.test.made)}</span>` : ''}${res}${use}`;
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
      <label>Or a brain file <input data-kn="brainFile" value="${esc(f.brainFile)}" maxlength="400" placeholder="C:\\path\\to\\brain.gguf"></label>
      <p class="muted">Any .gguf on this computer can read, to compare brains: read the same files into a new pack with each, give them the same questions, and test them with the same answering brain.</p>
      <fieldset><legend>A/B tests</legend>
        <label>Brain that answers the questions <select data-kn="answer">${(k.brains || []).map((b) => `<option value="${esc(b.id)}" ${f.answer === b.id ? 'selected' : ''}>${esc(b.name)}${b.id === k.defaultBrain ? ' (suggested)' : ''}</option>`).join('')}</select></label>
        <label>Or a brain file <input data-kn="answerFile" value="${esc(f.answerFile)}" maxlength="400" placeholder="(the brain above)"></label>
        <p class="muted">The same brain answers for every pack, so their scores compare the facts, not the answering brain.</p>
      </fieldset>
      <label class="forge-num">Passages at once <input data-kn="slots" type="number" min="1" max="${k.maxSlots || 8}" value="${esc(String(f.slots || k.slots || 4))}"></label>
      <fieldset><legend>Where it runs</legend>
        <label>Engine (leave empty for Bob's Brain Engine, the latest Lamplight) <input data-kn="engine" value="${esc(engineTyped ?? k.engine ?? '')}" maxlength="400" placeholder="(Bob's Brain Engine)"></label><button type="button" class="link" data-knengine>Save</button>
        <label>Formulas read by (leave empty for Docling's own; or the python.exe that has PaddleOCR-VL set up) <input data-kn="formulas" value="${esc(formulaTyped ?? k.formulaPython ?? '')}" maxlength="400" placeholder="(Docling)"></label><button type="button" class="link" data-knformulas>Save</button>
        <label>Job queue folder (leave empty to run here) <input data-kn="queue" value="${esc(queueTyped ?? k.queueDir ?? '')}" maxlength="400" placeholder="(run here)"></label><button type="button" class="link" data-knqueue>Save</button>
        <p class="muted">${k.queueDir ? 'Jobs wait their turn in the queue, which starts each one when the graphics card is free.' : 'It starts here at once.'} Bob takes his own brain off the card while it reads. Chatting loads it again, which slows both.</p>
      </fieldset>
      <label class="lab-opt"><input type="checkbox" data-kn="chat" ${k.chat ? 'checked' : ''}> <span><strong>Let Bob start these from chat</strong><br><span class="muted">Ask him "read the papers folder into a knowledge pack" and he starts the same job.</span></span></label>
      <div class="row"><button type="button" class="link" data-kncheck ${busy ? 'disabled' : ''}>${busy ? 'Reading the files…' : 'Check'}</button></div>
      ${c ? `${(c.problems || []).length ? `<ul class="error">${c.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}${c.adding ? `<p>Adding to the pack ${esc(c.packName || c.pack)}. ${c.skipped ? `${c.skipped} file${c.skipped === 1 ? ' is' : 's are'} in it already, so ${c.skipped === 1 ? 'it is' : 'they are'} skipped.` : 'None of these files are in it yet.'} A file changed since is read again.</p>` : ''}${c.passages ? `<p>${c.files} new file${c.files === 1 ? '' : 's'}, ${c.passages} passages. About ${c.minutes} minutes with ${esc(c.brain?.name || 'this brain')}${c.where === 'queue' ? ', once the queue starts it' : ''}.</p>` : ''}${c.unreadableCount ? `<details><summary>${c.unreadableCount} file${c.unreadableCount === 1 ? '' : 's'} Bob can't read</summary><ul>${c.unreadable.map((u) => `<li><code>${esc(u.file)}</code>: ${esc(u.why)}</li>`).join('')}</ul></details>` : ''}${c.notesCount ? `<details><summary>${c.notesCount} note${c.notesCount === 1 ? '' : 's'} on how the files are read</summary><ul>${(c.notes || []).map((u) => `<li><code>${esc(u.file)}</code>: ${esc(u.why)}</li>`).join('')}</ul></details>` : ''}` : ''}
      <div class="row"><button type="button" class="get" data-knstart ${c?.ok && !busy ? '' : 'disabled'}>${busy ? 'Starting…' : 'Start'}</button></div>
      ${(k.jobs || []).length ? `<h4>Jobs</h4><ul class="kn-jobs">${k.jobs.map(jobLine).join('')}</ul>` : ''}
      ${packs.length ? `<h4>Packs</h4><ul class="kn-packs">${packs.map((p) => `<li><strong>${esc(p.name)}</strong>: ${p.facts} facts from ${p.passages} passages${p.conflicts ? `, ${p.conflicts} where sources disagree` : ''}${p.folder ? `<br><span class="muted">Saved in:</span> <code class="bench-path">${esc(p.folder)}</code> <span class="muted">(facts.jsonl is the facts, one a line)</span> <button type="button" class="link" data-knopen="${esc(p.id)}">Open folder</button>` : ''}${testLine(p)}</li>`).join('')}</ul>` : ''}
      ${goldPanel()}
      ${msg ? `<p class="error" role="alert">${esc(msg)}</p>` : ''}${note ? `<p class="muted">${esc(note)}</p>` : ''}`;
  }
  // One fact at a time: the printed page, the passage as read, the fact. True, false, or can't tell from the page.
  function goldPanel() {
    if (!gold || !goldPack) return '';
    const r = gold.row;
    if (!r) return `<div class="kn-gold"><h4>Check against the pages</h4><p>Every fact is marked. ${gold.passed ? '<strong>Every book passed.</strong>' : 'Not every book reached 90% true.'}</p><button type="button" class="link" data-kngoldclose>Close</button></div>`;
    const fct = r.fact || {}, val = `${fct.value}${fct.unit ? ` ${fct.unit}` : ''}`;
    return `<div class="kn-gold"><h4>Check against the pages <span class="muted">(${gold.left} of ${gold.rows} left)</span></h4>
      <p class="muted">${esc(r.book)}${r.where ? ` · ${esc(r.where)}` : ''}${r.page ? ` · page ${r.page}` : ''}${r.damage?.length ? ` · the text looks damaged here (${esc(r.damage.join(', '))})` : ''}</p>
      <p><strong>Fact:</strong> ${esc(fct.thing)}: ${esc(fct.property)}${fct.scope ? ` (${esc(fct.scope)})` : ''} = ${esc(val)}</p>
      <p><strong>Is this what the page says?</strong> <button type="button" data-kngoldmark="true" data-n="${r.n}">True</button> <button type="button" data-kngoldmark="false" data-n="${r.n}">False</button> <button type="button" class="link" data-kngoldmark="unverifiable" data-n="${r.n}">Can't tell</button> <button type="button" class="link" data-kngoldclose>Close</button></p>
      ${r.img ? `<img class="kn-gold-page" src="${esc(r.img)}" alt="The printed page" style="max-width:100%;border:1px solid #888">` : '<p class="muted">No picture of this page: open the PDF to check.</p>'}
      <details><summary>The passage as Bob read it</summary><pre class="kn-gold-text" style="white-space:pre-wrap">${esc(r.passage)}</pre></details></div>`;
  }
  // The bottom bar's part: the job going now.
  function bar() {
    const j = active(); if (!j) return '';
    const L = j.live || {};
    return `<div class="bench-job"><strong>Knowledge: ${esc(j.packName)}</strong> <span class="muted">${esc(STATE_WORDS[j.state] || j.state)}${L.facts ? ` · ${L.facts} facts` : ''}</span>${L.of ? `<progress max="${L.of}" value="${L.done || 0}" aria-label="Passages read">${L.done || 0} of ${L.of}</progress>` : ''}<button type="button" class="link" data-knstop="${esc(j.id)}">Stop</button></div>`;
  }
  function input(el) {
    if (el.dataset.knfrom) { f.from[el.dataset.knfrom] = el.value; return false; }
    const k = el.dataset.kn; if (!k) return false;
    if (k === 'typed') { typed = el.value; return true; }
    if (k === 'packName') { f.packName = el.value; kcheck = null; return true; }
    if (k === 'slots') { f.slots = el.value; kcheck = null; return true; }
    if (k === 'queue') { queueTyped = el.value; return true; }
    if (k === 'engine') { engineTyped = el.value; return true; }
    if (k === 'formulas') { formulaTyped = el.value; return true; }
    return false;
  }
  async function change(el) {
    const k = el.dataset.kn; if (!k) return false;
    msg = '';
    if (k === 'pack') { f.pack = el.value; kcheck = null; return 'draw'; }
    if (k === 'brain') { f.brain = el.value; kcheck = null; return 'draw'; }
    if (k === 'brainFile') { f.brainFile = el.value; kcheck = null; return false; }
    if (k === 'answer') { f.answer = el.value; return false; }
    if (k === 'answerFile') { f.answerFile = el.value; return false; }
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
    if (!['knpick', 'knaddtyped', 'kndel', 'knqueue', 'knengine', 'knformulas', 'kncheck', 'knstart', 'knstop', 'knresume', 'knclear', 'knopen', 'knmaketest', 'kncopytest', 'knabtest', 'knusebob', 'kngolden', 'kngoldview', 'kngoldmark', 'kngoldclose'].some(has)) return false;
    msg = ''; note = '';
    try {
      if (d.knpick) add(await pickPath(d.knpick));
      if (has('knaddtyped')) { add(typed); typed = ''; }
      if (has('kndel')) { f.roots.splice(Number(d.kndel), 1); kcheck = null; }
      if (has('knformulas')) { await api('/api/lab/knowledge/formulas', { python: formulaTyped ?? kv?.formulaPython ?? '' }); formulaTyped = null; await load(); kcheck = null; note = kv?.formulaPython ? 'Saved. PaddleOCR-VL reads the formulas.' : 'Saved. Docling reads the formulas.'; }
      if (has('knengine')) { await api('/api/lab/knowledge/engine', { engine: engineTyped ?? kv?.engine ?? '' }); engineTyped = null; await load(); kcheck = null; note = kv?.engine ? 'Saved. Reading uses that engine.' : 'Saved. Reading uses Bob\'s Brain Engine.'; }
      if (has('knqueue')) { await api('/api/lab/knowledge/queue', { dir: queueTyped ?? kv?.queueDir ?? '' }); queueTyped = null; await load(); kcheck = null; note = kv?.queueDir ? 'Saved. Jobs go to the queue.' : 'Saved. Jobs run here.'; }
      if (has('kncheck')) { busy = true; draw(); try { kcheck = await api('/api/lab/knowledge/check', plan()); if (kcheck.pack && !f.pack) f.packName = kcheck.packName; } finally { busy = false; } }
      if (has('knstart')) {
        busy = true; draw();
        try { const r = await api('/api/lab/knowledge/start', plan()); note = `Started. ${r.job.state === 'queued' ? 'It waits its turn in the job queue.' : 'It runs here now.'}`; kcheck = null; f.roots = []; f.pack = r.job.pack; } finally { busy = false; }
        await load(); watch(draw);
      }
      if (d.knstop) { await api('/api/lab/knowledge/stop', { id: d.knstop }); note = 'Stopping after the passages it\'s reading, so they\'re kept. Resume picks it up again.'; await load(); }
      if (d.knclear) { const r = await api('/api/lab/knowledge/clear', { id: d.knclear }); note = r.note || 'Removed this job and its facts from Bob. Your own files aren\'t touched.'; await load(); }
      if (d.knopen) { await api('/api/lab/knowledge/open', { pack: d.knopen }); }
      if (d.knmaketest) { const r = await api('/api/lab/knowledge/maketest', { pack: d.knmaketest }); note = `${r.note} For example: ${r.sample.slice(0, 2).map((q) => `${q.question} (${q.answer})`).join('; ')}`; await load(); }
      if (d.kncopytest) { if (!f.from[d.kncopytest]) throw new Error('Pick the pack whose questions to use.'); const r = await api('/api/lab/knowledge/maketest', { pack: d.kncopytest, from: f.from[d.kncopytest] }); note = r.note; await load(); }
      if (d.knabtest) { const r = await api('/api/lab/knowledge/abtest', { pack: d.knabtest, answerBrain: f.answer, answerFile: f.answerFile.trim() }); note = `A/B test started with ${r.job.brain}. ${r.job.state === 'queued' ? 'It waits its turn in the job queue.' : 'It runs here now.'} Each question is asked twice: the brain alone, then with this pack's facts.`; await load(); watch(draw); }
      if (d.kngolden) { busy = true; draw(); try { const r = await api('/api/lab/knowledge/golden', { pack: d.kngolden }); note = r.note; goldPack = d.kngolden; gold = await api('/api/lab/knowledge/goldenview', { pack: goldPack }); } finally { busy = false; } await load(); }
      if (d.kngoldview) { goldPack = d.kngoldview; gold = await api('/api/lab/knowledge/goldenview', { pack: goldPack }); }
      if (d.kngoldmark) { const v = d.kngoldmark === 'true' ? true : d.kngoldmark === 'false' ? false : 'unverifiable'; gold = await api('/api/lab/knowledge/goldenmark', { pack: goldPack, n: Number(d.n), fidelity: v }); if (!gold.left) await load(); }
      if (has('kngoldclose')) { gold = null; goldPack = ''; await load(); }
      if (d.knusebob) { const r = await api('/api/lab/knowledge/usebob', { pack: d.knusebob, on: d.on !== '0' }); note = r.note; await load(); }
      if (d.knresume) { await api('/api/lab/knowledge/resume', { id: d.knresume, slots: Number(f.slots) || 0 }); note = 'Picking up where it stopped.'; await load(); watch(draw); }
    } catch (e) { msg = e.message; }
    return 'draw';
  }
  return { html, bar, input, change, click, load, watch, active };
}
