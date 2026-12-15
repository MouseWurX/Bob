// Per-family settings for brains on Bob's own engine (llama.cpp), added 2026-11-02 after the tool check:
//  1. The chat template. A brain file without one (often the case for files that came from Ollama) made llama.cpp
//     fall back to plain ChatML, which garbles the tool list and the reply format for Gemma 4, GPT-OSS and Qwen3.
//     Bob now passes the family's own template from src/templates/ for those files. Files with a template keep it.
//  2. Sampling. Bob sent none, so every brain ran on llama-server's generic defaults (temperature 0.8, top-k 40).
//     Each family now gets its publisher's recommended settings, a little cooler on turns where tools are offered.
// Nothing here changes thinking (think:false, the Medium budget): those stay with the chat template switches.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ggufInfo } from './gguf.js';

export const TEMPLATE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'templates');

// Which family a brain belongs to, from its file's own metadata first, then its name.
export function familyOf(model, info) {
  const arch = String(info?.arch || '').toLowerCase();
  const hay = `${arch} ${info?.name || ''} ${model || ''}`.toLowerCase();
  if (arch.startsWith('gemma4') || /gemma[-_ ]?4/.test(hay)) return 'gemma4';
  if (/gpt[-_ ]?oss/.test(hay)) return 'gpt-oss';
  if (/qwen[-_ ]?3[-_ ]?coder|qwen3moe.*coder|coder.*qwen3/.test(hay) || (arch.startsWith('qwen3') && /coder/.test(hay))) return 'qwen3-coder';
  // Dec 4 2026: Qwen 4 (Qwen4-35B-A3B and tunes of it). Its file says qwen4exp, the same as Qwen3.8 Flash-Next, so
  // only the name tells them apart (Flash-Next keeps the Qwen3.6 settings).
  if (/qwen[-_ ]?4(?![\d.]|exp)/.test(`${info?.name || ''} ${model || ''}`.toLowerCase())) return 'qwen4';
  if (/^qwen3(?:5|6|7|8|9|next)/.test(arch) || /qwen[-_ ]?3\.[5-9]/.test(hay)) return 'qwen3.5';
  if (arch === 'qwen3' || arch === 'qwen3moe' || /qwen[-_ ]?3\b|qwen3[-_:]/.test(hay)) return 'qwen3';
  if (arch === 'qwen2' || /qwen[-_ ]?2\.5/.test(hay)) return 'qwen2.5';
  return null;
}

const TEMPLATE_FILE = { gemma4: 'gemma4.jinja', 'gpt-oss': 'gpt-oss.jinja', qwen3: 'qwen3.jinja', 'qwen3-coder': 'qwen3-coder.jinja', 'qwen3.5': 'qwen3.5.jinja', 'qwen2.5': 'qwen2.5.jinja' };

// The --chat-template-file to pass, or null to let the file's own template stand.
// lc.templates[model] (a path) always wins; "own" there means never replace it.
// force (reliability 228): the family's template even when the file has its own (a brain that kept writing its tool
// calls as text). A template set by hand still wins.
export function templateFor(lc, model, gguf, { force = false } = {}) {
  const set = lc?.templates?.[model];
  if (set === 'own') return null;
  if (typeof set === 'string' && set) return set;
  const info = ggufInfo(gguf);
  if (!info) return null; // can't read it: leave llama.cpp to it, as before
  if ((info.template || info.toolTemplate) && !force) return null;
  const fam = familyOf(model, info);
  // Gemma 4's small models (E2B, E4B) have their own template: no empty thought block when thinking is off.
  const file = fam === 'gemma4' && /\be[24]b\b/i.test(`${model} ${info.name}`) ? 'gemma4-small.jinja' : TEMPLATE_FILE[fam];
  if (!file) return null;
  const full = path.join(TEMPLATE_DIR, file);
  return fs.existsSync(full) ? full : null;
}

