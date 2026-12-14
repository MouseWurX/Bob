// Nov 30 2026: Private web's route without Chromium (src/route-fetch.js), for Bob Light and Bob in a browser tab.
// A fake SOCKS5 proxy and a fake HTTP proxy run on 127.0.0.1, in front of a fake site. Nothing leaves this computer.
import net from 'node:net';
import http from 'node:http';
import { routeFetch, tunnel, makeNodeRoute } from '../src/route-fetch.js';
import { routedFetcher } from '../src/private-web.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const listen = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

// The fake site: echoes what it got; /hop redirects to /end; sets a cookie Bob must not keep.
const seen = [];
const site = http.createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers, method: req.method });
  if (req.url === '/hop') { res.writeHead(302, { location: '/end' }); return res.end(); }
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => { res.writeHead(200, { 'content-type': 'text/plain', 'set-cookie': 'id=1' }); res.end(`hello ${req.method} ${req.url} ${body}`); });
});
const sitePort = await listen(site);

// The fake SOCKS5 proxy: no sign-in, CONNECT by name only. "blocked.example" is refused (code 2).
const socksAsked = [];
const socks = net.createServer((c) => {
  c.once('data', (hello) => {
    if (hello[0] !== 5) return c.destroy();
    c.write(Buffer.from([5, 0]));
    c.once('data', (req) => {
      const type = req[3];
      const name = type === 3 ? req.subarray(5, 5 + req[4]).toString() : '(an address)';
      const port = req.readUInt16BE(req.length - 2);
      socksAsked.push({ type, name, port });
      if (name === 'blocked.example') return c.end(Buffer.from([5, 2, 0, 1, 0, 0, 0, 0, 0, 0]));
      const up = net.connect(sitePort, '127.0.0.1', () => { c.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0])); c.pipe(up); up.pipe(c); });
      up.on('error', () => c.destroy());
    });
  });
});
const socksPort = await listen(socks);

// The fake HTTP proxy: CONNECT only.
const proxyAsked = [];
const proxy = http.createServer((req, res) => { res.writeHead(405); res.end(); });
proxy.on('connect', (req, c, head) => {
  proxyAsked.push(req.url);
  if (req.url.startsWith('nope.example')) { c.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  const up = net.connect(sitePort, '127.0.0.1', () => { c.write('HTTP/1.1 200 Connection established\r\n\r\n'); if (head?.length) up.write(head); c.pipe(up); up.pipe(c); });
  up.on('error', () => c.destroy());
});
const proxyPort = await listen(proxy);

try {
  const r = await routeFetch(`http://site.example:${sitePort}/a?q=1`, { headers: { 'x-test': 'yes', cookie: 'secret=1' } }, `socks5h://127.0.0.1:${socksPort}`);
  const text = await r.text();
  check('a page comes back through a SOCKS route', r.status === 200 && text === 'hello GET /a?q=1 ', text);
  check('the name goes to the route, never looked up here', socksAsked[0]?.type === 3 && socksAsked[0]?.name === 'site.example' && socksAsked[0]?.port === sitePort);
  check('headers go along, cookies never do', seen.at(-1).headers['x-test'] === 'yes' && !seen.at(-1).headers.cookie && !r.headers.get('set-cookie'));
  check('socks5:// works the same as socks5h://', (await (await routeFetch(`http://site.example:${sitePort}/b`, {}, `socks5://127.0.0.1:${socksPort}`)).text()) === 'hello GET /b ');
  const red = await routeFetch(`http://site.example:${sitePort}/hop`, {}, `socks5h://127.0.0.1:${socksPort}`);
  check('redirects are followed through the route too', red.status === 200 && (await red.text()) === 'hello GET /end ' && red.url.endsWith('/end') && socksAsked.length === 4);
  const post = await routeFetch(`http://site.example:${sitePort}/p`, { method: 'POST', body: 'x=1' }, `socks5h://127.0.0.1:${socksPort}`);
  check('a POST carries its body', (await post.text()) === 'hello POST /p x=1');

  let why = '';
  try { await routeFetch(`http://blocked.example:${sitePort}/`, {}, `socks5h://127.0.0.1:${socksPort}`); } catch (e) { why = e.message; }
  check('a refusal from the route stops the request, in plain words', /refused: not allowed by its rules/.test(why), why);
  const closed = await listen(net.createServer((c) => c.destroy()));
  const before = seen.length;
  why = '';
  try { await routeFetch(`http://site.example:${sitePort}/`, {}, `socks5h://127.0.0.1:${closed}`); } catch (e) { why = e.message; }
  check('a route that hangs up fails closed (never goes direct)', /closed the connection|down/.test(why) && seen.length === before, why);
  const down = await listen(net.createServer());
  await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }).then(async (p) => {
    let w = ''; try { await routeFetch(`http://site.example:${sitePort}/`, {}, `socks5h://127.0.0.1:${p}`); } catch (e) { w = e.message; }
    check('a route that is down says so', /is down/.test(w), w);
  });
  void down;

  const viaProxy = await routeFetch(`http://site.example:${sitePort}/c`, {}, `http://127.0.0.1:${proxyPort}`);
  check('an http:// proxy works through CONNECT', (await viaProxy.text()) === 'hello GET /c ' && proxyAsked[0] === `site.example:${sitePort}`);
  why = '';
  try { await routeFetch(`http://nope.example:${sitePort}/`, {}, `http://127.0.0.1:${proxyPort}`); } catch (e) { why = e.message; }
  check('a proxy that refuses stops the request', /proxy refused/.test(why), why);
  why = '';
  try { await tunnel('socks4://127.0.0.1:1', 'a', 80); } catch (e) { why = e.message; }
  check('socks4 is refused in plain words', /socks4 route/.test(why), why);
  why = '';
  try { await routeFetch('file:///etc/passwd', {}, `socks5h://127.0.0.1:${socksPort}`); } catch (e) { why = e.message; }
  check('only http and https', /only fetches http and https/.test(why));

  // Private web uses it when there's no window route.
  const f = await routedFetcher(`socks5h://127.0.0.1:${socksPort}`, { routed: makeNodeRoute() });
  check('private-web.js can use the Node route', (await (await f.fetch(`http://site.example:${sitePort}/d`, {})).text()) === 'hello GET /d ');
  const plain = await routedFetcher(`socks5h://127.0.0.1:${socksPort}`, { routed: null });
  check('without any window route, a SOCKS route now works instead of failing every request', Boolean(plain?.fetch) && (await (await plain.fetch(`http://site.example:${sitePort}/e`, {})).text()) === 'hello GET /e ');
} finally {
  site.close(); socks.close(); proxy.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
