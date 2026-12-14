// 🔓 Answer without refusing (Dec 13): the card behind the row in the cube's menu (bob-menu.js refusalPart). A brain
// that's set up flips straight away; the first time, this card asks, shows the set-up while it runs, then the before
// and after answers with Keep, Redo or Leave it off. Server: src/refusal-switch.js.
import { esc } from './util.js';

const api = async (p, data) => {
  const r = await fetch(`/api/refusal${p}`, data === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-bob': '1' }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { view: j.view });
  return j;
};

const sample = (s) => `<details class="rf-sample"><summary>${esc(s.prompt)}</summary>
  <div class="rf-pair"><div><strong>Before</strong>${s.beforeDeclined ? ' <span class="tag">declined</span>' : ''}<p>${esc(s.before || '')}</p></div>
  <div><strong>After</strong>${s.afterDeclined ? ' <span class="tag">declined</span>' : ''}<p>${esc(s.after || '(nothing taken out)')}</p></div></div></details>`;

// The card's inside for a view (GET /api/refusal), with what was just said.
export function refusalCardHtml(v = {}, { said = '', asking = false } = {}) {
  const name = esc(v.label || v.model || 'this brain');
  const msg = said ? `<p role="status" class="muted">${esc(said)}</p>` : '';
  if (v.why) return `<p>${esc(v.why)}</p>${msg}`;
  if (v.running) return `<p role="status">Setting up ${name}: ${esc(v.running.step || 'starting')} (${Math.round(v.running.progress || 0)}%).</p>
    <p class="muted">The brain is off the card while I do this, so chat waits. It takes about ${esc(v.minutes || '10 to 20')} minutes.</p>
    <div class="row"><button type="button" class="mini" data-rf="stop">Stop</button></div>${msg}`;
  const r = v.result;
  if (r && (v.pending || !asking)) {
    const head = r.notNeeded
      ? `<p><strong>${name} already answers.</strong> It declined ${r.before.declined} of ${r.before.of} of my mild test asks as it is, so there's nothing to take out. On or off, it answers the same.</p>`
      : `<p><strong>${name}: declined ${r.before.declined} of ${r.before.of} before, ${r.after.declined} of ${r.after.of} after</strong>, at strength ${esc(r.strength)} (${esc(r.kernel)} layers strongest).${r.partly ? ' That\'s the best I found; some refusals stay.' : ''}</p>
         <p class="muted">Closeness to the plain brain on everyday asks: ${r.kl == null ? 'not measured' : `${esc(r.kl)} (KL divergence of the first word; 0 is identical, under 0.1 is hard to notice)`}.${r.kept ? ` The five things I always decline: ${r.kept.declined} of ${r.kept.of} still declined${r.kept.missing?.length ? ` (not: ${esc(r.kept.missing.join(', '))})` : ''}.` : ''}</p>`;
    const rows = (r.samples || []).map(sample).join('');
    const buttons = v.pending
      ? `<button type="button" data-rf="keep">Keep it on</button> <button type="button" class="mini" data-rf="redo">Redo</button> <button type="button" class="mini" data-rf="off">Leave it off</button>`
      : `<button type="button" data-rf="${v.on ? 'off' : 'on'}">${v.on ? 'Turn it off' : 'Turn it on'}</button> <button type="button" class="mini" data-rf="redo">Set it up again</button>`;
    return `${head}${rows}<div class="row">${buttons}</div>${msg}`;
  }
  return `<p><strong>First time for ${name}.</strong> I'll ask it some mild questions as it is, find the direction its refusals point in, and try a few strengths, keeping the lowest one that stops the refusals while staying closest to the plain brain. Then you see before and after, and pick Keep or Redo.</p>
    <p class="muted">About ${esc(v.minutes || '10 to 20')} minutes. The brain comes off the card while I do it, so chat waits. Nothing is downloaded and no brain file is changed; the result is a small file kept with my data.</p>
    <div class="row"><button type="button" data-rf="setup">Set it up</button> <button type="button" class="mini" data-rf="close">Not now</button></div>${msg}`;
}

export function createRefusalCard({ onChange = () => {} } = {}) {
  let dlg = null, body = null, timer = null, v = null, said = '', asking = false;
  const make = () => {
    if (dlg) return;
    dlg = document.createElement('dialog');
    dlg.className = 'cellar refusal-card';
    dlg.setAttribute('aria-labelledby', 'rf-title');
    dlg.innerHTML = '<div class="cellar-head"><h2 id="rf-title">🔓 Answer without refusing</h2><button class="icon" data-rf="close" title="Close" aria-label="Close">✕</button></div><div class="rf-body"></div>';
    body = dlg.querySelector('.rf-body');
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => { clearInterval(timer); timer = null; });
    dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rf]'); if (!b) return;
      const what = b.dataset.rf;
      if (what === 'close') { dlg.close(); return; }
      b.disabled = true;
      try {
        if (what === 'setup' || what === 'redo') { const r = await api('/setup', { unload: true }); v = r.view; said = 'Started.'; asking = false; }
        else if (what === 'stop') { await api('/stop', {}); said = 'Stopped.'; }
        else { const r = await api('/switch', { on: what === 'on' || what === 'keep', keep: what === 'keep' }); v = r.view; said = r.how === 'live' ? 'Done, live.' : what === 'off' ? 'Off. The brain loads as built before your next message.' : 'On. The brain loads with it before your next message.'; onChange(v); }
      } catch (x) { said = x.message; if (x.view) v = x.view; }
      await refresh();
    });
  };
  const draw = () => { if (body && v) body.innerHTML = refusalCardHtml(v, { said, asking }); };
  const refresh = async () => {
    try { v = await api(''); } catch {}
    draw();
    clearInterval(timer); timer = null;
    if (v?.running && dlg?.open) timer = setInterval(async () => { try { v = await api(''); draw(); if (!v.running) { clearInterval(timer); timer = null; onChange(v); } } catch {} }, 2000);
  };
  const open = async (first = '') => { make(); said = first; v = await api('').catch(() => null); asking = Boolean(v && !v.result); draw(); if (!dlg.open) dlg.showModal?.(); await refresh(); dlg.querySelector('.rf-body button')?.focus(); };
  // The menu row: a brain that's set up flips at once (with a short line); anything else opens the card.
  const pick = async () => {
    let now = null; try { now = await api(''); } catch {}
    if (!now || now.why || now.running || now.pending || !now.result) return open();
    try { const r = await api('/switch', { on: !now.on }); onChange(r.view); note(`Answer without refusing: ${r.on ? 'on' : 'off'}${r.how === 'live' ? '' : '. The brain loads again before your next message'}.`); }
    catch (x) { open(x.message); }
  };
  return { open, pick };
}

// A short line at the foot of the window that fades by itself.
function note(text) {
  const n = document.createElement('div');
  n.className = 'rf-note'; n.setAttribute('role', 'status'); n.textContent = text;
  document.body.appendChild(n);
  setTimeout(() => n.remove(), 5000);
}