// Publishers' recommended sampling (model cards). temp is for normal replies; tools caps it when tools are offered,
// because picking the right tool should not be left to chance.
const SAMPLING = {
  gemma4: { temperature: 1.0, top_p: 0.95, top_k: 64, min_p: 0 },
  'gpt-oss': { temperature: 1.0, top_p: 1.0, top_k: 0, min_p: 0 },
  qwen3: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0 },
  'qwen3-thinking': { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0 },
  'qwen3-coder': { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, repeat_penalty: 1.05 },
  // 1.5.148: Qwen3.6's Best Practices, by mode. No-think (instruct): 0.7/0.8/20, presence 1.5. Thinking, general:
  // 1.0/0.95/20. Thinking, precise coding: 0.6/0.95/20. Both thinking sets use presence 0, as Qwen lists (the owner's
  // call; 1.5.68 had 1.5 there; the thinking budget in llamacpp.js still stops endless thinking).
  // repetition_penalty 1.0 is llama-server's repeat_penalty, sent so nothing else changes it.
  'qwen3.5': { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5, repeat_penalty: 1.0 },
  'qwen3.5-thinking': { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 0, repeat_penalty: 1.0 },
  'qwen3.5-thinking-coding': { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 0, repeat_penalty: 1.0 },
  'qwen2.5': { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, repeat_penalty: 1.05 },
  // Dec 4 2026: Qwen 4's model card. Thinking: 1.0/0.95/20, presence 0. No thinking: 0.7/0.8/20, presence 1.5.
  // It lists no separate coding set, so coding jobs use the thinking one.
  qwen4: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5, repeat_penalty: 1.0 },
  'qwen4-thinking': { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 0, repeat_penalty: 1.0 }
};
export const TOOL_TEMP = 0.6;

// The three Qwen3.6 presets by name (Settings shows them, and "Choose my own" starts from them).
export const QWEN_PRESETS = {
  thinking: { label: 'Thinking it through', key: 'qwen3.5-thinking' },
  coding: { label: 'Thinking through code', key: 'qwen3.5-thinking-coding' },
  quick: { label: 'Quick replies (no thinking)', key: 'qwen3.5' }
};
export const PRESET_FIELDS = { temperature: [0, 2], top_p: [0, 1], top_k: [0, 200], min_p: [0, 1], presence_penalty: [0, 2], repeat_penalty: [1, 2] };
export const qwenPreset = (id) => ({ ...SAMPLING[QWEN_PRESETS[id]?.key] });

// Only numbers in range, for the presets someone picked by hand ({} when nothing usable is left).
export function cleanPresets(v) {
  const out = { on: v?.on === true };
  for (const id of Object.keys(QWEN_PRESETS)) {
    const row = v?.[id];
    if (!row || typeof row !== 'object') continue;
    const r = {};
    for (const [k, [lo, hi]] of Object.entries(PRESET_FIELDS)) {
      const n = Number(row[k]);
      if (row[k] !== '' && row[k] != null && Number.isFinite(n)) r[k] = Math.min(hi, Math.max(lo, k === 'top_k' ? Math.round(n) : n));
    }
    if (Object.keys(r).length) out[id] = r;
  }
  return out;
}

// Which Qwen3.6 preset a request uses: no-think = quick, thinking on a coding job = coding, other thinking = thinking.
export function presetFor(think, task) {
  if (think === false) return 'quick';
  return task === 'coding' ? 'coding' : 'thinking';
}

