// Card size test: which of the engine's new parts each row actually used, from the engine's own output (engine.log,
// written by the pod script's log wrapper beside row.json). Dec 20 2026: Lightsmith counts on this run to cover
// Lamplight 0339 (Vulkan long reads through pinned memory), 0344 (word-table rows read ahead) and 0359 (the Linux
// CUDA build Bob can install). Adds row.patches to row.json and prints one line for the summary.
//   node patches.mjs <row dir>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function patchesOf(row, log) {
  const has = (re) => re.test(log), line = (re) => (log.match(re) || [])[0]?.trim().slice(0, 200) || null;
  const out = {};
  if (row.arm === 'vulkan') {
    const not = line(/pinned upload NOT USED[^\n]*/);
    out['0339'] = has(/through the pinned ring/) ? { state: 'used', seen: line(/[^\n]*through the pinned ring[^\n]*/) }
      : not ? { state: 'NOT USED', seen: not }
      : has(/LLAMA_MOE_PINNED_UPLOAD_VK=1/) ? { state: 'on, no long read went through it' }
      : { state: 'not reached (GUPPI did not turn it on: nothing read from RAM on this card?)' };
  }
  out['0344'] = has(/llama_prompt_prefetch:/) ? { state: 'used', seen: line(/llama_prompt_prefetch:[^\n]*/) }
    : has(/LLAMA_PROMPT_PREFETCH=1/) ? { state: 'on, no prompt read ahead' }
    : { state: 'off (GUPPI turns it on only for Qwen 4 brains with a word table)' };
  if (row.arm === 'cuda' && row.card?.real_mib !== undefined) {
    const ran = row.engine?.backend === 'cuda' && row.steps?.warmup?.ok === true;
    out['0359'] = ran ? { state: 'used', seen: `Bob installed the Linux CUDA engine (${row.engine?.marker?.version || '?'}) and it ran` }
      : { state: row.engine?.backend ? `NOT WORKING (engine ${row.engine.backend}, warm-up ${row.steps?.warmup?.ok ? 'ok' : 'failed'})` : 'NOT WORKING (no CUDA engine)' };
  }
  return out;
}

// Dec 25 2026 (Lamplight 56, handoffs #134 and #140): GUPPI prints one plan line per load,
//   "I guppi: gemma4: chat 131072 tokens (native 131072) at f16, about 2178 MiB; ...; planned in 3964 ms".
// On 55, GUPPI read only a split brain's first file; with no weights there it saw no experts and planned a 4096 chat.
// From 56 on, a row whose engine printed no plan line, or planned a chat of 4096 or less, fails its check: GUPPI did not
// plan the brain it was given. Gemma rows also say whether the position mask stayed off (56: sliding-window brains).
export const engineNo = (row) => Number(String(row.engine?.marker?.version || row.engine?.build_info || '').match(/lamplight-(\d+)/)?.[1]) || 0;
export function guppiOf(row, log) {
  const m = [...log.matchAll(/I guppi: (\S+): chat (\d+) tokens[^\n]*planned in[^\n]*/g)].at(-1);
  const mask = (log.match(/[^\n]*the position mask \(0026\) stays off[^\n]*/) || [])[0]?.trim().slice(0, 200) || null;
  const out = m ? { arch: m[1], chat: Number(m[2]), plan: m[0].trim().slice(0, 300) } : { plan: null };
  if (mask) out.mask_off = mask;
  if (engineNo(row) >= 56) {
    out.checked = true;
    out.ok = Boolean(m) && out.chat > 4096;
    if (!out.ok) out.why = m ? `GUPPI planned a ${out.chat}-token chat: it did not see the brain's weights (a split file read only in part?)` : 'the engine printed no GUPPI plan line';
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2], f = path.join(dir, 'row.json');
  let row; try { row = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { console.log(`${path.basename(dir)}: no row`); process.exit(0); }
  let log = ''; try { log = fs.readFileSync(path.join(dir, 'engine.log'), 'utf8').replace(/\r\n/g, '\n'); } catch {}
  row.patches = log ? patchesOf(row, log) : { note: 'no engine output saved' };
  if (log) {
    row.guppi = guppiOf(row, log);
    if (row.guppi.checked && !row.guppi.ok) { row.checks = { ...(row.checks || {}), guppi_planned: false }; if (row.result === 'pass') { row.result = 'fail'; row.failed_at = 'guppi'; row.why = row.guppi.why; } row.notes = [...(row.notes || []), `GUPPI: ${row.guppi.why}`]; }
    else if (row.guppi.checked) row.checks = { ...(row.checks || {}), guppi_planned: true };
  }
  fs.writeFileSync(f, JSON.stringify(row, null, 1));
  console.log(`${path.basename(dir)} engine parts: ${Object.entries(row.patches).map(([k, v]) => `${k} ${v.state || v}`).join('; ')}${row.guppi?.checked ? `; GUPPI ${row.guppi.ok ? `planned ${row.guppi.arch} at ${row.guppi.chat}` : `CHECK FAILED: ${row.guppi.why}`}` : ''}${row.guppi?.mask_off ? '; position mask off (sliding window)' : ''}`);
}
