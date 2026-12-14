// Settings: Brain Engines, speed, the speed log and test, Qwen and tuning pages. Split out of cellar.js.
import { esc } from './util.js';
import { tip, keep } from './tips.js';
import { brainEngineName } from './engine-name.js';

// now() hands over createCellar's own values as they are at the moment of each call; fresh() copies them in.
export function createEngineParts(now) {
  let data, engineById, gamingCardHtml, live, memoryBanksHtml, more, progress, roles, settings, speedLogData, speedModel, speedRuns, sswitch;
  const fresh = () => { ({ data, engineById, gamingCardHtml, live, memoryBanksHtml, more, progress, roles, settings, speedLogData, speedModel, speedRuns, sswitch } = now()); };
  // Making Bob's own engine (llama.cpp) faster. Blank means llama.cpp's own default.
  function speedHtml() {
    const sp = settings.speed || {};
    const d = sp.draft || {};
    const llms = roles?.options?.llm || [];
    const n = (k, label, hint) => `<label class="pick"><span>${label}</span><input type="text" inputmode="numeric" data-speed="${k}" value="${esc(sp[k] ?? '')}" placeholder="${hint}" style="width:7em"></label>`;
    const models = [...new Set([...llms.map((o) => o.value), ...Object.keys(sp.modelArgs || {}), ...Object.keys(sp.expertsPerWord || {})])];
    const pw = sp.expertsPerWord?.[speedModel || models[0]];
    return `<div><strong>Speed (Bob's own engine)</strong>${settings.engine === 'llamacpp' ? '' : ' <span class="tag">only used with Bob\'s own engine</span>'} ${tip('Changes apply the next time a brain loads. Leave a box empty for the engine\'s default.', 'Speed')}
      <div class="row">${n('threads', 'Threads', 'auto')}${n('batch', 'Batch', '2048')}${n('ubatch', 'Micro-batch', '512')}</div>
      <label class="switch"><input type="checkbox" data-fit ${sp.fit !== false ? 'checked' : ''}><span><strong>Fit to free VRAM</strong> <span class="tag good">recommended</span> ${tip('Fits each brain around whatever else is using the graphics card right now. Faster and steadier than a fixed split.', 'Fit to free VRAM')}</span></label>
      <label class="switch"><input type="checkbox" data-draft="enabled" ${d.enabled && d.model ? 'checked' : ''}><span><strong>Speculative decoding</strong> <span class="tag warn">experimental</span> ${tip('Speculative decoding: a small draft brain guesses ahead and the big one checks. Often 1.5 to 2 times faster, same answers. The draft must be from the same family (a small Qwen for a big Qwen). Not every pair helps, so check the speed. The exact command is in inn\\bob\\llama-server-args.txt.', 'Speculative decoding')}</span></label>
      <div class="row"><label class="pick"><span>Draft brain</span><select data-draft="model"><option value="">Pick one</option>${llms.map((o) => `<option value="${esc(o.value)}" ${o.value === d.model ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}${d.model && !llms.some((o) => o.value === d.model) ? `<option selected value="${esc(d.model)}">${esc(d.model)}</option>` : ''}</select></label>
        <label class="pick"><span>Guess up to (words ahead)</span><input type="text" inputmode="numeric" data-draft="max" value="${esc(d.max ?? 16)}" style="width:5em" aria-label="Guess up to this many words ahead"></label>
        <label class="pick"><span>At least (words ahead)</span><input type="text" inputmode="numeric" data-draft="min" value="${esc(d.min ?? 1)}" style="width:5em" aria-label="Guess at least this many words ahead"></label></div>
      ${turboRowsHtml(sp, llms)}
      ${sp.trainer ? `<p class="muted">The Lab's Trainer pack is here (for Teach it). <button type="button" class="link" data-trainerremove aria-expanded="false">Remove the Trainer pack</button></p>` : ''}
      <div class="row"><label class="pick"><span>Extra settings for one brain</span><select data-margsmodel>${models.map((m) => `<option ${m === speedModel ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <label class="pick" style="flex:1"><span>Engine flags (for example <code>--n-cpu-moe 8</code>)</span><input type="text" data-margs value="${esc((sp.modelArgs?.[speedModel || models[0]] || []).join(' '))}" placeholder="none"></label>
        <label class="pick"><span>Experts per word <span class="tag warn">experimental</span> ${tip('For a mixture-of-experts brain: experts used per token. Empty is the brain\'s own count. More is slower and can help or hurt; fewer is faster. One number, or one per layer with commas. Brain Engine applies it at the next answer with no reload, and the brain file never changes. Try counts first in the Lab, Peek inside.', 'Experts per word')}</span><input type="text" inputmode="numeric" data-perword value="${esc(pw == null ? '' : Array.isArray(pw) ? pw.join(',') : pw)}" placeholder="its own" style="width:9em" aria-label="Experts per word for this brain, empty for its own"></label></div>
    </div>`;
  }
  // 1.5.16x MTP per brain: rows the Lab's MTP page wrote with "Use this in Bob". Each wins over the one draft above
  // for its brain. Switch, guess length, Remove; the guesser itself is picked (and measured) in the Lab.
  function turboRowsHtml(sp, llms) {
    const rows = Object.entries(sp.turbo || {}).filter(([, t]) => t);
    if (!rows.length) return '';
    const nameOf = (id) => llms.find((o) => o.value === id)?.label || id;
    return `<div><strong>MTP, per brain</strong> ${tip('Set from the Lab, Test, Faster: "Use this in Bob". For these brains this wins over the draft brain above. Its own guesser means the brain carries a multi-token head, so nothing else loads.', 'MTP, per brain')}
      ${rows.map(([id, t]) => `<div class="row"><label class="switch"><input type="checkbox" data-turbo="${esc(id)}" data-turbok="on" ${t.on ? 'checked' : ''}><span><strong>${esc(nameOf(id))}</strong> <span class="muted">${t.mtp ? 'its own guesser' : `${esc(nameOf(t.draft))} guessing`}</span></span></label>
        <label class="pick"><span>Guess ahead</span><input type="text" inputmode="numeric" data-turbo="${esc(id)}" data-turbok="max" value="${esc(t.max ?? 8)}" style="width:4em" aria-label="Guess this many words ahead for ${esc(nameOf(id))}"></label>
        <button type="button" class="link" data-turboremove="${esc(id)}">Remove</button></div>`).join('')}</div>`;
  }
  // 1.5.98: Speed & memory (split from Engines & speed).
  function speedMemoryHtml() {
    const ka = settings.ollamaKeepAlive || '5m';
    const kaOpts = [['1m', '1 minute'], ['2m', '2 minutes'], ['150s', '2½ minutes'], ['5m', '5 minutes'], ['10m', '10 minutes'], ['15m', '15 minutes'], ['30m', '30 minutes'], ['1h', '1 hour']];
    const held = settings.brainMode === 'always';
    return `<label class="pick${held ? ' dim' : ''}"><strong>Unload brains after</strong>
        <select data-set="keepAlive" aria-label="Unload brains after">${kaOpts.some(([v]) => v === ka) ? '' : `<option value="${esc(ka)}" selected>${esc(ka)}</option>`}${kaOpts.map(([v, label]) => `<option value="${v}" ${v === ka ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <span class="muted">${held ? 'Not used right now: "Free memory when Bob is idle" on the chat page is off, so his small brain stays loaded.' : 'Used while "Free memory when Bob is idle" on the chat page is on.'} Big brains (Coding, and Medium effort and up) are freed after 2 minutes, or sooner if you pick less.</span></label>
      ${sswitch('quickOnCpu', settings.quickOnCpu === true, 'Quick answers on CPU', 'Low-effort replies run on the CPU, so games and pictures keep the GPU. Replies start slower (about 30 s). Normal session only; Gaming always does this.')}
      ${sswitch('pictureNoWait', settings.pictureNoWait !== false, 'Show pictures right away', 'Shows a finished picture or clip without reloading the brain to comment on it.')}
      ${tuneHtml()}
      ${gamingCardHtml()}
      ${sswitch('memoryRecall', settings.memoryRecall === true, 'Relevant memories only', 'Each message gets the memories that fit it (up to 8), not the whole memory file. Saves context.')}
      ${more('Each project has its own memory bank; other projects\' memories are left out. Add [always] to a line in the memory file to have it read every time. Matching is by meaning when the 🗂 Memory (finding past chats) model is downloaded (CPU, never in Gaming), by words otherwise.')}
      ${settings.memoryRecall ? memoryBanksHtml() : ''}
      ${engineExtrasHtml()}
      ${engineTuningHtml()}
      ${sswitch('memorySources', settings.memorySources === true, 'Memory sources', 'Each new memory links to the chat it came from. Where my memories came from, below, lists them with Open the chat and Forget.')}
      ${sswitch('memoryExpiry', settings.memoryExpiry === true, 'Expiring memories', 'Say "remember this for the week" (or a day, a month, until a date). Bob drops the memory when the time is up.')}
      ${sswitch('memoryWhere', settings.memoryWhere === true, 'Per-project memories', 'A project\'s memories load only while Bob works on that project. Needs Relevant memories only.')}
      <div class="srow memory-sources"><button type="button" data-memsources>Where my memories came from</button> <span class="muted">Every memory, newest first, with the chat it came from.</span><div class="mem-src"></div></div>
      ${speedTestHtml()}`;
  }
  // List items 94-98: engine and speed extras, each off unless turned on. (99 sits in Engines, 100 on the Brains page.)
  // Engine tuning: every lever by hand, per brain, or Bob picks (the calibration's picks, later the conductor).
  function engineTuningHtml() {
    const t = settings.engineTuning || { mode: 'conductor', brains: {} };
    const fields = settings.tuningFields || [];
    const llms = roles?.options?.llm || [];
    const models = [...new Set([...llms.map((o) => o.value), ...Object.keys(t.brains || {})])];
    const model = models.includes(speedModel) ? speedModel : models[0] || '';
    const hand = t.mode === 'hand';
    const l = t.brains?.[model] || {};
    const radio = (v, label) => `<label class="pick"><input type="radio" name="tunemode" data-tunemode="${v}" ${t.mode === v ? 'checked' : ''}> ${label}</label>`;
    return `<div class="tune engine-tuning"><strong>Engine tuning</strong> <span class="tag">The Conductor drives unless you pick another way</span>
        ${tip('Every speed lever of my own engine in one place, per brain, instead of engine flags. "Let Bob pick" uses what the calibration found best for your card. "I\'ll set them myself" uses the boxes you fill; an empty box stays Bob\'s pick. "Let the Conductor drive" changes the reading step for each reply without loading the brain again. Engine flags typed under Extra settings for one brain still win. Changes apply the next time the brain loads.', 'Engine tuning')}
      <div class="row">${radio('bob', 'Let Bob pick')}${radio('conductor', 'Let the Conductor drive')}${radio('hand', 'I\'ll set them myself')}</div>
      ${t.mode === 'conductor' ? '<p class="muted">For each reply I pick the reading step: a long new read at a big step, which reads faster, then back to the chat step, which writes faster, with the brain kept loaded. Brain Engine on a graphics card only (built-in graphics, like the Legion Go, only when picked here). On to start with. Every switch and its time is in the logbook.</p><label class="pick"><input type="checkbox" data-tunefit ' + (t.fitWindow === true ? 'checked' : '') + '> Fit the chat memory to the chat</label> ' + tip('Off unless ticked. My chat memory is kept only as big as the chat plus the longest reply, and the room that frees goes to the expert copy cache, which helps writing. It grows back before a reply that needs it. A test idea, from Avalon.', 'Fit the chat memory to the chat') + '<br><label class="pick"><input type="checkbox" data-tunelive="readerOnDemand" ' + (t.readerOnDemand === true ? 'checked' : '') + '> Picture reader only when a chat has pictures</label> ' + tip('Off unless ticked. My picture reader leaves the graphics card while a chat has no pictures, and comes back, with the brain still loaded, before a reply that has one. That reply waits a moment for it. Needs Lamplight 47 or newer. Not proven on a real card yet.', 'Picture reader only when a chat has pictures') + '<br><label class="pick"><input type="checkbox" data-tunelive="liveLayers" ' + (t.liveLayers === true ? 'checked' : '') + '> Move layers onto the card while there is room</label> ' + tip('Off unless ticked. Layers of the brain that loaded into RAM go onto the graphics card while it has room, with the brain still loaded, and come home before a switch that needs the room. Writing is faster with more of the brain on the card. Needs Lamplight 47 or newer. Not proven on a real card yet.', 'Move layers onto the card while there is room') : ''}
      ${sswitch('smallStepFit', settings.smallStepFit === true, 'GUPPI fits his working memory to the card', 'Off unless you turn it on. Some brains need more working room on the graphics card than a small card has, at the usual reading step and a long chat memory, so part of me spills into slow shared memory or the load fails. With this on, GUPPI reads the engine\'s plan before the brain is read in and, when its working memory won\'t fit, opens it at a smaller reading step that does, then raises the step only while there\'s room. Nothing loads twice. He remembers the step for this brain. From Brain Engine 47, a looped brain such as Inkling 2 Mini also stops keeping every looped layer\'s experts on the card at once (about 4 GB less). A step Calibrate found for this brain wins. Works whether or not GUPPI drives. Long prompts read slower; writing is unchanged. Brain Engine and llama.cpp on a graphics card; not on built-in graphics or a Mac.')}
      ${t.mode === 'conductor' ? `<div class="guppi-cal-box" data-models="${esc(JSON.stringify(llms.map((o) => o.value)))}"></div>` : ''}
      ${t.mode === 'conductor' ? sswitch('guppiWholeTable', settings.guppiWholeTable === true, 'Whole on the card from GUPPI\'s table', 'Off unless ticked. When a brain only just fits your card, my engine\'s own fit can leave a few layers in RAM it didn\'t need to, and a brain that isn\'t made of experts then writes at half speed or less. Calibrating this PC (above) measures that here and fixes it by itself. With this on, before you calibrate, GUPPI also trusts his table of test results: the same brain file ran with every layer on a card, he knows how much of the card it used, and your card has that much free right now plus 512 MB. If the load still runs out of card memory, I load it the usual way at once. I read the card\'s free memory with NVIDIA\'s tool, or ask my engine itself on any other card (AMD and Intel through Vulkan, and the rest).') : ''}
      ${t.mode === 'conductor' ? sswitch('guppiNotes', settings.guppiNotes !== false, 'GUPPI\'s notes in the chat', 'Each change GUPPI makes shows in the chat as a small folded bubble with a quip from him. Press it to see what changed and how long it took. Display only: Bob never reads them. Off: the logbook only.') : ''}
      ${hand && models.length ? `<div class="row"><label class="pick"><span>Brain</span><select data-tunemodel aria-label="Brain to tune">${models.map((m) => `<option ${m === model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>
      <div class="row wrap">${fields.map((f) => `<label class="pick"><span>${esc(f.label)}</span><input type="text" inputmode="decimal" data-tune="${esc(f.k)}" data-model="${esc(model)}" value="${esc(l[f.k] ?? '')}" placeholder="Bob's pick" title="${esc(f.hint || '')}" aria-label="${esc(f.label)}" style="width:7em"></label>`).join('')}</div>
      <p class="muted">Empty is Bob's pick. Only for brains made of experts with part of them in RAM do the cache boxes do anything. <button type="button" class="link" data-tuneclear="${esc(model)}">Clear this brain</button></p>` : hand ? '<p class="muted">Add a brain first.</p>' : ''}
    </div>`;
  }
  function engineExtrasHtml() {
    const bat = settings.onBattery === true ? 'On battery right now.' : settings.onBattery === false ? 'Plugged in right now.' : settings.laptopMode ? 'No battery found, so nothing changes here.' : '';
    return `<div class="tune engine-extras"><strong>Engine extras</strong> <span class="tag">off unless you turn it on</span>
         ${tip('Each switch is separate. They work with Brain Engine and llama.cpp; Ollama runs its own way, so only the speed history and Laptop mode reach it. Bob\'s Android app runs its own small engine and isn\'t changed by these.', 'Engine extras')}
        ${sswitch('copyGuess', settings.copyGuess === true, 'Prompt-lookup decoding', 'Speeds up rewrites of code and documents by copying text already in the chat. Same answer, no second brain. Works next to MTP: copied words where the chat has them, MTP\'s guesses elsewhere.')}
        ${readingSpeedHtml()}
        ${sswitch('turboEveryday', settings.turboEveryday !== false, 'MTP for everyday brains', 'Brains with their own built-in guesser use it for every reply, without the Lab. Same answer, written faster. Brains without one are unchanged.')}
        ${sswitch('turbo', settings.turbo === true, 'Turbo', 'Show-off speed: every speed trick that costs a little answer quality, at once. For showing how fast I can go, not for real jobs. Your brains\' own picks come back when it\'s off.')}
        ${settings.turbo === true ? turboHtml() : ''}
        ${sswitch('lockBrainMemory', settings.lockBrainMemory === true, 'Lock brain memory', 'When part of a brain sits in RAM, it stays there, so replies after a break don\'t wait on the drive. Uses that RAM until the brain unloads. Not used in Gaming.')}
        ${sswitch('hotExperts', settings.hotExperts === true, 'Hot experts on the card', 'For a brain made of experts that doesn\'t fit the card: the experts it uses most sit on the card from the first word, and the rest are worked out on the processor, so nothing swaps while I write. Calibrate counts which ones. Helps writing, not reading long prompts. Brain Engine 9 or newer.')}
        ${settings.hotExperts === true ? hotRoomHtml() : ''}
        ${sswitch('preloadNext', settings.preloadNext === true, 'Preload the next brain', 'Reads the next brain\'s file into RAM during a hand-off, so the swap is quicker. Needs the brain\'s size plus 4 GB free.')}
        ${sswitch('laptopMode', settings.laptopMode === true, 'Laptop mode', `On battery, the Quick brain answers and the engine uses half the cores.${bat ? ' ' + keep(bat) : ''}`)}
        ${sswitch('newCardTest', settings.newCardTest === true, 'Auto-test a new GPU', 'When Bob starts on a different GPU, he runs the one-minute speed test and puts hand-set brains back on Auto.')}
        ${sswitch('speedLog', settings.speedLog === true, 'Speed history', 'Logs each reply\'s speed per day, brain and engine version. Numbers only, kept here for 90 days.')}
        ${speedLogHtml()}
      </div>`;
  }
  // Turbo (opt-in): what it turns on. Chat memory Smaller unless picked; 4 experts per word unless switched off.
  function turboHtml() {
    const pick = settings.turboMem || 'small';
    const opts = [['smallest', 'Smallest (3-bit)'], ['small', 'Smaller (4-bit)'], ['progressive', 'Progressive 3-step'], ['progressive2', 'Progressive 2-step'], ['progressive83', 'Progressive 8+3'], ['progressive84', 'Progressive 8+4'], ['progressive82', 'Progressive 8+2 (2-bit, a test)']];
    return `<label class="pick"><strong>Turbo chat memory</strong> ${tip('The chat memory type every brain uses while Turbo is on. Smaller (4-bit) is the fastest writer today. Smallest packs it tightest, for the most room; measured on a 16 GB card it writes a 128K chat about 2 to 4% slower than Smaller. The Progressive kinds keep the newest words sharper: 8+3 is the speed pick for long chats, 8+4 the most exact (measured on a 16 GB card: 8+4 more exact than Smaller, about 12% slower at 128K). Smallest and Progressive need a Brain Engine that has them; otherwise I use Smaller.', 'Turbo chat memory')}
        <select data-set="turboMem" aria-label="Turbo chat memory">${opts.map(([v, label]) => `<option value="${v}" ${v === pick ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      ${sswitch('turboExperts', settings.turboExperts !== false, 'Turbo: 4 experts per word', 'A brain made of experts asks only 4 of them per word, when it has more. Faster writing, a little less exact. A count you saved for a brain wins.')}
      ${sswitch('turboStandins', settings.turboStandins === true, 'Turbo: stand-ins', 'An experiment. While writing, when an expert a word wants isn\'t on the graphics card, the best other expert already there stands in for it, up to 2 a layer, instead of copying it over. Faster where experts sit in RAM, and the answer changes. Needs Hot experts on the card. Off unless you switch it on.')}
      ${sswitch('turboDriveStandins', settings.turboDriveStandins === true, 'Turbo: never wait on the drive', 'For a brain bigger than your RAM. While writing, when an expert a word wants has dropped out of RAM, the next best one on the card or in RAM plays it instead of waiting on the drive, and the missed one is read back in the background. Never for a word\'s top pick. The answer changes. Brain Engine 32 or newer. Turbo: stand-ins wins when both are on. Off unless you switch it on.')}
      ${sswitch('turboKeepGuesses', settings.turboKeepGuesses === true, 'Turbo: keep more guesses', 'For a brain that guesses ahead (MTP, or a draft brain). When my check would throw a guess away, I keep it anyway if the brain rates it at least as likely as the word it would put there instead. More guesses kept, so I write faster, and the answer leans a little toward the brain\'s likeliest words, so it changes. Never at temperature 0, never inside a tool call. Brain Engine 46 or newer. Off unless you switch it on.')}
      ${sswitch('turboSink', settings.turboSink === true, 'Turbo: sharp start', 'A test, from llamAmpere\'s chat memory. I keep the first 128 tokens of a chat at full 16-bit beside a 4-bit, 3-bit, 2-bit or Progressive Turbo chat memory, so the start of the chat (where the instructions sit) stays sharp. It costs about 5 MB. The answer changes a little, and whether it helps is still being measured. Brain Engine 46 or newer, on NVIDIA cards and the processor. Off unless you switch it on.')}
      <span class="muted">Applies the next time a brain loads.</span>`;
  }
  // 101 Reading speed: how big a piece of a prompt the engine reads at a time. Normal is what Bob always did.
  function readingSpeedHtml() {
    const pick = settings.readingSpeed || 'normal';
    const opts = [['normal', 'Normal'], ['faster', 'Faster'], ['fastest', 'Fastest'], ['auto', 'Auto (by graphics card)']];
    const now = settings.readingSteps ? `Reads ${settings.readingSteps} tokens at a time.` : 'Reads 512 tokens at a time.';
    return `<label class="pick"><strong>Reading speed</strong> ${tip('How much of a long message or file my engine reads at a time. Bigger pieces read long prompts much faster when part of a brain is in RAM, but take about 1 to 2 GB more graphics memory, so writing can get a little slower. Auto picks by your card and your last 3 prompts, and says why here and in the logbook.', 'Reading speed')}
        <select data-set="readingSpeed" aria-label="Reading speed">${opts.map(([v, label]) => `<option value="${v}" ${v === pick ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <span class="muted">${now}${pick === 'auto' && settings.readingWhy ? ' ' + esc(settings.readingWhy) : ''} Applies the next time a brain loads. Test Bob's speed shows the difference on this computer.</span></label>`;
  }
  // 104 Hot experts: how much of the card the cache may use. Auto is a quarter of the card, at most 4 GB.
  function hotRoomHtml() {
    const pick = settings.hotExpertsGB ? String(settings.hotExpertsGB) : '';
    const opts = [['', 'Auto (a quarter of the card, up to 4 GB)'], ...[1, 2, 3, 4, 6, 8].map((g) => [String(g), `${g} GB`])];
    return `<label class="pick"><strong>Room for hot experts</strong> ${tip('How much of the graphics card holds the busiest experts. More room keeps more of them on the card, but leaves less for the rest of the brain and its chat memory, so the engine may move other parts to RAM. Calibrate tries the size you pick here.', 'Room for hot experts')}
        <select data-set="hotExpertsGB" aria-label="Room for hot experts">${opts.map(([v, label]) => `<option value="${v}" ${v === pick ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <span class="muted">Applies the next time a brain loads.</span></label>`;
  }
  // 96 Speed history: one small line chart per brain, words a second by day, with a mark where the engine changed.
  function speedLogHtml() {
    if (!settings.speedLog) return '';
    const brains = speedLogData?.brains || [];
    if (!brains.length) return '<p class="muted">No replies counted yet. The chart starts with the next one.</p>';
    const W = 260, H = 60;
    const chart = (b) => {
      const pts = b.points.slice(-30), top = Math.max(...pts.map((p) => p.avg), 1);
      const x = (i) => (pts.length > 1 ? (i * W) / (pts.length - 1) : W / 2), y = (v) => H - 4 - (v / top) * (H - 8);
      const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.avg).toFixed(1)}`).join(' ');
      const marks = pts.map((p, i) => (i && p.engine !== pts[i - 1].engine ? `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="0" y2="${H}" class="speed-mark"><title>${esc(p.engine || 'engine')} from ${esc(p.day)}</title></line>` : '')).join('');
      const last = pts[pts.length - 1];
      const words = `${esc(b.model)}: ${last.avg} words a second on ${esc(last.day)}, highest ${top}.`;
      return `<figure class="speed-log"><figcaption><strong>${esc(b.model)}</strong> <span class="muted">${last.avg} words/s · ${esc(last.engine || '')}</span></figcaption>
        <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${words}">${marks}<path d="${line}" class="speed-line" fill="none"/></svg>
        ${b.slower ? `<p class="speed-slower">⚠ Slower since ${esc(b.slower.engine || 'the engine changed')}: ${b.slower.after} words a second, was ${b.slower.before} on ${esc(b.slower.from || 'the one before')}. Go back in Settings, Engines puts the old engine back.</p>` : ''}</figure>`;
    };
    return `<div class="speed-logs">${brains.map(chart).join('')}</div>`;
  }
  // 1.5.98: Engines (the rest of Engines & speed). The fine-tuning sits under More.
  // 1.5.17x Engines rework: the engine for Bob's brains sits behind a ⚙ (Brain Engine, llama.cpp or Ollama), the Lab
  // has its own pick, and the engines are grouped and folded. Each engine shows one status with one main button:
  // Get, Update (swapped in place, the old build kept), Go back, Remove. Updates are told apart by the download's
  // checksum, so a rebuilt Brain Engine shows as an update even though its name stays the same.
  const openGroups = new Set(['thinking']); // which engine groups are unfolded, kept across redraws
  const ENGINE_NAMES = { brainengine: 'Brain Engine', llamacpp: 'llama.cpp', ollama: 'Ollama' };
  const ENGINE_GROUPS = [['thinking', 'Thinking', 'The engines that run Bob\'s brains.'], ['senses', 'Pictures, sound and hearing', 'Painting, music and sound effects, and turning your voice into text.'], ['voices', 'Voices', 'How Bob reads replies aloud.'], ['helpers', 'Helpers', 'Programs the Hands use for documents, converting and connected apps.']];
  // 1.5.196: Brain Engine is the only engine for Bob's brains wherever it has a build (Windows, x64 Linux). Where it has
  // none yet (a Mac, an ARM board), Bob's own llama.cpp runs them. No picker: there's nothing to pick.
  function engineGearHtml() {
    const ch = data.engineChoices || {};
    const be = engineById('brainengine');
    const only = ch.only || (be && be.available !== false ? 'brainengine' : 'llamacpp');
    const now = ch.brainsNow || only;
    const line = only === 'brainengine'
      ? (now === 'brainengine' ? 'Bob\'s brains run on Brain Engine, the only engine that fits him now.' : 'Brain Engine is the only engine that fits Bob\'s brains now. It isn\'t here yet: Get it under Thinking, below. Until then the llama.cpp already here stands in.')
      : `Bob's brains run on plain llama.cpp here. ${be?.note || 'There\'s no Brain Engine build for this replicant matrix yet.'} He moves to Brain Engine when there is one.`;
    return `<p data-engine-now><strong>Engine for brains:</strong> ${esc(ENGINE_NAMES[only])} <span class="muted">${esc(line)}</span></p>`;
  }
  function labEngineHtml() {
    const lab = data.engineChoices?.lab || '';
    return `<label class="pick"><strong>Engine for the Lab</strong>
        <select data-labengine aria-label="Engine for the Lab">${[['', 'Same as Bob\'s brains'], ['brainengine', 'Brain Engine'], ['llamacpp', 'llama.cpp']].map(([v, l]) => `<option value="${v}" ${v === lab ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="muted">Which engine the Computer Science Lab makes, tests and runs brains with, from its next job. If a tool is only in one engine's download (the direction finder, say), the Lab still finds it there. The Lab page shows the same choice at the top.</span></label>`;
  }
  // Brain Engine is Bob's own engine. From build 5 a build is named N1bN2 (its own number, then the llama.cpp build
  // under it: "5b12282"), read from the installed build's release name (public/engine-name.js); older ones as before.
  const newName = (v) => (/^brain-engine-\d+b\d+$/.test(String(v || '')) ? brainEngineName(v) : '');
  const verName = (e, v) => (e.id !== 'brainengine' ? v : newName(v) || String(v || '').replace(/^brain-engine-v(\d+)$/, (m, n) => `version ${n}${e.basedOn ? `, built on llama.cpp ${e.basedOn}` : ''}`).replace(/^brain-engine-(b\d+)$/, 'built on llama.cpp $1'));
  // 1.5.203: the Go back button names the build plainly: "the previous engine (llama.cpp b12282)" or "(version 3)".
  const prevName = (e, v) => newName(v) || String(v || '').replace(/^brain-engine-v(\d+)$/, 'version $1').replace(/^brain-engine-(b\d+)$/, 'llama.cpp $1');
  function engineCard(e) {
    const ch = data.engineChoices || {};
    const inUse = [ch.brainsNow === e.id ? 'runs the brains' : '', e.id !== 'llamacpp' && e.id !== 'brainengine' ? '' : (ch.lab === e.id || (!ch.lab && ch.brainsNow === e.id)) ? 'the Lab uses it' : ''].filter(Boolean);
    const tags = inUse.length ? ` <span class="tag good">${esc(inUse.join(', '))}</span>` : '';
    let act;
    // 1.5.185 An update that came with files missing was kept aside, not put in: say so, and offer only those files.
    const held = e.incomplete && !live.has('engine:' + e.id + '@missing') ? `<div class="engine-held" role="status"><p><strong>The ${esc(e.name)} update${e.incomplete.version ? ` (${esc(verName(e, e.incomplete.version))})` : ''} is missing ${esc(e.incomplete.what)}</strong>, so Bob didn't put it in. The ${esc(e.name)} you have is still the one in use.</p><button class="get" data-engine="${esc(e.id)}" data-missing="1">Download the missing files</button></div>` : '';
    if (live.has('engine:' + e.id + '@missing')) act = progress(live.get('engine:' + e.id + '@missing'));
    else if (live.has('engine:' + e.id)) act = progress(live.get('engine:' + e.id));
    else if (e.installed) {
      const ver = e.found ? esc(e.found[0].toUpperCase() + e.found.slice(1)) : `Here${e.version ? `: ${esc(verName(e, e.version))}` : ''}${e.tested && e.version === e.tested ? ', the tested build' : ''}`;
      act = `<div class="have">✓ ${ver}</div>`
        + (e.pinned || e.available === false || e.found ? '' : `<button data-checkengine="${esc(e.id)}">Check for updates</button>`)
        + (e.previous && e.canSwap ? (e.blocked ? `<button data-engineback="${esc(e.id)}">Try again</button>` : `<button data-engineback="${esc(e.id)}">Go back to the previous engine (${esc(prevName(e, e.previous))})</button>`) : '')
        + (e.tested && e.version && e.version !== e.tested && !e.found && !e.previous ? `<button data-engine="${esc(e.id)}">Go back to the tested build (${esc(verName(e, e.tested))})</button>` : '')
        + (e.own && e.canSwap ? `<button class="link" data-engineremove="${esc(e.id)}">Remove</button>` : '');
    } else if (e.available === false) act = `<div class="muted">${esc(e.note || 'Not for this replicant matrix yet.')}</div>`;
    else act = `<button class="get" data-engine="${esc(e.id)}">Get ${esc(e.name)}</button>`;
    const blockedNote = e.blocked?.manual ? `<div class="engine-held" role="status"><p><strong>You went back to the previous build</strong>, so Bob keeps using it and doesn't fetch the newer one${e.blocked.version ? ` (${esc(prevName(e, e.blocked.version))})` : ''} again. <strong>Try again</strong> puts the newer one back in.</p></div>` : e.blocked ? `<div class="engine-held" role="status"><p><strong>${e.blocked.windows ? 'Windows blocked the new build' : 'The new build wouldn\'t start'}${e.blocked.version ? ` (${esc(prevName(e, e.blocked.version))})` : ''}</strong>, so Bob went back to the one he had before and uses that.${e.blocked.windows ? ' Windows\' Smart App Control stops programs that aren\'t signed yet.' : ''} <strong>Try again</strong> puts the new one back in. Help has more under Smart App Control.</p></div>` : '';
    return `<article class="model" id="m-engine:${esc(e.id)}"><header><strong>${esc(e.name)}</strong>${tags}</header><p>${esc(e.what)}</p>${held}${blockedNote}<div class="act">${act}</div><div class="confirm" hidden></div></article>`;
  }
  function enginesHtml() {
    const all = data.engines || [];
    const groups = ENGINE_GROUPS.map(([id, label, hint]) => {
      const only = data.engineChoices?.only || 'brainengine';
      const list = all.filter((e) => (e.group || 'helpers') === id && !(id === 'thinking' && e.id !== only)).sort((a, b) => (a.id === 'brainengine' ? -1 : b.id === 'brainengine' ? 1 : 0));
      const here = list.filter((e) => e.installed).length;
      const cards = list.map(engineCard).join(''); // 1.5.196: no Ollama card, no llama.cpp card where Brain Engine has a build
      return `<details class="engine-group" data-egroup="${id}" ${openGroups.has(id) ? 'open' : ''}><summary><strong>${esc(label)}</strong> <span class="muted">${here} of ${list.length} here</span></summary><p class="muted">${esc(hint)}</p>${cards}</details>`;
    }).join('');
    return `${engineGearHtml()}
      ${labEngineHtml()}
      <div><strong>Engine downloads</strong> ${tip('The programs that run the models, from their official GitHub pages (Brain Engine from Bob\'s own), matched to your GPU. Update keeps the previous build, so Go back needs no download. A rebuilt engine with the same name still shows as an update (by checksum).', 'Engine downloads')}
        <div class="row"><button type="button" data-checkall>Check all for updates</button></div>
        ${sswitch('engineNotes', settings.engineNotes === true, 'Engine update notes', `After an engine update, Bob adds a line or two in the chat on what changed.${settings.engineNotes && settings.engineNote ? ` The engine you have now: ${esc(settings.engineNote)}` : ''}`)}
        ${sswitch('useOllama', settings.useOllama === true, 'Use Ollama too', 'Off: Bob uses only his own parts, and never asks Ollama anything. On: Bob also lists the brains Ollama has, gets some through it, and can hear you through it (Get models, Hearing you). Ollama is a separate program you install yourself.')}
        ${sswitch('engineAuto', settings.engineUpdates?.auto !== false, 'Auto-update engines', 'At start and about once a day, updates the plain llama.cpp that stands in for Brain Engine, while no brain is loaded on it. Brain Engine updates with Bob. Other engines wait for Check for updates.')}
        ${groups}</div>
      ${qwenHtml()}
      <details class="more"><summary>More</summary>${speedHtml()}</details>`;
  }
  // 1.5.148: how Qwen3.6 brains (and Bob's own brains made from them) pick their words. Qwen's settings by default,
  // one set per mode; the person can switch on their own numbers. Every field has a visible label for screen readers.
  const QWEN_FIELDS = [['temperature', 'Temperature', 0, 2, 0.05], ['top_p', 'Top P', 0, 1, 0.05], ['top_k', 'Top K', 0, 200, 1], ['min_p', 'Min P', 0, 1, 0.01], ['presence_penalty', 'Presence penalty', 0, 2, 0.1], ['repeat_penalty', 'Repetition penalty', 1, 2, 0.05]];
  function qwenHtml() {
    const own = settings.qwenPresets || {};
    const qd = settings.qwenDefaults || {};
    const on = own.on === true;
    const rows = Object.entries(qd).map(([id, d]) => {
      const mine = { ...d, ...(own[id] || {}) };
      return `<fieldset class="qwen-preset" data-qpreset="${esc(id)}"><legend><strong>${esc(d.label)}</strong></legend>
        <div class="row">${QWEN_FIELDS.map(([k, label, lo, hi, step]) => `<label class="pick"><span>${label}</span><input type="number" inputmode="decimal" data-qfield="${k}" min="${lo}" max="${hi}" step="${step}" value="${esc(String(mine[k] ?? ''))}" aria-label="${esc(d.label)}: ${label}"></label>`).join('')}</div>
        <button type="button" data-qreset="${esc(id)}">Back to Qwen's</button></fieldset>`;
    }).join('');
    return `<div class="qwen-presets" data-qbox><strong>Qwen sampling</strong> <span class="tag">Qwen's settings unless you change them</span>
        ${tip('On the built-in engine, Qwen3.6 brains and Bob\'s brains made from them use Qwen\'s recommended sampling: one set for thinking, a cooler one for code, one for quick replies. Turn this on only to try your own numbers.', 'Qwen sampling')}
        ${sswitch('qwenPresetsOn', on, 'Custom sampling', 'Off: Qwen\'s defaults. On: the numbers below, from the next reply.')}
        ${rows}</div>`;
  }
  // 1.5.24: speed for this PC. Three switches (off unless turned on) and a before-and-after speed test.
  function tuneHtml() {
    const sw = (on, name) => `${on ? '✓' : '–'} ${name}`;
    return `<div class="tune"><strong>Speed for this replicant matrix</strong> <span class="tag">off unless you turn it on</span>
         ${tip('Try one switch at a time: run the speed test, turn the switch on, and run it again. The table keeps your last results so you can compare. Bob never changes Windows or driver settings; Check this replicant matrix (on the Everyday page) only suggests them.', 'Speed for this replicant matrix')}
        ${sswitch('readyWhileTyping', settings.readyWhileTyping === true, 'Warm up while typing', 'Bob reads his instructions as soon as you start typing, so replies start sooner.')}
        ${sswitch('gamesFirst', settings.gamesFirst === true, 'Games first', 'On CPU, Bob uses fewer cores at lower priority. Replies may be a little slower.')}
        ${sswitch('pictureFit', settings.pictureFit === true, 'Fit pictures to my GPU', 'Big cards keep the picture model in VRAM. With 8 GB or less, or integrated graphics, pictures are made at 768 px.')}
      </div>`;
  }
  // 1.5.98: the speed test and its table, at the bottom of Speed & memory.
  function speedTestHtml() {
    const rows = speedRuns.slice(-6).reverse().map((r) => `<tr><td>${esc(new Date(r.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td><td>${esc(r.model)}<br><span class="muted">${esc(r.where)}</span></td><td>${r.wake} s</td><td><strong>${r.first.firstWord} s</strong></td><td>${r.first.full} s</td><td>${r.next.firstWord} s</td><td class="muted">${sw(r.switches?.readyWhileTyping, 'Ready while typing')} · ${sw(r.switches?.gamesFirst, 'Games first')} · ${sw(r.switches?.pictureFit, 'Matched pictures')}</td></tr>`).join('');
    return `<div class="tune speed-test"><div class="row"><button type="button" data-speedtest>Test Bob's speed</button><span class="speed-out muted">Takes about a minute. Bob frees his brain and wakes it, as when you start typing.</span></div>
        ${rows ? `<div class="speed-table"><table><thead><tr><th>When</th><th>Brain</th><th>Load</th><th>First word</th><th>Full answer</th><th>Second reply</th><th>Switches</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      </div>`;
  }
  function pcCheckHtml(r) {
    const tip = (t) => `<article class="pc-tip"><header><strong>${t.level === 'optional' ? '' : '⚠ '}${esc(t.title)}</strong></header><p class="muted">${esc(t.why)}</p><ol>${t.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></article>`;
    const fixes = r.tips.filter((t) => t.level !== 'optional'), opts = r.tips.filter((t) => t.level === 'optional');
    return `<p><strong>${fixes.length ? `${fixes.length} thing${fixes.length === 1 ? '' : 's'} could make Bob faster` : 'Nothing slowing Bob down was found.'}</strong> <span class="muted">Bob only looked; he changed nothing.</span></p>
      ${fixes.map(tip).join('')}
      ${r.fine.length ? `<ul class="pc-fine">${r.fine.map((f) => `<li>✓ ${esc(f)}</li>`).join('')}</ul>` : ''}
      ${opts.map(tip).join('')}`;
  }
  return {
    speedHtml: (...a) => { fresh(); return speedHtml(...a); },
    turboRowsHtml: (...a) => { fresh(); return turboRowsHtml(...a); },
    speedMemoryHtml: (...a) => { fresh(); return speedMemoryHtml(...a); },
    engineExtrasHtml: (...a) => { fresh(); return engineExtrasHtml(...a); },
    speedLogHtml: (...a) => { fresh(); return speedLogHtml(...a); },
    openGroups,
    ENGINE_NAMES,
    ENGINE_GROUPS,
    engineGearHtml: (...a) => { fresh(); return engineGearHtml(...a); },
    labEngineHtml: (...a) => { fresh(); return labEngineHtml(...a); },
    newName: (...a) => { fresh(); return newName(...a); },
    verName: (...a) => { fresh(); return verName(...a); },
    prevName: (...a) => { fresh(); return prevName(...a); },
    engineCard: (...a) => { fresh(); return engineCard(...a); },
    enginesHtml: (...a) => { fresh(); return enginesHtml(...a); },
    QWEN_FIELDS,
    qwenHtml: (...a) => { fresh(); return qwenHtml(...a); },
    tuneHtml: (...a) => { fresh(); return tuneHtml(...a); },
    speedTestHtml: (...a) => { fresh(); return speedTestHtml(...a); },
    pcCheckHtml: (...a) => { fresh(); return pcCheckHtml(...a); }
  };
}
