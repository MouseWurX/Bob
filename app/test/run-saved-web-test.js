// Dec 27 2026 (handoffs #165): the loop test's --web option (model-lab/saved-web.mjs). Bob's real web_search and
// fetch_page run against a small saved-pages server on this computer; every request off this computer goes to it.
// The server is a stand-in started here; nothing of the real computer or the internet is used.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { savedWebAddress, savedWebFetch, savedWebUrl } from '../model-lab/saved-web.mjs';
import { Brain } from '../src/brain.js';
import { resetPacing } from '../src/web-search.js';
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, got === undefined ? '' : `(${String(got).slice(0, 600)})`); } };

// ---- the address check ----
check('127.0.0.1 is taken', savedWebAddress('http://127.0.0.1:8765/').base === 'http://127.0.0.1:8765');
check('localhost without http is taken', savedWebAddress('localhost:9000').base === 'http://localhost:9000');
check('::1 is taken', savedWebAddress('http://[::1]:9000').base === 'http://[::1]:9000');
check('a home-network address is refused', /only takes an address on this computer/.test(savedWebAddress('http://172.16.0.5:8765').error || ''));
check('a website is refused', /only takes an address on this computer/.test(savedWebAddress('https://example.com').error || ''));
check('a file address is refused', /http address/.test(savedWebAddress('file:///etc/passwd').error || ''));
check('a query is refused', /without \?/.test(savedWebAddress('http://127.0.0.1:1/?x=1').error || ''));
check('the wanted address is passed encoded', savedWebUrl('http://127.0.0.1:1', 'https://a.b/c?d=e&f') === 'http://127.0.0.1:1/fetch?url=https%3A%2F%2Fa.b%2Fc%3Fd%3De%26f');

// ---- a saved-pages server (Models writes the real one) ----
const seen = [];
const ARTICLE = `<html><head><title>Kestrel</title></head><body><nav>Main menu Donate Log in</nav><main><h1>Kestrel</h1>
<p>The common kestrel is a bird of prey of the falcon family. It hovers over open ground looking for voles.</p>
<p>${'Kestrels nest in old crow nests, cliffs and buildings. '.repeat(400)}</p><p>Its wingspan is 65 to 82 cm.</p></main><footer>Privacy policy</footer></body></html>`;
const ddg = (q) => q.includes('kestrel') ? `<html><body><div class="result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent('https://en.wikipedia.org/wiki/Kestrel')}&amp;rut=x">Common kestrel - Wikipedia</a>
<a class="result__snippet" href="#">The common <b>kestrel</b> is a bird of prey.</a></div></body></html>` : '<html><body><div class="no-results">No results.</div></body></html>';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const wanted = u.searchParams.get('url') || '';
  seen.push({ path: u.pathname, wanted, header: req.headers['x-wanted-url'], ua: req.headers['user-agent'] });
  if (u.pathname !== '/fetch' || !wanted) { res.writeHead(400); return res.end('bad'); }
  const w = new URL(wanted);
  if (w.pathname === '/robots.txt') { res.writeHead(404); return res.end(); }
  if (w.hostname === 'html.duckduckgo.com') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(ddg(w.searchParams.get('q') || '')); }
  if (w.href === 'https://en.wikipedia.org/wiki/Kestrel_(bird)') { res.writeHead(301, { location: 'https://en.wikipedia.org/wiki/Kestrel' }); return res.end(); }
  if (w.href === 'https://en.wikipedia.org/wiki/Kestrel') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(ARTICLE); }
  if (w.hostname === 'blocked.example') { res.writeHead(403, { 'content-type': 'text/html' }); return res.end('<title>Just a moment...</title> cloudflare'); }
  res.writeHead(404, { 'content-type': 'text/html' }); res.end('<html><body>Not saved.</body></html>');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

// The real fetch is never called for an outside address: a stand-in records what it is asked.
const real = globalThis.fetch;
const outside = [];
const guarded = (input, init) => { const u = new URL(String(input?.url ?? input)); if (!/^(127\.|localhost$|\[::1\]$)/.test(u.hostname)) { outside.push(u.href); throw new Error('reached the internet'); } return real(input, init); };
globalThis.fetch = savedWebFetch(base, guarded);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-savedweb-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });
const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readRoots: [innDir], readOnlyRoots: [], recycleBin: false,
  models: { bob: 'qwen3-4b:latest' }, engine: 'ollama', ollamaUrl: 'http://127.0.0.1:1', webSearch: true };
