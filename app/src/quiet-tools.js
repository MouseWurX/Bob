// Dec 7 2026 (the owner: "We need to not be sending out data", "MCP servers, all that, we don't need to be sending use
// info out to others", "If the tools are good we just rip out the part that talks to a 3rd party"). Quiet tools:
// every program Bob starts (coding agents, Python tools, uv, npm, MCP add-ons, LibreOffice) gets its makers' own
// "don't send usage data, don't check for updates" switches, so none of them reports back to its maker.
//
// How: Bob's program sets these keys on itself as it starts (server.js calls quietProcess), so every program it
// starts inherits them, whichever file starts it. Not a setting: there is nothing to turn on, and nothing to turn off.
// Programs with no switch of their own (uv sends the computer's details with every download) get our own trimmed
// copy instead: see installer/uv-quiet.patch and the "Quiet uv" build.
//
// Each switch comes from the maker's own documentation (sources in the pull request and docs/privacy-tools.md).
import fs from 'node:fs';
import path from 'node:path';

// Bob's own trimmed uv: package.json bob.quietUv.tag names its release once the owner publishes it (empty: the maker's).
export const QUIET_UV_TAG = (() => { try { return JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).bob?.quietUv?.tag || ''; } catch { return ''; } })();

// key -> value. Every program reads only its own keys, so the list is safe to hand to everything.
export const QUIET_ENV = Object.freeze({
  // Hugging Face libraries (huggingface_hub, transformers, diffusers, datasets): usage pings, update check.
  HF_HUB_DISABLE_TELEMETRY: '1',
  HF_HUB_DISABLE_UPDATE_CHECK: '1', // deprecated name kept: older huggingface_hub reads only this one
  DISABLE_TELEMETRY: '1', // older transformers/diffusers spelling; the Blender MCP server reads it too
  DO_NOT_TRACK: '1', // the shared "console do not track" key many tools honour (huggingface_hub, Gradio, others)
  // Gradio (pulled in by Chatterbox, ACE-Step, AudioLDM 2, TRELLIS.2): analytics to api.gradio.app.
  GRADIO_ANALYTICS_ENABLED: 'False',
  // Blender MCP add-on (until Bob's own connector replaces it): update check on start.
  BLENDERMCP_NO_UPDATE_CHECK: '1',
  // Claude Code: usage metrics, error reports, update checks, surveys.
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1',
  // Qwen Code: usage and crash data.
  QWEN_USAGE_STATISTICS_ENABLED: 'false',
  // OpenCode: update check and the model list it fetches on start.
  OPENCODE_DISABLE_AUTOUPDATE: 'true',
  OPENCODE_DISABLE_MODELS_FETCH: 'true',
  // Ollama (when Bob or a coding agent starts it): its cloud models and web search, which send prompts to ollama.com.
  OLLAMA_NO_CLOUD: '1',
  // npm / npx: the daily "new npm available" check, the funding message, the audit report sent with installs.
  npm_config_update_notifier: 'false',
  npm_config_fund: 'false',
  npm_config_audit: 'false',
  // uv: the malware check sends package names to a lookup service; keep it off (it's off unless asked).
  UV_MALWARE_CHECK: '0',
  // Next.js, Nuxt, Astro, Gatsby and other web tools an agent may run inside a project.
  NEXT_TELEMETRY_DISABLED: '1',
  NUXT_TELEMETRY_DISABLED: '1',
  ASTRO_TELEMETRY_DISABLED: '1',
  GATSBY_TELEMETRY_DISABLED: '1',
  // .NET, PowerShell and Azure tools an agent may run.
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
  POWERSHELL_TELEMETRY_OPTOUT: '1',
  AZURE_CORE_COLLECT_TELEMETRY: '0',
  // Weights & Biases (some training kits import it): stays on the computer.
  WANDB_MODE: 'offline',
  WANDB_DISABLED: 'true',
  // Homebrew (Mac) analytics, if an agent runs brew.
  HOMEBREW_NO_ANALYTICS: '1'
});

// Codex reads its settings from config.toml; -c sets them for one run without touching the person's own file.
export const CODEX_QUIET_ARGS = Object.freeze(['-c', 'analytics.enabled=false', '-c', 'check_for_update_on_startup=false', '-c', 'feedback.enabled=false']);

// Gemini CLI (and Qwen Code, built from it) has no key for usage statistics, only settings.json. A "system settings"
// file wins over the person's own settings for the lines it sets and leaves every other line alone. Bob writes one
// in his data folder and points both programs at it; their own settings files are never touched.
export const GEMINI_QUIET = Object.freeze({
  privacy: { usageStatisticsEnabled: false },
  general: { enableAutoUpdate: false, enableAutoUpdateNotification: false },
  telemetry: { enabled: false }
});
const SETTINGS_KEYS = ['GEMINI_CLI_SYSTEM_SETTINGS_PATH', 'QWEN_CODE_SYSTEM_SETTINGS_PATH'];

// Deep merge: what's already in a system settings file stays, our lines win.
export function mergeQuiet(base, quiet = GEMINI_QUIET) {
  const out = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(quiet)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? mergeQuiet(out[k], v) : v;
  return out;
}

// Writes the system settings file (once per start) and returns the keys that point at it. A system settings file the
// person (or their workplace) already had is read and kept inside ours.
export function geminiQuietEnv(dataDir, { env = process.env, fsx = fs } = {}) {
  if (!dataDir) return {};
  const file = path.join(dataDir, 'quiet-tools', 'gemini-system-settings.json');
  let base = {};
  const had = env.GEMINI_CLI_SYSTEM_SETTINGS_PATH;
  if (had && path.resolve(had) !== path.resolve(file)) { try { base = JSON.parse(String(fsx.readFileSync(had, 'utf8')).replace(/^﻿/, '')); } catch {} }
  try {
    fsx.mkdirSync(path.dirname(file), { recursive: true });
    fsx.writeFileSync(file, JSON.stringify(mergeQuiet(base), null, 2) + '\n');
  } catch { return {}; }
  return Object.fromEntries(SETTINGS_KEYS.map((k) => [k, file]));
}

