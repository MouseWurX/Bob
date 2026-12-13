// Dec 8 2026: weights of a brain file as plain numbers, for the Lab's expert heal (src/moe-heal.js). The heal reads a
// few experts at a time out of a running file (Q4_K_M, IQ4_XS and the like), so it needs the common packed kinds, not
// only the full-size ones lab-gguf.js reads. Each kind is undone the same way as ggml's own reference code
// (ggml-quants.c, dequantize_row_*); the test checks every kind against llama.cpp's own Python reader (gguf-py) on
// fixed bytes. A kind not listed here is refused out loud, never guessed. Built-ins only: the job copies this file next
// to its worker.
import { f16ToF32 } from './lab-gguf.js';

// ggml type number: [values per block, bytes per block, name]
export const KINDS = {
  0: [1, 4, 'F32'], 1: [1, 2, 'F16'], 30: [1, 2, 'BF16'], 2: [32, 18, 'Q4_0'], 8: [32, 34, 'Q8_0'], 20: [32, 18, 'IQ4_NL'],
  10: [256, 84, 'Q2_K'], 11: [256, 110, 'Q3_K'], 12: [256, 144, 'Q4_K'], 13: [256, 176, 'Q5_K'], 14: [256, 210, 'Q6_K'], 23: [256, 136, 'IQ4_XS']
};
export const canRead = (type) => Boolean(KINDS[type]);
export const kindName = (type) => KINDS[type]?.[2] || `type ${type}`;
// Bytes for n values of a kind (n a whole number of blocks).
export function bytesFor(type, n) {
  const k = KINDS[type];
  if (!k) throw new Error(`The heal can't read weights stored as ${kindName(type)} yet.`);
  if (n % k[0]) throw new Error(`${n} values aren't whole blocks of ${kindName(type)}.`);
  return (n / k[0]) * k[1];
}

const IQ4NL = [-127, -104, -83, -65, -49, -35, -22, -10, 1, 13, 25, 38, 53, 69, 89, 113];
const bf = new DataView(new ArrayBuffer(4));
const h = (b, o) => f16ToF32(b[o] | (b[o + 1] << 8));
const i8 = (v) => (v > 127 ? v - 256 : v);
function scaleMinK4(j, q) {
  if (j < 4) return [q[j] & 63, q[j + 4] & 63];
  return [(q[j + 4] & 0xf) | ((q[j - 4] >> 6) << 4), (q[j + 4] >> 4) | ((q[j] >> 6) << 4)];
}

