// Dec 6 2026 (the owner: "rental brains should be a few drop down boxes to make your selections, a few buttons of radio
// buttons, and then it should be starting the pod ... are models linked to card sizes and vice versa?" and "same logic
// for the lab ... as well as the menu for setting them up ... and the forge").
// One list behind every "rent a brain" picker (Settings, Online services; the Lab's Workbench; the Forge):
//   brains  the open brains in Bob's list that can be rented: the really big ones (catalogue bigBrains) and the
//           catalogue's own brains (their running file), each with the card memory it needs.
//   cards   every card size with the number of cards a brain needs on one machine, so a brain offers only the cards it
//           fits and a card greys out the brains too big for it. Cheapest first.
//   goodAt  which brains suit which kind of job, from the public leaderboards of early December 2026 (unproven in our
//           lab, as we have yet to test). Ids not in the list are skipped, so a newer catalogue just adds to it.
// Pay per answer: the service's own model list says which brains it has, under which name, so nothing is typed.
// Quick rent (POST /api/lab/rent-quick) adds the picked brain to Settings' rented brains and switches its service on.
// Nothing is hired there: money is only spent when a job that uses it is started, under the caps.
import { CARDS, CARD_COUNTS, SERVICES, serviceOf, rentalsOf, cleanRental, readPrice, matchModel, money, priceLine, cleanCaps } from './rental.js';
import { saveSettings } from './config.js';

