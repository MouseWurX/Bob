// GUPPI: every layer on the card when it fits (Nov 30). The owner: "If guppi needs fixing to do his job fix it! Make
// sure it remains device agnostic and keeps his table". The 27B on a 16 GB card (rented 4090 held to 16 GB, Nov 28-29):
// the engine's own fit (--fit) put part of Qwen3.6 27B Q3_K_M in RAM when MTP was on, and it wrote 25-50 tokens a
// second; with every layer on the card (-ngl 999) the same load used 14,894 MiB and wrote 85-135, with the card's free
// memory never under GUPPI's 512 MB margin. The fit plans for more than the brain ends up using, so on a card that the
// brain only just fits, it leaves layers in RAM that didn't need to be there. For a brain that isn't made of experts
// (every word reads every layer) that costs half the speed or more.
// So GUPPI puts every layer on the card, in place of the fit, when he has measured that it fits:
//   1. GUPPI calibrates this PC (Settings, Engine tuning): two more tries, Bob's load as it is (his chat memory size and
//      type, the picture reader, MTP) with the engine's fit, then the same with every layer on the card. Kept when every
//      layer on the card ran safely (the card never under 512 MB free, nothing spilled, not too hot) and did the
//      typical job at least 5% faster. Measured on this PC, so it works on any card the engine runs on.
//   2. (off by default, "Whole on the card from GUPPI's table") the test-results table: the same brain file ran whole on
//      the card somewhere, with the card's peak use measured, at this chat memory size or bigger and this chat memory
//      type or a bigger one, and this card has that much free now plus the 512 MB margin. The free memory comes from
//      NVIDIA's tool, else the engine's own --list-devices (Vulkan for AMD and Intel, ROCm, SYCL, any backend).
// A load that still runs out of card memory this way is loaded again at once with the fit, and GUPPI doesn't try every
// layer on the card again for that brain at that chat memory size until the engine restarts.
import { SPILL_MARGIN_MIB } from './conductor.js';
import { wholeFor, kvSize } from './measured-db.js';

const flag = (a, f) => { const i = a.lastIndexOf(f); return i >= 0 ? a[i + 1] : undefined; };
const round1 = (n) => Math.round(n * 10) / 10;

// Bob's load for this brain, as flags a calibration try adds: chat memory type (and flash attention), MTP when it's on
// for everyday brains, and the picture reader. -> { ctx, kv, mtp, mmproj (file or ''), flags }
export function wholeFlags({ cfg, model, eng, gguf, memArgs, mtpArgs, everydayTurboArgs }) {
  const lc = eng?.lc || {};
  const ctx = Number(lc.ctx) > 0 ? Number(lc.ctx) : 32768;
  let mem = [];
  try { mem = memArgs(cfg, model, lc.args, eng?.memCaps?.() || {}) || []; } catch {}
  let guess = [];
  try { guess = everydayTurboArgs(cfg, { build: Number(eng?.buildNo?.() || 0), args: mem, guesser: mtpArgs(gguf), cpu: false }) || []; } catch {}
  let mmproj = '';
  try { mmproj = lc.vision !== false && !(lc.noEyes || []).includes(model) ? eng?.resolve?.(model)?.mmproj || '' : ''; } catch {}
  return { ctx, kv: flag(mem, '-ctk') || flag(mem, '--cache-type-k') || 'f16', mtp: guess.includes('draft-mtp') || guess.includes('-md'), mmproj, flags: [...mem, ...guess] };
}

// Did the engine put every layer on the card? From its log: "offloaded 65/65 layers" and no tensors moved to RAM
// ("with overrides", Lamplight's fit line). true, false, or null when the log doesn't say.
export function placedWhole(log = '') {
  const t = String(log || '');
  if (/with overrides/i.test(t)) return false;
  const m = [...t.matchAll(/offloaded (\d+)\/(\d+) layers/g)].pop();
  if (m) return Number(m[1]) >= Number(m[2]);
  if (/all layers on the card|-1 layers on the card/i.test(t)) return true;
  const n = [...t.matchAll(/(\d+) layers on the card/g)].pop();
  return n ? false : null;
}

