// Checking Bob Light's browser window by hand (not part of Bob): run the window program with
//   BOB_LIGHT_CORE=<this file> bob-light
// It serves a small test page on 127.0.0.1, then opens, reads, types, clicks and takes a picture through the same
// light/browser.mjs the Browser hand uses, printing PASS/FAIL lines, and quits.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBridge } from './start-core.mjs';
import { makeLightBrowser } from './browser.mjs';

const root = process.env.BOB_APP_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bridge = makeBridge({ write: (s) => process.stdout.write(s) });
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { bridge.answer(buf.slice(0, i)); buf = buf.slice(i + 1); } });
const log = (t) => process.stderr.write(t + '\n');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };

const got = [];
const page = `<!doctype html><title>Bob test page</title><form action="/sent"><label>Search <input name="q"></label><button>Go</button></form><a href="/two">Second page</a><select name="s"><option>One</option><option>Two</option></select>`;
const site = http.createServer((q, r) => { got.push(q.url); r.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); r.end(q.url.startsWith('/two') ? '<!doctype html><title>Two</title><p>second</p>' : q.url.startsWith('/sent') ? `<!doctype html><title>Sent</title><p>${decodeURIComponent(q.url)}</p>` : page); });
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${site.address().port}/`;
// Bob's own page would be "base"; the test page sits on another port, so it's allowed.
const b = makeLightBrowser({ ask: bridge.ask, base: 'http://127.0.0.1:1', root });
try {
  const h = await b.open(url);
  check('a page opens in Bob\'s browser window', h.url.startsWith(url) && h.title === 'Bob test page', JSON.stringify(h));
  const s = await b.snapshot({});
  const field = s.items.find((i) => i.role === 'field'), link = s.items.find((i) => i.role === 'link'), sel = s.items.find((i) => i.role === 'select');
  check('the page is read with numbered things', Boolean(field && link && sel) && /Second page/.test(s.text), JSON.stringify(s.items.map((i) => i.role)));
  const t = await b.act({ action: 'type', n: field.n, text: 'hello bob' });
  check('typing goes into the field', /checked it is there/.test(t.did), t.did);
  const p = await b.act({ action: 'select', n: sel.n, option: 'Two' });
  check('picking an option works', /picked "Two"/.test(p.did));
  const k = await b.act({ action: 'keys', n: field.n, key: 'enter' });
  check('Enter sends the form', /\/sent\?q=hello\+bob/.test(k.url), k.url);
  const again = await b.open(url);
  check('a second page opens in the same window', again.url === url, JSON.stringify(again));
  const s2 = await b.snapshot({});
  const c = await b.act({ action: 'click', n: s2.items.find((i) => i.role === 'link').n });
  check('a click follows the link', c.url.endsWith('/two') && c.title === 'Two', JSON.stringify(c));
  const back = await b.act({ action: 'back' });
  check('back goes back', back.url === url, back.url);
  const file = path.join(os.tmpdir(), `bob-light-shot-${process.pid}.png`);
  try { await b.picture(file); check('a picture of the page is saved', fs.statSync(file).size > 1000, String(fs.statSync(file).size)); } catch (e) { check('a picture of the page is saved', false, e.message); }
  let refused = '';
  try { await b.open('http://127.0.0.1:1/settings.html'); } catch (e) { refused = e.message; }
  check('Bob\'s own pages are never opened there', /never Bob's own pages/.test(refused));
  check('the page\'s HTML can be read', /<form/.test(await b.html()));
  await b.forget();
  check('forget closes the window', !b.isOpen());
} catch (e) { check('no step failed', false, e.stack); }
log(`\n${pass} passed, ${fail} failed`);
site.close();
bridge.quit();