const brain = new Brain(cfg, () => {});
clearInterval(brain.reminderTimer);
resetPacing({ wait: async () => {} });
try {
  const found = String(await brain.tools.web_search.run({ query: 'common kestrel' }, {}));
  check('web_search reads the saved search page with Bob\'s own reader', /Common kestrel - Wikipedia/.test(found) && /https:\/\/en\.wikipedia\.org\/wiki\/Kestrel/.test(found), found);
  const dd = seen.find((s) => /duckduckgo/.test(s.wanted) && !/robots/.test(s.wanted));
  check('the search page address is passed along, in the query and the header', dd && /html\.duckduckgo\.com\/html\/\?q=common%20kestrel/.test(dd.wanted) && dd.header === dd.wanted, JSON.stringify(dd));
  check('robots.txt is asked of the server too', seen.some((s) => s.wanted === 'https://html.duckduckgo.com/robots.txt'));

  const none = String(await brain.tools.web_search.run({ query: 'zzqx' }, {}));
  check('no results: Bob tries Mojeek (asked of the server) and says to try other words', /Try different words/.test(none) && seen.some((s) => /mojeek\.com\/search\?q=zzqx/.test(s.wanted)), none);

  const page = String(await brain.tools.fetch_page.run({ url: 'https://en.wikipedia.org/wiki/Kestrel' }, {}));
  check('fetch_page cleans the saved page (menus off, words kept)', /bird of prey of the falcon family/.test(page) && !/Main menu Donate/.test(page) && !/Privacy policy/.test(page), page.slice(0, 300));
  check('a long page comes in parts', /part/i.test(page) && /fetch_page again/.test(page), page.slice(-300));
  const part2 = String(await brain.tools.fetch_page.run({ url: 'https://en.wikipedia.org/wiki/Kestrel', find: 'wingspan' }, {}));
  check('find gives the part with the words', /65 to 82 cm/.test(part2), part2.slice(-300));
  const hop = String(await brain.tools.fetch_page.run({ url: 'https://en.wikipedia.org/wiki/Kestrel_(bird)' }, {}));
  check('a redirect from the server is followed, and the next hop asked of the server', /falcon family/.test(hop) && seen.some((s) => s.wanted === 'https://en.wikipedia.org/wiki/Kestrel_(bird)'), hop.slice(0, 200));
  check('Bob\'s own headers go to the server', seen.some((s) => /Bob\/0\.1/.test(s.ua || '')));
  const miss = String(await brain.tools.fetch_page.run({ url: 'https://nowhere.example/page' }, {}).catch((e) => `Error: ${e.message}`));
  check('a page the server hasn\'t saved: its 404 is used as the site\'s', /Not saved/.test(miss), miss);
  const block = String(await brain.tools.fetch_page.run({ url: 'https://blocked.example/x' }, {}).catch((e) => `Error: ${e.message}`));
  check('a blocked page from the server is read as a block', /turned me away/.test(block), block);
  const home = String(await brain.tools.fetch_page.run({ url: 'http://172.16.0.1/' }, {}).catch((e) => `Error: ${e.message}`));
  check('Bob still refuses home-network links himself', /home network/.test(home), home);
  check('nothing reached the internet', outside.length === 0, outside.join(', '));
  check('local addresses go as they are (the brain\'s server)', (await globalThis.fetch(`${base}/fetch?url=${encodeURIComponent('https://en.wikipedia.org/wiki/Kestrel')}`)).status === 200 && seen.at(-1).header === undefined);
} finally {
  globalThis.fetch = real;
  server.close();
  try { brain.done?.(); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
}

// The loop test wires it in only when asked.
const loop = fs.readFileSync(new URL('../model-lab/loop-test.mjs', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
check('the loop test runs web_search and fetch_page for real only with --web', /\.\.\.\(web \? \['web_search', 'fetch_page'\] : \[\]\)/.test(loop) && /const web = o\.web \? savedWebAddress/.test(loop));
check('the loop test refuses a bad --web and stops', /if \(web\?\.error\) \{ console\.error\(web\.error\); process\.exit\(1\); \}/.test(loop));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