// n values of `type` from the bytes `b` (a Uint8Array or Buffer, starting at a block), into a new Float32Array.
export function dequant(b, type, n, out = new Float32Array(n)) {
  const need = bytesFor(type, n);
  if (b.length < need) throw new Error(`Only ${b.length} of ${need} bytes for ${n} ${kindName(type)} values.`);
  const [per, size] = KINDS[type];
  if (type === 0) { const dv = new DataView(b.buffer, b.byteOffset, need); for (let i = 0; i < n; i++) out[i] = dv.getFloat32(i * 4, true); return out; }
  if (type === 1) { for (let i = 0; i < n; i++) out[i] = h(b, i * 2); return out; }
  if (type === 30) { for (let i = 0; i < n; i++) { bf.setUint32(0, ((b[i * 2] | (b[i * 2 + 1] << 8)) << 16) >>> 0); out[i] = bf.getFloat32(0); } return out; }
  for (let blk = 0, y = 0; blk < n / per; blk++) {
    const o = blk * size;
    if (type === 8) { const d = h(b, o); for (let j = 0; j < 32; j++) out[y++] = d * i8(b[o + 2 + j]); continue; }
    if (type === 2) { const d = h(b, o); for (let j = 0; j < 16; j++) { out[y + j] = d * ((b[o + 2 + j] & 0xf) - 8); out[y + j + 16] = d * ((b[o + 2 + j] >> 4) - 8); } y += 32; continue; }
    if (type === 20) { const d = h(b, o); for (let j = 0; j < 16; j++) { out[y + j] = d * IQ4NL[b[o + 2 + j] & 0xf]; out[y + j + 16] = d * IQ4NL[b[o + 2 + j] >> 4]; } y += 32; continue; }
    if (type === 23) { // IQ4_XS: d, scales_h (u16), scales_l[4], qs[128]
      const d = h(b, o), sh = b[o + 2] | (b[o + 3] << 8);
      for (let ib = 0; ib < 8; ib++) {
        const ls = ((b[o + 4 + (ib >> 1)] >> (4 * (ib % 2))) & 0xf) | (((sh >> (2 * ib)) & 3) << 4), dl = d * (ls - 32), q = o + 8 + ib * 16;
        for (let j = 0; j < 16; j++) { out[y + j] = dl * IQ4NL[b[q + j] & 0xf]; out[y + j + 16] = dl * IQ4NL[b[q + j] >> 4]; }
        y += 32;
      }
      continue;
    }
    if (type === 12 || type === 13) { // Q4_K, Q5_K: d, dmin, scales[12], (Q5_K: qh[32]), qs[128]
      const d = h(b, o), mn = h(b, o + 2), sc = b.subarray(o + 4, o + 16), five = type === 13, qh = o + 16, qs = o + (five ? 48 : 16);
      for (let j = 0, is = 0, u1 = 1, u2 = 2; j < 256; j += 64, is += 2, u1 <<= 2, u2 <<= 2) {
        const [s1, m1] = scaleMinK4(is, sc), [s2, m2] = scaleMinK4(is + 1, sc), q = qs + j / 2;
        for (let l = 0; l < 32; l++) out[y++] = d * s1 * ((b[q + l] & 0xf) + (five && (b[qh + l] & u1) ? 16 : 0)) - mn * m1;
        for (let l = 0; l < 32; l++) out[y++] = d * s2 * ((b[q + l] >> 4) + (five && (b[qh + l] & u2) ? 16 : 0)) - mn * m2;
      }
      continue;
    }
    if (type === 14) { // Q6_K: ql[128], qh[64], scales[16] (int8), d
      const d = h(b, o + 208);
      for (let n128 = 0; n128 < 2; n128++) {
        const ql = o + n128 * 64, qh = o + 128 + n128 * 32, sc = o + 192 + n128 * 8;
        for (let l = 0; l < 32; l++) {
          const is = l >> 4;
          const q1 = ((b[ql + l] & 0xf) | (((b[qh + l] >> 0) & 3) << 4)) - 32, q2 = ((b[ql + l + 32] & 0xf) | (((b[qh + l] >> 2) & 3) << 4)) - 32;
          const q3 = ((b[ql + l] >> 4) | (((b[qh + l] >> 4) & 3) << 4)) - 32, q4 = ((b[ql + l + 32] >> 4) | (((b[qh + l] >> 6) & 3) << 4)) - 32;
          out[y + l] = d * i8(b[sc + is]) * q1; out[y + l + 32] = d * i8(b[sc + is + 2]) * q2; out[y + l + 64] = d * i8(b[sc + is + 4]) * q3; out[y + l + 96] = d * i8(b[sc + is + 6]) * q4;
        }
        y += 128;
      }
      continue;
    }
    if (type === 11) { // Q3_K: hmask[32], qs[64], scales[12], d
      const d = h(b, o + 108), hm = o, a = [0, 1, 2].map((k) => (b[o + 96 + 4 * k] | (b[o + 97 + 4 * k] << 8) | (b[o + 98 + 4 * k] << 16) | (b[o + 99 + 4 * k] << 24)) >>> 0);
      const k1 = 0x03030303, k2 = 0x0f0f0f0f, t = a[2];
      const aux = [((a[0] & k2) | (((t >>> 0) & k1) << 4)) >>> 0, ((a[1] & k2) | (((t >>> 2) & k1) << 4)) >>> 0, (((a[0] >>> 4) & k2) | (((t >>> 4) & k1) << 4)) >>> 0, (((a[1] >>> 4) & k2) | (((t >>> 6) & k1) << 4)) >>> 0];
      const scales = []; for (const v of aux) for (let k = 0; k < 4; k++) scales.push(i8((v >>> (8 * k)) & 0xff));
      let is = 0, m = 1;
      for (let n128 = 0; n128 < 2; n128++) {
        const q = o + 32 + n128 * 32;
        for (let shift = 0; shift < 8; shift += 2, m <<= 1) {
          let dl = d * (scales[is++] - 32);
          for (let l = 0; l < 16; l++) out[y++] = dl * (((b[q + l] >> shift) & 3) - ((b[hm + l] & m) ? 0 : 4));
          dl = d * (scales[is++] - 32);
          for (let l = 0; l < 16; l++) out[y++] = dl * (((b[q + l + 16] >> shift) & 3) - ((b[hm + l + 16] & m) ? 0 : 4));
        }
      }
      continue;
    }
    if (type === 10) { // Q2_K: scales[16], qs[64], d, dmin
      const d = h(b, o + 80), mn = h(b, o + 82);
      let is = 0;
      for (let n128 = 0; n128 < 2; n128++) {
        const q = o + 16 + n128 * 32;
        for (let shift = 0; shift < 8; shift += 2) {
          let sc = b[o + is++];
          for (let l = 0; l < 16; l++) out[y++] = d * (sc & 0xf) * ((b[q + l] >> shift) & 3) - mn * (sc >> 4);
          sc = b[o + is++];
          for (let l = 0; l < 16; l++) out[y++] = d * (sc & 0xf) * ((b[q + l + 16] >> shift) & 3) - mn * (sc >> 4);
        }
      }
      continue;
    }
    throw new Error(`The heal can't read weights stored as ${kindName(type)} yet.`);
  }
  return out;
}
