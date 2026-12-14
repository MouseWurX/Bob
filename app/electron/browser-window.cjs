// Bob's own browser window, for the Browser hand (src/hands-browser.js). Runs in Bob's main process and is handed
// to the brain as globalThis.bobBrowser before src/server.js loads. One window, made when a page is first opened,
// titled "Bob is browsing" so it is never mistaken for yours. Its own profile (partition persist:bob-browser): your
// browser's cookies and sign-ins are never visible to Bob, and "Forget what Bob's browser knows" clears his.
//
// What the window itself refuses, whatever the brain asks: downloads, pop-ups and new windows (links open in the
// same window), every permission (camera, microphone, location, notifications...), and any address that isn't
// http(s) or that is one of Bob's own pages.
//
// Private web (src/private-web.js, off unless turned on): the window uses a throwaway profile instead (partition
// bob-browser-private, no persist: nothing is kept, and it's all gone when the window closes), blocks the known
// trackers in tracker-list.cjs, refuses third-party cookies, and keeps WebRTC from showing the real address
// (disable_non_proxied_udp). Its look stays plain, current Chromium: never faked or randomised. With a route set
// (your proxy or Tor), the window goes only through it.
const { BrowserWindow, session, nativeImage } = require('electron');
const fs = require('node:fs');
const { isTracker, siteKey } = require('./tracker-list.cjs');
const { chromiumRule } = require('./web-route.cjs');
const { gateSession } = require('./net-gate.cjs'); // Nov 27 2026: No internet

