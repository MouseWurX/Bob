// Cloud helpers: paid AI services Bob may hand one job to, as a sub-agent. Off unless switched on.
// Keys are never stored by Bob: they come from Windows environment variables you set yourself.
// Addresses are fixed here, so a settings file can't redirect your text somewhere else.
import { deadline as withDeadline } from './hang-guard.js'; // item 212: every network call has a deadline
import { execFileSync } from 'node:child_process';
import { savedKey, saveKey, userKeysOn, OWNER_KEYS } from './secret-box.js';
import { saveSettings } from './config.js';

// A key added in Windows after Bob started isn't in process.env yet, so also look in the user's
// saved environment (HKCU\Environment). The key's value never leaves this module except in the request to its provider.
// Looked-up registry values are cached for a minute, so the UI's polling doesn't start reg over and over.
const regCache = new Map();
export function keyEnv() {
  return new Proxy(process.env, {
    get(target, k) {
      if (typeof k !== 'string') return undefined;
      // 👥 another user is in (profiles.js): only their own saved keys, never the owner's environment or registry
      if (userKeysOn() && !OWNER_KEYS.includes(k)) return (/^[A-Z0-9_]{3,64}$/.test(k) && savedKey(k)) || undefined;
      if (target.BOB_KEYS === 'store') return (/^[A-Z0-9_]{3,64}$/.test(k) && savedKey(k)) || undefined; // a test Bob (BOB_KEYS=store): only keys saved in its own locked store, never its environment or the registry. Not a setting.
      if (target[k]) return target[k];
      if (target.BOB_KEYS === 'env') return undefined; // a test Bob (BOB_KEYS=env): only the keys it was started with, never the registry or the locked store. Not a setting.
      if (!/^[A-Z0-9_]{3,64}$/.test(k)) return undefined;
      if (process.platform !== 'win32') return savedKey(k) || undefined; // 🔐 a key saved in Settings (secret-box.js)
      const hit = regCache.get(k);
      if (hit && Date.now() - hit.at < 60000) return hit.value || savedKey(k) || undefined; // Dec 6: a key saved in Settings after a miss was cached counts at once (Gemini showed "No key yet" after Save key)
      let value;
      try {
        // stderr is ignored: reg prints "unable to find" there when the key is missing, and that
        // must never reach Bob's own stderr (the PowerShell launcher treats stderr as fatal).
        const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', k], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 3000, encoding: 'utf8' });
        const m = out.match(/REG_(?:EXPAND_)?SZ\s+(.+)\s*$/m);
        value = m ? m[1].trim() : undefined;
      } catch { value = undefined; }
      regCache.set(k, { at: Date.now(), value });
      return value || savedKey(k) || undefined;
    }
  });
}

export const CLOUD_PROVIDERS = [
  { id: 'anthropic', name: 'Claude (Anthropic)', type: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKeyEnv: 'ANTHROPIC_API_KEY', defaultModel: 'claude-sonnet-5-5', models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], keyPage: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', name: 'OpenAI', type: 'openai', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', defaultModel: '', keyPage: 'https://platform.openai.com/api-keys' },
  { id: 'gemini', name: 'Gemini (Google)', type: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKeyEnv: 'GEMINI_API_KEY', defaultModel: '', keyPage: 'https://aistudio.google.com/apikey' },
  // Dec 6 2026: MiniMax, so its key can be pasted in Settings, Online services (the Lab's Teach with parents reads MINIMAX_API_KEY).
  { id: 'minimax', name: 'MiniMax', type: 'openai', baseUrl: 'https://api.minimax.io/v1', apiKeyEnv: 'MINIMAX_API_KEY', defaultModel: 'MiniMax-M4', keyPage: 'https://platform.minimax.io' },
  { id: 'openrouter', name: 'OpenRouter (many models)', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKeyEnv: 'OPENROUTER_API_KEY', defaultModel: '', keyPage: 'https://openrouter.ai/keys' }
];

