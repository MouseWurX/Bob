// For dry-run-quants.sh only: writes a tiny mixture-of-experts GGUF (8 experts, 2 layers) or its llama-imatrix counts,
// so the dry run's cut uses Bob's real cutter on a real file.   node dry-make-moe.mjs brain|counts <out>
import fs from 'node:fs';
function kv(key, type, value) {
  const k = Buffer.from(key); const h = Buffer.alloc(12 + k.length); h.writeBigUInt64LE(BigInt(k.length)); k.copy(h, 8); h.writeUInt32LE(type, 8 + k.length);
  let v; if (type === 8) { const s = Buffer.from(value); v = Buffer.alloc(8 + s.length); v.writeBigUInt64LE(BigInt(s.length)); s.copy(v, 8); } else { v = Buffer.alloc(4); v.writeUInt32LE(value); }
  return Buffer.concat([h, v]);
}
function makeGguf(file, kvs, tensors) {
  const parts = [Buffer.alloc(24)]; parts[0].write('GGUF', 0, 'latin1'); parts[0].writeUInt32LE(3, 4); parts[0].writeBigUInt64LE(BigInt(tensors.length), 8); parts[0].writeBigUInt64LE(BigInt(kvs.length), 16);
  for (const [k, t, v] of kvs) parts.push(kv(k, t, v));
  let off = 0; const datas = [];
  for (const t of tensors) {
    const n = Buffer.from(t.name); const b = Buffer.alloc(8 + n.length + 4 + 8 * t.dims.length + 12);
    let o = 0; b.writeBigUInt64LE(BigInt(n.length), o); o += 8; n.copy(b, o); o += n.length; b.writeUInt32LE(t.dims.length, o); o += 4;
    for (const d of t.dims) { b.writeBigUInt64LE(BigInt(d), o); o += 8; } b.writeUInt32LE(0, o); o += 4; b.writeBigUInt64LE(BigInt(off), o);
    parts.push(b);
    const count = t.dims.reduce((a, x) => a * x, 1); const d = Buffer.alloc(count * 4); for (let i = 0; i < count; i++) d.writeFloatLE(t.fill(i), i * 4);
    const pad = Math.ceil(d.length / 32) * 32 - d.length; datas.push(Buffer.concat([d, Buffer.alloc(pad)])); off += d.length + pad;
  }
  let head = Buffer.concat(parts); head = Buffer.concat([head, Buffer.alloc(Math.ceil(head.length / 32) * 32 - head.length)]);
  fs.writeFileSync(file, Buffer.concat([head, ...datas]));
}
const [what, out] = process.argv.slice(2), E = 8, EMB = 64, FF = 32;
if (what === 'counts') makeGguf(out, [['general.type', 8, 'imatrix']], [0, 1].map((L) => ({ name: `blk.${L}.ffn_gate_exps.weight.counts`, dims: [E], fill: (i) => (L ? 8 - i : i) })));
else makeGguf(out, [['general.architecture', 8, 'qwen3moe'], ['general.name', 8, 'Tiny MoE'], ['qwen3moe.block_count', 4, 2], ['qwen3moe.expert_count', 4, E], ['qwen3moe.expert_used_count', 4, 2], ['general.file_type', 4, 1]], [
  { name: 'token_embd.weight', dims: [EMB, 16], fill: (i) => i % 7 },
  ...[0, 1].flatMap((L) => ['gate', 'up', 'down'].map((k) => ({ name: `blk.${L}.ffn_${k}_exps.weight`, dims: k === 'down' ? [FF, EMB, E] : [EMB, FF, E], fill: (i) => 100 * Math.floor(i / (EMB * FF)) + (i % 5) })).concat([{ name: `blk.${L}.ffn_gate_inp.weight`, dims: [EMB, E], fill: (i) => i % 3 }]))]);