// The page scripts: electron/browser-scripts.cjs (shared with Bob Light's browser window, light/browser.mjs).
const { PICTURE_WIDTH, SETTLE_MS, SNAPSHOT_JS, WHERE_JS, FOCUS_JS, VALUE_JS, SELECT_JS, SCROLL_JS, KEYCODES } = require('./browser-scripts.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeBobBrowser({ base, icon } = {}) {
  let win = null;
  let privacy = { on: false, route: '' }, opened = { on: false, route: '' };
  const partition = () => (privacy.on ? 'bob-browser-private' : 'persist:bob-browser');
  const ses = () => session.fromPartition(partition());
  // Private web's guards on a session, once each.
  function guardPrivate(s) {
    if (s.bobPrivate) return;
    s.bobPrivate = true;
    gateSession(s, (d) => d.resourceType !== 'mainFrame' && isTracker(d.url)); // No internet's gate, then the tracker list
    // Third-party cookies: none sent and none kept for a site other than the page's own.
    const top = (d) => { try { return siteKey(new URL(d.frame?.top?.url || d.webContents?.getURL() || d.referrer || d.url).hostname); } catch { return ''; } };
    s.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
      const h = { ...d.requestHeaders, 'Sec-GPC': '1' };
      if (d.resourceType !== 'mainFrame' && top(d) && siteKey(new URL(d.url).hostname) !== top(d)) { delete h.Cookie; delete h.cookie; }
      cb({ requestHeaders: h });
    });
    s.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
      if (d.resourceType === 'mainFrame' || !top(d) || siteKey(new URL(d.url).hostname) === top(d)) return cb({});
      const h = { ...d.responseHeaders }; for (const k of Object.keys(h)) if (/^set-cookie$/i.test(k)) delete h[k];
      cb({ responseHeaders: h });
    });
  }
  async function routeSession(s) {
    const rule = chromiumRule(privacy.route);
    if (s.bobRule === rule) return;
    await s.setProxy(rule ? { mode: 'fixed_servers', proxyRules: rule, proxyBypassRules: '' } : { mode: 'system' });
    s.bobRule = rule;
  }
  const okUrl = (url) => { try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) return false; return !(base && url.startsWith(base)); } catch { return false; } };

  async function ensure() {
    if (win && !win.isDestroyed() && opened.on === privacy.on && opened.route === privacy.route) return win;
    if (win && !win.isDestroyed()) { win.destroy(); win = null; } // the mode changed: a fresh window in the right profile
    const s = ses();
    if (privacy.on) guardPrivate(s); else gateSession(s); // No internet's gate on the usual profile too
    await routeSession(s);
    opened = { ...privacy };
    // No downloads, no permissions: the window is for looking and clicking, nothing more.
    if (!s.bobGuarded) {
      s.bobGuarded = true;
      s.on('will-download', (e) => e.preventDefault());
      s.setPermissionRequestHandler((wc, perm, cb) => cb(false));
      s.setPermissionCheckHandler(() => false);
    }
    win = new BrowserWindow({
      width: 1100, height: 800, minWidth: 400, minHeight: 300, title: 'Bob is browsing', icon, autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: partition(), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false }
    });
    win.setMenu?.(null);
    const wc = win.webContents;
    if (privacy.on || privacy.route) wc.setWebRTCIPHandlingPolicy?.('disable_non_proxied_udp');
    wc.on('page-title-updated', (e, title) => { e.preventDefault(); if (!win.isDestroyed()) win.setTitle(`Bob is browsing: ${String(title || '').slice(0, 80) || wc.getURL()}`); });
    wc.setWindowOpenHandler(({ url }) => { if (okUrl(url)) wc.loadURL(url).catch(() => {}); return { action: 'deny' }; });
    wc.on('will-navigate', (e, url) => { if (!okUrl(url)) e.preventDefault(); });
    wc.on('will-redirect', (e, url) => { if (!okUrl(url)) e.preventDefault(); });
    win.on('closed', () => {
      win = null;
      // The throwaway profile: everything goes when the window closes.
      if (opened.on) { const p = session.fromPartition('bob-browser-private'); p.clearStorageData().catch(() => {}); p.clearCache().catch(() => {}); }
    });
    return win;
  }
  const wc = () => { if (!win || win.isDestroyed()) throw new Error("Bob's browser window is closed. Open a page first (browser_open)."); return win.webContents; };
  async function settle() {
    const c = wc();
    const until = Date.now() + SETTLE_MS;
    await sleep(250);
    while (c.isLoading() && Date.now() < until) await sleep(100);
    await sleep(150);
  }
  const here = () => { const c = wc(); return { url: c.getURL(), title: c.getTitle() }; };

  return {
    available: () => true,
    // hands-browser.js tells the window the Private web settings before each page. { on, route }.
    setPrivacy(p = {}) { privacy = { on: p.on === true, route: typeof p.route === 'string' ? p.route : '' }; },
    isOpen: () => Boolean(win && !win.isDestroyed()),
    async open(url) {
      if (!okUrl(url)) throw new Error('Only http and https pages, and never Bob\'s own pages.');
      const w = await ensure();
      w.show();
      // ERR_ABORTED is what Electron says when the page itself moved on (a redirect); the page still loads.
      try { await w.webContents.loadURL(url); } catch (e) { if (!/ERR_ABORTED/.test(String(e?.message))) throw new Error(String(e?.message || e).replace(/^Error invoking remote method [^:]*: /, '')); }
      await settle();
      return here();
    },
    // "Let me finish robot checks" (src/human-check.js): the page's own HTML, only to see whether a check is still on
    // it, and the window brought to the front for you. Bob never acts on a check.
    async html() { const c = wc(); return String(await c.executeJavaScript('document.documentElement ? document.documentElement.outerHTML.slice(0, 400000) : ""', true) || ''); },
    focus() { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } return true; },
    async snapshot({ max = 150 } = {}) {
      const c = wc();
      const s = await c.executeJavaScript(SNAPSHOT_JS(max), true);
      return s || { ...here(), text: '', items: [] };
    },
    async act({ action, n, text = '', key = '', option = '', direction = 'down' } = {}) {
      const c = wc();
      let did;
      if (action === 'click') {
        const at = await c.executeJavaScript(WHERE_JS(n), true);
        if (!at) throw new Error('That thing is no longer on the page. Read the page again.');
        await sleep(80);
        const x = Math.round(at.x), y = Math.round(at.y);
        c.sendInputEvent({ type: 'mouseMove', x, y });
        c.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        c.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
        did = `clicked "${at.name || `#${n}`}"`;
      } else if (action === 'type') {
        const ok = await c.executeJavaScript(FOCUS_JS(n, true), true);
        if (!ok) throw new Error("The page wouldn't put the cursor in that field, so nothing was typed.");
        await c.insertText(String(text));
        await sleep(120);
        const now = await c.executeJavaScript(VALUE_JS(n), true);
        did = `typed into #${n}${String(now).includes(String(text).slice(0, 50)) ? ', and checked it is there' : ' (the field now shows: "' + String(now).slice(0, 80) + '")'}`;
      } else if (action === 'keys') {
        const code = KEYCODES[String(key).toLowerCase()];
        if (!code) throw new Error(`Bob doesn't press "${key}" in the browser.`);
        if (n != null) await c.executeJavaScript(FOCUS_JS(n, false), true);
        c.sendInputEvent({ type: 'keyDown', keyCode: code });
        if (code === 'Enter') c.sendInputEvent({ type: 'char', keyCode: 'Enter' });
        if (code === 'Space') c.sendInputEvent({ type: 'char', keyCode: ' ' });
        c.sendInputEvent({ type: 'keyUp', keyCode: code });
        did = `pressed ${code}`;
      } else if (action === 'select') {
        const problem = await c.executeJavaScript(SELECT_JS(n, option), true);
        if (problem) throw new Error(problem);
        did = `picked "${option}" in #${n}`;
      } else if (action === 'scroll') {
        const y = await c.executeJavaScript(SCROLL_JS(direction), true);
        did = `scrolled ${direction} (now ${y} px down the page)`;
      } else if (action === 'back') {
        const h = c.navigationHistory;
        if (!(h?.canGoBack ? h.canGoBack() : c.canGoBack())) throw new Error('There is no earlier page to go back to.');
        if (h?.goBack) h.goBack(); else c.goBack();
        did = 'went back';
      } else throw new Error('Unknown action.');
      await settle();
      return { did, ...here() };
    },
    async picture(file) {
      const c = wc();
      let img = await c.capturePage();
      const size = img.getSize();
      if (size.width > PICTURE_WIDTH) img = img.resize({ width: PICTURE_WIDTH });
      fs.writeFileSync(file, img.toPNG());
      return file;
    },
    close() { if (win && !win.isDestroyed()) win.destroy(); win = null; return true; },
    async forget() {
      this.close();
      const s = ses();
      await s.clearStorageData();
      await s.clearCache();
      return true;
    }
  };
}

module.exports = { makeBobBrowser, nativeImage };
