// Bob Light's browser window for the Browser hand (Nov 30 2026; Bob.exe's is electron/browser-window.cjs). A second web
// view inside Bob Light, made by the window program (light/shell): its own profile folder, so your sign-ins elsewhere
// are never seen; a throwaway profile with Private web on; Private web's route as the view's own proxy (SOCKS5 or http).
// Same page scripts as Bob.exe (electron/browser-scripts.cjs), the same shape as globalThis.bobBrowser.
//
// Windows (WebView2): clicks, typing, keys and pictures go through WebView2's DevTools protocol, so they are real
// input, as in Bob.exe, and trackers are blocked with Private web on. Elsewhere (WebKitGTK, WKWebView) the page's
// own script does them: a click is el.click(), typing sets the field and tells the page; a few strict sites notice.
// Linux takes pictures with WebKitGTK's own snapshot; a Mac can't take one yet.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Key names for the DevTools protocol: key, code, Windows key number.
const CDP_KEYS = {
  Enter: ['Enter', 'Enter', 13, '\r'], Tab: ['Tab', 'Tab', 9], Escape: ['Escape', 'Escape', 27], Up: ['ArrowUp', 'ArrowUp', 38], Down: ['ArrowDown', 'ArrowDown', 40],
  Left: ['ArrowLeft', 'ArrowLeft', 37], Right: ['ArrowRight', 'ArrowRight', 39], PageUp: ['PageUp', 'PageUp', 33], PageDown: ['PageDown', 'PageDown', 34],
  Home: ['Home', 'Home', 36], End: ['End', 'End', 35], Backspace: ['Backspace', 'Backspace', 8], Delete: ['Delete', 'Delete', 46], Space: [' ', 'Space', 32, ' ']
};

// Without DevTools: the page's own script clicks, types and presses keys on the numbered thing.
const el = (n) => `document.querySelector('[data-bob-n="${Number(n)}"]')`;
export const JS_CLICK = (n) => `(() => { const el = ${el(n)}; if (!el) return false; el.click(); return true; })()`;
export const JS_TYPE = (n, text) => `(() => { const el = ${el(n)}; if (!el) return false; const t = ${JSON.stringify(String(text))};
  if (el.isContentEditable) { el.focus(); document.execCommand('selectAll', false); document.execCommand('insertText', false, t); return true; }
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set; if (set) set.call(el, t); else el.value = t;
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
export const JS_KEY = (n, key) => `(() => { const el = ${n == null ? 'document.activeElement || document.body' : el(n)}; if (!el) return false; const k = ${JSON.stringify(String(key))};
  const opts = { key: k, code: k, bubbles: true, cancelable: true }; const go = el.dispatchEvent(new KeyboardEvent('keydown', opts));
  el.dispatchEvent(new KeyboardEvent('keyup', opts));
  if (go && k === 'Enter' && el.form) setTimeout(() => { if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit(); }, 0);
  return true; })()`;
export const JS_BACK = `(() => { if (history.length < 2) return false; history.back(); return true; })()`;

// The tracker list as DevTools block patterns (Private web on, Windows).
export function trackerPatterns(trackers) {
  return trackers.flatMap((t) => (t.includes('/') ? [`*://${t}*`, `*://*.${t}*`] : [`*://${t}/*`, `*://*.${t}/*`]));
}