// Sampling fields for one request (OpenAI-style body for llama-server). Empty object = llama-server's defaults.
// lc.sampling: false turns this off; lc.sampling[model] or lc.sampling[family] replaces the family's values.
// own (1.5.148, Settings, opt-in): { on, thinking, coding, quick } picked by hand for Qwen3.6 brains.
// task: 'coding' for coding jobs (the Tinker and Reviewer copies).
export function samplingFor(lc, model, gguf, { tools = false, think, task, own } = {}) {
  if (lc?.sampling === false) return {};
  const info = gguf ? ggufInfo(gguf) : null;
  const fam = familyOf(model, info);
  // Qwen3 hybrid brains think unless told not to; their thinking mode has its own settings. Instruct 2507 never thinks.
  const key = fam === 'qwen3' && think !== false && !/instruct/i.test(`${model} ${info?.name || ''}`) ? 'qwen3-thinking' : fam === 'qwen4' && think !== false ? 'qwen4-thinking' : fam;
  const preset = fam === 'qwen3.5' ? presetFor(think, task) : null;
  const key2 = preset ? QWEN_PRESETS[preset].key : key;
  const mine = preset && own?.on === true ? cleanPresets(own)[preset] || {} : {};
  const base = { ...(SAMPLING[key2] || {}), ...mine, ...(lc?.sampling?.[fam] || {}), ...(lc?.sampling?.[model] || {}) };
  if (!Object.keys(base).length) return {};
  // A temperature picked by hand is left alone; the brain's own one is cooled when tools are offered.
  if (tools && typeof base.temperature === 'number' && mine.temperature == null) base.temperature = Math.min(base.temperature, lc?.toolTemp ?? TOOL_TEMP);
  return base;
}

// 1.5.148: how long one reply may get. Qwen recommends 32,768 tokens; a brain loaded with a small context gets half of
// it for the reply (never under 2,048), so a reply on a small device can't fill the whole memory and stall there.
export function replyTokens(ctx, max = 32768) {
  const n = Number(ctx);
  if (!Number.isFinite(n) || n <= 0) return max;
  return Math.max(2048, Math.min(max, Math.floor(n / 2)));
}

// 15 Nov 2026: how a request asks a brain to think or not (step-thinking.js decides when). Qwen and most families
// read enable_thinking. GPT-OSS ignores it: its Harmony template has a reasoning level instead (Reasoning: low/medium/
// high, medium when nothing is sent). So for GPT-OSS: off = low (the GPT-OSS tool test: low 63% right calls, high 54%),
// 'high' (the Review brain, Deep thought) = high, anything else = its own medium. {} = send nothing.
// Dec 14 2026 (the owner): each Effort step asks for its own level (solo-effort.js EFFORT_THINK): false, 'low', 'high'
// or 'xhigh'. Anything else ('medium', true, undefined) leaves the brain's own level.
export function thinkKwargs(fam, think) {
  if (fam === 'gpt-oss') {
    if (think === false || think === 'low') return { chat_template_kwargs: { reasoning_effort: 'low' } };
    if (think === 'high' || think === 'xhigh' || think === 'extreme') return { chat_template_kwargs: { reasoning_effort: 'high' } };
    return {};
  }
  // Dec 4 2026: Qwen 4 reads a top-level reasoning_effort (xhigh, high = its default, low, off). Sent inside
  // chat_template_kwargs alone, the engine answers HTTP 500, so it goes at the top of the request.
  if (fam === 'qwen4') {
    if (think === false) return { reasoning_effort: 'off' };
    if (think === 'low' || think === 'high' || think === 'xhigh') return { reasoning_effort: think };
    if (think === 'extreme') return { reasoning_effort: 'xhigh' };
    return {};
  }
  return think === false ? { chat_template_kwargs: { enable_thinking: false } } : {};
}

// Dec 4 2026: a brain with a big lookup table (Qwen 4's and Qwen3.8 Flash-Next's n-gram table, about 11.5 GB on
// Qwen4-35B-A3B). The engine reads the table's rows from the drive as words need them (lazy mode, on by itself for
// tables over 4 GiB), which works only while the file is memory-mapped, so Bob never reads such a brain in whole and
// never locks it in RAM.
export const TABLE_ARCHES = ['qwen4exp'];
export const hasLookupTable = (info) => TABLE_ARCHES.includes(String(info?.arch || '').toLowerCase());
