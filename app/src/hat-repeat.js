// Dec 21 2026 (Lightsmith handoffs #100): a helper's steps have no cap (repository tasks were 40, hats 100), so a
// stuck helper is caught the same way as the main chat (brain.js repeatCheck): the same call with the same input,
// with nothing changed in between, is answered from its first result the second time and ends the helper's work the
// third time. "Nothing changed" means no other changing call (an edit, a command) ran since: running the tests again
// after an edit is new work, the same edit twice in a row is not.
// No imports: tools.js loads this early (through self-work-plan.js), before brain.js and brain-words.js are ready.
// The key is the tool's name and its input with the keys in order (like brain-words.js callKey), spaces kept.
const sorted = (a) => Array.isArray(a) ? a.map(sorted) : a && typeof a === 'object' ? Object.fromEntries(Object.keys(a).sort().map((k) => [k, sorted(a[k])])) : a;
const callKey = (name, args) => { let a = args; if (typeof a === 'string') { try { a = JSON.parse(a); } catch {} } return `${name}|${JSON.stringify(sorted(a ?? {}))}`; };
// Same rules and words as brain.js repeatCheck / repeatNote (not imported: brain.js loads this file's importers first).
const repeatCheck = (seen, key) => { const e = seen.get(key); if (!e) { seen.set(key, { count: 1, text: '' }); return 'new'; } e.count++; return e.count >= 3 ? 'stop' : 'repeat'; };
const repeatNote = (text) => `(Not done again: that exact call already ran this turn. Its result: ${String(text ?? '').slice(0, 300)}) Use it, or try something different.`;

export function hatRepeats(isLook = () => false) {
  const seen = new Map();
  let version = 0, lastChange = '';
  return {
    // 'new' (run it), 'repeat' (don't; hand back note) or 'stop' (don't, and end the helper's steps).
    check(name, args) {
      const key = `${version}|${callKey(name, args)}`;
      const said = repeatCheck(seen, key);
      return said === 'new' ? { said, key } : { said, key, note: repeatNote(seen.get(key)?.text) };
    },
    ran(name, args, key, text) {
      const e = seen.get(key); if (e) e.text = String(text ?? '');
      const k = callKey(name, args);
      if (!isLook(name) && !/^Error:/.test(String(text ?? '')) && k !== lastChange) { version++; lastChange = k; }
    }
  };
}
export const HAT_REPEAT_STOP = '(I asked for the same thing three times with nothing changed in between, so I stopped this part here.)';
