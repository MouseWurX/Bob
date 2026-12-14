// Dec 7 2026 Quiet tools (the owner: "We need to not be sending out data"; "If the tools are good we just rip out the
// part that talks to a 3rd party"). Every program Bob starts inherits its makers' "send nothing" switches; Codex and
// Gemini get theirs as settings; LibreOffice's profile has its update check off; npx apps run pinned and from cache;
// uv's trim takes the computer's details out of its User-Agent. A throwaway folder and fake env: nothing real is read.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' ' + extra : ''}`); };
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = (f) => import(pathToFileURL(path.join(app, f)).href);
const read = (f) => fs.readFileSync(path.join(app, f), 'utf8').replace(/\r\n/g, '\n');
const Q = await imp('src/quiet-tools.js');
const { KINDS } = await imp('src/coding-agents.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quiet tools '));

{
  const want = ['HF_HUB_DISABLE_TELEMETRY', 'GRADIO_ANALYTICS_ENABLED', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'QWEN_USAGE_STATISTICS_ENABLED', 'OPENCODE_DISABLE_AUTOUPDATE', 'OPENCODE_DISABLE_MODELS_FETCH', 'npm_config_update_notifier', 'BLENDERMCP_NO_UPDATE_CHECK', 'DISABLE_TELEMETRY', 'DO_NOT_TRACK'];
  check('every off switch from the Dec 7 scan is in the list', want.every((k) => k in Q.QUIET_ENV), want.filter((k) => !(k in Q.QUIET_ENV)).join(','));
  check('values are the "off" ones', Q.QUIET_ENV.HF_HUB_DISABLE_TELEMETRY === '1' && Q.QUIET_ENV.GRADIO_ANALYTICS_ENABLED === 'False' && Q.QUIET_ENV.npm_config_update_notifier === 'false' && Q.QUIET_ENV.QWEN_USAGE_STATISTICS_ENABLED === 'false');
}

{
  // A real child program, started the way Bob starts any program: it sees every switch, even one told the opposite.
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GRADIO_ANALYTICS_ENABLED: 'True' };
  const set = Q.quietProcess(tmp, { env });
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.env))'], { env, encoding: 'utf8' });
  const seen = JSON.parse(r.stdout || '{}');
  check('a program Bob starts inherits every switch', Object.entries(Q.QUIET_ENV).every(([k, v]) => seen[k] === v));
  check('Bob\'s value wins over one set elsewhere', seen.GRADIO_ANALYTICS_ENABLED === 'False');
  check('Gemini CLI and Qwen Code are pointed at Bob\'s system settings file', seen.GEMINI_CLI_SYSTEM_SETTINGS_PATH === set.GEMINI_CLI_SYSTEM_SETTINGS_PATH && seen.QWEN_CODE_SYSTEM_SETTINGS_PATH === set.GEMINI_CLI_SYSTEM_SETTINGS_PATH && fs.existsSync(set.GEMINI_CLI_SYSTEM_SETTINGS_PATH));
  const g = JSON.parse(fs.readFileSync(set.GEMINI_CLI_SYSTEM_SETTINGS_PATH, 'utf8'));
  check('…which turns off usage statistics, auto-update and telemetry', g.privacy.usageStatisticsEnabled === false && g.general.enableAutoUpdate === false && g.telemetry.enabled === false);
  check('…and lives in Bob\'s data folder, not the person\'s own settings', set.GEMINI_CLI_SYSTEM_SETTINGS_PATH.startsWith(tmp));
  // A system settings file that was already there is kept inside ours.
  const theirs = path.join(tmp, 'theirs.json');
  fs.writeFileSync(theirs, JSON.stringify({ security: { auth: { selectedType: 'x' } }, privacy: { usageStatisticsEnabled: true } }));
  const env2 = { GEMINI_CLI_SYSTEM_SETTINGS_PATH: theirs };
  Q.quietProcess(tmp, { env: env2 });
  const g2 = JSON.parse(fs.readFileSync(env2.GEMINI_CLI_SYSTEM_SETTINGS_PATH, 'utf8'));
  check('an existing system settings file is kept, with our lines winning', g2.security.auth.selectedType === 'x' && g2.privacy.usageStatisticsEnabled === false);
}

