// Bob's own chats as chat heads (Dec 13 2026, the owner asked for it). Under Bob's cube, beside the other chat heads
// (Discord, Telegram, the companies), a small cube for each of your newest chats with Bob: it glows while Bob works
// in that chat and shows which hat answers there (chat-hats.js). Click one to open that chat; + starts a new one.
// Only the files' dates are read every look; the newest few chats are opened for their titles.
import fs from 'node:fs';
import { chatIds, chatFile, readChat, chatTitle } from './chats.js';
import { hatFor, hatLabel, ownChat } from './chat-hats.js';

export const CHAT_HEADS = 4; // how many of your newest chats get a head

// A colour of the chat's own, the same every time (0..359), from its id.
export function chatHue(id) {
  let h = 0;
  for (const c of String(id || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

// busy(id): Bob is working on (or has queued) a message in that chat. now: the chat open in the window, always shown.
// Dec 14 2026 (helpers, team.js): state(id) says 'working' or 'waiting' (queued behind another job), and helper(id) says
// whether the chat is a helper's and its part is done, so each head shows working, waiting or done.
export function chatHeads(cfg, { busy = () => false, state = () => '', helper = () => null, now = '', n = CHAT_HEADS, stat = (f) => fs.statSync(f).mtimeMs, read = readChat } = {}) {
  const dated = [];
  for (const id of chatIds(cfg)) {
    if (!ownChat(id) || id === 'ask-box') continue; // the little Ask box (ask.js) keeps its own chat
    let at = 0; try { at = stat(chatFile(cfg, id)); } catch { continue; }
    dated.push({ id, at });
  }
  dated.sort((a, b) => b.at - a.at);
  const pick = dated.slice(0, n);
  if (now && ownChat(now) && !pick.some((c) => c.id === now) && dated.some((c) => c.id === now)) pick[pick.length ? pick.length - 1 : 0] = dated.find((c) => c.id === now);
  return pick.map(({ id, at }) => {
    let title = '(empty chat)'; try { title = chatTitle(read(cfg, id)); } catch {}
    const hat = hatFor(cfg, id);
    const st = ['working', 'waiting'].includes(state(id)) ? state(id) : '';
    const h = helper(id);
    return { id, title: id === 'main' && title === '(empty chat)' ? 'Main chat' : title, at, hue: chatHue(id), busy: busy(id) === true || Boolean(st), state: st, helper: h ? { done: h.done === true } : null, hat, hatLabel: hatLabel(hat) };
  });
}
