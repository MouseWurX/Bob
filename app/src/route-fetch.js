// Nov 30 2026: Private web's route without Chromium, for Bob Light (light/README.md) and Bob in a plain browser tab.
// Bob.exe sends web_search and fetch_page through Chromium's own proxy support (electron/web-route.cjs). Without
// Electron there was only undici's ProxyAgent, which Bob doesn't ship, so a route stopped every request. This speaks
// the two proxy kinds itself, with nothing to install:
//   socks5:// and socks5h://  (Tor and friends): names are looked up by the proxy, never on this computer.
//   http:// and https://      an ordinary proxy, through CONNECT (so the proxy sees only the site's name, not the page).
// Fails closed like the Chromium route: if the route is down or refuses, the request fails; it never goes direct.
// Returns a standard Response. No cookies are kept or sent (nothing here stores any).
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';

const MAX_REDIRECTS = 5;
const STEP_MS = 20000;

function parseRoute(route) {
  const u = new URL(String(route || '').trim());
  const kind = /^socks5h?:$/i.test(u.protocol) ? 'socks5' : /^https?:$/i.test(u.protocol) ? u.protocol.replace(':', '').toLowerCase() : '';
  if (!kind) throw new Error(`Bob can't use a ${u.protocol.replace(':', '')} route without his own window. Use socks5:// (Tor) or an http:// proxy.`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  return { kind, host, port: Number(u.port) || (kind === 'socks5' ? 1080 : kind === 'https' ? 443 : 8080) };
}

// Reads exactly n bytes from a socket that is still in plain (handshake) mode.
function readBytes(sock, n) {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.length >= n) {
        sock.off('data', onData); sock.off('error', onErr); sock.off('close', onClose);
        sock.pause(); // keep anything after these bytes for the next read (or for TLS/HTTP on top)
        if (buf.length > n) sock.unshift(buf.subarray(n));
        resolve(buf.subarray(0, n));
      }
    };
    const onErr = (e) => { sock.off('data', onData); sock.off('close', onClose); reject(new Error(`The route closed the connection (${e.code || e.message}).`)); }; // Windows says ECONNRESET
    const onClose = () => { sock.off('data', onData); sock.off('error', onErr); reject(new Error('The route closed the connection.')); };
    sock.on('data', onData); sock.once('error', onErr); sock.once('close', onClose);
    sock.resume();
  });
}

const SOCKS_ERRORS = { 1: 'general failure', 2: 'not allowed by its rules', 3: 'network unreachable', 4: 'host unreachable', 5: 'connection refused', 6: 'time out', 7: 'command not supported', 8: 'address type not supported' };

