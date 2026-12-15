// Bob's own chats as chat heads (Dec 13 2026, the owner asked for it). Under Bob's cube, beside the other chat heads
// (Discord, Telegram, the companies), a small cube for each of your newest chats with Bob: it glows while Bob works
// in that chat and shows which hat answers there (chat-hats.js). Click one to open that chat; + starts a new one.
// Only the files' dates are read every look; the newest few chats are opened for their titles.
import fs from 'node:fs';
import { chatIds, chatFile, readChat, chatTitle } from './chats.js';
import { hatFor, hatLabel, ownChat } from './chat-hats.js';
import { clearedAt } from './fade-chat.js';

export const CHAT_HEADS = 4; // how many of your newest chats get a head

// A colour of the chat's own, the same every time (0..359), from its id.
export function chatHue(id) {
  let h = 0;
  for (const c of String(id || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

// Dec 14 2026 (the owner): old test chats (left by Lab and test runs against a live Bob, like trial-D5b-050629) took
// the heads. A test chat's id starts with trial-, retest-, bench-, lab- or test-, or ends in -test (or is test, test2).
// Anchored, so contest or latest-news are never caught.
export const testChat = (id) => /^(trial|retest|bench|lab)-|(^|-)test\d*$|^test-/i.test(String(id || ''));

// Nothing to show: the chat file has no messages, or Clear chat emptied it (cleared at or after its newest message).
function blank(cfg, id, msgs) {
  if (!msgs.length) return true;
  const cleared = clearedAt(cfg, id);
  return cleared > 0 && cleared >= Math.max(0, ...msgs.map((m) => Number(m?.at) || 0));
}

// busy(id): Bob is working on (or has queued) a message in that chat. now: the chat open in the window, always shown.
export function chatHeads(cfg, { busy = () => false, now = '', n = CHAT_HEADS, stat = (f) => fs.statSync(f).mtimeMs, read = readChat } = {}) {
  const dated = [];
  for (const id of chatIds(cfg)) {
    if (!ownChat(id) || id === 'ask-box') continue; // the little Ask box (ask.js) keeps its own chat
    if (testChat(id) && id !== now) continue;
    let at = 0; try { at = stat(chatFile(cfg, id)); } catch { continue; }
    dated.push({ id, at });
  }
  dated.sort((a, b) => b.at - a.at);
  // Newest first, reading each chat only until there are enough heads; an empty or cleared one is passed over.
  const pick = [];
  for (const c of dated) {
    if (pick.length >= n) break;
    let msgs = []; try { msgs = read(cfg, c.id); } catch {}
    if (c.id !== now && blank(cfg, c.id, Array.isArray(msgs) ? msgs : [])) continue;
    pick.push({ ...c, msgs });
  }
  if (now && ownChat(now) && now !== 'ask-box' && !pick.some((c) => c.id === now)) {
    const open = dated.find((c) => c.id === now);
    if (open) { let msgs = []; try { msgs = read(cfg, now); } catch {} pick[pick.length >= n && n > 0 ? pick.length - 1 : pick.length] = { ...open, msgs }; }
  }
  return pick.map(({ id, at, msgs }) => {
    let title = '(empty chat)'; try { title = chatTitle(Array.isArray(msgs) ? msgs : []); } catch {}
    const hat = hatFor(cfg, id);
    return { id, title: id === 'main' && title === '(empty chat)' ? 'Main chat' : title, at, hue: chatHue(id), busy: busy(id) === true, hat, hatLabel: hatLabel(hat) };
  });
}
