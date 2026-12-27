// Saved web pages for the loop test (Dec 27 2026, handoffs #165, from Models). With --web http://127.0.0.1:PORT every
// web request Bob's web_search and fetch_page make (the search page, robots.txt, a page, a redirect hop) goes to that
// address instead of the internet. Bob's own code does the rest as it does in the app: his search-page reading
// (parseDdg / parseMojeek), page cleaning (mainText), parts and find. Models writes the server; it searches their saved
// pages and lays results out the way DuckDuckGo's plain page does.
//
// What the server gets: GET <web>/fetch?url=<the wanted address, encoded>, with Bob's own headers and an X-Wanted-Url
// header holding the same address. What Bob gets back: its status, headers (content-type, location...) and body, used
// as if the real site had sent them. A redirect hop is asked for again the same way, so it never leaves the server.
//
// Only an address on this computer is taken (localhost, 127.x.x.x, ::1). While it is on, nothing reaches the real
// internet: a request to this computer (the llama-server, the saved-pages server) or to the --url brain goes as it is, and every other one
// goes to the server. Only global fetch is wrapped; Bob's SOCKS/proxy route is cleared in the loop test so no request
// takes another path.
import net from 'node:net';

const LOCAL = (host) => {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (/^::ffff:127\./.test(h)) return true;
  if (net.isIP(h) === 4) return /^127\./.test(h);
  if (net.isIP(h) === 6) return h === '::1';
  return false;
};
export const isThisComputer = LOCAL;

// The --web value, checked: { base } (no trailing slash) or { error } in plain words.
export function savedWebAddress(value) {
  const s = String(value ?? '').trim();
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`); } catch { return { error: `--web "${s}" isn't an address. Give one like http://127.0.0.1:8765.` }; }
  if (!/^https?:$/.test(u.protocol)) return { error: `--web takes an http address on this computer, like http://127.0.0.1:8765 (got ${u.protocol}).` };
  if (!LOCAL(u.hostname)) return { error: `--web only takes an address on this computer (localhost or 127.0.0.1), so nothing reaches the internet. Got ${u.hostname}.` };
  if (u.search || u.hash) return { error: '--web takes just the server address, without ? or #.' };
  return { base: u.href.replace(/\/+$/, '') };
}

// The address the server is asked, for a wanted address.
export const savedWebUrl = (base, wanted) => `${base}/fetch?url=${encodeURIComponent(String(wanted))}`;

// A fetch that sends every request off this computer to the saved-pages server. realFetch is the fetch it wraps.
// allow: other origins that go as they are (the --url llama-server, when it isn't on this computer).
export function savedWebFetch(base, realFetch = globalThis.fetch, { allow = [] } = {}) {
  const own = new Set(allow.map((a) => { try { return new URL(a).origin; } catch { return ''; } }).filter(Boolean));
  const asked = [];
  const f = async (input, init = {}) => {
    const isReq = typeof Request !== 'undefined' && input instanceof Request;
    const wanted = isReq ? input.url : String(input);
    let u;
    try { u = new URL(wanted); } catch { return realFetch(input, init); } // not an address: fetch says why
    if (LOCAL(u.hostname) || own.has(u.origin)) return realFetch(input, init);
    const headers = new Headers(isReq ? input.headers : undefined);
    for (const [k, v] of new Headers(init.headers || {})) headers.set(k, v);
    headers.set('x-wanted-url', u.href);
    asked.push(u.href);
    // redirect: manual, so a hop comes back to Bob (fetch_page follows hops itself) and is asked of the server again
    return realFetch(savedWebUrl(base, u.href), { method: 'GET', headers, redirect: 'manual', signal: init.signal ?? (isReq ? input.signal : undefined) });
  };
  f.asked = asked;
  return f;
}