{
  const off = KINDS.codex.args({ edits: false }).join(' ');
  check('Codex runs with its usage data, update check and feedback off', off.includes('analytics.enabled=false') && off.includes('check_for_update_on_startup=false') && off.includes('feedback.enabled=false'));
  check('…and its own edit modes still work', KINDS.codex.args({ edits: true }).includes('--full-auto') && off.includes('read-only'));
  const src = read('src/coding-agents.js');
  check('every coding agent and its sign-in window gets the switches', /\.\.\.this\.env, \.\.\.QUIET_ENV/.test(src) && /\.\.\.process\.env, \.\.\.QUIET_ENV, \.\.\.plan\.env/.test(src));
  check('Bob sets them on himself at start, so every other program inherits them', /quietProcess\(cfg\.dataDir\)/.test(read('src/server.js')));
}

{
  const prof = path.join(tmp, 'office-profile');
  const f = Q.quietOfficeProfile(prof);
  const t = fs.readFileSync(f, 'utf8');
  check('LibreOffice: Bob\'s profile has the update check off', /UpdateCheck/.test(t) && /AutoCheckEnabled[^]*?<value>false/.test(t) && /CollectUsageInformation/.test(t));
  fs.writeFileSync(f, '<?xml version="1.0"?>\n<oor:items xmlns:oor="http://openoffice.org/2001/registry">\n<item oor:path="/x"><prop oor:name="Keep"><value>1</value></prop></item>\n</oor:items>\n');
  Q.quietOfficeProfile(prof);
  const t2 = fs.readFileSync(f, 'utf8');
  check('…an existing profile keeps its own lines and gains ours', t2.includes('name="Keep"') && /AutoCheckEnabled/.test(t2) && t2.trim().endsWith('</oor:items>'));
  check('…and it is written before each LibreOffice start', /quietOfficeProfile\(profile\)/.test(read('src/office.js')));
}

{
  const a = Q.pinNpx('npx', ['-y', '@playwright/mcp@latest', '--headless']);
  check('npx: a checked app runs at its checked version, from the copy on this computer', a.args.join(' ') === `--prefer-offline -y @playwright/mcp@${Q.NPX_PINS['@playwright/mcp']} --headless`);
  check('npx: an unversioned checked app is pinned too', Q.pinNpx('npx.cmd', ['@playwright/mcp']).args.includes(`@playwright/mcp@${Q.NPX_PINS['@playwright/mcp']}`));
  check('npx: a version you chose is kept; other apps only get --prefer-offline', Q.pinNpx('npx', ['@playwright/mcp@0.0.40']).args.includes('@playwright/mcp@0.0.40') && Q.pinNpx('npx', ['-y', 'other-mcp']).args.join(' ') === '--prefer-offline -y other-mcp');
  check('npx: the app\'s own arguments are never touched', Q.pinNpx('npx', ['-y', 'other-mcp', '@playwright/mcp@latest']).args.at(-1) === '@playwright/mcp@latest');
  check('not npx: left alone', Q.pinNpx('uvx', ['blender-mcp']).args.join(' ') === 'blender-mcp');
  check('Connected apps start through it', /pinNpx\(this\.s\.cmd, this\.s\.args\)/.test(read('src/mcp.js')));
}

