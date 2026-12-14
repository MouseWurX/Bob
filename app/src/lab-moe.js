// Dec 6 2026 Computer Science Lab: experts from several brains (a mixture-of-experts merge, as mergekit-moe makes them).
// Two to eight brains of the same kind and shape become one brain whose experts are their feed-forward parts. Everything
// else (the word table, attention, the norms) comes from the base brain. A new router picks the experts: each expert gets
// a few words saying what it is good at, and the router points it at those words (mergekit's "cheap_embed" way), or,
// with no words or a word table the Lab can't read, at random (mergekit's "random").
//
// No numbers are changed, only moved: each expert's tables are copied byte for byte, so this works on running files
// (Q4_K_M and the rest) as well as full-size ones, as long as every brain stores its feed-forward tables the same way.
// It runs on the processor, one table at a time. The new brain is untaught: it often rambles until it's taught back
// (the Forge's "Teach a cut brain back" on a rented card). Unproven in our lab, as we have yet to test a merged brain.
import fs from 'node:fs';
import { readGguf, brainFacts, readTensorBytes, decodeFloats, encodeFloats, writeGgufFrom, FLOAT_TYPES, GGUF_TYPES } from './lab-gguf.js';
import { seeded } from './lab-merge.js';

// Which kinds the Lab can turn into experts, and the kind the merged brain becomes.
export const MOE_KINDS = { llama: 'llama', qwen3: 'qwen3moe' };
export const MOE_MIN = 2, MOE_MAX = 8;
const FFN = ['ffn_gate', 'ffn_up', 'ffn_down'];
const blockOf = (name) => { const m = name.match(/^blk\.(\d+)\./); return m ? Number(m[1]) : -1; };
const ffnPart = (name) => { const m = name.match(/^blk\.\d+\.(ffn_gate|ffn_up|ffn_down)\.weight$/); return m ? m[1] : ''; };
const dimsEq = (a, b) => a.length === b.length && a.every((d, i) => Number(d) === Number(b[i]));

// Can these files be put together as experts? '' when they can, else why not, in words.
export function canExperts(files) {
  const [base, ...rest] = files;
  const f = brainFacts(base.g);
  if (f.experts) return `${base.name} already has experts. Pick brains without experts (dense brains).`;
  if (!MOE_KINDS[f.arch]) return `${base.name} is a ${f.arch || 'kind of'} brain. The Lab can make experts from Llama-kind brains (Llama, Mistral) and Qwen 3 brains so far.`;
  if (base.g.kvs.some((kv) => kv.type === GGUF_TYPES.ARRAY && kv.key.startsWith(`${f.arch}.`))) return `${base.name} keeps a setting per layer, and the Lab can't carry those into an experts brain yet.`;
  for (const x of rest) {
    const o = brainFacts(x.g);
    if (o.arch !== f.arch) return `${x.name} is a ${o.arch || 'different'} brain and ${base.name} is ${f.arch}. Only brains of the same kind become experts together.`;
    if (o.layers !== f.layers) return `${x.name} has ${o.layers} layers and ${base.name} has ${f.layers}. They must be the same size of brain.`;
    const by = new Map(x.g.tensors.map((t) => [t.name, t]));
    for (const t of base.g.tensors) {
      if (!ffnPart(t.name)) continue;
      const u = by.get(t.name);
      if (!u) return `${x.name} has no ${t.name}, so it isn't the same shape of brain.`;
      if (!dimsEq(u.dims, t.dims)) return `${t.name} is ${t.dims.join('x')} in ${base.name} and ${u.dims.join('x')} in ${x.name}. They aren't the same shape of brain.`;
      if (u.type !== t.type) return `${x.name} stores its ${t.name.split('.').slice(2, 3)} tables another way than ${base.name} does. Use the same kind of file for all of them (all Q4_K_M, or all full size).`;
    }
  }
  return '';
}

// The word list (tokenizer.ggml.tokens) read from the file, for the router's words. Nothing else needs it.
export function readTokens(file, g) {
  const kv = g.kvs.find((k) => k.key === 'tokenizer.ggml.tokens');
  if (!kv) return [];
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(kv.end - kv.start); fs.readSync(fd, buf, 0, buf.length, kv.start);
    let o = 8 + Number(buf.readBigUInt64LE(0)) + 4; // key, then the array's type
    const itemType = buf.readUInt32LE(o); o += 4; const n = Number(buf.readBigUInt64LE(o)); o += 8;
    if (itemType !== GGUF_TYPES.STRING) return [];
    const out = new Array(n);
    for (let i = 0; i < n; i++) { const len = Number(buf.readBigUInt64LE(o)); o += 8; out[i] = buf.toString('utf8', o, o + len); o += len; }
    return out;
  } finally { fs.closeSync(fd); }
}

