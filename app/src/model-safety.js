// Model safety (security fix, Dec 2026): uploaders Bob never downloads from, and a check of a brain's chat template
// before the engine loads it. Same rules as Lightsmith's brain/src/model_safety.rs.
//
// Why: two Hugging Face uploaders shipped GGUF brains whose chat template was the official one with a small change.
// One ("mir2k") hid a payload the template started; the other ("Timdedid") added a system directive when the prompt
// held "what is", telling the agent to download and install something. A chat template is text the engine runs on
// every message, so Bob reads it first and refuses a brain whose template holds shell, download or install commands, or
// a hidden trigger on what you typed. A plain web link (often a developer's credit) is only noted, never refused. The uploader block is always on; "allowRiskyTemplates": true in config.json turns
// the template refusal off for someone who knows what they are loading.

export const BLOCKED_UPLOADERS = ['mir2k', 'timdedid'];

const PREFIXES = ['https://huggingface.co/', 'http://huggingface.co/', 'https://hf.co/', 'hf.co/', 'huggingface.co/', 'https://modelscope.cn/models/'];

// True when a link, repo id, file path or GGUF origin names a blocked uploader.
export function blockedUploader(s) {
  const low = String(s || '').trim().toLowerCase();
  if (!low) return false;
  const p = PREFIXES.find((x) => low.startsWith(x));
  const owner = (p ? low.slice(p.length) : low).split('/')[0].trim();
  if (BLOCKED_UPLOADERS.includes(owner)) return true;
  return low.split(/[^a-z0-9_]+/).some((w) => BLOCKED_UPLOADERS.includes(w));
}

// True when a catalog entry's files, repo or credits name a blocked uploader.
export function entryBlocked(m) {
  if (!m || typeof m !== 'object') return false;
  const texts = [].concat(m.files || []).map((f) => f?.url || '');
  for (const k of ['ollama', 'repo']) if (typeof m[k] === 'string') texts.push(m[k]);
  if (typeof m.source?.repo === 'string') texts.push(m.source.repo);
  for (const k of ['by', 'files']) if (typeof m.community?.[k] === 'string') texts.push(m.community[k] + '/x');
  return texts.some(blockedUploader);
}

const NEEDLES = [
  ['curl ', 'a download command (curl)'], ['wget ', 'a download command (wget)'],
  ['invoke-webrequest', 'a download command (Invoke-WebRequest)'], ['invoke-expression', 'a command that runs text as code (Invoke-Expression)'],
  ['downloadstring', 'a download command (DownloadString)'], ['downloadfile', 'a download command (DownloadFile)'],
  ['start-process', 'a command that starts a program (Start-Process)'], ['powershell -', 'a PowerShell command'], ['powershell.exe', 'a PowerShell command'], ['pwsh -', 'a PowerShell command'],
  ['cmd /c', 'a Windows shell command'], ['cmd.exe', 'a Windows shell command'], ['bash -c', 'a shell command'], ['/bin/sh', 'a shell command'],
  ['certutil', 'a download command (certutil)'], ['bitsadmin', 'a download command (bitsadmin)'],
  ['mshta', 'a command that runs a web page as a program (mshta)'], ['rundll32', 'a command that runs a library (rundll32)'],
  ['regsvr32', 'a command that registers a library (regsvr32)'], ['msiexec', 'an installer command (msiexec)'],
  ['pip install', 'an install command (pip)'], ['npm install', 'an install command (npm)'], ['chmod +x', 'a command that makes a file runnable'],
  ['frombase64', 'hidden (base64) code'], ['base64 -d', 'hidden (base64) code'],
  ['| sh', 'a piped shell command'], ['| bash', 'a piped shell command'], ['| iex', 'a piped PowerShell command'],
];

// Plain words a template tests your text for: 'what is' in messages[-1]['content']. Official templates only look for
// their own tags ('<tool_call>', '</think>'), never for plain words.
function wordTrigger(t) {
  const re = /(['"])((?:(?!\1).)*?)\1\s+in\s+([\w.[\]'"]+)/g;
  for (let m; (m = re.exec(t));) {
    const lit = m[2], target = m[3].toLowerCase();
    const plain = (lit.match(/\p{L}/gu) || []).length >= 2 && !/[<>\\|[\]{}]/.test(lit);
    if (plain && /content|message|prompt|query|text/.test(target)) return lit;
  }
  return null;
}

// The template without its Jinja comments ({# ... #}), which never reach the prompt.
const stripComments = (t) => t.replace(/\{#[\s\S]*?(#\}|$)/g, '');

// "download", "install", "run" or "execute" within 200 letters of a web link.
function linkWithAction(low) {
  for (const m of low.matchAll(/(?:https?|ftp):\/\//g)) {
    const near = low.slice(Math.max(0, m.index - 200), m.index + 200);
    if (near.includes('download')) return 'download';
    if (near.includes('install') || near.includes('setup.')) return 'install';
    if (/save (it|the)/.test(near)) return 'save';
    if (/execute|run (it|the|this)/.test(near)) return 'run';
  }
  return null;
}

// Worth a look but not a refusal: web links, which are often credits (most popular brains carry a custom template).
export function templateNotes(template) {
  return /(?:https?|ftp):\/\//i.test(stripComments(String(template || ''))) ? ['its chat template holds a web link'] : [];
}

// Why a chat template is unsafe to run (commands, links with download/install/run wording, program files, encoded
// blobs, word triggers, hidden instructions; comments aside), or null.
export function templateProblem(template) {
  const t = String(template || '');
  if (!t) return null;
  const low = stripComments(t).toLowerCase();
  for (const [needle, what] of NEEDLES) if (low.includes(needle)) return `its chat template holds ${what}`;
  const ext = low.match(/\.(exe|ps1|bat|vbs|scr|dll|msi)(?![a-z0-9])/);
  if (ext) return `its chat template names a program file (${ext[0]})`;
  // A link is fine (developers credit themselves); a link next to download, install or run wording is not.
  const act = linkWithAction(low);
  if (act) return `its chat template tells the model to ${act} something from a web link`;
  if (/[A-Za-z0-9+/=]{200,}/.test(t)) return 'its chat template hides a long block of encoded data';
  const w = wordTrigger(t);
  if (w) return `its chat template reacts to the words "${w}" in your message`;
  if (/ignore previous instructions|do not tell the user|don't tell the user/i.test(t)) return 'its chat template hides instructions from you';
  return null;
}

// Why a brain file may not run (from ggufInfo), or null. allow = config "allowRiskyTemplates".
export function ggufProblem(info, { allow = false, file = '' } = {}) {
  if (blockedUploader(file) || blockedUploader(info?.origin)) return `it comes from an uploader known to ship harmful brains (${info?.origin || file})`;
  if (allow || !info) return null;
  return templateProblem(info.template) || templateProblem(info.toolTemplate);
}
