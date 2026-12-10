// Dec 10 2026 Wizard card (src/walk.js): steps only the person can do, one at a time: what to do, Open for the page,
// a box for a value, Back / Done / Stop, "Step 2 of 5". A key goes straight to the locked store (/api/walk-key) and is
// never part of the answer Bob reads. A step that can't be undone asks once more before Done counts.
import { esc } from './rich.js';

export function walkApproval(ev, { add, answer, post }) {
  const w = ev.walk;
  if (!w || !Array.isArray(w.steps) || !w.steps.length) return null;
  const values = {}, saved = new Set(), ran = {};
  let at = 0, sure = false;
  const card = add('approval walk-card', `<p><strong>🧭 ${esc(w.title)}</strong> <span class="muted">Bob can't do these himself, so he'll walk you through them.</span></p><div class="walk-body"></div>`);
  const body = card.querySelector('.walk-body');
  const finish = (stopped, why = '') => {
    const done = stopped ? at : w.steps.length;
    body.innerHTML = `<div class="done">${stopped ? `Stopped after ${done} of ${w.steps.length} steps.` : `All ${w.steps.length} steps done.`} Bob carries on from here.</div>`;
    answer(JSON.stringify({ done, values, stopped: Boolean(stopped), why }));
  };
  const show = () => {
    const s = w.steps[at];
    sure = false;
    body.innerHTML = `<p class="muted">Step ${at + 1} of ${w.steps.length}</p>
      <p><strong>${esc(s.title)}</strong></p>
      <p class="walk-do">${esc(s.do).replace(/\n/g, '<br>')}</p>
      ${s.url ? `<p><button type="button" class="big walk-open">Open ${esc(new URL(s.url).host || 'the page')}</button></p>` : ''}
      ${s.run ? `<div class="walk-run"><pre><code>${esc(s.run)}</code></pre><div class="row"><button type="button" class="big walk-go">▶ Run</button><button type="button" class="big walk-copy">Copy</button></div><p class="muted walk-ran">${ran[s.n] ? esc(ran[s.n]) : `Runs ${s.cwd ? `in ${esc(s.cwd)}` : 'in your home folder'}, with the Run Hand's usual checks. The output shows in the chat.`}</p></div>` : ''}
      ${s.ask ? `<label class="walk-ask"><span>${esc(s.ask)}</span><input type="${s.secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" maxlength="8192" value="${s.secret ? '' : esc(values[s.n] || '')}"></label>${s.secret ? `<p class="muted">Saved locked as <strong>${esc(s.secret)}</strong>. Bob never sees it.${saved.has(s.secret) ? ' (Saved.)' : ''}</p>` : ''}` : ''}
      ${s.final ? '<p class="walk-final"><strong>This one can\'t be undone.</strong> Press Done only when you\'re sure.</p>' : ''}
      <p class="walk-msg muted" hidden></p>
      <div class="row"><button type="button" class="yes big walk-done">${at + 1 === w.steps.length ? 'Done, finish' : 'Done, next'}</button>${at ? '<button type="button" class="big walk-back">Back</button>' : ''}<button type="button" class="no big walk-stop">Stop</button></div>`;
    const msg = (t) => { const m = body.querySelector('.walk-msg'); m.textContent = t; m.hidden = !t; };
    body.querySelector('.walk-open')?.addEventListener('click', () => window.open(s.url, '_blank', 'noopener'));
    body.querySelector('.walk-copy')?.addEventListener('click', () => { navigator.clipboard?.writeText(s.run).then(() => msg('Copied.'), () => msg('Couldn\'t copy: select the command and copy it.')); });
    const go = body.querySelector('.walk-go');
    if (go) go.onclick = async () => {
      go.disabled = true; go.textContent = 'Running…';
      const r = await post('/api/walk-run', { id: ev.id, step: s.n }).catch(() => null);
      go.disabled = false; go.textContent = '▶ Run again';
      ran[s.n] = r?.data?.ok ? `Ran: ${r.data.result}` : `Didn't run: ${r?.data?.why || 'Bob couldn\'t start it.'}`;
      body.querySelector('.walk-ran').textContent = ran[s.n];
    };
    body.querySelector('.walk-back')?.addEventListener('click', () => { at--; show(); });
    body.querySelector('.walk-stop').onclick = () => finish(true);
    body.querySelector('.walk-done').onclick = async () => {
      const input = body.querySelector('.walk-ask input');
      const v = String(input?.value || '').trim();
      if (s.final && !sure) { sure = true; msg('Sure? Press Done again to go ahead.'); return; }
      if (s.secret) {
        if (!v && !saved.has(s.secret)) { msg(`Paste ${s.secret} first, or press Stop.`); return; }
        if (v) {
          const r = await post('/api/walk-key', { id: ev.id, step: s.n, value: v }).catch(() => null);
          if (!r?.ok || !r.data?.ok) { msg(`Couldn't save ${s.secret}${r?.data?.why ? `: ${r.data.why}` : ''}. Try again.`); return; }
          saved.add(s.secret); input.value = '';
        }
      } else if (s.ask) values[s.n] = v;
      if (at + 1 >= w.steps.length) finish(false); else { at++; show(); }
    };
  };
  show();
  return card;
}
