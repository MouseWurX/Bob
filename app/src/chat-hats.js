// Who answers in this chat (Dec 13 2026, the owner asked for it). Each chat can have a hat of its own: Coding,
// Spreadsheets, Research, Images & video or Review. With one picked, every message in that chat goes straight to that
// copy of Bob (runHat in brain-hats.js), with no front-desk turn first. No pick: plain Bob, who still hands jobs to
// a hat himself when one fits. Picked with the 🎩 menu next to Effort; the chat heads under Bob's cube show it too.
// Never for guest chats (Discord, Telegram, Bob-Net) or a chat head's own chat, where someone else answers.
// Which chat wears which hat lives in inn\bob\chat-hats.json: { chatId: hat }.
import fs from 'node:fs';
import path from 'node:path';
import { HATS } from './persona.js';
import { PLAIN_HATS } from './brain-words.js';

export const MAX_HAT_CHATS = 2000;
export const hatsFile = (cfg) => path.join(cfg.dataDir, 'chat-hats.json');
const safeChat = (id) => String(id || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80);
// Chats where Bob's own copies never answer: guests (guest-...), Bob-Net guests, chat heads (head-...), the Telegram chat.
export const ownChat = (id) => Boolean(id) && !/^(guest-|head-)/.test(id) && id !== 'telegram';
export const isHat = (hat) => Object.hasOwn(HATS, String(hat || ''));

// The choices, in the menu's order. '' is plain Bob. Made when asked (brain-words.js and persona.js load in a circle).
export const hatChoices = () => [{ id: '', label: 'Bob' }, ...Object.keys(HATS).map((id) => ({ id, label: PLAIN_HATS[id] || HATS[id].label }))];
export const hatLabel = (hat) => (isHat(hat) ? PLAIN_HATS[hat] || HATS[hat].label : 'Bob');

export function readHats(cfg) {
  try { const v = JSON.parse(fs.readFileSync(hatsFile(cfg), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

// This chat's hat, or '' (none picked, a hat that no longer exists, or a chat where Bob's copies don't answer).
export function hatFor(cfg, chatId) {
  const id = safeChat(chatId);
  if (!ownChat(id)) return '';
  const hat = readHats(cfg)[id];
  return isHat(hat) ? hat : '';
}

// Pick (or clear, with '') this chat's hat. Returns the hat now worn.
export function setHat(cfg, chatId, hat) {
  const id = safeChat(chatId);
  if (!id) throw new Error('Which chat?');
  if (!ownChat(id)) throw new Error('Someone else answers in this chat, so it can\'t wear one of my hats.');
  const want = String(hat || '');
  if (want && !isHat(want)) throw new Error('I don\'t have that hat.');
  const all = readHats(cfg);
  delete all[id];
  if (want) all[id] = want; // newest last, so the oldest go first past the limit
  const kept = Object.fromEntries(Object.entries(all).filter(([, v]) => isHat(v)).slice(-MAX_HAT_CHATS));
  fs.mkdirSync(path.dirname(hatsFile(cfg)), { recursive: true });
  fs.writeFileSync(hatsFile(cfg) + '.part', JSON.stringify(kept));
  fs.renameSync(hatsFile(cfg) + '.part', hatsFile(cfg));
  return want;
}

// What the page sees.
export function hatsView(cfg, chatId = '') {
  return { hat: hatFor(cfg, chatId), canWear: ownChat(safeChat(chatId)), choices: hatChoices() };
}
