// Dec 6 2026 (the owner: "you should be able to rent the brains, be it pay per answer or a pay by the second machine ...
// and also other chat heads, and then tie them into the lab items for when you need multiple agents to run the lab").
// One list of every brain a Lab job can use as one of its agents, and one way to ask any of them:
//   own       the brain Bob is running now (free)
//   rental:x  a rented brain from Settings, Online services: pay per answer (OpenRouter, Together, Lambda, any address),
//             RunPod serverless (by the second, switches itself off) or a machine by the minute (RunPod, Vast, Lambda).
//             It goes through Bob's own Rentals: the same caps, ledger and stop timers as a chat. The Lab's Start button
//             is the owner's press for that one job.
//   head:x    a chat head on the owner's own key (Settings, Agents): Claude, OpenAI, Gemini, OpenRouter, MiniMax.
// teachOk says whether an agent's answers may be used to teach another brain (their terms, checked Dec 6 2026):
// Claude, Gemini and OpenAI models never; MiniMax yes; open models on any host yes, under the model's own licence
// (Together's and OpenRouter's terms hand that to the model's maker). Agents that can't teach can still do Lab jobs
// that teach nothing.
import { rentalsOf, rentalReady, serviceOf } from './rental.js';
import { cloudHelpers } from './cloud.js';
import { learnBrain } from './lab-learn.js';

const PAY = { answer: 'pay per answer', serverless: 'by the second, switches itself off', machine: 'a machine by the minute' };
// Models whose makers' terms forbid training other models on their answers, wherever they are served from.
const CLOSED_MODEL = [
  [/claude|anthropic/i, 'Claude can\'t teach: Anthropic\'s terms forbid training competing AI models on it.'],
  [/gemini(?!.*gemma)|google\/(?!gemma)/i, 'Gemini can\'t teach: Google\'s terms forbid developing competing models with it.'],
  [/^(openai\/)?(gpt-(?!oss)|o\d|chatgpt)/i, 'OpenAI\'s models can\'t teach: their terms aren\'t checked for this.'],
  [/grok|x-ai\//i, 'Grok can\'t teach: its terms aren\'t checked for this.']
];
const CLOSED_HOST = { gemini: CLOSED_MODEL[1][1], anthropic: CLOSED_MODEL[0][1], openai: CLOSED_MODEL[2][1] };
export function teachWhy({ service = '', model = '' } = {}) {
  if (CLOSED_HOST[service]) return CLOSED_HOST[service];
  const hit = CLOSED_MODEL.find(([re]) => re.test(String(model)));
  return hit ? hit[1] : '';
}

// Every agent, for the page. Never a key.
export function labAgents(lab, { env } = {}) {
  const out = [];
  const b = learnBrain(lab.brain);
  out.push({ id: 'own', name: b.ready ? `${lab.brain?.brainLabel?.(b.model) || b.model} (the brain Bob is running now)` : 'The brain Bob is running now', kind: 'own', pay: 'free', ready: Boolean(b.ready), why: b.ready ? '' : b.why, teachOk: true });
  const R = rentalsOf(lab.cfg);
  for (const r of R.list) {
    const s = serviceOf(r.service); if (!s) continue;
    const ready = rentalReady(lab.cfg, r, env);
    const why = teachWhy({ service: s.id, model: r.model });
    out.push({ id: `rental:${r.id}`, name: `${r.name} (rented: ${s.name})`, kind: 'rental', pay: PAY[s.kind] || '', ready: ready.ok, why: ready.ok ? '' : ready.why, teachOk: !why, teachWhy: why, model: r.model });
  }
  let heads = []; try { heads = cloudHelpers(lab.cfg, env); } catch {}
  for (const h of heads) {
    const why = teachWhy({ service: h.id === 'gemini' || h.id === 'anthropic' || h.id === 'openai' ? h.id : '', model: h.model });
    out.push({ id: `head:${h.id}`, name: `${h.name}: ${h.model} (chat head, your key)`, kind: 'head', pay: 'pay per answer', ready: true, why: '', teachOk: !why, teachWhy: why, model: h.model });
  }
  return out;
}

// Asks one agent. -> { message: { content, tool_calls?, reasoning? }, usd }
export function agentCaller(lab, id, { env, jobId = 'lab', fetchImpl = fetch } = {}) {
  if (id === 'own') {
    const b = learnBrain(lab.brain);
    if (!b.ready) throw new Error(b.why);
    const url = `${String(b.url).replace(/\/+$/, '')}/v1`;
    return async ({ messages, tools, temperature }) => {
      const r = await fetchImpl(`${url}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, ...(tools?.length ? { tools } : {}), temperature: temperature ?? 1, max_tokens: 4096 }) });
      if (!r.ok) throw new Error(`Bob's brain said ${r.status}`);
      const j = await r.json(); return { message: j.choices?.[0]?.message || {}, usd: 0 };
    };
  }
  if (id.startsWith('rental:')) {
    const rentals = lab.brain?.rentals;
    const rental = rentalsOf(lab.cfg).list.find((r) => r.id === id.slice(7));
    if (!rentals || !rental) throw new Error('That rented brain isn\'t in Settings any more.');
    const job = { id: jobId, rentOk: true };
    const call = async ({ messages, tools }) => {
      const before = rentals.spent();
      const reply = await rentals.chat(rental, { messages, tools, job });
      const m = { content: reply.content || '', ...(reply.tool_calls?.length ? { tool_calls: reply.tool_calls.map((c) => ({ type: 'function', function: { name: c.function?.name, arguments: typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments || {}) } })) } : {}) };
      return { message: m, usd: Math.max(0, rentals.spent() - before) };
    };
    call.done = () => rentals.turnDone(job); // the machine stops once nothing uses it
    call.machineCost = () => { const run = rentals.running.get(rental.id); return run && run.kind === 'machine' ? rentals.machineCost(run) : 0; };
    return call;
  }
  if (id.startsWith('head:')) {
    const h = cloudHelpers(lab.cfg, env).find((x) => x.id === id.slice(5));
    if (!h) throw new Error('That chat head is off or has no key.');
    if (h.type !== 'openai') throw new Error(`${h.name} can't be asked from the Lab yet.`);
    const key = (env || {})[h.apiKeyEnv] ?? undefined;
    return async ({ messages, tools, temperature }) => {
      const k = key || (await import('./cloud.js')).keyEnv()[h.apiKeyEnv];
      const r = await fetchImpl(`${h.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` }, body: JSON.stringify({ model: h.model, messages, ...(tools?.length ? { tools } : {}), temperature: temperature ?? 0, max_tokens: 6000 }) });
      if (!r.ok) throw new Error(`${h.name} said ${r.status}`);
      const j = await r.json(); return { message: j.choices?.[0]?.message || {}, usd: Number(j.usage?.cost) || 0 };
    };
  }
  throw new Error('No such agent.');
}