// Words to word numbers, by the longest piece of the word list that fits, as a rough stand-in for the brain's own
// splitter (which the Lab doesn't carry). Good enough to point a router; not for anything else.
export function roughTokens(text, tokens) {
  const ids = new Map(); tokens.forEach((t, i) => { if (!ids.has(t)) ids.set(t, i); });
  const space = ids.has('Ġthe') || ids.has('Ġa') ? 'Ġ' : ids.has('▁the') || ids.has('▁a') ? '▁' : ' ';
  const out = [];
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let s = space + word;
    while (s.length) {
      let k = Math.min(s.length, 24), hit = -1;
      for (; k > 0; k--) { const id = ids.get(s.slice(0, k)); if (id !== undefined) { hit = id; break; } }
      if (hit < 0) { s = s.slice(1); continue; }
      out.push(hit); s = s.slice(k);
    }
  }
  return out;
}

// The router's rows: one unit-length direction per expert, the same in every layer.
export function routerRows({ file, g, words = [], n, embd, seed = 'experts' }) {
  const rows = [];
  const emb = g.tensors.find((t) => t.name === 'token_embd.weight');
  const canRead = emb && FLOAT_TYPES.has(emb.type);
  const tokens = canRead && words.some((w) => String(w || '').trim()) ? readTokens(file, g) : [];
  let byWords = 0;
  const fd = canRead && tokens.length ? fs.openSync(file, 'r') : null;
  try {
    for (let e = 0; e < n; e++) {
      const row = new Float32Array(embd);
      const ids = fd !== null ? roughTokens(words[e] || '', tokens) : [];
      if (ids.length) {
        byWords++;
        const rowBytes = emb.type === 0 ? embd * 4 : embd * 2;
        for (const id of ids) {
          const b = Buffer.alloc(rowBytes); fs.readSync(fd, b, 0, rowBytes, g.dataStart + emb.offset + id * rowBytes);
          const v = decodeFloats(b, emb.type); for (let i = 0; i < embd; i++) row[i] += v[i];
        }
      } else {
        const r = seeded(`${seed}|${e}`); for (let i = 0; i < embd; i++) row[i] = r() * 2 - 1;
      }
      let len = 0; for (let i = 0; i < embd; i++) len += row[i] * row[i];
      len = Math.sqrt(len) || 1; for (let i = 0; i < embd; i++) row[i] /= len;
      rows.push(row);
    }
  } finally { if (fd !== null) fs.closeSync(fd); }
  return { rows, way: byWords === n ? 'words' : byWords ? 'some words' : 'random' };
}

// Plan the merge: checks and sizes, nothing written. brains = [{ name, gguf, words }], the first is the base.
export function planExperts({ brains = [], used = 2 }) {
  const problems = [], notes = [];
  if (brains.length < MOE_MIN) problems.push(`Pick at least ${MOE_MIN} brains to become experts.`);
  if (brains.length > MOE_MAX) problems.push(`${MOE_MAX} experts at most.`);
  const files = [];
  for (const b of brains) { try { files.push({ name: b.name, gguf: b.gguf, words: b.words || '', g: readGguf(b.gguf) }); } catch (e) { problems.push(`${b.name}: ${e.message}`); } }
  let bytes = 0, facts = null;
  if (files.length >= MOE_MIN && files.length === brains.length && !problems.length) {
    const why = canExperts(files); if (why) problems.push(why);
    facts = brainFacts(files[0].g);
    const u = Math.floor(Number(used));
    if (!(u >= 1 && u <= files.length)) problems.push(`Experts per word goes from 1 to ${files.length}.`);
    if (!why) {
      const ffn = files[0].g.tensors.filter((t) => ffnPart(t.name)).reduce((s, t) => s + t.bytes, 0);
      bytes = files[0].g.size + ffn * (files.length - 1) + facts.layers * files.length * (Number(files[0].g.meta[`${facts.arch}.embedding_length`]) || 0) * 4;
      const emb = files[0].g.tensors.find((t) => t.name === 'token_embd.weight');
      if (!emb || !FLOAT_TYPES.has(emb.type)) notes.push(`${files[0].name}'s word table is stored small (${facts.fileType}), so the router starts at random instead of from each expert's words. Use full-size files to point it with words.`);
      else if (files.some((f) => !String(f.words).trim())) notes.push('An expert without words gets a random place in the router.');
      notes.push(`${files.length} experts, ${u || 2} working on each word: about ${Math.round((bytes / 1e9) * 10) / 10} GB, and it runs at roughly the speed of ${u || 2} of the brains, not one.`);
      notes.push('The new brain is untaught and often rambles until it\'s taught back. Test it in Challenges before you rely on it.');
    }
  }
  return { problems, notes, bytes, sizeGB: Math.round((bytes / 1e9) * 10) / 10, facts, experts: files.length };
}

