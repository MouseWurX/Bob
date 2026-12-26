// Bob for Android: the phone screen. Talks to Android through window.BobPhone (Bridge.kt).
// Decisions live in logic.js (tested); this file draws and wires things up.
// 🔒 It starts once lock.js says the phone is open (straight away while the passcode lock is off).
(globalThis.BobLock ? globalThis.BobLock.ready() : Promise.resolve()).then(() => {
  const L = globalThis.BobLogic;
  const S = globalThis.BobShared;
  const T = globalThis.BobPhoneTools; // 🧰 the phone brain's tools (phone-tools.js)
  const H = globalThis.BobPhoneHands; // 🖐 its hands in other apps (phone-hands.js)
  // Which hands this phone has: Android's accessibility service, the iPhone's Shortcuts, or none (a phone browser).
  const handsKind = () => (globalThis.BobPhone?.ios ? 'ios' : globalThis.BobPhone && !globalThis.BobPhone.web ? 'android' : '');
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null) e.append(k);
    return e;
  };

  // ---------- Storage (this phone only) ----------
  const store = {
    // 🔒 Through lock.js: chats and memory come back unscrambled once the passcode was typed.
    get(k, d) { try { const v = globalThis.BobLock ? globalThis.BobLock.get(k) : localStorage.getItem(`bob.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { if (globalThis.BobLock) globalThis.BobLock.set(k, JSON.stringify(v)); else localStorage.setItem(`bob.${k}`, JSON.stringify(v)); } catch { /* full or blocked: carry on in memory */ } }
  };
  const RENT_DEFAULTS = { on: false, service: 'gemini', model: 'gemini-4-neon', inPerM: 0, outPerM: 0 }; // 🏗 settings.phoneRent, off
  const DEFAULTS = { mode: 'auto', phoneOn: false, phoneTools: false, phoneOnline: false, phoneHands: false, phoneShortcuts: '', voiceLog: false, voiceNames: null, voiceFormulas: '', voiceInputs: null, voiceFile: '', voiceStage: 0, voiceKeepListening: false, phoneModel: 'gemma4-e2b', freeWhenIdle: true, idleMinutes: 5, readAloud: false, mathView: false, userName: '', theme: 'moondust', effort: 'low', resume: false, redo: true, fade: { on: false, minutes: 60, mode: 'hide' }, promptMenu: false, textSize: 100, readableFont: false, deskLayout: false, naughtyList: false,
    // Voice, phone and Bob-Net (items 133 to 142, 2026-11-11): every one off to start with.
    talkOver: false, wakeOn: false, netVoices: false, shareOn: false, widgetReminder: false, lowData: 'off', hfAgain: true, hfShort: false, readerSpeed: 1 };
  const settings = { ...DEFAULTS, ...store.get('settings', {}) };
  // Bob's Inn was the starting theme until Moondust took over on every system. Settings are saved whole, so a phone
  // that never chose a theme has 'inn' saved too: it moves to Moondust once. A theme picked in Settings stays.
  if (settings.theme === 'inn' && !settings.themePicked) settings.theme = 'moondust';
  const saveSettings = () => store.set('settings', settings);
  let bobs = store.get('bobs', []); // [{ name, address, base }]
  let chats = store.get('chats', []); // [{ id, title, at, msgs: [{ who, text, by, media }] }]
  let memory = store.get('memory', '');
  const saveChats = () => { chats = chats.slice(0, 200); store.set('chats', chats); };

  // ---------- The bridge to Android ----------
  const waiting = new Map();
  let seq = 0;
  // The last things that went wrong on the phone (for Save a help bundle). Words only, never a passcode.
  let errors = store.get('errors', []); // [{ at, where, text }]
  function logError(where, text) {
    errors.push({ at: new Date().toISOString(), where, text: String(text || '').slice(0, 300) });
    errors = errors.slice(-50); store.set('errors', errors);
  }
  window.addEventListener('error', (e) => logError('page', e.message));
  window.addEventListener('unhandledrejection', (e) => logError('page', e.reason?.message || e.reason));
  const phone = (op, args = {}) => new Promise((resolve, reject) => {
    if (!globalThis.BobPhone) return reject(new Error('no phone bridge'));
    const id = `c${++seq}`;
    waiting.set(id, { resolve, reject });
    globalThis.BobPhone.call(JSON.stringify({ id, op, ...args }));
  });

  // Live state of each networked Bob, by base address.
  const live = {}; // base -> { up, signedIn, can, name, version }
  let phoneStatus = { files: {}, loaded: null, busy: false };
  // 🏗 A rented brain on the phone itself (off until set up): what the phone's locked store says (keys saved: yes or
  // no only, the month limit, spent this month). The key itself never comes back to this page.
  let rentStatus = { keys: {}, cap: 0, spent: 0, prices: {}, services: [] };
  const rentSet = () => ({ ...RENT_DEFAULTS, ...(settings.phoneRent || {}) });
  const rentOn = () => { const r = rentSet(); return r.on === true && Boolean(rentStatus.keys?.[r.service]) && rentStatus.cap > 0; };
  const rentWhy = () => { const r = rentSet(); return !rentStatus.keys?.[r.service] ? 'no key saved for it yet' : !(rentStatus.cap > 0) ? 'its month limit is still 0' : ''; };
  const usd = (n) => (n > 0 && n < 0.01 ? 'under 1 cent' : `$${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2)}`);
  // The phone brain or the rented brain: the same arguments, the same events back.
  const brainCall = (a) => a.rent ? phone('rent.chat', { ...a.rent, system: a.system, history: a.history, text: a.text, note: a.note, maxTokens: a.maxTokens, tools: a.tools, after: a.after || [] })
    : phone('brain.chat', { file: a.file, system: a.system, history: a.history, text: a.text, note: a.note, maxTokens: a.maxTokens, tools: a.tools, after: a.after || [] });
  let current = null; // the reply being written: { chatId, kind: 'net'|'phone', base, turnId, node, text, msg }
  const queue = []; // messages waiting their turn: { chatId, text, to }

  globalThis.bob = {
    fromPhone(raw) {
      const m = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (m.id && waiting.has(m.id)) {
        const w = waiting.get(m.id); waiting.delete(m.id);
        return m.ok ? w.resolve(m.result) : w.reject(new Error(m.error || 'failed'));
      }
      if (m.event === 'net') onNetEvent(m.base, m.data);
      else if (m.event === 'net-state') { const st = (live[m.base] ||= {}); const was = st.up; st.up = m.up; if (m.up && !was) refreshBob(m.base, { listen: false }); drawWho(); }
      else if (m.event === 'brain') onBrainEvent(m);
      else if (m.event === 'pair') onPair(m.data);
      else if (m.event === 'app') { appVisible = m.visible === true; if (m.visible) refreshAll(); syncEars(); }
      else if (m.event === 'said') onSaid(m);
      else if (m.event === 'ears') onEars(m);
      else if (m.event === 'share') takeShare();
      else if (m.event === 'display') { display = { desktop: m.desktop === true, why: m.why || '' }; applyDesk(); }
      else if (m.event === 'hands' && m.type === 'stop') { if (current?.kind === 'phone') stopReply(); toast('You stopped Bob\'s hands.'); }
      else if (m.event === 'widget') takeWidget();
    },
    back() {
      const open = [...document.querySelectorAll('.panel')].find((p) => !p.classList.contains('hidden'));
      if (!open) return false;
      open.classList.add('hidden');
      panelClosed(open.id);
      return true;
    }
  };

  // ---------- Chats ----------
  let chat = chats[0] && Date.now() - chats[0].at < 6 * 3600e3 ? chats[0] : null; // carry on today's chat
  // 🎭 Assistant presets: made on your other Bob (Settings, Bob himself) and picked here per chat. `pending` holds a
  // pick made before the chat's first message, which is when the chat gets its id; it goes to that Bob just before it.
  const presets = { key: null, on: false, list: [], picked: '', pending: null };
  function newChat() { chat = null; presets.pending = null; drawChat(); }
  function ensureChat(firstText) {
    if (!chat) { chat = { id: Math.random().toString(36).slice(2, 10), title: L.chatTitle(firstText), at: Date.now(), msgs: [] }; chats.unshift(chat); }
    chat.at = Date.now();
    return chat;
  }
  const bobName = (base) => bobs.find((b) => b.base === base)?.name || 'Bob on your network';

  // ⌛ Fade old messages and 🧹 Clear chat (logic.js fadeTurns). Hide: faded turns only leave the screen. Delete: they go
  // from the phone for good. Clear chat empties the screen, or deletes the whole chat when "Delete it for good" is ticked.
  let showFaded = false;
  function fadeSweep() { // delete mode: turns past their time go from every chat on the phone
    const f = settings.fade || {};
    if (!f.on || f.mode !== 'delete') return false;
    let changed = false;
    for (const c of chats) { if (chatBusy(c)) continue; const { keep, gone } = L.fadeTurns(c.msgs, { fade: f }); if (gone.length) { c.msgs = keep; changed = true; } }
    if (changed) saveChats();
    return changed;
  }
  function fadeLine(faded) {
    const f = settings.fade || {};
    if (!f.on && !faded && !showFaded) return null;
    const what = showFaded ? 'Showing faded messages too' : faded ? `${faded} older message${faded === 1 ? '' : 's'} faded into memory` : 'Nothing has faded yet';
    return el('div', { class: 'fade-line', role: 'status' },
      el('span', { text: `⌛ ${what}${f.on ? ` · after ${L.fadeWords(f.minutes)}` : ''}` }),
      faded || showFaded ? el('button', { class: 'plain', text: showFaded ? 'Hide them again' : 'Show them', onclick: () => { showFaded = !showFaded; drawChat(); } }) : null,
      chat?.msgs.length ? el('button', { text: '🧹 Clear chat', onclick: () => askClear() }) : null);
  }
  function askClear() {
    const c = chat;
    if (!c || chatBusy(c)) return;
    const tick = el('input', { type: 'checkbox' });
    const box = el('div', { class: 'fade-ask', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Clear this chat?' },
      el('h3', { text: 'Clear this chat?' }),
      el('p', { text: 'Every message leaves the chat on this phone. It\'s still kept here until you delete it.' }),
      el('label', { class: 'fade-tick' }, tick, el('span', { text: 'Delete it for good' }, el('small', { text: 'Gone from this phone. Can\'t be undone.' }))),
      el('div', { class: 'fade-row' },
        el('button', { text: 'Keep it', onclick: () => wrap.remove() }),
        el('button', { class: 'danger', text: 'Clear chat', onclick: () => {
          wrap.remove();
          if (tick.checked) { chats = chats.filter((x) => x !== c); saveChats(); chat = null; }
          else { c.clearedAt = Date.now(); saveChats(); }
          showFaded = false; drawChat();
        } })));
    const wrap = el('div', { class: 'fade-wrap', onclick: (e) => { if (e.target === wrap) wrap.remove(); } }, box);
    document.body.append(wrap);
    box.querySelector('button').focus();
  }
  setInterval(() => { // every 30 seconds: anything past its time fades now
    if (!(settings.fade || {}).on || showFaded) return;
    const swept = fadeSweep();
    if (chat && !chatBusy(chat) && (swept || L.fadeTurns(chat.msgs, { fade: settings.fade, clearedAt: chat.clearedAt }).gone.length > ($('chat').dataset.faded | 0))) drawChat();
  }, 30000);

  function drawChat() {
    const box = $('chat');
    box.textContent = '';
    fadeSweep();
    const { keep, gone } = showFaded ? { keep: chat?.msgs || [], gone: [] } : L.fadeTurns(chat?.msgs || [], { fade: settings.fade || {}, clearedAt: chat?.clearedAt || 0 });
    box.dataset.faded = String(gone.length);
    const line = chat ? fadeLine(gone.length) : null;
    if (line) box.append(line);
    if (!keep.length) box.append(greeting());
    for (const m of keep) box.append(drawMsg(m));
    box.scrollTop = box.scrollHeight;
    drawRedo();
  }

  function greeting() {
    const who = settings.userName ? `, ${settings.userName}` : '';
    const a = answerer();
    let line;
    if (a.kind === 'net') line = `Hi${who}. I'm patched through to "${a.bob.name}", so I've got the whole workshop: pictures, music, Hands, the big brains.`;
    else if (a.kind === 'phone') line = `Hi${who}. Pocket edition today: the phone brain is on. Chat, memory, thinking things through. Big jobs need a Bob on your network.`;
    else if (!bobs.length && !settings.phoneOn) line = `Hi${who}. I'm not wired to anything yet. Add your other replicant matrix's Bob under Bob-Net, or switch on the phone brain. Help (in the menu) walks you through both.`;
    else line = `Hi${who}. Nobody's home right now: ${nobodyWhy(a.why)}`;
    return el('div', { class: 'msg bob' }, el('div', { html: L.markdown(line) }));
  }

  function drawMsg(m) {
    if (m.who === 'you') {
      const node = el('div', { class: 'msg you' }, el('div', { class: 'words', text: m.text }));
      if (m.edited) node.append(foldNote('edited', 'You changed this message. Tap to see what it said first.', el('div', { class: 'words', text: `First said: ${m.was || ''}` })));
      if (m.versions?.length) node.append(foldNote(m.versions.length === 1 ? '1 earlier version' : `${m.versions.length} earlier versions`, 'What was here before Try again or Edit. Tap to see it.', versionsList(m.versions)));
      node.append(moreButton());
      node._m = m;
      return node;
    }
    if (m.who === 'note') return el('div', { class: `note${m.bad ? ' bad' : ''}`, text: m.text });
    const by = m.by === 'phone' ? '📱 Phone brain' : `🖥 ${bobName(m.by)}`;
    const node = el('div', { class: 'msg bob' }, el('div', { class: 'by', text: by }), el('div', { class: 'words', html: L.markdown(m.text) }));
    for (const x of m.media || []) node.append(mediaNode(x));
    if (m.edited) node.append(foldNote('edited', 'You changed Bob\'s words here. Tap to see what he said first.', el('div', { class: 'words', text: `First said: ${m.was || ''}` })));
    // Item 10: How I got here, the steps a Bob on your network took for this answer.
    if (m.steps?.length) node.append(foldNote(`How I got here (${m.steps.length} step${m.steps.length === 1 ? '' : 's'})`, 'Each step Bob took for this answer. Tap to see them.', el('ol', { class: 'versions-list' }, m.steps.map((x) => el('li', { text: `${x.ok ? '✓' : '✗'} ${x.what || x.tool} · ${(x.ms / 1000).toFixed(1)} s${x.brain ? ` · ${x.brain}` : ''}` })))));
    node.append(moreButton());
    node._m = m;
    return node;
  }

  // ---------- Try again and Edit (Settings, In the chat). On unless you turn it off. ----------
  // Try again under the latest answer, Edit under your latest message. What was there before is kept under your
  // message as an earlier version. A Bob on your network forgets it too (his "Show Try again and Edit" switch on);
  // with his switch off he gets the message as a new one.
  function foldNote(label, title, inner) {
    const box = el('div', { class: 'fold-note' });
    inner.hidden = true;
    const b = el('button', { class: 'plain mini', text: label, title, 'aria-expanded': 'false', onclick: () => { inner.hidden = !inner.hidden; b.setAttribute('aria-expanded', String(!inner.hidden)); } });
    box.append(b, inner);
    return box;
  }
  function versionsList(list) {
    return el('ol', { class: 'versions-list' }, list.slice().reverse().map((v) => el('li', {},
      el('div', { text: `You: ${v.text}` }),
      (v.said || []).map((x) => el('div', { text: `${x.role === 'user' ? 'You' : 'Bob'}: ${String(x.content || '').slice(0, 1500)}` })))));
  }
  const chatBusy = (c) => Boolean(current && current.chatId === c?.id) || queue.some((j) => j.chatId === c?.id);
  // Try again, Edit, Copy and Delete are in each message's ... menu (top right), built fresh each time it opens.
  // Try again: on the latest answer (or your latest message while it has none). Edit: your latest message (sent again),
  // or any of Bob's (his words change here, nothing is sent). Delete: yours goes with the answers to it; his goes alone.
  // While the chat is busy, an open menu shuts.
  function drawRedo() { if (!chat || chatBusy(chat)) closeMenu(); }
  const moreButton = () => el('button', { class: 'msg-more', text: '…', 'aria-label': 'Message menu: Try again, Edit, Copy, Delete', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => openMenu(e.currentTarget.parentElement, e.currentTarget) });
  let menuOpen = null;
  function closeMenu() { if (!menuOpen) return; menuOpen.box.remove(); menuOpen.btn.setAttribute('aria-expanded', 'false'); menuOpen = null; }
  function redoNode() {
    const nodes = [...$('chat').children].filter((n) => n._m);
    const you = [...nodes].reverse().find((n) => n._m.who === 'you');
    if (!you) return null;
    return [...nodes].reverse().find((n) => n._m.who === 'bob' && nodes.indexOf(n) > nodes.indexOf(you)) || you;
  }
  function openMenu(node, btn) {
    if (menuOpen?.node === node) return closeMenu();
    closeMenu();
    const m = node._m, you = m.who === 'you', busy = chatBusy(chat), on = settings.redo;
    const lastYou = chat && chat.msgs.map((x) => x.who).lastIndexOf('you') === chat.msgs.indexOf(m);
    const wait = (f) => () => { if (busy) return toast('Bob is still on this chat. Wait until he has finished, or tap Stop first.'); closeMenu(); f(); };
    const items = [];
    if (on && node === redoNode()) items.push(['Try again', wait(() => redo())]);
    if (on && !you && chat?.stuck && m.by && m.by !== 'phone' && node === redoNode()) items.push(['Try again, thinking harder', wait(() => redo(null, 'high'))]); // item 8: after a Bob on your network gave up
    if (on && (!you || lastYou)) items.push(['Edit', wait(() => (you ? editBox(node) : editBob(node)))]);
    items.push(['Copy', () => { closeMenu(); phone('copy', { text: m.text }).then(() => toast('Copied')); }]);
    if (on) items.push(['Delete', wait(() => askDelete(node))]);
    if (!you) items.push(['Read aloud', () => { closeMenu(); sayOut(plain(m.text), { by: m.by }); }]);
    // A phone-brain reply can be asked again of a Bob on the network.
    const up = liveBobs()[0];
    if (!you && m.by === 'phone' && up && m.q) items.push([`Ask ${up.name} instead`, () => { closeMenu(); send(m.q, { to: up.base }); }]);
    const box = el('div', { class: 'msg-menu', role: 'menu' }, items.map(([text, onclick]) => el('button', { role: 'menuitem', text, onclick })));
    node.append(box);
    btn.setAttribute('aria-expanded', 'true');
    menuOpen = { node, btn, box };
    box.scrollIntoView({ block: 'nearest' });
  }
  function askDelete(node) {
    const m = node._m, you = m.who === 'you';
    const box = el('div', { class: 'msg-menu', role: 'menu' },
      el('p', { class: 'msg-menu-ask', text: you ? 'Delete this message and Bob\'s answer to it?' : 'Delete this answer?' }),
      el('button', { role: 'menuitem', class: 'danger', text: 'Delete', onclick: () => { closeMenu(); deleteMsg(m); } }),
      el('button', { role: 'menuitem', text: 'Keep it', onclick: () => closeMenu() }));
    node.append(box);
    menuOpen = { node, btn: node.querySelector('.msg-more'), box };
  }
  function deleteMsg(m) {
    const c = chat;
    if (!c || chatBusy(c)) return;
    const at = c.msgs.indexOf(m);
    if (at < 0) return;
    let end = at + 1;
    if (m.who === 'you') while (end < c.msgs.length && c.msgs[end].who !== 'you') end++;
    c.msgs.splice(at, end - at);
    saveChats();
    drawChat();
  }
  // Change Bob's words here: nothing is sent; the phone brain reads the new words from now on.
  function editBob(node) {
    if (node.querySelector('.edit-box')) return;
    const m = node._m;
    const t = el('textarea', { rows: '4', 'aria-label': 'Bob\'s words' });
    t.value = m.text;
    const box = el('div', { class: 'edit-box' }, t, el('div', { class: 'row' },
      el('button', { class: 'main', text: 'Save', onclick: () => { const v = t.value.trim(); if (!v) return t.focus(); if (v !== String(m.text).trim()) { if (m.was == null) m.was = m.text; m.text = v; m.edited = Date.now(); saveChats(); } drawChat(); } }),
      el('button', { text: 'Cancel', onclick: () => box.remove() })));
    node.append(box);
    t.focus();
  }
  document.addEventListener('click', (e) => { if (menuOpen && e.target.isConnected && !menuOpen.node.contains(e.target)) closeMenu(); });
  function editBox(node) {
    if (node.querySelector('.edit-box')) return;
    const m = node._m, photo = /^📷 /.test(m.text);
    const was = photo ? m.text.slice(3) : m.text;
    const t = el('textarea', { rows: '3', 'aria-label': 'Your message' });
    t.value = was;
    const box = el('div', { class: 'edit-box' }, t, el('div', { class: 'row' },
      el('button', { class: 'main', text: 'Send again', onclick: () => { const v = t.value.trim(); if (!v) return t.focus(); box.remove(); if (v !== was.trim()) redo(photo ? `📷 ${v}` : v); } }),
      el('button', { text: 'Cancel', onclick: () => box.remove() })));
    node.append(box);
    t.focus();
  }
  // text: the new words (Edit), or none (Try again).
  function redo(text = null, effortNow = null) {
    const c = chat;
    c.stuck = false;
    if (!c || chatBusy(c)) return toast('Bob is still on this chat. Wait until he has finished, or tap Stop first.');
    const at = c.msgs.map((m) => m.who).lastIndexOf('you');
    if (at < 0) return;
    const you = c.msgs[at], tail = c.msgs.slice(at + 1);
    const by = [...tail].reverse().find((m) => m.who === 'bob')?.by || null;
    you.versions = [...(you.versions || []), { at: you.edited || Date.now(), text: you.text, said: tail.filter((m) => m.who === 'bob' || m.who === 'you').map((m) => ({ role: m.who === 'you' ? 'user' : 'assistant', content: String(m.text || '').slice(0, 6000) })) }].slice(-5);
    c.msgs.splice(at + 1);
    if (text != null) { if (you.was == null) you.was = you.text; you.text = text; you.edited = Date.now(); }
    saveChats();
    drawChat();
    const words = you.text.replace(/^📷 /, '');
    // The same answerer as last time when it's still there (so it can take its answer back); otherwise whoever answers now.
    let to = by === 'phone' ? (phoneReady() ? 'phone' : null) : by && liveBobs().some((b) => b.base === by) ? by : null;
    if (!to) { const a = answerer(jobOf(words)); if (a.kind === 'none') return note(nobodyWhy(a.why), true); to = a.kind === 'net' ? a.bob.base : 'phone'; }
    queue.push({ chatId: c.id, text: words, to, ...(effortNow ? { effort: effortNow } : {}), ...(to === by && to !== 'phone' ? { redo: text != null ? 'edit' : 'again' } : {}) });
    pump();
  }


  // Save to this phone: keep something Bob made on the phone (Pictures, Movies, Music or Download, in a Bob folder),
  // as it is or as another file type. Another type is made by the Bob that made it (a copy stays there too).
  const SAVE_AS = { image: ['png', 'jpg', 'webp', 'gif'], video: ['mp4', 'webm', 'gif'], audio: ['wav', 'mp3', 'ogg', 'flac'], diagram: ['png', 'svg', 'pdf'] };
  const SAVE_NOTE = { png: 'sharp, no quality lost', jpg: 'small, for photos', webp: 'small, for the web', gif: 'plays anywhere, low colour', mp4: 'plays anywhere', webm: 'small, for the web', wav: 'full quality, large', mp3: 'small, plays anywhere', ogg: 'small, open format', flac: 'full quality, smaller than WAV', svg: 'scales to any size', pdf: 'for printing and sharing' };
  const MIME = { png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' };
  const fileOf = (x) => decodeURIComponent(String(x.url || '').split('/').pop() || '');
  function saveRow(x, figure = null) {
    if (!SAVE_AS[x.kind] || !x.base) return null;
    const name = fileOf(x), have = x.kind === 'diagram' ? '' : name.split('.').pop().toLowerCase().replace('jpeg', 'jpg');
    const b = () => bobs.find((y) => y.base === x.base);
    const row = el('div', { class: 'save-as small' }, el('span', { class: 'dim', text: 'Save to this phone as ' }));
    for (const f of SAVE_AS[x.kind]) {
      const label = (f === 'webp' ? 'WebP' : f.toUpperCase()) + (f === have ? ' (original)' : '');
      // Long-press shows what the type is good for (no hover on a phone).
      const btn = el('button', { text: label, 'aria-label': `Save to this phone as ${label}: ${SAVE_NOTE[f]}`, oncontextmenu: (e) => { e.preventDefault(); toast(`${label}: ${SAVE_NOTE[f]}`); }, onclick: async () => {
        btn.disabled = true;
        try {
          let where;
          if (x.kind === 'diagram') {
            // Drawn here on the phone, so it's saved straight from here.
            const svg = figure?.querySelector('svg');
            if (!svg) throw new Error('not drawn');
            const file = BobDiagram.svgFile(svg);
            const data = f === 'svg' ? btoa(unescape(encodeURIComponent(file))) : f === 'png' ? await BobDiagram.pngData(file) : await BobDiagram.pdfData(file);
            const fname = `${name.replace(/\.[^.]+$/, '') || 'diagram'}.${f}`, mime = MIME[f], b64 = String(data).replace(/^data:[^,]*,/, '');
            where = await phone('media.saveData', { name: fname, mime, data: b64 });
          } else {
            let url = x.url, file = name;
            if (f !== have) {
              // The other Bob makes the new type (he has the tools for it), then the phone fetches it.
              const r = await phone('net.post', { address: b().address, path: '/api/save-as', body: JSON.stringify({ name, format: f }) });
              let out = {}; try { out = JSON.parse(r.body); } catch { /* not JSON */ }
              if (!out.ok) {
                btn.disabled = false;
                if (out.need === 'ffmpeg' && out.offer) return setupCard(x.base, out.offer);
                return toast(out.why || "That didn't save.");
              }
              url = out.url || x.url.replace(/[^/]*$/, encodeURIComponent(out.name)); file = out.name;
            }
            where = await phone('media.save', { address: b().address, path: url, name: file });
          }
          btn.replaceWith(el('span', { text: ` ✓ ${label} ` }));
          toast(`Saved on this phone: ${where}`);
        } catch (e) { btn.disabled = false; logError('save', e.message); toast(`Couldn't save it on this phone: ${e.message}`); }
      } });
      row.append(btn);
    }
    return row;
  }

  // 1.5.95: a diagram, drawn here on the phone from its text (Mermaid is in the app, nothing goes online).
  function diagramNode(x) {
    const fig = el('div', { class: 'diagram' }, x.title ? el('strong', { text: x.title }) : null, el('div', { class: 'small dim', text: 'Drawing the diagram…' }));
    const box = el('div', {}, fig);
    // 1.5.133 lost-flowchart fix: say which Bob has it, and never lose it. A chart the phone can't draw shows its text
    // (with Save to this phone), and one that can't be fetched names the Bob that keeps it.
    const who = bobName(x.base);
    let text = null;
    phone('net.media', { address: x.base.replace('http://', ''), path: x.url }).then(async (data) => {
      if (!data) throw new Error('none');
      const bytes = atob(String(data).split(',')[1] || '');
      text = decodeURIComponent(escape(bytes));
      const svg = await BobDiagram.draw('vendor/', text);
      fig.lastChild.replaceWith(el('div', { class: 'diagram-art', html: svg }));
      const row = saveRow(x, fig);
      if (row) box.append(row);
    }).catch(() => {
      if (text == null) { fig.lastChild.textContent = `Couldn't get this diagram from ${who}. It's kept there, in Made by Bob.`; return; }
      fig.lastChild.replaceWith(el('p', { class: 'small dim', text: `Couldn't draw this one on the phone: the diagram has a mistake in it. Here is what ${who} wrote, so nothing is lost. Ask him to fix it and draw it again.` }), el('pre', { class: 'diagram-text', text }));
      const row = saveRow(x);
      if (row) box.append(row);
    });
    return box;
  }

  // A 3D model Bob made on the computer (STL, OBJ, GLB): fetched once, then turned and zoomed here (model-core.js).
  function modelNode(x) {
    const box = el('div', { class: 'model-box' }, el('div', { class: 'small dim', text: 'Getting the 3D model…' }));
    phone('net.media', { address: x.base.replace('http://', ''), path: x.url }).then(async (data) => {
      if (!data) { box.textContent = 'Too big to show on the phone. It is on your other replicant matrix, in Made by Bob.'; return; }
      try { await globalThis.BobModel.showModel(box, { url: data, name: x.name || 'model.stl', still: matchMedia('(prefers-reduced-motion: reduce)').matches }); }
      catch (e) { box.textContent = `${e.message || "Couldn't show that model."} It is on your other replicant matrix, in Made by Bob.`; }
    }).catch(() => { box.textContent = "Couldn't fetch it from your other replicant matrix."; });
    return box;
  }

  function mediaNode(x, { tapped = false } = {}) {
    if (x.kind === 'doc') return docNode(x); // 🧰 a file in Bob's documents on this phone (nothing to download)
    // Low-data mode: pictures, clips and songs wait for a tap instead of coming down by themselves.
    if (!tapped && lowNow()) {
      const what = { image: 'picture', video: 'clip', audio: 'song', diagram: 'diagram', model: '3D model' }[x.kind] || 'file';
      const b = el('button', { class: 'low-data-tap', text: `Low-data mode: tap to load the ${what}` });
      b.addEventListener('click', () => b.replaceWith(mediaNode(x, { tapped: true })));
      return b;
    }
    if (x.kind === 'diagram') return diagramNode(x);
    if (x.kind === 'model') return modelNode(x);
    const holder = el('div', { class: 'small dim', text: x.kind === 'audio' ? 'Getting the song…' : 'Getting it from your other replicant matrix…' });
    phone('net.media', { address: x.base.replace('http://', ''), path: x.url }).then((data) => {
      if (!data) { holder.textContent = 'Too big to show on the phone. It is on your other replicant matrix.'; return; }
      const row = saveRow(x);
      holder.replaceWith(row ? el('div', {}, mediaEl(x.kind, data), row) : mediaEl(x.kind, data));
    }).catch(() => { holder.textContent = "Couldn't fetch it from your other replicant matrix."; });
    return holder;
  }
  function mediaEl(kind, src) {
    if (kind === 'video') return el('video', { src, controls: true, playsinline: true });
    if (kind === 'audio') return el('audio', { src, controls: true });
    return el('img', { src, alt: 'Picture Bob made' });
  }

  const plain = (t) => String(t).replace(/```[\s\S]*?```/g, ' (code) ').replace(/[*_`#>]/g, '').slice(0, 4000);

  function addMsg(m) {
    const c = chat;
    m.at ||= Date.now(); // Fade old messages goes by this
    c.msgs.push(m);
    saveChats();
    if (c === chat) { const box = $('chat'); if (box.firstChild && !chat.msgs[1] && m.who === 'you') box.textContent = ''; box.append(drawMsg(m)); box.scrollTop = box.scrollHeight; }
    return m;
  }
  function note(text, bad = false) { if (!chat) return toast(text); addMsg({ who: 'note', text, bad }); }

  let toastTimer;
  function toast(text) { $('status-text').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(drawStatus, 2500); }

  // ---------- Who answers ----------
  const liveBobs = () => bobs.filter((b) => live[b.base]?.up && live[b.base]?.signedIn).map((b) => ({ ...b, ...live[b.base] }));
  // A big job for a bigger Bob, unless the phone brain's tools can do it (Word and Excel files).
  const jobOf = (text) => L.bigJob(text, { phoneTools: settings.phoneOn && settings.phoneTools && Boolean(T) });
  const phoneModel = () => S.models.find((m) => m.id === settings.phoneModel) || S.models[0];
  const phoneReady = () => Boolean(phoneStatus.files?.[phoneModel().file.name]);

  function answerer(job = null) {
    return L.pickAnswerer({
      mode: settings.mode, phoneOn: settings.phoneOn || rentOn(), phoneReady: phoneReady() || rentOn(), job,
      bobs: bobs.map((b) => ({ ...b, ...(live[b.base] || {}) }))
    });
  }

  function nobodyWhy(why) {
    return {
      'phone-off': 'the phone brain is off and Settings says to stay on the phone. Switch it on under Phone brain.',
      'phone-missing': "the phone brain isn't downloaded yet. It's under Phone brain in the menu.",
      'net-down': "I can't reach any Bob on your network. Is your other replicant matrix on, and is Tailscale connected on both?",
      'no-bobs': 'no Bob on your network is added yet. Add one under Bob-Net.',
      nobody: "I can't reach a Bob on your network and the phone brain is off."
    }[why] || "I can't answer right now.";
  }

  function drawWho() {
    const a = answerer();
    $('who-dot').className = `dot ${a.kind}`;
    $('who-text').textContent = a.kind === 'net' ? a.bob.name : a.kind === 'phone' ? (rentOn() ? `🏗 ${rentSet().model}` : 'Phone brain') : 'No Bob reachable';
    // The greeting says who answers too: redraw it when that changes, so the two never disagree.
    if ((!chat || !chat.msgs.length) && drawWho.last !== a.kind + (a.bob?.base || '')) drawChat();
    drawWho.last = a.kind + (a.bob?.base || '');
    $('effort').classList.toggle('hidden', a.kind !== 'net');
    $('effort').textContent = `Effort: ${settings.effort[0].toUpperCase()}${settings.effort.slice(1)}`;
    loadPresets(); drawPreset();
    drawStatus();
  }

  function drawStatus() {
    let t = '';
    if (current?.kind === 'phone') t = current.state || 'Thinking on the phone…';
    else if (current?.kind === 'net') t = `${bobName(current.base)} is on it…`;
    else if (phoneStatus.loaded) t = `Phone brain ready · ${(phoneStatus.ramFreeMB / 1024).toFixed(1)} GB free`;
    if (queue.length) t += `${t ? ' · ' : ''}${queue.length} waiting`;
    $('status-text').textContent = t;
    $('send').textContent = current ? '■' : '➤';
    $('send').setAttribute('aria-label', current ? 'Stop' : 'Send');
    drawRedo(); // Try again and Edit hide while this chat is busy
    drawToBottom();
  }

  // Scrolled up to read: a round button at the bottom middle goes back to the newest message, with three dots that
  // breathe slowly while Bob is still answering in this chat.
  function drawToBottom() {
    const box = $('chat'), b = $('to-bottom');
    if (!box || !b) return;
    const away = box.scrollHeight - box.scrollTop - box.clientHeight > 120;
    b.classList.toggle('hidden', !away);
    const working = away && Boolean(current && chat && current.chatId === chat.id);
    b.classList.toggle('working', working);
    b.setAttribute('aria-label', working ? 'Bob is still answering. Go to the newest message' : 'Go to the newest message');
  }

  // ---------- Sending ----------
  function send(text, { to = null } = {}) {
    text = String(text || '').trim();
    if (!text) return;
    ensureChat(text);
    // A photo only goes to a Bob on your other replicant matrix: the phone brain can't see pictures.
    if (photo && !to) {
      const job = L.bigJob(text) || { id: 'pictures', what: 'work on a photo' };
      const a = answerer(job);
      const bob = a.kind === 'net' ? a.bob : a.offer || null;
      if (!bob) { toast("Photos go to a Bob on your other replicant matrix, and none is reachable right now. The photo is still attached."); return false; }
      addMsg({ who: 'you', text: `📷 ${text}` });
      const withPhoto = () => { queue.push({ chatId: chat.id, text, to: bob.base, photo: true }); dropPhoto(false); pump(); };
      if (a.kind === 'net') withPhoto();
      else {
        const card = el('div', { class: 'card' },
          el('div', { class: 'q', text: `The phone brain can't see pictures. Send this and the photo to "${bob.name}"?` }),
          el('div', { class: 'row' },
            el('button', { class: 'main', text: `Send to ${bob.name}`, onclick: () => { card.remove(); withPhoto(); } }),
            el('button', { text: 'Not now', onclick: () => card.remove() })));
        $('chat').append(card);
        card.scrollIntoView({ block: 'end' });
      }
      return true;
    }
    // Carry on on another Bob: a chat carried over to one of your Bobs stays with him while he's reachable.
    if (!to && chat.bob && liveBobs().some((b) => b.base === chat.bob)) to = chat.bob;
    if (!to) {
      const job = jobOf(text);
      const a = answerer(job);
      if (a.kind === 'none') { addMsg({ who: 'you', text }); note(nobodyWhy(a.why), true); return; }
      if (a.kind === 'phone' && a.offer) { addMsg({ who: 'you', text }); return offerCard(text, job, a.offer); }
      to = a.kind === 'net' ? a.bob.base : 'phone';
    }
    addMsg({ who: 'you', text });
    chat.stuck = false;
    queue.push({ chatId: chat.id, text, to });
    pump();
  }

  // "That's a job for a bigger Bob." Nothing is sent without this tap.
  function offerCard(text, job, bob) {
    const card = el('div', { class: 'card' },
      el('div', { class: 'q', text: `That needs a bigger Bob: I can't ${job.what} on the phone. Send it to "${bob.name}"?` }),
      el('div', { class: 'row' },
        el('button', { class: 'main', text: `Send to ${bob.name}`, onclick: () => { card.remove(); queue.push({ chatId: chat.id, text, to: bob.base }); pump(); } }),
        el('button', { text: 'Keep it here', onclick: () => { card.remove(); queue.push({ chatId: chat.id, text, to: 'phone' }); pump(); } })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  function pump() {
    drawStatus();
    if (current || !queue.length) return;
    const job = queue.shift();
    const c = chats.find((x) => x.id === job.chatId);
    if (!c) return pump();
    if (job.to === 'phone') return askPhone(c, job.text);
    return askNet(c, job.text, job.to, job.photo, job.redo, job.effort);
  }

  function finish() {
    if (current?.loop?.hands && handsKind() === 'android') phone('hands.end', { done: !current.stopAsked }).catch(() => {});
    if (current?.msg) {
      current.msg.text = current.text || (current.media?.length ? '' : '…');
      if (current.media?.length) current.msg.media = current.media;
      saveChats();
      if (current.node) current.node.replaceWith(drawMsg(current.msg));
      const spoken = hf.open && settings.hfShort ? L.shortSay(plain(current.text || '')).say : plain(current.text || ''); // Short answers out loud (off unless on)
      if (current.text && (hf.open || settings.readAloud)) sayOut(spoken, { by: current.msg.by, sid: hf.open ? 'hf' : 'bob' });
      if (hf.open) { hf.last = { text: spoken, by: current.msg.by }; hfDraw(current.text ? 'Bob is talking…' : 'Tap Talk'); }
    }
    current = null;
    store.set('pending', null);
    pump();
    drawRedo();
  }

  function startReply(c, kind, by, q) {
    const msg = { who: 'bob', text: '', by, q, at: Date.now() };
    c.msgs.push(msg);
    const node = drawMsg(msg);
    node.querySelector('.words').classList.add('typing');
    if (c === chat) { $('chat').append(node); node.scrollIntoView({ block: 'end' }); }
    return { chatId: c.id, kind, msg, node, text: '', media: [] };
  }
  function grow(text) {
    if (!current) return;
    current.text += text;
    const w = current.node.querySelector('.words');
    w.innerHTML = L.markdown(current.text);
    const box = $('chat');
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 200) box.scrollTop = box.scrollHeight;
  }

  // ---------- The phone brain ----------
  function askPhone(c, text) {
    const model = phoneModel();
    const r = rentOn() ? rentSet() : null; // 🏗 the rented brain answers in the phone brain's place while it's on
    if (!r && !phoneReady()) { note(nobodyWhy('phone-missing'), true); return pump(); }
    current = startReply(c, 'phone', 'phone', text);
    store.set('pending', { chatId: c.id, text });
    // The chat so far goes along each time; the phone brain only re-reads what changed since its last reply.
    // Bob's instructions stay the same from reply to reply; the time travels with your message instead.
    const history = c.msgs.slice(0, -2).filter((m) => m.who === 'you' || (m.who === 'bob' && m.text)).slice(-24)
      .map((m) => ({ role: m.who === 'you' ? 'user' : 'assistant', content: String(m.text).slice(0, 4000) }));
    const toolsOn = Boolean(settings.phoneTools && T);
    const hands = toolsOn && settings.phoneHands && H ? handsKind() : '';
    const handTools = hands ? H.schemas({ platform: hands, shortcuts: settings.phoneShortcuts }) : [];
    const system = L.phoneSystem({ persona: S.persona, user: settings.userName, cat: S.cat, memory, bigBob: bobs[0]?.name || '', tools: toolsOn, online: toolsOn && settings.phoneOnline, hands: handTools.length ? hands : '' });
    const now = `Current date and time for ${(settings.userName || '').trim() || 'the user'}: ${new Date().toLocaleString()}.`;
    const job = current;
    pcRecall(text, c.id).then((recalled) => {
      const note = recalled ? `${now}\n\n${recalled}` : now;
      // 🧰 Tools on: the brain can answer with tool calls; each round's calls and results go back with the next round.
      const tools = toolsOn ? [...T.schemas({ online: settings.phoneOnline }), ...handTools] : [];
      const rent = r ? { service: r.service, model: r.model, inPerM: Number(r.inPerM) || 0, outPerM: Number(r.outPerM) || 0 } : null;
      const ask = { file: model.file.name, system, history, text, note, maxTokens: r ? 4096 : model.maxTokens || 768, tools, ...(rent ? { rent } : {}) };
      if (toolsOn) job.loop = { ask, after: [], seen: new Map(), web: false };
      return brainCall(ask);
    }).catch((e) => { grow(`*(The phone brain couldn't start: ${e.message})*`); finish(); });
    drawStatus();
  }

  // "Relevant memories only" on the PC: when the first Bob on your network is reachable, he hands over the memory
  // lines that fit this message (nothing while that setting is off). Two seconds at most; no PC, no extra memory.
  function pcRecall(text, chatId) {
    const b = bobs.find((x) => live[x.base]?.up && live[x.base]?.signedIn);
    if (!b) return Promise.resolve('');
    const ask = phone('net.post', { address: b.address, path: '/api/memory/recall', body: JSON.stringify({ text: String(text).slice(0, 4000), session: `phone-${chatId}` }) })
      .then((r) => {
        if (r.status !== 200) return '';
        const m = JSON.parse(r.body);
        if (!m.on) return '';
        return [m.always, m.text].filter((x) => typeof x === 'string' && x.trim()).join('\n').slice(0, 6000);
      }).catch(() => '');
    return Promise.race([ask, new Promise((ok) => setTimeout(() => ok(''), 2000))]);
  }

  function onBrainEvent(m) {
    if (m.type === 'download') return onDownload(m);
    if (m.type === 'bench') return onBench(m);
    if (m.type === 'brain') {
      if (m.state === 'loading' && current) { current.state = 'Waking the phone brain…'; drawStatus(); }
      if (m.state === 'thinking' && current) { current.state = 'Thinking on the phone…'; drawStatus(); }
      if (m.state === 'loaded' || m.state === 'unloaded') refreshPhone();
      return;
    }
    if (!current || current.kind !== 'phone') return;
    if (m.type === 'token') grow(m.text);
    else if (m.type === 'error') { grow(`\n\n*(Something went wrong on the phone: ${m.text})*`); finish(); }
    else if (m.type === 'done') {
      if (!m.stopped && current.loop && Array.isArray(m.calls) && m.calls.length) return toolStep(current, m);
      if (m.rented && m.usd != null) { rentStatus.spent = Number(m.monthUsd) || rentStatus.spent; toast(`🏗 About ${usd(m.usd)} (${usd(rentStatus.spent)} this month)`); }
      if (m.stopped) grow('\n\n*(Stopped.)*');
      else if (m.tokPerSec) current.msg.speed = Math.round(m.tokPerSec * 10) / 10;
      finish(); refreshPhone();
    }
  }

  // ---------- 🧰 The phone brain's tools (Let the phone brain use tools; off to start with) ----------
  // The brain asked for tools: run them here, then hand it the results for its next round. There's no limit on
  // rounds; the same call three times over is the brain going round in circles, so it's told to answer instead.
  async function toolStep(job, m) {
    const loop = job.loop;
    loop.running = true;
    loop.after.push({ role: 'assistant', content: String(m.content || ''), tool_calls: m.calls });
    for (const call of m.calls.slice(0, 8)) {
      const name = String(call?.function?.name || ''), args = call?.function?.arguments || {};
      // 🖐 A move on a screen that changed isn't going round in circles, so hands' calls count per screen seen.
      const key = T.callKey(name, args) + (H?.owns(name) ? `#${loop.screen || 0}` : '');
      const n = (loop.seen.get(key) || 0) + 1;
      loop.seen.set(key, n);
      let res;
      if (job.stopAsked) res = { text: 'Stopped before this ran.' };
      else if (n >= 3) res = { text: 'You already did exactly this twice and got the answer above. Stop calling tools now and reply with what you have.' };
      else {
        grow(`\n\n*${H?.owns(name) ? H.summary(name, args) : T.summary(name, args)}*`);
        job.state = 'Using a tool on the phone…'; drawStatus();
        const hand = H?.owns(name);
        if (hand) loop.hands = true;
        try { res = hand ? await H.run(name, args, handsIo(job)) : await T.run(name, args, toolIo(job)); } catch (e) { res = { text: `That didn't work: ${e.message}. Nothing was changed.` }; }
      }
      if (res.web) loop.web = true;
      if (name === 'app_look' && res.text !== loop.lastScreen) { loop.lastScreen = res.text; loop.screen = (loop.screen || 0) + 1; }
      const doc = res.made || res.changed;
      if (doc && !job.media.some((x) => x.kind === 'doc' && x.name === doc)) { const x = { kind: 'doc', name: doc }; job.media.push(x); job.node.append(mediaNode(x)); }
      loop.after.push({ role: 'tool', tool_name: name, content: String(res.text).slice(0, T.MAX_RESULT + 400) });
    }
    loop.running = false;
    if (current !== job) return;
    if (job.stopAsked) { grow('\n\n*(Stopped.)*'); finish(); return; }
    grow('\n\n');
    job.state = 'Thinking on the phone…'; drawStatus();
    if ($('brain').classList.contains('hidden') === false) drawDocs();
    const a = loop.ask;
    brainCall({ ...a, after: loop.after }).catch((e) => { grow(`*(The phone brain couldn't carry on: ${e.message})*`); finish(); });
  }

  // What the tools reach on this phone: Bob's documents, the web (with its switch on) and you, for an OK.
  function toolIo(job) {
    return {
      online: Boolean(settings.phoneOnline),
      now: () => new Date(),
      list: () => phone('docs.list'),
      read: async (name) => { const d = await phone('docs.read', { name }); return d ? T.unb64(d) : null; },
      write: async (name, bytes, why) => {
        // After a web page in this reply, someone else's words could be steering the brain: changes wait for your OK.
        if (job.loop.web && !(await askOk(job, `After reading the web, the phone brain wants to ${why}. OK?`))) return false;
        await phone('docs.write', { name, data: T.b64(bytes) });
        return true;
      },
      web: async (url) => {
        if (!settings.phoneOnline) return { status: 0, text: '' };
        const r = await phone('web.get', { url });
        return { status: Number(r?.status) || 0, type: r?.type || '', text: String(r?.text || '') };
      }
    };
  }
  // 🖐 What the hands reach: Android's accessibility service (it shows its own OK cards over the app in front), or
  // the iPhone's Shortcuts (an OK card here first, since Bob is in front when he asks). One per reply, so the screen
  // Bob last read is remembered from one call to the next.
  function handsIo(job) {
    if (job.loop.handsIo) return job.loop.handsIo;
    job.loop.handsIo = {
      shortcuts: settings.phoneShortcuts,
      hands: (op, args = {}) => phone(op, args),
      ok: (words) => (job.loop.okShortcuts ? Promise.resolve(true) : askOk(job, words, true).then((a) => { if (a === 'job') job.loop.okShortcuts = true; return Boolean(a); })),
      shortcut: (name, input) => phone('shortcut.run', { name, input })
    };
    return job.loop.handsIo;
  }
  function askOk(job, words, offerJob = false) {
    return new Promise((ok) => {
      job.state = 'Waiting for your OK…'; drawStatus();
      const card = el('div', { class: 'card' },
        el('div', { class: 'q', text: words }),
        el('div', { class: 'row' },
          el('button', { class: 'main', text: 'OK', onclick: () => { card.remove(); ok(true); } }),
          el('button', { text: 'No', onclick: () => { card.remove(); ok(false); } }),
          offerJob ? el('button', { text: 'OK for this job', onclick: () => { card.remove(); ok('job'); } }) : null));
      job.okCard = () => { card.remove(); ok(false); };
      $('chat').append(card);
      card.scrollIntoView({ block: 'end' });
    });
  }

  // A file the phone brain made or changed, under its reply: Save to phone copies it to Download/Bob.
  function docNode(x) {
    const btn = el('button', { text: 'Save to phone', onclick: async () => {
      btn.disabled = true;
      try { const where = await phone('docs.save', { name: x.name, mime: T.mimeOf(x.name) }); toast(`Saved to ${where}`); }
      catch (e) { toast(`Couldn't save it: ${e.message}`); }
      btn.disabled = false;
    } });
    return el('div', { class: 'save-as small' }, el('span', { text: `${/\.xlsx$/i.test(x.name) ? '📊' : /\.docx$/i.test(x.name) ? '📄' : '🗒'} ${x.name} ` }), btn);
  }

  // Bob's documents, on the Phone brain page.
  async function drawDocs() {
    const box = $('phone-docs');
    if (!box) return;
    let list = [];
    try { list = await phone('docs.list'); } catch { box.textContent = ''; return; }
    box.textContent = '';
    if (!list.length) { box.append(el('p', { class: 'help-line', text: 'Nothing here yet. Files the phone brain makes show up here, and Add a file brings one in from the phone.' })); return; }
    for (const f of list) {
      const sure = (b, words, go) => (e) => { if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = words; return; } go(); };
      const del = el('button', { text: 'Remove' });
      del.onclick = sure(del, `Remove ${f.name}? Tap again.`, () => phone('docs.delete', { name: f.name }).then(() => { toast(`Removed ${f.name}. Its last version is kept: Add a file with the same name, or ask Bob, to start again.`); drawDocs(); }));
      const undo = f.versions ? el('button', { text: 'Put back the version before' }) : null;
      if (undo) undo.onclick = sure(undo, 'Put back the version before the last change? Tap again.', () => phone('docs.undo', { name: f.name }).then((ok) => { toast(ok ? `Put back the version of ${f.name} before its last change.` : 'There was no older version.'); drawDocs(); }));
      box.append(el('div', { class: 'box' },
        el('div', { class: 'title', text: f.name }),
        el('p', { class: 'help-line', text: `${L.size(f.bytes)} · changed ${new Date(f.modified).toLocaleString()}${f.versions ? ` · ${f.versions} older version${f.versions === 1 ? '' : 's'} kept` : ''}` }),
        el('div', { class: 'btns' }, docNode({ name: f.name }).lastChild, undo, del)));
    }
  }

  // ---------- Bobs on the network ----------
  function askNet(c, text, base, withPhoto = false, redoKind = null, effortNow = null) {
    current = startReply(c, 'net', base, text);
    current.base = base;
    const b = bobs.find((x) => x.base === base);
    // The photo goes first (to that Bob's reference shelf, kind "chat"); the message then points at it.
    const upload = withPhoto
      ? phone('photo.upload', { address: b.address }).then((r) => {
        if (r.status !== 200) throw new Error(`the photo didn't arrive (${shortError(r.body)})`);
        return [JSON.parse(r.body).id];
      })
      : Promise.resolve([]);
    const pick = presets.pending;
    presets.pending = null;
    // Try again or Edit: that Bob takes back his answer first (redo.js). His switch off, or an older Bob: a new message.
    const takeBack = () => !redoKind ? Promise.resolve(null) : phone('net.post', { address: b.address, path: '/api/chat/redo', body: JSON.stringify({ sessionId: `phone-${c.id}`, last: true, ...(redoKind === 'edit' ? { text } : {}) }) })
      .then((r) => { if (r.status === 200) return redoKind; if (r.status === 404 || /is off|no message of yours|older part/.test(shortError(r.body))) return null; throw Object.assign(new Error(shortError(r.body)), { said: true }); });
    upload.then((refs) => (pick === null ? refs : phone('net.post', { address: b.address, path: '/api/presets/pick', body: JSON.stringify({ sessionId: `phone-${c.id}`, id: pick }) }).catch(() => null).then(() => { presets.key = null; return refs; })))
      .then((refs) => takeBack().then((again) => phone('net.post', { address: b.address, path: '/api/chat', body: JSON.stringify({ sessionId: `phone-${c.id}`, text, effort: effortNow || settings.effort, ...(refs.length ? { refs } : {}), ...(again ? { redo: again } : {}) }) })))
      .then((r) => {
        if (r.status === 401) { live[base].signedIn = false; grow(`*("${b.name}" wants the passcode again. It's under Bob-Net.)*`); finish(); drawWho(); }
        else if (r.status >= 400) { grow(`*("${b.name}" said no: ${shortError(r.body)})*`); finish(); }
      })
      .catch((e) => { if (e.said) { grow(`*("${b.name}" said no: ${e.message})*`); finish(); return; } grow(`*(Couldn't reach "${b.name}": ${e.message}. Check that Tailscale is on here and there. On that replicant matrix, Settings, Bob-Net: "Bob-Net access" should be on, and on Windows press "Let Tailscale through the firewall" if it shows.)*`); finish(); });
    drawStatus();
  }
  const shortError = (body) => { try { return JSON.parse(body).error || 'unknown'; } catch { return String(body).slice(0, 120); } };

  function onNetEvent(base, ev) {
    if (ev.type === 'adventure') return onAdvEvent(base, ev); // 🎲 the table on your other Bob
    if (ev.type === 'games') return onGamEvent(base, ev); // 🧩 a game on your other Bob
    if (!ev || typeof ev !== 'object') return;
    const mine = current && current.kind === 'net' && current.base === base && ev.sessionId === `phone-${current.chatId}`;
    // Nov 13: with "OK cards on all Bobs" on there, every card of his comes here (marked everywhere), not only the phone's.
    if (ev.type === 'approval' && (String(ev.sessionId || '').startsWith('phone-') || ev.everywhere === true)) return approvalCard(base, ev);
    if (ev.type === 'checkin') return checkinCard(base, ev);
    if (ev.type === 'digest') return digestCard(base, ev); // Sunday digest from that Bob (src/digest.js)
    if (ev.type === 'reminder' && ev.phone) return reminderCard(base, ev); // 🧰 "Show reminders on my phone" (set on the replicant matrix)
    if (ev.type === 'howto-offer' && String(ev.sessionId || '').startsWith('phone-')) return howtoCard(base, ev);
    if (ev.type === 'offer-setup' && String(ev.sessionId || '').startsWith('phone-')) return setupCard(base, ev); // 1.5.91
    if (ev.type === 'offer-rent' && String(ev.sessionId || '').startsWith('phone-')) return rentCard(base, ev); // 1.5.127 rented brains
    if (ev.type === 'rent' && ['thinking', 'back', 'start', 'used', 'stop', 'warn'].includes(ev.action)) { grow(`\n\n*🏗 ${rentLine(ev)}*`); return; }
    if (ev.type === 'approval-result') { document.querySelector(`[data-approval="${CSS.escape(String(ev.id))}"]`)?.remove(); return; }
    if (!mine) return;
    if (ev.type === 'start') current.turnId = ev.turnId;
    else if (ev.type === 'token') {
      // Item 190 (Nov 12): new words after a correction in this reply: the corrected words above are replaced by one
      // short line (the correction note stays), so the wrong words aren't left above the right ones.
      if (current.corrected && String(ev.text || '').trim()) { const c = current.corrected; current.corrected = null; if (current.text.slice(0, c.at).trim()) current.text = `*(Bob's first try was corrected and is replaced by the answer below.)*${current.text.slice(c.at)}`; }
      grow(ev.text || '');
    }
    else if (ev.type === 'secret-note') secretCard(ev); // 🧰 a password Bob made: shown once, not kept in the chat
    else if (ev.type === 'token-undo') { const n = Math.max(0, Number(ev.chars) || 0); if (n) { current.text = current.text.slice(0, Math.max(0, current.text.length - n)); grow(''); } } // item 193
    else if (ev.type === 'diagram') { const x = { kind: 'diagram', url: ev.url, base, title: ev.title || '' }; current.media.push(x); current.node.append(mediaNode(x)); }
    else if (ev.type === 'image' || ev.type === 'video') { const x = { kind: ev.type, url: ev.url, base }; current.media.push(x); current.node.append(mediaNode(x)); }
    else if (ev.type === 'made') {
      for (const it of ev.items || []) if ((it.kind === 'audio' || it.kind === 'model') && it.url) { const x = { kind: it.kind, url: it.url, base, name: it.name || '' }; current.media.push(x); current.node.append(mediaNode(x)); }
    }
    else if (ev.type === 'edited') { // Edit his own messages: the fix goes into this reply's words, or one short line
      const before = String(ev.before || '');
      if (before && current.text.includes(before)) { current.text = current.text.replace(before, String(ev.text || '')); grow(''); }
      else grow(`\n\n*✏️ Fixed an earlier message. It now says:* ${ev.text || ''}`);
    }
    else if (ev.type === 'tool') { if (ev.name !== 'edit_my_message') toast(`${bobName(base)}: ${ev.summary || ev.name}`); }
    else if (ev.type === 'error') grow(`\n\n*(${ev.text})*`);
    else if (ev.type === 'correction') { current.corrected = { at: current.text.length }; grow(`\n\n*${ev.text}*`); }
    else if (ev.type === 'busy-note' || ev.type === 'announce' || ev.type === 'aside') grow(`\n\n*${ev.text}*`);
    else if (ev.type === 'receipt' && Array.isArray(ev.items)) grow(`\n\n*🧾 What this job did:*\n${ev.items.slice(0, 20).map((i) => `- ${i.what} ${i.path || i.text || i.url || ''}`).join('\n')}`); // Settings, Jobs (Open and Undo are on the computer)
    else if (ev.type === 'waiting-line') { if (!seenWaits.has(ev.id)) { seenWaits.add(ev.id); grow(`\n\n*${ev.text}*`); } } // 1.5.97: once per wait
    else if (ev.type === 'steps') { if (current.msg && Array.isArray(ev.list)) current.msg.steps = ev.list.slice(0, 30); } // item 10
    else if (ev.type === 'stuck') { const c = chats.find((x) => x.id === current.chatId); if (c) c.stuck = true; } // item 8
    else if (ev.type === 'done') finish();
  }

  // A networked Bob asks for an OK. Every OK for one job is on one card, like on the PC.
  function approvalCard(base, ev) {
    if (ev.id && document.querySelector(`[data-approval="${CSS.escape(String(ev.id))}"]`)) return; // 1.5.206: handed again on reconnect
    if (ev.planCard) return planCard(base, ev);
    if (ev.ask) return askCard(base, ev); // item 25
    const name = bobName(base);
    const b = bobs.find((x) => x.base === base);
    const what = ev.together ? `${ev.together.length} things for one job` : ev.mcp ? `${ev.mcp.app}: ${ev.command}` : ev.pack ? `${ev.pack.name} pack (by ${ev.pack.by}): ${ev.command}` : ev.command ? `run: ${ev.command}` : '';
    const answer = (allow) => phone('net.post', { address: b.address, path: '/api/approve', body: JSON.stringify({ id: ev.id, allow }) }).then(() => card.remove()).catch(() => toast("Couldn't reach your other replicant matrix"));
    const card = el('div', { class: 'card', 'data-approval': ev.id },
      el('div', { class: 'q' }, el('strong', { text: `"${name}" needs your OK` }), el('div', { text: ev.text || '' })),
      what ? el('pre', { text: what }) : null,
      ev.together ? el('p', { class: 'help-line', text: 'To tick some and not others, use the card on your other replicant matrix.' }) : null,
      el('div', { class: 'row' },
        el('button', { class: 'main', text: ev.together ? 'Allow all' : 'Allow', onclick: () => answer(true) }),
        el('button', { text: ev.together ? 'Deny all' : 'Deny', onclick: () => answer(false) })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // Item 25: a networked Bob asks one question with choices; the pick goes back as the card's note.
  function askCard(base, ev) {
    const b = bobs.find((x) => x.base === base);
    const send = (words) => words && phone('net.post', { address: b.address, path: '/api/approve', body: JSON.stringify({ id: ev.id, allow: true, note: words }) }).then(() => card.remove()).catch(() => toast("Couldn't reach your other replicant matrix"));
    const other = el('input', { type: 'text', maxlength: 500, placeholder: 'Something else…', 'aria-label': 'Something else' });
    const card = el('div', { class: 'card', 'data-approval': ev.id },
      el('div', { class: 'q' }, el('strong', { text: `"${bobName(base)}" asks` }), el('div', { text: ev.ask.question || '' })),
      el('div', { class: 'row' }, ...(ev.ask.choices || []).map((c) => el('button', { text: c, onclick: () => send(c) }))),
      el('div', { class: 'row' }, other, el('button', { text: 'Send', onclick: () => send(other.value.trim()) })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // A networked Bob shows his plan before a big job: Go ahead, Change something, or Not now (like the PC's plan card).
  function planCard(base, ev) {
    const name = bobName(base);
    const b = bobs.find((x) => x.base === base);
    const p = ev.planCard || {};
    const send = (body) => phone('net.post', { address: b.address, path: '/api/approve', body: JSON.stringify({ id: ev.id, ...body }) })
      .then(() => card.remove()).catch(() => toast("Couldn't reach your other replicant matrix"));
    const note = el('textarea', { rows: 3, maxlength: 500, placeholder: 'What should Bob change?' });
    const change = el('div', { class: 'hidden' }, note,
      el('div', { class: 'row' }, el('button', { class: 'main', text: 'Send to Bob', onclick: () => {
        const t = note.value.trim().slice(0, 500);
        if (!t) { note.focus(); return; }
        send({ allow: false, items: null, note: t });
      } }),
      el('button', { text: 'Back', onclick: () => change.classList.add('hidden') })));
    const steps = el('ol', {}, (p.steps || []).map((s) => el('li', { text: `${s.text || ''}${s.ok ? ' ✔' : ''}` })));
    const card = el('div', { class: 'card', 'data-approval': ev.id },
      el('div', { class: 'q' }, el('strong', { text: `"${name}" has a plan` }), el('div', { text: ev.text || (p.goal ? `Bob's plan: ${p.goal}` : '') })),
      p.fromSystem ? el('p', { class: 'help-line', text: 'Bob started this job without showing his plan, so these are the steps he was about to do. Check them before you go ahead.' }) : null,
      p.time ? el('p', { class: 'help-line', text: String(p.time) }) : null,
      steps,
      ev.together ? el('p', { class: 'help-line', text: '✔ means that step needs your OK. Go ahead allows them all. To tick some and not others, use the card on your other replicant matrix.' }) : null,
      el('div', { class: 'row' },
        el('button', { class: 'main', text: 'Go ahead', onclick: () => send({ allow: true, items: null }) }),
        el('button', { text: 'Change something', onclick: () => { change.classList.remove('hidden'); note.focus(); } }),
        el('button', { text: 'Not now (Bob drops this job)', onclick: () => send({ allow: false }) })),
      change);
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // 🧰 "Show reminders on my phone" (Settings, How Bob works, 🧰 More tools on the replicant matrix): a reminder set on your other
  // Bob pops up here too. In the background, Android shows it as a notification (Bridge.kt).
  function reminderCard(base, ev) {
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: `⏰ Reminder from "${bobName(base)}"` }), el('div', { text: String(ev.text || '') })),
      ev.every ? el('p', { class: 'help-line', text: `Repeats every ${String(ev.every)}.` }) : null,
      el('div', { class: 'row' }, el('button', { text: 'Got it', onclick: () => card.remove() })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // 🧰 "Let Bob make passwords": shown here once, with Copy. Not kept in the chat, not read aloud.
  function secretCard(ev) {
    const items = Array.isArray(ev.items) ? ev.items.slice(0, 10).map(String) : [];
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: `🔑 ${String(ev.title || 'Your password')}` })),
      ...items.map((s) => el('div', { class: 'row' }, el('code', { text: s }), el('button', { text: 'Copy', onclick: (e) => { navigator.clipboard?.writeText(s).then(() => { e.target.textContent = 'Copied'; }).catch(() => {}); } }))),
      el('p', { class: 'help-line', text: String(ev.note || 'Only shown here, once.') }),
      el('div', { class: 'row' }, el('button', { text: 'Done', onclick: () => card.remove() })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // A networked Bob's check-in (set up on the PC): what needs you, shown in chat like a reminder. Read-only here.
  function checkinCard(base, ev) {
    const items = Array.isArray(ev.items) ? ev.items.slice(0, 20) : [];
    if (!items.length) return;
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: `"${bobName(base)}" check-in` })),
      el('ul', {}, items.map((it) => el('li', {}, el('strong', { text: String(it.title || '') }), it.detail ? el('div', { text: String(it.detail) }) : null))),
      el('div', { class: 'row' }, el('button', { text: 'Got it', onclick: () => card.remove() })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // A networked Bob's Sunday digest (switched on on that replicant matrix): the week in one short note. Read-only here.
  function digestCard(base, ev) {
    const lines = String(ev.text || '').split('\n').slice(1, 60).filter((l) => l.trim());
    if (!lines.length) return;
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: `"${bobName(base)}" Sunday digest: ${String(ev.title || '')}` })),
      el('div', {}, lines.map((l) => (/^## /.test(l) ? el('strong', { text: l.slice(3) }) : el('div', { text: l.replace(/^- /, '• ') })))),
      el('div', { class: 'row' }, el('button', { text: 'Got it', onclick: () => card.remove() })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // A networked Bob offers to keep the steps of a job that went well. Changing or deleting how-tos is on the PC.
  function howtoCard(base, ev) {
    const b = bobs.find((x) => x.base === base);
    const steps = Array.isArray(ev.steps) ? ev.steps.slice(0, 30) : [];
    const name = el('input', { type: 'text', maxlength: 60, value: String(ev.name || '').slice(0, 60) });
    const answer = (save) => phone('net.post', { address: b.address, path: '/api/howtos/answer', body: JSON.stringify({ id: ev.id, save, name: name.value.trim().slice(0, 60) }) })
      .then((r) => {
        let out = {}; try { out = JSON.parse(r.body); } catch { /* not JSON */ }
        if (save && out.ok) {
          card.replaceChildren(el('p', { text: `Saved the how-to "${out.saved?.name || name.value.trim()}". You can change or delete it in Settings, 📒 How-tos.` }));
          setTimeout(() => card.remove(), 8000);
        } else if (save) toast(out.why || "Couldn't save the how-to");
        else card.remove();
      }).catch(() => toast("Couldn't reach your other replicant matrix"));
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: '📒 That worked. Keep the steps as a how-to?' }), el('div', { text: "Next time you ask for something like this, I'll follow them." })),
      el('label', { text: 'Name' }), name,
      el('ol', {}, steps.map((t) => el('li', { text: String(t) }))),
      el('div', { class: 'row' },
        el('button', { class: 'main', text: 'Save how-to', onclick: () => answer(true) }),
        el('button', { text: 'Not now', onclick: () => answer(false) })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // 1.5.91: a networked Bob can't do a job yet (a video maker isn't set up, Web search is off...). One press sets it up
  // on that replicant matrix and he carries on by himself. Same words as the card on the PC.
  function setupCard(base, ev) {
    const b = bobs.find((x) => x.base === base);
    const gbs = (n) => (n >= 1 ? `${(+n).toFixed(n >= 10 ? 0 : 1)} GB` : `${Math.max(1, Math.round(n * 1000))} MB`);
    const after = ev.carryOn ? ' Then I carry on with what you asked.' : '';
    const done = (text) => { card.replaceChildren(el('p', { text })); setTimeout(() => card.remove(), 8000); };
    const answer = (yes) => phone('net.post', { address: b.address, path: '/api/setup/answer', body: JSON.stringify({ id: ev.id, yes }) })
      .then((r) => {
        let out = {}; try { out = JSON.parse(r.body); } catch { /* not JSON */ }
        if (!yes) return card.remove();
        if (!out.ok) return done(out.why || 'That card is too old now. Ask me again.');
        if (out.done === 'download') done(`Getting ${(out.names || []).join(' and ')} (about ${out.size}) on "${bobName(base)}". ${ev.carryOn ? "Your request waits there, and I carry on as soon as it's in." : 'Ask me again when it is in.'}`);
        else if (out.done === 'folder') done(`Added ${out.folder}.${ev.carryOn ? ' Carrying on with your request.' : ''}`);
        else if (out.done === 'switch') done(`Switched on "${ev.name}".${ev.carryOn ? ' Carrying on with your request.' : ''}`);
        else done(ev.carryOn ? "Done, it's in its slot. Carrying on with your request." : "Done, it's in its slot.");
      }).catch(() => toast("Couldn't reach your other replicant matrix"));
    let head, body, button, extra = null;
    if (ev.kind === 'folder') { head = "That folder isn't on my list"; body = `${ev.folder} isn't one of the folders I may work in on "${bobName(base)}". Add it?${after} You can take it off again in ${ev.where}.`; button = 'Add it'; }
    else if (ev.kind === 'switch') { head = `"${ev.name}" is off`; body = `It lets me ${String(ev.what || '')}.${ev.privacy ? ' ' + ev.privacy : ''}${ev.folders ? ' Then tick the folders I may use in Settings, Hands, on that replicant matrix.' : ''}${after} You can switch it off again in ${ev.where}.`; button = 'Switch it on'; }
    else if (ev.kind === 'equip') { head = `I can't ${ev.say} yet`; body = `${ev.model?.name || ''} is already on "${bobName(base)}", it just isn't in its slot.${after}`; button = 'Use it'; }
    else {
      head = `I can't ${ev.say} yet`; body = `I need ${ev.what} on "${bobName(base)}" first. ${ev.need === 'ffmpeg' ? 'One press gets it and sets it up.' : 'One press gets it, sets it up and puts it in its slot.'}${after}`; button = `Set it up (about ${ev.size})`;
      extra = el('ul', {}, (ev.items || []).map((i) => el('li', { text: `${i.name} · ${gbs(i.sizeGB || 0)}${i.engine ? ' · program' : ''}` })));
    }
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: head }), el('div', { text: body })),
      extra,
      ev.kind === 'download' ? el('p', { class: 'help-line', text: `About ${ev.size} in all${ev.freeGB != null ? `, ${ev.freeGB} GB free` : ''}. One time only.${ev.note ? ' ' + ev.note : ''}${ev.short ? ` Not enough free disk: free up ${ev.short} GB first.` : ''}` }) : null,
      el('div', { class: 'row' },
        ev.short ? null : el('button', { class: 'main', text: button, onclick: () => answer(true) }),
        el('button', { text: 'Not now', onclick: () => answer(false) })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  // 1.5.127 Rented brains: the Hire it card from your home Bob (same words as on the PC), and his one-line notes.
  function rentLine(ev) {
    if (ev.action === 'thinking') return `Rented brain: ${ev.rental} thinks this one. The tools still run on your other replicant matrix.`;
    if (ev.action === 'back') return `${ev.rental} couldn't take it (${ev.why || ''}), so Bob thinks this one himself.`;
    if (ev.action === 'start') return `Started a rented machine on ${ev.service}. It stops when the job is done, or after ${ev.minutes} minutes whatever happens.`;
    if (ev.action === 'used') return `${ev.rental}: about ${ev.usd} so far this job; ${ev.monthUsd} this month.`;
    if (ev.action === 'stop') return ev.stopped ? `Stopped the rented machine (${ev.service}) after ${ev.minutes} min, ${ev.usd}.` : `Couldn't stop the rented machine on ${ev.service}. Stop it on their website so it doesn't keep billing.`;
    return ev.text || '';
  }
  function rentCard(base, ev) {
    const b = bobs.find((x) => x.base === base);
    const r = ev.rental || {};
    const done = (text) => { card.replaceChildren(el('p', { text })); setTimeout(() => card.remove(), 8000); };
    const answer = (yes) => phone('net.post', { address: b.address, path: '/api/rent/answer', body: JSON.stringify({ id: ev.id, yes }) })
      .then((x) => {
        let out = {}; try { out = JSON.parse(x.body); } catch { /* not JSON */ }
        if (!yes) return card.remove();
        if (!out.ok) return done(out.why || 'That card is too old now. Ask me again.');
        done(out.carryOn ? `Hired ${out.name}. Running your request there now.` : `Hired ${out.name} for your next messages.`);
      }).catch(() => toast("Couldn't reach your other replicant matrix"));
    const start = ev.startMinutes ? ` It takes about ${ev.startMinutes} minute${ev.startMinutes === 1 ? '' : 's'} to start${r.kind === 'machine' ? ', and those minutes are billed too' : ''}.` : '';
    const card = el('div', { class: 'card' },
      el('div', { class: 'q' }, el('strong', { text: `Hire ${r.name || 'the rented brain'}?` }), el('div', { text: `${ev.why || ''} ${r.model || ''} on ${r.service || ''}: ${ev.price || ''}.${start}${ev.carryOn ? ' Then Bob runs your request there; his tools still run on your other replicant matrix.' : ' Then your next messages run there.'}` })),
      el('p', { class: 'help-line', text: `What leaves your other replicant matrix: this chat, the files attached to it, Bob's instructions and what he remembers about you, to ${r.service || 'the service'}${r.plain ? ' (over a plain, unencrypted connection to the hired machine)' : ''}. Their privacy policy covers it there.` }),
      (r.cards || 1) > 1 ? el('p', { class: 'help-line', text: `⚠️ This machine has ${r.cards} cards at once (${r.cardsText || ''}): about ${r.cards} times the hourly price of one card, busy or not.` }) : null,
      ev.blocked ? el('p', { class: 'help-line', text: ev.blocked }) : null,
      el('div', { class: 'row' },
        ev.blocked ? null : el('button', { class: 'main', text: `Hire it (${ev.est || 'a few cents'})`, onclick: () => answer(true) }),
        el('button', { text: 'Not now', onclick: () => answer(false) })));
    $('chat').append(card);
    card.scrollIntoView({ block: 'end' });
  }

  async function refreshBob(base, { listen = true } = {}) {
    const b = bobs.find((x) => x.base === base);
    if (!b) return;
    const st = (live[base] ||= {});
    try {
      st.signedIn = await phone('net.signedIn', { address: b.address });
      if (!st.signedIn) { st.up = false; drawWho(); return; }
      const caps = await phone('net.get', { address: b.address, path: '/api/capabilities' });
      if (caps.status === 401) { st.signedIn = false; st.up = false; }
      else if (caps.status === 200) { st.can = JSON.parse(caps.body); st.up = true; }
      if (listen) phone('net.listen', { address: b.address }).catch(() => {});
    } catch { st.up = false; }
    drawWho();
    if (!$('bobs').classList.contains('hidden')) drawBobs();
  }
  function refreshAll() { bobs.forEach((b) => refreshBob(b.base)); refreshPhone(); checkMetered(); setTimeout(fillWidget, 4000); phone('pair.waiting').then((l) => (l || []).forEach(onPair)).catch(() => {}); }

  // ---------- Panels ----------
  function open(id) {
    document.querySelectorAll('.panel:not(.hidden)').forEach((p) => { p.classList.add('hidden'); panelClosed(p.id); });
    if (id === 'new') { newChat(); return; }
    $(id).classList.remove('hidden');
    ({ chats: drawChats, bobs: drawBobs, brain: drawBrain, adventure: drawAdventure, journey: journeyTab, games: drawGames, chest: drawChest, memory: drawMemory, settings: drawSettings, help: drawHelp, glance: drawGlance, reader: drawReader, carry: drawCarry, handsfree: hfOpen, voicelog: drawVoiceLog }[id] || (() => {}))();
    if (id === 'bobs') watchLend();
  }
  document.querySelectorAll('.panel .back').forEach((b) => b.addEventListener('click', () => { const p = b.closest('.panel'); p.classList.add('hidden'); panelClosed(p.id); }));
  document.querySelectorAll('#menu [data-go]').forEach((b) => b.addEventListener('click', () => open(b.dataset.go)));
  $('open-menu').addEventListener('click', () => open('menu'));
  $('who').addEventListener('click', () => open(bobs.length || !settings.phoneOn ? 'bobs' : 'brain'));

  function drawChats() {
    const q = $('chat-search').value.trim().toLowerCase();
    const list = $('chat-list');
    list.textContent = '';
    const found = chats.filter((c) => !q || c.title.toLowerCase().includes(q) || c.msgs.some((m) => String(m.text).toLowerCase().includes(q)));
    if (!found.length) list.append(el('p', { class: 'dim', text: q ? 'Nothing matches.' : 'No chats yet.' }));
    for (const c of found) {
      list.append(el('div', { class: 'chatrow' },
        el('button', { class: 'open', onclick: () => { chat = c; drawChat(); $('chats').classList.add('hidden'); } }, c.title, el('span', { class: 'when', text: new Date(c.at).toLocaleString() })),
        el('button', { 'aria-label': `Delete ${c.title}`, text: '🗑', onclick: (e) => {
          const btn = e.currentTarget;
          if (btn.dataset.sure) { chats = chats.filter((x) => x !== c); if (chat === c) chat = null; saveChats(); drawChats(); drawChat(); }
          else { btn.dataset.sure = '1'; btn.textContent = 'Sure?'; }
        } })));
    }
  }
  $('chat-search').addEventListener('input', drawChats);

  function drawBobs() {
    drawLend();
    const list = $('bob-list');
    list.textContent = '';
    if (!bobs.length) list.append(el('p', { class: 'dim', text: 'None yet. Tap Find my other Bobs.' }));
    else list.append(el('p', { class: 'help-line', text: bobs.length > 1 ? 'The First choice answers when more than one Bob is reachable. Make first choice on another Bob moves him to the top.' : 'The First choice answers when more than one Bob is reachable. Add another Bob to choose between them.' }));
    bobs.forEach((b, i) => {
      const st = live[b.base] || {};
      const state = !st.signedIn ? 'Needs the passcode' : st.up ? 'Reachable' : "Can't reach right now";
      const pass = el('input', { type: 'password', placeholder: 'Passcode', autocomplete: 'off', 'aria-label': `Passcode for ${b.name}` });
      const msg = el('p', { class: 'help-line', role: 'status' });
      const box = el('div', { class: 'box' },
        el('div', { class: 'title' }, el('i', { class: `dot ${st.up && st.signedIn ? 'net' : 'none'}` }), b.name, i === 0 ? el('span', { class: 'badge', text: 'First choice' }) : null),
        el('p', { class: 'help-line', text: `${b.address} · ${state}` }),
        !st.signedIn ? el('div', { class: 'gap' }, pass) : null,
        el('div', { class: 'btns' },
          !st.signedIn ? el('button', { class: 'main', text: 'Log in', onclick: async () => {
            msg.textContent = 'Knocking…';
            try {
              const r = await phone('net.login', { address: b.address, code: pass.value });
              pass.value = '';
              msg.textContent = { ok: "You're in.", wrong: "That's not the passcode.", busy: 'Too many tries. Wait a minute.', 'not-let-in': `${b.name} isn't letting other replicant matrices in yet. On your other replicant matrix: Settings, Bob-Net, Bob-Net access.` }[r] || `Couldn't log in (${r}). Check that Tailscale is on on both devices, then try again.`;
              if (r === 'ok') refreshBob(b.base);
            } catch (e) { logError('bobs', e.message); msg.textContent = `Can't reach ${b.name}: is your other replicant matrix on and Tailscale connected? (${e.message})`; }
          } }) : el('button', { text: 'Check again', onclick: () => refreshBob(b.base) }),
          i > 0 ? el('button', { text: 'Make first choice', onclick: () => { bobs.splice(i, 1); bobs.unshift(b); store.set('bobs', bobs); drawBobs(); drawWho(); } }) : null,
          el('button', { text: 'Remove', onclick: (e) => {
            if (!e.currentTarget.dataset.sure) { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = 'Sure? Tap again'; return; }
            phone('net.forget', { address: b.address }).catch(() => {});
            bobs = bobs.filter((x) => x !== b); delete live[b.base]; store.set('bobs', bobs); drawBobs(); drawWho();
          } })),
        msg);
      list.append(box);
    });
  }
  $('add-bob').addEventListener('click', () => {
    const address = $('add-address').value.trim();
    const base = L.netAddress(address);
    // No name typed: "Bob on" that machine's Tailscale name (desktop.tailnet.ts.net -> "Bob on desktop").
    const host = base ? base.replace(/^https?:\/\//, '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '') : '';
    const short = /^[\d.]+$/.test(host) || host.includes(':') ? '' : host.split('.')[0];
    const name = $('add-name').value.trim().slice(0, 40) || (short ? `Bob on ${short}`.slice(0, 40) : 'Bob on my other replicant matrix');
    if (!base) { $('add-msg').textContent = "That isn't a Tailscale address. It looks like my-computer.your-tailnet.ts.net or 100.x.y.z (Bob's Settings on your other replicant matrix shows it)."; return; }
    if (bobs.some((b) => b.base === base)) { $('add-msg').textContent = 'That Bob is already on the list.'; return; }
    bobs.push({ name, address: base.replace('http://', ''), base });
    store.set('bobs', bobs);
    $('add-name').value = ''; $('add-address').value = '';
    $('add-msg').textContent = `Added. Now type ${name}'s passcode and tap Log in.`;
    drawBobs(); drawWho();
  });

  // ---------- Pair Bobs (Bob-Net pairing v1) ----------
  $('pair-bob').addEventListener('click', () => {
    const address = $('add-address').value.trim();
    if (!L.netAddress(address)) { $('add-msg').textContent = "That isn't a Tailscale address. It looks like my-computer.your-tailnet.ts.net or 100.x.y.z (Bob's Settings on your other replicant matrix shows it)."; return; }
    $('add-msg').textContent = 'Asking…';
    phone('pair.with', { address }).then((r) => {
      if (r.error) { $('add-msg').textContent = r.error; return; }
      const who = r.name || 'that Bob';
      $('add-msg').replaceChildren(`Waiting for a yes on ${who}. Its card shows the number `, el('strong', { text: String(r.number) }), ': check it matches, then tap Yes, pair us over there.');
    }).catch((e) => { $('add-msg').textContent = `Couldn't ask: ${e.message}.`; });
  });

  // ---------- Find my other Bobs (Nov 25) ----------
  // Home Wi-Fi plus your Tailscale devices as your paired Bobs see them (Pairing.kt find). Each Bob found shows once,
  // with Pair (over Tailscale, the same card and 4-digit number as above) or what to do first.
  function pairFound(f, btn) {
    if (btn) btn.disabled = true;
    $('add-msg').textContent = `Asking ${f.name}…`;
    phone('pair.with', { address: f.ts }).then((r) => {
      if (btn) btn.disabled = false;
      if (r.error) { $('add-msg').textContent = r.error; return; }
      $('add-msg').replaceChildren(`Waiting for a yes on ${r.name || f.name}. Its card shows the number `, el('strong', { text: String(r.number) }), ': check it matches, then tap Yes, pair us over there.');
    }).catch((e) => { if (btn) btn.disabled = false; $('add-msg').textContent = `Couldn't ask: ${e.message}.`; });
  }
  $('find-bobs').addEventListener('click', async () => {
    const btn = $('find-bobs'), list = $('find-list');
    btn.disabled = true; btn.textContent = '🔍 Looking…';
    list.replaceChildren(el('p', { class: 'dim', text: 'Knocking on your Wi-Fi and your Tailscale devices. A few seconds.' }));
    try {
      const r = await phone('pair.find', { paired: bobs.map((b) => b.address) });
      const known = (f) => [f.ts, f.wifi].some((a) => a && bobs.some((b) => b.address === a || b.base === L.netAddress(a)));
      const found = (r.bobs || []).map((f) => ({ ...f, paired: known(f) }));
      list.textContent = '';
      if (!found.length) {
        list.append(el('p', { class: 'help-line', text: `No Bob answered${r.wifi ? ' on this Wi-Fi' : ''}${r.asked ? ' or on Tailscale' : ''}. Is Bob open on your other replicant matrix, with "Bob-Net access" on?${r.wifi ? '' : ' This phone is not on Wi-Fi, so only Tailscale was asked.'}${r.asked ? '' : ' Pair one Bob by address once, and Find asks him for the rest.'}` }));
        return;
      }
      for (const f of found) {
        const where = [f.wifi && 'Wi-Fi', f.ts && 'Tailscale'].filter(Boolean).join(' and ');
        let act, why = '';
        if (f.paired) act = el('span', { class: 'dim', text: '✓ Paired' });
        else if (f.shut) why = 'Turn on "Home network access" there (Settings, Bob-Net), then Find again.';
        else if (!f.ts) why = 'Found on Wi-Fi. Pairing goes over Tailscale: switch Tailscale on there (or update that Bob), then Find again.';
        if (!act && !why) { const b = el('button', { class: 'main', text: 'Pair' }); b.addEventListener('click', () => pairFound(f, b)); act = b; }
        list.append(el('div', { class: 'box found' },
          el('div', {}, el('strong', { text: f.name || 'Bob' }), el('p', { class: 'help-line', text: [f.kind === 'phone' ? 'Phone' : f.kind ? 'Computer' : '', where ? `on ${where}` : '', f.version].filter(Boolean).join(' · ') }), why ? el('p', { class: 'help-line', text: why }) : null),
          act || null));
      }
      const ready = found.filter((f) => !f.paired && !f.shut && f.ts);
      if (ready.length > 1) list.append(el('button', { class: 'wide', text: `Pair with all ${ready.length}`, onclick: () => ready.forEach((f) => pairFound(f)) }));
    } catch (e) { list.replaceChildren(el('p', { class: 'help-line', text: `Couldn't look: ${e.message}.` })); }
    finally { btn.disabled = false; btn.textContent = '🔍 Find my other Bobs'; }
  });

  function addPaired(name, address) {
    const base = L.netAddress(address);
    if (!base) return;
    const had = bobs.find((b) => b.base === base);
    if (had) had.name = had.name || name;
    else bobs.push({ name: String(name || 'Bob').slice(0, 40), address: base.replace('http://', ''), base });
    store.set('bobs', bobs);
    refreshBob(base);
    drawBobs(); drawWho(); // the new Bob shows up straight away
  }

  function onPair(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'pair-gone') { document.querySelector(`[data-pair="${CSS.escape(String(ev.id))}"]`)?.remove(); return; }
    if (ev.type === 'pair-ask') {
      if (document.querySelector(`[data-pair="${CSS.escape(String(ev.id))}"]`)) return;
      const name = String(ev.name || 'Another Bob');
      const say = (yes) => phone('pair.answer', { id: ev.id, yes }).then((r) => { if (r.ok) card.remove(); else toast(r.why || "Couldn't answer."); }).catch(() => toast("Couldn't answer."));
      const card = el('div', { class: 'card', 'data-pair': ev.id },
        el('div', { class: 'q' }, el('strong', { text: `🤝 ${name} wants to join your Bob-Net.` }),
          el('div', {}, `${name}'s screen should show the number `, el('strong', { text: String(ev.number) }), `. If it does, tap Yes, pair us; if not, tap No. This phone and ${name} swap passcodes so each can reach the other. Nothing else switches on.`)),
        el('div', { class: 'row' },
          el('button', { class: 'main', text: 'Yes, pair us', onclick: () => say(true) }),
          el('button', { text: 'No', onclick: () => say(false) })));
      $('chat').append(card);
      card.scrollIntoView({ block: 'end' });
      return;
    }
    if (ev.type === 'pair-done') {
      const name = String(ev.name || 'that Bob');
      if (ev.added) addPaired(name, ev.address);
      let t;
      if (ev.by) t = ev.added ? `${ev.by} introduced ${name}: paired, both ways. ${name} is under My other Bobs.` : `${ev.by} introduced ${name}: paired one way. ${name} can ask this phone, but this phone can't ask ${name} until "Bob-Net access" is on there.`; // Pass my Bob-Net along: no card was shown
      else if (ev.asker) t = ev.both ? `Paired with ${name}, both ways.` : `Paired with ${name}. This phone can ask ${name} now. For ${name} to ask this phone too, turn on Lend my brain here, then pair again.`;
      else t = ev.added ? `Paired with ${name}, both ways.` : `Paired with ${name} one way: ${name} can ask this phone, but this phone can't ask ${name} until "Bob-Net access" is on there. Then pair again.`;
      note(t);
      if (!$('bobs').classList.contains('hidden')) $('add-msg').textContent = t;
      return;
    }
    if (ev.type === 'pair-state' && ev.state !== 'paired') {
      const t = { no: 'That Bob said no.', timeout: 'Nobody answered in time. Tap Pair to try again.', failed: `Couldn't pair${ev.why ? `: ${ev.why}` : ''}.` }[ev.state];
      if (t) { $('add-msg').textContent = t; toast(t); }
    }
  }

  // ---------- Phone brain panel ----------
  let dl = null; // { file, have, bytes, state, text }
  let bench = {}; // file -> result line
  // ---------- 🏗 Rented brain on the phone (off until switched on) ----------
  // Only the Android app has it (its page has these rows); the iPhone and web screens share this file and skip it.
  function drawRent() {
    if (!$('rent-on')) return;
    $('rent-box').classList.toggle('hidden', handsKind() !== 'android'); // Bob for Android only, for now
    const r = rentSet();
    $('rent-on').checked = r.on === true;
    const sel = $('rent-service');
    if (!sel.options.length) for (const x of rentStatus.services?.length ? rentStatus.services : [{ id: 'gemini', name: 'Google Gemini' }, { id: 'openrouter', name: 'OpenRouter' }, { id: 'together', name: 'Together AI' }]) sel.append(el('option', { value: x.id, text: x.name }));
    sel.value = r.service;
    $('rent-model').value = r.model;
    const known = rentStatus.prices?.[r.model];
    $('rent-prices').classList.toggle('hidden', Boolean(known));
    $('rent-in').value = String(r.inPerM || ''); $('rent-out').value = String(r.outPerM || '');
    $('rent-key-state').textContent = rentStatus.keys?.[r.service] ? '✓ A key is saved for this service (locked on this phone).' : 'No key saved for this service yet.';
    $('rent-forget').classList.toggle('hidden', !rentStatus.keys?.[r.service]);
    $('rent-cap').value = String(rentStatus.cap || 0);
    $('rent-spent').textContent = `${usd(rentStatus.spent)} spent this month${known ? `. List price: $${known[0]} per million words read, $${known[1]} per million written.` : ''}`;
    $('rent-why').textContent = r.on && !rentOn() ? `Not answering yet: ${rentWhy()}.` : '';
  }
  function saveRent(change) { settings.phoneRent = { ...rentSet(), ...change }; saveSettings(); drawRent(); drawWho(); }
  if ($('rent-on')) {
    $('rent-on').addEventListener('change', (e) => saveRent({ on: e.target.checked }));
    $('rent-service').addEventListener('change', (e) => saveRent({ service: e.target.value }));
    $('rent-model').addEventListener('change', (e) => saveRent({ model: String(e.target.value).trim().slice(0, 120) }));
    $('rent-in').addEventListener('change', (e) => saveRent({ inPerM: Math.max(0, Number(e.target.value) || 0) }));
    $('rent-out').addEventListener('change', (e) => saveRent({ outPerM: Math.max(0, Number(e.target.value) || 0) }));
    $('rent-key-save').addEventListener('click', async () => {
      const box = $('rent-key'); const key = box.value.trim(); box.value = ''; // the key goes to the locked store and leaves the page at once
      if (!key) return toast('Paste the key first');
      const ok = await phone('rent.key', { service: rentSet().service, key }).catch(() => false);
      toast(ok ? 'Key saved and locked on this phone' : "Couldn't save that key");
      await refreshPhone();
    });
    $('rent-forget').addEventListener('click', async () => { await phone('rent.forget', { service: rentSet().service }).catch(() => {}); toast('Key removed from this phone'); await refreshPhone(); });
    $('rent-cap').addEventListener('change', async (e) => { try { rentStatus = await phone('rent.cap', { usd: Math.max(0, Number(e.target.value) || 0) }); } catch { /* not on a phone */ } drawRent(); drawWho(); });
  }

  async function refreshPhone() {
    try { phoneStatus = await phone('brain.status'); } catch { /* not on a phone (tests) */ }
    try { rentStatus = await phone('rent.status'); } catch { /* an older app, or not on a phone */ }
    drawWho();
    if (!$('brain').classList.contains('hidden')) drawBrain();
  }
  function drawBrain() {
    $('phone-on').checked = settings.phoneOn;
    $('free-idle').checked = settings.freeWhenIdle;
    $('phone-tools').checked = settings.phoneTools;
    $('phone-online').checked = settings.phoneOnline;
    $('phone-online').disabled = !settings.phoneTools;
    drawHands();
    drawRent();
    $('voice-log-on').checked = settings.voiceLog;
    drawDocs();
    $('idle-min').value = String(settings.idleMinutes);
    $('naughty-list').checked = settings.naughtyList === true;
    const shown = L.phoneList(S.models, settings.naughtyList, settings.phoneModel, Boolean(globalThis.BobPhone?.ios));
    const box = $('brain-models');
    box.textContent = '';
    // Each model family (Gemma, Qwen, ...) behind its own header, closed until you open it, like the Brain catalogue.
    const fams = new Map();
    for (const m of shown) { const f = m.family || 'Other brains'; if (!fams.has(f)) fams.set(f, []); fams.get(f).push(m); }
    const openFams = new Set(store.get('openFamilies', []));
    const famList = {};
    for (const [f, list] of [...fams].sort((a, b) => Number(b[1].some((m) => m.pick === 'recommended')) - Number(a[1].some((m) => m.pick === 'recommended')))) {
      const inUse = list.some((m) => settings.phoneModel === m.id && phoneStatus.files?.[m.file.name]);
      const getting = list.some((m) => dl && dl.file === m.file.name);
      const gb = list.map((m) => m.file.bytes);
      const d = el('details', { class: 'fam', open: openFams.has(f) || getting },
        el('summary', {}, el('strong', { text: f }),
          el('span', { class: 'dim', text: `${list.length} ${list.length === 1 ? 'model' : 'models'} · ${list.length === 1 ? L.size(gb[0]) : `${L.size(Math.min(...gb))} to ${L.size(Math.max(...gb))}`}` }),
          list.some((m) => m.pick === 'recommended') ? el('span', { class: 'badge', text: "★ Recommended inside" }) : null,
          inUse ? el('span', { class: 'badge quiet', text: 'In use' }) : null),
        famList[f] = el('div', { class: 'fam-list' }));
      d.addEventListener('toggle', () => { const s = new Set(store.get('openFamilies', [])); if (d.open) s.add(f); else s.delete(f); store.set('openFamilies', [...s]); });
      box.append(d);
    }
    for (const m of shown) {
      const have = Boolean(phoneStatus.files?.[m.file.name]);
      const fit = L.fits(m, phoneStatus.ramTotalMB);
      const using = settings.phoneModel === m.id;
      const going = dl && dl.file === m.file.name;
      const confirm = el('div', { class: 'hidden' },
        el('p', { class: 'help-line', text: `Download ${L.size(m.file.bytes)} from huggingface.co? Wi-Fi is best. The file is checked against its pinned checksum before Bob uses it.` }),
        el('div', { class: 'btns' },
          el('button', { class: 'main', text: 'Yes, download', onclick: () => { dl = { file: m.file.name, have: 0, bytes: m.file.bytes, state: 'going' }; phone('brain.download', { file: m.file.name, url: m.file.url, bytes: m.file.bytes, sha256: m.file.sha256 })
            .catch((e) => { dl = { ...dl, state: 'error', text: e.message }; drawBrain(); }); drawBrain(); } }),
          el('button', { text: 'Not now', onclick: () => confirm.classList.add('hidden') })));
      const b = el('div', { class: 'box' },
        el('div', { class: 'title' }, m.name,
          m.pick === 'recommended' ? el('span', { class: 'badge', text: 'Recommended' }) : null,
          m.naughty === true ? el('span', { class: 'badge naughty', text: '😈 Naughty list' }) : null,
          using && have ? el('span', { class: 'badge quiet', text: 'In use' }) : null),
        el('p', { class: 'help-line', text: `${m.what} ${m.license}.` }),
        !fit.ok ? el('p', { class: 'help-line', text: "This phone is short on memory for it; it may be closed by Android while it thinks." }) : fit.tight ? el('p', { class: 'help-line', text: 'It fits, with not much room to spare. Close big apps if replies stall.' }) : null,
        going ? el('div', {}, el('div', { class: 'bar' }, (() => { const i = el('i'); i.style.width = `${Math.round((dl.have / dl.bytes) * 100)}%`; return i; })()),
          el('p', { class: 'help-line', text: dl.state === 'checking' ? 'Checking the file…' : dl.state === 'paused' ? `Paused at ${L.size(dl.have)} of ${L.size(dl.bytes)}` : dl.state === 'error' ? `Stopped: ${dl.text}` : `${L.size(dl.have)} of ${L.size(dl.bytes)}` })) : null,
        el('div', { class: 'btns' },
          have ? (using ? null : el('button', { class: 'main', text: 'Use this one', onclick: () => { settings.phoneModel = m.id; saveSettings(); phone('brain.unload').catch(() => {}); tellLendBrain(); drawBrain(); drawWho(); } }))
            : going && dl.state === 'going' ? el('button', { text: 'Pause', onclick: () => phone('brain.pause') })
            : el('button', { class: 'main', text: going && dl.state === 'paused' ? 'Resume' : `Download (${L.size(m.file.bytes)})`, onclick: () => confirm.classList.remove('hidden') }),
          going && dl.state !== 'checking' ? el('button', { text: 'Cancel', onclick: () => { phone('brain.cancel', { file: m.file.name }); dl = null; drawBrain(); } }) : null,
          have ? el('button', { text: 'Test speed', onclick: () => { bench[m.file.name] = 'Testing… (about a minute)'; phone('brain.bench', { file: m.file.name }); drawBrain(); } }) : null,
          have ? el('button', { text: 'Delete', onclick: (e) => {
            if (!e.currentTarget.dataset.sure) { e.currentTarget.dataset.sure = '1'; e.currentTarget.textContent = using ? `Delete ${m.name} (${L.size(m.file.bytes)})? The phone brain stops until you download one again. Tap again to delete.` : `Delete ${m.name} (${L.size(m.file.bytes)})? Tap again to delete.`; return; }
            phone('brain.delete', { file: m.file.name }).then(refreshPhone);
          } }) : null),
        bench[m.file.name] ? el('p', { class: 'help-line', text: bench[m.file.name] }) : null,
        confirm);
      famList[m.family || 'Other brains'].append(b);
    }
    const s = phoneStatus;
    $('brain-ram').textContent = s.ramTotalMB ? `This replicant matrix (this phone): ${deviceModel || 'Android phone'} · ${Math.round(s.ramTotalMB / 1024)} GB RAM. ${(s.ramFreeMB / 1024).toFixed(1)} GB free right now${s.loaded ? ' (phone brain loaded)' : ''}. ${(s.freeSpaceMB / 1024).toFixed(0)} GB storage free.` : '';
  }
  function onDownload(m) {
    dl = { ...(dl || {}), ...m };
    if (m.state === 'done') { dl = null; toast('Phone brain downloaded and checked.'); refreshPhone(); }
    if (m.state === 'error') toast(`Download stopped: ${m.text}`);
    if (!$('brain').classList.contains('hidden')) drawBrain();
  }
  function onBench(m) {
    const name = phoneModel().file.name;
    const read = Number(m.read) || 0, write = Number(m.write) || 0;
    bench[name] = m.error ? `Speed test failed: ${m.error}` : `Reads about ${Math.round(read)} words a second and writes about ${write.toFixed(1)}. Anything over 8 feels like chatting.`;
    if (!$('brain').classList.contains('hidden')) drawBrain();
  }

  // ---------- 🎙 Voice log (Phone brain page, Tools; off to start with) ----------
  // Say "water 52", "400 rate" or "next stage": plain code (voice-log.js) writes it to today's job workbook in Bob's
  // documents and reads it back. "Work out mix with water 40" works out one of your formulas. No brain needed. Keep
  // listening listens again after each read-back. Names and formulas are typed in here and stay on this phone.
  const V = globalThis.BobVoiceLog;
  const vl = { listening: false, busy: Promise.resolve(), last: [], say: '' };
  const vlNames = () => V.readNames(settings.voiceNames ?? V.DEFAULT_NAMES);
  const vlFormulas = () => V.readFormulas(settings.voiceFormulas);
  const vlFile = () => settings.voiceFile || V.fileFor(new Date());
  function vlDo(text) {
    // One at a time, in the order said.
    vl.busy = vl.busy.then(async () => {
      const cmd = V.parse(text, vlNames(), vlFormulas());
      const file = vlFile();
      let words;
      try {
        if (cmd.kind === 'undo') {
          const ok = await phone('docs.undo', { name: file });
          settings.voiceStage = 0; saveSettings(); // the stage comes from the file again
          words = ok ? 'Undone: the last change is taken back.' : 'Nothing to undo.';
        } else if (cmd.kind === 'repeat') words = vl.say || 'Nothing said yet.';
        else if (cmd.kind === 'formula') {
          // Worked out, not written: nothing goes in the workbook.
          const r = await V.apply(null, cmd, { names: vlNames(), formulas: vlFormulas(), state: { inputs: settings.voiceInputs || {} } });
          settings.voiceInputs = r.state.inputs; saveSettings();
          words = r.say;
        } else {
          const have = await phone('docs.read', { name: file });
          const r = await V.apply(have ? T.unb64(have) : null, cmd, { names: vlNames(), state: { stage: settings.voiceStage }, now: new Date() });
          if (r.bytes) await phone('docs.write', { name: file, data: T.b64(r.bytes) });
          settings.voiceFile = file; settings.voiceStage = r.state.stage; saveSettings();
          words = r.say;
        }
      } catch (e) { words = `That didn't save: ${e.message}.`; }
      vl.say = words;
      vl.last = [{ at: new Date().toLocaleTimeString(), heard: text, words }, ...vl.last].slice(0, 12);
      drawVoiceLog();
      await sayOut(words, { sid: 'vl' });
      return words;
    });
    return vl.busy;
  }
  async function vlListen() {
    vl.listening = true; drawVoiceLog();
    try {
      const t = await phone('speech.listen');
      if (t) {
        const words = await vlDo(t);
        // Keep listening: wait for the read-back to finish (about 70 ms a letter), then listen again.
        if (vl.listening && settings.voiceKeepListening && !$('voicelog').classList.contains('hidden')) { setTimeout(() => { if (vl.listening) vlListen(); }, 600 + String(words).length * 70); return; }
      }
    } catch (e) { toast(e.message); }
    vl.listening = false; drawVoiceLog();
  }
  function drawVoiceLog() {
    if (!V || $('voicelog').classList.contains('hidden')) return;
    $('vl-file').textContent = `Writing to ${vlFile()}${settings.voiceStage ? `, stage ${settings.voiceStage}` : ''}.`;
    $('vl-talk').textContent = vl.listening ? '🎙 Listening…' : '🎙 Talk';
    $('vl-keep').checked = settings.voiceKeepListening;
    if (document.activeElement !== $('vl-names')) $('vl-names').value = settings.voiceNames ?? V.DEFAULT_NAMES;
    if (document.activeElement !== $('vl-formulas')) $('vl-formulas').value = settings.voiceFormulas || '';
    drawFormulaPick();
    const box = $('vl-last');
    box.textContent = '';
    for (const x of vl.last) box.append(el('div', { class: 'box' }, el('p', { class: 'help-line', text: `${x.at} · heard "${x.heard}"` }), el('div', { text: x.words })));
  }
  if (V) {
    $('vl-talk').addEventListener('click', () => { if (vl.listening) { vl.listening = false; drawVoiceLog(); } else vlListen(); });
    $('vl-send').addEventListener('click', () => { const t = $('vl-text').value.trim(); if (t) { $('vl-text').value = ''; vlDo(t); } });
    $('vl-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('vl-send').click(); } });
    $('vl-keep').addEventListener('change', (e) => { settings.voiceKeepListening = e.target.checked; saveSettings(); });
    $('vl-undo').addEventListener('click', () => vlDo('undo'));
    $('vl-new').addEventListener('click', async () => {
      // A new job: today's name, or "(2)", "(3)"… when today's is taken.
      let list = []; try { list = await phone('docs.list'); } catch { /* no phone */ }
      const base = V.fileFor(new Date()).replace(/\.xlsx$/, '');
      let name = `${base}.xlsx`, i = 2;
      while (list.some((f) => f.name.toLowerCase() === name.toLowerCase())) name = `${base} (${i++}).xlsx`;
      settings.voiceFile = name; settings.voiceStage = 0; saveSettings(); vl.last = []; drawVoiceLog();
      toast(`New job: ${name}. It's made with the first value you say.`);
    });
    $('vl-save').addEventListener('click', () => phone('docs.save', { name: vlFile(), mime: T.mimeOf(vlFile()) }).then((w) => toast(`Saved to ${w}`)).catch((e) => toast(`Couldn't save it: ${e.message}`)));
    $('vl-names-save').addEventListener('click', () => { const t = $('vl-names').value.trim(); settings.voiceNames = t && t !== V.DEFAULT_NAMES ? t : null; saveSettings(); toast(`Listening for: ${vlNames().map((n) => n.name).join(', ')}.`); });
    $('vl-names-reset').addEventListener('click', () => { settings.voiceNames = null; saveSettings(); $('vl-names').value = V.DEFAULT_NAMES; });
    $('vl-formulas-save').addEventListener('click', () => {
      settings.voiceFormulas = $('vl-formulas').value.trim(); saveSettings();
      const f = vlFormulas(), bad = f.filter((x) => x.error);
      toast(bad.length ? `Saved, but ${bad.map((x) => `${x.name}: ${x.error}`).join('; ')}.` : `${f.length} formula${f.length === 1 ? '' : 's'} saved.`);
      drawFormulaPick();
    });
    $('vl-f-pick').addEventListener('change', drawFormulaInputs);
    $('vl-f-go').addEventListener('click', () => {
      // The same as saying it: "work out Mix with Water 40 Feed 2.5".
      const name = $('vl-f-pick').value;
      if (!name) return;
      const given = [...$('vl-f-inputs').querySelectorAll('input')].filter((i) => i.value.trim() !== '').map((i) => `${i.dataset.name} ${i.value.trim()}`);
      vlDo(`work out ${name}${given.length ? ` with ${given.join(' ')}` : ''}`);
    });
  }
  function drawFormulaPick() {
    if (!V) return;
    const f = vlFormulas().filter((x) => !x.error), pick = $('vl-f-pick'), was = pick.value;
    pick.textContent = '';
    for (const x of f) pick.append(el('option', { value: x.name, text: x.name }));
    if (f.some((x) => x.name === was)) pick.value = was;
    $('vl-f-box').classList.toggle('hidden', !f.length);
    drawFormulaInputs();
  }
  function drawFormulaInputs() {
    const box = $('vl-f-inputs');
    box.textContent = '';
    const name = $('vl-f-pick').value;
    if (!name) return;
    const have = settings.voiceInputs || {};
    for (const n of V.inputsOf(vlFormulas(), name)) {
      const k = Object.keys(have).find((x) => x.toLowerCase() === n.toLowerCase());
      const id = `vl-in-${n.replace(/[^a-z0-9]/gi, '-')}`;
      box.append(el('label', { class: 'field', for: id, text: n }), el('input', { type: 'text', id, inputmode: 'decimal', autocomplete: 'off', value: k ? String(have[k]) : '', 'data-name': n }));
    }
  }

  // ---------- Lend my brain (off unless you turn it on) ----------
  let lend = {}; // what the phone says: { on, state, address, passcodeSet, last, now, screenOffOk }
  let lendCode = ''; // a new passcode, shown once
  let lendTimer = null;
  const LEND_WHY = {
    'no brain': 'Download a phone brain above first.',
    busy: 'Busy with your own chat on the phone right now.',
    'in use': "Says no while you're using the phone for something else.",
    'too warm': "Says no while the phone is warm. He'll say yes again once it cools down.",
    'low battery': 'Says no below 25% battery, unless the phone is charging.'
  };
  // While the Bob-Net screen is open, the lending line stays up to date.
  function watchLend() {
    refreshLend();
    clearInterval(lendTimer);
    lendTimer = setInterval(() => { if ($('bobs').classList.contains('hidden')) clearInterval(lendTimer); else refreshLend(); }, 5000);
  }
  function tellLendBrain() { const m = phoneModel(); if (m) phone('lend.brain', { file: m.file.name, label: m.name }).catch(() => {}); }
  async function refreshLend() {
    try { lend = await phone('lend.status'); } catch { lend = {}; }
    if (!$('bobs').classList.contains('hidden')) drawLend();
  }
  function drawLend() {
    $('lend-on').checked = Boolean(lend.on);
    $('pass-along').checked = Boolean(lend.passAlong);
    $('pass-along-msg').textContent = lend.passAlong && !lend.on ? 'Pass my Bob-Net along waits for Lend my brain: introductions come in through that door.' : '';
    const box = $('lend-box');
    box.textContent = '';
    const addr = lend.state === 'open' && lend.address ? el('code', { text: lend.address })
      : lend.on ? el('span', { class: 'dim', text: lend.state === 'waiting' ? 'Waiting for Tailscale on this phone. Switch Tailscale on.' : 'Opening…' })
      : el('span', { class: 'dim', text: 'Shown here once Lend my brain is on.' });
    // (DOM append prints a null as the word "null", so the parts that may be missing are filtered out.)
    box.append(...[
      el('div', { class: 'box' },
        el('div', { class: 'title', text: 'Passcode' }),
        el('p', { class: 'help-line', text: lendCode ? `${lendCode}  Type it into your other Bob now: it isn't shown again.` : lend.passcodeSet ? "Set (it's only shown once, when you make it)." : 'Not set yet. Turning on Lend my brain makes one for you.' }),
        el('div', { class: 'btns' }, el('button', { text: lend.passcodeSet ? 'Make a new passcode' : 'Make a passcode', onclick: async () => {
          try { lendCode = await phone('lend.newPasscode'); } catch (e) { toast(e.message); }
          refreshLend();
        } })),
        lend.passcodeSet ? el('p', { class: 'help-line', text: 'A new passcode signs out every Bob that used the old one.' }) : null),
      el('div', { class: 'box' },
        el('div', { class: 'title', text: 'Address for your other Bobs' }), el('p', { class: 'help-line' }, addr),
        el('p', { class: 'help-line', text: 'On your other replicant matrix: Settings, Bob-Net, Borrow a brain. Add this address and the passcode there.' })),
      lend.on ? el('p', { class: 'help-line', role: 'status', text: [lend.now && lend.now !== 'off' ? LEND_WHY[lend.now] || '' : '', lend.last || ''].filter(Boolean).join(' ') }) : null,
      el('div', { class: 'box' },
        el('div', { class: 'title', text: 'Let Bob work with the screen off' }),
        el('p', { class: 'help-line', text: lend.screenOffOk ? 'Done: Android lets Bob answer with the screen off.' : "Android may stop Bob answering when the screen is off. This opens Android's battery list: pick Bob, then Allow (or Unrestricted)." }),
        lend.screenOffOk ? null : el('div', { class: 'btns' }, el('button', { text: 'Open battery settings', onclick: () => phone('lend.screenOff').catch(() => {}) })))].filter(Boolean));
  }
  $('lend-on').addEventListener('change', async (e) => {
    const on = e.target.checked;
    if (on) tellLendBrain();
    try {
      // No passcode yet: make it now, as part of turning this on (it's shown above, once).
      if (on && !lend.passcodeSet) { lendCode = await phone('lend.newPasscode'); lend.passcodeSet = true; }
      await phone('lend.on', { on });
    } catch (err) { e.target.checked = false; logError('lend', err.message); toast(`Lend my brain: ${err.message}.`); }
    setTimeout(refreshLend, 800);
  });
  $('pass-along').addEventListener('change', async (e) => {
    const on = e.target.checked;
    try { await phone('lend.passAlong', { on }); } catch (err) { e.target.checked = !on; logError('lend', err.message); toast(`Pass my Bob-Net along: ${err.message}.`); }
    refreshLend();
  });
  $('phone-on').addEventListener('change', (e) => { settings.phoneOn = e.target.checked; saveSettings(); drawWho(); });
  $('phone-tools').addEventListener('change', (e) => {
    settings.phoneTools = e.target.checked;
    if (!settings.phoneTools) { settings.phoneOnline = false; if (settings.phoneHands && handsKind() === 'android') phone('hands.allow', { on: false }).catch(() => {}); settings.phoneHands = false; }
    saveSettings(); drawBrain();
  });
  // ---------- 🖐 Phone hands (Let Bob use apps / Let Bob run Shortcuts; off to start with) ----------
  async function drawHands() {
    const kind = handsKind();
    $('hands-android').classList.toggle('hidden', kind !== 'android');
    $('hands-ios').classList.toggle('hidden', kind !== 'ios');
    $('phone-hands').checked = $('phone-hands-ios').checked = settings.phoneHands;
    $('phone-hands').disabled = $('phone-hands-ios').disabled = !settings.phoneTools;
    if ($('phone-shortcuts') !== document.activeElement) $('phone-shortcuts').value = settings.phoneShortcuts || '';
    $('phone-shortcuts').disabled = !settings.phoneHands;
    if (kind !== 'android') return;
    let st = null;
    try { st = await phone('hands.state'); } catch { /* not on a phone (tests) */ }
    const words = !settings.phoneHands ? '' : !st ? 'Bob can\'t tell whether his hands are on.'
      : st.running ? 'Bob\'s hands are on. He uses apps only when you ask, one OK at a time.'
      : 'One more step: in Accessibility settings, open Installed apps (or Downloaded apps), then Bob\'s hands, and switch them on. If Android says the setting is restricted, open Bob\'s app info, tap ⋮ and Allow restricted settings, then try again.';
    $('hands-state').textContent = words;
    $('hands-btns').classList.toggle('hidden', !settings.phoneHands || Boolean(st?.running));
  }
  // Android asks apps to say plainly what an accessibility service does before it's switched on (and so do we).
  function handsConsent() {
    const box = $('hands-consent');
    box.textContent = '';
    return new Promise((ok) => {
      box.append(el('div', { class: 'card' },
        el('div', { class: 'q', text: 'Let Bob use your apps?' }),
        el('p', { class: 'help-line', text: 'Bob\'s hands use Android\'s accessibility service. With them on, Bob can read what\'s on your screen in the app in front and tap, type, scroll and swipe there, but only while he\'s doing a job you asked for. What he reads stays on this phone and goes only to the phone brain. He never reads or types in password fields, and never touches Android\'s Settings, app installers, password managers or his own app. Every move waits for your OK; sending, paying, deleting, installing and calling ask every time. Apps that mark their screens as private (many banking apps) stay hidden from him.' }),
        el('div', { class: 'row' },
          el('button', { class: 'main', text: 'Turn on Bob\'s hands', onclick: () => { box.textContent = ''; ok(true); } }),
          el('button', { text: 'Not now', onclick: () => { box.textContent = ''; ok(false); } }))));
    });
  }
  $('phone-hands').addEventListener('change', async (e) => {
    const on = e.target.checked && settings.phoneTools;
    if (on && !(await handsConsent())) { e.target.checked = false; return; }
    settings.phoneHands = on; saveSettings();
    try { await phone('hands.allow', { on }); if (on) await phone('hands.settings'); }
    catch (err) { logError('hands', err.message); toast(`Bob's hands: ${err.message}.`); }
    drawHands();
  });
  $('phone-hands-ios').addEventListener('change', (e) => { settings.phoneHands = e.target.checked && settings.phoneTools; saveSettings(); drawHands(); });
  $('phone-shortcuts').addEventListener('change', (e) => { settings.phoneShortcuts = H ? H.names(e.target.value).join('\n') : ''; saveSettings(); drawHands(); });
  $('hands-settings').addEventListener('click', () => phone('hands.settings').catch((err) => toast(err.message)));
  $('hands-appinfo').addEventListener('click', () => phone('hands.settings', { where: 'app' }).catch((err) => toast(err.message)));
  $('voice-log-on').addEventListener('change', (e) => { settings.voiceLog = e.target.checked; saveSettings(); drawVoiceTile(); });
  const drawVoiceTile = () => $('voicelog-tile').classList.toggle('hidden', !settings.voiceLog);
  drawVoiceTile();
  $('phone-online').addEventListener('change', (e) => { settings.phoneOnline = e.target.checked && settings.phoneTools; saveSettings(); drawBrain(); });
  $('docs-add').addEventListener('click', () => phone('docs.add').then((r) => { if (r) toast(`Added ${r.name} to Bob's documents.`); drawDocs(); }).catch((e) => toast(`Couldn't add it: ${e.message}`)));
  $('naughty-list').addEventListener('change', (e) => { settings.naughtyList = e.target.checked; saveSettings(); drawBrain(); });
  $('free-idle').addEventListener('change', (e) => { settings.freeWhenIdle = e.target.checked; saveSettings(); sendBrainConfig(); });
  $('idle-min').addEventListener('change', (e) => { settings.idleMinutes = Number(e.target.value); saveSettings(); sendBrainConfig(); });
  $('unload-now').addEventListener('click', () => phone('brain.unload').then(() => { toast('Phone brain let go of its memory.'); refreshPhone(); }));
  const sendBrainConfig = () => phone('brain.config', { freeWhenIdle: settings.freeWhenIdle, idleMinutes: settings.idleMinutes }).catch(() => {});

  // ---------- Memory, settings ----------
  function drawMemory() { $('memory-text').value = memory; $('memory-msg').textContent = ''; }
  $('memory-save').addEventListener('click', () => { memory = $('memory-text').value.slice(0, 6000); store.set('memory', memory); $('memory-msg').textContent = 'Saved. The phone brain uses it from the next new chat.'; });

  function drawSettings() {
    drawPrivacy();
    drawOwnKit();
    drawSpares();
    globalThis.BobLock?.drawSettings();
    document.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === settings.mode; });
    $('user-name').value = settings.userName;
    $('read-aloud').checked = settings.readAloud;
    $('math-view').checked = settings.mathView === true;
    $('theme').value = settings.theme;
    $('resume').checked = settings.resume;
    $('redo').checked = settings.redo;
    { const f = settings.fade || {}, u = f.minutes % 1440 === 0 ? 1440 : f.minutes % 60 === 0 ? 60 : 1; $('fade-on').checked = f.on === true; $('fade-num').value = String((f.minutes || 60) / u); $('fade-unit').value = String(u); document.querySelectorAll('input[name="fade-mode"]').forEach((r) => { r.checked = r.value === (f.mode || 'hide'); }); }
    $('talk-over').checked = settings.talkOver === true;
    $('wake-on').checked = settings.wakeOn === true;
    $('net-voices').checked = settings.netVoices === true;
    $('widget-reminder').checked = settings.widgetReminder === true;
    $('low-data').value = settings.lowData;
    $('share-on').checked = settings.shareOn === true;
    phone('share.state').then((on) => { settings.shareOn = on === true; $('share-on').checked = settings.shareOn; saveSettings(); }).catch(() => {});
    drawPrompts();
  }
  document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', () => { settings.mode = r.value; saveSettings(); drawWho(); }));
  $('user-name').addEventListener('change', (e) => { settings.userName = e.target.value.replace(/[<>{}"`\\]/g, '').trim().slice(0, 40); saveSettings(); });
  $('read-aloud').addEventListener('change', (e) => { settings.readAloud = e.target.checked; saveSettings(); });
  // Render maths: KaTeX (vendor/katex/) loads the first time it's switched on; the chat is drawn again.
  function applyMath() {
    const on = settings.mathView === true;
    if (!on) { BobMath.setOn(false); return Promise.resolve(); }
    return BobMath.load('vendor/katex/').then(() => { BobMath.setOn(true, 'mathml'); }, () => { settings.mathView = false; BobMath.setOn(false); });
  }
  $('math-view').addEventListener('change', (e) => { settings.mathView = e.target.checked; saveSettings(); applyMath().then(() => { $('math-view').checked = settings.mathView; drawChat(); }); });
  if (settings.mathView) applyMath().then(drawChat);
  $('theme').addEventListener('change', (e) => { settings.theme = e.target.value; settings.themePicked = true; saveSettings(); applyTheme(); });
  // Everyday helpers: Text size and the easier-to-read font, kept on the phone.
  const applyReading = () => {
    const n = Math.min(160, Math.max(80, Math.round((Number(settings.textSize) || 100) / 10) * 10));
    document.documentElement.style.setProperty('--text-zoom', String(n / 100));
    document.documentElement.classList.toggle('readable-font', settings.readableFont === true);
    if ($('text-size')) { $('text-size').value = String(n); $('text-size-now').textContent = `${n}%`; }
    if ($('readable-font')) $('readable-font').checked = settings.readableFont === true;
  };
  $('text-size')?.addEventListener('input', (e) => { $('text-size-now').textContent = `${e.target.value}%`; });
  $('text-size')?.addEventListener('change', (e) => { settings.textSize = Number(e.target.value); saveSettings(); applyReading(); });
  $('readable-font')?.addEventListener('change', (e) => { settings.readableFont = e.target.checked; saveSettings(); applyReading(); });

  // ---------- 🖥 Desktop layout in desktop mode (off to start with) ----------
  // Android says when the phone is on a big screen (Samsung DeX, desk mode, another display); with the switch on, the
  // page takes a PC-like shape: panels beside the chat, a readable chat width, Enter sends, names on hover.
  let display = { desktop: false, why: '' };
  function applyDesk() {
    const on = settings.deskLayout === true && display.desktop === true;
    document.documentElement.classList.toggle('desk', on);
    if ($('desk-layout')) $('desk-layout').checked = settings.deskLayout === true;
    if ($('desk-now')) $('desk-now').textContent = display.desktop ? `Right now: ${display.why || 'desktop mode'}.` : 'Right now: phone screen.';
    sidePanel();
  }
  // A panel open beside the chat makes room for itself (the chat moves over, it isn't covered).
  function sidePanel() {
    const open = document.documentElement.classList.contains('desk') && [...document.querySelectorAll('.panel:not(.hidden)')].some((p) => !L.deskFull(p.id));
    document.documentElement.classList.toggle('side', open);
  }
  new MutationObserver(sidePanel).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  function readDisplay() { phone('display.state').then((d) => { if (d) { display = d; applyDesk(); } }).catch(() => {}); }
  $('desk-layout')?.addEventListener('change', (e) => { settings.deskLayout = e.target.checked; saveSettings(); applyDesk(); });
  // Names on hover (a phone has no hover, so buttons carry them as labels): only with the desktop layout on.
  document.addEventListener('mouseover', (e) => {
    if (!document.documentElement.classList.contains('desk')) return;
    const t = e.target.closest?.('button[aria-label], [role="button"][aria-label]');
    if (t && !t.title) t.title = t.getAttribute('aria-label');
  });
  applyDesk(); readDisplay();
  applyReading();
  $('resume').addEventListener('change', (e) => { settings.resume = e.target.checked; saveSettings(); });
  // Nov 27 2026: Privacy, 🚫 No internet and 📡 Where Bob connected (PhoneNet.kt). Kept by Android, not in settings.
  async function drawPrivacy(v) {
    try { v = v || await phone('privacy.view'); } catch { $('ni-section').hidden = true; return; } // only the Android app has it (PhoneNet.kt)
    $('ni-on').checked = v.on === true; $('ni-bobnet').checked = v.bobNet !== false; $('ni-home').checked = v.home !== false;
    const sites = $('ni-sites'); sites.textContent = '';
    if (!(v.allow || []).length) sites.append(el('p', { class: 'help-line', text: 'No sites allowed.' }));
    for (const s of v.allow || []) sites.append(el('p', {}, el('span', { text: s }), ' ', el('button', { type: 'button', text: 'Remove', 'aria-label': `Remove ${s}`, onclick: () => setPrivacy({ remove: s }) })));
    const log = $('ni-log'); log.textContent = '';
    const rows = v.recent || [];
    if (!rows.length) log.append(el('p', { class: 'help-line', text: 'No connections since Bob started.' }));
    for (const e of rows.slice(0, 50)) {
      const d = new Date(e.last);
      log.append(el('p', { class: 'help-line' }, `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}: `, el('strong', { text: e.host }), `, ${e.what}${e.count > 1 ? ` ×${e.count}` : ''}${e.stopped ? ' (Stopped)' : ''}`));
    }
    if (v.on && v.stopped) log.prepend(el('p', { class: 'help-line', text: `No internet stopped ${v.stopped} since Bob started.` }));
  }
  async function setPrivacy(change) {
    try { drawPrivacy(await phone('privacy.set', { ...change })); $('ni-msg').textContent = ''; } catch (e) { $('ni-msg').textContent = e.message; }
  }
  $('ni-on').addEventListener('change', (e) => setPrivacy({ on: e.target.checked }));
  $('ni-bobnet').addEventListener('change', (e) => setPrivacy({ bobNet: e.target.checked }));
  $('ni-home').addEventListener('change', (e) => setPrivacy({ home: e.target.checked }));
  $('ni-add').addEventListener('click', () => { const s = $('ni-site').value.trim(); if (s) { $('ni-site').value = ''; setPrivacy({ add: s }); } });
  $('chat').addEventListener('scroll', drawToBottom, { passive: true });
  $('to-bottom').addEventListener('click', () => { const box = $('chat'); box.scrollTo({ top: box.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  $('redo').addEventListener('change', (e) => { settings.redo = e.target.checked; saveSettings(); drawRedo(); });
  // ⌛ Fade old messages: every value saves while the switch is off too.
  const fadeSave = (patch) => { settings.fade = { ...(settings.fade || {}), ...patch }; saveSettings(); showFaded = false; drawChat(); };
  $('fade-on').addEventListener('change', (e) => fadeSave({ on: e.target.checked }));
  const fadeNum = () => { const n = Number($('fade-num').value), u = Number($('fade-unit').value); if (n >= 1) fadeSave({ minutes: Math.min(525600, Math.round(n * u)) }); };
  $('fade-num').addEventListener('change', fadeNum);
  $('fade-unit').addEventListener('change', fadeNum);
  document.querySelectorAll('input[name="fade-mode"]').forEach((r) => r.addEventListener('change', () => fadeSave({ mode: r.value })));
  $('fade-clear').addEventListener('click', () => { document.querySelectorAll('.panel').forEach((p) => p.classList.add('hidden')); askClear(); });
  const applyTheme = () => document.documentElement.setAttribute('data-theme', settings.theme);

  // ---------- Saved prompts (this phone only; off to start with) ----------
  // The same words part as desktop Bob (prompt-words.js). "/" at the start of the box shows the menu; a tap puts the
  // prompt's words in the box, never sends them. Phones have no Tab key, so "Next blank" picks each blank in turn.
  const P = globalThis.BobPrompts;
  let prompts = P.cleanList(store.get('prompts', []));
  let promptEdit = null; // null, 'new' or a prompt id
  const savePrompts = () => store.set('prompts', prompts);
  function drawPrompts(msg = '') {
    $('prompt-on').checked = settings.promptMenu;
    const list = $('prompt-list');
    const form = (p = { id: '', name: '', text: '' }) => {
      const name = el('input', { type: 'text', maxlength: P.MAX_NAME, value: p.name, placeholder: 'Name (what you type after /)', 'aria-label': 'Name' });
      const text = el('textarea', { rows: 4, maxlength: P.MAX_TEXT, placeholder: 'The words. Blanks go in {curly brackets}.', 'aria-label': 'Words' });
      text.value = p.text;
      return el('div', { class: 'prompt-form gap' }, name, text, el('div', { class: 'btns' },
        el('button', { class: 'main', text: 'Save', onclick: () => {
          const r = P.savePrompt(prompts, { id: p.id || undefined, name: name.value, text: text.value });
          if (r.error) { $('prompt-msg').textContent = r.error; return; }
          prompts = r.list; savePrompts(); promptEdit = null; drawPrompts('Saved.');
        } }),
        el('button', { text: 'Cancel', onclick: () => { promptEdit = null; drawPrompts(); } })));
    };
    list.replaceChildren(...[
      ...prompts.map((p, i) => promptEdit === p.id ? form(p) : el('div', { class: 'prompt-row' },
        el('strong', { text: '/' + p.name }), el('p', { class: 'help-line', text: p.text.length > 160 ? p.text.slice(0, 160) + '…' : p.text }),
        el('div', { class: 'btns' },
          el('button', { text: '↑', 'aria-label': `Move ${p.name} up`, disabled: i === 0, onclick: () => { prompts = P.movePrompt(prompts, p.id, -1); savePrompts(); drawPrompts(); } }),
          el('button', { text: '↓', 'aria-label': `Move ${p.name} down`, disabled: i === prompts.length - 1, onclick: () => { prompts = P.movePrompt(prompts, p.id, 1); savePrompts(); drawPrompts(); } }),
          el('button', { text: 'Change', onclick: () => { promptEdit = p.id; drawPrompts(); } }),
          el('button', { text: 'Delete', onclick: (e) => {
            if (e.target.dataset.sure !== '1') { e.target.dataset.sure = '1'; e.target.textContent = 'Delete for good?'; return; }
            prompts = P.deletePrompt(prompts, p.id); savePrompts(); drawPrompts(`Deleted /${p.name}.`);
          } })))),
      prompts.length ? null : el('p', { class: 'help-line', text: `None yet. Add your own, or start with a few of mine: ${P.STARTERS.map((x) => x.name).join(', ')}.` }),
      promptEdit === 'new' ? form() : el('div', { class: 'btns' },
        el('button', { text: '＋ Add a prompt', onclick: () => { promptEdit = 'new'; drawPrompts(); } }),
        prompts.length ? null : el('button', { text: 'Add Bob\'s starters', onclick: () => {
          for (const x of P.STARTERS) { const r = P.savePrompt(prompts, x); if (r.list) prompts = r.list; }
          savePrompts(); drawPrompts('Added. Change or delete them as you like.');
        } }))].filter(Boolean));
    $('prompt-msg').textContent = msg;
  }
  $('prompt-on').addEventListener('change', (e) => { settings.promptMenu = e.target.checked; saveSettings(); drawPrompts(e.target.checked ? 'On. Type / in the message box.' : 'Off. Your prompts are kept.'); });

  // The menu above the box. While a picked prompt still has a blank, it shows a Next blank button instead.
  let blanksLeft = false;
  function drawPromptMenu() {
    const menu = $('prompt-menu'), b = $('text');
    const q = settings.promptMenu ? P.slashQuery(b.value, b.selectionStart) : null;
    if (q) {
      const hits = P.matchPrompts(prompts, q.query);
      menu.replaceChildren(...hits.map((p) => el('button', { role: 'option', onclick: () => usePrompt(q, p) }, el('strong', { text: p.name }), el('small', { text: p.text.replace(/\s+/g, ' ') }))));
      if (!hits.length) menu.append(el('p', { class: 'help-line', text: prompts.length ? `No saved prompt called "${q.query}". Send works as usual.` : 'No saved prompts yet. Add some in ⚙ Settings, Saved prompts.' }));
      menu.classList.remove('hidden');
      return;
    }
    const next = blanksLeft && settings.promptMenu ? P.nextBlank(b.value, b.selectionEnd) : null;
    const onIt = next && next.start === b.selectionStart && next.end === b.selectionEnd; // the only blank left is picked already
    if (next && !onIt) { menu.replaceChildren(el('button', { text: `Next blank: {${next.name}} ›`, onclick: () => { b.focus(); b.setSelectionRange(next.start, next.end); drawPromptMenu(); } })); menu.classList.remove('hidden'); return; }
    if (!next) blanksLeft = false;
    menu.classList.add('hidden');
    menu.replaceChildren();
  }
  function usePrompt(q, p) {
    const b = $('text'), r = P.insertPrompt(b.value, q, p, new Date());
    b.value = r.value;
    b.focus();
    b.setSelectionRange(r.select[0], r.select[1]);
    blanksLeft = P.blanksOf(p.text).length > 0;
    b.dispatchEvent(new Event('input'));
  }

  // ---------- 1.5.144 Tools and how-tos (the other Bob's, through him) ----------
  // The same list as his Settings panel. Delete asks on the row, then the thing waits 30 days under Recently deleted;
  // Undo and Put back bring it back. Delete for good and Edit are on the other replicant matrix only.
  const ownAsk = { kind: '', id: '' };
  let ownLast = null;
  // 🔑 Spare keys this phone keeps for your other Bobs (desktop Bob's lock-reset.js). A spare opens nothing by itself:
  // it only works with the recovery key that Bob keeps, and only while that Bob's lock screen is asking.
  // "Let it reset" is only ever pressed here, in this phone's own Settings.
  let spares = store.get('spares', []); // [{ id, bob, address, key, at }]
  const spareName = () => (settings.userName ? `${settings.userName}'s phone` : 'Phone').slice(0, 40);
  async function spareCall(address, path, data) {
    const r = data === undefined ? await phone('net.get', { address, path }) : await phone('net.post', { address, path, body: JSON.stringify(data) });
    let out = {}; try { out = JSON.parse(r.body || '{}'); } catch { /* not JSON */ }
    if (r.status >= 400) throw new Error(out.error || `answered ${r.status}`);
    return out;
  }
  async function drawSpares() {
    const box = $('spare-list'), from = $('spare-from'), msg = $('spare-msg');
    if (!box || !from) return;
    from.textContent = '';
    for (const b of bobs) from.append(el('option', { value: b.address, text: b.name }));
    if (!bobs.length) from.append(el('option', { value: '', text: 'No other Bobs yet' }));
    box.textContent = '';
    if (!spares.length) { box.append(el('p', { class: 'dim', text: 'None kept yet.' })); return; }
    for (const k of spares) {
      let asking = false;
      try { asking = (await spareCall(k.address, '/api/lock/spare/asking')).asking === true; } catch { /* not reachable now */ }
      box.append(el('div', { class: 'gap' },
        el('div', {}, el('strong', { text: k.bob }), el('span', { class: 'dim small', text: ` · since ${new Date(k.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${asking ? ' · asking to reset now' : ''}` })),
        el('div', { class: 'btns' },
          el('button', { class: asking ? 'main' : '', text: 'Let it reset', 'aria-label': `Let ${k.bob} reset its passcode`, onclick: async () => {
            msg.textContent = '';
            try { await spareCall(k.address, '/api/lock/spare/give', { key: k.key, name: spareName() }); msg.textContent = `Done. ${k.bob} can make a new passcode on its lock screen now.`; }
            catch (e) { msg.textContent = `${k.bob}: ${e.message}`; }
          } }),
          el('button', { text: 'Forget', 'aria-label': `Forget the spare key for ${k.bob}`, onclick: () => { spares = spares.filter((x) => x.id !== k.id); store.set('spares', spares); drawSpares(); } }))));
    }
  }
  function wireSpares() {
    if (!$('spare-pickup')) return;
    $('spare-pickup').addEventListener('click', async () => {
      const b = bobs.find((x) => x.address === $('spare-from').value), msg = $('spare-msg');
      if (!b) { msg.textContent = 'Add your other Bob on the Bob-Net page first.'; return; }
      try {
        const j = await spareCall(b.address, '/api/lock/spare/pickup', { name: spareName() });
        if (!j.key) throw new Error('no key came back');
        spares = [...spares.filter((x) => x.address !== b.address), { id: Math.random().toString(36).slice(2, 10), bob: b.name, address: b.address, key: String(j.key), at: new Date().toISOString() }].slice(0, 12);
        store.set('spares', spares);
        msg.textContent = `Keeping a spare key for ${b.name}.`;
      } catch (e) { msg.textContent = `${b.name}: ${e.message}`; }
      drawSpares();
    });
  }
  wireSpares();

  async function drawOwnKit() {
    const box = $('own-kit'), msg = $('own-kit-msg');
    if (!box) return;
    const b = liveBobs()[0];
    box.textContent = '';
    if (!b) { box.append(el('p', { class: 'dim', text: 'No Bob on your Bob-Net is reachable right now. His tools and how-tos show here when one is.' })); return; }
    let k;
    try { const r = await phone('net.get', { address: b.address, path: '/api/own-kit' }); if (r.status !== 200) throw new Error(`${b.name} answered ${r.status}`); k = JSON.parse(r.body); }
    catch (e) { box.append(el('p', { class: 'dim', text: `Couldn't get the list from ${b.name} (${e.message}).` })); return; }
    const kindWord = { tool: 'tool', howto: 'how-to' };
    const act = async (path, kind, id, name) => {
      msg.textContent = '';
      try {
        const r = await phone('net.post', { address: b.address, path: `/api/own-kit/${path}`, body: JSON.stringify({ kind, id }) });
        let out = {}; try { out = JSON.parse(r.body); } catch { /* not JSON */ }
        if (r.status !== 200) throw new Error(out.error || `${b.name} answered ${r.status}`);
        ownLast = path === 'delete' ? { kind, id, name } : null;
        ownAsk.kind = ownAsk.id = '';
        await drawOwnKit();
        msg.textContent = path === 'delete' ? `Deleted the ${kindWord[kind]} "${name}". It waits 30 days under Recently deleted.` : `Put the ${kindWord[kind]} "${name}" back.`;
      } catch (e) { logError('own-kit', e.message); msg.textContent = `Couldn't do that: ${e.message}`; }
    };
    const delBtns = (kind, id, name) => ownAsk.kind === kind && ownAsk.id === id
      ? [el('span', { class: 'small', text: `Delete "${name}"?` }), el('button', { class: 'main', text: 'Delete', 'aria-label': `Yes, delete the ${kindWord[kind]} ${name}`, onclick: () => act('delete', kind, id, name) }), el('button', { text: 'Keep it', onclick: () => { ownAsk.kind = ownAsk.id = ''; drawOwnKit(); } })]
      : [el('button', { text: 'Delete', 'aria-label': `Delete the ${kindWord[kind]} ${name}`, onclick: () => { ownAsk.kind = kind; ownAsk.id = id; ownLast = null; drawOwnKit(); } })];
    if (ownLast) box.append(el('div', { class: 'box' }, el('p', { class: 'help-line', text: `Deleted the ${kindWord[ownLast.kind]} "${ownLast.name}".` }), el('div', { class: 'btns' }, el('button', { text: 'Undo', onclick: () => act('restore', ownLast.kind, ownLast.id, ownLast.name) }))));
    const section = (title, rows, none) => box.append(el('div', { class: 'box' }, el('div', { class: 'title', text: title }), rows.length ? rows : el('p', { class: 'help-line', text: none })));
    const dayOf = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
    const stateWord = { off: 'turned off', changed: 'off: its files changed', missing: 'its folder is gone' };
    section(`Tools he wrote (${k.tools.length})`, k.tools.map((t) => el('div', { class: 'gap' },
      el('div', {}, el('strong', { text: t.name }), stateWord[t.state] ? el('span', { class: 'dim small', text: ` · ${stateWord[t.state]}` }) : null),
      el('p', { class: 'help-line', text: `${t.what} Can change: ${t.writes.join('; ') || 'nothing outside its folder'}. Internet: ${t.internet ? 'yes' : 'no'}.` }),
      el('div', { class: 'btns' }, delBtns('tool', t.name, t.name)))), k.makerOn ? 'No tools yet.' : 'No tools yet. Making them is off in his Settings (Make his own tools).');
    section(`How-tos he kept (${k.howtos.length})`, k.howtos.map((r) => el('div', { class: 'gap' },
      el('div', {}, el('strong', { text: r.name }), el('span', { class: 'dim small', text: ` · ${r.steps.length} steps${r.used ? `, used ${r.used} time${r.used === 1 ? '' : 's'}` : ''}` })),
      r.when && r.when !== r.name ? el('p', { class: 'help-line', text: `For: ${r.when}` }) : null,
      el('div', { class: 'btns' }, delBtns('howto', r.id, r.name)))), k.howtosOn ? 'No how-tos yet.' : 'No how-tos yet. Learning them is off in his Settings (Learn how-tos).');
    section(`Recently deleted (${k.deleted.length})`, k.deleted.map((d) => el('div', { class: 'gap' },
      el('div', {}, el('strong', { text: d.name }), el('span', { class: 'dim small', text: ` · ${kindWord[d.kind]} · gone for good ${dayOf(d.goneAt)}` })),
      el('div', { class: 'btns' }, el('button', { text: 'Put back', 'aria-label': `Put the ${kindWord[d.kind]} ${d.name} back`, onclick: () => act('restore', d.kind, d.id, d.name) })))), 'Nothing waiting. Each deleted thing waits here 30 days.');
    if (k.deleted.length) box.append(el('p', { class: 'help-line', text: `Delete for good, and editing a how-to, are done on ${b.name} itself.` }));
  }

  // ---------- Save a help bundle ----------
  // From a Bob on your network: his zip (he scrubs it). Phone only: one HANDOFF.md written here, scrubbed here.
  const scrub = (t) => String(t)
    .replace(/\b100\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '<tailscale address>')
    .replace(/\b[\w.-]+\.ts\.net\b/g, '<tailscale address>')
    .replace(settings.userName ? new RegExp(settings.userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : /$^/, 'the owner');
  function phoneHandoff(d) {
    const stamp = new Date().toISOString();
    const brain = phoneStatus.loaded ? `${phoneStatus.loaded} (loaded)` : Object.keys(phoneStatus.files || {}).length ? `${Object.keys(phoneStatus.files).join(', ')} (downloaded, not loaded)` : 'none downloaded';
    const errs = errors.length ? errors.map((e) => `- ${e.at} [${e.where}] ${e.text}`).join('\n') : '- none recorded';
    const chatOut = chats.slice(0, 3).map((c) => `## ${c.title || 'Chat'} (${new Date(c.at).toISOString()})\n` + c.msgs.slice(-40).map((m) => `**${m.who === 'you' ? 'owner' : 'Bob'}${m.by ? ` (${m.by})` : ''}:** ${String(m.text || '').slice(0, 2000)}`).join('\n\n')).join('\n\n') || '(no chats yet)';
    return scrub(`# HANDOFF.md: Bob on Android, phone-only help bundle

Read this first. I'm Bob, a free local AI helper: public code at https://github.com/MouseWurX/Bob (folder android/), version ${d.version || '?'}. This bundle was put together on the phone alone: no Bob on the owner's network was reachable, so there's no logbook from the owner's other replicant matrix here and no note from my brain. Assume the worst and start with the phone brain.

## This replicant matrix (the phone)
- ${d.maker || ''} ${d.model || ''}, Android ${d.android || '?'}
- Bob for Android ${d.version || '?'}
- Phone brain: ${brain}
- Who answers: ${settings.mode}; phone brain on: ${settings.phoneOn ? 'yes' : 'no'}; Bobs added: ${bobs.length}
- Written: ${stamp}

## Where to start, agent
1. Read the errors below; the newest is last.
2. If the brain file wouldn't open or replies never come: android/app/src/main/java/ca/mousewurx/bob/Llama.kt and PhoneBrain.kt, then android/bob_llama.cpp.
3. If a Bob on the network can't be reached: NetBob.kt (Tailscale-only, passcode cookie) and the Bob-Net page in phone.js.
4. If Lend my brain misbehaves: LendServer.kt and LendService.kt.
5. The page is android/app/src/main/assets/www (phone.js, index.html); tests in test/run-android-test.js.

## What Bob himself thinks
The phone brain did not write a note; assume the worst.

## Errors (last 50)
${errs}

## Last chats (3, up to 40 messages each)
${chatOut}
`);
  }
  $('help-bundle').addEventListener('click', async () => {
    const btn = $('help-bundle'), msg = $('bundle-msg');
    btn.disabled = true;
    try {
      const b = liveBobs()[0];
      if (b) {
        msg.textContent = "Putting the bundle together... up to a minute if my brain adds its own note.";
        const address = b.base, path = '/api/help-bundle', name = '', timeoutMs = 150000;
        const where = await phone('media.save', { address, path, name, timeoutMs });
        msg.textContent = `Saved ${where.split('/').pop()} in Downloads (${where}). Give it to whoever is helping, or open an issue at github.com/MouseWurX/Bob/issues.`;
      } else {
        msg.textContent = 'No Bob on your Bob-Net is reachable, so this is the phone-only bundle: one HANDOFF.md.';
        let d = {}; try { d = await phone('device'); } catch { /* tests */ }
        const fname = `bob-help-bundle-${new Date().toISOString().slice(0, 16).replace(/[-T:]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2')}.md`;
        const mime = 'text/markdown', data = btoa(unescape(encodeURIComponent(phoneHandoff(d))));
        const where = await phone('media.saveData', { name: fname, mime, data });
        msg.textContent = `Saved ${fname} in Downloads (${where}). It's the phone-only bundle: no logbook from your other replicant matrix, no note from my brain. Give it to whoever is helping, or open an issue at github.com/MouseWurX/Bob/issues.`;
      }
    } catch (e) { logError('help-bundle', e.message); msg.textContent = `Couldn't save the bundle: ${e.message}`; }
    btn.disabled = false;
  });

  function presetBob() { const a = answerer(); return a.kind === 'net' ? a.bob : null; }
  async function loadPresets() {
    const b = presetBob();
    const key = b ? `${b.base}|${chat?.id || ''}` : '';
    if (key === presets.key) return;
    presets.key = key;
    if (!b) { presets.on = false; drawPreset(); return; }
    try {
      const r = await phone('net.get', { address: b.address, path: `/api/presets?session=${encodeURIComponent(`phone-${chat?.id || 'new'}`)}` });
      const v = JSON.parse(r.body || '{}');
      presets.on = r.status < 400 && v.on === true; presets.list = Array.isArray(v.list) ? v.list : [];
      presets.picked = chat ? v.picked || '' : presets.pending || '';
    } catch { presets.on = false; }
    drawPreset();
  }
  function drawPreset() {
    const btn = $('preset'); if (!btn) return;
    const show = presets.on && presets.list.length > 0 && Boolean(presetBob());
    btn.classList.toggle('hidden', !show);
    const p = presets.list.find((x) => x.id === presets.picked);
    btn.textContent = `🎭 ${p ? p.name : 'No preset'}`;
    btn.setAttribute('aria-label', `Assistant preset for this chat: ${p ? p.name : 'none'}. Tap for the next one.`);
  }
  $('preset')?.addEventListener('click', async () => {
    const ids = ['', ...presets.list.map((p) => p.id)];
    const next = ids[(ids.indexOf(presets.picked) + 1) % ids.length];
    const p = presets.list.find((x) => x.id === next);
    presets.picked = next;
    if (p?.effort) { settings.effort = p.effort; saveSettings(); }
    drawPreset(); drawWho();
    if (!chat) { presets.pending = next; toast(p ? `Your next chat uses ${p.name}.` : 'Your next chat is plain Bob.'); return; }
    const b = presetBob(); if (!b) return;
    try {
      const r = await phone('net.post', { address: b.address, path: '/api/presets/pick', body: JSON.stringify({ sessionId: `phone-${chat.id}`, id: next }) });
      if (r.status >= 400) throw new Error(JSON.parse(r.body || '{}').error || `said no (${r.status})`);
      toast(p ? `This chat uses ${p.name} now.` : 'This chat is plain Bob again.');
    } catch (e) { toast(`Couldn't change the preset: ${e.message}`); presets.key = null; loadPresets(); }
  });

  // ---------- Back up and move: this phone's chats, memory, settings and list of Bobs, as one file ----------
  // Nothing about passcodes or sign-ins is in it (those stay in Android's own storage): each Bob is signed in to again.
  $('phone-backup').addEventListener('click', async () => {
    const msg = $('backup-msg');
    try {
      const fname = `bob-phone-backup-${new Date().toISOString().slice(0, 16).replace(/[-T:]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2')}.json`;
      const text = JSON.stringify(L.phoneBackup({ settings, chats, memory, bobs, made: new Date().toISOString() }));
      const where = await phone('media.saveData', { name: fname, mime: 'application/json', data: btoa(unescape(encodeURIComponent(text))) });
      msg.textContent = `Saved ${fname} in Downloads (${where}): ${chats.length} chat${chats.length === 1 ? '' : 's'}. Copy it to the new phone and press Restore from a backup there.`;
    } catch (e) { logError('backup', e.message); msg.textContent = `Couldn't save the backup: ${e.message}`; }
  });
  $('phone-restore').addEventListener('click', async () => {
    const msg = $('backup-msg');
    try {
      const text = await phone('file.pick');
      if (!text) { msg.textContent = 'Nothing restored: you closed the file window.'; return; }
      const r = L.phoneRestore({ settings, chats, memory, bobs }, text);
      if (r.error) { msg.textContent = r.error; return; }
      Object.assign(settings, r.settings); saveSettings();
      chats = r.chats; saveChats();
      memory = r.memory; store.set('memory', memory);
      bobs = r.bobs; store.set('bobs', bobs);
      msg.textContent = `Restored ${r.added} chat${r.added === 1 ? '' : 's'}${r.newBobs ? ` and ${r.newBobs} Bob${r.newBobs === 1 ? '' : 's'} (sign in to each again)` : ''}. The phone brain is off until you switch it on.`;
      drawChats(); drawChat();
    } catch (e) { logError('restore', e.message); msg.textContent = `Couldn't restore: ${e.message}`; }
  });

  const EFFORTS = ['low', 'medium', 'high', 'extreme'];
  $('effort').addEventListener('click', () => { settings.effort = EFFORTS[(EFFORTS.indexOf(settings.effort) + 1) % EFFORTS.length]; saveSettings(); drawWho(); });

  // ---------- 🎲 Adventure: the table lives on your other Bob; this page shows it and plays your turns ----------
  // Nothing here decides anything: the view comes from his /api/adventure, the dice are rolled there, and the phone
  // brain is never the game master (too small). Nothing starts a game by itself.
  const ADV = {
    icons: { attack: '⚔', defend: '🛡', sneak: '🤫', talk: '💬', magic: '✨', item: '🎒', look: '🔍', help: '🤝', run: '🏃', other: '✍' },
    names: { attack: 'Attack', defend: 'Defend', sneak: 'Sneak', talk: 'Talk', magic: 'Magic', item: 'Use item', look: 'Look closer', help: 'Help an ally', run: 'Run', other: 'Something else' },
    stats: { attack: 'Might', defend: 'Might', sneak: 'Wits', talk: 'Charm', magic: 'Wits', item: 'Luck', look: 'Wits', help: 'Charm', run: 'Luck', other: 'Luck' },
    classes: { fighter: 'Fighter', rogue: 'Rogue', wizard: 'Wizard', cleric: 'Cleric', ranger: 'Ranger', bard: 'Bard' },
    classStats: { fighter: 'Might 5 · Wits 2 · Charm 2 · Luck 3', rogue: 'Might 2 · Wits 4 · Charm 3 · Luck 3', wizard: 'Might 1 · Wits 5 · Charm 2 · Luck 4', cleric: 'Might 3 · Wits 3 · Charm 4 · Luck 2', ranger: 'Might 3 · Wits 4 · Charm 1 · Luck 4', bard: 'Might 1 · Wits 3 · Charm 5 · Luck 3' },
    armour: { none: ['None', 'The dice decide. A bad run can kill the character.'], some: ['Some', 'One bad roll a scene is rolled again.'], lots: ['Lots', "Can't die. A terrible roll still costs something."], legendary: ['Legendary', 'Nothing worse than a close call, ever.'] },
    settings: { fantasy: 'Classic fantasy', space: 'Space', spooky: 'Spooky', pick: 'Pick for me', own: 'My own' },
    tones: { cosy: 'Cosy', normal: 'Normal', grim: 'Grim' }, // 1.5.206
    world: { people: 'People', places: 'Places', promises: 'Promises', threads: 'Open threads' },
    paces: { short: 'Short (3 scenes)', evening: 'Evening (6 scenes)', campaign: 'Campaign (saved between sittings)' },
    heroes: ['Wren', 'Tobin', 'Mara', 'Quill', 'Hesper', 'Dax', 'Ilse', 'Corvin', 'Pip', 'Sable', 'Juno', 'Oswin'],
    traits: ['never leaves a door unopened', 'collects teeth, politely', 'owes money in three towns', 'talks to the horse first', 'afraid of nothing but geese', 'keeps a list of grudges, alphabetical']
  };
  const adv = { v: null, players: null, msg: '', picked: null, live: new Map(), journal: false, base: null, timer: null, last: '',
    // 1.5.204: friends at the table, the extras being ticked, Play as, pictures and tunes fetched once, quiet, say-it, Ask
    friends: [], ex: null, seat: (() => { try { return localStorage.getItem('bob-adv-seat') || ''; } catch { return ''; } })(), media: new Map(), hit: new Set(), hush: false, say: '', askOpen: false, spoken: '', spokenN: 0 };
  // 1.5.122: your character has a look of its own (the character screen, any body); never Bob's avatar. The
  // parts, maps and palettes are the desktop's own (avatars.js, made from public/avatars.js), drawn here on a canvas.
  const AV = globalThis.BobAvatars;
  const advYou = { name: '', cls: 'fighter', trait: '', armour: 'some', setting: 'fantasy', settingText: '', story: '', tone: 'normal', keepOut: '', pace: 'evening', look: AV.encodeParts(AV.DEFAULT_PARTS), savedId: '', difficulty: '' };
  // 1.5.206 Table rules (all off until ticked), and the table's Map, Rules card, secret note and riddle boxes.
  adv.rules = null; adv.mapOpen = false; adv.rulesOpen = false; adv.noteOpen = false; adv.note = ''; adv.riddle = '';
  const AT = globalThis.BobAdvTable;
  const advChar = { open: false, parts: null, delAsk: '' }; // the character screen: open, the parts being picked, "Delete <name>?" showing
  // 1.5.124 The 📖 Characters page (the bestiary): null = not open; else { tab, edit: a saved character's id or 'new', draft, ask: id awaiting delete }.
  adv.chars = null;
  const advParty = new Map(); // player key -> { ticked, armour, cls }
  const hearts = (n, max = 5) => '♥'.repeat(Math.max(0, n)) + '♡'.repeat(Math.max(0, max - n));
  const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
  const advOpen = () => !$('adventure').classList.contains('hidden');
  function advBob() { const a = answerer(); return a.kind === 'net' ? a.bob : liveBobs()[0] || null; }
  async function advApi(path, data) {
    const b = advBob(); if (!b) throw new Error('No Bob on your Bob-Net is reachable. The table lives on your other replicant matrix.');
    const r = data === undefined ? await phone('net.get', { address: b.address, path }) : await phone('net.post', { address: b.address, path, body: JSON.stringify(data) });
    let out = {}; try { out = JSON.parse(r.body || '{}'); } catch { /* not JSON */ }
    if (r.status >= 400) throw new Error(out.error || `"${b.name}" said no (${r.status})`);
    return out;
  }
  function drawAdventure() {
    const body = $('adv-body'), b = advBob();
    adv.base = b ? b.base : null; adv.last = '';
    body.textContent = '';
    if (!b) { body.append(el('p', { class: 'help-line', text: "No Bob on your Bob-Net is reachable, and the table lives on your other replicant matrix: get him on Tailscale and come back. I'm too small to be game master myself." })); return; }
    body.append(el('p', { class: 'dim', text: adv.v ? 'Checking the table…' : 'Setting the table…' }));
    advLoad();
  }
  async function advLoad() {
    try { adv.v = await advApi('/api/adventure'); adv.last = JSON.stringify(adv.v); adv.msg = ''; } catch (e) { adv.msg = e.message; }
    if (adv.v && !adv.v.game && !adv.players) {
      try { adv.players = (await advApi('/api/adventure/players')).players || []; } catch { adv.players = []; }
      adv.players.forEach((p, i) => { const k = p.address || p.name; if (!advParty.has(k)) advParty.set(k, { ticked: p.who === 'bob' ? i === 0 : p.ok === true, armour: 'some', cls: ['rogue', 'wizard', 'cleric', 'ranger', 'bard'][i % 5] }); });
    }
    advDraw();
    clearTimeout(adv.timer); adv.timer = setTimeout(advTick, adv.v?.busy ? 2000 : 5000);
  }
  // The live events do most of the work; this poll is the safety net (2 s while a brain is busy, 5 s otherwise).
  async function advTick() {
    if (!advOpen()) return;
    try {
      const v = await advApi('/api/adventure'); const key = JSON.stringify(v);
      if (key !== adv.last) { adv.last = key; adv.v = { ...adv.v, ...v }; if (!v.waitingFor) adv.picked = null; advDraw(); }
    } catch (e) { if (!adv.v) { adv.msg = e.message; advDraw(); } }
    clearTimeout(adv.timer); adv.timer = setTimeout(advTick, adv.v?.busy ? 2000 : 5000);
  }
  async function advCall(path, data) {
    try { adv.v = { ...adv.v, ...(await advApi(path, data)) }; adv.msg = ''; } catch (e) { adv.msg = e.message; }
    advDraw();
  }
  function advDraw() {
    if (!advOpen()) return;
    const body = $('adv-body'); body.textContent = '';
    const g = adv.v?.game;
    if (adv.book) {
      const frame = el('iframe', { class: 'adv-book', title: 'Storybook', sandbox: '' }); frame.srcdoc = adv.book.replace(/<nav>[\s\S]*?<\/nav>/, '');
      body.append(el('div', { class: 'btns' }, el('button', { text: '← Back', onclick: () => { adv.book = null; advDraw(); } })), frame,
        el('p', { class: 'help-line', text: 'To keep a copy, open the Storybook on your other replicant matrix and press Save a copy.' }));
      return;
    }
    body.append(...(adv.chars ? advCharsPage() : g ? advTable(g) : [advStart()]).flat().filter(Boolean));
    const log = $('adv-log'); if (log) log.scrollTop = log.scrollHeight;
    for (const [who, x] of adv.live) if (x.text) advShowLive(el('span', { class: 'adv-who', text: advWho(who) }), el('p', { text: x.text }));
  }
  const advWho = (id) => id === 'gm' ? '🎲 Game master' : id === 'ask' ? '❓ The game master answers' : adv.v?.game?.party.find((c) => c.id === id)?.name || 'A Bob';
  function advShowLive(...kids) { const l = $('adv-live'); if (!l) return; l.classList.remove('hidden'); l.textContent = ''; l.append(...kids); l.scrollIntoView({ block: 'end' }); }
  // Streamed words from the other Bob: shown as they come, then replaced by the saved line on the next state.
  function onAdvEvent(base, ev) {
    if (!advOpen() || base !== adv.base) return;
    if (ev.ev === 'state') {
      const { type, ev: kind, ...rest } = ev; adv.v = { ...adv.v, ...rest }; adv.last = JSON.stringify(rest); adv.live = new Map(); adv.msg = '';
      if (!adv.v.waitingFor) { adv.picked = null; adv.askOpen = false; }
      if (rest.game && !rest.busy && !rest.waitingFor && adv.v.fate && rest.game.status !== 'playing') adv.v.fate = null;
      advDraw(); advFx(); return;
    }
    if (ev.ev === 'token') { const cur = adv.live.get(ev.who) || { text: '' }; cur.text += ev.text || ''; adv.live.set(ev.who, cur); advShowLive(el('span', { class: 'adv-who', text: advWho(ev.who) }), el('p', { text: cur.text.replace(/<<<[\s\S]*$/, '') })); return; }
    if (ev.ev === 'roll') { advShowLive(el('p', { class: 'adv-dice', text: `🎲 ${ev.name}: ${ev.text}` })); advRollFx(ev); return; }
    if (ev.ev === 'reward') { if (adv.v?.game?.extras?.sounds && !adv.hush) advSounds?.play('reward'); return; }
    if (ev.ev === 'fate') { adv.v = { ...adv.v, fate: { who: ev.who, name: ev.name } }; advDraw(); return; }
    if (ev.ev === 'standin') { adv.msg = ev.text || ''; advDraw(); return; }
    if (ev.ev === 'announce') advShowLive(el('p', { class: 'note', text: ev.text || '' }));
  }
  // ---- the start card ----
  // A look drawn pixel by pixel: 16 rows of letters, each letter a colour in the palette ('.' is clear).
  function advFace(lookId, size, label) {
    const cv = el('canvas', { class: 'adv-face', width: size, height: size, 'aria-label': label || '', role: label ? 'img' : null, 'aria-hidden': label ? null : 'true' });
    const look = AV.avatar(lookId) || AV.avatar(AV.encodeParts(AV.DEFAULT_PARTS));
    try {
      const c = cv.getContext('2d'); c.imageSmoothingEnabled = false;
      const px = size / 16;
      look.map.forEach((row, y) => { [...row].forEach((ch, x) => { if (ch === '.') return; c.fillStyle = look.palette[ch] || '#808080'; c.fillRect(Math.floor(x * px), Math.floor(y * px), Math.ceil(px), Math.ceil(px)); }); });
    } catch { /* no canvas (tests) */ }
    return cv;
  }
  const advLookWhat = (lookId) => AV.avatar(lookId)?.what || '';
  // The character screen: the same rows, names and colours as the desktop's (public/character.js); every body.
  function advCharacter({ useLabel = 'Use for this character', onUse, onCancel } = {}) {
    const p = advChar.parts;
    const shown = AV.partsFor(p.body);
    const SW = { hc: 'hc', skin: 'skin', cloth: 'cloth' };
    const monster = (b) => (AV.MONSTER_BODIES || []).includes(b);
    const swatchFor = (k) => (k === 'skin' && p.body === 'robot') ? 'metal' : (k === 'skin' && p.body === 'alien') ? 'alien' : (k === 'skin' && monster(p.body)) ? 'monster' : SW[k];
    const id = AV.encodeParts(p);
    const set = (k, v) => { p[k] = v; advChar.parts = AV.cleanParts(p); advDraw(); };
    const row = (k) => {
      const opts = AV.PARTS[k], sw = swatchFor(k), name = (k === 'skin' && sw === 'metal') ? 'Metal' : (k === 'skin' && sw === 'monster') ? 'Hide' : AV.partName(k);
      if (sw) {
        const cols = AV.PART_COLOURS[sw], colNames = AV.COLOUR_NAMES[sw] || []; // a robot's skin swatches are metals (Steel, Brass...), an alien's its own colours
        return el('div', { class: 'char-row' }, el('span', { class: 'char-label', text: name }),
          el('div', { class: 'char-swatches', role: 'radiogroup', 'aria-label': name }, opts.map(([v, label], i) => { const nm = colNames[i % cols.length] || label; const b = el('button', { role: 'radio', 'aria-checked': String(p[k] === v), 'aria-label': nm, title: nm, onclick: () => set(k, v) }); b.style.background = cols[i % cols.length]; return b; }))); // (the page's CSP allows no style attributes; a style property is fine)
      }
      return el('label', { class: 'char-row' }, el('span', { class: 'char-label', text: name }), advSelect(Object.fromEntries(opts), p[k], name, (v) => set(k, v)));
    };
    return el('div', { class: 'character box' },
      el('div', { class: 'char-preview' }, advFace(id, 128, 'Preview'), el('p', { class: 'help-line', text: advLookWhat(id) })),
      el('div', { class: 'btns' },
        el('button', { text: '🎲 Surprise me', onclick: () => { const r = {}; for (const k of AV.PART_ORDER) r[k] = pickOne(AV.PARTS[k])[0]; if (Math.random() < 0.5) r.weapon = 'none'; if (Math.random() < 0.6) r.shield = 'none'; if (Math.random() < 0.5) r.armour = 'none'; advChar.parts = AV.cleanParts(r); advDraw(); } }),
        el('button', { text: 'Start over', onclick: () => { advChar.parts = { ...AV.DEFAULT_PARTS }; advDraw(); } })),
      el('div', { class: 'char-parts' }, shown.map(row)),
      el('div', { class: 'btns' },
        el('button', { class: 'main', text: useLabel, onclick: () => (onUse || ((look) => { advYou.look = look; advChar.open = false; advDraw(); }))(id) }),
        el('button', { text: 'Cancel', onclick: () => (onCancel || (() => { advChar.open = false; advDraw(); }))() })));
  }
  // ---- 📖 Characters: You / Party / Met / Enemies (the bestiary lives on your other Bob; this shows it) ----
  function advCharsOpen(tab = 'you') { adv.chars = { tab, edit: null, draft: null, ask: '' }; advDraw(); }
  // 1.5.206 🧭 Journey: the tile-map game, the PC's own screen (BobJourneyPlay), played here with the pad; the save
  // lives on your other Bob, like the table. Bob's own looks are the PC's, so here he wears a robot avatar.
  let advJourney = null;
  function advJourneyOpen(fromTab = false) { // fromTab: opened from the menu's 🧭 Journey, so closing goes back to the menu
    const J = globalThis.BobJourneyPlay, R = globalThis.BobJourneyRules, S = globalThis.BobJourneySides, W = globalThis.BobJourneyWorld;
    if (!J || !R || !S || !W) { adv.msg = 'Journey needs the newer phone screen.'; advDraw(); return; }
    advJourney?.stop();
    const chars = adv.v?.characters || [];
    const sv = chars.find((c) => c.id === advYou.savedId);
    const party = [
      { id: 'you', name: advYou.name || sv?.name || 'Hero', cls: advYou.cls, look: advYou.look, who: 'you', stats: sv?.stats, charId: advYou.savedId || '' },
      { id: 'bob', name: advBob()?.name || 'Bob', cls: 'wizard', look: 'robot-3', who: 'bob' },
      ...chars.filter((c) => c.id !== advYou.savedId).slice(0, 8).map((c) => ({ id: `c-${c.id}`, name: c.name, cls: c.cls, look: c.look, who: 'friend', stats: c.stats }))
    ];
    $('adventure').classList.add('hidden');
    $('journey').classList.remove('hidden');
    advJourney = J.mountJourney($('journey-body'), {
      R, W, S, A: AV, party, bobLook: 'robot-3', phone: true, // v1.2: the computer makes the land; the phone holds the pieces near you
      enemyLooks: Object.fromEntries((adv.v?.enemies || []).map((e) => [e.id, e.look])),
      lookOf: (id) => AV.avatar(id), api: (p, body) => advApi(p, body),
      still: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      onClose: () => { advJourney = null; $('journey').classList.add('hidden'); if (fromTab) open('menu'); else { $('adventure').classList.remove('hidden'); advDraw(); } }
    });
  }
  // 1.5.215: 🧭 Journey has its own place in the menu, like Games. It still saves on your other Bob.
  async function journeyTab() {
    const b = advBob();
    if (!b) { $('journey').classList.add('hidden'); open('adventure'); return; }
    adv.base = b.base;
    if (!adv.v) { try { adv.v = await advApi('/api/adventure'); } catch { /* the game runs without the bestiary's looks */ } }
    advJourneyOpen(true);
  }
  function advCharsPage() {
    const v = adv.v || {}, ch = adv.chars, g = v.game;
    const tabs = [['you', '🧍 You'], ['party', '👥 Party'], ['met', '📖 Met'], ['enemies', '⚔ Enemies']];
    const bar = el('div', { class: 'adv-chars-top' }, el('button', { text: '← Back', onclick: () => { adv.chars = null; advDraw(); } }),
      el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Characters' }, tabs.map(([id, l]) => el('button', { role: 'tab', 'aria-selected': String(ch.tab === id), text: l, onclick: () => advCharsOpen(id) }))));
    const card = (look, title, sub, ...extra) => el('div', { class: 'box adv-char' }, look ? advFace(look, 64) : el('div', { class: 'adv-face adv-noface', 'aria-hidden': 'true', text: '🖥' }),
      el('div', { class: 'adv-char-words' }, el('strong', { text: title }), ...sub.filter((t) => t !== '').map((t) => typeof t === 'string' ? el('div', { class: 'help-line', text: t }) : t), ...extra));
    const heartLine = (n, max, ...rest) => el('div', { class: 'help-line' }, ...rest, el('span', { 'aria-label': `${n} hearts`, text: hearts(n, max) })); // TalkBack reads the number, not the symbols
    const out = [bar];
    if (ch.tab === 'you') {
      const list = v.characters || [];
      if (ch.edit) {
        const c = (ch.edit !== 'new' && list.find((x) => x.id === ch.edit)) || { id: '', name: '', cls: 'fighter', trait: '', armour: 'some', look: AV.encodeParts(AV.DEFAULT_PARTS) };
        const d = ch.draft || (ch.draft = { ...c });
        if (!advChar.parts) advChar.parts = AV.decodeParts(d.look) || { ...AV.DEFAULT_PARTS };
        out.push(el('div', { class: 'box' },
          el('label', { class: 'field', text: 'Name' }), el('input', { type: 'text', maxlength: 40, value: d.name, placeholder: 'Hero', 'aria-label': 'Name', onchange: (e) => { d.name = e.target.value; } }),
          el('label', { class: 'field', text: 'Class' }), advSelect(ADV.classes, d.cls, 'Class', (x) => { d.cls = x; }),
          el('label', { class: 'field', text: 'One thing about them' }), el('input', { type: 'text', maxlength: 120, value: d.trait || '', placeholder: 'never leaves a door unopened', 'aria-label': 'One thing about them', onchange: (e) => { d.trait = e.target.value; } }),
          el('label', { class: 'field', text: 'Plot armour' }), advSelect(ADV.armour, d.armour, 'Plot armour', (x) => { d.armour = x; })),
          advCharacter({ useLabel: 'Save this character', onUse: async (look) => {
            try { const r = await advApi('/api/adventure/characters/save', { id: c.id || '', name: d.name || settings.userName || 'Hero', cls: d.cls, trait: d.trait, armour: d.armour, look }); adv.v = { ...adv.v, characters: r.characters }; adv.last = JSON.stringify(adv.v); adv.msg = ''; ch.edit = null; ch.draft = null; advChar.parts = null; } catch (e) { adv.msg = e.message; }
            advDraw();
          }, onCancel: () => { ch.edit = null; ch.draft = null; advChar.parts = null; advDraw(); } }));
      } else {
        out.push(el('p', { class: 'help-line', text: 'Your heroes, kept for the next game. Pick one on the start card under Saved characters.' }));
        for (const c of list) out.push(card(c.look, c.name, [`${ADV.classes[c.cls] || c.cls} · plot armour ${ADV.armour[c.armour]?.[0] || 'Some'}${c.trait ? ` · ${c.trait}` : ''}`],
          el('div', { class: 'btns' }, el('button', { text: 'Edit', onclick: () => { ch.edit = c.id; ch.draft = null; advChar.parts = null; advDraw(); } }),
            ch.ask === c.id ? [el('span', { text: `Delete ${c.name}?` }),
              el('button', { class: 'danger', text: 'Delete for good', onclick: async () => { ch.ask = ''; try { const r = await advApi('/api/adventure/characters/delete', { id: c.id }); adv.v = { ...adv.v, characters: r.characters }; adv.last = JSON.stringify(adv.v); if (advYou.savedId === c.id) advYou.savedId = ''; } catch (e) { adv.msg = e.message; } advDraw(); } }),
              el('button', { text: 'Keep it', onclick: () => { ch.ask = ''; advDraw(); } })]
            : el('button', { text: 'Delete this character', onclick: () => { ch.ask = c.id; advDraw(); } }))));
        out.push(el('div', { class: 'btns' }, el('button', { class: 'main', text: '➕ New character', onclick: () => { ch.edit = 'new'; ch.draft = null; advChar.parts = null; advDraw(); } })));
      }
    } else if (ch.tab === 'party') {
      const pg = g || v.lastParty;
      if (!pg) out.push(el('p', { class: 'help-line', text: 'No party yet. Start a game and they turn up here.' }));
      else {
        out.push(el('p', { class: 'help-line', text: `${g ? 'At the table now' : `The last game, ${pg.title}`}. Each Bob plays with his own look.` }));
        for (const c of pg.party) out.push(card(c.who === 'you' || c.who === 'friend' ? (c.look || AV.encodeParts(AV.DEFAULT_PARTS)) : '', c.name,
          [heartLine(c.hearts, c.max || 5, `${c.className}${c.who === 'you' ? ' · you' : c.who === 'friend' ? ' · a friend' : c.who === 'net' ? ' · his own Bob' : ' · played by the game master'} · `), c.gains?.length ? `⭐ Earned: ${c.gains.join(', ')}` : '', c.tricks?.length ? `Tricks: ${c.tricks.join(', ')}` : '', c.trait || '', c.items?.length ? `Carries ${c.items.join(', ')}` : '', c.spells?.length ? `Knows ${c.spells.join(', ')}` : ''].filter(Boolean)));
      }
    } else if (ch.tab === 'met') {
      const inGame = Boolean(g?.met?.length), list = inGame ? g.met : (v.met || []);
      if (!list.length) out.push(el('p', { class: 'help-line', text: 'Nobody yet. Whoever the game master names in a scene lands here, drawn.' }));
      else {
        out.push(el('p', { class: 'help-line', text: `${inGame ? 'Everyone the game master has brought on in this game.' : 'Everyone and everything you have run into, across your games.'} Drawn by me the moment they're named.` }));
        for (const m of list) out.push(card(m.look, m.name, [`${m.kind === 'enemy' ? `⚔ ${(v.enemies || []).find((e) => e.id === m.type)?.name || 'enemy'}` : m.kind === 'creature' ? 'creature' : 'person'}${m.scene ? ` · met at ${m.scene}` : ''}${m.game && !g ? ` · ${m.game}` : ''}`],
          g ? null : ch.ask === m.id ? el('div', { class: 'btns' }, el('span', { text: `Forget ${m.name}?` }),
            el('button', { class: 'danger', text: 'Forget for good', onclick: async () => { ch.ask = ''; try { const r = await advApi('/api/adventure/met/forget', { id: m.id }); adv.v = { ...adv.v, met: r.met }; adv.last = JSON.stringify(adv.v); } catch (e) { adv.msg = e.message; } advDraw(); } }),
            el('button', { text: 'Keep it', onclick: () => { ch.ask = ''; advDraw(); } }))
          : el('div', { class: 'btns' }, el('button', { text: 'Forget', onclick: () => { ch.ask = m.id; advDraw(); } }))));
      }
    } else {
      out.push(el('p', { class: 'help-line', text: 'The usual suspects, with how many hearts they have and what to know. The game master uses these as written and invents the rest.' }));
      for (const e of v.enemies || []) out.push(card(e.look, e.name, [el('div', { class: 'help-line' }, el('span', { 'aria-label': `${e.hearts} hearts`, text: hearts(e.hearts, e.hearts) }), ` · ${e.attack}`)], el('em', { class: 'help-line', text: e.trick }), el('div', { class: 'help-line', text: e.flavour })));
    }
    if (adv.msg) out.push(el('p', { class: 'note bad', role: 'alert', text: adv.msg }));
    return out;
  }
  function advSelect(opts, cur, label, onchange) {
    const s = el('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value) });
    for (const [id, n] of Object.entries(opts)) s.append(el('option', { value: id, selected: cur === id, text: Array.isArray(n) ? n[0] : n }));
    return s;
  }
  function advChips(opts, cur, label, onpick) {
    return el('div', { class: 'chips', role: 'radiogroup', 'aria-label': label }, Object.entries(opts).map(([id, n]) => el('button', { class: `chip${cur === id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(cur === id), text: n, onclick: () => onpick(id) })));
  }
  // 1.5.204: the start card in sections like the PC's (Story, Your character, Who plays, How long, Table extras).
  const advSection = (icon, title, ...kids) => el('section', { class: 'box adv-sec' }, el('h3', { class: 'adv-sec-h', text: `${icon} ${title}` }), ...kids);
  const ADV_EXTRAS = [
    ['dice', 'Roll the dice on screen', () => 'A die tumbles and lands for every roll.'],
    ['sounds', 'Sound effects', () => 'Dice, hits, misses and spells.'],
    ['voice', 'Read the story aloud', () => "The game master's words, in the phone's voice. You can also speak your turn."],
    ['pictures', 'Pictures behind the story', (can) => can.pictures ? 'Painted on your other replicant matrix before the game.' : 'Your other Bob needs a picture model first.'],
    ['scenePics', 'A new picture for every scene', (can) => can.pictures ? 'Slower: about half a minute each new scene.' : 'Your other Bob needs a picture model first.'],
    ['portraits', 'A portrait of every character', (can) => can.pictures ? 'Painted once on your other replicant matrix, from each character\'s class, trait and gear.' : 'Your other Bob needs a picture model first.'],
    ['music', 'Music', (can) => can.music ? 'Two tunes made before the game, for exploring and for fights.' : 'Your other Bob needs the music models first.']
  ];
  function advStart() {
    const v = adv.v, saved = v?.saved || [], chars = v?.characters || [], can = v?.can || {};
    if (!adv.ex) adv.ex = { ...(v?.extras || {}) };
    if (!adv.rules) adv.rules = { ...(v?.settings?.rules || {}) };
    if (!advYou.difficulty) advYou.difficulty = v?.settings?.difficulty || 'normal';
    const ex = adv.ex;
    const fits = (s) => ['pick', 'own'].includes(advYou.setting) || s.setting === advYou.setting;
    const starts = (v?.starts || []).filter(fits), story = starts.find((s) => s.id === advYou.story);
    const sv = chars.find((c) => c.id === advYou.savedId);
    return el('div', {},
      v?.refusal ? el('p', { class: 'note bad', text: v.refusal }) : null,
      el('p', { class: 'help-line', text: 'Your other Bob runs the table. You play a character, and so do his other Bobs and your friends. Every action is rolled by the app: d20 plus a stat. 15 or more is a hit, 10 to 14 a hit at a cost, under 10 a miss. Nothing loads until you press Start a new game.' }),
      advSection('📖', 'Story',
        advChips(ADV.settings, advYou.setting, 'Setting', (id) => { advYou.setting = id; if (story && !fits(story)) advYou.story = ''; advDraw(); }),
        advYou.setting === 'own' ? el('input', { type: 'text', maxlength: 300, placeholder: 'A sunken city, a heist, a haunted train…', value: advYou.settingText, 'aria-label': 'Your own setting', onchange: (e) => { advYou.settingText = e.target.value; } }) : null,
        el('label', { class: 'field', text: "Tonight's story" }),
        advChips({ '': '✍ Make one up', ...Object.fromEntries(starts.map((s) => [s.id, s.name])) }, story ? story.id : '', "Tonight's story", (id) => { advYou.story = id; advDraw(); }),
        el('p', { class: 'help-line adv-hook', text: story ? story.hook : 'Your other Bob makes up a story to fit the setting.' }),
        el('label', { class: 'field', text: 'Tone' }),
        advChips(ADV.tones, advYou.tone, 'Tone', (id) => { advYou.tone = id; advDraw(); }),
        el('label', { class: 'field', text: 'Keep out of the story' }),
        el('input', { type: 'text', maxlength: 300, placeholder: "spiders, drowning, anything you'd rather skip", value: advYou.keepOut, 'aria-label': 'Keep out of the story', oninput: (e) => { advYou.keepOut = e.target.value; } }),
        el('p', { class: 'help-line', text: 'Cosy keeps danger mild and kind; Normal is a proper adventure; Grim is darker, never gory. The game master and the Bob players leave out anything you list.' })),
      advSection('🧍', 'Your character',
        el('div', { class: 'adv-look' }, advFace(advYou.look, 64, advLookWhat(advYou.look)),
          el('div', {}, el('button', { 'aria-expanded': String(advChar.open), text: advChar.open ? '🧍 Close the character screen' : '🧍 Change the look', onclick: () => { advChar.open = !advChar.open; if (advChar.open) advChar.parts = AV.decodeParts(advYou.look) || { ...AV.DEFAULT_PARTS }; advDraw(); } }),
            el('button', { text: '🎲 Roll one for me', onclick: () => { advYou.name = pickOne(ADV.heroes); advYou.cls = pickOne(Object.keys(ADV.classes)); advYou.trait = pickOne(ADV.traits); advDraw(); } }))),
        advChar.open ? advCharacter() : null,
        el('label', { class: 'field', text: 'Name' }), el('input', { type: 'text', maxlength: 40, value: advYou.name, placeholder: 'Hero', 'aria-label': 'Name', onchange: (e) => { advYou.name = e.target.value; } }),
        el('label', { class: 'field', text: 'Class' }), advSelect(ADV.classes, advYou.cls, 'Class', (x) => { advYou.cls = x; advDraw(); }),
        el('p', { class: 'help-line', text: ADV.classStats[advYou.cls] }),
        el('label', { class: 'field', text: 'One thing about them' }), el('input', { type: 'text', maxlength: 120, value: advYou.trait, placeholder: 'never leaves a door unopened', 'aria-label': 'One thing about them', onchange: (e) => { advYou.trait = e.target.value; } }),
        el('label', { class: 'field', text: 'Plot armour' }), advSelect(ADV.armour, advYou.armour, 'Plot armour', (x) => { advYou.armour = x; advDraw(); }),
        el('p', { class: 'help-line', text: ADV.armour[advYou.armour][1] }),
        sv?.gains?.length ? el('p', { class: 'adv-gains', text: `⭐ Earned so far: ${sv.gains.join(', ')}` }) : null,
        chars.length ? el('label', { class: 'field', text: 'Saved characters' }) : null,
        chars.length ? advSelect({ '': 'Pick one…', ...Object.fromEntries(chars.map((c) => [c.id, `${c.name} (${ADV.classes[c.cls] || c.cls})${c.gains?.length ? ` ⭐${c.gains.length}` : ''}`])) }, advYou.savedId, 'Saved characters', (id) => { const c = chars.find((x) => x.id === id); if (c) Object.assign(advYou, { name: c.name, cls: c.cls, trait: c.trait, armour: c.armour, look: c.look || advYou.look, savedId: c.id }); else advYou.savedId = ''; advDraw(); }) : null,
        el('div', { class: 'btns' },
          el('button', { text: '💾 Save this character', onclick: async () => { try { const r = await advApi('/api/adventure/characters/save', { id: advYou.savedId || '', name: advYou.name || 'Hero', cls: advYou.cls, trait: advYou.trait, armour: advYou.armour, look: advYou.look }); adv.v = { ...adv.v, characters: r.characters }; adv.last = JSON.stringify(adv.v); advYou.savedId = r.characters[0]?.id || ''; adv.msg = ''; } catch (e) { adv.msg = e.message; } advDraw(); } }),
          advYou.savedId && advChar.delAsk !== advYou.savedId ? el('button', { text: 'Delete this character', onclick: () => { advChar.delAsk = advYou.savedId; advDraw(); } }) : null,
          el('button', { text: '📖 Characters', onclick: () => advCharsOpen('you') }),
          el('button', { text: '🧭 Journey', onclick: () => advJourneyOpen() })),
        advYou.savedId && advChar.delAsk === advYou.savedId ? el('div', { class: 'btns' }, el('span', { text: `Delete ${sv?.name || 'this character'}?` }),
          el('button', { class: 'danger', text: 'Delete for good', onclick: async () => { advChar.delAsk = ''; try { const r = await advApi('/api/adventure/characters/delete', { id: advYou.savedId }); adv.v = { ...adv.v, characters: r.characters }; adv.last = JSON.stringify(adv.v); advYou.savedId = ''; } catch (e) { adv.msg = e.message; } advDraw(); } }),
          el('button', { text: 'Keep it', onclick: () => { advChar.delAsk = ''; advDraw(); } })) : null,
        el('p', { class: 'help-line', text: 'Saved characters keep the name, class, the one thing about them, plot armour, the look, and whatever they earned in play, so the same hero comes back stronger.' })),
      advSection('👥', 'Who plays',
        el('p', { class: 'help-line', text: "Tick the Bobs at the table. A Bob on your Bob-Net plays himself over there (he gets the scene so far and his character's sheet, over Tailscale to your own Bob only); a copy of your other Bob is played by the game master brain." }),
        adv.players === null ? el('p', { class: 'dim', text: 'Looking for your other Bobs…' }) : null,
        (adv.players || []).map((p) => {
          const k = p.address || p.name, st = advParty.get(k);
          return el('div', { class: `box${p.ok === false ? ' dim' : ''}` },
            el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: st.ticked, disabled: p.ok === false, onchange: (e) => { st.ticked = e.target.checked; } }), el('div', {}, el('strong', { text: p.name }), el('p', { class: 'help-line', text: p.note || '' }))),
            el('div', { class: 'row2' }, advSelect(ADV.classes, st.cls, `${p.name}'s class`, (x) => { st.cls = x; }), advSelect(ADV.armour, st.armour, `${p.name}'s plot armour`, (x) => { st.armour = x; })));
        }),
        adv.friends.map((f, i) => el('div', { class: 'box' },
          el('input', { type: 'text', maxlength: 40, value: f.name, placeholder: "Your friend's character name", 'aria-label': `Friend ${i + 1}'s character name`, oninput: (e) => { f.name = e.target.value; } }),
          el('div', { class: 'row2' }, advSelect(ADV.classes, f.cls, `Friend ${i + 1}'s class`, (x) => { f.cls = x; }), advSelect(ADV.armour, f.armour, `Friend ${i + 1}'s plot armour`, (x) => { f.armour = x; })),
          el('div', { class: 'btns' }, el('button', { text: 'Take off the table', onclick: () => { adv.friends.splice(i, 1); advDraw(); } })))),
        adv.friends.length < 3 ? el('div', { class: 'btns' }, el('button', { text: '➕ Add a friend', onclick: () => { adv.friends.push({ name: '', cls: ['bard', 'ranger', 'cleric'][adv.friends.length % 3], armour: 'some' }); advDraw(); } })) : null,
        el('p', { class: 'help-line', text: "A friend plays a character of their own and takes their own turns: on their phone with Bob for Android (Play as, on this page), or on your other replicant matrix's screen." })),
      advSection('⏱', 'How long', advChips(ADV.paces, advYou.pace, 'How long', (id) => { advYou.pace = id; advDraw(); })),
      advSection('✨', 'Table extras',
        ADV_EXTRAS.map(([id, label, note]) => {
          const off = (id === 'pictures' || id === 'scenePics' || id === 'portraits') ? !can.pictures : id === 'music' ? !can.music : false;
          const dis = off || (id === 'scenePics' && !ex.pictures);
          return el('label', { class: `choice${dis ? ' dim' : ''}` }, el('input', { type: 'checkbox', checked: Boolean(ex[id] && !off), disabled: dis, onchange: (e) => { ex[id] = e.target.checked; if (id === 'pictures' && !e.target.checked) ex.scenePics = false; advDraw(); } }), el('div', {}, el('strong', { text: label }), el('p', { class: 'help-line', text: note(can) })));
        }),
        (ex.pictures && can.pictures) || (ex.portraits && can.pictures) || (ex.music && can.music) ? el('p', { class: 'note', text: 'Setting the table takes a few minutes on your other replicant matrix before the first scene. You can skip it.' }) : null),
      // 1.5.206 Table rules: each off until ticked, difficulty Normal until picked; your other Bob remembers the last choice.
      advSection('📋', 'Table rules',
        el('label', { class: 'field', text: 'How hard' }),
        advChips(Object.fromEntries(Object.entries(v?.difficulties || {}).map(([id, d]) => [id, d.name])), advYou.difficulty, 'How hard', (id) => { advYou.difficulty = id; advDraw(); }),
        el('p', { class: 'help-line', text: v?.difficulties?.[advYou.difficulty]?.what || '' }),
        Object.entries(v?.rules || {}).map(([id, r]) => el('label', { class: 'choice' }, el('input', { type: 'checkbox', checked: Boolean(adv.rules[id]), onchange: (e) => { adv.rules[id] = e.target.checked; } }), el('div', {}, el('strong', { text: r.name }), el('p', { class: 'help-line', text: r.what })))),
        el('div', { class: 'btns' }, el('button', { 'aria-expanded': String(adv.rulesOpen), text: adv.rulesOpen ? '📋 Hide the rules card' : '📋 Show the rules card', onclick: () => { adv.rulesOpen = !adv.rulesOpen; advDraw(); } })),
        adv.rulesOpen && AT ? el('div', { html: AT.rulesCard({ rules: adv.rules, difficulty: advYou.difficulty, names: { rules: v?.rules, difficulties: v?.difficulties } }) }) : null),
      el('div', { class: 'btns' }, el('button', { class: 'main', text: '🎲 Start a new game', disabled: Boolean(v?.refusal), onclick: advStartGame })),
      el('p', { class: 'help-line', text: 'Loads the game master brain on your other replicant matrix. Pause or End lets it go again. The first turn takes longest: the game master reads the rules and the party first.' }),
      adv.msg ? el('p', { class: 'note bad', role: 'alert', text: adv.msg }) : null,
      saved.length ? advSection('📜', 'Continue a campaign',
        el('p', { class: 'help-line', text: 'Continue starts with "Last time…": the game master reminds the table where things stand. To send a campaign to a friend, or bring one in, use 📤 and 📥 in the Adventure window on your other replicant matrix.' }),
        saved.map((s) => el('div', { class: 'box' }, el('div', { class: 'title', text: s.title }),
          el('p', { class: 'help-line', text: `${s.setting} · ${s.scenes} scene${s.scenes === 1 ? '' : 's'} · ${(s.party || []).join(', ')}${s.status === 'over' ? ' · ended' : ''}` }),
          el('div', { class: 'btns' },
            el('button', { class: 'main', text: 'Continue', disabled: Boolean(v?.refusal), onclick: () => advCall('/api/adventure/continue', { id: s.id }) }),
            el('button', { text: '📕 Storybook', onclick: () => advBook(s.id) }),
            el('button', { text: 'Delete', onclick: (e) => { const t = e.currentTarget; if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = 'Delete this campaign? Tap again to delete it.'; return; } advCall('/api/adventure/delete', { id: s.id }); } }))))) : null);
  }
  async function advStartGame(e) {
    const bobsIn = (adv.players || []).filter((p) => advParty.get(p.address || p.name)?.ticked && p.ok !== false)
      .map((p) => { const st = advParty.get(p.address || p.name); return { who: p.who, name: p.name, address: p.address || '', armour: st.armour, cls: st.cls }; });
    e.currentTarget.disabled = true;
    await advCall('/api/adventure/start', { setting: advYou.setting, settingText: advYou.settingText, story: advYou.story || '', tone: advYou.tone || 'normal', keepOut: advYou.keepOut || '', pace: advYou.pace, you: { name: advYou.name || 'Hero', cls: advYou.cls, trait: advYou.trait, armour: advYou.armour, look: advYou.look || '', charId: advYou.savedId || '' }, friends: adv.friends.map((f, i) => ({ name: f.name || `Friend ${i + 1}`, cls: f.cls, armour: f.armour })), bobs: bobsIn, extras: adv.ex || {}, rules: adv.rules || {}, difficulty: advYou.difficulty || 'normal' });
    adv.spoken = ''; advFx();
  }
  // ---- the table ----
  const advHuman = (c) => c?.who === 'you' || c?.who === 'friend';
  const advHearts = (n, max, who) => el('span', { class: 'adv-hearts', 'aria-label': `${who ? `${who}: ` : ''}${n} of ${max} hearts`, text: hearts(n, max) });
  // 1.5.204: the picture behind the story comes from your other Bob as a data: address (net.media), once per picture.
  function advBackdrop(g) {
    const sc = g.scenes[g.scenes.length - 1], key = g.kind === 'fight' ? 'fight' : g.kind === 'talk' ? 'talk' : 'place';
    const url = (g.extras?.scenePics && sc?.pic) || g.props?.[`picture:${key}`] || g.props?.['picture:place'] || '';
    if (!url) return '';
    if (adv.media.has(url)) return adv.media.get(url);
    adv.media.set(url, '');
    phone('net.media', { address: adv.base.replace('http://', ''), path: url }).then((data) => { if (data) { adv.media.set(url, data); advDraw(); } }).catch(() => {});
    return '';
  }
  // 1.5.206 A portrait painted on your other Bob, fetched once like the backdrop.
  function advPortrait(g, c) {
    const url = g.props?.[`portrait:${c.id}`];
    if (!url) return '';
    if (adv.media.has(url)) return adv.media.get(url);
    adv.media.set(url, '');
    phone('net.media', { address: adv.base.replace('http://', ''), path: url }).then((data) => { if (data) { adv.media.set(url, data); advDraw(); } }).catch(() => {});
    return '';
  }
  function advTable(g) {
    const v = adv.v;
    const busy = v.busy === 'prep' && g.prep ? '' : v.busy === 'gm' ? '🎲 The game master is thinking…' : v.busy === 'player' ? `${g.party[g.turn]?.name || 'A Bob'} is deciding…` : '';
    const scene = g.scenes[g.scenes.length - 1];
    const humans = g.party.filter(advHuman);
    const bg = advBackdrop(g);
    const hasSound = g.extras?.music || g.extras?.sounds || g.extras?.voice;
    const top = el('div', { class: 'box' }, el('div', { class: 'title', text: g.title }),
      el('p', { class: 'help-line', text: `${g.settingText}${scene ? ` · Scene ${scene.n}: ${scene.title}` : ''} · round ${g.round}${g.coins !== null && g.coins !== undefined ? ` · 🪙 ${g.coins}` : ''}${g.difficulty && g.difficulty !== 'normal' ? ` · ${v.difficulties?.[g.difficulty]?.name || ''}` : ''}` }),
      el('div', { class: 'btns' },
        g.status === 'playing' ? el('button', { text: '⏸ Pause', onclick: () => { advFxStop(); advCall('/api/adventure/pause', {}); } }) : g.status === 'paused' ? el('button', { class: 'main', text: '▶ Resume', onclick: () => advCall('/api/adventure/resume', {}) }) : null,
        hasSound ? el('button', { 'aria-pressed': String(adv.hush), text: adv.hush ? '🔇 Quiet' : '🔊 Sound', onclick: () => { adv.hush = !adv.hush; if (adv.hush) advFxStop(); advDraw(); advFx(); } }) : null,
        el('button', { text: '📓 Journal', 'aria-pressed': String(adv.journal), onclick: () => { adv.journal = !adv.journal; advDraw(); } }),
        el('button', { text: '📖 Characters', onclick: () => advCharsOpen('party') }),
        g.map ? el('button', { text: '🗺 Map', 'aria-pressed': String(adv.mapOpen), onclick: () => { adv.mapOpen = !adv.mapOpen; advDraw(); } }) : null,
        el('button', { text: '📋 Rules', 'aria-pressed': String(adv.rulesOpen), onclick: () => { adv.rulesOpen = !adv.rulesOpen; advDraw(); } }),
        g.status === 'over' ? el('button', { text: '📕 Storybook', onclick: () => advBook(g.id) }) : null,
        el('button', { text: g.status === 'over' ? 'Close' : '🏁 End game', onclick: async (e) => { const t = e.currentTarget; if (g.status !== 'over' && !t.dataset.sure) { t.dataset.sure = '1'; t.textContent = 'End this game? It stays under Continue. Tap again to end it.'; return; } advFxStop(); await advCall('/api/adventure/end', { keep: true }); adv.players = null; advLoad(); } })),
      // 1.5.204 Play as: with friends at the table, each phone can play just its own seat.
      humans.length > 1 ? el('label', { class: 'field', text: 'This phone plays' }) : null,
      humans.length > 1 ? advSelect({ '': 'Everyone at the table here', ...Object.fromEntries(humans.map((c) => [c.id, c.name])) }, adv.seat, 'This phone plays', (x) => { adv.seat = x; try { localStorage.setItem('bob-adv-seat', x); } catch {} advDraw(); }) : null);
    const open = (g.quests || []).filter((q) => !q.done), done = (g.quests || []).filter((q) => q.done);
    const journal = adv.journal ? el('div', { class: 'box' },
      el('strong', { text: '📜 Quest log' }),
      open.length || done.length ? el('ul', { class: 'adv-quests' }, open.map((q) => el('li', { text: `☐ ${q.text}` })), done.map((q) => el('li', { class: 'dim', text: `☑ ${q.text} (done)` }))) : el('p', { class: 'help-line', text: 'Nothing on it yet. The game master adds what the party sets out to do.' }),
      el('strong', { text: '📚 World book' }),
      Object.keys(ADV.world).some((k) => (g.world?.[k] || []).length)
        ? Object.keys(ADV.world).filter((k) => (g.world?.[k] || []).length).map((k) => el('p', { class: 'help-line', text: `${ADV.world[k]}: ${g.world[k].map((e) => (e.note ? `${e.name} (${e.note})` : e.name)).join('; ')}` }))
        : el('p', { class: 'help-line', text: 'Empty so far. The game master writes down people, places, promises and open threads as the story goes.' }),
      el('strong', { text: 'The story so far' }), el('p', { text: g.summary || 'Nothing written down yet; the game master sums things up every three scenes.' }),
      humans.map((c) => el('p', { class: 'help-line', text: `${c.name}: Might ${c.stats.might} · Wits ${c.stats.wits} · Charm ${c.stats.charm} · Luck ${c.stats.luck}${c.items?.length ? ` · 🎒 ${c.items.join(', ')}` : ''}${c.spells?.length ? ` · ✨ ${c.spells.join(', ')}` : ''}${c.tricks?.length ? ` · 🃏 ${c.tricks.join(', ')}` : ''}${c.gains?.length ? ` · ⭐ ${c.gains.join(', ')}` : ''}${advBadges(c)}` })),
      g.scenes.length ? el('p', { class: 'help-line', text: g.scenes.map((s) => `Scene ${s.n}: ${s.title}`).join(' · ') }) : null) : null;
    const prep = g.prep ? el('div', { class: 'note adv-prep', role: 'status' }, el('span', { text: `🎨 Setting the table: ${g.prep.what || 'getting ready'} (${Math.min(g.prep.done + 1, g.prep.total)} of ${g.prep.total})` }), el('button', { text: 'Skip the rest', onclick: () => advCall('/api/adventure/skip', {}) })) : null;
    const party = el('div', { class: 'adv-party', 'aria-label': 'The party' }, g.party.map((c, i) => el('div', { class: `adv-member${i === g.turn && g.status === 'playing' ? ' turn' : ''}${c.out ? ' out' : ''}`, title: c.trait || '' },
      advPortrait(g, c) ? el('img', { class: 'adv-portrait', src: advPortrait(g, c), width: 32, height: 32, alt: '' }) : advHuman(c) && c.look ? advFace(c.look, 32) : null,
      el('strong', { text: c.name }), el('span', { class: 'dim small', text: `${c.className}${c.who === 'you' ? ' · you' : c.who === 'friend' ? ' · a friend' : ''}${c.gains?.length ? ` · ⭐${c.gains.length}` : ''}${(c.badges || []).length ? ` · 🏅${c.badges.length}` : ''}` }),
      advHearts(c.hearts, c.max || 5, c.name),
      c.out ? el('span', { class: 'badge quiet', text: 'out' }) : i === g.turn && g.status === 'playing' ? el('span', { class: 'badge', text: 'turn' }) : null)));
    const foes = (g.foes || []).length ? el('div', { class: 'adv-party adv-foes', 'aria-label': 'Enemies' }, g.foes.map((f) => el('div', { class: `adv-member${f.hearts ? '' : ' out'}${adv.hit.has(f.id) ? ' hit' : ''}` },
      advFace(f.look, 32), el('strong', { text: f.name }), advHearts(f.hearts, f.max, f.name), f.hearts ? null : el('span', { class: 'badge quiet', text: 'down' })))) : null;
    const log = el('div', { class: 'adv-log', id: 'adv-log' }, g.log.map((l) => {
      if (l.who === 'gm') return el('div', { class: 'adv-gm' }, el('span', { class: 'adv-who', text: `🎲 Game master${l.recap ? ' · Last time' : ''}` }), el('div', { html: L.markdown(l.text || '') }));
      if (l.who === 'ooc') return el('div', { class: 'adv-gm adv-ooc' }, el('span', { class: 'adv-who', text: `❓ You asked: ${l.q || ''}` }), el('div', { html: L.markdown(l.text || '') }));
      if (l.who === 'app') return el('p', { class: `note${l.reward ? ' adv-reward' : ''}`, text: l.text || '' });
      const who = g.party.find((c) => c.id === l.id);
      return el('div', { class: `adv-turn${l.who === 'you' ? ' you' : ''}` }, el('span', { class: 'adv-who', text: `${l.name || ''}${l.by === 'net' ? ' · his own Bob' : l.who === 'player' ? ' · played by the game master' : who?.who === 'friend' ? ' · a friend' : ''}` }), el('p', { text: l.text || '' }), l.dice ? el('p', { class: 'adv-dice', text: `🎲 ${l.dice}` }) : null);
    }), el('div', { class: 'adv-live hidden', id: 'adv-live' }));
    const fate = v.fate ? el('div', { class: 'card' }, el('div', { class: 'q' }, el('strong', { text: `${v.fate.name} is at zero hearts.` }), el('div', { text: 'Your call.' })),
      el('div', { class: 'row' }, el('button', { text: 'Go out in style', onclick: () => { adv.v.fate = null; advCall('/api/adventure/fate', { choice: 'style' }); } }), el('button', { class: 'main', text: 'Wake up captured', onclick: () => { adv.v.fate = null; advCall('/api/adventure/fate', { choice: 'captured' }); } }))) : null;
    // 1.5.206 Take that back: a few seconds before the dice roll.
    const tb = v.takeBack && g.status === 'playing' && (!adv.seat || adv.seat === v.takeBack.id) ? el('div', { class: 'card', role: 'status' }, el('div', { class: 'q' }, el('strong', { text: 'The dice roll in a moment.' }), el('div', { class: 'help-line', text: 'Picked the wrong card?' })),
      el('div', { class: 'btns' }, el('button', { text: '↩ Take that back', onclick: () => advCall('/api/adventure/takeback', { seat: adv.seat || '' }) }), el('button', { class: 'main', text: '🎲 Roll now', onclick: () => advCall('/api/adventure/takeback', { seat: adv.seat || '', now: true }) }))) : null;
    // 1.5.206 The map that grows, the rules card, the riddle, the shop and secret notes.
    const mapBox = adv.mapOpen && g.map?.nodes?.length && AT ? el('div', { class: 'box adv-mapbox' }, el('strong', { text: '🗺 Map' }), el('p', { class: 'help-line', text: 'The ringed place is where the party is; dashed lines are the ways on.' }), el('div', { html: AT.mapSvg(g.map, { exits: g.exits || [] }) })) : null;
    const rulesBox = adv.rulesOpen && AT ? el('div', { html: AT.rulesCard({ rules: g.rules, difficulty: g.difficulty, names: { rules: v.rules, difficulties: v.difficulties } }) }) : null;
    const wrap = el('div', { class: `adv-table${bg ? ' adv-has-bg' : ''}` }, top, journal, mapBox, rulesBox, prep, party, foes, log, busy ? el('p', { class: 'note', text: busy }) : null, fate, tb, advRiddle(g), g.status === 'playing' ? advHand(g) : null, advShop(g), advNote(g), adv.msg ? el('p', { class: 'note bad', role: 'alert', text: adv.msg }) : null);
    if (bg) wrap.style.setProperty('--adv-bg', `url("${bg}")`);
    return [wrap];
  }
  // 1.5.206 Badges, the riddle, the shop and secret notes. Riddles, buying and notes don't use the turn.
  const advBadges = (c) => { const l = (c.badges || []).map((id) => adv.v?.badges?.[id]).filter(Boolean); return l.length ? ` · 🏅 ${l.map((b) => `${b.icon} ${b.name}`).join(', ')}` : ''; };
  function advRiddle(g) {
    const r = g.riddle; if (!r?.open || g.status !== 'playing') return null;
    const box = el('input', { type: 'text', maxlength: 80, 'aria-label': 'Your answer', placeholder: 'Your answer', oninput: (e) => { adv.riddle = e.target.value; } }); box.value = adv.riddle || '';
    return el('div', { class: 'card', role: 'region', 'aria-label': 'Riddle' }, el('div', { class: 'q' }, el('strong', { text: `🧩 ${r.ask}` }), el('div', { class: 'help-line', text: `${r.left} tr${r.left === 1 ? 'y' : 'ies'} left. The app checks the answer; the game master doesn't know it.` })), box,
      el('div', { class: 'btns' }, el('button', { class: 'main', text: 'Answer', onclick: () => { const answer = box.value.trim(); if (!answer) return; adv.riddle = ''; advCall('/api/adventure/riddle', { answer, seat: adv.seat || '' }); } }),
        el('button', { text: 'Give up', onclick: (e) => { const t = e.currentTarget; if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = 'Give up? Tap again: the answer is shown.'; return; } adv.riddle = ''; advCall('/api/adventure/riddle', { giveUp: true, seat: adv.seat || '' }); } })));
  }
  function advShop(g) {
    if (!g.shop || g.status !== 'playing') return null;
    return el('div', { class: 'box' }, el('strong', { text: '🪙 For sale here' }), el('p', { class: 'help-line', text: `The party has ${g.coins} coin${g.coins === 1 ? '' : 's'}. Buying doesn't use a turn.` }),
      el('div', { class: 'adv-cards' }, Object.entries(g.shop).map(([item, price]) => el('button', { class: 'adv-card', disabled: price > g.coins, onclick: () => advCall('/api/adventure/buy', { item, seat: adv.seat || '' }) }, el('span', { text: item }), el('span', { class: 'dim small', text: `${price} coin${price === 1 ? '' : 's'}` })))));
  }
  function advNote(g) {
    if (!g.rules?.secrets || g.status !== 'playing') return null;
    const seat = adv.seat || g.party.find((c) => c.who === 'you')?.id;
    const mine = (g.secrets || []).filter((x) => x.id === seat);
    if (!adv.noteOpen) return el('div', { class: 'btns' }, el('button', { text: '🤫 Secret note', onclick: () => { adv.noteOpen = true; advDraw(); } }), mine.length ? el('span', { class: 'help-line', text: `Your notes: ${mine.map((x) => `“${x.text}”`).join(' · ')}` }) : null);
    const box = el('textarea', { rows: 2, maxlength: 300, 'aria-label': 'Your secret note', placeholder: "I pocket the ring while nobody's looking.", oninput: (e) => { adv.note = e.target.value; } }); box.value = adv.note || '';
    return el('div', { class: 'box' }, el('label', { class: 'field', text: '🤫 A secret note to the game master' }), el('p', { class: 'help-line', text: "The other players don't see it, and it doesn't use your turn." }), box,
      el('div', { class: 'btns' }, el('button', { class: 'main', text: 'Pass the note', onclick: () => { const text = box.value.trim(); if (!text) return; adv.note = ''; adv.noteOpen = false; advCall('/api/adventure/secret', { text, seat: adv.seat || '' }); } }), el('button', { text: 'Never mind', onclick: () => { adv.noteOpen = false; advDraw(); } })));
  }
  // Your hand: the cards, a second card for the ones that need details (with ← Back), then the flair box; or say it
  // your way, or ask the game master. With Play as set, only that character's turns show here.
  function advHand(g) {
    const v = adv.v; if (!v.waitingFor) return null;
    const me = g.party.find((c) => c.id === v.waitingFor), p = adv.picked;
    if (adv.seat && adv.seat !== v.waitingFor && g.party.some((c) => c.id === adv.seat)) return el('p', { class: 'note', text: `It's ${me?.name || 'someone else'}'s turn, on another screen.` });
    if (p && p.card && !p.done) {
      const sec = g.second?.[p.card];
      if (sec && !p.pick && !p.skipSecond) {
        return el('div', { class: 'card' }, el('div', { class: 'q' }, el('strong', { text: `${ADV.icons[p.card]} ${ADV.names[p.card]}: ${sec.ask || ''}` })),
          el('div', { class: 'adv-cards' }, (sec.choices || []).map((c) => el('button', { class: 'adv-card', text: c, onclick: () => { adv.picked = { ...p, pick: c }; advDraw(); } })),
            el('button', { class: 'adv-card other', text: sec.free || 'Something else', onclick: () => { adv.picked = { ...p, pick: '', skipSecond: true }; advDraw(); } })),
          el('div', { class: 'btns' }, el('button', { text: '← Back', onclick: () => { adv.picked = null; advDraw(); } })));
      }
      const up = (g.foes || []).filter((f) => f.hearts > 0);
      const flair = el('textarea', { rows: 2, maxlength: 400, 'aria-label': 'How does it play out?', placeholder: p.card === 'other' ? 'Say what you do…' : 'Add some flair…' });
      return el('div', { class: 'card' }, el('div', { class: 'q' }, el('strong', { text: `${ADV.icons[p.card]} ${ADV.names[p.card]}${p.pick ? ` (${p.pick})` : ''}` }), el('span', { class: 'dim small', text: ` rolls ${ADV.stats[p.card]}${g.odds?.[p.card] ? `: ${g.odds[p.card].words}. A good line adds +2.` : ''}` })),
        p.card === 'attack' && up.length ? el('label', { class: 'field', text: 'Aim at' }) : null,
        p.card === 'attack' && up.length ? advChips(Object.fromEntries(up.map((f) => [f.name, `${f.name} ${hearts(f.hearts, f.max)}`])), p.target || up[0].name, 'Aim at', (x) => { adv.picked = { ...p, target: x }; advDraw(); }) : null,
        el('label', { class: 'field', text: 'How does it play out?' }), el('p', { class: 'help-line', text: 'Optional. A good line earns +2.' }), flair,
        el('div', { class: 'btns' }, el('button', { class: 'main', text: '🎲 Roll it', onclick: () => advGo(flair.value) }), el('button', { text: 'Skip the flair', onclick: () => advGo('') }),
          el('button', { text: '← Back', onclick: () => { adv.picked = (p.pick || p.skipSecond) && g.second?.[p.card] ? { card: p.card } : null; advDraw(); } })));
    }
    const say = el('textarea', { rows: 2, maxlength: 400, 'aria-label': 'Say what you do', placeholder: 'I kick the table over and dive behind it…', oninput: (e) => { adv.say = e.target.value; } });
    say.value = adv.say || '';
    const ask = el('input', { type: 'text', maxlength: 300, 'aria-label': 'Your question', placeholder: 'What did the innkeeper say about the well?' });
    return el('div', { class: 'card' }, el('div', { class: 'q' }, el('strong', { text: `${me?.name || 'Your'}'s turn.` }), me?.who === 'friend' ? el('span', { class: 'badge quiet', text: 'a friend' }) : null, el('div', { class: 'help-line', text: "Pick a card; the app rolls for you. Cards that don't fit this scene are left out." })),
      el('div', { class: 'adv-cards' }, (g.cards || []).map((c) => el('button', { class: `adv-card${c === 'other' ? ' other' : ''}`, onclick: () => { adv.picked = { card: c }; advDraw(); } },
        el('span', { class: 'adv-ico', text: ADV.icons[c] || '' }), el('span', { text: ADV.names[c] || c }), el('span', { class: 'dim small', text: `${ADV.stats[c] || ''}${g.second?.[c] ? ' ›' : ''}` }),
        g.odds?.[c] ? el('span', { class: 'dim small', 'aria-label': g.odds[c].words, text: `${g.odds[c].need > 20 ? '—' : `${g.odds[c].need}+`} · ${g.odds[c].hit}%` }) : null)),
        g.breath ? el('button', { class: 'adv-card', title: 'Spend this turn to get one heart back. Once a scene, no roll.', onclick: () => { adv.picked = { card: 'breath', done: true }; advCall('/api/adventure/act', { card: 'breath', seat: adv.seat || '' }); } }, el('span', { class: 'adv-ico', text: '🫁' }), el('span', { text: 'Catch your breath' }), el('span', { class: 'dim small', text: '+1 heart, no roll' })) : null),
      el('p', { class: 'help-line', text: 'The number on a card is what the die needs for a hit, and about how likely that is (plot armour counted in).' }),
      el('label', { class: 'field', text: 'Or say it your way' }), el('p', { class: 'help-line', text: 'Type what you do; the words decide which stat rolls.' }), say,
      el('div', { class: 'btns' },
        el('button', { class: 'main', text: '🎲 Do it', onclick: async () => { const words = say.value.trim(); if (!words) { adv.msg = 'Say what you do first.'; advDraw(); return; } adv.say = ''; adv.picked = { card: 'say', done: true }; await advCall('/api/adventure/act', { card: 'say', words, seat: adv.seat || '' }); } }),
        el('button', { text: '🎤 Speak it', onclick: () => phone('speech.listen').then((t) => { if (t) { adv.say = `${adv.say ? `${adv.say} ` : ''}${t}`.slice(0, 400); advDraw(); } }).catch((e) => { adv.msg = e.message; advDraw(); }) })),
      v.asking ? el('p', { class: 'note', text: '❓ The game master is answering…' }) : adv.askOpen
        ? el('div', {}, el('label', { class: 'field', text: 'Ask the game master' }), el('p', { class: 'help-line', text: "Out of character, and it doesn't use your turn: a recap, a rule, what's in the room." }), ask,
          el('div', { class: 'btns' }, el('button', { class: 'main', text: 'Ask', onclick: async () => { const q = ask.value.trim(); if (!q) return; adv.askOpen = false; await advCall('/api/adventure/ask', { q }); } }), el('button', { text: 'Never mind', onclick: () => { adv.askOpen = false; advDraw(); } })))
        : el('div', { class: 'btns' }, el('button', { text: '❓ Ask the game master', onclick: () => { adv.askOpen = true; advDraw(); } })));
  }
  // 1.5.206 The storybook: the story and its pictures as one page, fetched from your other Bob and shown here.
  async function advBook(id) {
    const b = advBob(); if (!b) return;
    try { const r = await phone('net.get', { address: b.address, path: `/api/adventure/storybook/${encodeURIComponent(id)}` }); if (r.status >= 400) throw new Error("That storybook isn't there."); adv.book = r.body || ''; adv.msg = ''; } catch (e) { adv.msg = e.message; }
    advDraw();
  }
  async function advGo(flair) {
    const p = adv.picked, g = adv.v?.game; adv.picked = { ...p, done: true };
    const target = p.card === 'attack' ? p.target || (g?.foes || []).find((f) => f.hearts > 0)?.name || '' : '';
    await advCall('/api/adventure/act', { card: p.card, pick: p.pick || '', flair: String(flair || '').slice(0, 400), target, seat: adv.seat || '' });
  }
  // 1.5.204 Table extras on the phone: the die and the sounds (BobTableFx, the PC's own file), the music and the
  // pictures fetched from your other Bob, and the phone's own voice reading the game master's new words.
  const FX = globalThis.BobTableFx;
  const advSounds = FX ? FX.createSounds() : null, advMusic = FX ? FX.createMusic() : null;
  function advFxStop() { advMusic?.stop(); phone('speech.quiet').catch(() => {}); }
  function advFx() {
    const g = adv.v?.game, x = g?.extras || {};
    if (!g || g.status !== 'playing' || !advOpen()) { advMusic?.stop(); return; }
    advSounds?.setOn(!adv.hush);
    if (x.music && !adv.hush && !g.prep) {
      const url = g.props?.[`music:${g.kind === 'fight' ? 'fight' : 'calm'}`] || g.props?.['music:calm'];
      if (url && adv.media.get(url)) advMusic?.play(adv.media.get(url));
      else if (url && !adv.media.has(url)) { adv.media.set(url, ''); phone('net.media', { address: adv.base.replace('http://', ''), path: url }).then((d) => { if (d) { adv.media.set(url, d); advFx(); } }).catch(() => {}); }
    } else advMusic?.stop();
    const lines = g.log.filter((l) => l.who === 'gm' || l.who === 'ooc');
    if (adv.spoken !== g.id) { adv.spoken = g.id; adv.spokenN = lines.length; return; }
    if (x.voice && !adv.hush && lines.length > adv.spokenN) phone('speech.say', { text: FX ? FX.forSpeech(lines.slice(adv.spokenN).map((l) => l.text).join(' ')) : plain(lines[lines.length - 1].text) }).catch(() => {});
    adv.spokenN = lines.length;
  }
  function advRollFx(ev) {
    const x = adv.v?.game?.extras || {};
    if (x.sounds && !adv.hush && advSounds) { advSounds.play('dice'); setTimeout(() => advSounds.play(ev.roll?.outcome === 'miss' ? 'miss' : ev.card === 'magic' ? 'spell' : ev.roll?.outcome === 'cost' ? 'cost' : 'hit'), x.dice ? 750 : 250); }
    if (x.dice && ev.roll && FX) FX.rollDie(document.body, { die: ev.roll.die, natural: ev.roll.natural, outcome: ev.roll.outcome, label: ev.name, still: Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) });
    if (ev.hit?.id) { adv.hit.add(ev.hit.id); const f = adv.v?.game?.foes?.find((y) => y.id === ev.hit.id); if (f) f.hearts = ev.hit.hearts; advDraw(); setTimeout(() => { adv.hit.delete(ev.hit.id); advDraw(); }, 1200); }
  }

  // ---------- 🧩 Games: small games your other Bob plays with you (the app there runs the game; the phone draws the board) ----------
  // The phone brain is never used for a game. Nothing starts until you press ▶ Start.
  const GAMES = {
    order: ['twenty', 'hangman', 'ladder', 'letters', 'story', 'four', 'fleet', 'liar', 'trivia', 'chess', 'sudoku', 'crossword', 'grid', 'noughts', 'codes', 'riddles'],
    faces: ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'],
    shelves: { any: 'Any shelf', animals: 'Animals', food: 'Food and drink', house: 'Around the house', outside: 'Out of doors', jobs: 'Jobs people do', moves: 'Things that move' },
    rows: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']
  };
  const gam = { v: null, msg: '', live: '', base: null, timer: null, last: '', draft: '', opts: { role: 'guess', shelf: 'any', together: false, bobStarts: false, fourBob: false, liarBob: false, wild: true, withBobs: false, level: {}, strength: 2, colour: 'w', bobPlays: true, nLevel: 'easy', codeRole: 'break', two: false, p1: '', p2: '' }, pick: '', cell: -1, code: [] };
  // 1.5.206: what ▶ Start (or 📅 Today's puzzle) sends for a game.
  const gamStart = (kind, daily = false) => { const o = gam.opts; gam.pick = ''; gam.cell = -1; gam.code = []; return gamCall('/api/games/start', { kind, shelf: o.shelf, together: o.together, bobStarts: kind === 'four' ? o.fourBob : kind === 'liar' ? o.liarBob : o.bobStarts, level: kind === 'noughts' ? o.nLevel : o.level[kind] || 'normal', wild: o.wild, withBobs: o.withBobs, daily, strength: Number(o.strength), colour: o.colour, bobPlays: o.bobPlays, role: kind === 'codes' ? o.codeRole : o.role, ...(o.two && (gam.v?.twoPlayer || []).includes(kind) ? { players: [o.p1, o.p2] } : {}) }); };
  const gamOpen = () => !$('games').classList.contains('hidden');
  // ---- 1.5.125 🧰 Chest: the newest things your other Bob made, as little pictures with names (his Made by Bob list).
  // The pictures come small from /api/thumb (made once on your other replicant matrix, kept there); a tap shows the thing
  // itself with Save to this phone. Nothing is kept on the phone unless you save it.
  const chest = { open: null }; // the item being shown big, or null
  async function drawChest() {
    const body = $('chest-body'), b = advBob();
    body.textContent = '';
    if (!b) { body.append(el('p', { class: 'help-line', text: "No Bob on your Bob-Net is reachable, and the chest lives on your other replicant matrix: everything he makes is there. Get him on Tailscale and come back." })); return; }
    body.append(el('p', { class: 'dim', text: 'Opening the chest…' }));
    let items = [];
    try { items = await advApi('/api/made?limit=24'); } catch (e) { body.textContent = ''; body.append(el('p', { class: 'help-line', text: `I couldn't open the chest: ${e.message}` })); return; }
    body.textContent = '';
    body.append(el('p', { class: 'help-line', text: `What ${b.name} has made, newest first. Tap one to see it here; Save to this phone keeps a copy. To change the folder new things are saved in, open Settings, Save folder, on your other replicant matrix.` }));
    if (!items.length) { body.append(el('p', { class: 'dim', text: 'Empty so far. Pictures, clips, songs and files he makes land here.' })); return; }
    const addr = b.address;
    const grid = el('div', { class: 'chest-grid', role: 'list', 'aria-label': 'What Bob made, newest first' });
    for (const x of items) {
      const kind = x.kind === 'text' ? 'document' : x.kind || 'file';
      const name = x.title || x.name || '';
      const icon = { image: '🖼️', video: '🎞️', audio: '🔊', document: '📄', model: '🧊', folder: '📁' }[kind] || '📦';
      const pic = el('div', { class: 'chest-pic', 'aria-hidden': 'true', text: icon });
      const tile = el('button', { class: 'chest-item', role: 'listitem', 'aria-label': `Open ${name}: ${kind === 'image' ? 'picture' : kind === 'video' ? 'clip' : kind === 'audio' ? 'sound' : kind === 'model' ? '3D model' : kind}`, onclick: () => { chest.open = chest.open === x ? null : x; drawChestBig(body, addr); } }, pic, el('span', { class: 'chest-name', text: name }));
      grid.append(tile);
      if (kind === 'image' || kind === 'video') {
        const thumbPath = x.url && x.url.startsWith('/api/file?') ? `/api/thumb?path=${encodeURIComponent(new URL(x.url, 'http://x').searchParams.get('path') || '')}` : `/api/thumb?path=${encodeURIComponent(x.url || '')}`;
        phone('net.media', { address: addr, path: thumbPath }).then((data) => { if (data) pic.replaceWith(el('img', { class: 'chest-pic', src: data, alt: '' })); }).catch(() => {});
      }
    }
    body.append(grid, el('div', { id: 'chest-big' }));
  }
  function drawChestBig(body, addr) {
    const box = body.querySelector('#chest-big'); if (!box) return;
    box.textContent = '';
    const x = chest.open; if (!x) return;
    const kind = x.kind === 'text' ? 'document' : x.kind || 'file';
    box.append(el('h3', { text: x.title || x.name || '' }));
    if (['image', 'video', 'audio', 'model'].includes(kind) && x.url) box.append(mediaNode({ kind, url: x.url, base: `http://${addr}`, name: x.name || '' }));
    else box.append(el('p', { class: 'help-line', text: 'I can\'t show this kind of file on the phone. It\'s in Made by Bob on your other replicant matrix.' }));
    box.scrollIntoView({ block: 'nearest' });
  }

  function drawGames() {
    const body = $('games-body'), b = advBob();
    gam.base = b ? b.base : null; gam.last = '';
    body.textContent = '';
    if (!b) { body.append(el('p', { class: 'help-line', text: "No Bob on your Bob-Net is reachable, and the games live on your other replicant matrix: get him on Tailscale and come back. The phone brain doesn't play these." })); return; }
    body.append(el('p', { class: 'dim', text: 'Getting the games down…' }));
    gamLoad();
  }
  async function gamLoad() {
    try { gam.v = await advApi('/api/games'); gam.last = JSON.stringify(gam.v); gam.msg = ''; } catch (e) { gam.msg = e.message; }
    gamDraw();
    clearTimeout(gam.timer); gam.timer = setTimeout(gamTick, gam.v?.busy ? 2000 : 5000);
  }
  async function gamTick() {
    if (!gamOpen()) return;
    try {
      const v = await advApi('/api/games'); const key = JSON.stringify(v);
      if (key !== gam.last) { gam.last = key; if (v.game?.id !== gam.v?.game?.id) gam.draft = ''; gam.v = v; gam.live = ''; gamDraw(); }
    } catch (e) { if (!gam.v) { gam.msg = e.message; gamDraw(); } }
    clearTimeout(gam.timer); gam.timer = setTimeout(gamTick, gam.v?.busy ? 2000 : 5000);
  }
  // A refused move comes back as 409 with a plain line; nothing is lost and the box keeps your words.
  async function gamCall(path, data) {
    try { const out = await advApi(path, data); if (out && 'game' in out) { gam.v = { ...gam.v, ...out }; gam.last = JSON.stringify(gam.v); } gam.msg = ''; gam.draft = ''; gam.live = ''; }
    catch (e) { gam.msg = e.message; }
    gamDraw();
  }
  const gamAct = (data) => gamCall('/api/games/act', data);
  function onGamEvent(base, ev) {
    if (!gamOpen() || base !== gam.base) return;
    if (ev.ev === 'state') { const { type, ev: kind, ...rest } = ev; if (rest.game?.id !== gam.v?.game?.id) gam.draft = ''; gam.v = { ...gam.v, ...rest }; gam.last = JSON.stringify(rest); gam.live = ''; gamDraw(); return; }
    if (ev.ev === 'token') { gam.live += ev.text || ''; const l = $('gam-live'); if (l) { l.classList.remove('hidden'); l.textContent = ''; l.append(el('span', { class: 'adv-who', text: 'Bob' }), el('p', { text: gam.live })); l.scrollIntoView({ block: 'end' }); } return; }
    if (ev.ev === 'announce') { const l = $('gam-live'); if (l) { l.classList.remove('hidden'); l.textContent = ''; l.append(el('p', { class: 'note', text: ev.text || '' })); } }
  }
  function gamDraw() {
    if (!gamOpen()) return;
    const body = $('games-body'); body.textContent = '';
    const v = gam.v;
    if (!v) { body.append(el('p', { class: 'note bad', role: 'alert', text: gam.msg || 'Nothing yet.' })); return; }
    body.append(...(v.game ? gamBoard(v.game) : gamShelf()).flat().filter(Boolean));
    const log = $('gam-log'); if (log) log.scrollTop = log.scrollHeight;
    if (gam.live) { const l = $('gam-live'); if (l) { l.classList.remove('hidden'); l.append(el('span', { class: 'adv-who', text: 'Bob' }), el('p', { text: gam.live })); } }
  }
  // ---- the shelf ----
  function gamShelf() {
    const v = gam.v, o = gam.opts, info = v.games || {};
    const chips = (pairs, cur, label, onpick) => el('div', { class: 'chips', role: 'radiogroup', 'aria-label': label }, pairs.map(([id, n]) => el('button', { class: `chip${String(cur) === String(id) ? ' on' : ''}`, role: 'radio', 'aria-checked': String(String(cur) === String(id)), text: n, onclick: () => onpick(id) })));
    const row = (kind, options) => {
      const g = info[kind] || {};
      return el('div', { class: 'box' }, el('div', { class: 'title' }, el('span', { text: g.icon || '' }), el('span', { text: g.name || kind })),
        el('p', { class: 'help-line', text: g.what || '' }), options,
        (v.twoPlayer || []).includes(kind) ? gamTwo() : null,
        (v.hasLevel || []).includes(kind) ? chips(Object.entries(v.levels || {}), o.level[kind] || 'normal', 'How hard', (id) => { o.level[kind] = id; gamDraw(); }) : null,
        el('div', { class: 'btns' }, el('button', { class: 'main', text: '▶ Start', disabled: Boolean(v.refusal), onclick: () => gamStart(kind) }),
          (v.hasDaily || []).includes(kind) ? el('button', { text: "📅 Today's puzzle", disabled: Boolean(v.refusal || v.daily?.[kind]?.today), onclick: () => gamStart(kind, true) }) : null),
        (v.hasDaily || []).includes(kind) ? el('p', { class: 'help-line', text: dailyLine(v.daily?.[kind] || {}) }) : null);
    };
    const dailyLine = (d) => `${d.today ? `${d.today === 'won' ? 'Solved today.' : 'Played today.'} A new one comes tomorrow.` : 'The same puzzle for everyone with Bob today.'}${d.streak ? ` ${d.streak} day${d.streak === 1 ? '' : 's'} in a row.` : ''}${d.best ? ` Best ${d.best}.` : ''}`;
    const tick = (label, on, set, disabled = false) => el('label', { class: 'field' }, el('input', { type: 'checkbox', checked: on, disabled, onchange: (e) => set(e.target.checked) }), el('span', { text: ` ${label}` }));
    const shelfSel = el('select', { 'aria-label': 'Shelf', onchange: (e) => { o.shelf = e.target.value; } });
    for (const [id, n] of Object.entries(GAMES.shelves)) shelfSel.append(el('option', { value: id, selected: o.shelf === id, text: n }));
    const scores = v.scores || {}, played = GAMES.order.filter((k) => scores[k]?.played);
    return [
      v.refusal ? el('p', { class: 'note bad', text: v.refusal }) : null,
      el('p', { class: 'help-line', text: "Pick a game. The app on your other replicant matrix runs it: it picks the secret word, checks every guess, counts the lives and keeps the score. His quick brain only talks. Nothing loads until you press Start, and the brain is let go when the game ends. The phone brain doesn't play these." }),
      row('twenty', chips([['guess', 'I think, you guess'], ['think', 'You think, I guess']], o.role, 'Who guesses', (id) => { o.role = id; gamDraw(); })),
      row('hangman', el('div', {}, el('label', { class: 'field', text: 'Shelf' }), shelfSel)),
      row('ladder', chips([[false, 'You climb, I cheer'], [true, 'Climb together, turn about']], o.together, 'How to climb', (id) => { o.together = id; gamDraw(); })),
      row('letters', null),
      row('story', chips([[true, 'I open'], [false, 'You open']], o.bobStarts, 'Who opens', (id) => { o.bobStarts = id; gamDraw(); })),
      row('four', chips([[false, 'You go first'], [true, 'I go first']], o.fourBob, 'Who goes first', (id) => { o.fourBob = id; gamDraw(); })),
      row('fleet', null),
      row('liar', el('div', {}, chips([[false, 'You bid first'], [true, 'I bid first']], o.liarBob, 'Who bids first', (id) => { o.liarBob = id; gamDraw(); }), tick('Ones are wild', o.wild, (x) => { o.wild = x; }))),
      row('trivia', el('div', {}, tick('Ask the Bobs on my Bob-Net to play', o.withBobs, (x) => { o.withBobs = x; }, !v.bobNet), el('p', { class: 'help-line', text: v.bobNet ? 'Each one answers on his own replicant matrix; all he is sent is the question and the four choices.' : 'No Bobs on your Bob-Net list yet.' }))),
      row('chess', el('div', {}, chips([[1, 'Beginner'], [2, 'Casual'], [3, 'Club'], [4, 'Strong'], [5, 'Strongest']], o.strength, 'Strength', (id) => { o.strength = id; gamDraw(); }), chips([['w', 'White'], ['b', 'Black'], ['random', 'Either']], o.colour, 'Your colour', (id) => { o.colour = id; gamDraw(); }))),
      row('sudoku', null),
      row('crossword', null),
      row('grid', chips([[true, 'Bob hunts too'], [false, 'Just me']], o.bobPlays, 'Does Bob hunt too', (id) => { o.bobPlays = id; gamDraw(); })),
      row('noughts', el('div', {}, chips([['kid', 'Little one'], ['easy', 'Easy'], ['perfect', "Can't be beaten"]], o.nLevel, 'Bob plays', (id) => { o.nLevel = id; gamDraw(); }), chips([[false, 'You start'], [true, 'Bob starts']], o.bobStarts, 'Who starts', (id) => { o.bobStarts = id; gamDraw(); }))),
      row('codes', chips([['break', 'You break my code'], ['make', 'I break yours']], o.codeRole, 'Who breaks the code', (id) => { o.codeRole = id; gamDraw(); })),
      row('riddles', null),
      (v.stories || []).length ? el('p', { class: 'help-line', text: `${v.stories.length} kept stor${v.stories.length === 1 ? 'y' : 'ies'} on your other replicant matrix, under 🧩 Games there, ready to print.` }) : null,
      el('p', { class: 'help-line', text: 'New Hangman words and Twenty questions things from Bob are asked for on your other replicant matrix (🧩 Games there).' }),
      gam.msg ? el('p', { class: 'note bad', role: 'alert', text: gam.msg }) : null,
      played.length ? el('h3', { text: 'Scoreboard' }) : null,
      played.length ? el('table', { class: 'scores' }, el('tr', {}, ['Game', 'Played', 'You won', 'I won', 'Shared', 'Best run'].map((h) => el('th', { text: h }))),
        played.map((k) => { const s = scores[k]; return el('tr', {}, el('td', { text: `${info[k]?.icon || ''} ${info[k]?.name || k}` }), el('td', { text: String(s.played) }), el('td', { text: String(s.won) }), el('td', { text: String(s.lost) }), el('td', { text: String(s.drawn) }), el('td', { text: String(s.best) })); })) : null,
      played.length ? el('p', { class: 'help-line', text: 'Your best: fewest guesses, questions or steps to a win, and the longest story.' }) : null
    ];
  }
  // ---- a game ----
  function gamLog(g) {
    return el('div', { class: 'adv-log', id: 'gam-log' }, (g.log || []).map((l) => {
      if (l.who === 'app') return el('p', { class: 'note', text: l.text || '' });
      return el('div', { class: `adv-turn${l.who === 'you' ? ' you' : ''}` },
        el('span', { class: 'adv-who' }, el('span', { text: l.who === 'you' ? l.player || 'You' : 'Bob' }), l.hint ? el('span', { class: 'badge quiet', text: 'hint' }) : null, l.guess ? el('span', { class: 'badge quiet', text: 'a guess' }) : null),
        el('p', { text: l.text || '' }));
    }), el('div', { class: 'adv-live hidden', id: 'gam-live' }));
  }
  function gamBox(placeholder, label, onsend, extra = []) {
    const box = el('input', { type: 'text', placeholder, 'aria-label': label, value: gam.draft, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', oninput: (e) => { gam.draft = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); onsend(box.value); } } });
    return [box, el('div', { class: 'btns' }, el('button', { class: 'main', text: label, onclick: () => onsend(box.value) }), ...extra)];
  }
  function gamKeys(tried, hits, onkey, marks = {}) {
    return el('div', { class: 'keys' }, GAMES.rows.map((r) => el('div', { class: 'keyrow' }, [...r].map((k) => {
      const m = marks[k.toLowerCase()];
      return el('button', { class: `key${hits.has(k) || m === 'g' ? ' hit' : m === 'y' ? ' near' : tried.has(k) || m === 'b' ? ' tried' : ''}`, text: k, disabled: tried.has(k), onclick: () => onkey(k) });
    }))));
  }
  function gamBoard(g) {
    const v = gam.v, over = g.status === 'over';
    const tag = over ? (g.won === 'you' ? '🏆 Your point.' : g.won === 'bob' ? 'My point.' : g.won === 'both' ? 'A shared one.' : 'Unfinished.') : '';
    const top = el('div', { class: 'box' }, el('div', { class: 'title' }, el('span', { text: g.icon || '' }), el('span', { text: g.name || g.kind }), tag ? el('span', { class: 'badge', text: tag }) : null),
      el('div', { class: 'btns' }, over ? el('button', { class: 'main', text: 'Back to the games', onclick: () => gamCall('/api/games/close', {}) })
        : el('button', { text: '🏁 Stop', onclick: (e) => { const t = e.currentTarget; if (!t.dataset.sure) { t.dataset.sure = '1'; t.textContent = 'Stop this game? It counts as unfinished. Tap again to stop.'; return; } gamCall('/api/games/end', {}); } })));
    const busy = v.busy ? el('p', { class: 'note', text: 'Bob is thinking…' }) : null;
    const msg = gam.msg ? el('p', { class: 'note bad', role: 'alert', text: gam.msg }) : null;
    const plus = { chess: gamChess, sudoku: gamSudoku, crossword: gamCross, grid: gamGrid, noughts: gamNoughts, codes: gamCodes, riddles: gamRiddles };
    const play = g.carry ? gamCarry : { twenty: gamTwenty, hangman: gamHangman, ladder: gamLadder, letters: gamLetters, story: gamStory, four: gamFour, fleet: gamFleet, liar: gamLiar, trivia: gamTrivia, ...plus }[g.kind];
    const board = { four: gamFour, fleet: gamFleet, liar: gamLiar, trivia: gamTrivia, story: gamKeep, ...plus }[g.kind];
    const controls = over ? (board ? el('div', { class: 'card' }, ...board(g).flat().filter(Boolean)) : null)
      : el('div', { class: 'card' }, ...(play || (() => []))(g).flat().filter(Boolean));
    const tagLine = g.daily ? el('p', { class: 'help-line', text: "📅 Today's puzzle" }) : g.level && g.level !== 'normal' ? el('p', { class: 'help-line', text: v.levels?.[g.level] || '' }) : null;
    const turn = g.two && !over ? el('p', { class: 'note', text: `${g.two[g.twoTurn] || ''}'s turn. Pass the phone when you've moved.` }) : null;
    return [top, tagLine, gamLog(g), busy, msg, turn, controls];
  }
  function gamTwenty(g) {
    const n = Math.min((g.asked || 0) + 1, g.max || 20);
    if (g.role === 'guess') {
      return [el('div', { class: 'q' }, el('strong', { text: `Question ${n} of ${g.max || 20}.` }), el('div', { class: 'help-line', text: 'Ask anything with a yes-or-no answer, or take a guess.' })),
        gamBox('Is it bigger than a cat?', 'Ask', (t) => { if (t.trim() && !gam.v.busy) gamAct({ ask: t.trim() }); }, [el('button', { text: "That's my guess", disabled: Boolean(gam.v.busy), onclick: () => { const t = gam.draft.trim(); if (t) gamAct({ guess: t }); } })])];
    }
    if (g.guessing) {
      return [el('div', { class: 'q' }, el('strong', { text: `Is it ${g.pendingGuess || 'that'}?` })),
        el('div', { class: 'row' }, el('button', { class: 'main', text: 'Right!', onclick: () => gamAct({ right: true }) }), el('button', { text: 'Wrong', onclick: () => gamAct({ right: false }) }))];
    }
    return [el('div', { class: 'q' }, el('strong', { text: `Question ${g.asked || 0} of ${g.max || 20}.` }), el('div', { class: 'help-line', text: 'Your answer.' })),
      el('div', { class: 'row' }, [['yes', 'Yes'], ['no', 'No'], ['sortof', 'Sort of'], ['dunno', "I don't know"]].map(([id, t]) => el('button', { text: t, disabled: Boolean(gam.v.busy), onclick: () => gamAct({ answer: id }) })))];
  }
  function gamHangman(g) {
    const masked = String(g.masked || ''), tried = new Set((g.guessed || []).map((x) => String(x).toUpperCase())), hits = new Set([...masked.toUpperCase()].filter((c) => /[A-Z]/.test(c)));
    const lives = g.lives || 7, wrong = g.wrong || 0;
    return [el('p', { class: 'masked', text: masked.split('').join(' ') }),
      el('p', { class: 'help-line', text: `Shelf: ${GAMES.shelves[g.shelf] || g.shelf || 'any'} · ${'●'.repeat(Math.max(0, lives - wrong))}${'○'.repeat(Math.min(lives, wrong))}` }),
      gamKeys(tried, hits, (k) => gamAct({ letter: k.toLowerCase() })),
      gamBox('Or guess the whole word…', 'Guess the word', (t) => { if (t.trim()) gamAct({ word: t.trim() }); }, [el('button', { text: 'Hint (costs a life)', onclick: () => gamAct({ hint: true }) })])];
  }
  function gamLadder(g) {
    const rungs = (g.steps || []).length ? g.steps : [g.start].filter(Boolean), sofar = Math.max(0, rungs.length - 1);
    const line = `${sofar} step${sofar === 1 ? '' : 's'} so far; shortest ${g.shortest || '?'}.${g.together ? ' Turn about: you, then me.' : ''}`;
    const yourTurn = (!g.together || g.whose !== 'bob') && !gam.v.busy;
    return [el('div', { class: 'rungs' }, rungs.map((w, i) => el('span', { class: `rung${i === rungs.length - 1 ? ' last' : ''}`, text: String(w).toUpperCase() })), el('span', { class: 'rung goal', text: `${String(g.end || '').toUpperCase()} goal` })),
      el('p', { class: 'help-line', text: line }),
      yourTurn ? gamBox('Next word…', 'Climb', (t) => { if (t.trim()) gamAct({ word: t.trim() }); }, [el('button', { text: 'Hint', onclick: () => gamAct({ hint: true }) }), el('button', { text: 'Back a rung', onclick: () => gamAct({ back: true }) })]) : el('p', { class: 'note', text: 'My rung.' })];
  }
  function gamLetters(g) {
    const rows = [], best = {}, max = g.max || 6;
    for (let i = 0; i < max; i++) {
      const t = (g.guesses || [])[i];
      if (t?.hint) rows.push(el('div', { class: 'tiles' }, Array.from({ length: 5 }, () => el('span', { class: 'tile hint', text: '?' }))));
      else if (t?.word) rows.push(el('div', { class: 'tiles' }, [...String(t.word).toUpperCase()].slice(0, 5).map((c, j) => { const m = String(t.marks || '')[j] || 'b'; const k = c.toLowerCase(); if (m === 'g' || (m === 'y' && best[k] !== 'g') || !best[k]) best[k] = m; return el('span', { class: `tile ${m}`, text: c }); })));
      else rows.push(el('div', { class: 'tiles' }, Array.from({ length: 5 }, () => el('span', { class: 'tile' }))));
    }
    const box = gamBox('Five letters…', 'Try', (t) => { if (t.trim()) gamAct({ word: t.trim() }); }, [el('button', { text: 'Hint (costs a try)', onclick: () => gamAct({ hint: true }) })]);
    return [el('div', { class: 'board' }, rows), el('p', { class: 'help-line', text: 'Green: right spot. Yellow: in the word somewhere else. Grey: not in it.' }),
      gamKeys(new Set(), new Set(), (k) => { const b = box[0]; if (b.value.length < 5) { b.value += k; gam.draft = b.value; } }, best), ...box];
  }
  function gamStory(g) {
    const dice = el('div', { class: 'chips' }, (g.dice || []).map(([icon, word], i) => el('span', { class: `chip die${g.used?.[i] ? ' in' : ''}`, text: `${icon} ${word}${g.used?.[i] ? ' · in' : ''}` })));
    const mine = g.whose === 'you' && !gam.v.busy;
    const line = `${mine ? 'Your line.' : 'My line.'} Round ${Math.min((g.round || 0) + 1, g.max || 6)} of ${g.max || 6}. Work a die in when you can.`;
    const box = el('textarea', { rows: 2, maxlength: 400, placeholder: 'And then…', 'aria-label': 'Your line', oninput: (e) => { gam.draft = e.target.value; } });
    box.value = gam.draft;
    return [dice, el('p', { class: 'help-line', text: line }), mine ? box : null,
      el('div', { class: 'btns' }, mine ? el('button', { class: 'main', text: 'Add my line', onclick: () => { if (box.value.trim()) gamAct({ line: box.value.trim() }); } }) : null, el('button', { text: 'Wrap it up', onclick: () => gamAct({ end: true }) }))];
  }

  // ---- 1.5.206: a kept game, and the drop 2 boards ----
  function gamCarry() {
    return [el('div', { class: 'q' }, el('strong', { text: 'My move.' }), el('div', { class: 'help-line', text: 'This game was kept from last time.' })),
      el('div', { class: 'btns' }, el('button', { class: 'main', text: 'Carry on', disabled: Boolean(gam.v.busy), onclick: () => gamAct({ carry: true }) }))];
  }
  function gamFour(g) {
    const mine = g.status === 'playing' && g.turn === 'you' && !gam.v.busy;
    const win = new Set((g.win?.cells || []).map(([r, c]) => `${r},${c}`));
    const head = el('div', { class: 'four-cols' }, Array.from({ length: g.cols || 7 }, (_, c) => el('button', { text: String(c + 1), 'aria-label': `Drop in column ${c + 1}`, disabled: !mine || Boolean(g.board[0][c]), onclick: () => gamAct({ col: c }) })));
    const board = el('div', { class: 'four-board', role: 'img', 'aria-label': 'The board' }, g.board.flatMap((row, r) => row.map((x, c) => el('span', { class: `four-cell ${x}${win.has(`${r},${c}`) ? ' win' : ''}` }))));
    return [head, board, el('p', { class: 'help-line', text: g.status !== 'playing' ? 'Yours are green, mine are orange.' : `${mine ? 'Your move: tap a column.' : 'My move.'} Yours are green, mine are orange.` })];
  }
  function gamSea(size, cell, label, onpick) {
    return el('div', { class: 'sea', role: 'grid', 'aria-label': label, style: `--n:${size}` }, Array.from({ length: size * size }, (_, i) => {
      const x = cell(i), name = `${'ABCDEFGHIJ'[i % size]}${Math.floor(i / size) + 1}`;
      return onpick && !x.shot ? el('button', { class: `sq ${x.cls}`, 'aria-label': `Fire at ${name}`, onclick: () => onpick(i) }) : el('span', { class: `sq ${x.cls}`, 'aria-label': `${name}: ${x.say}`, text: x.mark || '' });
    }));
  }
  function gamFleet(g) {
    const mine = g.status === 'playing' && g.turn === 'you' && !gam.v.busy;
    const shipAt = new Map(); for (const s of g.mine.ships) for (const i of s.cells) shipAt.set(i, s);
    const bob = new Map(g.mine.shots.map((x) => [x.i, x.hit])), you = new Map(g.theirs.shots.map((x) => [x.i, x.hit]));
    const sunk = new Set(g.theirs.sunk), shown = new Set((g.theirs.ships || []).flatMap((s) => s.cells));
    const list = (key) => el('p', { class: 'help-line', text: g.fleet.map((s) => `${s.name} (${s.size})${s[key] ? '' : ' sunk'}`).join(' · ') });
    return [el('h3', { text: 'My sea' }), gamSea(g.size, (i) => { const shot = you.has(i); return { shot, cls: `${shot ? (you.get(i) ? 'hit' : 'miss') : ''}${sunk.has(i) ? ' sunk' : ''}${shown.has(i) && !shot ? ' ship' : ''}`, mark: shot ? (you.get(i) ? '✕' : '•') : '', say: shot ? (you.get(i) ? 'hit' : 'missed') : 'not fired at' }; }, 'My sea', mine ? (i) => gamAct({ cell: i }) : null), list('mine'),
      el('h3', { text: 'Your sea' }), gamSea(g.size, (i) => { const s = shipAt.get(i), shot = bob.has(i); return { shot: true, cls: `${s ? 'ship' : ''}${shot ? (bob.get(i) ? ' hit' : ' miss') : ''}${s?.sunk ? ' sunk' : ''}`, mark: shot ? (bob.get(i) ? '✕' : '•') : '', say: s ? s.name : 'water' }; }, 'Your sea', null), list('yours'),
      g.status === 'playing' && !g.fired ? el('div', { class: 'btns' }, el('button', { text: 'Shuffle my fleet', onclick: () => gamAct({ shuffle: true }) })) : null];
  }
  function gamLiar(g) {
    const F = GAMES.faces, live = g.status === 'playing';
    const dice = (list) => el('div', { class: 'dicerow' }, list.map((d) => el('span', { class: 'die', 'aria-label': String(d), text: F[d] })));
    const next = !g.bid ? { count: Math.max(1, Math.round(g.total / 3)), face: g.wild ? 2 : 1 } : g.bid.face < 6 ? { count: g.bid.count, face: g.bid.face + 1 } : { count: Math.min(g.total, g.bid.count + 1), face: g.wild ? 2 : 1 };
    const count = el('select', { 'aria-label': 'How many dice' }); for (let n = 1; n <= g.total; n++) count.append(el('option', { value: String(n), selected: n === next.count, text: String(n) }));
    const face = el('select', { 'aria-label': 'Which face' }); for (let f = g.wild ? 2 : 1; f <= 6; f++) face.append(el('option', { value: String(f), selected: f === next.face, text: `${F[f]} ${f}s` }));
    const busy = Boolean(gam.v.busy);
    return [el('p', { class: 'help-line', text: 'Your cup' }), dice(g.yours),
      el('p', { class: 'help-line', text: `My cup: ${g.mineCount} ${g.mineCount === 1 ? 'die' : 'dice'}` }), g.mine ? dice(g.mine) : null,
      el('p', { class: 'q', text: g.bid ? `${g.bidBy === 'you' ? 'Your' : 'My'} bid: ${g.bid.count} × ${F[g.bid.face]} ${g.bid.face}s (${g.total} dice on the table${g.wild ? ', ones wild' : ''})` : `No bid yet. ${g.total} dice on the table${g.wild ? ', ones wild' : ''}.` }),
      live ? el('div', { class: 'row' }, count, face) : null,
      live ? el('div', { class: 'btns' }, el('button', { class: 'main', text: 'Bid', disabled: busy || g.turn !== 'you', onclick: () => gamAct({ count: Number(count.value), face: Number(face.value) }) }), el('button', { text: 'Liar!', disabled: busy || !(g.bid && g.bidBy === 'bob'), onclick: () => gamAct({ liar: true }) })) : null];
  }
  function gamTrivia(g) {
    const scores = el('table', { class: 'scores' }, el('tr', {}, el('th', { text: 'Player' }), el('th', { text: 'Score' })), g.players.map((p) => el('tr', {}, el('td', { text: `${p.id === 'you' ? 'You' : p.name}${p.net ? ' (Bob-Net)' : ''}` }), el('td', { text: String(p.score) }))));
    const q = g.question;
    if (!q) return [scores];
    return [el('div', { class: 'q' }, el('strong', { text: `Question ${g.at + 1} of ${g.of}.` }), el('div', { class: 'help-line', text: q.shelf || '' })), el('p', { text: q.q }),
      el('div', { class: 'choices' }, q.choices.map((c, i) => el('button', { text: `${'ABCD'[i]}  ${c}`, disabled: Boolean(gam.v.busy), onclick: () => gamAct({ answer: 'ABCD'[i] }) }))), scores];
  }

  // ---- 🧩 the second set (items 123 to 132): the app on your other replicant matrix runs these too ----
  function gamTwo() {
    const o = gam.opts;
    const name = (k, ph) => el('input', { type: 'text', maxlength: 24, placeholder: ph, 'aria-label': ph, value: o[k], oninput: (e) => { o[k] = e.target.value; } });
    return el('div', {}, el('label', { class: 'field' }, el('input', { type: 'checkbox', checked: o.two, onchange: (e) => { o.two = e.target.checked; gamDraw(); } }), el('span', { text: ' Two players, one screen' })),
      o.two ? el('div', { class: 'row' }, name('p1', 'First player'), name('p2', 'Second player')) : null);
  }
  function gamKeep(g) {
    if (g.status !== 'over' || !g.lines?.length) return [];
    if (g.kept) return [el('p', { class: 'note', text: '📜 Kept. The page is in 🧩 Games on your other replicant matrix, under Kept stories, ready to read, save or print.' })];
    return [el('div', { class: 'btns' }, el('button', { class: 'main', text: '📜 Keep this story', onclick: () => gamCall('/api/games/keep-story', {}) }))];
  }
  const PIECES = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙', k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  function gamChess(g) {
    const over = g.status !== 'playing', yours = !over && g.turn === g.youAre && !gam.v.busy, flip = g.youAre === 'b', legal = g.legal || [];
    const cells = [];
    for (let k = 0; k < 8; k++) for (let j = 0; j < 8; j++) {
      const r = flip ? k : 7 - k, f = flip ? 7 - j : j, name = 'abcdefgh'[f] + (r + 1), p = g.board[r * 8 + f];
      const to = gam.pick && legal.some((m) => m.from === gam.pick && m.to === name);
      cells.push(el('button', { class: `sq ${(f + r) % 2 ? 'light' : 'dark'}${gam.pick === name ? ' pick' : ''}${to ? ' to' : ''}${g.last && (g.last.from === name || g.last.to === name) ? ' last' : ''}`, text: p ? PIECES[p] : '', 'aria-label': name, disabled: !yours, onclick: () => {
        if (to) { const from = gam.pick; gam.pick = ''; return gamAct({ from, to: name, promo: 'q' }); }
        gam.pick = legal.some((m) => m.from === name) ? name : ''; gamDraw();
      } }));
    }
    const pairs = []; for (let k = 0; k < g.moves.length; k += 2) pairs.push(`${k / 2 + 1}. ${g.moves[k]}${g.moves[k + 1] ? ' ' + g.moves[k + 1] : ''}`);
    return [el('div', { class: 'chess' }, cells), el('p', { class: 'help-line', text: `${over ? g.result || '' : yours ? 'Your move: tap a piece, then its square.' : "Bob's move."}${g.check ? ' Check!' : ''} ${g.strengthName}.` }),
      pairs.length ? el('p', { class: 'help-line', text: pairs.join('  ') }) : null,
      over ? null : el('div', { class: 'btns' }, el('button', { text: 'Take back', disabled: !yours || g.moves.length < 2, onclick: () => gamAct({ undo: true }) }), el('button', { text: 'Offer a draw', onclick: () => gamAct({ draw: true }) }), el('button', { text: 'Resign', onclick: () => gamAct({ resign: true }) }))];
  }
  function gamSudoku(g) {
    const over = g.status !== 'playing', ans = g.answer;
    const cells = g.grid.map((n, i) => { const show = n || (ans ? ans[i] : 0); return el('button', { class: `cell${g.given[i] ? ' given' : ''}${gam.cell === i ? ' sel' : ''}${i === g.focus ? ' focus' : ''}${i % 9 === 2 || i % 9 === 5 ? ' rb' : ''}${Math.floor(i / 9) === 2 || Math.floor(i / 9) === 5 ? ' bb' : ''}`, text: show ? String(show) : '', 'aria-label': `Row ${Math.floor(i / 9) + 1}, column ${i % 9 + 1}: ${show || 'empty'}`, disabled: over || g.given[i], onclick: () => { gam.cell = i; gamDraw(); } }); });
    return [el('div', { class: 'sudoku' }, cells), over ? null : el('div', { class: 'row' }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => el('button', { text: n ? String(n) : 'Clear', disabled: gam.cell < 0 || Boolean(gam.v.busy), onclick: () => gamAct({ cell: gam.cell, value: n }) }))),
      over ? null : el('div', { class: 'btns' }, el('button', { text: 'Hint: next step and why', onclick: () => gamAct({ hint: true }) }), el('button', { text: 'Hint and fill it in', onclick: () => gamAct({ hint: true, fill: true }) })),
      el('p', { class: 'help-line', text: `${g.levelName} · ${g.mistakes} slips · ${g.hints || 0} hints` })];
  }
  function gamCross(g) {
    const over = g.status !== 'playing', show = g.answer || g.letters, nums = {};
    for (const c of g.clues) nums[c.cells[0]] = c.num;
    const cells = show.map((ch, i) => g.blocks.includes(i) ? el('span', { class: 'xblock' }) : el('label', { class: `xcell${(g.wrong || []).includes(i) ? ' wrong' : ''}` }, nums[i] ? el('span', { class: 'n', text: String(nums[i]) }) : null,
      el('input', { type: 'text', maxlength: 1, value: (ch || '').toUpperCase(), 'aria-label': `Square ${i + 1}`, disabled: over, autocapitalize: 'characters', onfocus: () => { gam.cell = i; }, oninput: (e) => gamAct({ cell: i, letter: e.target.value.slice(-1) }) })));
    const list = (d) => el('div', {}, el('strong', { text: d === 'across' ? 'Across' : 'Down' }), ...g.clues.filter((c) => c.dir === d).map((c) => el('p', { class: 'help-line', text: `${c.num}. ${c.clue}` })));
    return [el('div', { class: 'cross' }, cells), list('across'), list('down'),
      over ? null : el('div', { class: 'btns' }, el('button', { text: 'Check my letters', onclick: () => gamAct({ check: true }) }), el('button', { text: 'Show this square', onclick: () => { if (gam.cell >= 0) gamAct({ reveal: gam.cell }); } }))];
  }
  function gamGrid(g) {
    const over = g.status !== 'playing', left = Math.max(0, Math.round((g.ends - Date.now()) / 1000));
    return [el('div', { class: 'lgrid' }, g.grid.map((c) => el('span', { text: c === 'qu' ? 'Qu' : c.toUpperCase() }))),
      el('p', { class: 'help-line', text: over ? `You ${g.points?.you ?? 0}, Bob ${g.points?.bob ?? 0}. The grid held ${g.total}.` : `About ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left · ${g.found.length} found` }),
      over ? null : gamBox('A word…', 'Add', (t) => { if (t.trim()) gamAct({ word: t.trim() }); }, [el('button', { text: "I'm done", onclick: () => gamAct({ done: true }) })]),
      g.found.length ? el('p', { class: 'help-line', text: g.found.map((w) => w.toUpperCase()).join(', ') }) : null];
  }
  function gamNoughts(g) {
    const over = g.status !== 'playing', mine = !over && !gam.v.busy && (g.two || g.mark === 'X');
    return [el('div', { class: 'noughts' }, g.board.map((m, i) => el('button', { class: g.line.includes(i) ? 'win' : '', text: m === 'X' ? '✕' : m === 'O' ? '◯' : '', 'aria-label': `Square ${i + 1}: ${m || 'empty'}`, disabled: !mine || Boolean(m), onclick: () => gamAct({ cell: i }) }))),
      el('p', { class: 'help-line', text: g.levelName || '' })];
  }
  function gamCodes(g) {
    const over = g.status !== 'playing', dot = (c) => g.colours.find((x) => x[0] === c)?.[2] || '⚪';
    const rows = g.tries.map((t) => el('p', { text: `${[...t.guess].map(dot).join('')}  ${'⚫'.repeat(t.black)}${'⚪'.repeat(t.white)}` }));
    if (over) return [...rows, g.code ? el('p', { class: 'help-line', text: `The code: ${[...g.code].map(dot).join('')}` }) : null];
    if (g.role === 'make' && g.codeSet) return [...rows, el('div', { class: 'btns' }, el('button', { class: 'main', text: "Bob's next try", onclick: () => gamAct({ next: true }) }))];
    return [...rows, el('p', { class: 'code-row', text: `${gam.code.map(dot).join('')}${'◌'.repeat(4 - gam.code.length)}` }),
      el('div', { class: 'row' }, g.colours.map(([id, name, d]) => el('button', { text: d, 'aria-label': name, onclick: () => { if (gam.code.length < 4) { gam.code.push(id); gamDraw(); } } })), el('button', { text: 'Clear', onclick: () => { gam.code = []; gamDraw(); } })),
      el('div', { class: 'btns' }, el('button', { class: 'main', text: g.role === 'make' ? 'Set my code' : 'Try it', disabled: gam.code.length < 4, onclick: () => { const code = gam.code.join(''); gam.code = []; gamAct({ code }); } }))];
  }
  function gamRiddles(g) {
    if (g.status !== 'playing') return (g.results || []).map((r) => el('p', { class: 'help-line', text: `${r.solved ? '✓' : '✗'} ${r.riddle} ${r.answer}` }));
    return [el('p', {}, el('strong', { text: g.riddle })), el('p', { class: 'help-line', text: `Riddle ${g.at + 1} of ${g.of} · guess ${Math.min(g.tries + 1, g.max)} of ${g.max} · ${g.solved} solved` }),
      ...gamBox('Your answer…', 'Answer', (t) => { if (t.trim()) gamAct({ answer: t.trim() }); }, [el('button', { text: 'Hint', onclick: () => gamAct({ hint: true }) }), el('button', { text: 'Skip', onclick: () => gamAct({ skip: true }) })])];
  }

  // ---------- Help ----------
  function drawHelp() {
    const q = $('help-search').value.trim().toLowerCase();
    const body = $('help-body');
    body.innerHTML = '';
    const H = globalThis.BobHelp;
    const hits = H.sections.filter((s) => !q || (s.title + ' ' + s.html.replace(/<[^>]+>/g, ' ')).toLowerCase().includes(q));
    for (const s of hits) body.append(el('h3', { text: s.title }), el('div', { html: s.html }));
    if (!hits.length) body.append(el('p', { class: 'dim', text: "Nothing in Help matches that. Try asking me in the chat." }));
  }
  $('help-search').addEventListener('input', drawHelp);

  // ---------- Composer ----------
  const box = $('text');
  box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight, 140)}px`; });
  box.addEventListener('input', drawPromptMenu); // saved prompts: the "/" menu
  box.addEventListener('click', () => { if (settings.promptMenu) drawPromptMenu(); });
  // 🖥 Desktop layout: Enter sends, Shift+Enter is a new line (as on the PC). On a phone screen Enter stays a new line.
  box.addEventListener('keydown', (e) => {
    if (L.deskEnterSends(e, document.documentElement.classList.contains('desk'))) { e.preventDefault(); $('send').click(); }
  });
  $('send').addEventListener('click', () => {
    if (current) return stopReply();
    const t = box.value; box.value = ''; box.style.height = 'auto'; blanksLeft = false; drawPromptMenu(); if (send(t) === false) box.value = t;
  });
  // ---------- A photo for a Bob on your network ----------
  let photo = null; // { preview } while one is attached
  function drawPhoto() {
    $('photo-chip').classList.toggle('hidden', !photo);
    if (photo) $('photo-preview').src = photo.preview;
  }
  function dropPhoto(tellAndroid = true) { photo = null; drawPhoto(); if (tellAndroid) phone('photo.clear').catch(() => {}); }
  $('photo').addEventListener('click', () => phone('photo.pick').then((p) => { if (p && p.preview) { photo = p; drawPhoto(); box.focus(); } }).catch((e) => { if (e.message !== 'replaced') toast(`Couldn't add the photo: ${e.message}.`); }));
  $('photo-drop').addEventListener('click', () => dropPhoto());
  // The 🎙 window and Bob's ears can't both have the microphone: the ears wait while it's open.
  $('mic').addEventListener('click', () => { ear.micOpen = true; syncEars(); phone('speech.listen').then((t) => { if (t) send(t); }).catch((e) => toast(e.message)).finally(() => { ear.micOpen = false; syncEars(); }); });
  function stopReply() {
    if (!current) return;
    if (current.kind === 'phone') { current.stopAsked = true; current.okCard?.(); phone('brain.stop'); phone('rent.stop').catch(() => {}); }
    else { const b = bobs.find((x) => x.base === current.base); phone('net.post', { address: b.address, path: '/api/stop', body: '{}' }).catch(() => {}); }
  }
  $('chat').addEventListener('click', (e) => {
    const link = e.target.closest('[data-link]');
    if (link) { e.preventDefault(); phone('open', { url: link.dataset.link }); return; }
    const copy = e.target.closest('[data-copy]');
    if (copy) phone('copy', { text: copy.parentElement.querySelector('code').textContent }).then(() => toast('Copied'));
  });


  // ======================================================================================================
  // Voice, phone and Bob-Net (items 133 to 142, 2026-11-11). Every switch here starts off.
  // ======================================================================================================
  var appVisible = true;

  // ---------- Speaking: one place, so Talk over Bob, Hands-free and Read aloud know when Bob talks ----------
  // A voice per Bob: a reply from one of your Bobs gets his own pitch and pace (logic.js voiceFor), the phone brain the
  // phone's normal voice.
  const ear = { mode: 'off', speaking: false, saying: '', armed: false, bargeStop: false, micOpen: false, quietTimer: 0 };
  function sayOut(text, { by = '', sid = 'bob', rate = 1 } = {}) {
    const v = settings.netVoices && by && by !== 'phone' ? L.voiceFor(bobName(by)) : { pitch: 1, rate: 1 };
    ear.saying = String(text || '');
    return phone('speech.say', { text, rate: rate * v.rate, pitch: v.pitch, sid }).catch(() => {});
  }
  function onSaid(m) {
    if (m.state === 'start') { clearTimeout(ear.quietTimer); ear.speaking = true; syncEars(); return; }
    // Between pieces of a long read, he's quiet for a moment: the ears only change if he stays quiet.
    clearTimeout(ear.quietTimer);
    ear.quietTimer = setTimeout(() => { ear.speaking = false; if (!ear.bargeStop) syncEars(); }, 700);
    const sid = String(m.sid || '');
    if (sid.startsWith('rd')) readerSaid(m.state);
    else if (sid === 'hf' && m.state === 'done' && hf.open) { if (settings.hfAgain) { hf.listen = true; hfDraw('Listening…'); syncEars(); } else hfDraw('Tap Talk'); }
  }

  // ---------- Bob's ears (Ears.kt): Talk over Bob, Hey Bob, Hands-free ----------
  // Only one of them has the microphone at a time: Hands-free, then Talk over Bob while he talks, then Hey Bob.
  function earsWant() {
    if (ear.micOpen || !appVisible) return 'off';
    if (hf.open) return hf.listen ? 'once' : ear.speaking && settings.talkOver ? 'barge' : 'off';
    if (ear.armed) return 'once';
    if (ear.speaking) return settings.talkOver ? 'barge' : 'off';
    return settings.wakeOn ? 'wake' : 'off';
  }
  function syncEars() {
    const want = earsWant();
    if (want === ear.mode) return;
    ear.mode = want;
    (want === 'off' ? phone('ears.stop') : phone('ears.start', { mode: want })).then((ok) => {
      if (want !== 'off' && ok === false) { ear.mode = 'off'; toast("This phone has no speech recognition, so Bob can't listen by himself."); }
    }).catch((e) => { ear.mode = 'off'; earsFailed(e.message); });
  }
  function earsFailed(why) {
    toast(`Bob can't listen: ${why}.`);
    if (/not allowed/.test(why)) { settings.wakeOn = false; settings.talkOver = false; saveSettings(); if (hf.open) hfDraw('The microphone isn\'t allowed. Allow it in Android\'s settings for Bob.'); }
  }
  function onEars(m) {
    const text = String(m.text || '').trim();
    if (m.kind === 'error') { ear.mode = 'off'; return earsFailed(text); }
    if (m.kind === 'ready') { if (hf.open && m.mode === 'once') hfDraw('Listening…'); return; }
    if (m.kind === 'barge') {
      // Talk over Bob: words that aren't his own echo stop him at once; the rest of what you say is sent.
      if (!ear.speaking || L.selfEcho(text, ear.saying)) return;
      ear.bargeStop = true;
      phone('speech.quiet').catch(() => {});
      readerStop(false);
      return;
    }
    if (m.kind !== 'heard') return;
    if (m.mode === 'once') ear.mode = 'off';
    if (m.mode === 'barge') {
      if (!ear.bargeStop) { if (L.selfEcho(text, ear.saying)) return; phone('speech.quiet').catch(() => {}); readerStop(false); }
      ear.bargeStop = false; ear.speaking = false;
      const w = L.talkOver(text);
      if (w.send) { if (hf.open) hfHeard(w.send); else send(w.send); } else toast('Stopped.');
      syncEars();
      return;
    }
    if (hf.open && m.mode === 'once') { hf.listen = false; hfHeard(text); syncEars(); return; }
    if (ear.armed && m.mode === 'once') { ear.armed = false; if (text) send(text); else toast("I didn't catch that."); syncEars(); return; }
    if (m.mode === 'wake') {
      const w = L.wakeWord(text);
      if (!w.woke) return;
      if (w.rest.length > 2) { send(w.rest); return; }
      ear.armed = true; toast('Listening…'); syncEars(); // "Hey Bob" on its own: the next thing said is the message
      setTimeout(() => { if (ear.armed) { ear.armed = false; syncEars(); } }, 8000);
    }
  }

  // ---------- Hands-free: big buttons, speak and listen only ----------
  const hf = { open: false, listen: false, last: null };
  function hfOpen() {
    hf.open = true; hf.listen = false;
    $('hf-again').checked = settings.hfAgain !== false;
    $('hf-short').checked = settings.hfShort === true;
    hfDraw('Tap Talk, then say what you want.');
    syncEars();
  }
  function hfDraw(state) {
    $('hf-state').textContent = state;
    $('hf-talk').textContent = hf.listen ? '👂 Listening' : '🎙 Talk';
    $('hf-talk').setAttribute('aria-pressed', String(hf.listen));
  }
  function hfHeard(text) {
    if (!text) return hfDraw("I didn't catch that. Tap Talk.");
    $('hf-said').textContent = `You: ${text}`;
    const w = L.talkOver(text);
    if (w.stop && !w.send) { phone('speech.quiet').catch(() => {}); return hfDraw('Stopped. Tap Talk.'); }
    hfDraw('Bob is thinking…');
    if (send(text) === false) hfDraw("That didn't send. Tap Talk to try again.");
  }
  $('hf-talk').addEventListener('click', () => { phone('speech.quiet').catch(() => {}); hf.listen = !hf.listen; hfDraw(hf.listen ? 'Listening…' : 'Tap Talk'); syncEars(); });
  $('hf-stop').addEventListener('click', () => { hf.listen = false; phone('speech.quiet').catch(() => {}); stopReply(); hfDraw('Stopped. Tap Talk.'); syncEars(); });
  $('hf-repeat').addEventListener('click', () => { if (hf.last?.text) sayOut(hf.last.text, { by: hf.last.by, sid: 'hf' }); else hfDraw('Nothing to say again yet.'); });
  $('hf-again').addEventListener('change', (e) => { settings.hfAgain = e.target.checked; saveSettings(); });
  $('hf-short').addEventListener('change', (e) => { settings.hfShort = e.target.checked; saveSettings(); });

  // A panel was closed (Back, or another panel opened).
  function panelClosed(id) {
    if (id === 'handsfree') { hf.open = false; hf.listen = false; phone('speech.quiet').catch(() => {}); syncEars(); }
    if (id === 'glance') clearInterval(glanceTimer);
    if (id === 'reader') readerStop(true);
    if (id === 'voicelog') vl.listening = false;
  }

  // ---------- Read a document aloud ----------
  const reader = { name: '', pieces: [], at: 0, playing: false };
  const readerKey = () => `${reader.name}|${reader.pieces.length}`;
  function drawReader(msg = '') {
    $('reader-speed').value = String(settings.readerSpeed);
    const has = reader.pieces.length > 0;
    $('reader-controls').classList.toggle('hidden', !has);
    $('reader-play').textContent = reader.playing ? '⏸ Pause' : '▶ Play';
    $('reader-msg').textContent = msg || (has ? `${reader.name}: piece ${Math.min(reader.at + 1, reader.pieces.length)} of ${reader.pieces.length} (${Math.round((reader.at / reader.pieces.length) * 100)}%)` : 'Pick a text file, paste some words, or read Bob\'s last reply.');
  }
  function readerLoad(name, text) {
    readerStop(true);
    reader.name = String(name || 'Pasted words').slice(0, 80);
    reader.pieces = L.readPieces(text);
    const places = store.get('readerPlaces', {});
    const p = places[readerKey()];
    reader.at = p && p.at < reader.pieces.length ? p.at : 0;
    drawReader(reader.pieces.length ? (reader.at ? `Picks up at ${Math.round((reader.at / reader.pieces.length) * 100)}%, where you stopped.` : '') : 'There are no words in that to read.');
  }
  function readerKeep() {
    const places = store.get('readerPlaces', {});
    delete places[readerKey()];
    places[readerKey()] = { at: reader.at };
    const keys = Object.keys(places);
    for (const k of keys.slice(0, Math.max(0, keys.length - 30))) delete places[k];
    store.set('readerPlaces', places);
  }
  function readerGo() { if (!reader.playing) return; if (reader.at >= reader.pieces.length) { reader.playing = false; reader.at = 0; readerKeep(); return drawReader('The end. Play starts again from the top.'); } sayOut(reader.pieces[reader.at], { sid: `rd${reader.at}`, rate: settings.readerSpeed }); drawReader(); }
  function readerSaid(state) {
    if (state === 'done' && reader.playing) { reader.at++; readerKeep(); readerGo(); }
    else if (state === 'error') { reader.playing = false; drawReader("The phone's voice stopped. Tap Play to carry on."); }
  }
  function readerStop(quiet) { if (!reader.playing) return; reader.playing = false; readerKeep(); if (quiet) phone('speech.quiet').catch(() => {}); drawReader(); }
  $('reader-file').addEventListener('click', () => phone('file.pick', { kind: 'text' }).then((t) => { if (t != null) readerLoad('A file from this phone', t); }).catch((e) => { if (e.message !== 'replaced') drawReader(`That file wouldn't open: ${e.message}.`); }));
  $('reader-paste').addEventListener('click', () => readerLoad('Pasted words', $('reader-text').value));
  $('reader-last').addEventListener('click', () => { const m = [...(chat?.msgs || [])].reverse().find((x) => x.who === 'bob' && x.text); if (m) readerLoad("Bob's last reply", m.text); else drawReader('There\'s no reply in this chat yet.'); });
  $('reader-play').addEventListener('click', () => { if (reader.playing) return readerStop(true); reader.playing = true; readerGo(); });
  $('reader-back').addEventListener('click', () => { const was = reader.playing; readerStop(true); reader.at = Math.max(0, reader.at - 1); readerKeep(); if (was) { reader.playing = true; readerGo(); } else drawReader(); });
  $('reader-next').addEventListener('click', () => { const was = reader.playing; readerStop(true); reader.at = Math.min(Math.max(0, reader.pieces.length - 1), reader.at + 1); readerKeep(); if (was) { reader.playing = true; readerGo(); } else drawReader(); });
  $('reader-speed').addEventListener('change', (e) => { settings.readerSpeed = Number(e.target.value) || 1; saveSettings(); });

  // ---------- Your Bobs on the phone ----------
  let glanceTimer = 0;
  async function glanceOf(b) {
    const r = await phone('net.get', { address: b.address, path: '/api/bob-net/glance' });
    if (r.status === 200) return { ok: true, g: JSON.parse(r.body) };
    if (r.status === 409) return { why: `${b.name} isn't sharing how he's doing. On that replicant matrix: Settings, Bob-Net, Share status with my phone.` };
    if (r.status === 404) return { why: `${b.name} is an older Bob. Update him to see this.` };
    if (r.status === 401) return { why: `${b.name} wants the passcode again (Bob-Net).` };
    return { why: shortError(r.body) };
  }
  async function drawGlance() {
    clearInterval(glanceTimer);
    glanceTimer = setInterval(() => { if (!$('glance').classList.contains('hidden')) drawGlance(); }, 15000);
    const list = $('glance-list');
    if (!bobs.length) { list.replaceChildren(el('p', { class: 'dim', text: 'No Bobs added yet. Add one under Bob-Net.' })); return; }
    const rows = await Promise.all(bobs.map(async (b) => {
      const st = live[b.base] || {};
      const head = el('div', { class: 'title' }, el('i', { class: `dot ${st.up && st.signedIn ? 'net' : 'none'}` }), b.name);
      if (!st.up || !st.signedIn) return el('div', { class: 'box' }, head, el('p', { class: 'help-line', text: !st.signedIn ? 'Needs the passcode (Bob-Net).' : "Can't reach right now. Is that replicant matrix on, with Tailscale?" }));
      let r;
      try { r = await glanceOf(b); } catch (e) { r = { why: e.message }; }
      if (!r.ok) return el('div', { class: 'box' }, head, el('p', { class: 'help-line', text: r.why }));
      const w = L.glanceWords(r.g);
      return el('div', { class: 'box' }, head,
        el('p', { text: `${w.state}${w.brain ? ` · ${w.brain}` : ''}` }),
        w.card ? el('p', { class: 'help-line', text: `${w.card}${w.heat ? ` · ${w.heat}` : ''}${w.mem ? ` · ${w.mem}` : ''}` }) : null,
        el('p', { class: 'help-line', text: w.jobs.length ? `Jobs: ${w.jobs.join('; ')}` : 'No jobs running.' }),
        w.reminder ? el('p', { class: 'help-line', text: `Next reminder: ${w.reminder}` }) : null);
    }));
    list.replaceChildren(...rows, el('p', { class: 'help-line', text: `Checked ${new Date().toLocaleTimeString()}. It checks again every 15 seconds while this page is open.` }));
  }

  // ---------- The home-screen widget: your next reminder (Settings, off to start with) ----------
  async function fillWidget() {
    try {
      if (!(await phone('widget.count'))) return; // no widget on the home screen: nothing to fill, nothing asked
      if (!settings.widgetReminder) return phone('widget.set', { text: '', when: '' });
      for (const b of liveBobs()) {
        const r = await glanceOf(b).catch(() => ({}));
        if (r.ok) return phone('widget.set', { text: r.g.nextReminder?.text || '', when: r.g.nextReminder?.local || '' });
      }
    } catch { /* not on a phone (tests) */ }
  }
  setInterval(() => { if (appVisible && settings.widgetReminder) fillWidget(); }, 10 * 60e3);
  function takeWidget() {
    phone('widget.take').then((what) => {
      if (what === 'talk') $('mic').click();
      else if (what === 'ask') { document.querySelectorAll('.panel:not(.hidden)').forEach((p) => { p.classList.add('hidden'); panelClosed(p.id); }); box.focus(); }
    }).catch(() => {});
  }

  // ---------- Share to Bob (Settings, off to start with) ----------
  function takeShare() {
    phone('share.take').then((s) => {
      if (!s) return;
      if (s.error) toast(`That share didn't come through: ${s.error}.`);
      if (s.photo?.preview) { photo = s.photo; drawPhoto(); }
      if (s.file?.unsupported) toast('Bob takes words, links, pictures and text files from other apps. Other files: send them from your other replicant matrix.');
      const words = L.shareWords(s);
      if (words) { box.value = box.value ? `${box.value}\n\n${words}` : words; box.dispatchEvent(new Event('input')); }
      document.querySelectorAll('.panel:not(.hidden)').forEach((p) => { p.classList.add('hidden'); panelClosed(p.id); });
      box.focus();
      if (words || s.photo) toast('Shared into the message box. Add to it, then tap Send.');
    }).catch(() => {});
  }

  // ---------- Low-data mode ----------
  let metered = false;
  const lowNow = () => L.lowData(settings.lowData, metered);
  function checkMetered() { phone('net.metered').then((m) => { metered = m === true; }).catch(() => {}); }

  // ---------- Carry on on another Bob ----------
  function drawCarry(msg = '') {
    const list = $('carry-list');
    const up = liveBobs();
    const kids = [];
    if (!chat || !chat.msgs.some((m) => m.who === 'you' || m.who === 'bob')) kids.push(el('p', { class: 'dim', text: 'This chat is empty. Start one, then carry it over.' }));
    else if (!up.length) kids.push(el('p', { class: 'dim', text: "None of your Bobs is reachable right now. They're under Bob-Net." }));
    else {
      kids.push(el('p', { class: 'help-line', text: `"${chat.title}"${chat.bob ? `, now with ${bobName(chat.bob)}` : ''}.` }));
      for (const b of up) kids.push(el('div', { class: 'btns' }, el('button', { class: chat.bob === b.base ? '' : 'main', text: chat.bob === b.base ? `Send it to ${b.name} again` : `Carry on with ${b.name}`, onclick: () => carryTo(b) })));
      if (chat.bob) kids.push(el('div', { class: 'btns' }, el('button', { text: 'Let Settings pick who answers again', onclick: () => { delete chat.bob; saveChats(); drawCarry('Who answers this chat is back to Settings, Who answers.'); drawWho(); } })));
    }
    if (msg) kids.push(el('p', { class: 'help-line', role: 'status', text: msg }));
    list.replaceChildren(...kids);
  }
  async function carryTo(b) {
    drawCarry(`Sending it to ${b.name}…`);
    try {
      const r = await phone('net.post', { address: b.address, path: '/api/bob-net/carry', body: JSON.stringify({ from: 'your phone', title: chat.title, sessionId: `phone-${chat.id}`, msgs: L.carryMsgs(chat) }) });
      if (r.status === 200) {
        chat.bob = b.base; saveChats(); drawWho();
        note(`📡 This chat is with ${b.name} now: he has everything said so far, and it's in his Past chats too. Carry on here.`);
        drawCarry(`Done. ${b.name} has it.`);
      } else if (r.status === 404) drawCarry(`${b.name} is an older Bob that can't take chats yet. Update him first.`);
      else drawCarry(shortError(r.body));
    } catch (e) { drawCarry(`Couldn't reach ${b.name}: ${e.message}.`); }
  }

  // ---------- The new switches ----------
  $('talk-over').addEventListener('change', (e) => { settings.talkOver = e.target.checked; saveSettings(); syncEars(); });
  $('wake-on').addEventListener('change', (e) => { settings.wakeOn = e.target.checked; saveSettings(); syncEars(); if (e.target.checked) toast('Listening for "Hey Bob" while Bob is open.'); });
  $('net-voices').addEventListener('change', (e) => { settings.netVoices = e.target.checked; saveSettings(); });
  $('widget-reminder').addEventListener('change', (e) => { settings.widgetReminder = e.target.checked; saveSettings(); fillWidget(); });
  $('low-data').addEventListener('change', (e) => { settings.lowData = ['off', 'mobile', 'always'].includes(e.target.value) ? e.target.value : 'off'; saveSettings(); checkMetered(); });
  $('share-on').addEventListener('change', (e) => phone('share.on', { on: e.target.checked }).then((on) => { settings.shareOn = on === true; e.target.checked = settings.shareOn; saveSettings(); toast(settings.shareOn ? 'Bob is in the Share menu now.' : 'Bob is out of the Share menu.'); }).catch((err) => { e.target.checked = settings.shareOn; toast(err.message); }));
  takeShare();
  takeWidget();
  syncEars();

  // 1.5.97: each ⏳ waiting line shows once (the PC updates it every minute).
  var seenWaits = new Set();
  // ---------- Start ----------
  // 1.5.89: the phone's own spec line names it as this replicant matrix (this phone).
  var deviceModel = '';
  applyTheme();
  drawChat();
  drawWho();
  sendBrainConfig();
  phone('device').then((d) => { deviceModel = String(d.model || ''); $('about').textContent = d.about || `Bob ${d.version} for Android · ${d.maker} ${d.model}, Android ${d.android}`; }).catch(() => {});
  refreshAll();
  // Resume replies (opt-in): a phone-brain reply Android cut short is asked again.
  const pending = store.get('pending', null);
  store.set('pending', null);
  if (pending && settings.resume) {
    const c = chats.find((x) => x.id === pending.chatId);
    if (c) { chat = c; drawChat(); note('Picking up where I left off.'); queue.push({ chatId: c.id, text: pending.text, to: 'phone' }); setTimeout(pump, 1500); }
  }
  globalThis.bob._test = { send, settings, live, bobs: () => bobs, setPhoneStatus: (s) => { phoneStatus = s; drawWho(); } };
});