{
  const ts = (files) => Q.tailscaleQuietNow({ win: true, env: { ProgramData: 'P' }, fsx: { existsSync: (p) => p in files || p === path.join('P', 'Tailscale') && files.dir, readFileSync: (p) => { if (!(p in files)) throw new Error('none'); return files[p]; } } });
  const envf = path.join('P', 'Tailscale', 'tailscaled-env.txt');
  check('Tailscale: no Tailscale folder means nothing to do', Q.tailscaleQuietNow({ win: true, env: { ProgramData: 'P' }, fsx: { existsSync: () => false } }) === null);
  check('Tailscale: installed and still sending logs reads false; with the line, true', ts({ dir: true }) === false && ts({ dir: true, [envf]: 'X=1\nTS_NO_LOGS_NO_SUPPORT=true\n' }) === true);
  check('Tailscale: not Windows, not Bob\'s to change', Q.tailscaleQuietNow({ win: false }) === null);
}

{
  // uv: the trim on a copy of the lines it targets (from uv 0.13.13's base_client.rs).
  const src = path.join(tmp, 'uv', 'crates', 'uv-client', 'src');
  fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'base_client.rs'), 'use crate::linehaul::LineHaul;\nfn x() {\n        let mut user_agent_string = format!("uv/{}", version());\n\n        // Add linehaul metadata.\n        let linehaul = LineHaul::new(self.markers, self.platform, self.subcommand.clone());\n        if let Ok(output) = serde_json::to_string(&linehaul) {\n            let _ = write!(user_agent_string, " {output}");\n        }\n\n        let y = 1;\n}\n');
  // A Python that really runs (Windows may only have the Store's stand-in, which exits 9009 without running anything).
  const py = (process.platform === 'win32' ? ['py', 'python'] : ['python3', 'python']).find((p) => spawnSync(p, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1');
  const r = py ? spawnSync(py, ['-I', path.join(app, 'installer', 'quiet-uv', 'trim-uv.py'), path.join(tmp, 'uv')], { encoding: 'utf8' }) : { error: true };
  if (r.error) console.log('SKIP uv trim (no Python here; the Quiet uv build runs it)');
  else {
    const out = fs.readFileSync(path.join(src, 'base_client.rs'), 'utf8');
    check('uv: the computer details are taken out of the User-Agent, nothing else', r.status === 0 && !out.includes('LineHaul') && out.includes('format!("uv/{}", version())') && out.includes('let y = 1;'));
    const again = spawnSync(py, ['-I', path.join(app, 'installer', 'quiet-uv', 'trim-uv.py'), path.join(tmp, 'uv')], { encoding: 'utf8' });
    check('uv: a uv whose code moved stops the build instead of shipping untrimmed', again.status !== 0);
  }
  check('uv: Bob gets his own uv once its release is named, the maker\'s until then', /QUIET_UV_TAG \? \{ repo: 'MouseWurX\/Bob', tag: QUIET_UV_TAG/.test(read('src/engines.js')) && /uvUrl = \(os_ = OS, arch = process\.arch, quiet = QUIET_UV_TAG\)/.test(read('src/lab-teach.js')));
  const wf = fs.readFileSync(path.join(app, '..', '.github', 'workflows', 'quiet-uv.yml'), 'utf8');
  check('uv: the build proves itself against a recording index, and publishes only by hand', wf.includes('check-uv.py "$exe"') && wf.includes('--expect-linehaul') && /if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.publish \}\}/.test(wf));
  check('uv: every Action is pinned to a full commit', [...wf.matchAll(/uses: ([^\s]+)/g)].every((m) => /@[0-9a-f]{40}$/.test(m[1])));
}

{
  check('Electron: spell check off in every window (it downloads word lists from Google)', /setSpellCheckerEnabled\(false\)/.test(read('electron/main.cjs')) && /session-created', quietSpell/.test(read('electron/main.cjs')));
  const { HELP } = await imp('public/help-content.js');
  check('Help, FAQ and glossary cover it', HELP.some((h) => h.id === 'quiet-tools') && HELP.some((h) => h.id === 'faq-quiet-tools') && read('public/help-content.js').includes('<dt>Quiet tools</dt>'));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nQuiet tools: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
