// Dec 6 2026 (the owner: "rental brains should be a few drop down boxes to make your selections, a few buttons of radio
// buttons, and then it should be starting the pod"). One picker for renting a brain, used by Settings (Add a rental),
// the Workbench (Teach with parents, Chat on a rented card, Make it smaller and Cut experts on a rented card) and the
// Forge: where (a drop-down), which brain (a drop-down of Bob's list, best for the job first), the card (buttons) and the
// most to spend (buttons). Brains and cards are linked both ways: a brain offers only the cards that hold it, cheapest
// picked, and a picked card greys out the brains too big for it. The list comes from /api/lab/rent-choices.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COUNTS = [1, 2, 4, 8];
const JOB_WORDS = { code: 'code', lookup: 'looking things up', tools: 'using tools', chat: 'chat', '3d': 'Unreal and Blender' };
export const newRentPick = (o = {}) => ({ service: '', brain: '', card: '', cards: 1, spend: 5, have: null, haveWhy: '', ...o });

// Card memory a brain needs. A chat on one card counts its chat memory (1 GB per 16K words) like the rented chat's check.
export function needOf(b, { ctx = 0 } = {}) {
  if (!b || b.answerOnly) return 0;
  if (ctx && b.ggufBytes) return Math.round(((b.ggufBytes / 1e9) * 1.04 + ctx / 16384 + 1.5) * 10) / 10;
  return b.needGB || 0;
}
// Every card size, cheapest first: the fewest cards on one machine that hold needGB, or why it can't.
export function fitCards(needGB, cards, { maxCards = 8 } = {}) {
  return (cards || []).map((c) => {
    const gb = Number(c.gb || c.id);
    const n = needGB > 0 ? COUNTS.find((k) => k <= maxCards && gb * k >= needGB) : 1;
    if (!n) return { ...c, fits: false, why: `too small: it needs about ${Math.ceil(needGB)} GB${maxCards === 1 ? ' on one card' : ''}` };
    return { ...c, cards: n, perHour: Math.round(c.perHour * n * 100) / 100, label: n > 1 ? `${n} × ${c.name}` : c.name, fits: true };
  }).sort((a, b) => (a.fits === b.fits ? (a.perHour || 0) - (b.perHour || 0) : a.fits ? -1 : 1));
}
const fitsOn = (b, card, cards, o) => !b.answerOnly && fitCards(needOf(b, o), cards.filter((c) => c.id === card), o).some((c) => c.fits);

// The brains a picker offers. need: 'hf' (a full-size brain from Hugging Face), 'gguf' (a running file) or 'any'.
export function brainsFor(ch, need = 'any') {
  return (ch?.brains || []).filter((b) => (need === 'hf' ? b.hf : need === 'gguf' ? b.gguf : true));
}
// Why a brain can't be picked right now, or ''.
export function brainWhy(st, ch, b, o = {}) {
  const s = (ch.services || []).find((x) => x.id === st.service), kind = o.kind || s?.kind;
  if (kind === 'answer') return st.have && !st.have[b.id] ? `not on ${s?.name || 'this service'}` : '';
  if (b.answerOnly) return 'too big for one machine: pay per answer only';
  if (o.anyCard) return ''; // making small files or cutting: the brain needn't fit on the card
  const cards = o.cards || ch.cards || [];
  if (!fitCards(needOf(b, o), cards, o).some((c) => c.fits)) return 'too big for these cards';
  if (st.card && st.ownCard && !fitsOn(b, st.card, cards, o)) return `too big for the ${cards.find((c) => c.id === st.card)?.name || 'card'} you picked`;
  return '';
}