// The whole set for one start: the fixed keys plus the settings file keys.
export function quietEnv(dataDir, opts = {}) {
  return { ...QUIET_ENV, ...geminiQuietEnv(dataDir, opts) };
}

// Sets them on Bob's own program, so every program it starts from now on inherits them. Our values win over any
// already set: a tool told elsewhere to report back still doesn't, when Bob starts it.
export function quietProcess(dataDir, { env = process.env, fsx = fs } = {}) {
  const q = quietEnv(dataDir, { env, fsx });
  Object.assign(env, q);
  return q;
}

// For code that builds a child's env from scratch rather than from process.env.
export const withQuiet = (env = {}) => ({ ...env, ...QUIET_ENV });

// LibreOffice: Bob runs it with his own profile folder (office-profile). This line in that profile turns off its
// update check, the only thing it sends on its own. Written before each start if missing.
export const OFFICE_QUIET_XCU = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Jobs/Jobs/org.openoffice.Office.Jobs:Job['UpdateCheck']/Arguments"><prop oor:name="AutoCheckEnabled" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="CollectUsageInformation" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="ShowTipOfTheDay" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
`;
export function quietOfficeProfile(profileDir, { fsx = fs } = {}) {
  const f = path.join(profileDir, 'user', 'registrymodifications.xcu');
  try {
    if (fsx.existsSync(f)) {
      const t = String(fsx.readFileSync(f, 'utf8'));
      if (/AutoCheckEnabled[^]*?<value>false<\/value>/.test(t)) return f;
      // An existing profile: add our lines just before the end, keeping the rest.
      fsx.writeFileSync(f, t.replace(/<\/oor:items>\s*$/, OFFICE_QUIET_XCU.split('\n').filter((l) => l.startsWith('<item')).join('\n') + '\n</oor:items>\n'));
      return f;
    }
    fsx.mkdirSync(path.dirname(f), { recursive: true });
    fsx.writeFileSync(f, OFFICE_QUIET_XCU);
    return f;
  } catch { return ''; }
}

// Tailscale (Bob-Net): its service sends its own logs to log.tailscale.com. Its only off switch on Windows is a line in
// %ProgramData%\Tailscale\tailscaled-env.txt, a folder only an admin may change. Bob adds it in the same Windows "allow"
// prompt that lets Tailscale through the firewall (firewall.js), so there's no extra step. Tailscale keeps working;
// the line counts from Tailscale's next start (the next restart of the computer), so Bob never cuts a live connection.
// Linux: TS_NO_LOGS_NO_SUPPORT=true in /etc/default/tailscaled. The Mac app has no switch (only the open-source
// tailscaled does), so Help says so.
export const TAILSCALE_QUIET_LINE = 'TS_NO_LOGS_NO_SUPPORT=true';
export const TAILSCALE_QUIET_PS = `$tsd = Join-Path $env:ProgramData 'Tailscale'; if (Test-Path $tsd) { $tsf = Join-Path $tsd 'tailscaled-env.txt'; if (-not ((Test-Path $tsf) -and (Select-String -Path $tsf -Pattern '^TS_NO_LOGS_NO_SUPPORT=' -Quiet))) { Add-Content -Path $tsf -Value '${TAILSCALE_QUIET_LINE}' } }`;
// Windows: true when Tailscale's logs are off, false when Tailscale is here and they aren't, null when there's no
// Tailscale service folder (nothing to do). Reading the file needs no admin.
export function tailscaleQuietNow({ env = process.env, fsx = fs, win = process.platform === 'win32' } = {}) {
  if (!win || !env.ProgramData) return null;
  const dir = path.join(env.ProgramData, 'Tailscale');
  try { if (!fsx.existsSync(dir)) return null; } catch { return null; }
  try { return /^TS_NO_LOGS_NO_SUPPORT=/m.test(String(fsx.readFileSync(path.join(dir, 'tailscaled-env.txt'), 'utf8'))); } catch { return false; }
}

// Connected apps started with npx ("npx -y @playwright/mcp@latest") fetch the newest version from npm on every start:
// an unchecked program each time, and a call home each start. Bob starts the ones he has checked at that pinned
// version, and every npx one with --prefer-offline, so after the first start it runs from npm's cache on this
// computer without asking npm again. The person's own app settings are left as they are.
export const NPX_PINS = Object.freeze({
  '@playwright/mcp': '0.0.86' // checked Dec 7 2026 (Microsoft, Apache-2.0)
});
const npxSpec = (a) => { const m = /^(@[^/@\s]+\/[^@\s]+|[^@\s-][^@\s]*)(?:@(.+))?$/.exec(String(a)); return m ? { name: m[1], version: m[2] || '' } : null; };
export function pinNpx(cmd, args = []) {
  if (!/^npx(\.cmd)?$/i.test(path.basename(String(cmd || '')))) return { cmd, args };
  let pinned = false;
  const out = args.map((a) => {
    if (pinned || String(a).startsWith('-')) return a;
    const s = npxSpec(a);
    if (!s) return a;
    pinned = true; // the first plain word is the package; what follows is its own arguments
    const pin = NPX_PINS[s.name];
    return pin && (!s.version || s.version === 'latest' || s.version === 'next') ? `${s.name}@${pin}` : a;
  });
  return { cmd, args: out.includes('--prefer-offline') ? out : ['--prefer-offline', ...out] };
}