export const SPEND = [2, 5, 20, 50];
export const GOOD_AT = {
  code: ['glm-5.3', 'kimi-k3', 'deepseek-v4-pro', 'deepseek-v4.1-flash', 'qwen3.8-2.4t', 'mistral-small-4'],
  lookup: ['mimo-v2.6-pro', 'deepseek-v4.1-flash', 'glm-5.3', 'command-a-plus', 'muse-spark-open'],
  tools: ['kimi-k3', 'glm-5.3', 'mimo-v2.6-pro', 'minimax-m3', 'gpt-oss-120b'],
  chat: ['mistral-large-4', 'muse-spark-open', 'qwen3.8-2.4t', 'kimi-k3'],
  '3d': ['glm-5.3', 'kimi-k3', 'qwen3.8-2.4t']
};
const sizes = () => Object.keys(CARDS).map(Number).sort((a, b) => a - b); // read late: rental.js and this file meet in a loop of imports
const GGUF_URL = /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/resolve\/[0-9a-f]{40}\/([^?#]+\.gguf)$/i;
const RENTABLE = new Set(['chat', 'coding', 'thinking', 'vision', 'small', 'tiny']);

// Every brain a picker offers. needGB: the card memory for all of it with room for a chat (0 = pay per answer only).
export function rentBrains(catalog = {}) {
  const out = [];
  for (const b of catalog.bigBrains || []) {
    if (!b?.id || !b.hf) continue;
    const answerOnly = b.rent?.answerOnly === true || !CARDS[String(b.rent?.card)];
    out.push({ id: b.id, name: b.name, by: b.by || '', published: b.published || '', license: b.license || '', what: b.what || '', hf: b.hf, gguf: '', needGB: answerOnly ? 0 : Number(b.rent.card) * (Number(b.rent.cards) || 1), answerOnly, big: true });
  }
  for (const m of catalog.models || []) {
    if (!m?.id || !RENTABLE.has(m.category) || m.notYet || m.naughty || m.maxCardGB) continue;
    const f = (m.files || []).find((x) => x.role === 'gguf'), hit = String(f?.url || '').match(GGUF_URL);
    if (!hit) continue;
    out.push({ id: m.id, name: m.name, by: m.family || '', published: m.published || '', license: m.license || '', what: m.what || '', hf: '', gguf: `${hit[1]}/${hit[2]}`, ggufRepo: hit[1], ggufFile: hit[2], ggufBytes: Number(f.bytes) || 0, needGB: f.bytes ? Math.ceil((Number(f.bytes) / 1e9) * 1.04 + 32768 / 16384 + 1.5) : Math.ceil((Number(m.vramGB) || Number(m.sizeGB) + 1 || 8) + 4), answerOnly: false, big: false });
  }
  return out.sort((a, b) => String(b.published).localeCompare(String(a.published)));
}

// The cards for a brain needing needGB, cheapest first: each size with the fewest cards on one machine that hold it.
// maxCards 1 for serverless and the Lab's own one-card jobs. A size that can't hold it says why.
export function fitCards(needGB, { maxCards = 8 } = {}) {
  return sizes().map((gb) => {
    const id = String(gb), c = CARDS[id];
    const n = needGB > 0 ? CARD_COUNTS.find((k) => k <= maxCards && gb * k >= needGB) : 1;
    if (!n) return { card: id, name: c.name, fits: false, why: `too small: it needs about ${needGB} GB${maxCards === 1 ? ' on one card' : ''}` };
    return { card: id, cards: n, name: n > 1 ? `${n} × ${c.name}` : c.name, perHour: Math.round(c.perHour * n * 100) / 100, fits: true };
  }).sort((a, b) => (a.fits === b.fits ? (a.perHour || 0) - (b.perHour || 0) : a.fits ? -1 : 1));
}

// A pay-per-answer service's own list: which of our brains it has, by its own name for each. Read once per 10 minutes.
const lists = new Map();
export async function serviceHas(service, brains, key, { fetchImpl = fetch, now = Date.now() } = {}) {
  const s = serviceOf(service);
  if (!s || s.kind !== 'answer' || !s.baseUrl) return {};
  let hit = lists.get(s.id);
  if (!hit || now - hit.at > 600e3) {
    const r = await fetchImpl(`${s.baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`${s.name} answered ${r.status} when asked for its list of brains.`);
    const j = await r.json();
    hit = { at: now, list: Array.isArray(j) ? j : j.data || j.models || [] }; lists.set(s.id, hit);
  }
  const have = {};
  for (const b of brains) { const id = matchModel(hit.list, { hf: b.hf || b.ggufRepo || '', name: b.name }); if (id) have[b.id] = id; }
  return have;
}
export const forgetLists = () => lists.clear();

// The limits a run needs to spend up to cap: raised only where they're lower, never lowered. -> { caps, said: [...] }
export function capsFor(caps, { cap = 0, spent = 0, perHour = 0, machine = false } = {}) {
  const c = cleanCaps(caps), said = [];
  if (c.month < spent + cap) { c.month = Math.ceil((spent + cap) * 100) / 100; said.push(`this month's limit to ${money(c.month)}`); }
  if (c.job < cap) { c.job = cap; said.push(`the per-job limit to ${money(cap)}`); }
  if (machine) { const min = Math.min(24 * 60, Math.ceil((cap / Math.max(0.1, perHour)) * 60) + 10); if (c.minutes < min) { c.minutes = min; said.push(`the machine timer to ${min} minutes`); } }
  return { caps: c, said };
}

export function choicesView(lab, rentals) {
  const v = rentals?.view?.() || { services: SERVICES.map((s) => ({ id: s.id, name: s.name, kind: s.kind, what: s.what, keyPage: s.keyPage, enabled: false, keyFound: false })) };
  return {
    brains: rentBrains(lab.shop?.catalog || {}),
    cards: Object.entries(CARDS).map(([id, c]) => ({ id, name: c.name, perHour: c.perHour, say: c.say })),
    services: v.services.filter((s) => s.id !== 'other' && s.id !== 'gemini').map(({ id, name, kind, what, keyPage, enabled, keyFound }) => ({ id, name, kind, what, keyPage, enabled, keyFound })),
    rentals: (v.rentals || []).map(({ id, name, service, model, card, cards, price }) => ({ id, name, service, model, card, cards, price })),
    spend: SPEND, goodAt: GOOD_AT, spent: v.spent || 0
  };
}

const ROUTES = ['/api/lab/rent-choices', '/api/lab/rent-choices/on', '/api/lab/rent-quick'];
export async function rentChoicesRoute({ req, res, p, isLocal, lab, body, send, fetchImpl = fetch, url = '' }) {
  if (!ROUTES.includes(p)) return false;
  const rentals = lab.brain?.rentals;
  if (req.method === 'GET' && p === '/api/lab/rent-choices') { send(res, 200, choicesView(lab, rentals)); return true; }
  const q = new URL(url || req.url || '', 'http://x').searchParams;
  if (req.method === 'GET' && p === '/api/lab/rent-choices/on') {
    const s = serviceOf(q.get('service') || '');
    if (!s || s.kind !== 'answer') { send(res, 200, { service: s?.id || '', have: null }); return true; }
    const key = rentals?.env?.()[s.keyEnv] || '';
    if (!key) { send(res, 200, { service: s.id, have: null, why: `No ${s.name} key yet.` }); return true; }
    try { send(res, 200, { service: s.id, have: await serviceHas(s.id, rentBrains(lab.shop?.catalog || {}), key, { fetchImpl: rentals.fetch || fetchImpl }) }); }
    catch (e) { send(res, 200, { service: s.id, have: null, why: String(e.message || e).slice(0, 200) }); }
    return true;
  }
  if (req.method !== 'POST') return false;
  if (!isLocal) { send(res, 403, { error: 'Rented brains can only be added on this replicant matrix itself.' }); return true; }
  if (!rentals) { send(res, 400, { error: 'Rented brains aren\'t available here.' }); return true; }
  const b = await body(req);
  const s = serviceOf(String(b.service || '')), brain = rentBrains(lab.shop?.catalog || {}).find((x) => x.id === b.brain);
  if (!s || s.id === 'other') { send(res, 400, { error: 'Pick a service.' }); return true; }
  if (!brain) { send(res, 400, { error: 'Pick a brain.' }); return true; }
  const key = rentals.env()[s.keyEnv] || '';
  if (!key) { send(res, 400, { error: `No ${s.name} key yet. Get one on their site and paste it in Settings, Online services.` }); return true; }
  const r = { service: s.id, name: `${brain.name} on ${s.name.replace(/ \(.*\)$/, '')}` };
  if (s.kind === 'answer') {
    let have = {};
    try { have = await serviceHas(s.id, [brain], key, { fetchImpl: rentals.fetch || fetchImpl }); } catch (e) { send(res, 400, { error: e.message }); return true; }
    if (!have[brain.id]) { send(res, 400, { error: `${s.name} doesn't have ${brain.name}. Pick another service, or a machine.` }); return true; }
    r.model = have[brain.id];
  } else {
    if (brain.answerOnly) { send(res, 400, { error: `${brain.name} is too big for one rented machine. Pick a pay-per-answer service.` }); return true; }
    const fit = fitCards(brain.needGB, { maxCards: s.kind === 'serverless' ? 1 : 8 }).find((c) => c.card === String(b.card));
    if (!fit?.fits) { send(res, 400, { error: `${brain.name} doesn't fit on that card. Pick one of the cards shown.` }); return true; }
    r.model = brain.gguf || brain.hf; r.card = fit.card; r.cards = fit.cards; r.name += fit.cards > 1 ? `, ${fit.name}` : `, ${CARDS[fit.card].name}`;
  }
  const st = rentalsOf(lab.cfg);
  let rental = st.list.find((x) => x.service === r.service && x.model === r.model && (x.card || '') === (r.card || '') && (x.cards || 1) === (r.cards || 1));
  if (!rental) {
    rental = cleanRental(r);
    if (!rental) { send(res, 400, { error: 'That brain\'s name didn\'t pass the check.' }); return true; }
    if (s.kind === 'answer') { try { const pr = await readPrice(rental, key, rentals.fetch || fetchImpl); if (pr?.inPerM != null) rental.inPerM = pr.inPerM; if (pr?.outPerM != null) rental.outPerM = pr.outPerM; } catch {} }
    st.list.push(rental);
  }
  st.enabled[s.id] = true; // picking a service here is turning it on; nothing is hired until a job using it is started
  saveSettings(lab.cfg, { rentals: st }); lab.cfg.rentals = st;
  lab.brain?.broadcast?.({ type: 'settings-changed' });
  send(res, 200, { agent: `rental:${rental.id}`, id: rental.id, name: rental.name, price: priceLine(rental) });
  return true;
}
