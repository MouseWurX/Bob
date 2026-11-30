// The Browser hand's page scripts (Nov 30 2026: moved out of electron/browser-window.cjs unchanged, so Bob Light's
// own browser window, light/browser.mjs, runs exactly the same reading and acting code as Bob.exe's).
// Plain browser JavaScript; it never touches Bob's own code.
const PICTURE_WIDTH = 1280; // pictures for the chat and the eyes brain are shrunk to this
const SETTLE_MS = 6000;     // how long to wait for a page to finish loading after an action

// Runs in the page: numbers everything that can be used and returns it with the page text.
// Kept to plain browser JavaScript; it never touches Bob's own code.
const SNAPSHOT_JS = (max) => `(() => {
  const max = ${Number(max) || 150};
  const vis = (el) => { const r = el.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none'; };
  const txt = (el) => (el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || (el.querySelector && el.querySelector('img[alt]') && el.querySelector('img[alt]').getAttribute('alt')) || el.innerText || el.value || el.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
  const TEXTY = ['text', 'search', 'email', 'url', 'tel', 'number', 'password', 'date', 'time', 'datetime-local', 'month', 'week'];
  const sel = 'a[href], button, input, textarea, select, summary, [role=button], [role=link], [role=textbox], [role=searchbox], [role=checkbox], [role=radio], [role=tab], [role=menuitem], [role=option], [role=switch], [contenteditable=true], [contenteditable=""]';
  document.querySelectorAll('[data-bob-n]').forEach((el) => el.removeAttribute('data-bob-n'));
  const items = []; let n = 0;
  for (const el of document.querySelectorAll(sel)) {
    if (items.length >= max) break;
    if (!vis(el)) continue;
    const tag = el.tagName.toLowerCase(), type = (el.getAttribute('type') || '').toLowerCase(), role = el.getAttribute('role') || '';
    if (tag === 'input' && type === 'hidden') continue;
    const it = { n: ++n, role: tag, name: txt(el), id: el.id || '', placeholder: el.getAttribute('placeholder') || '' };
    if (tag === 'a') it.role = 'link';
    else if (tag === 'button' || role === 'button' || (tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type))) it.role = (tag === 'button' && el.type === 'submit') || type === 'submit' ? 'submit' : 'button';
    else if (tag === 'input' && ['checkbox', 'radio'].includes(type)) { it.role = type; it.checked = el.checked; }
    else if (tag === 'input' && type === 'file') { it.role = 'file'; it.file = true; }
    else if (tag === 'input' || tag === 'textarea' || role === 'textbox' || role === 'searchbox' || el.isContentEditable) { it.role = tag === 'textarea' || el.isContentEditable ? 'text area' : 'field'; it.typable = !el.disabled && !el.readOnly; it.password = type === 'password'; it.search = type === 'search' || role === 'searchbox' || /search|query|find/i.test(it.name + ' ' + it.id + ' ' + (el.getAttribute('name') || '')) || /^q$/i.test(el.getAttribute('name') || el.id || '') || Boolean(el.closest && el.closest('form[role=search], [role=search]')); if (!it.password && el.value) it.value = String(el.value).slice(0, 80); }
    else if (tag === 'select') { it.role = 'select'; it.options = Array.from(el.options).slice(0, 40).map((o) => o.text.trim().slice(0, 60)); const cur = el.options[el.selectedIndex]; if (cur) it.value = cur.text.trim().slice(0, 60); }
    else if (role) it.role = role;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') it.disabled = true;
    if (tag === 'a') { const h = el.getAttribute('href') || ''; if (h && !/^(javascript|#)/i.test(h)) it.href = el.href.slice(0, 200); }
    if (!it.name && !it.typable && !it.options && it.role !== 'checkbox' && it.role !== 'radio') { n--; continue; }
    el.setAttribute('data-bob-n', String(it.n));
    items.push(it);
  }
  const text = (document.body ? document.body.innerText : '').replace(/\\u00a0/g, ' ').slice(0, 60000);
  return { url: location.href, title: document.title, text, items };
})()`;

const WHERE_JS = (n) => `(() => { const el = document.querySelector('[data-bob-n="${Number(n)}"]'); if (!el) return null; el.scrollIntoView({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: (el.getAttribute('aria-label') || el.innerText || el.value || '').replace(/\\s+/g, ' ').trim().slice(0, 60) }; })()`;
const FOCUS_JS = (n, selectAll) => `(() => { const el = document.querySelector('[data-bob-n="${Number(n)}"]'); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); ${selectAll ? "if (el.select) el.select(); else if (el.isContentEditable) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }" : ''} return document.activeElement === el; })()`;
const VALUE_JS = (n) => `(() => { const el = document.querySelector('[data-bob-n="${Number(n)}"]'); return el ? String(el.value != null ? el.value : el.innerText || '').slice(0, 200) : ''; })()`;
const SELECT_JS = (n, option) => `(() => { const el = document.querySelector('[data-bob-n="${Number(n)}"]'); if (!el || !el.options) return 'That select box is gone.'; const want = ${JSON.stringify(String(option).toLowerCase())}; const o = Array.from(el.options).find((x) => x.text.trim().toLowerCase() === want) || Array.from(el.options).find((x) => x.text.trim().toLowerCase().includes(want)); if (!o) return 'No option called ' + ${JSON.stringify(String(option))} + '.'; el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return ''; })()`;
const SCROLL_JS = (dir) => `(() => { window.scrollBy({ top: ${dir === 'up' ? '-' : ''}Math.round(innerHeight * 0.8), behavior: 'instant' }); return Math.round(scrollY); })()`;

const KEYCODES = { enter: 'Enter', tab: 'Tab', esc: 'Escape', up: 'Up', down: 'Down', left: 'Left', right: 'Right', pageup: 'PageUp', pagedown: 'PageDown', home: 'Home', end: 'End', backspace: 'Backspace', delete: 'Delete', space: 'Space' };


// Is this an address Bob's browser may show? http(s) only, never Bob's own pages.
const okUrlFor = (base) => (url) => { try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) return false; if (!base) return true; const b = new URL(base); return !(u.origin === b.origin && u.pathname.startsWith(b.pathname)); } catch { return false; } };

module.exports = { PICTURE_WIDTH, SETTLE_MS, SNAPSHOT_JS, WHERE_JS, FOCUS_JS, VALUE_JS, SELECT_JS, SCROLL_JS, KEYCODES, okUrlFor };