// Providers from the built-in list that are switched on, have a model picked, and have a key on this PC.
// Older config.json "cloud" entries still work too.
export function cloudHelpers(cfg, env = keyEnv()) {
  const on = cfg.cloudHelpers || {};
  const out = [];
  for (const p of CLOUD_PROVIDERS) {
    const s = on[p.id] || {};
    const model = s.model || p.defaultModel;
    if (s.enabled === true && model && env[p.apiKeyEnv]) out.push({ ...p, model, maxTokens: s.maxTokens || 4000 });
  }
  for (const c of cfg.cloud || []) {
    if (c.enabled && c.apiKeyEnv && env[c.apiKeyEnv] && !out.some((o) => o.name === c.name)) out.push({ id: c.name, type: 'openai', maxTokens: 4000, ...c });
  }
  return out;
}

export function cloudStatus(cfg, env = keyEnv()) {
  const on = cfg.cloudHelpers || {};
  return CLOUD_PROVIDERS.map((p) => ({
    id: p.id, name: p.name, keyFound: Boolean(env[p.apiKeyEnv]), keySaved: Boolean(savedKey(p.apiKeyEnv)), apiKeyEnv: p.apiKeyEnv, keyPage: p.keyPage,
    enabled: on[p.id]?.enabled === true, model: on[p.id]?.model || p.defaultModel, models: p.models || []
  }));
}