// A plain TCP connection to host:port through the route, ready for TLS or HTTP on top.
export async function tunnel(route, host, port, { connect = net.connect, timeout = STEP_MS } = {}) {
  const r = parseRoute(route);
  const sock = await new Promise((resolve, reject) => {
    const s = r.kind === 'https' ? tls.connect({ host: r.host, port: r.port, servername: net.isIP(r.host) ? undefined : r.host }) : connect({ host: r.host, port: r.port });
    const t = setTimeout(() => { s.destroy(); reject(new Error(`The route (${r.host}:${r.port}) didn't answer.`)); }, timeout);
    s.once(r.kind === 'https' ? 'secureConnect' : 'connect', () => { clearTimeout(t); resolve(s); });
    s.once('error', (e) => { clearTimeout(t); reject(new Error(`The route (${r.host}:${r.port}) is down: ${e.code || e.message}.`)); });
  });
  try {
    if (r.kind === 'socks5') {
      sock.write(Buffer.from([5, 1, 0])); // version 5, one method: no sign-in
      const hello = await readBytes(sock, 2);
      if (hello[0] !== 5 || hello[1] !== 0) throw new Error('The SOCKS route wants a sign-in Bob doesn\'t have.');
      const name = Buffer.from(String(host), 'utf8');
      if (name.length > 255) throw new Error('That address is too long.');
      // Always by name (address type 3), so the route looks the name up: nothing is asked of this computer's DNS.
      sock.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]));
      const head = await readBytes(sock, 4);
      if (head[1] !== 0) throw new Error(`The SOCKS route refused: ${SOCKS_ERRORS[head[1]] || `code ${head[1]}`}.`);
      const len = head[3] === 1 ? 4 : head[3] === 4 ? 16 : head[3] === 3 ? (await readBytes(sock, 1))[0] : 0;
      await readBytes(sock, len + 2);
    } else {
      sock.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`);
      let head = '';
      while (!head.includes('\r\n\r\n')) {
        head += (await readBytes(sock, 1)).toString('latin1');
        if (head.length > 8192) throw new Error('The proxy\'s answer was too long.');
      }
      const code = Number(head.split(' ')[1]);
      if (code !== 200) throw new Error(`The proxy refused (${head.split('\r\n')[0]}).`);
    }
    sock.resume(); // the handshake paused it; the site says nothing until it's asked, so nothing is lost
    return sock;
  } catch (e) { sock.destroy(); throw e; }
}

// fetch(url, opts) through the route. opts: method, headers, body (string or Buffer), signal, redirect.
export async function routeFetch(url, opts = {}, route, deps = {}) {
  let u = new URL(String(url));
  let method = String(opts.method || 'GET').toUpperCase();
  let body = opts.body ?? null;
  for (let hop = 0; ; hop++) {
    if (!/^https?:$/.test(u.protocol)) throw new Error(`Bob only fetches http and https through the route, not ${u.protocol}`);
    const secure = u.protocol === 'https:';
    const port = Number(u.port) || (secure ? 443 : 80);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const raw = await tunnel(route, host, port, deps);
    const headers = { ...Object.fromEntries(new Headers(opts.headers || {})), host: u.host, 'accept-encoding': 'identity', connection: 'close' };
    delete headers.cookie;
    const res = await new Promise((resolve, reject) => {
      const lib = secure ? https : http;
      const req = lib.request({
        // No agent: with one, Node would ignore createConnection and go direct. This way the only socket is the route's.
        method, path: u.pathname + u.search, headers,
        createConnection: () => (secure ? tls.connect({ socket: raw, servername: net.isIP(host) ? undefined : host }) : raw)
      }, resolve);
      const t = setTimeout(() => req.destroy(new Error('The site didn\'t answer through the route.')), STEP_MS);
      req.once('response', () => clearTimeout(t));
      req.once('error', (e) => { clearTimeout(t); reject(e); });
      if (opts.signal) { if (opts.signal.aborted) req.destroy(new Error('Stopped.')); else opts.signal.addEventListener('abort', () => req.destroy(new Error('Stopped.')), { once: true }); }
      if (body != null && method !== 'GET' && method !== 'HEAD') req.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : String(body)); else req.end();
    });
    const loc = res.headers.location;
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && loc && opts.redirect !== 'manual') {
      res.resume();
      if (opts.redirect === 'error') throw new Error('The site sent Bob elsewhere.');
      if (hop >= MAX_REDIRECTS) throw new Error('Too many redirects.');
      u = new URL(loc, u);
      if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === 'POST')) { method = 'GET'; body = null; }
      continue;
    }
    const out = new Headers();
    for (const [k, v] of Object.entries(res.headers)) if (k !== 'set-cookie') for (const one of [].concat(v)) out.append(k, String(one));
    const nobody = method === 'HEAD' || [204, 304].includes(res.statusCode);
    const response = new Response(nobody ? null : Readable.toWeb(res), { status: res.statusCode, statusText: res.statusMessage || '', headers: out });
    Object.defineProperty(response, 'url', { value: u.href });
    return response;
  }
}

// Same shape as electron/web-route.cjs makeWebRoute, so src/private-web.js can use either.
export function makeNodeRoute(deps = {}) {
  let last = '';
  return {
    async fetch(url, opts = {}, route) {
      if (!route) throw new Error('No route set.');
      last = String(route);
      const { dispatcher, once, credentials, ...rest } = opts || {};
      return routeFetch(url, rest, route, deps);
    },
    rule: () => last
  };
}