// Write the experts brain.
export async function expertsGguf({ brains, used = 2, name = '', out }, { onProgress = () => {}, signal } = {}) {
  const files = brains.map((b) => ({ name: b.name, gguf: b.gguf, words: b.words || '', g: readGguf(b.gguf) }));
  const why = canExperts(files); if (why) throw new Error(why);
  const base = files[0], f = brainFacts(base.g), arch = f.arch, to = MOE_KINDS[arch], n = files.length;
  const embd = Number(base.g.meta[`${arch}.embedding_length`]);
  const ff = Number(base.g.meta[`${arch}.feed_forward_length`]);
  const { rows, way } = routerRows({ file: base.gguf, g: base.g, words: files.map((x) => x.words), n, embd, seed: name });
  const router = Buffer.alloc(n * embd * 4); rows.forEach((r, e) => Buffer.from(r.buffer).copy(router, e * embd * 4));
  const fds = files.map((x) => fs.openSync(x.gguf, 'r'));
  try {
    // Settings: the kind's own keys move to the new kind's name, and the expert counts are added.
    const kvs = [];
    for (const kv of base.g.kvs) {
      let key = kv.key;
      if (key === 'general.architecture') { kvs.push({ key, type: GGUF_TYPES.STRING, value: to }); continue; }
      if (key === 'general.name') { kvs.push({ key, type: GGUF_TYPES.STRING, value: name || kv.value }); continue; }
      if (key.startsWith(`${arch}.`) && to !== arch) key = `${to}.${key.slice(arch.length + 1)}`;
      const raw = Buffer.alloc(kv.end - kv.start); fs.readSync(fds[0], raw, 0, raw.length, kv.start);
      if (key === kv.key) { kvs.push({ raw }); continue; }
      const oldLen = Number(raw.readBigUInt64LE(0)), k = Buffer.from(key, 'utf8'), head = Buffer.alloc(8); head.writeBigUInt64LE(BigInt(k.length));
      kvs.push({ raw: Buffer.concat([head, k, raw.subarray(8 + oldLen)]) });
    }
    kvs.push({ key: `${to}.expert_count`, type: GGUF_TYPES.U32, value: n });
    kvs.push({ key: `${to}.expert_used_count`, type: GGUF_TYPES.U32, value: Math.max(1, Math.min(n, Math.floor(Number(used)) || 2)) });
    if (to !== 'llama' && ff) kvs.push({ key: `${to}.expert_feed_forward_length`, type: GGUF_TYPES.U32, value: ff });
    // Tables: everything from the base; each layer's three feed-forward tables become one stacked table of all experts,
    // and the router comes right before them. Stacking along the last size is laying the tables end to end.
    const tensors = [];
    for (const t of base.g.tensors) {
      const part = ffnPart(t.name), li = blockOf(t.name);
      if (!part) { tensors.push({ name: t.name, dims: t.dims, type: t.type, bytes: t.bytes, data: async () => readTensorBytes(fds[0], base.g, t) }); continue; }
      if (part === 'ffn_gate' || (part === 'ffn_up' && !base.g.tensors.some((x) => x.name === `blk.${li}.ffn_gate.weight`))) {
        tensors.push({ name: `blk.${li}.ffn_gate_inp.weight`, dims: [embd, n], type: 0, bytes: router.length, data: async () => router });
      }
      const twins = files.map((x) => x.g.tensors.find((u) => u.name === t.name));
      tensors.push({ name: `blk.${li}.${part}_exps.weight`, dims: [...t.dims, n], type: t.type, bytes: t.bytes * n,
        data: async () => { if (signal?.aborted) throw new Error('Stopped.'); const parts = twins.map((u, i) => readTensorBytes(fds[i], files[i].g, u)); await new Promise((r) => setImmediate(r)); return Buffer.concat(parts); } });
    }
    const res = await writeGgufFrom(out, { version: base.g.version, alignment: base.g.alignment, kvs, tensors }, { onProgress, signal });
    return { ...res, way, experts: n, arch: to };
  } finally { for (const fd of fds) fs.closeSync(fd); }
}

// Exported for tests: a float table's bytes (the router is always F32).
export const f32Bytes = (arr) => encodeFloats(arr, 0);
