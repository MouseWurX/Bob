// Bob's home folder at start-up, shared by Bob.exe (electron/main.cjs) and Bob Light (light/start-core.mjs, Nov 30 2026).
// The questions and the move are the same in both; only how a question is shown differs, so each window passes `ui`:
//   ui.message({ type, title, message, detail, buttons, defaultId, cancelId }) -> Promise<index of the button pressed>
//   ui.pickFolder({ title, buttonLabel, defaultPath })                        -> Promise<folder, or '' for Cancel>
//   ui.busy(html) -> a function that closes it (a small "please wait" window; may do nothing)
//   ui.error(text)                                                              -> Promise or nothing
const fs = require('node:fs');
const path = require('node:path');

// 1.5.125: which home.json Bob writes when his home is chosen or moved: the one next to Bob.exe if that folder
// can be written (a zip or portable Bob), else %APPDATA%\Bob\home.json (a pointer only; Bob's things aren't there).
function homeFileFor({ exeDir, appData, mac = process.platform === 'darwin', exists = fs.existsSync, writable = (d) => { fs.accessSync(d, fs.constants.W_OK); return true; } }) {
  const here = path.join(exeDir, 'home.json');
  if (exists(here)) return here;
  try { if (writable(exeDir) && !mac) return here; } catch {}
  return path.join(appData, 'Bob', 'home.json');
}

// 1.5.125: a fresh Bob (no home.json, not inside a Bob folder, nothing at the old default) asks where to keep his
// things before anything is downloaded. Suggested: a Bob folder in the user's own folder, visible and never emptied
// by clean-up tools; AppData and the like are refused (src/home.js). Cancel keeps the suggestion.
async function askForHome(suggested, homeProblem, { synced, cloudWarning }, ui) {
  for (;;) {
    const r = await ui.message({
      type: 'question', title: 'Where should Bob keep his things?', buttons: [`Use ${suggested}`, 'Pick another folder…'], defaultId: 0, cancelId: 0, noLink: true,
      message: 'Where should I keep my things?',
      detail: `My models, programs, notes and settings live in one folder, apart from the program, so updating me never touches them. Models are big (10 to 60 GB) and slow to download again, so the folder should be a real one of your own, not a temporary place like AppData, and not a cloud-synced folder (OneDrive, Dropbox, Google Drive, iCloud): I always recommend against those, because every model would be uploaded and a sync can break one while I'm using it.\n\nSuggested: ${suggested}\n\nYou can move it later in Settings, "Bob's home folder".`
    });
    if (r !== 1) return suggested;
    const picked = await ui.pickFolder({ title: 'Pick a folder for Bob\'s things', buttonLabel: 'Keep my things here', defaultPath: path.dirname(suggested) });
    if (!picked) continue;
    let dir = picked;
    // A folder with other things in it gets a Bob folder inside, so Bob's things stay separate.
    let why = homeProblem(dir);
    if (why && /other things in it/.test(why)) { dir = path.join(dir, 'Bob'); why = homeProblem(dir); }
    if (!why) {
      // A cloud-synced folder is allowed, but Bob says clearly that he recommends against it and offers to pick again.
      const cloud = synced(dir);
      if (!cloud) return dir;
      const w = await ui.message({ type: 'warning', title: 'Bob', message: `That's a ${cloud} folder`, detail: cloudWarning(cloud, 'me'), buttons: ['Pick another folder…', 'Use it anyway'], defaultId: 0, cancelId: 0, noLink: true });
      if (w === 1) return dir;
      continue;
    }
    await ui.message({ type: 'warning', title: 'Bob', message: 'Not that folder', detail: why, buttons: ['OK'], noLink: true });
  }
}

// 1.5.125: "Move Bob's things" (Settings) left a note in home.json: copy everything to the new folder, then point at it.
// The old folder is only removed once every file is across, so a power cut mid-way loses nothing.
async function finishMove(home, file, ui) {
  const from = home.agentDir, to = home.moveTo;
  const note = (text) => { try { fs.writeFileSync(path.join(path.dirname(file), 'move-status.txt'), text); } catch {} };
  let close = null;
  try { close = ui.busy(`<b>Moving my things…</b><p>From ${from}<br>to ${to}.</p><p>This takes a while with big models. Please leave me to it.</p>`); } catch {}
  try {
    fs.mkdirSync(to, { recursive: true });
    const same = path.parse(path.resolve(from)).root.toLowerCase() === path.parse(path.resolve(to)).root.toLowerCase();
    let moved = false;
    if (same) { try { fs.rmdirSync(to); fs.renameSync(from, to); moved = true; } catch {} } // same drive: one rename, instant
    if (!moved) {
      fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, errorOnExist: false, force: true });
      // Every file across? Count and compare before anything is removed.
      const count = (d) => { let n = 0; const walk = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { if (e.isDirectory()) walk(path.join(x, e.name)); else n++; } }; walk(d); return n; };
      if (count(to) < count(from)) throw new Error('not every file came across');
    }
    const next = { ...home, agentDir: to };
    delete next.moveTo;
    if (next.config && path.resolve(next.config).toLowerCase().startsWith(path.resolve(from).toLowerCase() + path.sep)) next.config = path.join(to, path.relative(from, next.config));
    fs.writeFileSync(file, JSON.stringify(next, null, 1));
    if (!moved) fs.rmSync(from, { recursive: true, force: true });
    note(`moved ${from} -> ${to} at ${new Date().toISOString()}`);
    return next;
  } catch (e) {
    const next = { ...home };
    delete next.moveTo;
    fs.writeFileSync(file, JSON.stringify(next, null, 1));
    note(`move failed: ${e.message}`);
    await ui.error(`I couldn't move my things to ${to}: ${e.message}\n\nEverything is still in ${from}, and I'll carry on from there. The half-copied folder can be deleted.`);
    return next;
  } finally { try { close?.(); } catch {} }
}

module.exports = { homeFileFor, askForHome, finishMove };
