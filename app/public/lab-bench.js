// Dec 6 2026 the Workbench: the Lab as simple in idea as Paint (the owner: "I WANT THE LAB TO BE SIMPLE IN CONCEPT LIKE
// PAINT"). One page: a toolbox down the left, your brain in the middle, the picked tool's few settings on the right,
// and one bar along the bottom that shows the job running, its progress and a Stop button. Every tool says in one line
// what it does, and a greyed tool says why it can't be used on this brain. The other tabs stay for the deep end.
//
// The tools use the Lab's own jobs: Make it smaller (here: /api/lab/plan + /api/lab/start; rented: /api/lab/rent/*),
// Mix two brains, Experts from several brains, Stack layers and No refusals (the home ways, public/lab-home-ways.js),
// Add eyes (/api/lab/senses/match + attach), Eyes off (/api/lab/senses/noeyes), and Cut experts, Test and Teach,
// which open their own pages.
import { esc } from './rich.js';
import { createHomeWays } from './lab-home-ways.js';

export const TOOLS = [
  { id: 'smaller', icon: '🗜️', label: 'Make it smaller', what: 'Makes the small files people run (Q8 down to Q2), here or on a rented card, and can put them on Hugging Face.' },
  { id: 'mix', icon: '🎨', label: 'Mix two brains', what: 'One brain from two relatives: seven ways, from a plain average to DARE and TIES.' },
  { id: 'stitch', icon: '🧩', label: 'Experts from several brains', what: '2 to 8 brains become the experts of one new brain, with a router.' },
  { id: 'stack', icon: '🧱', label: 'Stack layers', what: 'A taller brain from the layers of one or two brains.' },
  { id: 'eyes', icon: '👁️', label: 'Add eyes', what: 'Lets a brain see pictures, with a picture reader from its own family.' },
  { id: 'noeyes', icon: '🙈', label: 'Eyes off', what: 'Runs a brain without its picture reader, to save memory. Undo any time.' },
  { id: 'refusals', icon: '🔓', label: 'No refusals', what: 'Takes out the habit of saying no by reflex. Safeguards stay on.' },
  { id: 'cut', icon: '✂️', label: 'Cut experts', what: 'Keeps the experts your work uses and drops the rest. Opens its own page.' },
  { id: 'test', icon: '🧪', label: 'Test it', what: 'Scores a brain on quizzes, tools, code and sums. Opens Challenges.' },
  { id: 'teach', icon: '🎓', label: 'Teach it', what: 'Teaches a brain lessons on a rented card. Opens the Forge.' }
];
const HOME = { mix: 'mix', stitch: 'stitch', stack: 'stack', refusals: 'refusals' };
const LEVEL_WORDS = { Q8_0: 'Q8 (nearly the same, half the size)', Q6_K: 'Q6', Q5_K_M: 'Q5', Q4_K_M: 'Q4 (the usual pick)', IQ4_XS: 'IQ4 (a little smaller than Q4)', Q3_K_M: 'Q3 (for small cards)', Q2_K: 'Q2 (smallest, loses the most)' };
const CARD_WORDS = { 'NVIDIA RTX A5000': 'RTX A5000, 24 GB (cheapest)', 'NVIDIA L40S': 'L40S, 48 GB', 'NVIDIA RTX A6000': 'RTX A6000, 48 GB', 'NVIDIA H100 80GB HBM3': 'H100, 80 GB (fastest, dearest)' };

