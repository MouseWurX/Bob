// Dec 6 (the owner: "If a game launches he should gracefully switch to gaming mode"). Before this, Bob only went into
// Gaming when he was already quiet (auto-session.js, every 2 minutes, and only with Auto session on), and never
// mid-job. Now, when a game takes hold of the graphics card (game-guard.js: another program, not Bob's own engine or
// a lent card, holding a real share of it), Bob does what the 🎮 button does, by himself: the running job is put
// aside in Tasks (not cancelled), the reply in progress stops cleanly, everything of his leaves the card and RAM
// (brains, the picture engine), and he sits in Gaming. When the game has let the card go for two readings in a row,
// he goes back to Normal and the put-aside jobs carry on from their last finished step.
// "Switch to Gaming when a game starts" (Settings, Speed & memory) is ON unless switched off: the owner asked for it as
// how Bob works, like Auto session. A 🎮 lock pressed by hand is never undone by this.
export const gameSwitchOn = (cfg) => cfg?.gameSwitch !== false;
export const GAME_WATCH_MS = 5000;
export const GAME_GONE_READS = 2; // the game must be gone this many readings in a row before Bob comes back

// The pure rule, so it can be tested. state: { inGame, goneReads, by } carried between readings.
// Returns { act: 'enter' | 'leave' | null, state }.
export function gameStep(cfg, held, state = {}) {
  const s = { inGame: false, goneReads: 0, ...state };
  if (!gameSwitchOn(cfg)) return { act: null, state: { ...s, inGame: false, goneReads: 0 } };
  if (held) {
    if (s.inGame || cfg?.gamingLock === true) return { act: null, state: { ...s, goneReads: 0 } };
    return { act: 'enter', state: { inGame: true, goneReads: 0, game: held } };
  }
  if (!s.inGame) return { act: null, state: s };
  const gone = s.goneReads + 1;
  if (gone < GAME_GONE_READS) return { act: null, state: { ...s, goneReads: gone } };
  return { act: 'leave', state: { inGame: false, goneReads: 0 } };
}

export const enterLine = (game) => `🎮 A game started (${game}), so I switched to Gaming: my brains are off the graphics card and out of RAM, and anything I was doing waits in Tasks. I'll carry on when the game closes.`;
export const leaveLine = 'The game has closed, so I\'m back in Normal and carrying on with anything that was waiting.';

// The watcher. brain: the Brain (gameBusy, gamingSwitch, broadcast, log). Returns stop().
export function startGameSwitch(brain, { every = GAME_WATCH_MS, timers = { setInterval, clearInterval } } = {}) {
  let state = {}, busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      const held = await brain.gameBusy?.();
      const r = gameStep(brain.cfg, held, state); state = r.state;
      if (r.act === 'enter') { brain.log?.('session', `a game holds the graphics card (${held}): Gaming, by itself`); await brain.gameMode?.(true); brain.broadcast?.({ type: 'announce', text: enterLine(held) }); }
      else if (r.act === 'leave') { brain.log?.('session', 'the game let the graphics card go: back to Normal'); await brain.gameMode?.(false); brain.broadcast?.({ type: 'announce', text: leaveLine }); }
    } catch {}
    finally { busy = false; }
  };
  const t = timers.setInterval(tick, every); t?.unref?.();
  return { stop: () => timers.clearInterval(t), tick, get state() { return state; } };
}