// opts: job (a council job group, for "good at"), need, kind (fixes the service kind: 'machine' for the Lab's own pods),
// services (false: no Where), cards (the sizes on offer; default the rental cards), maxCards, ctx (a chat's memory),
// spend (false: no money buttons), anyCard (the job doesn't need the brain on the card: making small files), other
// (true: the last brain option is "Another brain: type its Hugging Face name").
export function rentPickHtml(st, ch, o = {}) {
  if (!ch) return '<p class="muted">Loading the brains you can rent…</p>';
  const p = o.prefix || 'rp', services = (ch.services || []).filter((s) => !o.kinds || o.kinds.includes(s.kind));
  const s = services.find((x) => x.id === st.service), kind = o.kind || s?.kind;
  const where = o.services === false ? '' : `<label>Where <select data-rp="service" data-rpp="${p}"><option value="">(pick where to rent it)</option>${services.map((x) => `<option value="${esc(x.id)}" ${x.id === st.service ? 'selected' : ''}>${esc(x.name)}${x.keyFound === false ? ' (no key yet)' : ''}</option>`).join('')}</select></label>
    ${s ? `<p class="muted">${esc(s.what)}${s.keyFound === false ? ` <strong>No key yet:</strong> <a href="${esc(s.keyPage)}" target="_blank" rel="noopener">get one</a>, then add it as its row under Services says. You only do this once.` : ''}</p>` : ''}
    ${kind === 'answer' && st.haveWhy && s?.keyFound !== false ? `<p class="muted">${esc(st.haveWhy)}</p>` : ''}`;
  // pay per answer serves the big open brains, not Bob's own files: only those, or the ones its own list has
  const list = brainsFor(ch, o.need).filter((x) => kind !== 'answer' || (st.have ? st.have[x.id] || x.big : x.big)), good = new Set((ch.goodAt || {})[o.job] || []);
  const opt = (b) => { const why = brainWhy(st, ch, b, { ...o, kind }); return `<option value="${esc(b.id)}" ${b.id === st.brain ? 'selected' : ''} ${why && b.id !== st.brain ? 'disabled' : ''}>${esc(b.name)}${b.published ? ` (${esc(b.published.slice(0, 7))})` : ''}${why ? ` · ${esc(why)}` : ''}</option>`; };
  const groups = [
    [o.job && JOB_WORDS[o.job] ? `Good at ${JOB_WORDS[o.job]} (leaderboards, untested by us)` : '', list.filter((b) => good.has(b.id))],
    ['Big open brains, newest first', list.filter((b) => b.big && !good.has(b.id))],
    ['Brains from Bob\'s list', list.filter((b) => !b.big && !good.has(b.id))]
  ].filter(([l, xs]) => l && xs.length);
  const brainSel = `<label>Brain <select data-rp="brain" data-rpp="${p}"><option value="">(pick a brain)</option>${groups.map(([l, xs]) => `<optgroup label="${esc(l)}">${xs.map(opt).join('')}</optgroup>`).join('')}${o.other ? `<option value="other" ${st.brain === 'other' ? 'selected' : ''}>Another brain: type its Hugging Face name</option>` : ''}</select></label>`;
  const b = list.find((x) => x.id === st.brain);
  const facts = b ? `<p class="muted">${esc(b.what)}${b.license ? ` Licence: ${esc(b.license)}.` : ''}${/llama/i.test(b.license) ? ' A brain you make from it must have "Llama" at the start of its name.' : ''}</p>` : '';
  let cardsHtml = '';
  if (kind && kind !== 'answer') {
    const cards = o.cards || ch.cards || [], maxCards = o.maxCards || (kind === 'serverless' ? 1 : 8);
    const fit = b && !o.anyCard ? fitCards(needOf(b, o), cards, { maxCards }) : fitCards(0, cards, { maxCards: 1 });
    cardsHtml = `<fieldset><legend>Card</legend><div class="lab-mode" role="radiogroup" aria-label="Card">${fit.map((c) => `<button type="button" class="lab-chip${c.id === st.card ? ' on' : ''}" role="radio" aria-checked="${c.id === st.card}" data-rpcard="${esc(c.id)}" data-rpcards="${c.cards || 1}" data-rpp="${p}" ${c.fits ? '' : 'disabled'}>${esc(c.label || c.name)}${c.fits ? ` · $${c.perHour.toFixed(2)}/h${c.cards > 1 ? ' ⚠️' : ''}` : ` · ${esc(c.why)}`}</button>`).join('')}</div>
      ${(() => { const on = fit.find((c) => c.id === st.card && c.fits); return on?.cards > 1 ? `<p class="error"><strong>⚠️ ${on.cards} cards at once: about $${on.perHour.toFixed(2)} an hour, ${on.cards} times one card,</strong> billed while the machine runs. Only for a brain that doesn't fit one card.</p>` : b && !st.card && kind !== 'answer' ? `<p class="muted">${esc(b.name)} needs several cards on one machine, which costs more: pick one above if you want it.</p>` : ''; })()}
      ${b && !o.anyCard && st.card ? `<p class="muted">Only the cards that hold all of ${esc(b.name)} can be picked; the cheapest is picked for you.</p>` : o.anyCard ? '<p class="muted">This job doesn\'t need the whole brain on the card, so the cheapest card is fine.</p>' : ''}</fieldset>`;
  }
  const spend = o.spend === false ? '' : `<fieldset><legend>Most to spend</legend><div class="lab-mode" role="radiogroup" aria-label="Most to spend">${(ch.spend || [2, 5, 20, 50]).map((d) => `<button type="button" class="lab-chip${Number(st.spend) === d ? ' on' : ''}" role="radio" aria-checked="${Number(st.spend) === d}" data-rpspend="${d}" data-rpp="${p}">$${d}</button>`).join('')}</div><p class="muted">It stops itself there, whatever happens.</p></fieldset>`;
  return `<div class="rent-pick">${where}${brainSel}${facts}${cardsHtml}${spend}</div>`;
}

// Picks the cheapest card that holds the brain (or keeps the one picked when it still fits).
export function settleCard(st, ch, o = {}) {
  const s = (ch?.services || []).find((x) => x.id === st.service), kind = o.kind || s?.kind;
  if (!kind || kind === 'answer') { st.card = ''; st.cards = 1; return; }
  const b = brainsFor(ch, o.need).find((x) => x.id === st.brain);
  if (!st.brain && !st.ownCard) { st.card = ''; st.cards = 1; return; } // no brain yet: no card, so no brain is greyed by one
  const fit = fitCards(b && !o.anyCard ? needOf(b, o) : 0, o.cards || ch.cards || [], { maxCards: b && !o.anyCard ? o.maxCards || (kind === 'serverless' ? 1 : 8) : 1 }).filter((c) => c.fits);
  const keep = fit.find((c) => c.id === st.card);
  const pick = keep || fit.find((c) => (c.cards || 1) === 1); // never several cards by itself (the owner's rule): that's your press

  st.card = pick ? pick.id : ''; st.cards = pick ? pick.cards : 1;
}

// A change or click inside a picker. Returns 'service' when the service changed (the caller reads which brains it has),
// true to redraw, or false when it wasn't the picker's.
export function rentPickEvent(st, ch, el, o = {}) {
  const d = el?.dataset || {};
  if (d.rp === 'service') { st.service = el.value; st.have = null; st.haveWhy = ''; settleCard(st, ch, o); return 'service'; }
  if (d.rp === 'brain') { st.brain = el.value; if (!st.ownCard) st.card = ''; settleCard(st, ch, o); return true; } // cheapest, unless you picked the card yourself
  if (d.rpcard) { if (st.card === d.rpcard && (st.cards || 1) === (Number(d.rpcards) || 1)) { st.card = ''; st.cards = 1; st.ownCard = false; return true; } st.card = d.rpcard; st.cards = Number(d.rpcards) || 1; st.ownCard = true; return true; }
  if (d.rpspend) { st.spend = Number(d.rpspend); return true; }
  return false;
}
// Reads which brains a pay-per-answer service has (its own list, by its own names). api: the page's fetch helper.
export async function loadHave(st, api) {
  st.have = null; st.haveWhy = '';
  if (!st.service) return;
  try { const r = await api(`/api/lab/rent-choices/on?service=${encodeURIComponent(st.service)}`); st.have = r.have || null; st.haveWhy = r.have ? `${Object.keys(r.have).length} of Bob's brains are on it.` : /key yet/.test(r.why || '') ? '' : r.why || ''; }
  catch (e) { st.haveWhy = e.message; }
}