export async function askCloud(c, task, signal, env = keyEnv()) {
  const key = env[c.apiKeyEnv];
  if (!key) throw new Error(`No key for ${c.name} on this replicant matrix.`);
  if (c.type === 'anthropic') {
    const res = await fetch(`${c.baseUrl}/messages`, {
      method: 'POST', signal: withDeadline(signal, 10 * 60_000),
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: c.model, max_tokens: c.maxTokens, messages: [{ role: 'user', content: task }] })
    });
    if (!res.ok) throw new Error(`${c.name} returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    return { text: (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n') || '(no answer)', usage: { in: j.usage?.input_tokens, out: j.usage?.output_tokens } };
  }
  const res = await fetch(`${c.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST', signal: withDeadline(signal, 10 * 60_000),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: c.model, max_tokens: c.maxTokens, messages: [{ role: 'user', content: task }] })
  });
  if (!res.ok) throw new Error(`${c.name} returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { text: j.choices?.[0]?.message?.content || '(no answer)', usage: { in: j.usage?.prompt_tokens, out: j.usage?.completion_tokens } };
}

// Dec 6 2026 (the owner: "i got the chat head to work but i cant add the fucking api"): a key pasted in Settings goes to
// the locked store (secret-box.js), which keyEnv() already reads. Pasting one switches that helper on (it still asks
// every time); removing it switches it off. The value is never logged or returned.
export function saveCloudKey(cfg, id, key, { save = saveKey, settings = saveSettings } = {}) {
  const p = CLOUD_PROVIDERS.find((x) => x.id === id);
  if (!p) return { error: 'Unknown service.' };
  const v = String(key || '').trim();
  if (v && (v.length < 10 || v.length > 400 || /\s/.test(v))) return { error: 'That doesn\'t look like an API key. Copy the whole key, with no spaces.' };
  save(cfg, p.apiKeyEnv, v);
  settings(cfg, { cloudHelpers: { ...(cfg.cloudHelpers || {}), [p.id]: { ...(cfg.cloudHelpers?.[p.id] || {}), enabled: Boolean(v) } } }); // removing the key switches it off too
  return { name: p.name, saved: Boolean(v) };
}

// Dec 10 2026 (the owner keeps his Gemini key in a text file; Claude never reads keys): Settings, Connectors can point a
// Cloud helper at a .txt file instead of pasting. Bob reads the file himself, takes the key out of it (a bare key, or a
// NAME=key line), and saves it locked exactly as if it had been pasted. The path is remembered (cfg.cloudKeyFiles), and
// the file is read again each time Bob starts, so a new key put in the file is picked up. Neither the key nor the file's
// words are ever logged, shown or sent back: only whether a key was found.
export function keyFromText(text) {
  const words = String(text || '').split(/\r?\n/).map((l) => l.trim().replace(/^(export\s+|set\s+)?[A-Z][A-Z0-9_]{1,63}\s*[=:]\s*/i, '').replace(/^["']|["']$/g, '').trim()).filter(Boolean);
  const looks = (w) => /^[\w.~+/-]{20,400}$/.test(w);
  return words.find((w) => /^AIza[\w-]{30,}$/.test(w)) || words.find(looks) || '';
}
export async function loadCloudKeyFile(cfg, id, file, { read = (p) => import('node:fs').then((fs) => fs.readFileSync(p, 'utf8')), save = saveKey, settings = saveSettings } = {}) {
  const p = CLOUD_PROVIDERS.find((x) => x.id === id);
  if (!p) return { error: 'Unknown service.' };
  const where = String(file || '').trim();
  if (!where || !/\.(txt|key)$/i.test(where)) return { error: 'Pick a .txt file that holds the key.' };
  let text;
  try { text = await read(where); } catch { return { error: 'I couldn\'t open that file. Check the path.' }; }
  const key = keyFromText(text);
  text = '';
  if (!key) return { error: 'I didn\'t find a key in that file. It should hold just the key, on a line of its own.' };
  const r = saveCloudKey(cfg, id, key, { save, settings });
  if (r.error) return r;
  settings(cfg, { cloudKeyFiles: { ...(cfg.cloudKeyFiles || {}), [id]: where } });
  return { name: p.name, saved: true, file: where };
}
// At start: every remembered key file read again (a missing file is left alone; the locked key stays).
export async function reloadCloudKeyFiles(cfg, opts = {}) {
  const out = [];
  for (const [id, file] of Object.entries(cfg.cloudKeyFiles || {})) {
    if (!file) continue;
    const r = await loadCloudKeyFile(cfg, id, file, opts).catch(() => ({ error: 'unreadable' }));
    out.push({ id, ok: !r.error });
  }
  return out;
}

// Dec 10 2026 (the owner, at the web-service form: "name, site, authorization, bearer? what the fuck?"): one plain
// "GitHub token" box. Paste the token and Bob fills in the rest himself: the GitHub web service (api.github.com, sent
// as a Bearer token), "Let Bob call web services" switched on, the token locked. The chat heads and Bob then read your
// repositories (private ones too) with call_api; anything that changes a repository shows a card first. Empty removes it.
export const GITHUB_API = { id: 'github', name: 'GitHub', base: 'https://api.github.com', header: 'Authorization', prefix: 'Bearer' };
export async function saveGithubToken(cfg, token, { save = saveKey, settings = saveSettings } = {}) {
  const { moreTools, cleanMoreTools, apiKeyName } = await import('./more-tools.js');
  const v = String(token || '').trim();
  if (v && (v.length < 20 || v.length > 400 || /\s/.test(v))) return { error: 'That doesn\'t look like a GitHub token. Copy the whole token, with no spaces.' };
  const m = moreTools(cfg);
  const old = m.apis.find((a) => /^https:\/\/api\.github\.com$/i.test(a.base));
  const apis = [{ ...GITHUB_API, id: old?.id || GITHUB_API.id }, ...m.apis.filter((a) => a !== old)];
  const id = apis[0].id;
  settings(cfg, { moreTools: cleanMoreTools({ ...m, webApi: v ? true : m.webApi, apis }) });
  save(cfg, apiKeyName(id), v);
  return { saved: Boolean(v) };
}
export async function githubTokenSaved(cfg, { has = (k) => Boolean(savedKey(k)) } = {}) {
  const { moreTools, apiKeyName } = await import('./more-tools.js');
  const a = moreTools(cfg).apis.find((x) => /^https:\/\/api\.github\.com$/i.test(x.base));
  return Boolean(a && has(apiKeyName(a.id)));
}