const okRow = (r) => r && !r.failed && !r.trip && r.tps > 0 && r.readTps > 0;
const jobS = (r, readTok, outTok) => (okRow(r) ? readTok / r.readTps + outTok / r.tps : Infinity);
// The verdict on the pair. -> { whole: { ctx, kv, mtp, mmproj, peakMiB, minFreeMiB, readTps, tps, fitReadTps, fitTps } | null, why }
export function wholeVerdict(rows = [], { ctx, kv = 'f16', mtp = false, mmproj = '', margin = 0.05, readTok = 16384, outTok = 300 } = {}) {
  const fit = rows.find((r) => r.id === 'fit'), whole = rows.find((r) => r.id === 'whole');
  const size = `${Math.round((ctx || 0) / 1024)}K`;
  if (fit?.whole) return { whole: null, why: `The engine's own fit already put every layer on the card at ${size}, so nothing changes.` };
  if (!okRow(whole)) return { whole: null, why: `Every layer on the card didn't run safely here at ${size} (${whole?.trip || whole?.failed || 'no speed'}), so the engine's fit places it.` };
  const fs = jobS(fit, readTok, outTok), ws = jobS(whole, readTok, outTok);
  const job = `a ${readTok.toLocaleString('en')}-token read and ${outTok} tokens written`;
  if (Number.isFinite(fs) && !(ws < fs * (1 - margin))) return { whole: null, why: `Every layer on the card wasn't ${Math.round(margin * 100)}% faster here (about ${round1(ws)} s against ${round1(fs)} s for ${job}), so the engine's fit places it.` };
  const rec = { ctx, kv, mtp: Boolean(mtp), mmproj: Boolean(mmproj), peakMiB: whole.peakMiB > 0 ? whole.peakMiB : null, minFreeMiB: Number.isFinite(whole.minFreeMiB) ? whole.minFreeMiB : null, readTps: whole.readTps, tps: whole.tps, ...(okRow(fit) ? { fitReadTps: fit.readTps, fitTps: fit.tps } : {}) };
  const how = okRow(fit) ? `about ${round1(ws)} s against ${round1(fs)} s for ${job} (writing ${whole.tps} against ${fit.tps} tokens a second)` : `the engine's fit didn't run here (${fit?.trip || fit?.failed || 'no speed'})`;
  const room = rec.minFreeMiB != null ? `, with at least ${Math.round(rec.minFreeMiB)} MB of the card always free` : ' (this card\'s free memory can\'t be read, so it ran without spilling and that is the check)';
  return { whole: rec, why: `Every layer on the card at ${size}: ${how}${room}. GUPPI loads it this way here from now on.` };
}

// What the load asks for, read from its flags. -> { ctx, kv, mmproj, mtp }
export function loadShape(args = []) {
  const spec = String(flag(args, '--spec-type') || '');
  return {
    ctx: Number(flag(args, '-c') ?? flag(args, '--ctx-size')) || 0, kv: flag(args, '-ctk') || flag(args, '--cache-type-k') || 'f16',
    mmproj: args.includes('--mmproj') && !args.includes('--no-mmproj-offload'), mtp: spec.split(',').includes('draft-mtp') || args.includes('-md') || args.includes('--model-draft')
  };
}
// The engine's fit places this load (not placed by hand, not spread over another PC's card)
export const fitPlaced = (args = []) => args.includes('--fit') && flag(args, '--fit') !== 'off' && !args.some((a) => ['-ot', '--override-tensor', '--n-cpu-moe', '-ncmoe', '--cpu-moe', '-ngl', '--n-gpu-layers', '--gpu-layers', '--rpc', '-ts', '--tensor-split', '-dev', '--device', '--moe-cache-mib'].includes(a));
// a measured whole load covers this one: as big a chat memory or bigger, the same type or a bigger one, and the picture
// reader and MTP on the card in it when this load has them
export const covers = (w, s) => Boolean(w) && (Number(w.ctx) || 0) >= s.ctx && kvSize(w.kv) >= kvSize(s.kv) && (!s.mmproj || w.mmproj === true) && (!s.mtp || w.mtp === true);