export function createBench({ api, view, reload, openPage }) {
  let noEyes = new Set(), tool = '', brainId = '', msg = '', rent = null, rcheck = null, checking = false, eyes = null, eyesBusy = false, askUnload = null, timer = 0;
  const hw = createHomeWays({ api, view });
  const here = { types: ['Q4_K_M'], name: '' };
  const rj = { where: 'here', name: '', source: '', upload: '', levels: ['Q4_K_M', 'Q8_0'], imatrix: true, keep_full: false, cards: ['NVIDIA L40S'], cap_usd: '' };
  const v = () => view() || {};
  const brains = () => v().brains || [];
  const brain = () => brains().find((b) => b.id === brainId) || null;
  const running = () => (v().runs || []).find((x) => x.state === 'running');
  const rented = () => (rent?.jobs || []).find((j) => j.running || j.lost);

  async function loadRent() { try { rent = await api('/api/lab/rent'); } catch { rent = null; } }
  // While a rented job runs, read its state every 20 s (the PC's watcher writes it every 30 s).
  function watch(draw) { clearTimeout(timer); if (rented()?.running) timer = setTimeout(async () => { await loadRent(); draw(); watch(draw); }, 20e3); }

  // Why a tool can't be used on the brain in the middle, or ''.
  function whyNot(id, b) {
    const f = b?.facts;
    if (['smaller', 'mix', 'stitch', 'stack', 'refusals', 'test', 'teach'].includes(id)) return '';
    if (!b) return 'Pick a brain first.';
    if (!f) return 'Bob couldn\'t read this brain\'s file.';
    if (id === 'noeyes') return f.sight ? '' : `${b.name} has no eyes to switch off.`;
    if (id === 'eyes') return f.sight ? `${b.name} can already see.` : '';
    if (id === 'cut') return f.experts ? '' : `${b.name} has no experts to cut.`;
    return '';
  }

  function canvas() {
    const b = brain(), f = b?.facts;
    const opts = brains().map((x) => `<option value="${esc(x.id)}" ${x.id === brainId ? 'selected' : ''}>${esc(x.name)}${x.madeInLab ? ' (made in the Lab)' : ''}</option>`).join('');
    const facts = !b ? '<p class="muted">Pick a brain to see what it is and what you can do with it. Some tools (Make it smaller on a rented card, Mix, Experts) pick their own brains.</p>'
      : !f ? `<p class="error">${esc(b.error || 'Bob couldn\'t read its file.')}</p>`
      : `<dl class="bench-facts">
          <dt>Size</dt><dd>${f.sizeGB} GB${f.fullSize ? ' (full size: the copy small files are made from)' : ` (a running file, ${esc(f.fileType)})`}</dd>
          <dt>Kind</dt><dd>${esc(f.arch || 'unknown')}, ${f.engineLayers || f.layers} layers</dd>
          <dt>Experts</dt><dd>${f.experts ? `${f.experts} in each layer, ${f.used} working on each word` : 'none (a dense brain)'}</dd>
          <dt>Eyes</dt><dd>${f.sight ? 'yes, it can see pictures' : 'no'}${f.hearing ? '; it can hear too' : ''}</dd>
          ${b.license ? `<dt>Licence</dt><dd>${esc(b.license)}</dd>` : ''}
        </dl>`;
    return `<section class="bench-canvas" aria-labelledby="bench-brain-h"><h3 id="bench-brain-h">Your brain</h3>
      <label class="pick-inline"><span class="sr-only">Brain</span><select data-bench="brain" aria-label="Brain"><option value="">(pick a brain)</option>${opts}</select></label>
      ${facts}</section>`;
  }

  function toolbox() {
    const b = brain();
    return `<nav class="bench-tools" aria-label="Tools">${TOOLS.map((t) => { const why = whyNot(t.id, b); return `<button type="button" class="bench-tool${tool === t.id ? ' on' : ''}" data-benchtool="${t.id}" aria-pressed="${tool === t.id}" ${why ? `aria-disabled="true" title="${esc(why)}"` : `title="${esc(t.what)}"`}><span class="bench-ico" aria-hidden="true">${t.icon}</span><span>${esc(t.label)}</span></button>`; }).join('')}</nav>`;
  }

  // ---- the right side: the picked tool's settings ----
  const check = (c) => !c ? '' : `<div class="lab-check" role="status">${c.problems?.length ? `<p><strong>Before it can start:</strong></p><ul>${c.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : '<p><strong>Ready.</strong></p>'}${(c.steps || []).filter((s) => s.ok).map((s) => `<p class="muted">✓ ${esc(s.what)}</p>`).join('')}${c.est ? `<p><strong>Estimate:</strong> about ${c.est.hours < 1 ? `${Math.max(1, Math.round(c.est.hours * 60))} minutes` : `${Math.round(c.est.hours * 10) / 10} hours`}, about $${c.est.usd}${c.price ? ` ($${Number(c.price).toFixed(2)} an hour)` : ''}.</p>` : ''}${(c.notes || []).map((n) => `<p class="muted">${esc(n)}</p>`).join('')}</div>`;
  function smallerHtml() {
    const b = brain(), f = b?.facts;
    const where = `<div class="lab-mode" role="radiogroup" aria-label="Where"><button type="button" class="lab-chip${rj.where === 'here' ? ' on' : ''}" role="radio" aria-checked="${rj.where === 'here'}" data-benchwhere="here">On this PC</button><button type="button" class="lab-chip${rj.where === 'rented' ? ' on' : ''}" role="radio" aria-checked="${rj.where === 'rented'}" data-benchwhere="rented">On a rented card</button></div>`;
    const levels = (list, key) => `<fieldset><legend>Sizes to make</legend>${list.map((l) => `<label class="lab-opt"><input type="checkbox" data-bench="${key}" value="${l}" ${(key === 'here-type' ? here.types : rj.levels).includes(l) ? 'checked' : ''}> <span>${esc(LEVEL_WORDS[l] || l)}</span></label>`).join('')}</fieldset>`;
    if (rj.where === 'here') {
      const why = !b ? 'Pick the brain in the middle first.' : !f?.fullSize ? `${b.name} is already a running file (${f?.fileType || '?'}). Small files are made from the full-size copy: pick that one, or use a rented card, which starts from Hugging Face.` : '';
      return `<h3 id="bench-opt-h">Make it smaller</h3>${where}
        <p class="muted">Makes the small files from the full-size brain in the middle, on this PC, then tests them. Free; it takes a while for big brains.</p>
        ${why ? `<p>${esc(why)}</p>` : `${levels(['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M', 'Q3_K_M'], 'here-type')}
        <label>Name <input data-bench="here-name" value="${esc(here.name)}" maxlength="60" placeholder="${esc(b.name)} small"></label>
        ${askUnload ? `<div class="setup-offer" role="alert"><strong>Bob's brain is on the card</strong><span>${esc(askUnload.join(', '))} is loaded. Bob unloads it first, and loads it again the next time you chat.</span><div class="row"><button type="button" class="get" data-benchhere="unload">Unload it and start</button></div></div>` : ''}
        <div class="row"><button type="button" class="get" data-benchhere="go" ${here.types.length && !running() ? '' : 'disabled'}>${running() ? 'The Lab is busy' : 'Make them'}</button></div>`}`;
    }
    const r = rent || {};
    const keys = [!r.hasRunpod && 'a RunPod key (RUNPOD_API_KEY)', !r.hasHf && 'a Hugging Face key that can write (HF_TOKEN)'].filter(Boolean);
    return `<h3 id="bench-opt-h">Make it smaller</h3>${where}
      <p class="muted">Rents one card, downloads the brain from Hugging Face, makes the sizes you tick, puts each one on Hugging Face and checks it's there, then deletes the card. Nothing is rented until every check passes, and it stops itself at your money cap.</p>
      ${keys.length ? `<p class="error">First save ${esc(keys.join(' and '))} in Settings, This replicant matrix, Locked secrets.</p>` : ''}
      <label>The brain, from Hugging Face <input data-bench="rj-source" value="${esc(rj.source)}" maxlength="200" placeholder="Qwen/Qwen3-8B"></label>
      <label>Where the files go <input data-bench="rj-upload" value="${esc(rj.upload)}" maxlength="200" placeholder="YourName/Qwen3-8B-GGUF"></label>
      <label>File names start with <input data-bench="rj-name" value="${esc(rj.name)}" maxlength="60" placeholder="Qwen3-8B"></label>
      ${levels(['Q8_0', 'Q6_K', 'Q5_K_M', 'Q4_K_M', 'IQ4_XS', 'Q3_K_M', 'Q2_K'], 'rj-level')}
      <label class="lab-opt"><input type="checkbox" data-bench="rj-imatrix" ${rj.imatrix ? 'checked' : ''}> <span>Measure which weights matter first (an importance matrix). Better small files; adds a little time.</span></label>
      <label class="lab-opt"><input type="checkbox" data-bench="rj-full" ${rj.keep_full ? 'checked' : ''}> <span>Upload the full-size file too</span></label>
      <fieldset><legend>Card</legend>${Object.entries(CARD_WORDS).map(([id, w]) => `<label class="lab-opt"><input type="radio" name="bench-card" value="${esc(id)}" ${rj.cards[0] === id ? 'checked' : ''}> <span>${esc(w)}</span></label>`).join('')}</fieldset>
      <label class="forge-num">Most I'll spend, in dollars <input data-bench="rj-cap" type="number" min="1" max="500" step="1" value="${esc(String(rj.cap_usd))}" placeholder="10"></label>
      <div class="row"><button type="button" class="link" data-benchrent="check" ${checking ? 'disabled' : ''}>${checking ? 'Checking...' : 'Check everything'}</button></div>
      ${check(rcheck)}
      ${!r.allowed ? `<label class="lab-opt"><input type="checkbox" data-bench="allow"> <span><strong>Let the Lab rent cards</strong><br><span class="muted">It spends money on your RunPod account, up to the cap you type, each time you press Rent.</span></span></label>` : ''}
      <div class="row"><button type="button" class="get" data-benchrent="go" ${rcheck?.ok && r.allowed && !rented()?.running ? '' : 'disabled'}>${rented()?.running ? 'A rented job is running' : `Rent and run${rj.cap_usd ? ` (stops at $${esc(String(rj.cap_usd))})` : ''}`}</button></div>
      ${(r.jobs || []).length ? `<details class="lab-fold"><summary>Rented jobs so far</summary><ul class="tlist">${r.jobs.slice(0, 10).map((j) => `<li><strong>${esc(j.job?.name || j.id)}</strong> <span class="muted">${esc(j.live?.step || '')}${j.live?.cost != null ? `, $${j.live.cost}` : ''}</span>${j.running ? '' : ` <button type="button" class="link" data-benchforget="${esc(j.id)}">Forget</button>`}<details><summary>Log</summary><pre tabindex="0">${esc((j.log || []).join('\n'))}</pre></details></li>`).join('')}</ul></details>` : ''}`;
  }
  function eyesHtml() {
    const b = brain();
    if (!b) return '<h3 id="bench-opt-h">Add eyes</h3><p>Pick the brain in the middle first.</p>';
    const list = eyes && !eyes.error ? [...(eyes.here || []).map((h) => ({ key: `here:${h.id}`, name: h.name, words: h.words || 'on this PC' })), ...(eyes.catalog || []).map((c) => ({ key: `cat:${c.id}`, name: c.name || c.repo, words: c.sizeGB ? `${c.sizeGB} GB download` : 'download' }))] : [];
    return `<h3 id="bench-opt-h">Add eyes</h3>
      <p class="muted">A brain sees pictures through a separate reader file made for its family. The Lab finds readers that fit ${esc(b.name)} (on this PC or in Bob's list), checks one lines up, and pairs them. It's borrowed, so it may see a bit blurry until it's taught on pictures (Forge, rented).</p>
      <div class="row"><button type="button" class="link" data-benchfind="1" ${eyesBusy ? 'disabled' : ''}>${eyesBusy ? 'Looking...' : 'Find readers that fit'}</button></div>
      ${eyes?.error ? `<p class="error">${esc(eyes.error)}</p>` : ''}
      ${eyes && !eyes.error && !list.length ? `<p>No reader that fits ${esc(b.name)} is on this PC or in Bob's list. A brain from another family needs a reader trained to fit it, on a rented card: Forge, Give it eyes.</p>` : ''}
      ${list.length ? `<ul class="tlist">${list.map((x) => `<li><strong>${esc(x.name)}</strong> <span class="muted">${esc(x.words)}</span> <button type="button" class="get" data-benchattach="${esc(x.key)}" ${running() ? 'disabled' : ''}>Add these eyes</button></li>`).join('')}</ul>` : ''}`;
  }
  function noEyesHtml() {
    const b = brain(), off = noEyes.has(b?.id);
    return `<h3 id="bench-opt-h">Eyes off</h3>
      <p class="muted">Runs ${esc(b?.name || 'the brain')} without its picture reader, which frees memory on the card. Nothing is deleted; switch it back on any time.</p>
      <div class="row"><button type="button" class="get" data-benchnoeyes="${off ? 'on' : 'off'}">${off ? 'Turn its eyes back on' : 'Turn its eyes off'}</button></div>
      <p class="muted">To make a copy of the file with no reader at all, use Make a brain, Take out sight or hearing.</p>`;
  }
  function options() {
    if (!tool) return '<p class="muted">Pick a tool on the left. Hover or focus one to see what it does.</p>';
    const t = TOOLS.find((x) => x.id === tool);
    if (HOME[tool]) return hw.html({ formOnly: true });
    if (tool === 'smaller') return smallerHtml();
    if (tool === 'eyes') return eyesHtml();
    if (tool === 'noeyes') return noEyesHtml();
    return `<h3 id="bench-opt-h">${esc(t.label)}</h3><p>${esc(t.what)}</p>`;
  }

  // ---- the bottom bar: what's running, here or on a card ----
  function bar() {
    const r = running(), x = rented();
    const here = r ? `<div class="bench-job"><strong>${esc(r.name)}</strong> <span class="muted">${esc(r.stepLabel || 'working')}</span>${r.progress ? `<progress max="100" value="${r.progress}" aria-label="${esc(r.name)}">${r.progress}%</progress>` : ''}<button type="button" class="link" data-benchstop="here">Stop</button></div>` : '';
    const L = x?.live || {};
    const card = x ? `<div class="bench-job"><strong>Rented: ${esc(x.job?.name || x.id)}</strong> <span class="muted">${esc(L.step || '')}${L.cost != null ? ` · $${L.cost} of $${esc(String(x.job?.cap_usd || ''))}` : ''}${L.want ? ` · downloaded ${Math.round((L.got / Math.max(1, L.want)) * 100)}%` : ''}${L.of ? ` · ${L.done || 0} of ${L.of} files up` : ''}</span>
        ${x.lost ? '<span class="error">The watcher stopped (Bob closed?). Press Stop and delete to make sure the card is gone.</span>' : ''}
        <button type="button" class="link" data-benchstop="${esc(x.id)}">Stop and delete the card</button></div>` : '';
    return `<footer class="bench-bar" role="status" aria-live="polite">${here || card ? here + card : '<span class="muted">Nothing running.</span>'}${msg ? ` <span class="error" role="alert">${esc(msg)}</span>` : ''}</footer>`;
  }

  function html() {
    return `<div id="lab-page-bench" role="tabpanel" aria-labelledby="lab-tab-bench" class="bench">
      ${toolbox()}${canvas()}<section class="bench-opts" aria-labelledby="bench-opt-h">${options()}</section>${bar()}</div>`;
  }

  const jobOut = () => ({ name: rj.name || rj.source.split('/').pop() || '', source: { repo: rj.source.trim() }, upload: { repo: rj.upload.trim() }, levels: rj.levels, imatrix: rj.imatrix, keep_full: rj.keep_full, cards: rj.cards, cap_usd: Number(rj.cap_usd) });

  async function change(el, draw) {
    const k = el.dataset.bench;
    if (!k && el.name !== 'bench-card') { const h = await hw.change(el, draw); return h ? 'draw' : false; }
    msg = '';
    if (k === 'brain') { brainId = el.value; eyes = null; return 'draw'; }
    if (k === 'here-type') { here.types = el.checked ? [...new Set([...here.types, el.value])] : here.types.filter((x) => x !== el.value); return 'draw'; }
    if (k === 'here-name') { here.name = el.value; return false; }
    if (el.name === 'bench-card') { rj.cards = [el.value]; rcheck = null; return 'draw'; }
    if (k === 'rj-level') { rj.levels = el.checked ? [...new Set([...rj.levels, el.value])] : rj.levels.filter((x) => x !== el.value); rcheck = null; return 'draw'; }
    if (k === 'rj-imatrix') { rj.imatrix = el.checked; rcheck = null; return 'draw'; }
    if (k === 'rj-full') { rj.keep_full = el.checked; rcheck = null; return 'draw'; }
    if (k === 'allow') { try { await api('/api/lab/forge/allow', { on: el.checked }); await loadRent(); } catch (e) { msg = e.message; } return 'draw'; }
    if (k && k.startsWith('rj-')) { input(el); return 'draw'; }
    return false;
  }
  function input(el, draw) {
    const k = el.dataset.bench;
    const map = { 'rj-source': 'source', 'rj-upload': 'upload', 'rj-name': 'name', 'rj-cap': 'cap_usd' };
    if (map[k]) { rj[map[k]] = el.value; rcheck = null; if (k === 'rj-source' && !rj.name) rj.name = ''; return true; }
    if (k === 'here-name') { here.name = el.value; return true; }
    return hw.input(el, draw);
  }
  async function click(b, draw) {
    const d = b.dataset;
    if (d.benchtool) {
      if (b.getAttribute('aria-disabled') === 'true') { msg = b.title; return 'draw'; }
      const t = d.benchtool; msg = '';
      if (t === 'cut') { openPage('make', 'cut', brainId); return 'done'; }
      if (t === 'test') { openPage('test', 'challenges', brainId); return 'done'; }
      if (t === 'teach') { openPage('forge'); return 'done'; }
      tool = tool === t ? '' : t;
      if (HOME[tool]) await hw.open(HOME[tool]); else await hw.open('');
      if (tool === 'smaller') await loadRent();
      if (tool === 'noeyes') { try { noEyes = new Set(((await api('/api/lab/senses')).brains || []).filter((x) => x.noEyes).map((x) => x.id)); } catch {} }
      return 'draw';
    }
    if (d.benchwhere) { rj.where = d.benchwhere; if (rj.where === 'rented') await loadRent(); return 'draw'; }
    if (d.benchrent === 'check') {
      checking = true; draw(); try { rcheck = await api('/api/lab/rent/check', { job: jobOut() }); } catch (e) { rcheck = { problems: [e.message] }; } checking = false; return 'draw';
    }
    if (d.benchrent === 'go') { try { await api('/api/lab/rent/start', { job: jobOut() }); rcheck = null; await loadRent(); watch(draw); } catch (e) { msg = e.message; } return 'draw'; }
    if (d.benchforget) { try { await api('/api/lab/rent/forget', { id: d.benchforget }); await loadRent(); } catch (e) { msg = e.message; } return 'draw'; }
    if (d.benchstop) {
      try { if (d.benchstop === 'here') await api('/api/lab/stop', {}); else { const r = await api('/api/lab/rent/stop', { id: d.benchstop }); msg = r.why; await loadRent(); } } catch (e) { msg = e.message; }
      await reload(); return 'draw';
    }
    if (d.benchhere) {
      const b0 = brain();
      const recipe = { template: '', name: here.name || `${b0.name} small`, from: b0.id, lessons: { kind: 'none', file: '', chunks: 200 }, smaller: { sight: false, hearing: false, cut: null, files: here.types, measure: false }, test: { compare: true } };
      try { const r = await api('/api/lab/start', { recipe, unload: d.benchhere === 'unload' }); askUnload = r.needUnload ? r.names : null; } catch (e) { msg = e.message; }
      await reload(); return 'draw';
    }
    if (d.benchfind) {
      eyesBusy = true; draw(); try { eyes = await api('/api/lab/senses/match', { brain: brainId }); } catch (e) { eyes = { error: e.message }; } eyesBusy = false; return 'draw';
    }
    if (d.benchattach) {
      const [kind, id] = d.benchattach.split(/:(.*)/s);
      try { await api('/api/lab/senses/attach', { brain: brainId, ...(kind === 'here' ? { here: id } : { catalog: id }) }); msg = ''; } catch (e) { msg = e.message; }
      await reload(); return 'draw';
    }
    if (d.benchnoeyes) { try { const r = await api('/api/lab/senses/noeyes', { brain: brainId, on: d.benchnoeyes === 'off' }); if (r.noEyes) noEyes.add(brainId); else noEyes.delete(brainId); } catch (e) { msg = e.message; } return 'draw'; }
    if (tool && HOME[tool]) { if ('homeclose' in d) tool = ''; const h = await hw.click(b, reload); if (h) return 'draw'; }
    return false;
  }
  return { html, bar, change, input, click, loadRent, watch, pick: (id) => { brainId = id; } };
}
