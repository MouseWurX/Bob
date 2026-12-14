// The install window's check (Dec 14 2026). It used to run every test suite (npm test, 375 suites); one that looked at a
// file outside the app folder stopped a fresh install on the owner's PC. Now the full suites run on GitHub before every
// release, and the install window only checks that this copy of Bob really starts: every script parses, his settings
// load, and his server answers with this version and his brain engine's state. All of it in a temp folder, on a free
// port, with nothing of yours read or changed. `node installer/quick-check.js`; exit 0 when Bob starts.
// The full suites are still there: `npm test`, or the install window's -FullTests switch.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8').replace(/^﻿/, ''));
let failed = false;
const say = (ok, what, more = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}${more ? ' -> ' + more : ''}`); if (!ok) failed = true; };

// 1. Every script parses (a stray quote blanks the window or stops the server).
const bad = [];
for (const dir of ['src', 'public', 'electron']) {
  let names = []; try { names = fs.readdirSync(path.join(app, dir)); } catch {}
  for (const f of names.filter((x) => /\.(m?js|cjs)$/.test(x))) {
    const r = spawnSync(process.execPath, ['--check', path.join(app, dir, f)], { encoding: 'utf8' });
    if (r.status !== 0) bad.push(`${dir}/${f}`);
  }
}
say(bad.length === 0, 'every script parses', bad.join(', '));

// 2. Bob starts: settings load and the server answers.
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-quick-check-'));
const port = await freePort();
const cfgFile = path.join(tmp, 'config.json');
fs.copyFileSync(path.join(app, 'config.example.json'), cfgFile);
let out = '';
const bob = spawn(process.execPath, [path.join(app, 'src', 'server.js')], {
  cwd: app, windowsHide: true,
  env: { ...process.env, BOB_TEST: '1', BOB_CONFIG: cfgFile, BOB_AGENT_DIR: path.join(tmp, 'Bob home'), BOB_PORT: String(port), BOB_OLLAMA_URL: 'http://127.0.0.1:9' },
});
bob.stdout.on('data', (d) => { out += d; }); bob.stderr.on('data', (d) => { out += d; });
let status = null; let exited = null;
bob.on('exit', (c) => { exited = c; });
const until = Date.now() + 90e3;
while (Date.now() < until && exited === null && !status) {
  await new Promise((r) => setTimeout(r, 500));
  try { const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(3000) }); if (r.ok) status = await r.json(); } catch {}
}
say(Boolean(status), 'Bob starts and his settings load', status ? '' : exited !== null ? `he stopped (exit ${exited})` : 'no answer in 90 seconds');
if (status) {
  const label = status.version?.label || '';
  say(/^\d+\.\d+/.test(label), `he says which version he is (${label || 'none'}; package.json ${pkg.version})`);
  say(Object.keys(status).some((k) => /engine/i.test(k)), 'his brain engine state comes back', Object.keys(status).filter((k) => /engine/i.test(k)).join(', '));
}
try { bob.kill(); } catch {}
await new Promise((r) => setTimeout(r, 1000));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
if (failed && out) console.log('\nBob said:\n' + out.split(/\r?\n/).slice(-40).join('\n'));
console.log(failed ? '\nThe quick check failed.' : '\nThe quick check passed: Bob starts.');
process.exit(failed ? 1 : 0);