// The load decision. prof: this PC's GUPPI profile for the brain (guppi-profile.js profileFor); rows: the test-results
// table (only with table on); cardFreeMiB: the card's free memory now (null when it can't be read); bad: the chat memory
// size a whole load of this brain ran out of memory at this engine run. -> { from, why } or null (the fit places it)
export function wholeAtLoad({ args = [], prof = null, rows = [], file = '', pc = null, cardFreeMiB = null, bad = 0, table = false, margin = SPILL_MARGIN_MIB } = {}) {
  if (!fitPlaced(args)) return null;
  const s = loadShape(args);
  if (!s.ctx) return null;
  if (bad > 0 && s.ctx >= bad) return null;
  const free = Number.isFinite(cardFreeMiB) ? cardFreeMiB : null;
  const size = `${Math.round(s.ctx / 1024)}K`;
  const w = prof?.whole;
  if (covers(w, s)) {
    if (free != null && w.peakMiB > 0 && free - w.peakMiB < margin) return null; // something else holds part of the card now
    return { from: 'profile', why: `every layer on the card at ${size}: this PC's GUPPI calibration measured it (${w.peakMiB ? `about ${Math.round(w.peakMiB)} MB of the card` : 'no spill'}, writing ${w.tps} tokens a second against ${w.fitTps ?? '?'} with the fit)` };
  }
  if (!table || free == null) return null;
  const t = wholeFor(rows, { file, ...s, pc });
  if (!t || free - t.peakMiB < margin) return null;
  return { from: 'table', why: `every layer on the card at ${size}: GUPPI's table has this brain file using ${Math.round(t.peakMiB)} MB of the card whole (${t.level}${t.card ? `, ${t.card}` : ''}), and the card has ${Math.round(free)} MB free now` };
}
// the fit's flags out, every layer on the card in
export function placeWholeArgs(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    if (['--fit', '--fit-target', '-fitt'].includes(args[i])) { i++; continue; }
    out.push(args[i]);
  }
  out.push('-ngl', '999');
  return out;
}
// MTP out of a load (its own head, or the file beside it), other guessers kept: the MTP kept on only for a whole load
export function dropMtpArgs(args = []) {
  const out = [];
  let left = true;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--spec-type') {
      const kept = String(args[i + 1] || '').split(',').filter((x) => x && x !== 'draft-mtp');
      const had = String(args[i + 1] || '').split(',').includes('draft-mtp');
      if (had && args[i + 2] === '-md') i += 2; // the file beside it came with MTP
      if (kept.length) out.push('--spec-type', kept.join(',')); else left = false;
      i++;
      continue;
    }
    out.push(args[i]);
  }
  if (left) return out;
  // no guesser left: its counts go too
  const res = [];
  for (let i = 0; i < out.length; i++) { if (['--spec-draft-n-max', '--spec-draft-n-min', '--draft-max', '--draft-min'].includes(out[i])) { i++; continue; } res.push(out[i]); }
  return res;
}

// The card's free memory from the engine itself, on any backend (Nov 30, the owner's rule: every Lamplight feature on
// every backend): "llama-server --list-devices" loads each card library (CUDA, Vulkan for AMD and Intel, ROCm, SYCL,
// Metal...) and prints "  Vulkan0: AMD Radeon ... (16368 MiB, 15210 MiB free)". The first graphics device is the one
// the brain loads on. A Vulkan driver without the memory budget extension says its whole size is free; then a whole
// load that doesn't fit falls back to the fit at once, as on any card. -> { name, totalMiB, freeMiB } or null
export function devicesFree(out = '') {
  for (const l of String(out || '').split(/\r?\n/)) {
    const m = /^\s*((?:CUDA|Vulkan|ROCm|HIP|SYCL|Metal|MTL|MUSA|CANN|OpenCL)\d*)\s*:\s*(.*?)\s*\((\d+)\s*MiB,\s*(\d+)\s*MiB free\)/i.exec(l);
    if (m) return { name: `${m[1]}: ${m[2]}`, totalMiB: Number(m[3]), freeMiB: Number(m[4]) };
  }
  return null;
}