// ask(msg, ms): the bridge's question to the window program (light/start-core.mjs makeBridge).
export function makeLightBrowser({ ask, base = '', platform = process.platform, root, writeFile = fs.writeFileSync } = {}) {
  const require = createRequire(root ? `${root}/package.json` : import.meta.url);
  const S = require(root ? './electron/browser-scripts.cjs' : '../electron/browser-scripts.cjs');
  const { TRACKERS } = require(root ? './electron/tracker-list.cjs' : '../electron/tracker-list.cjs');
  const okUrl = S.okUrlFor(base);
  const devtools = platform === 'win32';
  let privacy = { on: false, route: '' };
  let open = false;

  const call = async (op, extra = {}, ms = 30000) => {
    const r = await ask({ do: 'browser', op, ...extra }, ms);
    if (r && typeof r === 'object' && r.error) { if (/closed/i.test(r.error)) open = false; throw new Error(r.error); }
    return r;
  };
  const evalJs = async (js) => (await call('eval', { js }))?.value ?? null;
  const cdp = async (method, params = {}) => (await call('cdp', { method, params }))?.value ?? {};
  const here = async () => { const s = await call('state'); open = Boolean(s?.open); return { url: s?.url || '', title: s?.title || '' }; };
  async function settle() {
    const until = Date.now() + S.SETTLE_MS;
    await sleep(250);
    while (Date.now() < until) { const s = await call('state'); if (!s?.loading) break; await sleep(150); }
    await sleep(150);
  }
  const need = () => { if (!open) throw new Error("Bob's browser window is closed. Open a page first (browser_open)."); };

  return {
    available: () => true,
    setPrivacy(p = {}) { privacy = { on: p.on === true, route: typeof p.route === 'string' ? p.route : '' }; },
    isOpen: () => open,
    async open(url) {
      if (!okUrl(url)) throw new Error('Only http and https pages, and never Bob\'s own pages.');
      await call('open', { url: String(url), private: privacy.on, route: privacy.route, base }, 60000);
      open = true;
      if (devtools && privacy.on) {
        try { await cdp('Network.enable'); await cdp('Network.setBlockedURLs', { urls: trackerPatterns(TRACKERS) }); } catch {}
      }
      await settle();
      return here();
    },
    async html() { need(); return String(await evalJs('document.documentElement ? document.documentElement.outerHTML.slice(0, 400000) : ""') || ''); },
    focus() { call('focus').catch(() => {}); return true; },
    async snapshot({ max = 150 } = {}) {
      need();
      const s = await evalJs(S.SNAPSHOT_JS(max));
      return s || { ...(await here()), text: '', items: [] };
    },
    async act({ action, n, text = '', key = '', option = '', direction = 'down' } = {}) {
      need();
      let did;
      if (action === 'click') {
        const at = await evalJs(S.WHERE_JS(n));
        if (!at) throw new Error('That thing is no longer on the page. Read the page again.');
        await sleep(80);
        const x = Math.round(at.x), y = Math.round(at.y);
        if (devtools) {
          await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
          await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
          await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        } else if (!(await evalJs(JS_CLICK(n)))) throw new Error('That thing is no longer on the page. Read the page again.');
        did = `clicked "${at.name || `#${n}`}"`;
      } else if (action === 'type') {
        const ok = await evalJs(S.FOCUS_JS(n, true));
        if (!ok) throw new Error("The page wouldn't put the cursor in that field, so nothing was typed.");
        if (devtools) await cdp('Input.insertText', { text: String(text) });
        else await evalJs(JS_TYPE(n, text));
        await sleep(120);
        const now = await evalJs(S.VALUE_JS(n));
        did = `typed into #${n}${String(now).includes(String(text).slice(0, 50)) ? ', and checked it is there' : ' (the field now shows: "' + String(now).slice(0, 80) + '")'}`;
      } else if (action === 'keys') {
        const code = S.KEYCODES[String(key).toLowerCase()];
        if (!code) throw new Error(`Bob doesn't press "${key}" in the browser.`);
        if (n != null) await evalJs(S.FOCUS_JS(n, false));
        if (devtools) {
          const [k, c, vk, txt] = CDP_KEYS[code];
          await cdp('Input.dispatchKeyEvent', { type: txt ? 'keyDown' : 'rawKeyDown', key: k, code: c, windowsVirtualKeyCode: vk, ...(txt ? { text: txt } : {}) });
          await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: c, windowsVirtualKeyCode: vk });
        } else await evalJs(JS_KEY(n, CDP_KEYS[code][0]));
        did = `pressed ${code}`;
      } else if (action === 'select') {
        const problem = await evalJs(S.SELECT_JS(n, option));
        if (problem) throw new Error(problem);
        did = `picked "${option}" in #${n}`;
      } else if (action === 'scroll') {
        const y = await evalJs(S.SCROLL_JS(direction));
        did = `scrolled ${direction} (now ${y} px down the page)`;
      } else if (action === 'back') {
        if (!(await evalJs(JS_BACK))) throw new Error('There is no earlier page to go back to.');
        did = 'went back';
      } else throw new Error('Unknown action.');
      await settle();
      return { did, ...(await here()) };
    },
    async picture(file) {
      need();
      if (devtools) {
        const m = await cdp('Page.getLayoutMetrics');
        const v = m.cssVisualViewport || m.visualViewport || {};
        const width = Math.max(1, Math.round(v.clientWidth || 1280)), height = Math.max(1, Math.round(v.clientHeight || 800));
        const scale = Math.min(1, S.PICTURE_WIDTH / width);
        const shot = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: Math.round(v.pageX || 0), y: Math.round(v.pageY || 0), width, height, scale } });
        if (!shot?.data) throw new Error("Bob's browser couldn't take a picture.");
        writeFile(file, Buffer.from(shot.data, 'base64'));
        return file;
      }
      await call('shot', { file: String(file) }, 30000);
      return file;
    },
    close() { open = false; call('close').catch(() => {}); return true; },
    async forget() { open = false; await call('forget', {}, 30000); return true; }
  };
}
