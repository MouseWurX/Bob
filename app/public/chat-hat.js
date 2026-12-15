// Who answers in this chat (src/chat-hats.js, Dec 13 2026): the 🎩 menu next to Effort. Bob, or one of his hats
// (Coding, Spreadsheets, Research, Images & video, Review), for every message in the chat you're in. Hidden in chats
// where someone else answers (a chat head, a guest chat).
import { esc } from './util.js';

export function hatTip(label, hat) {
  return hat ? `${label} answers every message in this chat. Pick Bob to go back to plain Bob.` : 'Bob answers here, and hands jobs to his hats when one fits. Pick a hat to have it answer every message in this chat.';
}

export function createHatPicker({ note = () => {}, session, fetchImpl = (u, o) => fetch(u, o), doc = globalThis.document }) {
  const wrap = doc?.getElementById('hatPick'), sel = doc?.getElementById('hatSel');
  if (!wrap || !sel) return { load() {}, view: () => null };
  let view = { hat: '', canWear: false, choices: [] };
  function draw() {
    wrap.hidden = !view.canWear || !view.choices.length;
    if (wrap.hidden) return;
    sel.innerHTML = view.choices.map((c) => `<option value="${esc(c.id)}" ${c.id === view.hat ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
    const label = view.choices.find((c) => c.id === view.hat)?.label || 'Bob';
    wrap.title = hatTip(label, view.hat);
    wrap.classList.toggle('on', Boolean(view.hat));
  }
  async function load() {
    try { view = await (await fetchImpl('/api/chat-hat?session=' + encodeURIComponent(session()))).json(); } catch { view = { hat: '', canWear: false, choices: [] }; }
    draw();
  }
  sel.addEventListener('change', async () => {
    try {
      const r = await fetchImpl('/api/chat-hat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bob': '1' }, body: JSON.stringify({ sessionId: session(), hat: sel.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      view.hat = j.hat; draw();
      note(j.hat ? `${j.label} answers every message in this chat now.` : 'Bob answers in this chat again.');
      globalThis.dispatchEvent?.(new CustomEvent('bob-chat-hat', { detail: { session: session(), hat: j.hat } }));
    } catch (e) { note(e.message, 'error'); load(); }
  });
  load();
  return { load, view: () => view };
}
