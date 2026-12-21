// Dec 21 2026 (Lightsmith handoffs #100): a helper's steps have no cap (repository tasks were 40, hats 100), so a
// stuck helper is caught the same way as the main chat (brain.js repeatCheck): the same call with the same input,
// with nothing changed in between, is answered from its first result the second time and ends the helper's work the
// third time. "Nothing changed" means no other changing call (an edit, a command) ran since: running the tests again
// after an edit is new work, the same edit twice in a row is not.
import { callKey } from './brain-words.js';
import { repeatCheck, repeatNote } from './brain.js';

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
