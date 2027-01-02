// Bob's local server: serves the panel and a small API. Only listens on this PC.
import { headOfSession, headsView, cleanHeadLimits, HEADS } from './head-chat.js'; // Dec 6 2026 chat heads on your own key
import { caseFor, saveTest } from './my-tests.js';
import { lessonFor, saveChatLesson, isChatLesson, CHAT_SET_NAME } from './chat-lessons.js'; // Dec 6: Save as a lesson
import { labDir as labDirOf } from './lab-measure.js';
import { forgetRecord } from './tool-record.js';
import { readText, writeText, vaultOn } from './vault.js'; // 🔒 Lock my chats and memory
import { chatIds, chatInfo } from './chats.js'; // "Memory sources": the chat titles
import { today } from './tools.js';
import { ramNow, memGB } from './server-ram.js';
import { cpuLoad } from './speed-stats.js';
import os from 'node:os';
import { brainMode, BRAIN_MODES, keepTime } from './brain-mode.js';
import http from 'node:http';
import { lookText, LOOK_ID_RE } from './look.js';
import { cleanPersonality } from '../public/personality.js';
import { cleanHouseStyle } from '../public/house-style.js';
import { lookFor } from './look-colours.js';
import { pickFolder } from './pick-folder.js';
import { pickFile, ownEntries, ownModels, cleanOwnModels, ownId } from './own-models.js';
import { selfWorkView, gatherBrains, makeCodeCopy, applyCodeCopy, cleanSelfWork, repoNamed, codeCopyRoot } from './self-work.js'; // "Work on repositories"
import { catalogFileFor } from './llamacpp.js';
import { ensureTool } from './self-work-tools.js'; // 1.5.135 brains of your own
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cleanPresets, qwenPreset, QWEN_PRESETS } from './model-family.js';
import { loadConfig, appDir, saveSettings, saveRemote, replaceSettings, cleanProjects, VERSION, findOutput, saveDirProblem, applySaveDir, isInside, cleanRemoved, LANGUAGES } from './config.js';
import { presetsView, presetsOn, pickPreset } from './presets.js';
import { hatsView, setHat, hatLabel } from './chat-hats.js';
import { chatHeads } from './chat-heads.js';
import { Brain, apuHoldbackGB } from './brain.js';
import { redo, redoOn } from './redo.js';
import { msgMenu } from './msg-menu.js';
import { ModelShop, saveNameOf } from './models.js';
import { findAndLink, readLinks, findSummary } from './model-find.js'; // Dec 14 2026 models already on the drives
import { CatalogUpdates } from './catalog-update.js';
import { readPage, makeEntry, cleanAdded, mergeAdded, sweepAdded, ADDED_MAX } from './catalog-added.js';
import { findModels } from './catalog-find.js';
import { checkEngine, seedBundledEngine, goBackEngine, removeEngine, brainsEngineSettings, engineChoices, brainsEngineNow } from './engines.js';
import { onEngineFallback } from './engine-blocked.js';
import { sacNoticeOnce } from './app-control.js';
import { liveTrace, liveTracePart } from '../public/lab-watch-math.js';
import { cubeMap, cubeBrains, cubeShapes, listRecordings, startWatch } from './lab-watch.js';
import { LabQueue } from './lab-queue.js'; // Nov 11: the Lab's job queue
import { watchJobs } from './knowledge-build.js'; // Dec 8 Digest into knowledge
import { watchJobs as watchFitJobs, slotView as adapterSlot } from './moe-fit-build.js'; // Dec 8 Fit a big brain
import { labPhone } from './lab-plus.js'; // Lab item 110: Lab jobs tell your phone
import { recheckTick, QUIET_MIN } from './lab-recheck.js'; // Nov 11: check again after engine updates
import { EngineKeeper, keeperOn } from './engine-keeper.js';
import { autostartOn, setAutostart } from './autostart.js';
import { makePacker } from './pack-send.js'; // 1.5.211: pages sent packed (gzip) when the browser asks
import { applyWindowState } from './app-icon.js';
import { capabilities } from './capabilities.js';
import { cloudStatus, saveCloudKey, loadCloudKeyFile, reloadCloudKeyFiles, saveGithubToken } from './cloud.js';
import { moreTools as moreToolsOf, apiKeyName as apiKeyNameOf } from './more-tools.js'; // Dec 10 2026: the GitHub token box
import { keyValue as keyValueOf, saveKey as saveKeyIn } from './secret-box.js';
import { rentRoute } from './rental-routes.js'; // 1.5.127 rented brains
import { Lab, labRoute, labOn, labRoom } from './lab.js'; // 1.5.141 Computer Science Lab
import { startCalibrate, useCalibrated, calResult, calibrated } from './brain-calibrate.js'; // 1.5.205
import { refusalView, refusalLock, setRefusal, startRefusalCalibrate } from './refusal-switch.js'; // Dec 13 Answer without refusing (the cube's menu)
import { startGuppiCalibrate, guppiCalView, forgetProfile as forgetGuppiProfile, pcNow as guppiPcNow } from './guppi-calibrate.js'; // Nov 26 GUPPI calibrates this PC
import { splitRemoved } from './catalog-removed.js'; // 1.5.205
import { KOKORO_VOICES, DEFAULT_KOKORO_VOICE, stopVoices } from './tts.js';
import { receiveCarry, sendCarry, carryInOn } from './carry.js'; // Carry on on another Bob (item 140, off unless turned on)
import { glanceView, glanceOn, GLANCE_OFF, cardReader } from './glance.js'; // Your Bobs on the phone (item 141, off unless turned on)
import { loadReminders } from './tools.js';
import { wholeChat as wholeChatOf, chatTitle as chatTitleOf } from './chats.js';
process.on('exit', () => stopVoices()); // never leave a voice holding the graphics card
import { workshopDir, listWorkflows, ensureWorkshop } from './workshop.js';
import { SESSIONS, currentSession, sessionBrains, gaming as gamingOn } from './sessions.js';
import { autoSessionOn } from './auto-session.js';
import { ctxOn, stretchOn, choicesFor, pickedCtx, bobsPick, ctxGuide, SAFE_CTX } from './model-ctx.js';
import { SLOT_NAMES } from '../public/fit.js';
import { gamingCard, GAMING_CARD } from './gaming-card.js';
import { describe as describeFile, docPeek, pdfFile } from './files.js';
import { refuseForeign } from './guard.js';
import { hkSettings, cleanHousekeeping, cleanFolder, folderRefusal, KINDS } from './housekeeping.js';
import { banks as memoryBanks, recallOn } from './recall.js';
import { memorySources, forgetLine, sourcesOn } from './memory-more.js'; // memory items 87 to 89, off by default
import { cleanNotesFolders, isVault } from './doc-more.js'; // documents items 90 to 92, off by default
import { digestOn } from './digest.js'; // "Sunday digest", off by default
import { handsRoute } from './hands-routes.js';
import { ownKitCounts } from './own-kit.js';
import { quarantineRoute } from './quarantine-routes.js';
import { moreToolsRoute } from './more-tools-routes.js'; // 🧰 More tools (Settings, How Bob works)
import { schedulesRoute, startSchedules } from './hands-schedules.js';
import { routinesRoute, startRoutines } from './hands-routines.js'; // Routines (Settings, Hands; the editor is public/routines.html)
import { checkinsRoute, startCheckins } from './checkins.js';
import { adventureRoute } from './adventure.js';
import { gamesRoute } from './games.js';
import { telegramRoute, startTelegram } from './telegram.js';
import { promptsRoute } from './prompts.js'; // saved prompts and the / menu
import { discordRoute, startDiscord } from './discord.js';
import { doorRoute, doorSettingsRoute } from './claude-door.js'; // Hands for Claude
import { CodingAgents, agentsRoute } from './coding-agents.js'; // Nov 13 Coding agents
import { handsSettings, handOn } from './hands-settings.js';
import { runApproved } from './hands.js'; // Dec 10 2026 Wizard card Run button
import { splitLine } from './hands-run.js';
import { tuning, TUNING_KEYS, pictureFitReset } from './tuning.js';
import { gatherFacts, tipsFrom } from './pc-check.js';
import { speedTest, speedHistory } from './speed-test.js';
import { startEngineExtras, currentEngineNote } from './engine-extras-run.js'; // list items 94-100
import { effortSpeed } from './effort-speed.js'; // Effort: how much longer each level takes than Minimus
import { TUNING_FIELDS, cleanTuning, mergeTuning } from './engine-tuning.js';
import { EXTRA_SWITCHES, batteryNow, readingPick, readingSteps, READING_PICKS, TURBO_MEMS, turboMem, memTypeOf } from './engine-extras.js';
import { readSpeedLog, speedSeries } from './speed-log.js';
import { trainerState } from './lab-teach.js'; // 1.5.16x the Lab's Trainer pack, shown in Settings so it can be removed
import { phoneView, cleanPhonePatch, findAddresses, newPasscode, isTailscaleIp, homeNetOn } from './phone-access.js';
import { firewallState, changeRule, firewallHome, firewallUdp } from './firewall.js';
import { shareView, cleanSharePatch, saveShare, lendChat, lendRefusal, reviewRefusal, helloFor, bobNetRooms } from './share-brains.js';
import { lendCardRoute, doorIps, readNicDescs, isHomeIp, sameNet } from './share-card.js'; // Bob-Net: Lend my GPU
import { tailLinkLog } from './link-log.js'; // Bob-Net: the link log
import { wifiView, wifiSays, calibrate, putBack, cleanWifiWas, tcpTrip } from './wifi-tune.js'; // Bob-Net: Calibrate Wi-Fi
import { LinksCache, kindOfAddress, linksSay } from './links.js'; // Bob-Net: Check links
import { machineWord } from './platform.js';
import { checkHello } from './bob-net-check.js'; // 1.5.185 a bigger Bob checks the harder jobs
import { guestRoute, answerAway } from './share-jobs.js';
import { Pairing, myName } from './bob-net-pair.js';
import { partyView, Introductions } from './bob-net-party.js';
import { overlayView, cubeMood, cubeReader, cleanChatHeads, cleanGaps, isNetChat } from './net-overlay.js';
import { startGameSwitch } from './game-switch.js'; // Dec 6
import { IN_TEST } from './recycle.js';
import { gameGuard } from './game-guard.js'; // Nov 14: a game on the card turns Bob-Net asks away, Gaming or not // Nov 13 Bob-Net icons
import { OS, features } from './platform.js';
import { chatFilesOn, CHAT_FILES_OFF, FORMATS, MAX_IMPORT_BYTES, MAX_CHATS, saveChat, lookAtFile, bringIn, shareChat } from './chat-files.js';
import { revealFile } from './help-bundle.js';
import { BackupKeeper, backupView, makeBackup, readBackup, stageRestore, cleanBackup, isInsideDir, PART_IDS } from './backup.js';
import { rentKeyEnv } from './rental.js';
import { cleanReviewServer } from './review-server.js';
import { notesFile, ensureNotesFile } from './notes.js';
import { scorecard, forgetLearning } from './tool-learn.js';
import { clearDocCache } from './my-docs.js';
import { sandboxHolds } from './selftools.js';
import { makeAppsRoute, appsDoorView, saveAppsDoor } from './apps-door.js'; // Brains for other apps (/v1)
import { Lock, lockOn, lockView, lockPage, OPEN_WHILE_LOCKED } from './lock.js'; // 🔒 Passcode lock (off unless you turn it on)
import { LockReset, SpareKeeper } from './lock-reset.js'; // 🔑 Forgot the passcode? (off unless set up)
import { lockResetRoute, forgotRoute } from './lock-reset-routes.js';
import { emailAccountRoute, canSend, sendToSelf } from './email-account.js'; // 📧 Email account (Online services)
import { findOpenscad } from './parts3d.js';
import { model3dReady } from './model3d.js';
import { lockAtStart, secretsPatch, secretsView } from './secret-settings.js'; // 🔐 Locked secrets
import { cleanJobHelps, stopAfterStep, undoReceipt, keepDenyNote, pruneReceipts } from './job-helps.js'; // Settings, Jobs (items 51-61)
import { openAt } from './job-open.js';
import { harnessRoute } from './harness-routes.js'; // items 62 to 72 (src/harness.js), all off unless switched on
import { fadeRoute } from './fade-routes.js'; // Fade old messages, Clear chat and 🫥 Amnesia mode
import { visibleHistory, sweepAll, fadeOf } from './fade-chat.js';
import { amnesiaTick } from './amnesia.js';
import { watchRuns, endRun, engineCrashed } from './crash-catch.js'; // Catch crashes, Safe start
import { undoWatcher } from './settings-undo.js'; // Settings undo (last 20)
import { Weekly } from './weekly.js'; // Weekly stats
import { watchSettings } from './config.js';
import { everydayView, everydaySettings, Focus } from './everyday.js'; // 🗓 Everyday helpers (all off by default)
import { everydayRoute, trayDot } from './everyday-routes.js';
import { Profiles, profilesOn } from './profiles.js'; // 👥 Profiles on a shared replicant matrix
import { sweepTemp, startCheck } from './saving.js'; // items 229-240: saving safely, starting clean
import { changedTurns, undoTurn, undoLine, pruneTurns } from './turn-changes.js'; // item 238: Undo a whole turn
import { startWatchdog, frozeLine } from './hang-guard.js'; // item 214: a watchdog for Bob himself

const cfg = loadConfig();
// Dec 7 2026 Quiet tools (quiet-tools.js): every program Bob starts inherits its makers' "send no usage data" switches.
try { quietProcess(cfg.dataDir); } catch (e) { console.error(`Quiet tools: ${e.message}`); }
import { howtosRoute } from './howtos-routes.js';
import { ownModelsRoute } from './own-models-routes.js';
import { netFilesRoute } from './net-files-routes.js'; // Nov 14 Bob-Net file sharing and Brain Copying
import { Outbox, Inbox } from './bob-net-files.js';
import { saveRoute } from './save-routes.js';
import { voiceRoute } from './voice-routes.js';
import { privacyGate, PRIVACY_PATHS } from './privacy-services.js';
import { quietProcess } from './quiet-tools.js'; // Dec 7 2026: no tool Bob starts reports back to its maker
import { NetLog, installNetLog } from './net-log.js'; // Nov 23 2026: Where Bob connected // Nov 23 2026: a privacy card before a service goes on
import { searchBackupRoute } from './search-backup-routes.js'; // Nov 16: Backup search with a key
import { cleanFactsFirst } from './facts-first.js'; // Nov 16: Facts first
import { privateWebRoute } from './private-web-routes.js'; // Nov 16: Private web
import { noInternetRoute } from './no-internet-routes.js'; // Nov 27 2026: No internet
import { noInternetOn, blocksUrl } from './no-internet.js';
import { traceLogRoute } from './trace-log-routes.js'; // Nov 16: Monitoring log
import { talkView } from './talk.js'; // Talk with Bob (1.5.210)
import { refsRoute } from './refs-routes.js';
import { queueRoute } from './queue-routes.js';
import { updateRoute } from './update-routes.js';
import { tidyRoute } from './tidy-routes.js';
import { filesRoute } from './files-routes.js';
import { hfKeySaved } from './hf-sign-in.js'; // Nov 22 2026 gated brains: only whether a key is saved, never the key
// Catch crashes and Safe start (crash-catch.js): the "Bob is running" marker; a report of an unclean last end (switch on).
const logTail = () => { try { const t = fs.readFileSync(cfg.logbook, 'utf8'); return t.slice(-20000); } catch { return ''; } };
const crashState = watchRuns(cfg, { version: VERSION.label, logText: logTail });
globalThis.bobCleanExit = () => endRun(cfg); // Bob.exe says so when it quits on purpose
watchSettings(undoWatcher(cfg)); // Settings undo (last 20): records only while its switch is on
const weekly = new Weekly(cfg); // Weekly stats: counts only while its switch is on
// 1.5.76: the basic llama.cpp that comes inside Bob's download goes into his engine folder, if he has none yet.
try { if (seedBundledEngine(cfg)) console.error('Bob: set up the llama.cpp that came with him.'); } catch {}
const publicDir = path.join(appDir, 'public');

// llama.cpp speed settings, as the app shows them.
function speedView() {
  const lc = cfg.llamacpp || {};
  return { fit: typeof lc.fit === 'boolean' ? lc.fit : null, threads: lc.threads || null, batch: lc.batch || null, ubatch: lc.ubatch || null, ctx: lc.ctx || null, draft: lc.draft || { enabled: false, model: '', max: 16, min: 1, ngld: 99 }, modelArgs: lc.modelArgs || {}, args: lc.args || null, turbo: lc.turbo || {}, expertsPerWord: lc.expertsPerWord || {}, trainer: trainerState(cfg).ok, brainEngine: lc.brainEngine !== false, onBrainEngine: /[\\/]brain-engine[\\/]/.test(lc.exe || '') }; // 1.5.16x MTP per brain, the Lab's Trainer pack
}
// 1.5.41 Save folder, as Settings shows it: the folder now, Bob's own, and whether a picked one has gone.
// 1.5.79: the memory banks for Settings (general + one per project), and what the last message recalled.
function memoryBanksView() {
  let text = '';
  try { text = readText(cfg.memoryFile); } catch {}
  const last = brain?.lastRecall || null;
  return { banks: memoryBanks(cfg, text), last, file: cfg.memoryFile };
}

function saveDirView() {
  return { folder: cfg.painterDir, own: cfg.defaultPainterDir, picked: cfg.saveDir || '', custom: Boolean(cfg.saveDir) && !cfg.saveDirMissing, missing: cfg.saveDirMissing === true };
}
const clients = new Set();
// 1.5.53: the "Bob's thinking" window (public/mind.html) listens with ?mind=1. Only those windows get his thinking
// as it streams; while none is open, Bob doesn't even pass it along (brain.mindWatchers), so it costs nothing.
const mindClients = new Set();
const cubeClients = new Set(); // fNRI's small cube pages (see below)
const liveCubes = new Set(); // the cube pages with Real experts on: only these make Bob ask Brain Engine for the trace

let telegram = null; // Bob on Telegram (src/telegram.js), set once Bob's brain is ready
let discord = null; // Bob on Discord (src/discord.js), set once Bob's brain is ready
let cubeLoading = ''; // the brain fNRI's small cube last saw starting to load
const PROFILE_PRIVATE = ['/api/events', '/api/history', '/api/chat', '/api/chats', '/api/topics', '/api/search', '/api/memory', '/api/made', '/api/queue', '/api/everyday', '/api/email-account', '/api/users', '/api/fade', '/api/amnesia'];
let focus = null; // ⏱ the focus timer (everyday.js): holds taps on the shoulder until it ends
let lastTokenAt = 0; // Nov 13: when Bob's last word streamed out (his cube on another Bob's icon says replying)
const readCube = cubeReader();
function broadcast(ev) {
  if (focus?.hold(ev)) return;
  if (ev?.type === 'token') lastTokenAt = Date.now();
  if (ev?.type === 'think-start' && ev.model) ev = { ...ev, label: friendlyName(ev.model) }; // "Qwen 3.8 27B", not the raw tag
  const data = `data: ${JSON.stringify(ev)}\n\n`;
  // Dec 6 (the owner: "much of the thinking shows outside the chat box"): with the thinking bubble on (the default), his
  // thinking goes to the chat windows too, into the bubble above his answer, not only to a separate thinking window.
  const thinkEv = ev?.type === 'think' || ev?.type === 'think-start';
  for (const res of thinkEv ? (cfg.thinkBubble !== false ? new Set([...mindClients, ...clients]) : mindClients) : clients) res.write(data);
  if (ev?.type === 'status') { const l = ['waking', 'loading'].includes(ev.state) ? String(ev.model || '') : ''; if (l !== cubeLoading) { cubeLoading = l; if (cubeClients.size) cubeBrainsNow(); } } // once as a brain starts loading, and once as loading stops (a load that failed or was called off leaves no brain), not every progress line
  if (ev?.type === 'brain' && cubeClients.size) cubeBrainsNow(); // fNRI's small cube takes itself apart when its brain is let go
  if (ev?.type === 'load-progress' && cubeClients.size) { const d = `data: ${JSON.stringify({ type: 'cube-load', label: friendlyName(ev.model), pct: Math.max(0, Math.min(100, Number(ev.pct) || 0)) })}\n\n`; for (const res of cubeClients) res.write(d); } // 1.5.215: the load-in fills as the weights load
  try { weekly.watch(ev, () => brain.engine?.current || ''); } catch {} // Weekly stats (numbers only)
  try { telegram?.watch(ev); } catch {} // Bob on Telegram: only the Telegram chat's events, and only while it's on
  try { discord?.watch(ev); } catch {} // Bob on Discord: only Discord jobs' own events
  if (ev?.type === 'pair-done') try { introductions.soon(); } catch {} // 1.5.123: a new Bob on the list meets the others
}

const brain = new Brain(cfg, broadcast);
// Dec 6 2026 (head-chat.js): the Cloud helpers, each with its chat head's limit and this month's spending.
function cloudWithHeads() {
  const heads = headsView(cfg, { env: rentKeyEnv(), rows: brain.rentals.ledger.load() });
  // Dec 10 2026: head.id is the limit's own id; heads lists a key's fixed-model heads (Gemini: Carbon, Neon, Hydrogen).
  return cloudStatus(cfg).map((c) => {
    const h = heads.find((x) => HEADS[x.id].cloud === c.id);
    const own = heads.filter((x) => HEADS[x.id].cloud === c.id && x.fixed && !x.hidden).map((x) => ({ id: x.id, name: x.name, model: x.model, what: x.what, chat: x.chat }));
    const gh = moreToolsOf(cfg).apis.find((x) => /^https:\/\/api\.github\.com$/i.test(x.base)); let github = false; try { github = Boolean(gh && keyValueOf(apiKeyNameOf(gh.id))); } catch {}
    return h ? { ...c, github, head: { id: h.limitId, limit: h.limit, spent: h.spent }, ...(own.length ? { heads: own } : {}), ...(cfg.cloudKeyFiles?.[c.id] ? { keyFile: cfg.cloudKeyFiles[c.id] } : {}) } : c;
  });
}
// Dec 10 2026 (cloud.js): a key kept in a file (Settings, Connectors, Load from a file) is read again at each start.
reloadCloudKeyFiles(cfg).then((r) => { for (const x of r) brain.log('settings', `${x.id}: key file ${x.ok ? 'read, key saved (locked)' : 'couldn\'t be read; the saved key stays'}`); }).catch(() => {});
brain.netLog = installNetLog(new NetLog({ dir: cfg.dataDir, cfg, agents: () => brain.codingAgents?.summary?.().total || 0 })); // Nov 23 2026: Where Bob connected (net-log.js)
// Nov 27 2026: No internet's gate for the desktop app's browser windows (electron/net-gate.cjs), which use Chromium's own
// network, not Node's. Same rules, and each stop goes in Where Bob connected, tool 'Bob\'s browser'.
globalThis.bobNetGate = {
  on: () => noInternetOn(cfg),
  blocksUrl: (url) => blocksUrl(url, cfg),
  note: (url) => { try { brain.netLog.add(new URL(url).hostname, Number(new URL(url).port) || 443, { blocked: true, tool: 'Bob\'s browser' }); } catch {} }
};
brain.gameBusy = gameGuard(); // Nov 14 (game-guard.js): what holds the card, read at most every 5 s
if (!IN_TEST) startGameSwitch(brain); // Dec 6 (game-switch.js): a game starts, Bob goes into Gaming by himself
brain.linksCache = new LinksCache(); // which links this machine has, read in the background for the hello (src/links.js)
// Item 214: a helper thread notices when this server stops answering for a minute (it notes it in the logbook), and
// when it answers again the window hears about it, with a Restart button where Bob can restart himself.
startWatchdog({ logbook: cfg.logbook, timeZone: cfg.timeZone, onBack: ({ secs }) => {
  brain.log('watchdog', `back after not answering for ${secs} s`);
  broadcast({ type: 'froze', secs, text: frozeLine(secs), canRestart: typeof globalThis.bobHome?.restart === 'function' });
} });
pruneReceipts(cfg); // Settings, Jobs: a receipt's Undo lasts a week
pruneTurns(cfg); // item 238: a turn's Undo lasts a week
process.on('exit', () => { try { brain.flushQueue(); } catch {} }); // item 230: steps not saved yet go in now
// Nov 13 Coding agents (src/coding-agents.js, off unless switched on): Claude Code, Codex, Gemini CLI and others side by side.
// 👥 Each user has their own coding agents, list and sign-in folders (inn\profiles\<id>\coding-agents.json,
// agent-accounts\), so nobody runs anyone else's agents or accounts. A person's runs carry on after a switch; only the
// person who's in hears about them.
const agentsBy = new Map();
const whoNow = () => cfg.profileNow || 'main';
const agentsOf = (who) => {
  if (!agentsBy.has(who)) {
    const c = who === 'main' ? cfg : Object.create(cfg, { dataDir: { value: path.join(cfg.innDir, 'profiles', who), enumerable: true } });
    agentsBy.set(who, new CodingAgents(c, { broadcast: (m) => { if (whoNow() === who) broadcast(m); }, log: (k, t) => brain.log(k, t) }));
  }
  return agentsBy.get(who);
};
Object.defineProperty(brain, 'codingAgents', { get: () => agentsOf(whoNow()), configurable: true });
const agentsAll = () => [...agentsBy.values()];
agentsOf('main'); // the owner's, from the start, as before
process.on('exit', () => { for (const a of agentsAll()) { try { a.stopAll(); } catch {} } }); // a run never outlives Bob
process.on('exit', () => { try { lab?._console?.stopAll(); } catch {} }); // 15 Nov the Forge console's commands and brain go with Bob
// Items 233, 234, 239 and 240: what start-up set aside or put back, old temp files cleared, and the start-up check: one
// line in the logbook; a note in the chat only when something is wrong.
for (const t of cfg.saveNotes || []) brain.log('saving', t);
if (cfg.settingsFixed?.length) brain.log('settings', `went back to the default for ${cfg.settingsFixed.join(', ')} (the saved value was the wrong kind)`);
{
  const swept = sweepTemp([cfg.innDir, cfg.dataDir, cfg.painterDir]);
  if (swept.files) brain.log('saving', `cleared ${swept.files} temp file${swept.files === 1 ? '' : 's'} left by a save that was cut off`);
  let check = null; try { check = startCheck(cfg); } catch {}
  if (check) {
    brain.log('saving', check.line);
    if (!check.ok) { const t = setTimeout(() => { for (const p of check.problems) broadcast({ type: 'announce', text: `⚠️ ${p}` }); }, 20e3); t.unref?.(); }
  }
}
if (brain.engine) brain.engine.onCrash = (x) => engineCrashed(cfg, { ...x, version: VERSION.label, logText: logTail() }); // Catch crashes
// Global shortcut (electron/main.cjs): Bob.exe registers the key while the switch is on. Nothing in a browser.
const applyShortcut = (g) => { try { globalThis.bobGlobalAsk?.(g, cfg.port); } catch {} };
setTimeout(() => applyShortcut(cfg.globalAsk), 1500).unref?.();
const appsRoute = makeAppsRoute({ brain, cfg, version: VERSION.label || String(VERSION) });
lockAtStart(cfg, (k, t) => brain.log(k, t)); // 🔐 Locked secrets: notes from opening the box, then any plain keys from an older Bob locked away
if (cfg.engineMoved?.length) brain.log('settings', `brains now run on ${cfg.llamacpp.brainEngine !== false && brainsEngineNow(cfg) === 'brainengine' ? 'Brain Engine' : 'plain llama.cpp'} (was set to ${cfg.engineMoved.join(' and ')}; Brain Engine is the only engine for my brains now)`); // 1.5.196
// 1.5.97 Pair Bobs (src/bob-net-pair.js): find them on Tailscale, a Yes card there, passcodes swapped.
const pairing = new Pairing(cfg, { broadcast, log: (k, t) => brain.log(k, t), version: VERSION, ownAddresses: () => tailscaleIps().map((ip) => `${ip}:${cfg.port}`), home: () => (remoteHome ? doorIps() : []), vouched: (a, t) => introductions.vouched(a, t) });
if (brain.lenders) brain.lenders.lookHome = () => (remoteHome ? pairing.find() : null); // 1.5.214: a paired Bob lost on Tailscale is looked for at home
// 1.5.123 Pass my Bob-Net along (src/bob-net-party.js): your Bobs introduce each other; also the party in Now running.
const readCardNow = cardReader(); // Your Bobs on the phone: one card reading every 20 s at most
const introductions = new Introductions(cfg, { lenders: brain.lenders, pairing, log: (k, t) => brain.log(k, t) });
setTimeout(() => introductions.soon(0), 60_000).unref(); // once Bob is up, and then every hour
setInterval(() => introductions.soon(0), 3600_000).unref();
// Fade old messages (fade-chat.js), delete mode: turns past their time go from disk; 🫥 Amnesia mode's "turn off by itself".
setInterval(() => {
  try { const f = fadeOf(cfg); if (f.on && f.mode === 'delete' && !cfg.profileNow && sweepAll(cfg, brain, chatIds(cfg)) > 0) broadcast({ type: 'chat-faded' }); } catch {}
  try { if (amnesiaTick(cfg, { brain, made: brain.made })) { brain.log('chat', 'Amnesia mode off by itself: that stretch is forgotten'); broadcast({ type: 'amnesia-off' }); } } catch {}
}, 60_000).unref();
// Nov 13 (card-guard.js): while a window is open, a look at the card every 30 s, so "Card busy" shows before a message.
setInterval(() => { if (clients.size) brain.cardWatch?.().catch(() => {}); }, 30_000).unref();
brain.mindWatchers = () => mindClients.size || (cfg.thinkBubble !== false ? clients.size : 0); // Dec 6: the chat's bubble shows it too
// fNRI's small cube in "Bob's thinking" listens with ?cube=1. On its own it glows for show while Bob thinks, which
// costs the engine nothing. With Real experts on (?cube=1&live=1) Bob asks Brain Engine which experts each reply used
// (that slows writing), and only while such a page is open. Off for everyone else.
// An older Brain Engine build can't report them either: then the cube says so instead of staying dark (before Update under Engines).
const cubeWhy = () => (brainsEngineNow(cfg) !== 'brainengine' ? 'The cube needs Brain Engine as the engine for Bob\'s brains (Settings > Engines). The engine in use now doesn\'t report which experts it picked.'
  : lab.traceProbe?.()?.experts === false ? 'This Brain Engine build is too old to report which experts it picked. Press Update on Brain Engine in Settings > Engines, and the cube lights up with the next reply.' : '');
// Which brains are loaded right now, by the names the cube knows them by. Told to the cube pages only.
// 1.5.215: only the newest look is told. Looking takes a moment (the engine asks the graphics card how much each brain
// holds), so a look started while a brain was still loading could finish after the look that found it gone, and
// leave the cube up with no brain loaded.
let cubeLook = 0;
async function cubeBrainsNow() {
  const mine = ++cubeLook;
  try {
    const now = await brain.engine.loaded(), labels = cubeBrains(now, friendlyName);
    if (mine !== cubeLook) return;
    // the shapes too, so the cube builds itself in one colour as a brain loads and waits there for the first reply
    const st = brain.state || {}, loading = ['waking', 'loading'].includes(st.state) && st.model ? String(st.model) : '';
    let shapes = []; try { shapes = cubeShapes(lab, [...now.map((m) => m?.name), loading], friendlyName, (m) => brain.engine.resolve?.(m)?.gguf); } catch {}
    if (mine !== cubeLook) return;
    const data = `data: ${JSON.stringify({ type: 'cube-brains', labels, shapes, loading: loading ? friendlyName(loading) : '' })}\n\n`; for (const res of cubeClients) res.write(data);
  } catch {}
}
if (brain.engine) {
  brain.engine.wantTrace = () => liveCubes.size > 0 && !cubeWhy();
  brain.engine.onTrace = (raw, model) => { const t = liveTrace(raw); if (!t) return; let map = null; try { map = cubeMap(lab, { model, label: friendlyName(model), experts: t.experts, layers: t.layers, kind: t.kind }); } catch {} // the colours, from this brain's newest scan
    const data = `data: ${JSON.stringify({ type: 'trace', label: friendlyName(model), ...t, ...(map ? { map } : {}) })}\n\n`; for (const res of liveCubes) res.write(data); }; // the real picks go to Real experts pages only
  // 1.5.210: the picks as he goes, word by word (Brain Engine 5 and later streams them), to Real experts pages only
  brain.engine.onTracePart = (raw, model) => { const t = liveTracePart(raw); if (!t || !liveCubes.size) return; const data = `data: ${JSON.stringify({ type: 'trace-part', label: friendlyName(model), ...t })}\n\n`; for (const res of liveCubes) res.write(data); };
}
// 1.5.38: when Downloads change, a job waiting for one (a song waiting for the music models) may be able to go.
const shop = new ModelShop(cfg, (ev) => { broadcast(ev); if (ev?.type === 'downloads') brain.downloadsChanged(); }, brain.engine);
// Nov 14 Bob-Net file sharing and Brain Copying (src/bob-net-files.js), off unless Settings, Bob-Net, Files and brains is on.
{
  const kind = (a) => kindOfAddress(a, brain.linksCache?.peek?.());
  const links = () => brain.linksCache?.peek?.();
  const gaming = () => gamingOn(cfg);
  brain.netOutbox = new Outbox(cfg, { lenders: brain.lenders, log: (k, t) => brain.log(k, t), gaming, linkKind: kind, links, from: () => cfg.windowsName || myName() || 'Bob' });
  brain.netInbox = new Inbox(cfg, { lenders: brain.lenders, bobFrom: (ip, name) => brain.netCards.bobFrom(ip, name), broadcast, log: (k, t) => brain.log(k, t), gaming, linkKind: kind, links, catalog: () => shop.catalog?.models || [], saveNameOf,
    addOwn: ({ name, gguf, mmproj }) => { const list = ownModels(cfg); if (list.some((o) => o.gguf.toLowerCase() === gguf.toLowerCase())) return; const next = cleanOwnModels([...list, { id: ownId(name, list), name, gguf, mmproj }]); if (next.length > list.length) { saveSettings(cfg, { ownModels: next }); brain.catalogNames = null; } } });
}
const lab = new Lab(cfg, { shop, brain, broadcast: labPhone(broadcast, () => lab.cfg) }); // 1.5.141; labPhone: "Tell my phone" (Lab item 110)
lab.version = VERSION.label; // 1.5.153 the foot of a saved Lab result
// Nov 11: the Lab's job queue (lab-queue.js), its fNRI scans for My Lab, and the check after engine updates.
lab.listScans = () => lab.brains().flatMap((b) => listRecordings(cfg, b).map((x) => ({ brain: b.name, brainId: b.id, id: x.id, name: x.name, when: x.when, at: x.at, skills: x.skills.length }))).sort((a, b) => b.at - a.at);
lab.queue = new LabQueue(lab, {
  starters: { challenge: (x) => lab.startChallenge(x.challenge, { unload: true }), ladder: (x) => lab.startLadder({ from: x.from, types: x.types }, { unload: true }), watch: (x) => startWatch(lab, x, { unload: true }) },
  busy: () => brain.turns.size > 0 || brain.queue.some((j) => j.state === 'waiting') || Boolean(shop.job),
  idle: () => Date.now() - brain.lastActivity >= QUIET_MIN * 60e3,
  onTick: () => { try { const v = lab.engineView(); recheckTick({ lab, queue: lab.queue, mainId: cfg.models?.bob, version: v.version ? `${v.name} ${v.version}` : '', engine: v.version ? `${v.name} ${v.version}` : '', rows: lab.scores() }); } catch {} }
});
lab.queue.start();
// Dec 8 Digest into knowledge (knowledge-build.js): Bob's chat can start it too, and running jobs are looked after.
brain.lab = lab;
watchJobs(lab);
watchFitJobs(lab); // Dec 8 Fit a big brain (moe-fit-build.js): queued fit jobs get the card
// 1.5.184 Auto-update engines (src/engine-keeper.js): on unless switched off in Settings, Engines. Checks two
// minutes after start and about daily; updates only while no brain is loaded on that engine and nothing is busy.
// 1.5.203: Bob went back to the engine he had before because Windows blocked the new one: say so in chat, once.
onEngineFallback((r) => { try { brain.log('engine', r.say); broadcast({ type: 'announce', text: r.say }); } catch {} });
// 1.5.204 Smart App Control (src/app-control.js): on Windows with it on or in trial mode, one plain heads-up, once.
{ const t = setTimeout(() => { sacNoticeOnce(cfg, { say: (text) => { try { brain.log('engine', text); broadcast({ type: 'announce', text }); } catch {} } }).catch(() => {}); }, 60e3); t.unref?.(); }
const engineKeeper = new EngineKeeper(cfg, {
  check: (id) => shop.engineLatest(id),
  loaded: () => Promise.race([brain.engine.loaded(), new Promise((r) => setTimeout(() => r([]), 2500))]),
  busy: () => (brain.turns.size > 0 || brain.queue.some((j) => j.state === 'waiting') ? "I'm working on something" : lab.job ? 'the Lab is busy' : shop.active?.size ? 'a download is running' : shop.job ? 'Get models is busy' : ''),
  queue: (id) => shop.download('engine:' + id),
  download: (id) => shop.dl.find((d) => d.id === 'engine:' + id) || null,
  say: (text) => { brain.log('settings', text); broadcast({ type: 'announce', text }); }
}).start();
// List items 94-100 (src/engine-extras-run.js): speed history, the next brain read ahead, Laptop mode and the new card
// test. Each part does nothing until its switch is on in Settings.
const extras = startEngineExtras({ cfg, brain, hardware: () => shop.hardware(), say: (text) => { brain.log('settings', text); broadcast({ type: 'announce', text }); } });
extras.cardCheck({ saveSettings }).catch(() => {});
// Back up and move (src/backup.js): the automatic backup checks once an hour and only saves with its switch on.
const backupKeeper = new BackupKeeper(cfg, { log: (t) => brain.log('settings', t), version: VERSION.label });
if (cfg.restored) brain.log('settings', `restore went in at start: ${cfg.restored.placed} file(s) from ${cfg.restored.from || 'a backup'}${cfg.restored.kept ? `, what they replaced is in ${cfg.restored.keptIn}` : ''}${cfg.restored.failed.length ? `, ${cfg.restored.failed.length} couldn't go in` : ''}`);
// 1.5.137: Bob's newest brain list from GitHub, only with "Auto-update the brain list" on (on unless switched off
// since Nov 30 2026): once a day, the first look a minute and a half after start, and Check now in Settings. Off: the
// shipped list, nothing fetched. Brains that need a newer Bob (minBob) are left out here.
const listUpdates = new CatalogUpdates(cfg, { log: (k, m) => brain.log(k, m), version: VERSION.label });
shop.catalog = mergeAdded(listUpdates.merge(shop.shipped), cfg);
const checkList = async () => { const r = await listUpdates.check(shop.shipped); shop.catalog = mergeAdded(listUpdates.merge(shop.shipped), cfg); return r; };
setTimeout(() => { if (listUpdates.due()) checkList().catch(() => {}); }, 90_000).unref();
setInterval(() => { if (listUpdates.due()) checkList().catch(() => {}); }, 3600_000).unref();
// 1.5.24: the card's size, for picture settings matched to it (only used when that switch is on).
// 1.5.137: this Bob's room (graphics card and memory), said in his Bob-Net hello. Built-in graphics count the part set
// aside for them, the same as the catalogue does here.
let myRoom = null;
shop.hardware().then((h) => { myRoom = { vramGB: h?.gpu?.integrated ? Number(h.gpu.reservedGraphicsGB) || 0 : Number(h?.vramGB) || 0, ramGB: Number(h?.ramGB) || 0 }; }).catch(() => {});
// Nov 22 (Legion Go test): a chat in the first seconds loaded before this answered, so built-in graphics were missed;
// apuRoom waits for it (up to a few seconds). Not enumerable, so it's never saved or backed up.
if (!cfg.gpuVramGB) Object.defineProperty(cfg, 'hardwareReady', { configurable: true, enumerable: false, value: shop.hardware().then((h) => { if (h?.gpu?.vramGB && !h.gpu.integrated) cfg.cardGB = h.gpu.vramGB; /* 1.5.71: built-in graphics aren't a card for pictures */ if (h?.gpu?.integrated) { cfg.sharedGraphics = true; cfg.reservedGraphicsGB = Number(h.gpu.reservedGraphicsGB) || 0; /* 1.5.133: the set-aside counts as room (apuRoom) */ } /* 1.5.79: but they get their own picture settings */ }).catch(() => {}) });
brain.shop = shop; // so Bob can tell when a model is on this replicant matrix but not assigned to a job
// 1.5.91: Bob fills a slot himself once its download is in (Get Bob ready, the chat's Set it up card): the same saves
// the window's Equip makes.
shop.equipHook = async (slot, value) => {
  if (slot.how === 'brain') return saveSettings(cfg, { sessionBrains: { [slot.id]: value } }); // only this job (it merges)
  if (slot.how === 'embed') { saveSettings(cfg, { housekeeping: cleanHousekeeping({ ...hkSettings(cfg), embedModel: value }) }); brain.housekeeper.noEmbed = false; return; }
  const patch = await shop.setRole(slot.id, value);
  brain.log('settings', `${slot.id} -> ${value} (put in its slot when its download finished)`);
  return patch;
};
shop.applyEquip().catch(() => {}); // anything finished while Bob was closed
startSchedules(brain); // ticks once a minute; nothing is ever due while the Schedules hand is off
startRoutines(brain); // Routines: a look at what starts each one, once a minute; nothing runs while the Routines Hand is off
startCheckins(brain); // 1.5.78: ticks once a minute; does nothing while Check-ins are off
telegram = startTelegram(brain); // does nothing (no request at all) unless Bob on Telegram is on and a bot token is set
discord = startDiscord(brain); // does nothing (no connection at all) unless Bob on Discord is on and a bot token is set
// Nov 18 2026: look for brains at every start, not only the first (a brain copied in by hand later was never seen).
shop.scan().catch(() => {});
// Dec 14 2026: the first time Bob starts (no found\links.json yet), he looks on every drive for models that are already
// there and links them into his models folder (src/model-find.js), then looks again. Never in tests or a temp folder.
let finding = null;
const findOnDrives = () => finding || (finding = findAndLink(cfg).then(async (r) => { await shop.scan().catch(() => {}); brain.log?.('models', findSummary(r)); return r; }).finally(() => { finding = null; }));
if (!IN_TEST && process.env.BOB_TEST !== '1' && cfg.findModelsAtStart !== false && !readLinks(cfg) && !path.resolve(cfg.agentDir || '').toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase())) setTimeout(() => findOnDrives().catch(() => {}), 20e3).unref?.();

function workshopView() {
  return { enabled: cfg.workshop?.enabled === true, port: Number(cfg.workshop?.port) || 8188, folder: workshopDir(cfg), count: listWorkflows(cfg).filter((w) => w.ok).length };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webm': 'video/webm', '.mp4': 'video/mp4', '.avi': 'video/x-msvideo', '.svg': 'image/svg+xml', '.mmd': 'text/plain; charset=utf-8', '.scad': 'text/plain; charset=utf-8', '.stl': 'model/stl', '.glb': 'model/gltf-binary', '.obj': 'model/obj',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg',
  '.gif': 'image/gif', '.m4a': 'audio/mp4', '.mov': 'video/quicktime', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8'
};

function send(res, code, body, type = 'application/json', extra = {}) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const packFile = makePacker();
function serveFile(res, dir, rel, extra = {}) {
  const file = path.resolve(dir, '.' + path.sep + rel);
  if (!file.startsWith(path.resolve(dir) + path.sep)) return send(res, 404, { error: 'not found' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'not found' });
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const gz = packFile(res.req?.headers?.['accept-encoding'], file, buf, type);
    if (gz) return send(res, 200, gz, type, { ...extra, 'content-encoding': 'gzip', vary: 'Accept-Encoding' });
    send(res, 200, buf, type, extra);
  });
}

// 1.5.95: a diagram file from the window that drew it (a PNG or PDF can be several MB as base64).
async function bigBody(req, limit = 36e6) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > limit) throw new Error('too big'); }
  return s ? JSON.parse(s) : {};
}

// A file sent as it is (Bring in chats), up to max bytes, as text.
async function rawBody(req, max) {
  const parts = [];
  let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Error('too big'); parts.push(c); }
  return Buffer.concat(parts).toString('utf8');
}
let chatImport = null; // the file being looked at in Bring in chats: { token, convs, at }
const safeChatId = (id) => String(id || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80);

async function body(req) {
  if (req.bobBodyError) throw req.bobBodyError; // read once (the privacy gate may have read it first)
  if (req.bobBody !== undefined) return req.bobBody;
  try {
    let s = '';
    for await (const c of req) { s += c; if (s.length > 16e6) throw new Error('too big'); } // Nov 24: 16 MB, past any brain's whole context (was 1 MB)
    req.bobBody = s ? JSON.parse(s) : {};
  } catch (e) { req.bobBodyError = e; throw e; }
  return req.bobBody;
}

// Block other websites from talking to Bob: check Host (DNS rebinding) and require
// a custom header on every POST (browsers won't send it cross-site without CORS, which we never grant).
const localHosts = new Set([`127.0.0.1:${cfg.port}`, `localhost:${cfg.port}`, `[::1]:${cfg.port}`]);
// 1.5.94: read again whenever "Bob-Net access" changes, so it works without a restart.
let remote, remoteOn, remoteHosts, authToken;
let remoteHome = false;
function readRemote() {
  remote = cfg.remote || {};
  remoteOn = Boolean(remote.enabled && remote.passcode && String(remote.passcode).length >= 6);
  remoteHosts = new Set((remote.hosts || []).map((h) => String(h).toLowerCase()));
  remoteHome = remoteOn && homeNetOn(remote); // Home network access (1.5.214: on unless switched off)
  authToken = crypto.createHash('sha256').update('bob:' + (remote.passcode || '') + ':' + cfg.agentDir).digest('hex');
}
readRemote();
// 1.5.116: the door at start-up works like the door opened later: Bob listens on 127.0.0.1 plus this replicant
// matrix's Tailscale addresses, never on every address. Only an explicit remote.bindAddress in config.json binds wide.
const startedWide = Boolean(remoteOn && remote.bindAddress);
const loginTries = [];
const winLock = new Lock(cfg, { log: (k, t) => brain.log(k, t) });
// 🔑 Forgot it? Codes go only to your own email account or your own Discord DMs (lock-reset.js).
const lockReset = new LockReset(cfg, winLock, { log: (k, t) => brain.log(k, t), send: {
  emailReady: () => canSend(cfg, { owner: true }), // 👥 always the owner's account, even while a user is in
  email: (text) => sendToSelf(cfg, 'Bob: your passcode reset code', text, { owner: true }),
  discordReady: () => Boolean(discord?.running && discord.settings().dmEnabled && discord.settings().ownerId),
  discord: async (text) => { const sent = await discord.dm(text); if (!sent?.length) throw new Error('Discord didn\'t take the message'); return {}; }
} });
const spareKeeper = new SpareKeeper(cfg, { call: (bob, path, o) => brain.lenders.call(bob, path, o), name: () => myName(), log: (k, t) => brain.log(k, t) });
const profiles = new Profiles(cfg, { brain, log: (k, t) => brain.log(k, t) }); // 👥 off unless turned on
focus = new Focus({ send: broadcast });
{ const t = setInterval(() => focus.tick(), 5000); t.unref?.(); }

// Phone access over Tailscale only: loopback or the Tailscale range (100.64.0.0/10).
function fromTailscaleOrLocal(addr) {
  const a = String(addr || '').replace(/^::ffff:/, '');
  if (a === '127.0.0.1' || a === '::1') return true;
  const m = a.match(/^100\.(\d+)\./);
  return Boolean(m && Number(m[1]) >= 64 && Number(m[1]) <= 127);
}
// "Home network access" (off unless switched on): a home-network address on this replicant matrix's own
// subnet counts too, never anything wider. Pairing still goes over Tailscale only.
function fromAllowed(addr) { return fromTailscaleOrLocal(addr) || (remoteHome && doorIps().some((m) => sameNet(m.address, addr, m.netmask) && isHomeIp(addr))); }
function hasCookie(req) {
  const c = String(req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith('bob_auth='));
  if (!c) return false;
  const v = Buffer.from(c.slice(9)), t = Buffer.from(authToken);
  return v.length === t.length && crypto.timingSafeEqual(v, t);
}
const LOGIN_PAGE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bob</title><link rel="icon" href="/icons/bob-32.png"><style>body{background:#1d1510;color:#f3e7d3;font:16px "Segoe UI",system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form{background:#2b1d14;padding:24px;border-radius:12px;display:grid;gap:12px;width:min(320px,90vw)}input,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #5a4030}input{background:#1d1510;color:#f3e7d3}button{background:#e7a64a;color:#2b1d14;font-weight:700;border:none}a{color:#e7a64a}p{margin:0;font-size:14px}</style></head><body><form method="post" action="/login">{{NEXT}}<img src="/icons/bob-192.png" width="64" height="64" alt=""><label for="c">Bob's passcode</label><input id="c" name="code" type="password" autocomplete="current-password" required><button>Come in</button>{{PHONE}}</form></body></html>`;
// Bob for iPhone: the login page remembers whether you came for the phone screen (/phone/) and goes back there.
const loginPage = (p) => LOGIN_PAGE_HTML.replace('{{NEXT}}', p.startsWith('/phone') ? '<input type="hidden" name="next" value="/phone/">' : '')
  .replace('{{PHONE}}', p.startsWith('/phone') ? '' : '<p>On a phone? <a href="/phone/">Open the phone screen</a></p>');

const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host).toLowerCase();
    const isLocal = localHosts.has(host) && fromTailscaleOrLocal(req.socket.remoteAddress) && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress);
    // 1.5.97: this replicant matrix's own Tailscale addresses always count, so a stale saved list (a renamed or re-joined
    // device) can't shut your other Bobs out.
    const isRemote = !isLocal && remoteOn && (remoteHosts.has(host) || ownTsHosts().has(host)) && fromAllowed(req.socket.remoteAddress);
    if (!isLocal && !isRemote) return send(res, 403, { error: 'bad host' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = url.pathname;
    // Brains for other apps (src/apps-door.js): /v1 for VS Code, OpenCode and scripts. Off unless switched on;
    // apps carry Bob's key instead of the phone's cookie, and come from another device only with that switch on too.
    if (p === '/v1' || p.startsWith('/v1/')) { await appsRoute({ req, res, p, remote: isRemote }); return; }
    // "Hands for Claude" (claude-door.js): the MCP door for apps on this replicant matrix. It has its own
    // locks (off unless switched on, this computer only, no web pages, a key per app), so it comes before the page checks.
    if (p === '/mcp') return doorRoute({ req, res, brain, isLocal });
    // Nov 13 Coding agents: Claude Code's status hooks and one agent asking another (agent-ask.mjs). Programs on this
    // replicant matrix, not pages: their own locks (this computer only, no web page origin, a key or a live run's token),
    // so they come before the page checks and still work while the window is locked.
    if ((p === '/api/coding-agents/hook' || p === '/api/coding-agents/ask') && req.method === 'POST') {
      if (!isLocal || req.headers.origin) return send(res, 403, { error: 'no' });
      // 👥 the user whose run or hook key it is, whoever is in now
      const raw = await body(req).catch(() => ({}));
      const mine = p.endsWith('/ask') ? agentsAll().find((a) => a.tokens.has(String(raw?.token || ''))) : agentsAll().find((a) => a.hookOk(String(req.headers['x-bob-hook'] || '')));
      return agentsRoute({ req, res, p, isLocal, agents: mine || brain.codingAgents, body: async () => raw, send });
    }

    // 1.5.97 Bob-Net pairing: the other Bob doesn't know the passcode yet, so these four come before the passcode check.
    // They only reach through the open door (Tailscale only), and the passcode is handed over only after your Yes here.
    // 1.5.213: or over this replicant matrix's own home network, while "Home network access" is on (sealed pairing only).
    if (isRemote && p.startsWith('/api/pair/') && !fromAllowed(req.socket.remoteAddress)) return send(res, 403, { error: 'Pairing goes over Tailscale or this home network only.' });
    if (isRemote && p.startsWith('/api/pair/')) {
      if (req.method === 'GET' && p === '/api/pair/hello') return send(res, 200, pairing.hello());
      if (req.method === 'POST' && req.headers['x-bob'] === '1' && !refuseForeign(req, host)) {
        const b = await body(req).catch(() => ({}));
        if (p === '/api/pair/ask') { const r = pairing.ask(b, req.socket.remoteAddress); return send(res, r.code, r.error ? { error: r.error } : { id: r.id, ...(r.pub ? { pub: r.pub } : {}) }); }
        if (p === '/api/pair/status') return send(res, 200, pairing.status(b.id, req.socket.remoteAddress, b.pub));
        if (p === '/api/pair/finish') return send(res, 200, pairing.finish(b, req.socket.remoteAddress));
      }
      return send(res, 404, { error: 'not found' });
    }
    if (isRemote && !hasCookie(req)) {
      if (p.startsWith('/icons/')) return serveFile(res, publicDir, p.slice(1));
      // Bob for iPhone: its icons and Home Screen card hold nothing private (an iPhone may fetch them without the cookie).
      if (p.startsWith('/phone/shared/icons/')) return serveFile(res, publicDir, p.slice('/phone/shared/'.length));
      if (p === '/phone/manifest.webmanifest') return serveFile(res, publicDir, p.slice(1));
      if (req.method === 'POST' && p === '/login') {
        const now = Date.now();
        while (loginTries.length && now - loginTries[0] > 60000) loginTries.shift();
        if (loginTries.length >= 5) return send(res, 429, 'Too many tries. Wait a minute.', 'text/plain');
        loginTries.push(now);
        let raw = '';
        for await (const c of req) { raw += c; if (raw.length > 2000) break; }
        const form = new URLSearchParams(raw), code = form.get('code') || '';
        const a = crypto.createHash('sha256').update(code).digest(), b = crypto.createHash('sha256').update(String(remote.passcode)).digest();
        if (crypto.timingSafeEqual(a, b)) {
          res.writeHead(303, { location: form.get('next') === '/phone/' ? '/phone/' : '/', 'set-cookie': `bob_auth=${authToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
          return res.end();
        }
        return send(res, 401, loginPage(form.get('next') === '/phone/' ? '/phone/' : '/'), 'text/html; charset=utf-8');
      }
      return send(res, 401, loginPage(p), 'text/html; charset=utf-8');
    }

    // 🔒 Passcode lock (off unless you turn it on): on this replicant matrix, nothing but the lock screen until the
    // passcode is typed. Phones and other Bobs come through the door above with its own passcode instead.
    if (isLocal && lockOn(cfg)) {
      // 🔑 Forgot it? (lock-reset.js): the page and its forms. Only the owner's lock; a person's own passcode can't be reset here.
      if (p.startsWith('/unlock/') && await forgotRoute({ req, res, p, send, reset: lockReset, host, grant: (token, aside) => {
        profiles.useMain(); winLock.lockNow();
        for (const c of [...clients, ...mindClients]) { try { c.end(); } catch {} }
        const t = winLock.grant();
        res.writeHead(303, { location: '/', 'set-cookie': winLock.cookie(t), 'cache-control': 'no-store' }); res.end();
        if (aside) brain.log('settings', `passcode reset: locked chats and memory are in ${aside}`);
      } })) return;
      if (req.method === 'POST' && p === '/unlock') {
        const origin = String(req.headers.origin || '').toLowerCase();
        if (origin && origin !== `http://${host}`) return send(res, 403, { error: 'refused (other website)' });
        let raw = '';
        for await (const c of req) { raw += c; if (raw.length > 2000) break; }
        const form = new URLSearchParams(raw);
        const next = form.get('next') || '/';
        const who = form.get('who') || 'main';
        // 👥 a person's own passcode opens only their chats and memory (profiles.js); the owner's opens the owner's.
        // When the person changes, every other window is locked out first, so nobody sees someone else's chats.
        const before = profiles.current();
        const r = who !== 'main' ? profiles.open(who, form.get('code') || '') : winLock.unlock(form.get('code') || '');
        if (r.error) { brain.log('settings', 'passcode lock: a wrong passcode was typed'); return send(res, r.code, lockPage({ next, wrong: r.error, encrypt: vaultOn(cfg), people: profiles.people() }), 'text/html; charset=utf-8'); }
        if (who === 'main') profiles.useMain();
        if (profiles.current() !== before) { winLock.lockNow(); for (const c of [...clients, ...mindClients]) { try { c.end(); } catch {} } } // open windows of the one before hear nothing more
        if (profiles.current() !== before || !r.token) r.token = winLock.grant();
        res.writeHead(303, { location: /^\/[^/]/.test(next) || next === '/' ? next : '/', 'set-cookie': winLock.cookie(r.token), 'cache-control': 'no-store' });
        return res.end();
      }
      if (!winLock.allowed(req)) {
        if (req.method === 'GET' && p === '/api/status') return send(res, 200, { locked: true, version: VERSION });
        if (req.method === 'GET' && p === '/api/lock/state') return send(res, 200, { enabled: true, locked: true });
        if (!OPEN_WHILE_LOCKED(req.method, p)) {
          if (p.startsWith('/api/')) return send(res, 401, { error: 'Bob is locked.', locked: true });
          return send(res, 401, lockPage({ next: req.method === 'GET' ? req.url : '/', encrypt: vaultOn(cfg), people: profiles.people() }), 'text/html; charset=utf-8');
        }
      } else if (req.method === 'POST') winLock.touch(req);
    }
    if (req.method === 'GET' && p === '/api/lock/state') return send(res, 200, { enabled: isLocal && lockOn(cfg), locked: false });
    // 👥 While a person's profile is open (profiles.js), the owner's phone and other doors from outside never see their
    // chats, memory, live replies or spending sheet. Bob-Net's machine-to-machine doors (lend, pair, guest jobs) carry on.
    if (!isLocal && cfg.profileNow && PROFILE_PRIVATE.some((x) => p === x || p.startsWith(x + '/'))) return send(res, 423, { error: 'Someone is using Bob on the computer under their own profile right now. Try again when they\'ve locked him.' });

    if (req.method === 'POST' && req.headers['x-bob'] !== '1') return send(res, 403, { error: 'missing header' });
    // More locks on the same door (the x-bob header alone already makes a browser ask first, and Bob never says yes):
    // anything that changes something must come from Bob's own page, not be marked cross-site, and carry a
    // content type a plain web form can't send.
    if (req.method !== 'GET' && req.method !== 'HEAD' && p !== '/login') {
      const bad = refuseForeign(req, host);
      if (bad) { brain.log('blocked', `${req.method} ${p}: ${bad}`); return send(res, bad === 'content type' ? 415 : 403, { error: `refused (${bad})` }); }
    }
    // Nov 23 2026: turning on anything that sends data out shows its privacy card first (privacy-services.js).
    if (req.method === 'POST' && PRIVACY_PATHS.has(p)) {
      let b; try { b = await body(req); } catch { b = {}; }
      const stop = privacyGate(p, b, cfg, req.headers['x-bob-privacy-ok'], { setupSwitch: (id) => brain.offers?.map?.get(id)?.sw });
      if (stop) return send(res, stop.status, stop.body);
    }
    // Anything the user does in the window (a setting, a click, typing) counts as activity, so an update
    // never restarts Bob while he's using it. Automatic polling (GETs) doesn't count; quitting doesn't either.
    if (req.method === 'POST' && p !== '/api/quit') brain.lastActivity = Date.now();
    if (req.method === 'POST' && p === '/api/activity') return send(res, 200, { ok: true });
    // 1.5.228 Window buttons on Bob's bar: the page says its top-bar colours so the buttons match (main.cjs checks them).
    // Nov 16 Open brings it to the front: an already open Settings, Lab, fNRI viewer or thinking window comes forward (main.cjs).
    if (req.method === 'POST' && p === '/api/window-front') { const b = await body(req); let shown = false; if (isLocal) try { shown = Boolean(globalThis.bobWindow?.front?.(String(b?.which || ''))); } catch {} return send(res, 200, { ok: true, shown }); }
    if (req.method === 'POST' && p === '/api/window-bar') { const b = await body(req); if (isLocal) try { globalThis.bobWindow?.bar?.(b); } catch {} return send(res, 200, { ok: true }); }

    if (req.method === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'status', ...brain.state })}\n\n`);
      if (isLocal) for (const c of pairing.waiting()) res.write(`data: ${JSON.stringify(c)}\n\n`); // 1.5.97: a pairing card that came in while the window was shut
      if (isLocal) for (const c of brain.netInbox.waiting()) res.write(`data: ${JSON.stringify(c)}\n\n`); // Nov 14: a Files and brains card that came in while the window was shut
      for (const c of brain.waitingCards?.values() || []) res.write(`data: ${JSON.stringify({ ...c, replay: true })}\n\n`); // 1.5.206: OK cards made while no page was open
      clients.add(res);
      const mind = url.searchParams.get('mind') === '1';
      if (mind) mindClients.add(res);
      if (isLocal && url.searchParams.get('cube') === '1') { const live = url.searchParams.get('live') === '1', why = live ? cubeWhy() : ''; cubeClients.add(res); if (live) liveCubes.add(res); res.write(`data: ${JSON.stringify({ type: 'cube', ok: !why, why, live })}\n\n`); cubeBrainsNow(); }
      const ping = setInterval(() => res.write('data: {"type":"beat"}\n\n'), 20000); // item 214: the window can tell a quiet Bob from a stuck one
      req.on('close', () => { clearInterval(ping); clients.delete(res); mindClients.delete(res); cubeClients.delete(res); liveCubes.delete(res); });
      return;
    }
    // Keep Bob light (1.5.2): the Brain label on the chat page, and waking the small brain when someone types.
    // 1.5.26: each brain carries its friendly name, so the label and Now running name it the same way.
    if (req.method === 'GET' && p === '/api/brain') {
      const st = await brain.brainStatus();
      for (const m of st.models || []) m.label = friendlyName(m.name);
      // The picture model (sd-server) is Bob's too, so Now running can show where the rest of the card goes.
      // gb is null when Windows won't give a per-process figure; it is a measurement otherwise, never a guess.
      try {
        const ps = brain.painter?.status?.();
        if (ps && brain.painter.alive() && ['loading', 'ready', 'busy'].includes(ps.state)) st.picture = { state: ps.state, kind: ps.kind, gb: ps.vramBytes ? memGB(ps.vramBytes) : null };
      } catch {}
      if (brain.cardBusyNow) st.cardBusy = brain.cardBusyNow.short; // Nov 13: another program holds the card (card-guard.js)
      // Nov 14 (the owner): the brain line says when this Bob's card is lent out, or his brain runs on other Bobs' cards too.
      try { const v = brain.cardLender?.view?.() || {}; if (v.lending) st.lendingTo = String(v.to || 'another Bob').slice(0, 40); } catch {}
      try { const u = brain.engine?.spreadNow ? (brain.engine.spread?.inUse?.() || []) : []; if (u.length) st.borrowingFrom = u.map((x) => String(x?.bob?.name || 'another Bob').slice(0, 40)).slice(0, 16); } catch {}
      return send(res, 200, st);
    }
    if ((await howtosRoute({ req, res, p, isLocal, cfg, brain, body, send })) !== false) return;
    if (req.method === 'POST' && p === '/api/more-pictures') {
      // "Make another picture?" in the chat box: { id, more }. An old card (timed out, replaced) just says so.
      const b = await body(req);
      const ok = brain.answerMore(String(b.id || ''), b.more === true, 'click');
      return send(res, 200, { ok });
    }
    if (req.method === 'POST' && p === '/api/wake') { brain.lastActivity = Date.now(); brain.wake('typing').catch(() => {}); return send(res, 200, { ok: true }); }
    if (req.method === 'GET' && p === '/api/status') return send(res, 200, { ...(await brain.status()), version: VERSION });
    if (req.method === 'GET' && p === '/api/history') {
      const id = url.searchParams.get('session') || 'main';
      // Fade old messages and Clear chat (fade-chat.js): faded and cleared turns stay out of the chat unless asked for (all=1, Show them).
      return send(res, 200, url.searchParams.get('all') === '1' ? brain.history(id) : visibleHistory(cfg, id, brain.history(id)).list);
    }
    // Assistant presets (presets.js): the list and this chat's pick. Picking works from the phone too; making and
    // changing presets, and the switch, only on this replicant matrix.
    if (req.method === 'GET' && p === '/api/presets') return send(res, 200, presetsView(cfg, String(url.searchParams.get('session') || '')));
    // Who answers in this chat (chat-hats.js): Bob, or one of his hats for every message. Works from the phone too.
    if (req.method === 'GET' && p === '/api/chat-hat') return send(res, 200, hatsView(cfg, String(url.searchParams.get('session') || '')));
    if (req.method === 'POST' && p === '/api/chat-hat') {
      const b = await body(req).catch(() => ({}));
      try { const hat = setHat(cfg, String(b.sessionId || ''), String(b.hat || '')); brain.log('settings', `chat ${String(b.sessionId || '').slice(0, 40)}: ${hat ? `${hat} hat answers` : 'Bob answers'}`); return send(res, 200, { hat, label: hatLabel(hat) }); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/presets/pick') {
      const b = await body(req).catch(() => ({}));
      if (!presetsOn(cfg)) return send(res, 409, { error: 'Assistant presets are off. Switch them on in Settings, Bob himself.' });
      try { const preset = pickPreset(cfg, String(b.sessionId || ''), String(b.id || '')); brain.log('settings', `chat ${String(b.sessionId || '').slice(0, 40)}: preset ${preset ? `"${preset.name}"` : 'none'}`); return send(res, 200, { picked: preset?.id || '', preset }); }
      catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/presets') {
      if (!isLocal) return send(res, 403, { error: 'Presets can only be changed on this replicant matrix itself.' });
      const b = await body(req).catch(() => ({}));
      const patch = {};
      if (typeof b.on === 'boolean') patch.chatPresets = b.on;
      if (Array.isArray(b.list)) patch.presetList = b.list;
      if (Object.keys(patch).length) { replaceSettings(cfg, patch); brain.log('settings', `assistant presets: ${'chatPresets' in patch ? `switch ${patch.chatPresets ? 'on' : 'off'}` : ''}${'presetList' in patch ? ` ${cfg.presetList.length} saved` : ''}`.trim()); }
      return send(res, 200, presetsView(cfg));
    }
    if (req.method === 'POST' && p === '/api/chat') {
      const { sessionId = 'main', text, refs = [], effort = 'low', rent = false, redo: again = null } = await body(req); // 1.5.127 rent: the 🏗 Rented brain switch
      if (!text || !String(text).trim()) return send(res, 400, { error: 'empty' });
      const attach = [].concat(refs).map(String).filter((id) => /^[0-9a-f]{8}$/.test(id) && brain.refs.list().some((r) => r.id === id));
      // redo: after /api/chat/redo, the message is already in the chat (Try again and Edit, redo.js): it isn't added twice.
      const head = headOfSession(sessionId); // Dec 6 2026: a Claude, OpenAI or Gemini chat head's own chat (head-chat.js)
      const extra = { ...(head ? { head } : {}), ...(rent === true && !head ? { rent: true } : {}), ...(redoOn(cfg) && (again === 'again' || again === 'edit') ? { redo: again } : {}) };
      return send(res, 200, brain.enqueue(String(sessionId), String(text), // Nov 24: no 20,000-character cut (the owner's no-caps rule; a 16K-token paste was cut to 5.5K)
         extra.redo ? [] : attach, String(effort), extra));
    }
    // Try again and Edit (redo.js): takes back the answer (or changes your message), keeps what was there as an earlier
    // version, and says what to send. { sessionId, id?, text? }: no text is Try again; text is Edit (by id, or last: true).
    // Item 13 "Sum up and carry on": the older part of this chat is moved aside and summed up now (brain.compactChat).
    if (req.method === 'POST' && p === '/api/chat/compact') {
      const b = await body(req).catch(() => ({}));
      const r = await brain.compactChat(String(b.sessionId || 'main'));
      return send(res, r.error ? 409 : 200, r);
    }
    // Item 11 "Save as a test" (my-tests.js): the Bob answer with this id and the question before it, kept as a loop-test case.
    if (req.method === 'POST' && p === '/api/chat/save-test') {
      if (!isLocal) return send(res, 403, { error: 'Tests can only be saved on this replicant matrix itself.' });
      const b = await body(req).catch(() => ({}));
      const c = caseFor(brain.session(String(b.sessionId || 'main')), String(b.id || '').trim().split(/\s+/).pop() /* an answer made of several messages carries all their ids: the last is the answer */, { why: typeof b.why === 'string' ? b.why : '' });
      if (!c) return send(res, 400, { error: 'That answer is in the older part of the chat, or has no question before it.' });
      // Dec 6: a question that is one of your lessons can't be a test (the brain learned its answer)
      if (isChatLesson(path.join(labDirOf(cfg), 'lessons'), c.text)) return send(res, 409, { error: `That question is already one of your lessons (${CHAT_SET_NAME}), so it can't be a test too.` });
      const n = saveTest(cfg, c);
      brain.log('lab', `saved a test from the chat: "${c.text.slice(0, 80)}" (${n} saved)`);
      return send(res, 200, { ok: true, count: n });
    }
    // Dec 6 "Save as a lesson" (chat-lessons.js): the whole turn into the Lab lesson set "From my chats". Never a test.
    if (req.method === 'POST' && p === '/api/chat/save-lesson') {
      if (!isLocal) return send(res, 403, { error: 'Lessons can only be saved on this replicant matrix itself.' });
      const b = await body(req).catch(() => ({}));
      const l = lessonFor(brain.session(String(b.sessionId || 'main')), String(b.id || '').trim().split(/\s+/).pop() /* an answer made of several messages carries all their ids: the last is the answer */);
      if (!l) return send(res, 400, { error: 'That answer is in the older part of the chat, or has no question before it.' });
      try {
        const r = saveChatLesson(cfg, path.join(labDirOf(cfg), 'lessons'), l);
        brain.log('lab', `saved a lesson from the chat: "${l.messages[0].content.slice(0, 80)}" (${r.count} in ${CHAT_SET_NAME})`);
        return send(res, 200, { ok: true, count: r.count, set: CHAT_SET_NAME });
      } catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/chat/redo') {
      const b = await body(req).catch(() => ({}));
      const r = redo(brain, String(b.sessionId || 'main'), { ...(b.id ? { id: String(b.id) } : {}), ...(b.last === true ? { last: true } : {}), ...(typeof b.text === 'string' ? { text: b.text } : {}) });
      return send(res, r.error ? 400 : 200, r);
    }
    // Item 238: Undo a whole turn from the … menu on your message. Which of a chat's messages have changes to undo.
    if (req.method === 'GET' && p === '/api/turn-changes') return send(res, 200, { asks: changedTurns(cfg, String(url.searchParams.get('session') || 'main')) });
    if (req.method === 'POST' && p === '/api/turn-undo') {
      const b = await body(req).catch(() => ({}));
      const r = undoTurn(cfg, String(b.sessionId || 'main'), String(b.askId || ''));
      if (!r.error) brain.log('saving', `undid a turn: ${r.restored.length} put back${r.skipped.length ? `, ${r.skipped.length} left as they were` : ''}`);
      return send(res, r.error ? 400 : 200, r.error ? r : { ...r, text: undoLine(r) });
    }
    // The "..." menu on a chat message (msg-menu.js): Edit on Bob's message, Delete on any. { sessionId, id, text? }.
    if (req.method === 'POST' && (p === '/api/chat/msg-edit' || p === '/api/chat/msg-delete')) {
      const b = await body(req).catch(() => ({}));
      const r = msgMenu(brain, String(b.sessionId || 'main'), p.endsWith('edit') ? 'edit' : 'delete', { id: String(b.id || ''), ...(typeof b.text === 'string' ? { text: b.text } : {}) });
      return send(res, r.error ? 400 : 200, r);
    }
    // Model shop and settings. Downloads and settings changes only from this PC, never from the phone.
    // 1.5.137: with the rooms of your other Bobs, so the catalogue can tell a brain one of them could run from one only
    // a rented card can. Only Bobs already on your Bob-Net list are asked, through the cached hello (30 s good, 60 s
    // down), and never for more than 2.5 s: a Bob that's off just isn't counted.
    if (req.method === 'GET' && p === '/api/models') {
      const bobs = brain.lenders?.bobs?.() || [];
      if (bobs.length) await Promise.race([Promise.all(bobs.map((x) => brain.lenders.hello(x).catch(() => null))), new Promise((r) => setTimeout(r, 2500))]);
      // 1.5.205 entries taken off this replicant matrix's own list are left out, unless the model is here, half
      // downloaded or in a slot (then it stays so it can still be used and deleted). The shipped list is untouched.
      const all = await shop.list();
      // An added brain that was downloaded once and whose file is gone now leaves the list by itself (Put back is still there).
      const sw = sweepAdded(all.models || [], cfg.catalogAddedGot, cfg.catalogRemoved);
      if (sw.changed) saveSettings(cfg, { catalogAddedGot: sw.got, catalogRemoved: cleanRemoved(sw.removed) });
      const { models, removed } = splitRemoved(all.models || [], cfg.catalogRemoved, inUseIds());
      return send(res, 200, { ...all, models, removed, bobNet: bobNetRooms(brain.lenders) });
    }
    if (req.method === 'GET' && p === '/api/cloud') return send(res, 200, cloudWithHeads());
    // 1.5.137: the newest brain list: how it stands, and Check now (only from this replicant matrix).
    if (req.method === 'GET' && p === '/api/catalog/latest') return send(res, 200, listUpdates.status(shop.shipped));
    if (req.method === 'POST' && p === '/api/catalog/latest') {
      if (!isLocal) return send(res, 403, { error: 'this replicant matrix only' });
      const r = await checkList();
      return send(res, 200, { ...listUpdates.status(shop.shipped), result: r });
    }
    // The one true "is Bob idle?" answer, for anything that wants to run heavy work (benchmarks, tests)
    // without getting in the user's way: nothing running, nothing waiting, no download, quiet for a while.
    if (req.method === 'GET' && p === '/api/idle') {
      const waiting = brain.queue.filter((j) => j.state === 'waiting').length;
      const quietFor = Math.round((Date.now() - brain.lastActivity) / 1000);
      const busy = brain.turns.size > 0, downloading = Boolean(shop.job);
      // Models still sitting in memory (a quiet Bob can still be holding the graphics card), for anything that
      // wants the card to itself, like a benchmark. Doesn't change "idle"; it's extra information.
      let loaded = [];
      try { loaded = (await Promise.race([brain.engine.loaded(), new Promise((r) => setTimeout(() => r([]), 2500))])).map((m) => ({ name: m.name, vramGB: m.vram ? Math.round(m.vram / 1e8) / 10 : null })); } catch {}
      return send(res, 200, { idle: !busy && !waiting && !downloading && quietFor >= 120, busy, waiting, downloading, quietForSeconds: quietFor, loaded, engine: cfg.engine });
    }
    if (req.method === 'GET' && p === '/api/engines/latest') {
      try { return send(res, 200, await shop.engineLatest(String(url.searchParams.get('id') || ''))); }
      catch (e) { return send(res, 502, { error: e.message }); }
    }
    // 1.5.17x Engines rework: Go back (the build kept from before the last update) and Remove (Bob's own copy only).
    // Both let go of the running brain first when it's one of the brain engines. This replicant matrix only.
    if (req.method === 'POST' && (p === '/api/engines/back' || p === '/api/engines/remove')) {
      if (!isLocal) return send(res, 403, { error: 'Engines can only be changed on this replicant matrix itself.' });
      const b = await body(req).catch(() => ({}));
      const id = String(b.id || '');
      try {
        if (['llamacpp', 'brainengine'].includes(id) && brain.engine?.stopServer) await brain.engine.stopServer();
        const out = p.endsWith('/back') ? goBackEngine(cfg, id) : removeEngine(cfg, id);
        return send(res, 200, { ...out, restart: ['llamacpp', 'brainengine'].includes(id) });
      } catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (req.method === 'GET' && p === '/api/capabilities') return send(res, 200, capabilities(cfg));
    if (req.method === 'GET' && p === '/api/roles') return send(res, 200, await shop.roles());
    // 1.5.87: each equipped brain, the most it was made for, Bob's pick and the size picked by hand (Settings > Brains).
    if (req.method === 'GET' && p === '/api/brain-ctx') return send(res, 200, await brainCtxView());
    if (req.method === 'GET' && p === '/api/brain-place') return send(res, 200, brainPlaceView()); // 1.5.205
    if (req.method === 'GET' && p === '/api/honesty') return send(res, 200, { scores: brain.honesty?.view() || {} }); // Nov 12, item 192: for the Brains page, read-only
    // 1.5.205 Calibrate: time a brain a few ways and recommend one. Started only from this replicant matrix itself.
    if (req.method === 'POST' && p.startsWith('/api/brain-place/')) {
      if (!isLocal) return send(res, 403, { error: 'Calibrating can only be started on this replicant matrix itself for now.' });
      const b = (await body(req)) || {};
      try {
        if (p === '/api/brain-place/calibrate') return send(res, 200, await startCalibrate(lab, (Array.isArray(b.brains) ? b.brains : []).slice(0, 16).map((x) => ({ model: String(x?.model || ''), name: String(x?.name || '').slice(0, 120), experts: x?.experts === true })), { unload: b.unload === true }));
        if (p === '/api/brain-place/use') return send(res, 200, useCalibrated(lab, String(b.model || '')));
        if (p === '/api/brain-place/stop') return send(res, 200, lab.job?.run?.kind === 'calibrate' ? lab.stop() : { stopped: false });
      } catch (e) { return send(res, 400, { error: e.message }); }
      return send(res, 404, { error: 'no' });
    }
    // Dec 13 Answer without refusing (the cube's menu, refusal-switch.js): GET the main brain's state, POST switch / set up
    // / stop. Switching and setting up only on this computer itself.
    if (p === '/api/refusal' || p.startsWith('/api/refusal/')) {
      const model = String(url.searchParams.get('model') || cfg.models?.bob || '').slice(0, 300);
      const label = (() => { try { return brain.engine?.label?.(model) || model; } catch { return model; } })();
      let gguf = ''; try { gguf = brain.engine?.resolve?.(model)?.gguf || ''; } catch {}
      const view = () => refusalView(cfg, { model, gguf, label: label.replace(/ brain$/, ''), why: refusalLock({ cfg, eng: brain.engine, model, osKey: OS }), job: lab.job?.run || null });
      if (req.method === 'GET' && p === '/api/refusal') return send(res, 200, view());
      if (req.method !== 'POST') return send(res, 404, { error: 'no' });
      if (!isLocal) return send(res, 403, { error: 'This switch works on the computer Bob runs on.' });
      const b = (await body(req)) || {};
      try {
        if (p === '/api/refusal/switch') { const lock = refusalLock({ cfg, eng: brain.engine, model, osKey: OS }); if (lock) throw new Error(lock); const r = await setRefusal(cfg, brain.engine, model, b.on === true, { keep: b.keep === true }); return send(res, 200, { ...r, view: view() }); }
        if (p === '/api/refusal/setup') return send(res, 200, { ...(await startRefusalCalibrate(lab, { model, label, unload: b.unload === true, osKey: OS })), view: view() });
        if (p === '/api/refusal/stop') return send(res, 200, lab.job?.run?.kind === 'refusal-calibrate' ? lab.stop() : { stopped: false });
      } catch (e) { return send(res, 400, { error: e.message, view: view() }); }
      return send(res, 404, { error: 'no' });
    }
    // Nov 26, GUPPI calibrates this PC (Settings, Engine tuning): GET what it found, POST start / stop / forget. Local only.
    if (req.method === 'GET' && p === '/api/guppi-cal') return send(res, 200, guppiCalView(cfg, lab, guppiPcNow(cfg, { beNo: brain.engine?.beNo?.() || 0 })));
    if (req.method === 'POST' && p.startsWith('/api/guppi-cal/')) {
      if (!isLocal) return send(res, 403, { error: 'GUPPI can only be calibrated on this computer itself.' });
      const b = (await body(req)) || {};
      try {
        if (p === '/api/guppi-cal/start') return send(res, 200, await startGuppiCalibrate(lab, { model: String(b.model || '').slice(0, 300), name: String(b.name || '').slice(0, 120), unload: b.unload === true }));
        if (p === '/api/guppi-cal/stop') return send(res, 200, lab.job?.run?.kind === 'guppi-calibrate' ? lab.stop() : { stopped: false });
        if (p === '/api/guppi-cal/forget') return send(res, 200, forgetGuppiProfile(cfg, brain.engine));
      } catch (e) { return send(res, 400, { error: e.message }); }
      return send(res, 404, { error: 'no' });
    }
    // What an Ollama model can do (completion, vision, audio, tools, thinking), for the Brains page's "also use it for".
    if (req.method === 'GET' && p === '/api/models/caps') {
      const name = String(url.searchParams.get('name') || '');
      if (!/^[\w.:/-]{1,120}$/.test(name)) return send(res, 400, { error: 'bad name' });
      let caps = [];
      try { if (brain.engine.show) caps = (await brain.engine.show(name)).capabilities || []; } catch {}
      return send(res, 200, { name, caps });
    }
    // 1.5.24: Check this PC (reads only, suggests fixes) and Test Bob's speed (before and after a change).
    if (req.method === 'GET' && p === '/api/pc-check') {
      const bobPids = [brain.engine?.child?.pid, brain.painter?.child?.pid].filter(Boolean);
      return send(res, 200, tipsFrom(await gatherFacts(cfg, { bobPids })));
    }
    if (req.method === 'GET' && p === '/api/speed-log') return send(res, 200, { on: cfg.speedLog === true, brains: speedSeries(readSpeedLog(cfg)) }); // 96 Speed history
    if (req.method === 'GET' && p === '/api/speed-test') return send(res, 200, { history: speedHistory(cfg), running: Boolean(brain.speedTesting) });
    if (req.method === 'POST' && p === '/api/speed-test') {
      try { return send(res, 200, { result: await speedTest(brain), history: speedHistory(cfg) }); }
      catch (e) { return send(res, 409, { error: e.message }); }
    }
    if (req.method === 'GET' && p === '/api/hardware') return send(res, 200, await shop.hardware());
    // 1.5.74: whether the core engines start (first-run step 1, and Settings, Engines).
    if (req.method === 'GET' && p === '/api/engines/check') return send(res, 200, { checks: await Promise.all(['llamacpp', 'sdcpp', 'whispercpp'].map((id) => checkEngine(cfg, id))) });
    // Dec 2 2026: the theme's colours, font and corners worked out, for quick view (light/quick), which has no CSS.
    if (req.method === 'GET' && p === '/api/look') return send(res, 200, lookFor(cfg.style));
    if (req.method === 'GET' && p === '/api/settings') {
      return send(res, 200, { useOllama: cfg.useOllama === true, timeZone: cfg.timeZone || '', timeZoneSet: cfg.timeZoneSet === true, jobHelps: cleanJobHelps(cfg.jobHelps), apuHoldbackGB: apuHoldbackGB(cfg), lockSecrets: cfg.lockSecrets !== false, autostart: autostartOn(), tray: cfg.tray !== false, lookIcon: cfg.lookIcon === true, ownBar: cfg.ownBar !== false, ownBarNow: Boolean(globalThis.bobWindow?.barNow?.()), chatHeads: cleanChatHeads(cfg.chatHeads), netFiles: cfg.netFiles === true, lightWindow: cfg.lightWindow === true, quickView: cfg.quickView === true, quickViewHere: Boolean(globalThis.bobWindow?.quick), catalogUpdates: cfg.catalogUpdates === true, hfGated: cfg.hfGated === true, hfKeySaved: hfKeySaved(), computerLab: labOn(cfg), labSaveQuestions: labOn(cfg) && cfg.labExtras?.saveQuestions === true, computerLabRoom: labRoom(), qwenPresets: cleanPresets(cfg.qwenPresets), qwenDefaults: Object.fromEntries(Object.entries(QWEN_PRESETS).map(([id, p]) => [id, { label: p.label, ...qwenPreset(id) }])), trayHere: Boolean(globalThis.bobWindow), setupDone: Boolean(cfg.setupDone), wantsAsked: cfg.wantsAsked === true, look: cfg.look || null, lookText: lookText(cfg.look), personality: cleanPersonality(cfg.personality), lookComments: cfg.lookComments === true, userName: cfg.userName || '', callMe: cfg.callMe || '', windowsName: cfg.windowsName || '', engine: cfg.engine, workshop: workshopView(), catName: cfg.catName || 'Patches', language: LANGUAGES.includes(cfg.language) ? cfg.language : 'en', version: VERSION, oneBrain: cfg.oneBrain === true, allTools: cfg.allTools === true, memoryRecall: cfg.memoryRecall === true, memoryBanks: memoryBanksView(), resumeJobs: cfg.resumeJobs === true, planFirst: cfg.planFirst === true, autoSession: autoSessionOn(cfg), gameSwitch: cfg.gameSwitch !== false, gamingLock: cfg.gamingLock === true, sessionBy: cfg.sessionBy === 'bob' ? 'bob' : 'you', quickOnCpu: cfg.quickOnCpu === true, chatWhileBusy: cfg.chatWhileBusy !== false, mootBeside: cfg.mootBeside === true, netReview: cfg.netReview === true, reviewServer: cleanReviewServer(cfg.reviewServer), webSearch: cfg.webSearch === true, naughtyList: cfg.naughtyList === true, quantPicker: cfg.quantPicker === true, howtos: cfg.howtos === true, skills: cfg.skills !== false, checkBeforeDone: cfg.checkBeforeDone !== false, editOwn: cfg.editOwn === true, quickNotes: cfg.quickNotes === true, quickSeesJob: cfg.quickSeesJob === true, ...Object.fromEntries(EXTRA_SWITCHES.map((k) => [k, cfg[k] === true])), readingSpeed: readingPick(cfg), readingSteps: readingSteps(cfg, { recent: brain.engine?.recentPrompts }), readingWhy: brain.engine?.readingWhy || '', hotExpertsGB: cfg.hotExpertsGB ?? null, turboMem: turboMem(cfg), turboExperts: cfg.turboExperts !== false, turboStandins: cfg.turboStandins === true, turboDriveStandins: cfg.turboDriveStandins === true, turboKeepGuesses: cfg.turboKeepGuesses === true, turboSink: cfg.turboSink === true, brainMemType: cfg.brainMemType || {}, engineTuning: cleanTuning(cfg.engineTuning), tuningFields: TUNING_FIELDS, onBattery: batteryNow(), engineNote: cfg.engineNotes === true ? currentEngineNote(cfg) : '', docMeaning: cfg.docMeaning === true, docIndex: brain.housekeeper?.docIndexView() || null, chatPresets: presetsOn(cfg), chatRedo: cfg.chatRedo !== false, docView: cfg.docView === true, parts3d: cfg.parts3d === true, openscadHere: Boolean(findOpenscad(cfg)), model3d: cfg.model3d === true, model3dHere: model3dReady(cfg), promptMenu: cfg.promptMenu === true, mathView: cfg.mathView === true, talkOver: cfg.talkOver === true, ...talkView(cfg), readDocs: cfg.readDocs === true, netVoices: cfg.netVoices === true, netVoiceMap: cfg.netVoiceMap || {}, netBobs: (brain.lenders?.bobs?.() || []).map((x) => x.name).slice(0, 30), carryIn: cfg.carryIn === true, phoneGlance: cfg.phoneGlance === true, netOverlay: cfg.netOverlay === true, shortcuts: cfg.shortcuts === true, chatFiles: cfg.chatFiles === true, smartNotes: cfg.smartNotes === true, quickNotesFile: notesFile(cfg), docTools: cfg.docTools === true, sandboxCode: cfg.sandboxCode === true, toolLearning: cfg.toolLearning === true, toolScores: cfg.toolLearning === true ? scorecard(cfg).slice(0, 12) : [], howtoCount: brain.howtos?.load().length || 0, ownKit: ownKitCounts(cfg, brain), gamingCard: gamingCard(cfg), gamingCardNow: brain.engine?.currentCard || null, pictureNoWait: cfg.pictureNoWait !== false, ...tuning(cfg), downloads: { concurrent: cfg.downloads?.concurrent === 2 ? 2 : 1, resumeOnStart: cfg.downloads?.resumeOnStart === true, pieces: [0, 4, 8].includes(cfg.downloads?.pieces ?? 4) ? (cfg.downloads?.pieces ?? 4) : 4 }, updates: { autoCheck: cfg.updates?.autoCheck === true }, engineUpdates: engineKeeper.view(), ollamaKeepAlive: keepTime(cfg), brainMode: brainMode(cfg), tts: { provider: cfg.tts?.provider || '', voice: cfg.tts?.voice || DEFAULT_KOKORO_VOICE, speed: cfg.tts?.speed || 1, windowsVoice: cfg.tts?.windowsVoice || '', voicesFolder: path.join(cfg.innDir, 'voices') }, kokoroVoices: KOKORO_VOICES, kokoroDefault: DEFAULT_KOKORO_VOICE, session: currentSession(cfg), sessions: Object.entries(SESSIONS).map(([id, x]) => ({ id, ...x, ...(OS === 'mac' && x.whatMac ? { what: x.whatMac } : {}) })), sessionBrains: sessionBrains(cfg, { picked: true }), activeModels: cfg.activeModels || {}, sessionCtx: cfg.sessionCtx || {}, brainCtxOn: cfg.brainCtxOn === true, brainCtxStretch: cfg.brainCtxStretch === true, brainCtx: cfg.brainCtx || {}, speed: speedView(), style: cfg.style || {}, painter: cfg.painter?.engine || 'comfy', platform: process.platform, os: OS, features: features(), home: cfg.agentDir, housekeeping: hkSettings(cfg), hands: handsSettings(cfg), houseStyle: cleanHouseStyle(cfg.houseStyle), projectList: Object.entries(cfg.projects || {}).filter(([, p]) => !isInside(codeCopyRoot(cfg), p)).map(([name, p]) => ({ name, path: p, missing: !fs.existsSync(p) })), selfWork: selfWorkNow(), defaultProject: cfg.defaultProject || '', saveDir: saveDirView(), toolHelp: cfg.toolHelp !== false, toolSets: cfg.toolSets !== false, stepThinking: cfg.stepThinking !== false, soloEffort: cfg.soloEffort === true, factsFirst: cleanFactsFirst(cfg.factsFirst), readFirst: cfg.readFirst === true, effortSpeed: effortSpeed(cfg.models?.bob), toolRecord: cfg.toolRecord !== false, thinkBubble: cfg.thinkBubble !== false, statusJokes: cfg.statusJokes !== false, patchesSteps: cfg.patchesSteps !== false, guppiNotes: cfg.guppiNotes !== false, guppiWholeTable: cfg.guppiWholeTable === true, passcodeLock: lockView(cfg), ...everydayView(cfg), focusNow: focus.view(), profiles: profiles.view(), memorySources: cfg.memorySources === true, memoryExpiry: cfg.memoryExpiry === true, memoryWhere: cfg.memoryWhere === true, docFresh: cfg.docFresh === true, docPlaces: cfg.docPlaces === true, notesFolders: cleanNotesFolders(cfg.notesFolders).map((n) => ({ ...n, missing: !fs.existsSync(n.path), vault: n.kind === 'obsidian' && isVault(n.path) })), weeklyDigest: cfg.weeklyDigest === true, answerMidJob: cfg.answerMidJob !== false, stopWords: cfg.stopWords !== false, labPro: cfg.labPro === true, labLessons: cfg.labLessons === true });
    }
    // 🔒 Passcode lock (Settings, This replicant matrix). Only from this replicant matrix, only once you're in.
    if (p === '/api/lock' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'The passcode lock can only be changed on this replicant matrix itself.' });
      if (req.method === 'GET') return send(res, 200, lockView(cfg, winLock));
      const b = await body(req);
      const wasOn = lockOn(cfg);
      const r = winLock.change(b);
      if (r.error) return send(res, 400, { error: r.error });
      const extra = !wasOn && lockOn(cfg) ? { 'set-cookie': winLock.cookie(winLock.grant()) } : {};
      return send(res, 200, { ...r.view, changed: r.changed }, 'application/json', extra);
    }
    // 🔑 Forgot it? Settings, and the spare keys your Bobs keep for each other (lock-reset-routes.js).
    if ((p.startsWith('/api/lock/') || p === '/api/spares') && await lockResetRoute({ req, res, p, isLocal, body, send, reset: lockReset, keeper: spareKeeper, bobs: () => brain.lenders?.bobs?.() || [] })) return;
    if (p === '/api/email-account' && await emailAccountRoute({ req, res, p, isLocal, cfg, brain, body, send })) return;
    // 🔒 With Lock my chats and memory on, the memory file is scrambled on disk, so it's edited here instead of in a text editor.
    if (p === '/api/memory/text' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'Bob\'s memory can only be edited on this replicant matrix itself.' });
      try {
        if (req.method === 'GET') { let text = ''; try { text = readText(cfg.memoryFile); } catch (e) { if (e.code === 'VAULT_LOCKED') throw e; } return send(res, 200, { text, locked: vaultOn(cfg) }); }
        const b = await body(req);
        writeText(cfg, cfg.memoryFile, String(b.text ?? '').slice(0, 500000), { who: 'you, in Settings' }); // item 237: logged
        brain.log('settings', "Bob's memory edited in Settings (your click)");
        return send(res, 200, { ok: true });
      } catch (e) { return send(res, e.code === 'VAULT_LOCKED' ? 401 : 500, { error: e.message }); }
    }
    // "Memory sources" (memory-more.js): every memory with the chat it came from, and Forget this one.
    if (p === '/api/memory/sources' && req.method === 'GET') {
      if (!isLocal) return send(res, 403, { error: 'Bob\'s memory can only be looked through on this replicant matrix itself.' });
      try {
        const text = readText(cfg.memoryFile);
        const tidied = new Map((brain.housekeeper?.summaries() || []).map((x) => [x.id, x.title]));
        const ids = new Set(chatIds(cfg)), seen = new Map();
        const titleOf = (id) => { if (!seen.has(id)) seen.set(id, ids.has(id) ? { title: chatInfo(cfg, id).title } : tidied.has(id) ? { title: tidied.get(id), gone: true } : null); return seen.get(id); };
        return send(res, 200, { on: sourcesOn(cfg), rows: memorySources(text, { chatTitle: titleOf, today: today(cfg) }) });
      } catch (e) { return send(res, e.code === 'VAULT_LOCKED' ? 401 : e.code === 'ENOENT' ? 200 : 500, e.code === 'ENOENT' ? { on: sourcesOn(cfg), rows: [] } : { error: e.message }); }
    }
    if (p === '/api/memory/forget' && req.method === 'POST') {
      if (!isLocal) return send(res, 403, { error: 'Bob\'s memory can only be changed on this replicant matrix itself.' });
      try {
        const b = await body(req);
        const r = forgetLine(readText(cfg.memoryFile), String(b.key || ''));
        if (r.n) { writeText(cfg, cfg.memoryFile, r.text); brain.log('settings', 'one memory forgotten in Settings (your click)'); }
        return send(res, 200, { ok: true, forgot: r.n });
      } catch (e) { return send(res, e.code === 'VAULT_LOCKED' ? 401 : 500, { error: e.message }); }
    }
    // "Sunday digest" (digest.js): Settings, Make this week's digest now.
    if (p === '/api/digest/now' && req.method === 'POST') {
      try { const d = brain.housekeeper?.digestKeeper().build(); if (!d) return send(res, 409, { error: 'Housekeeping isn\'t running yet.' }); brain.housekeeper.digestKeeper().show(d); return send(res, 200, { ok: true, title: d.title, file: d.file, counts: d.counts, on: digestOn(cfg) }); }
      catch (e) { return send(res, e.code === 'VAULT_LOCKED' ? 401 : 500, { error: e.message }); }
    }
    // 👥 Switch user (the menu): { who: 'main' | 'guest' (Sign out) | id, code }. Only from this replicant matrix. Back to the owner when the
    // owner has a passcode goes through the lock screen ({ lock: true }). Every other window is shut out first, so
    // nobody sees the next person's chats; brains and 🎮 Gaming stay exactly as they are.
    if (p === '/api/users/switch' && req.method === 'POST') {
      if (!isLocal) return send(res, 403, { error: 'Users can only be switched on this replicant matrix itself.' });
      if (!profilesOn(cfg)) return send(res, 400, { error: 'Users is off. It\'s in Settings, 🗓 Everyday helpers.' });
      const b = await body(req).catch(() => ({}));
      const who = typeof b.who === 'string' ? b.who : '';
      const before = profiles.current();
      if (who === before) return send(res, 200, { ok: true, view: profiles.view() });
      if (who === 'main' && lockOn(cfg)) { winLock.lockNow(); for (const c of [...clients, ...mindClients]) { try { c.end(); } catch {} } return send(res, 200, { lock: true }); }
      // 👤 who: 'guest' is Sign out
      const r = who === 'main' ? (profiles.useMain(), { ok: true }) : who === 'guest' ? profiles.signOut() : profiles.open(who, String(b.code || ''));
      if (r.error) return send(res, r.code || 400, { error: r.error });
      for (const c of [...clients, ...mindClients]) { try { c.end(); } catch {} }
      if (before === 'guest' || who === 'guest') { try { agentsBy.get('guest')?.stopAll(); } catch {} agentsBy.delete('guest'); } // 👤 Guest's agents go with Guest
      if (lockOn(cfg)) { winLock.lockNow(); const t = winLock.grant(); res.setHeader('set-cookie', winLock.cookie(t)); }
      brain.log('settings', `users: switched (${who === 'main' ? 'the owner' : who === 'guest' ? 'Guest' : 'a user'} is in)`);
      return send(res, 200, { ok: true, view: profiles.view() });
    }
    if (p === '/api/lock/now' && req.method === 'POST') {
      if (!isLocal || !lockOn(cfg)) return send(res, 400, { error: 'The passcode lock is off.' });
      winLock.lockNow();
      brain.log('settings', 'passcode lock: locked now (your click)');
      return send(res, 200, { ok: true });
    }
    // 🔐 Locked secrets (Settings, This replicant matrix). Only from this replicant matrix; never sends a key back.
    if (p === '/api/secrets' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'Locked secrets can only be changed on this replicant matrix itself.' });
      if (req.method === 'POST') {
        let out;
        try { out = secretsPatch(cfg, await body(req), { log: (k, t) => brain.log(k, t) }); } catch (e) { out = { error: e.code === 'BOX_STUCK' ? e.message : `Couldn't save that (${e.code || e.message}).` }; }
        if (out.error) return send(res, 400, { ...secretsView(cfg), error: out.error });
      }
      return send(res, 200, secretsView(cfg));
    }
    // Let my phone in (Settings, Bob-Net). Only from this PC; takes effect when Bob restarts.
    if (p === '/api/phone-access' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'Phone access can only be changed on this replicant matrix itself.' });
      const found = await findAddresses(cfg.port);
      if (req.method === 'GET') return send(res, 200, { ...phoneView(cfg), found, home: doorIps().map((m) => `${m.address}:${cfg.port}`).slice(0, 4), live: remoteLive(), firewall: await firewallState(cfg.port, { home: firewallHome(cfg, remoteHome), udp: firewallUdp(cfg) }).catch(() => null) });
      const b = await body(req);
      let made = '';
      if (b.newPasscode === true) { made = newPasscode(); b.passcode = made; }
      if (b.enabled === true && !(cfg.remote?.hosts || []).length && !('hosts' in b)) b.hosts = found;
      const out = cleanPhonePatch(cfg, b, { home: doorIps() });
      if (out.error) return send(res, 400, { error: out.error });
      saveRemote(cfg, out.remote);
      brain.log('settings', `phone access: ${out.remote.enabled ? 'on' : 'off'}${out.remote.homeNet ? ', home network too' : ''}, ${out.remote.hosts.length} address(es)${made || 'passcode' in b ? ', new passcode' : ''}`);
      applyRemote(); // 1.5.94: opens (or closes) the door now, no restart
      return send(res, 200, { ...phoneView(cfg), found, home: doorIps().map((m) => `${m.address}:${cfg.port}`).slice(0, 4), live: remoteLive(), passcode: made || undefined, restart: false, firewall: await firewallState(cfg.port, { home: firewallHome(cfg, remoteHome), udp: firewallUdp(cfg) }).catch(() => null) });
    }
    // 1.5.94: "Let Tailscale through the firewall" (Windows asks once) and "Remove the firewall rule".
    if (p === '/api/phone-access/firewall' && req.method === 'POST') {
      if (!isLocal) return send(res, 403, { error: 'The firewall can only be changed on this replicant matrix itself.' });
      const b = await body(req);
      const r = await changeRule(cfg.port, { add: b.add !== false, exe: process.versions.electron ? process.execPath : '', home: firewallHome(cfg, remoteHome), udp: firewallUdp(cfg) });
      brain.log('settings', `firewall rule ${b.add !== false ? 'add' : 'remove'} (your click): ${r.ok ? 'done' : r.why}`);
      return send(res, 200, { ...r, firewall: await firewallState(cfg.port, { home: firewallHome(cfg, remoteHome), udp: firewallUdp(cfg) }).catch(() => null) });
    }
    // Brains for other apps (Settings, Other apps). Only from this PC: the key is shown here and nowhere else.
    if (p === '/api/apps-door' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'The door for other apps can only be changed on this replicant matrix itself.' });
      const view = () => ({ ...appsDoorView(cfg, { ownAddresses: [...ownTsHosts()] }), cli: path.join(appDir.replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked'), 'installer', process.platform === 'win32' ? 'bob.cmd' : 'bob.sh') });
      if (req.method === 'GET') return send(res, 200, view());
      const b = await body(req);
      const now = saveAppsDoor(cfg, b);
      brain.log('settings', `other apps: ${now.enabled ? 'on' : 'off'}${now.network ? ', other devices too' : ''}${b.newKey === true ? ', new key' : ''}`);
      return send(res, 200, view());
    }
    // Share brains between your Bobs (src/share-brains.js). Settings only from this PC; lending only through the phone door.
    // The link log (src/link-log.js): what the link to a lent card carried, for "Link log" in Settings. This machine only.
    if (p === '/api/share-brains/link-log' && req.method === 'GET') {
      if (!isLocal) return send(res, 403, { error: 'The link log can only be read on this replicant matrix itself.' });
      return send(res, 200, { text: tailLinkLog(cfg, Number(url.searchParams.get('lines')) || 120), live: cfg.share?.linkDebug === true });
    }
    // Calibrate Wi-Fi (src/wifi-tune.js). GET: what Bob sees (no admin). POST { calibrate } tries each band and sets the
    // best (Windows asks once); POST { putBack } restores the card's setting. This machine only, and only on a click.
    // Check links (src/links.js): what links this machine has, every path to each Bob with its trip time, and what
    // would be faster. Reads only; this machine only.
    if (p === '/api/share-brains/links' && req.method === 'GET') {
      if (!isLocal) return send(res, 403, { error: 'The links can only be checked on this replicant matrix itself.' });
      const me = await brain.linksCache.fresh();
      const list = brain.lenders.bobs();
      await Promise.all(list.map((x) => brain.lenders.hello(x, { force: true }).catch(() => null)));
      const bobs = await Promise.all(list.map(async (x) => {
        const paths = await Promise.all((brain.lenders.nearAll.get(x.address) || []).map(async (f) => { let best = Infinity; for (let i = 0; i < 3; i++) { const t = await tcpTrip({ host: f.host, port: f.port }, 600); if (t === null) break; best = Math.min(best, t); } return { kind: kindOfAddress(f.mine, me), ms: best }; }));
        return { name: x.name || 'Your other Bob', links: brain.lenders.state.get(x.address)?.links || null, paths };
      }));
      return send(res, 200, { ok: true, text: linksSay({ me, machine: machineWord(), bobs }) });
    }
    if (p === '/api/share-brains/wifi' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'The Wi-Fi can only be calibrated on this replicant matrix itself.' });
      if (req.method === 'GET') { const view = await wifiView(); return send(res, 200, { ok: view.ok, text: wifiSays(view) }); }
      const b = await body(req);
      const keep = (was) => saveShare(cfg, { ...(cfg.share || {}), wifiWas: cleanWifiWas(was) });
      const log = (k, t) => brain.log(k, t);
      if (b.putBack === true) { const r = await putBack(cfg, { save: keep, log }); return send(res, 200, { ...r, wifiWas: Boolean(cfg.share?.wifiWas) }); }
      if (b.calibrate !== true) return send(res, 400, { error: 'Nothing asked.' });
      // Each try drops the Wi-Fi for a few seconds, which would cut a brain that's spread over a lent card.
      if (brain.cardLender?.child || brain.engine?.spread?.using?.length) return send(res, 200, { ok: false, text: 'A graphics card is being shared right now, and calibrating drops the Wi-Fi for a few seconds at each try. Unload that brain first, then press Calibrate.', wifiWas: Boolean(cfg.share?.wifiWas) });
      // Time the trip to another Bob on this home network when there is one; otherwise to the router.
      await Promise.all(brain.lenders.bobs().map((x) => brain.lenders.hello(x).catch(() => null)));
      let target = null;
      for (const x of brain.lenders.bobs()) { const m = String(brain.lenders.nearOf(x) || '').match(/^([\d.]+):(\d{1,5})$/); if (m) { target = { host: m[1], port: Number(m[2]), name: x.name || 'your other Bob' }; break; } }
      const r = await calibrate(cfg, { target, save: keep, log });
      return send(res, 200, { ok: r.ok, text: r.text, changed: r.changed === true, wifiWas: Boolean(cfg.share?.wifiWas) });
    }
    if (p === '/api/share-brains' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'Sharing brains can only be changed on this replicant matrix itself.' });
      if (req.method === 'GET') return send(res, 200, { ...shareView(cfg), lenders: brain.lenderStatus(), introductions: introductions.view() });
      const b = await body(req);
      const out = cleanSharePatch(cfg, b);
      if (out.error) return send(res, 400, { error: out.error });
      const wasBorrowing = cfg.share?.borrow?.on === true;
      const wasSpread = cfg.share?.spread || 'off';
      saveShare(cfg, out.share);
      // 1.5.196 (Tailscale test: Borrow a brain was found off on the Go): a flip of that switch says what flipped it.
      if (wasBorrowing !== out.share.borrow.on) brain.log('borrow', `Borrow a brain switched ${out.share.borrow.on ? 'on' : 'off'} (Settings, ${Object.keys(b).filter((k) => k !== 'check').join(', ') || 'no change asked'})`);
      brain.lenders.state.clear();
      if (!out.share.lendCard) brain.cardLender.close(); // switched off: a lent card closes now
      brain.log('settings', `share brains: lend card ${out.share.lendCard ? 'on' : 'off'}, spread ${out.share.spread}, lend ${out.share.lend ? 'on' : 'off'}, borrow ${out.share.borrow.on ? out.share.borrow.when : 'off'}, pass along ${out.share.passAlong ? 'on' : 'off'}, ${out.share.borrow.bobs.length} Bob(s)`);
      // 1.5.210 (PC test): spread switched on while Bob runs: ask every Bob again now, so the next load knows who can lend.
      if (b.check || (wasSpread === 'off' && out.share.spread !== 'off')) await Promise.all(brain.lenders.bobs().map((x) => brain.lenders.hello(x, { force: true }).catch(() => null)));
      if (out.share.passAlong) introductions.soon(500); // a new switch or a new Bob: introductions right away
      return send(res, 200, { ...shareView(cfg), lenders: brain.lenderStatus(), introductions: introductions.view() });
    }
    // 1.5.123 The Bob-Net party in Now running: every Bob on the list and what he's doing for the others. This replicant matrix only.
    if (req.method === 'GET' && p === '/api/bob-net/party') {
      if (!isLocal) return send(res, 403, { error: 'this replicant matrix only' });
      await Promise.all(brain.lenders.bobs().map((x) => brain.lenders.hello(x).catch(() => null))); // cached: 30 s good, 60 s down
      return send(res, 200, { ...partyView(brain), cardsWaiting: brain.netCards.counts(), cardPowers: brain.cardLender?.view?.().powers || null, agents: brain.codingAgents?.summary?.() || null });
    }
    // Nov 13 Bob-Net icons (src/net-overlay.js): the icons this window shows (this replicant matrix only), and
    // this Bob's own cube in one word, for the icon another of your Bobs shows of him (through the door, signed in).
    if (req.method === 'GET' && p === '/api/net-overlay') {
      if (!isLocal) return send(res, 403, { error: 'this replicant matrix only' });
      const bobs = brain.lenders.bobs();
      if (cfg.netOverlay === true) await Promise.all(bobs.map((x) => brain.lenders.hello(x).catch(() => null))); // cached: 30 s good, 60 s down (1.5.228: not for chat heads alone)
      let agents = null;
      try { agents = brain.codingAgents?.view?.() || null; } catch {}
      // 1.5.228: the Discord group's own chat gets an icon too, while Bob on Discord is on.
      const rooms = [];
      if (brain.discord?.settings?.().enabled) rooms.push({ id: 'discord', name: 'Discord', waiting: brain.discord.gate?.waiting?.().length || 0 });
      if (brain.telegram?.settings?.().enabled) rooms.push({ id: 'telegram', name: 'Telegram', chat: 'telegram' });
      const view = await overlayView(cfg, { env: rentKeyEnv(), bobs, seen: (b) => brain.lenders.state.get(b.address), mood: (b) => readCube(brain.lenders, b), agents, rooms,
        lentToMe: (b) => (brain.engine?.spread?.using || []).some((u) => u?.bob?.address === b.address),
        busyHere: ['thinking', 'busy'].includes(brain.state?.state) });
      // Dec 13 2026 (chat-heads.js): your newest chats with Bob get heads too, glowing while he works in one.
      let mine = [];
      try { mine = chatHeads(cfg, { now: String(url.searchParams.get('session') || ''), busy: (id) => (brain.queue || []).some((j) => j.sessionId === id && (j.state === 'working' || j.state === 'waiting')) }); } catch {}
      return send(res, 200, { ...view, mine });
    }
    // Nov 14 (the owner): in a chat to another Bob, "He answers" off sends a message for him to keep, with no answer
    // (copy and paste between your machines). Remembered while this Bob runs; the page says it again when it opens.
    if (req.method === 'POST' && p === '/api/net-chat/answer') {
      if (!isLocal) return send(res, 403, { error: 'this replicant matrix only' });
      const b = await body(req).catch(() => ({}));
      const id = String(b.sessionId || '');
      if (!isNetChat(id)) return send(res, 400, { error: 'not a chat to another Bob' });
      brain.netQuiet ||= new Set();
      if (b.answer === false) brain.netQuiet.add(id); else brain.netQuiet.delete(id);
      return send(res, 200, { ok: true, answer: !brain.netQuiet.has(id) });
    }
    if (req.method === 'GET' && p === '/api/bob-net/cube') {
      if (!isRemote && !isLocal) return send(res, 403, { error: 'no' });
      let loaded = [];
      try { loaded = await brain.engine.loaded(); } catch {}
      return send(res, 200, { mood: cubeMood({ state: brain.state?.state, loaded: loaded.length, tokenAt: lastTokenAt, lending: Boolean(brain.cardLender?.child) }), gaps: cleanGaps(brain.engine?.spread?.using?.length) });
    }
    // Nov 13 OK cards on all your Bobs (src/net-cards.js): another of your Bobs shows or takes down a card (POST), or asks
    // which of mine still wait (GET). Through the door only, signed in; sending them is "OK cards on all Bobs".
    if (p === '/api/bob-net/cards') {
      if (!isRemote) return send(res, 403, { error: 'only from another of your Bobs' });
      if (req.method === 'GET') return send(res, 200, { cards: brain.netCards.mine() });
      const r = brain.netCards.receive(await body(req).catch(() => ({})), req.socket.remoteAddress);
      return send(res, r.status, r.body);
    }
    // 1.5.123 Pass my Bob-Net along: another of your Bobs (signed in) introduces a third. Never from this window.
    if (req.method === 'POST' && p === '/api/bob-net/introduce') {
      if (!isRemote) return send(res, 403, { error: 'only from another of your Bobs' });
      const r = introductions.receive(await body(req).catch(() => ({})), req.socket.remoteAddress);
      return send(res, r.code, r);
    }
    // Nov 25 Find my other Bobs on the phone: your Tailscale devices, for a phone signed in through the door.
    if (req.method === 'GET' && p === '/api/bob-net/tailnet') {
      if (!isRemote) return send(res, 403, { error: 'only from your phone or another of your Bobs' });
      return send(res, 200, await pairing.tailnet());
    }
    // Your Bobs on the phone (src/glance.js, item 141): how this Bob is doing, for the phone's Your Bobs page and its
    // widget. Signed in through the door, or here; only with "Share status with my phone" on.
    if (req.method === 'GET' && p === '/api/bob-net/glance') {
      if (!glanceOn(cfg)) return send(res, 409, { error: GLANCE_OFF, off: true });
      let loaded = [];
      try { loaded = await brain.engine.loaded(); } catch {}
      return send(res, 200, glanceView(brain, { cfg, card: await readCardNow(), loaded, reminders: loadReminders(cfg), version: VERSION, name: myName(), gaming: gamingOn(cfg) }));
    }
    // Carry on on another Bob (src/carry.js, item 140). Taking a chat: from another of your Bobs or your phone, through
    // the door, only with "Accept chats" on. Sending one: from this window only.
    if (req.method === 'POST' && p === '/api/bob-net/carry') {
      if (!isRemote) return send(res, 403, { error: 'only from another of your Bobs' });
      const b = await body(req).catch(() => ({}));
      const r = receiveCarry(cfg, b, { fromPhone: /^phone-/.test(String(b?.sessionId || '')) });
      if (r.ok) { brain.log('bob-net', `took a chat from ${r.from}: "${r.title}" (${r.messages} messages)`); brain.broadcast({ type: 'carried', id: r.id, title: r.title, from: r.from }); }
      const { code, ...answer } = r;
      return send(res, code, answer);
    }
    if (p === '/api/bob-net/carry-out' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isLocal) return send(res, 403, { error: 'Chats can only be sent from this replicant matrix itself.' });
      if (req.method === 'GET') return send(res, 200, { bobs: (brain.lenders?.bobs?.() || []).map((x) => ({ name: x.name, address: x.address })), carryIn: carryInOn(cfg) });
      const b = await body(req).catch(() => ({}));
      const id = String(b.sessionId || '');
      const msgs = wholeChatOf(cfg, id);
      const r = await sendCarry({ lenders: brain.lenders, msgs, title: chatTitleOf(msgs), from: myName() || 'Bob', address: String(b.address || '') });
      if (r.ok) brain.log('bob-net', `carried chat ${id.slice(0, 40)} over to ${r.to} (${r.messages} messages)`);
      return send(res, r.ok ? 200 : 400, r);
    }
    // 1.5.97 Pair Bobs: Find, Pair, and the Yes/No card. Only on this replicant matrix itself.
    if (p === '/api/bob-net/find' || p === '/api/bob-net/pair' || p === '/api/bob-net/answer') {
      if (!isLocal) return send(res, 403, { error: 'Pairing can only be done on this replicant matrix itself.' });
      if (req.method === 'GET' && p === '/api/bob-net/find') return send(res, 200, { ...(await pairing.find()), door: remoteOn, live: remoteLive(), here: tailscaleIps().length > 0 || (remoteHome && doorIps().length > 0), homeNet: remoteHome });
      if (req.method === 'GET' && p === '/api/bob-net/pair') return send(res, 200, { pairing: pairing.outgoingView() });
      if (req.method === 'POST' && p === '/api/bob-net/pair') {
        const b = await body(req);
        const r = await pairing.pairWith(b.address);
        return send(res, r.error ? 400 : 200, r);
      }
      if (req.method === 'POST' && p === '/api/bob-net/answer') {
        const b = await body(req);
        const r = pairing.answer(b.id, b.yes === true);
        if (r.ok && b.yes === true) brain.lenders.state.clear();
        return send(res, 200, r);
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' && p === '/api/lend/hello') {
      const why = lendRefusal(brain, brain.lendDeps) || ((await brain.gameBusy?.()) ? 'gaming' : ''); // Nov 14: a game on the card
      const q = why ? null : brain.lendDeps.quickBrain(brain);
      return send(res, 200, helloFor(brain, { why, quick: q, can: brain.jobCan(), version: VERSION, label: (m) => brain.brainLabel(m), webOn: cfg.webSearch === true, bigBrain: brain.guestBigBrain(), name: myName(), room: myRoom, review: reviewRefusal(brain, brain.lendDeps) ? null : brain.lendDeps.reviewBrain(brain), check: checkHello(brain, brain.lendDeps, (m) => brain.brainLabel(m)) }));
    }
    // 1.5.72 Share jobs: whole jobs from your other Bobs (src/share-jobs.js). start() checks "Accept jobs".
    if (p.startsWith('/api/guest/jobs') && await guestRoute({ req, res, p, url, brain, body, send, serveFile, findOutput, cfg }) !== false) return;
    // Lend my GPU (src/share-card.js): another of your Bobs asks for a share of this card, through the door only.
    if (req.method === 'POST' && p === '/api/lend/card') {
      if (!isRemote && !isLocal) return send(res, 403, { error: 'no' });
      const lb = await body(req).catch(() => ({}));
      if (lb?.action === 'open' && (await brain.gameBusy?.())) return send(res, 200, { ok: false, why: 'gaming' }); // Nov 14: a game holds the card
      const r = await lendCardRoute(brain.cardLender, req, lb);
      return send(res, r.status, r.body);
    }
    // Nov 13: what the brain this card helps run has on over there (Hands, Autonomy, Screen use), for the strip above the chat.
    if (req.method === 'GET' && p === '/api/lend/powers') {
      if (!isLocal) return send(res, 403, { error: 'this replicant matrix only' });
      const v = brain.cardLender?.view?.() || {};
      return send(res, 200, { powers: v.powers || null, to: v.to || '' });
    }
    if (req.method === 'POST' && p === '/api/lend/chat') {
      if (!isRemote && !isLocal) return send(res, 403, { error: 'no' });
      return lendChat(brain, req, res, await body(req).catch(() => ({})), brain.lendDeps);
    }
    // 1.5.41 the 🎮 Gaming button on the chat page: on locks Gaming and clears the graphics card, off goes back to Normal.
    // Only from this replicant matrix: nothing over the network (a phone, another Bob) can turn Gaming on or off.
    if (req.method === 'POST' && p === '/api/gaming-lock') { if (!isLocal) return send(res, 403, { error: 'Gaming can only be changed on this replicant matrix itself.' }); const b = await body(req); return send(res, 200, await brain.setGamingLock(b.on === true)); }
    if (req.method === 'POST' && p === '/api/pick-folder') { // 1.5.34 Settings > Projects: "Browse..."
      if (!isLocal) return send(res, 403, { error: 'Folders can only be picked on this replicant matrix itself.' });
      try { const b = await body(req).catch(() => ({})); return send(res, 200, { folder: await pickFolder({ purpose: ['save', 'home'].includes(b?.purpose) ? b.purpose : 'project' }) }); } catch (e) { return send(res, 200, { error: e.message }); }
    }
    if ((await ownModelsRoute({ req, res, p, isLocal, cfg, brain, body, send })) !== false) return;
    if ((await netFilesRoute({ req, res, p, url, isLocal, isRemote, cfg, brain, shop, body, send })) !== false) return;
    // 1.5.209 Find more models: one search of Hugging Face or ModelScope, only when the owner presses Search. A hit is
    // only a page to look at; adding goes through Add a model page below.
    if (req.method === 'POST' && p === '/api/catalog-find') {
      if (!isLocal) return send(res, 403, { error: `Finding models only works on ${myName() || "the Bob's own replicant matrix"} itself, not from the phone.` });
      const b = await body(req).catch(() => ({}));
      const found = await findModels({ host: b?.host, q: b?.q, sort: b?.sort, cursor: b?.cursor });
      return send(res, found.ok ? 200 : 502, found.ok ? found : { error: found.error });
    }
    // 1.5.205 Add a model page: look at a page's files, then add the picked ones to this replicant matrix's own list.
    if (req.method === 'POST' && (p === '/api/catalog-added/look' || p === '/api/catalog-added/add')) {
      if (!isLocal) return send(res, 403, { error: `Model pages can only be added on ${myName() || "the Bob's own replicant matrix"} itself, not from the phone.` });
      const b = await body(req).catch(() => ({}));
      const page = await readPage(String(b?.page || ''));
      if (!page.ok) return send(res, 400, { error: page.error });
      const mine = new Set(cleanAdded(cfg.catalogAdded).map((e) => e.id));
      const view = { repo: page.repo, commit: page.commit, license: page.license, reader: page.reader ? { name: page.reader.name, sizeGB: Math.round(page.reader.bytes / 1e8) / 10 } : null,
        choices: page.choices.map((c) => ({ key: c.key, quant: c.quant, sizeGB: c.sizeGB, parts: c.parts, can: c.can, why: c.why, added: mine.has(makeEntry(page, c).id) })) };
      if (p.endsWith('/look')) return send(res, 200, view);
      const keys = new Set([].concat(b?.keys || []).map(String));
      const picked = page.choices.filter((c) => c.can && keys.has(c.key)).map((c) => makeEntry(page, c));
      if (!picked.length) return send(res, 400, { error: 'Tick at least one to add.' });
      const next = cleanAdded([...cleanAdded(cfg.catalogAdded).filter((e) => !picked.some((x) => x.id === e.id)), ...picked]);
      if (!picked.every((x) => next.some((e) => e.id === x.id))) return send(res, 400, { error: `Your list of added brains is full (${ADDED_MAX}). Remove one you don't use first.` });
      const ids = new Set(picked.map((x) => x.id));
      saveSettings(cfg, { catalogAdded: next, catalogRemoved: (cfg.catalogRemoved || []).filter((x) => !ids.has(x)) });
      mergeAdded(shop.shipped, cfg); if (shop.catalog !== shop.shipped) mergeAdded(shop.catalog, cfg);
      brain.catalogNames = null;
      return send(res, 200, { ok: true, added: picked.map((x) => ({ id: x.id, name: x.name })) });
    }
    if (req.method === 'POST' && p.startsWith('/api/models/') || req.method === 'POST' && p === '/api/settings') {
      if (!isLocal) return send(res, 403, { error: 'Downloads and settings can only be changed on this replicant matrix itself.' });
      const b = await body(req);
      try {
        if (p === '/api/models/scan') return send(res, 200, { found: (await shop.scan()).files.length });
        if (p === '/api/models/find-on-drives') { const r = await findOnDrives(); return send(res, 200, { found: r.found, text: findSummary(r) }); }
        if (p === '/api/models/download') {
          const ids = [].concat(b.ids || b.id || []).map(String);
          if (!ids.length) return send(res, 400, { error: 'Nothing to download.' });
          if (b.equip && typeof b.equip === 'object') shop.planEquip(b.equip); // 1.5.91: { modelId: [slot ids] }, filled when each is in
          const started = await shop.download(ids[0], { queue: ids.slice(1) });
          // 1.5.38: pressed from the chat's "Download it" button: that message waits in Tasks and runs once it's done.
          if (typeof b.thenJob === 'string') brain.waitForDownload(b.thenJob, ids[0]);
          return send(res, 200, started);
        }
        if (p === '/api/models/role') {
          const patch = await shop.setRole(String(b.job), String(b.value));
          brain.log('settings', `${b.job} -> ${b.value}`);
          return send(res, 200, { ok: true, patch, needsEngine: patch.needsEngine || null, restart: false });
        }
        if (p === '/api/models/cancel') return send(res, 200, { cancelled: shop.cancel(b.id ? String(b.id) : undefined) });
        if (p === '/api/models/pause') return send(res, 200, { ok: shop.pause(String(b.id)) });
        if (p === '/api/models/resume') return send(res, 200, { ok: shop.resume(String(b.id)) });
        if (p === '/api/models/move') return send(res, 200, { ok: shop.moveDownload(String(b.id), b.before ? String(b.before) : null) });
        if (p === '/api/models/remove') return send(res, 200, { ok: shop.removeDownload(String(b.id)) });
        if (p === '/api/models/clear') return send(res, 200, { ok: shop.clearDownloads() });
        if (p === '/api/models/use') {
          const patch = await shop.use(String(b.id));
          brain.log('settings', `now using ${b.id}`);
          return send(res, 200, { ok: true, patch, needsEngine: patch.needsEngine || null, restart: false });
        }
        if (p === '/api/settings') {
          const out = {};
          // Every settings change goes in the logbook with its keys, so nothing changes without a trace.
          brain.log('settings', `changed: ${Object.keys(b).join(', ')}${b.engine ? ` (engine -> ${b.engine})` : ''}`);
          if ('autostart' in b) out.autostart = await setAutostart(cfg, b.autostart === true);
          // Nov 16 2026: Ollama is an outside program, so Bob uses it only with this switch on (src/ollama-optin.js).
          if (typeof b.useOllama === 'boolean') { saveSettings(cfg, { useOllama: b.useOllama }); out.useOllama = cfg.useOllama === true; }
          if ('setupDone' in b) { saveSettings(cfg, { setupDone: b.setupDone === true }); out.setupDone = cfg.setupDone; }
          if ('wantsAsked' in b) { saveSettings(cfg, { wantsAsked: b.wantsAsked === true }); out.wantsAsked = cfg.wantsAsked === true; } // public/wants.js
          if (b.cloudHelpers && typeof b.cloudHelpers === 'object') { saveSettings(cfg, { cloudHelpers: b.cloudHelpers }); out.cloud = cloudStatus(cfg); }
          // Dec 6 2026: an API key pasted in Settings, Connectors (Claude, Gemini, OpenAI) or Online services, kept in the
          // locked store. Never logged or sent back; only whether one is saved.
          if (b.cloudKey && typeof b.cloudKey === 'object') {
            const r = saveCloudKey(cfg, String(b.cloudKey.id || ''), String(b.cloudKey.key ?? ''));
            if (r.error) out.error = r.error; else brain.log('settings', `${r.name}: API key ${r.saved ? 'saved (locked)' : 'removed'}`);
            out.cloud = cloudWithHeads();
          }
          // Dec 10 2026 (cloud.js loadCloudKeyFile): the key read from a .txt file by Bob himself. Never logged or sent back.
          if (b.cloudKeyFile && typeof b.cloudKeyFile === 'object') {
            if (!isLocal) out.error = 'A key file can only be picked on this replicant matrix itself.';
            else { const r = await loadCloudKeyFile(cfg, String(b.cloudKeyFile.id || ''), String(b.cloudKeyFile.file || '')); if (r.error) out.error = r.error; else brain.log('settings', `${r.name}: API key read from its file and saved (locked)`); }
            out.cloud = cloudWithHeads();
          }
          // Dec 10 2026 (cloud.js saveGithubToken): one GitHub token box; Bob fills in the web service himself. Never logged or sent back.
          if (typeof b.githubToken === 'string') {
            if (!isLocal) out.error = 'The GitHub token can only be saved on this replicant matrix itself.';
            else { const r = await saveGithubToken(cfg, b.githubToken); if (r.error) out.error = r.error; else brain.log('settings', `GitHub token ${r.saved ? 'saved (locked)' : 'removed'}`); }
            out.cloud = cloudWithHeads();
          }
          // Dec 6 2026 (head-chat.js): a chat head's monthly limit, beside its key in Settings, Connectors.
          if (b.headLimits && typeof b.headLimits === 'object') { saveSettings(cfg, { headLimits: { ...(cfg.headLimits || {}), ...cleanHeadLimits(b.headLimits) } }); out.cloud = cloudWithHeads(); }
          if (typeof b.look === 'string' && LOOK_ID_RE.test(b.look)) {
            const from = cfg.look || 'sysop';
            saveSettings(cfg, { look: b.look, ...(from !== b.look ? { lookChange: { from, to: b.look, at: Date.now() } } : {}) });
            out.look = b.look;
            out.lookText = lookText(b.look);
          }
          if (b.personality && typeof b.personality === 'object') { saveSettings(cfg, { personality: cleanPersonality({ ...(cfg.personality || {}), ...b.personality }) }); out.personality = cleanPersonality(cfg.personality); }
          if (typeof b.callMe === 'string') {
            const name = b.callMe.replace(/[\u0000-\u001f<>{}"`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
            saveSettings(cfg, { callMe: name });
            cfg.userName = name || cfg.windowsName;
            out.userName = cfg.userName; out.callMe = name;
          }
          // 1.5.34 House style (Settings) and Projects (Settings): saved whole, so an emptied box really clears.
          if (b.houseStyle && typeof b.houseStyle === 'object') { replaceSettings(cfg, { houseStyle: b.houseStyle }); out.houseStyle = cleanHouseStyle(cfg.houseStyle); }
          if (Array.isArray(b.projectList)) {
            const list = cleanProjects(b.projectList);
            const bad = list.find((p) => { try { return !fs.statSync(p.path).isDirectory(); } catch { return true; } });
            if (bad) out.projectError = `I can't find the folder ${bad.path}.`;
            else {
              const def = typeof b.defaultProject === 'string' ? b.defaultProject : cfg.defaultProject || '';
              replaceSettings(cfg, { projectList: list, defaultProject: list.some((p) => p.name === def) ? def : '' });
            }
            out.projectList = Object.entries(cfg.projects || {}).map(([name, p]) => ({ name, path: p, missing: !fs.existsSync(p) }));
            out.defaultProject = cfg.defaultProject || '';
          }
          // 1.5.41 Save folder (Settings): a folder the user picked, or '' for Bob's own (Made by Bob).
          if (typeof b.saveDir === 'string') {
            const want = b.saveDir.trim();
            const bad = want ? saveDirProblem(cfg, want) : '';
            if (bad) out.saveDirError = bad;
            else {
              const used = [...new Set([...(cfg.saveDirsUsed || []), ...(cfg.saveDir ? [cfg.saveDir] : [])])].slice(-10);
              replaceSettings(cfg, { saveDir: want ? path.resolve(want) : '', saveDirsUsed: used });
              applySaveDir(cfg);
              brain.log('settings', `saving what Bob makes in ${cfg.painterDir}`);
            }
            out.saveDir = saveDirView();
          }
          if ('lookComments' in b) { saveSettings(cfg, { lookComments: b.lookComments === true }); out.lookComments = cfg.lookComments === true; }
          // 1.5.148: the person's own word settings for Qwen3.6 brains (Settings, Speed & memory). The whole object each time.
          if (b.qwenPresets && typeof b.qwenPresets === 'object') { cfg.qwenPresets = undefined; saveSettings(cfg, { qwenPresets: b.qwenPresets }); out.qwenPresets = cleanPresets(cfg.qwenPresets); brain.log('settings', `Qwen word settings: ${out.qwenPresets.on ? 'my own' : "Qwen's"}`); }
          if (b.style && typeof b.style === 'object') { saveSettings(cfg, { style: { ...(cfg.style || {}), ...b.style } }); out.style = cfg.style; broadcast({ type: 'look' }); } // 'look': quick view fetches /api/look again
          if (typeof b.session === 'string') { saveSettings(cfg, { session: b.session }); out.session = await brain.setSession(cfg.session || 'normal'); }
          if (b.sessionBrains && typeof b.sessionBrains === 'object') { saveSettings(cfg, { sessionBrains: b.sessionBrains }); out.sessionBrains = sessionBrains(cfg, { picked: true }); }
          // 1.5.205 Remove / Put back one catalogue entry on this replicant matrix's own list.
          if (typeof b.catalogRemove === 'string') { saveSettings(cfg, { catalogRemoved: cleanRemoved([...(cfg.catalogRemoved || []), b.catalogRemove]) }); out.catalogRemoved = cfg.catalogRemoved || []; }
          if (typeof b.catalogPutBack === 'string') { cfg.catalogRemoved = (cfg.catalogRemoved || []).filter((x) => x !== b.catalogPutBack); saveSettings(cfg, { catalogRemoved: cfg.catalogRemoved }); out.catalogRemoved = cfg.catalogRemoved; }
          if (b.activeModels && typeof b.activeModels === 'object') { saveSettings(cfg, { activeModels: b.activeModels }); out.activeModels = cfg.activeModels || {}; } // 1.5.56 Brain catalogue
          if (b.tts && typeof b.tts === 'object') { saveSettings(cfg, { tts: { ...(typeof b.tts.voice === 'string' ? { voice: b.tts.voice } : {}), ...(typeof b.tts.speed === 'number' ? { speed: b.tts.speed } : {}), ...(typeof b.tts.windowsVoice === 'string' ? { windowsVoice: b.tts.windowsVoice } : {}) } }); out.tts = { provider: cfg.tts?.provider || '', voice: cfg.tts?.voice, speed: cfg.tts?.speed || 1, windowsVoice: cfg.tts?.windowsVoice || '' }; }
          if (b.speed && typeof b.speed === 'object') { const sp = Object.fromEntries(Object.entries(b.speed).filter(([k]) => ['threads', 'batch', 'ubatch', 'ctx', 'draft', 'modelArgs', 'args', 'fit', 'turbo', 'brainEngine', 'expertsPerWord'].includes(k))); saveSettings(cfg, { llamacpp: sp }); out.speed = speedView(); if ('expertsPerWord' in sp && brain.engine) brain.engine.perWordSent = null; /* sent again before the next answer, no reload */ if ('brainEngine' in sp) out.restart = true; }
          if (b.sessionCtx && typeof b.sessionCtx === 'object') { saveSettings(cfg, { sessionCtx: b.sessionCtx }); out.sessionCtx = cfg.sessionCtx; }
          // Dec 6 (the owner: "context size must be ONE plain setting"): Chat memory size, one menu. It sets every session
          // but Gaming and Art (those keep the card free) and turns per-brain sizes off, so nothing else overrides it.
          if ('chatMemory' in b) { const v = [32768, 65536, 131072, 262144, 524288, 1048576].includes(Number(b.chatMemory)) ? Number(b.chatMemory) : null; saveSettings(cfg, { sessionCtx: { ...(cfg.sessionCtx || {}), normal: v, coding: v, office: v, deep: v }, brainCtxOn: false }); out.sessionCtx = cfg.sessionCtx; out.brainCtxOn = false; out.chatMemory = v; brain.log('settings', `chat memory size: ${v ? `${v / 1024}K` : "Bob's pick"} (applies when the brain next loads)`); }
          // 1.5.87: how much each brain keeps in mind, picked per brain (switch off unless turned on).
          if (typeof b.brainCtxOn === 'boolean') { saveSettings(cfg, { brainCtxOn: b.brainCtxOn }); out.brainCtxOn = cfg.brainCtxOn === true; }
          if (typeof b.brainCtxStretch === 'boolean') { saveSettings(cfg, { brainCtxStretch: b.brainCtxStretch }); out.brainCtxStretch = cfg.brainCtxStretch === true; }
          if (b.brainCtx && typeof b.brainCtx === 'object') { saveSettings(cfg, { brainCtx: b.brainCtx }); out.brainCtx = cfg.brainCtx || {}; }
          // 1.5.205 where one brain sits, by hand. One brain at a time is merged in; it takes effect the next time that brain loads.
          if (b.brainPlace && typeof b.brainPlace === 'object' && !Array.isArray(b.brainPlace)) { saveSettings(cfg, { brainPlace: { ...(cfg.brainPlace || {}), ...b.brainPlace } }); out.brainPlace = cfg.brainPlace || {}; }
          // "Free memory when Bob is idle" (chat page) and "Unload brains after" (Advanced) are one
          // setting: Never there is the switch off here. The time is kept while the switch is off, for when it's on again.
          if (typeof b.ollamaKeepAlive === 'string') {
            // 1.5.3: picking a time never flips the chat-page switch (an old "-1" still means switch off).
            if (b.ollamaKeepAlive === '-1') saveSettings(cfg, { brainMode: 'always' });
            else saveSettings(cfg, { ollamaKeepAlive: b.ollamaKeepAlive, brainMode: brainMode(cfg) });
            brain.applyBrainMode().catch(() => {});
          }
          if (typeof b.brainMode === 'string' && BRAIN_MODES.includes(b.brainMode)) {
            saveSettings(cfg, { brainMode: b.brainMode, ...(b.brainMode === 'wake' && String(cfg.ollamaKeepAlive) === '-1' ? { ollamaKeepAlive: '5m' } : {}) });
            brain.applyBrainMode().catch(() => {});
          }
          if (typeof b.ollamaKeepAlive === 'string' || typeof b.brainMode === 'string') { out.brainMode = brainMode(cfg); out.ollamaKeepAlive = keepTime(cfg); }
          if (typeof b.oneBrain === 'boolean') { saveSettings(cfg, { oneBrain: b.oneBrain }); out.oneBrain = cfg.oneBrain === true; }
          if (typeof b.allTools === 'boolean') { saveSettings(cfg, { allTools: b.allTools }); out.allTools = cfg.allTools === true; }
          if (typeof b.memoryRecall === 'boolean') {
            saveSettings(cfg, { memoryRecall: b.memoryRecall }); out.memoryRecall = cfg.memoryRecall === true; out.memoryBanks = memoryBanksView();
            // Turned on: his memory lines get their vectors now, in the background (processor only; skipped while gaming).
            if (out.memoryRecall && brain.housekeeper) { brain.housekeeper.noEmbed = false; brain.housekeeper.fillMemoryVectors().catch(() => {}); }
          }
          if (typeof b.resumeJobs === 'boolean') { saveSettings(cfg, { resumeJobs: b.resumeJobs }); out.resumeJobs = cfg.resumeJobs === true; }
          if (typeof b.planFirst === 'boolean') { saveSettings(cfg, { planFirst: b.planFirst }); out.planFirst = cfg.planFirst === true; } // 1.5.78 plan card (plan.js)
          if (typeof b.pictureNoWait === 'boolean') { saveSettings(cfg, { pictureNoWait: b.pictureNoWait }); out.pictureNoWait = cfg.pictureNoWait !== false; }
          for (const k of TUNING_KEYS) if (typeof b[k] === 'boolean') { saveSettings(cfg, { [k]: b[k] }); out[k] = cfg[k] === true; if (k === 'pictureFit') pictureFitReset(); }
          if (typeof b.autoSession === 'boolean') { saveSettings(cfg, { autoSession: b.autoSession }); out.autoSession = autoSessionOn(cfg); brain.armIdleCheck(); }
          if (typeof b.gameSwitch === 'boolean') { saveSettings(cfg, { gameSwitch: b.gameSwitch }); out.gameSwitch = cfg.gameSwitch !== false; } // Dec 6 game-switch.js
          if (typeof b.webSearch === 'boolean') { saveSettings(cfg, { webSearch: b.webSearch }); out.webSearch = cfg.webSearch === true; }
          if (typeof b.hfGated === 'boolean') { saveSettings(cfg, { hfGated: b.hfGated }); out.hfGated = cfg.hfGated === true; out.hfKeySaved = hfKeySaved(); } // Nov 22 2026 gated brains (src/hf-sign-in.js)
          for (const k of ['quantPicker']) if (typeof b[k] === 'boolean') { saveSettings(cfg, { [k]: b[k] }); out[k] = cfg[k] === true; } // Nov 19 2026 quant levels for big brains
          if (typeof b.naughtyList === 'boolean') { saveSettings(cfg, { naughtyList: b.naughtyList }); out.naughtyList = cfg.naughtyList === true; } // 1.5.132
          if (typeof b.catalogUpdates === 'boolean') { saveSettings(cfg, { catalogUpdates: b.catalogUpdates }); out.catalogUpdates = cfg.catalogUpdates === true; shop.catalog = mergeAdded(listUpdates.merge(shop.shipped), cfg); if (out.catalogUpdates) out.listCheck = await checkList(); } // 1.5.137
          for (const k of ['labPro', 'labLessons']) if (typeof b[k] === 'boolean') { saveSettings(cfg, { [k]: b[k] }); out[k] = cfg[k] === true; } // 15 Nov Settings, Brains: Lab switches (labPro was shown but never saved here)
          if (typeof b.computerLab === 'boolean') { if (b.computerLab && !labRoom().ok) out.computerLabWhy = labRoom().why; else saveSettings(cfg, { computerLab: b.computerLab }); out.computerLab = labOn(cfg); } // 1.5.141
          // Voice, phone and Bob-Net (items 133 to 142): off unless turned on.
          for (const k of ['talkOver', 'readDocs', 'netVoices', 'carryIn', 'phoneGlance', 'netOverlay', 'netFiles']) if (typeof b[k] === 'boolean') { saveSettings(cfg, { [k]: b[k] }); out[k] = cfg[k] === true; }
          if (b.chatHeads && typeof b.chatHeads === 'object' && !Array.isArray(b.chatHeads)) { replaceSettings(cfg, { chatHeads: cleanChatHeads({ ...cleanChatHeads(cfg.chatHeads), ...b.chatHeads }) }); out.chatHeads = cleanChatHeads(cfg.chatHeads); } // 1.5.228 Settings, Connectors: one chat head per company
          if (b.netVoiceMap && typeof b.netVoiceMap === 'object') { saveSettings(cfg, { netVoiceMap: b.netVoiceMap }); out.netVoiceMap = cfg.netVoiceMap || {}; }
          if (typeof b.howtos === 'boolean') { saveSettings(cfg, { howtos: b.howtos }); out.howtos = cfg.howtos === true; }
          if (typeof b.checkBeforeDone === 'boolean') { saveSettings(cfg, { checkBeforeDone: b.checkBeforeDone }); out.checkBeforeDone = cfg.checkBeforeDone !== false; } // Jan 2 2027 check-done.js
          if (typeof b.skills === 'boolean') { saveSettings(cfg, { skills: b.skills }); out.skills = cfg.skills !== false; } // Dec 6 2026 Skills
          if (typeof b.editOwn === 'boolean') { saveSettings(cfg, { editOwn: b.editOwn }); out.editOwn = cfg.editOwn === true; }
          if (typeof b.turboMem === 'string' && TURBO_MEMS.includes(b.turboMem)) { saveSettings(cfg, { turboMem: b.turboMem }); out.turboMem = turboMem(cfg); } // Turbo
          if (typeof b.turboExperts === 'boolean') { saveSettings(cfg, { turboExperts: b.turboExperts }); out.turboExperts = cfg.turboExperts !== false; }
          if (typeof b.turboStandins === 'boolean') { saveSettings(cfg, { turboStandins: b.turboStandins }); out.turboStandins = cfg.turboStandins === true; }
          if (typeof b.turboDriveStandins === 'boolean') { saveSettings(cfg, { turboDriveStandins: b.turboDriveStandins }); out.turboDriveStandins = cfg.turboDriveStandins === true; }
          if (typeof b.turboKeepGuesses === 'boolean') { saveSettings(cfg, { turboKeepGuesses: b.turboKeepGuesses }); out.turboKeepGuesses = cfg.turboKeepGuesses === true; } // Turbo: keep more guesses (0120)
          if (typeof b.turboSink === 'boolean') { saveSettings(cfg, { turboSink: b.turboSink }); out.turboSink = cfg.turboSink === true; } // Turbo: sharp start (0122)
          if ('hotExpertsGB' in b) { saveSettings(cfg, { hotExpertsGB: b.hotExpertsGB }); out.hotExpertsGB = cfg.hotExpertsGB ?? null; } // 104
          if (typeof b.readingSpeed === 'string' && READING_PICKS.includes(b.readingSpeed)) { saveSettings(cfg, { readingSpeed: b.readingSpeed }); out.readingSpeed = readingPick(cfg); out.readingSteps = readingSteps(cfg, { recent: brain.engine?.recentPrompts }); } // 101
          for (const k of EXTRA_SWITCHES) if (typeof b[k] === 'boolean') { saveSettings(cfg, { [k]: b[k] }); out[k] = cfg[k] === true; if (k === 'laptopMode') { extras.laptopChanged(); out.onBattery = batteryNow(); } if (k === 'newCardTest' && b[k]) extras.cardCheck({ saveSettings }).catch(() => {}); if (k === 'engineNotes') out.engineNote = b[k] ? currentEngineNote(cfg) : ''; } // list items 94-100
          if (b.engineTuning && typeof b.engineTuning === 'object' && !Array.isArray(b.engineTuning)) { saveSettings(cfg, { engineTuning: mergeTuning(cfg.engineTuning, b.engineTuning) }); out.engineTuning = cleanTuning(cfg.engineTuning); } // Engine tuning
          if (b.brainMemType && typeof b.brainMemType === 'object' && !Array.isArray(b.brainMemType)) { saveSettings(cfg, { brainMemType: b.brainMemType }); out.brainMemType = cfg.brainMemType || {}; } // 100
          if (b.jobHelps && typeof b.jobHelps === 'object' && !Array.isArray(b.jobHelps)) { saveSettings(cfg, { jobHelps: cleanJobHelps({ ...cleanJobHelps(cfg.jobHelps), ...b.jobHelps }) }); out.jobHelps = cleanJobHelps(cfg.jobHelps); } // Settings, Jobs
          if (typeof b.stopWords === 'boolean') { saveSettings(cfg, { stopWords: b.stopWords }); out.stopWords = cfg.stopWords !== false; }
          if (typeof b.answerMidJob === 'boolean') { saveSettings(cfg, { answerMidJob: b.answerMidJob }); out.answerMidJob = cfg.answerMidJob !== false; }
          if (typeof b.quickSeesJob === 'boolean') { saveSettings(cfg, { quickSeesJob: b.quickSeesJob }); out.quickSeesJob = cfg.quickSeesJob === true; }
          if (typeof b.chatRedo === 'boolean') { saveSettings(cfg, { chatRedo: b.chatRedo }); out.chatRedo = cfg.chatRedo !== false; }
          if (typeof b.quickNotes === 'boolean') { saveSettings(cfg, { quickNotes: b.quickNotes }); out.quickNotes = cfg.quickNotes === true; if (out.quickNotes) { try { ensureNotesFile(cfg); } catch {} } } // notes.js
          if (typeof b.smartNotes === 'boolean') { saveSettings(cfg, { smartNotes: b.smartNotes, ...(b.smartNotes ? { quickNotes: true } : {}) }); out.smartNotes = cfg.smartNotes === true; out.quickNotes = cfg.quickNotes === true; if (out.quickNotes) { try { ensureNotesFile(cfg); } catch {} } } // notes.js: needs quick notes, so turning it on turns them on too
          if (typeof b.guppiWholeTable === 'boolean') { saveSettings(cfg, { guppiWholeTable: b.guppiWholeTable }); out.guppiWholeTable = cfg.guppiWholeTable === true; } // Nov 30 guppi-whole.js, off unless turned on
          if (typeof b.guppiNotes === 'boolean') { saveSettings(cfg, { guppiNotes: b.guppiNotes }); out.guppiNotes = cfg.guppiNotes !== false; } // Nov 23 guppi-notes.js, on unless turned off
          if (typeof b.patchesSteps === 'boolean') { saveSettings(cfg, { patchesSteps: b.patchesSteps }); out.patchesSteps = cfg.patchesSteps !== false; } // Nov 16 patches-steps.js, on unless turned off
          if (typeof b.statusJokes === 'boolean') { saveSettings(cfg, { statusJokes: b.statusJokes }); out.statusJokes = cfg.statusJokes !== false; } // 1.5.216 status-line.js, on unless turned off
          if (typeof b.thinkBubble === 'boolean') { saveSettings(cfg, { thinkBubble: b.thinkBubble }); out.thinkBubble = cfg.thinkBubble !== false; } // 1.5.210 think-bubble.js, on unless turned off
          if (typeof b.toolHelp === 'boolean') { saveSettings(cfg, { toolHelp: b.toolHelp }); out.toolHelp = cfg.toolHelp !== false; } // loop-help.js, on unless turned off
          if (typeof b.toolRecord === 'boolean') { saveSettings(cfg, { toolRecord: b.toolRecord }); out.toolRecord = cfg.toolRecord !== false; if (!b.toolRecord) forgetRecord(cfg); } // tool-record.js: off deletes the record
          if (typeof b.toolSets === 'boolean') { saveSettings(cfg, { toolSets: b.toolSets }); out.toolSets = cfg.toolSets !== false; brain.toolSetCache?.clear(); } // tool-sets.js, on unless turned off
          if (typeof b.soloEffort === 'boolean') { saveSettings(cfg, { soloEffort: b.soloEffort }); out.soloEffort = cfg.soloEffort === true; } // solo-effort.js, off unless switched on
          if (typeof b.factsFirst === 'string') { saveSettings(cfg, { factsFirst: b.factsFirst }); out.factsFirst = cleanFactsFirst(cfg.factsFirst); } // facts-first.js: off unless changed
          if (typeof b.readFirst === 'boolean') { saveSettings(cfg, { readFirst: b.readFirst }); out.readFirst = cfg.readFirst === true; } // facts-first.js: off unless switched on
          if (typeof b.stepThinking === 'boolean') { saveSettings(cfg, { stepThinking: b.stepThinking }); out.stepThinking = cfg.stepThinking !== false; } // step-thinking.js, on unless turned off
          if (typeof b.toolLearning === 'boolean') { saveSettings(cfg, { toolLearning: b.toolLearning }); out.toolLearning = cfg.toolLearning === true; } // tool-learn.js
          if (b.toolLearningForget === true) { forgetLearning(cfg); out.toolScores = []; }
          if (typeof b.docTools === 'boolean') { saveSettings(cfg, { docTools: b.docTools }); out.docTools = cfg.docTools === true; if (!out.docTools) { clearDocCache(); brain.housekeeper?.forgetDocIndex(); } } // my-docs.js; off also deletes the meaning index
          if (typeof b.docMeaning === 'boolean') { saveSettings(cfg, { docMeaning: b.docMeaning }); out.docMeaning = cfg.docMeaning === true; const hk = brain.housekeeper; if (hk) { if (!out.docMeaning) hk.forgetDocIndex(); else { hk.noEmbed = false; hk.fillDocIndex().catch(() => {}); } } } // doc-index.js: off deletes the index
          // Memory and documents, items 87 to 93 (memory-more.js, doc-more.js, digest.js): each off unless turned on.
          if (typeof b.memorySources === 'boolean') { saveSettings(cfg, { memorySources: b.memorySources }); out.memorySources = cfg.memorySources === true; } // memory-more.js
          if (typeof b.memoryExpiry === 'boolean') { saveSettings(cfg, { memoryExpiry: b.memoryExpiry }); out.memoryExpiry = cfg.memoryExpiry === true; }
          if (typeof b.memoryWhere === 'boolean') { saveSettings(cfg, { memoryWhere: b.memoryWhere }); out.memoryWhere = cfg.memoryWhere === true; }
          if (typeof b.docPlaces === 'boolean') { saveSettings(cfg, { docPlaces: b.docPlaces }); out.docPlaces = cfg.docPlaces === true; } // doc-more.js
          if (typeof b.weeklyDigest === 'boolean') { saveSettings(cfg, { weeklyDigest: b.weeklyDigest }); out.weeklyDigest = cfg.weeklyDigest === true; } // digest.js
          if (typeof b.docFresh === 'boolean') { saveSettings(cfg, { docFresh: b.docFresh }); out.docFresh = cfg.docFresh === true; try { brain.housekeeper?.syncDocWatch(); } catch {} } // starts or stops listening
          if (Array.isArray(b.notesFolders)) { saveSettings(cfg, { notesFolders: b.notesFolders }); out.notesFolders = cleanNotesFolders(cfg.notesFolders).map((n) => ({ ...n, missing: !fs.existsSync(n.path), vault: n.kind === 'obsidian' && isVault(n.path) })); try { brain.housekeeper?.syncDocWatch(); } catch {} }
          if (typeof b.chatFiles === 'boolean') { saveSettings(cfg, { chatFiles: b.chatFiles }); out.chatFiles = cfg.chatFiles === true; if (!out.chatFiles) chatImport = null; } // chat-files.js
          if (typeof b.mathView === 'boolean') { saveSettings(cfg, { mathView: b.mathView }); out.mathView = cfg.mathView === true; } // public/math-core.js
          if (typeof b.shortcuts === 'boolean') { saveSettings(cfg, { shortcuts: b.shortcuts }); out.shortcuts = cfg.shortcuts === true; } // public/shortcuts.js
          if (typeof b.promptMenu === 'boolean') { saveSettings(cfg, { promptMenu: b.promptMenu }); out.promptMenu = cfg.promptMenu === true; } // prompts.js, the / menu
          if (typeof b.docView === 'boolean') { saveSettings(cfg, { docView: b.docView }); out.docView = cfg.docView === true; } // files.js docPeek, the side panel
          if (typeof b.parts3d === 'boolean') { saveSettings(cfg, { parts3d: b.parts3d }); out.parts3d = cfg.parts3d === true; out.openscadHere = Boolean(findOpenscad(cfg)); } // parts3d.js
          if (typeof b.model3d === 'boolean') { saveSettings(cfg, { model3d: b.model3d }); out.model3d = cfg.model3d === true; out.model3dHere = model3dReady(cfg); } // model3d.js
          if (typeof b.sandboxCode === 'boolean') { // sandbox-code.js: only switched on where the sandbox holds
            if (b.sandboxCode) { const h = await sandboxHolds(cfg); if (!h.ok) out.sandboxWhy = `The sandbox doesn't hold on this replicant matrix (${h.why}), so this stays off.`; else { saveSettings(cfg, { sandboxCode: true }); out.sandboxNet = h.net === true; } }
            else saveSettings(cfg, { sandboxCode: false });
            out.sandboxCode = cfg.sandboxCode === true;
          }
          // "Work on repositories" (self-work.js): the switch, the Long memory size, the brain and the list.
          if (b.selfWork && typeof b.selfWork === 'object') { saveSettings(cfg, { selfWork: cleanSelfWork({ ...(cfg.selfWork || {}), ...b.selfWork }) }); applyCodeCopy(cfg); out.selfWork = selfWorkNow(); }
          // 1.5.94 tray and icon: saved, then handed straight to the window program, so they work without a restart.
          if (typeof b.tray === 'boolean') { saveSettings(cfg, { tray: b.tray }); out.tray = cfg.tray !== false; }
          everydaySettings(cfg, b, saveSettings, out); // 🗓 Everyday helpers: text size, font, profiles, today card, focus timer, receipts, tour, tray dot
          if (b.trayDot === false) trayDot(cfg, false);
          if (b.focusTimer === false && focus.on) focus.finish(false);
          if (typeof b.ownBar === 'boolean') { saveSettings(cfg, { ownBar: b.ownBar }); out.ownBar = cfg.ownBar !== false; applyWindowState(cfg); } // 1.5.228, shows next time Bob opens
          if (typeof b.quickView === 'boolean') { saveSettings(cfg, { quickView: b.quickView }); out.quickView = cfg.quickView === true; applyWindowState(cfg); } // Dec 1 2026 light/quick, Bob Light only
          if (typeof b.lookIcon === 'boolean') { saveSettings(cfg, { lookIcon: b.lookIcon }); out.lookIcon = cfg.lookIcon === true; }
          if (typeof b.lightWindow === 'boolean') { saveSettings(cfg, { lightWindow: b.lightWindow }); out.lightWindow = cfg.lightWindow === true; applyWindowState(cfg); } // Nov 30 2026 electron/light-window.cjs
          if ('tray' in b || 'lookIcon' in b || 'look' in b || 'style' in b) applyWindowState(cfg); // 1.5.228: style.lamp colours the icon
          else if ('trayDot' in b) applyWindowState(cfg); // 🗓 the tray dot's pictures
          if (GAMING_CARD.includes(b.gamingCard)) { saveSettings(cfg, { gamingCard: b.gamingCard }); out.gamingCard = gamingCard(cfg); out.gamingCardNow = brain.engine?.currentCard || null; }
          if (typeof b.mootBeside === 'boolean') { saveSettings(cfg, { mootBeside: b.mootBeside }); out.mootBeside = cfg.mootBeside === true; }
          if (typeof b.apuHoldbackGB === 'number' && b.apuHoldbackGB >= 0 && b.apuHoldbackGB <= 8) { saveSettings(cfg, { apuHoldbackGB: Math.round(b.apuHoldbackGB * 2) / 2 }); out.apuHoldbackGB = apuHoldbackGB(cfg); } // 1.5.181
          if (typeof b.netReview === 'boolean') { saveSettings(cfg, { netReview: b.netReview }); out.netReview = cfg.netReview === true; }
          if ('reviewServer' in b) { replaceSettings(cfg, { reviewServer: b.reviewServer }); out.reviewServer = cleanReviewServer(cfg.reviewServer); } // Dec 17 2026: review on another computer
          if (typeof b.chatWhileBusy === 'boolean') { saveSettings(cfg, { chatWhileBusy: b.chatWhileBusy }); out.chatWhileBusy = cfg.chatWhileBusy !== false; brain.pump?.(); }
          if (typeof b.quickOnCpu === 'boolean') { saveSettings(cfg, { quickOnCpu: b.quickOnCpu }); out.quickOnCpu = cfg.quickOnCpu === true; brain.applyBrainMode?.().catch?.(() => {}); }
          if (b.housekeeping && typeof b.housekeeping === 'object') {
            const cur = hkSettings(cfg), h = b.housekeeping, next = { ...cur };
            if ('enabled' in h) { next.enabled = h.enabled === true; next.chosen = true; } // the user's own choice now wins over the default
            if (typeof h.addFolder === 'string') { // Nov 11: a folder the user points him to (always asks first)
              const f = cleanFolder(h.addFolder), why = !f ? 'Type the full path of a folder, like C:\\Users\\you\\Videos or /home/you/Music.' : folderRefusal(cfg, f);
              if (why) out.hkFolderError = why; else next.extraFolders = [...(cur.extraFolders || []), f];
            }
            if (typeof h.removeFolder === 'string') next.extraFolders = (cur.extraFolders || []).filter((x) => x !== h.removeFolder);
            if ('wakeBrain' in h) next.wakeBrain = h.wakeBrain === true;
            if ('embedModel' in h) next.embedModel = h.embedModel;
            for (const k of Object.keys(KINDS)) if (h[k] && typeof h[k] === 'object') next[k] = { ...cur[k], ...h[k] };
            saveSettings(cfg, { housekeeping: cleanHousekeeping(next) });
            out.housekeeping = hkSettings(cfg);
            brain.housekeeper.noEmbed = false; // a newly picked embedding model gets a fresh try
          }
          if (b.updates && typeof b.updates === 'object') { saveSettings(cfg, { updates: { autoCheck: b.updates.autoCheck === true } }); out.updates = cfg.updates; }
          if (b.engineUpdates && typeof b.engineUpdates === 'object') { const was = keeperOn(cfg); saveSettings(cfg, { engineUpdates: { auto: b.engineUpdates.auto !== false } }); if (!was && keeperOn(cfg)) engineKeeper.tick({ force: true }).catch(() => {}); out.engineUpdates = engineKeeper.view(); }
          if (b.downloads && typeof b.downloads === 'object') { saveSettings(cfg, { downloads: { ...(cfg.downloads || {}), ...b.downloads } }); out.downloads = cfg.downloads; shop.pumpDownloads(); }
          if (typeof b.language === 'string') { saveSettings(cfg, { language: b.language }); out.language = LANGUAGES.includes(cfg.language) ? cfg.language : 'en'; }
          if (typeof b.catName === 'string') { saveSettings(cfg, { catName: b.catName }); out.catName = cfg.catName || 'Patches'; }
          if (b.workshop && typeof b.workshop === 'object') { saveSettings(cfg, { workshop: b.workshop }); if (cfg.workshop?.enabled) ensureWorkshop(cfg); out.workshop = workshopView(); }
          if (b.engine === 'llamacpp') { // 1.5.196: never Ollama now (Brain Engine is the only engine for brains)
            saveSettings(cfg, { engine: b.engine }); out.restart = true; }
          // 1.5.17x Settings > Engines' engine for brains. 1.5.196: only the one engine Bob may use here (brainsEngineSettings refuses the rest).
          if (typeof b.brainsEngine === 'string' && brainsEngineSettings(b.brainsEngine)) { saveSettings(cfg, brainsEngineSettings(b.brainsEngine)); out.restart = true; out.engineChoices = engineChoices(cfg); }
          // The Lab's engine: '' (same as Bob's brains), Brain Engine or llama.cpp. Used from the Lab's next job.
          if (typeof b.labEngine === 'string') { saveSettings(cfg, { labEngine: b.labEngine }); out.engineChoices = engineChoices(cfg); }
          return send(res, 200, out);
        }
      } catch (e) { return send(res, 409, { error: e.message }); }
      return send(res, 404, { error: 'not found' });
    }
    // 1.5.118 Save a help bundle (Settings, This replicant matrix and updates): one zip an agent or a person can read to
    // work out what's wrong with this Bob (help-bundle.js). POST on this replicant matrix: picks a folder, writes the
    // zip there and shows it. GET from a paired phone: the same zip as a download, which the phone saves itself.
    // "Work on repositories": Make the code copy of one repository (git clone into inn/own-code/<name>).
    // Only on this replicant matrix, only with the switch on, and never over a copy that's already there.
    if (req.method === 'POST' && p === '/api/self-work/copy') {
      if (!isLocal) return send(res, 403, { error: 'Only on this replicant matrix itself.' });
      if (cfg.selfWork?.enabled !== true) return send(res, 409, { error: 'Turn on "Work on repositories" first.' });
      const b = await body(req).catch(() => ({}));
      const repo = repoNamed(cfg, String(b.repo || 'bob'));
      if (!repo) return send(res, 404, { error: 'That repository isn\'t in the list.' });
      // Git first: Bob's own copy when the computer has none (self-work-tools.js; the owner asked for that).
      let git;
      try { git = await ensureTool(cfg, 'git', {}); } catch (e) { return send(res, 200, { ok: false, why: e.message, selfWork: selfWorkNow() }); }
      const r = { ...(await makeCodeCopy(cfg, repo, { git: git.file })), gotGit: git.fetched };
      applyCodeCopy(cfg);
      brain.log('settings', r.ok ? `repositories: code copy of ${repo.name} ${r.already ? 'already there' : 'made'} at ${r.dir}` : `repositories: code copy of ${repo.name} not made: ${r.why}`);
      return send(res, 200, { ...r, selfWork: selfWorkNow() });
    }
    // Back up and move (Settings, This replicant matrix): save one zip of chats, settings, memory and notes; restore one on
    // another computer; the automatic backup's switch. Only on this replicant matrix itself, never from a phone or another Bob.
    if (p.startsWith('/api/backup')) {
      if (!isLocal) return send(res, 403, { error: 'Backups are made and restored on this replicant matrix itself.' });
      const canRestart = typeof globalThis.bobHome?.restart === 'function';
      const view = () => backupView(cfg, backupKeeper, { canRestart, env: rentKeyEnv() });
      if (req.method === 'GET' && p === '/api/backup') return send(res, 200, view());
      if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
      const b = await body(req).catch(() => ({}));
      const parts = Array.isArray(b.parts) ? b.parts.filter((x) => PART_IDS.includes(x)) : PART_IDS;
      try {
        if (p === '/api/backup') { // the automatic backup's settings
          const next = cleanBackup({ ...(cfg.backup || {}), ...(b.backup || {}) });
          if (next.folder && isInsideDir(cfg.innDir, next.folder)) return send(res, 400, { error: 'Pick a folder outside Bob\'s inn folder, so a backup never ends up inside the next one.' });
          if (next.auto && !next.folder) return send(res, 400, { error: 'Pick a folder for the automatic backups first.' });
          saveSettings(cfg, { backup: next });
          brain.log('settings', `automatic backup: ${next.auto ? `on, every ${next.every}, keeps ${next.keep}` : 'off'} (your click)`);
          return send(res, 200, view());
        }
        if (p === '/api/backup/browse') { const folder = await pickFolder({ purpose: 'backup' }); return send(res, 200, { folder }); }
        if (p === '/api/backup/now') { const r = backupKeeper.tick({ force: true }); return send(res, 200, { ok: Boolean(r), file: r?.file || '', ...view() }); }
        if (p === '/api/backup/save') {
          const folder = await pickFolder({ purpose: 'backup' });
          if (!folder) return send(res, 200, { ok: false, cancelled: true });
          const r = makeBackup(cfg, { folder, parts, keys: b.keys === true, passcode: String(b.passcode || ''), env: rentKeyEnv(), version: VERSION.label });
          brain.log('settings', `backup saved: ${path.basename(r.file)} (${r.files} files${r.keys ? `, ${r.keys} key(s) locked with a passcode` : ''}, your click)`);
          return send(res, 200, { ok: true, file: r.file, files: r.files, bytes: r.bytes, keys: r.keys, shown: revealFile(r.file) });
        }
        if (p === '/api/backup/pick') {
          const file = typeof b.file === 'string' && b.file ? b.file : await pickFile({ kind: 'backup' });
          if (!file) return send(res, 200, { ok: false, cancelled: true });
          return send(res, 200, { ok: true, ...readBackup(file) });
        }
        if (p === '/api/backup/restore') {
          const r = await stageRestore(cfg, String(b.file || ''), { parts, keys: b.keys === true, passcode: String(b.passcode || ''), env: rentKeyEnv() });
          brain.log('settings', `restore picked: ${r.files} file(s) wait for the next start${r.keys.restored.length ? `, ${r.keys.restored.length} key(s) put back` : ''}${r.doors ? ', Discord and Telegram details back (switched off)' : ''} (your click)`);
          return send(res, 200, { ...r, canRestart });
        }
        if (p === '/api/backup/restart') {
          if (!canRestart) return send(res, 200, { ok: false, error: 'Close Bob and start him again: the restore goes in as he starts.' });
          brain.log('settings', 'restarting for the restore (your click)');
          setTimeout(() => globalThis.bobHome.restart(), 600);
          return send(res, 200, { ok: true });
        }
      } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
      return send(res, 404, { error: 'not found' });
    }
    if ((await saveRoute({ req, res, p, isLocal, cfg, brain, shop, body, bigBody, send })) !== false) return;
    // 1.5.91: the chat's Set it up card (the phone's too, like approval cards: the card's id is the permission).
    if (req.method === 'POST' && p === '/api/setup/answer') {
      const b = await body(req);
      try { return send(res, 200, await brain.answerSetup(String(b.id || ''), b.yes === true)); } catch (e) { return send(res, 200, { ok: false, why: e.message }); }
    }
    // Dec 10 2026 Wizard card (walk.js): a key pasted on the card goes straight to the locked store, never to the brain.
    // The card's id is the permission, as for /api/approve; only a step that asked for that key name can save it.
    if (req.method === 'POST' && p === '/api/walk-key') {
      const b = await body(req);
      const w = brain.walks?.get(String(b.id || ''));
      const step = w?.steps.find((s) => s.n === Number(b.step));
      const value = String(b.value ?? '').trim();
      if (!step?.secret || !value || value.length > 8192) return send(res, 400, { ok: false });
      try { saveKeyIn(cfg, step.secret, value); w.saved.add(step.secret); brain.log('settings', `wizard card: saved ${step.secret} in the locked store`); return send(res, 200, { ok: true, name: step.secret }); }
      catch (e) { return send(res, 200, { ok: false, why: e.message }); }
    }
    // Dec 10 2026 Wizard card: the Run button on a step with a command. The person's press is the OK (as for a recipe);
    // it still goes through the Run Hand's checks (never-run programs, keys, Bob's own settings, no internet).
    if (req.method === 'POST' && p === '/api/walk-run') {
      const b = await body(req);
      const w = brain.walks?.get(String(b.id || ''));
      const step = w?.steps.find((s) => s.n === Number(b.step));
      if (!step?.run) return send(res, 400, { ok: false });
      if (!handOn(cfg, 'run')) return send(res, 200, { ok: false, why: 'The Run Hand is off (Settings, Hands, Run programs and scripts). Copy the command and run it yourself, or turn it on.' });
      const [cmd, ...args] = splitLine(step.run);
      brain.log('hands', `wizard card: step ${step.n} command started by your click`);
      try { const out = await runApproved(cfg, { cmd, args, cwd: step.cwd || os.homedir() }, { emit: (ev) => brain.broadcast(ev), log: (k, t) => brain.log(k, t) }); w.runs[step.n] = out; return send(res, 200, { ok: true, result: String(out).split('\n')[0].slice(0, 200) }); }
      catch (e) { return send(res, 200, { ok: false, why: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/approve') {
      const { id, allow, rows, items, note } = await body(req);
      if (brain.awayApprovals.has(String(id))) return send(res, (await answerAway(brain, id, allow, rows, items)) ? 200 : 502, { ok: true }); // 1.5.72: a card from a job on another Bob
      const net = await brain.netCards.answer(id, { allow, rows, items, note }); // Nov 13: a card another Bob sent here
      if (net !== null) return send(res, net ? 200 : 502, { ok: net });
      if (allow === false && typeof note === 'string' && note.trim()) keepDenyNote(brain, note); // Jobs, Remember a "no": the reason typed on Deny
      return send(res, brain.answerApproval(id, allow, rows, items, note) ? 200 : 404, { ok: true });
    }
    if (p === '/api/checkins' && await checkinsRoute({ req, res, p, isLocal, brain, body, send })) return;
    if (p === '/api/routines' && await routinesRoute({ req, res, p, url, isLocal, brain, body, send })) return; // Routines (the Routines Hand)
    if (p.startsWith('/api/everyday/') && await everydayRoute({ req, res, p, isLocal, cfg, brain, focus, profiles, body, send })) return; // 🗓 Everyday helpers
    if (p.startsWith('/api/adventure') && await adventureRoute({ req, res, p, isLocal, brain, body, send })) return; // 1.5.117 🎲 Adventure
    if (p.startsWith('/api/games') && await gamesRoute({ req, res, p, isLocal, brain, body, send })) return; // 1.5.121 🧩 Games
    if ((p === '/api/fade' || p === '/api/chat/clear' || p === '/api/amnesia') && await fadeRoute({ req, res, p, url, isLocal, cfg, brain, body, send })) return;
    if (/^\/api\/(harness|crash|settings-undo|health|quiet|weekly|pins|chat\/try|guest)(\/|$)/.test(p) && await harnessRoute({ req, res, p, url, isLocal, cfg, brain, body, send, saveSettings, replaceSettings, weekly, crashState, applyShortcut, nameOf: friendlyName, probes: healthProbes })) return; // items 62 to 72
    if (p === '/api/prompts' && await promptsRoute({ req, res, p, isLocal, cfg, body, send, saveSettings, log: (k, t) => brain.log(k, t) })) return; // saved prompts and the / menu
    if (req.method === 'GET' && p === '/api/net-log') return isLocal ? send(res, 200, brain.netLog.view(Math.min(500, Number(url.searchParams.get('n')) || 100))) : send(res, 403, { error: 'Where Bob connected is shown on this replicant matrix itself.' });
    if (p === '/api/telegram' && await telegramRoute({ req, res, p, isLocal, brain, body, send })) return;
    if ((p === '/api/discord' || p === '/api/rooms/discord') && await discordRoute({ req, res, p, isLocal, brain, body, send })) return;
    if (p.startsWith('/api/coding-agents') && await agentsRoute({ req, res, p, isLocal, agents: brain.codingAgents, body, send, pick: () => pickFolder({ purpose: 'project' }) })) return; // Nov 13 Coding agents
    if (p === '/api/claude-door' && await doorSettingsRoute({ req, res, p, isLocal, brain, cfg, body, send })) return;
    if (p.startsWith('/api/lab') && await labRoute({ req, res, p, isLocal, lab, body, send })) return; // 1.5.141 Computer Science Lab
    if (p.startsWith('/api/rent') && await rentRoute({ req, res, p, isLocal, brain, cfg, body, send })) return; // 1.5.127 rented brains
    if (p === '/api/hands/schedules' && await schedulesRoute({ req, res, p, isLocal, brain, body, send })) return;
    if (p.startsWith('/api/hands') && await handsRoute({ req, res, p, isLocal, brain, cfg, body, send })) return;
    if (p.startsWith('/api/quarantine') && await quarantineRoute({ req, res, p, isLocal, brain, cfg, body, send })) return;
    if (p === '/api/more-tools' && await moreToolsRoute({ req, res, p, isLocal, brain, cfg, body, send })) return;
    if ((await voiceRoute({ req, res, p, isLocal, cfg, shop, body, send, TYPES })) !== false) return;
    if ((await searchBackupRoute({ req, res, p, isLocal, cfg, body, send, log: (k, t) => brain.log(k, t) })) !== false) return;
    if ((await privateWebRoute({ req, res, p, isLocal, cfg, body, send, log: (k, t) => brain.log(k, t) })) !== false) return;
    if ((await noInternetRoute({ req, res, p, isLocal, cfg, body, send, log: (k, t) => brain.log(k, t), changed: (v) => broadcast({ type: 'no-internet', on: v.on }) })) !== false) return;
    if ((await traceLogRoute({ req, res, p, isLocal, cfg, body, send, log: (k, t) => brain.log(k, t) })) !== false) return;
    if ((await refsRoute({ req, res, p, url, brain, body, send, serveFile })) !== false) return;
    if ((await queueRoute({ req, res, p, brain, body, send })) !== false) return;
    if (req.method === 'GET' && p === '/api/downloads') return send(res, 200, shop.downloadsView());
    if (req.method === 'GET' && p === '/api/gpu') {
      // The whole graphics card (every app) and system memory (1.5.3). Bob's own brain line in Now running comes
      // from /api/brain, the same reading as the label at the top of the chat (1.5.26), so the two always agree.
      // 1.5.30: processor load and the memory Bob's own app takes (both read inside Node, no extra program).
      // costMs: what this reading itself cost, so its overhead can be checked on a real PC.
      const t0 = performance.now(), c0 = process.cpuUsage();
      const card = await gpuNow();
      const out = { ...card, ram: ramNow(), cpu: cpuNow(), app: { ramGB: memGB(process.memoryUsage.rss()) } };
      const c = process.cpuUsage(c0);
      out.reads = ++gpuReads; // how many readings so far: lets a test on this replicant matrix confirm they stop under a full-screen game
      out.costMs = { wait: Math.round((performance.now() - t0) * 10) / 10, bobCpu: Math.round((c.user + c.system) / 100) / 10, cardCheck: gpuCache.ms ?? null };
      return send(res, 200, out);
    }
    if ((await updateRoute({ req, res, p, isLocal, cfg, brain, shop, body, send })) !== false) return;
    // Item 214: the Restart button under "I froze for a while" (only on this replicant matrix, only in Bob's own window).
    if (req.method === 'POST' && p === '/api/watchdog/restart') {
      if (!isLocal || typeof globalThis.bobHome?.restart !== 'function') return send(res, 200, { ok: false, error: 'Close Bob and open him again.' });
      brain.log('watchdog', 'restarting (your click)');
      setTimeout(() => globalThis.bobHome.restart(), 600);
      return send(res, 200, { ok: true });
    }
    // Settings, Jobs (job-helps.js): Stop after this step; Undo a file change from a job's receipt; open a file:line link.
    if (req.method === 'POST' && p === '/api/stop-after') { const b = await body(req); return send(res, 200, { ok: stopAfterStep(brain, typeof b.id === 'string' ? b.id : '') }); }
    if (req.method === 'POST' && (p === '/api/jobs/undo' || p === '/api/open-at')) {
      if (!isLocal) return send(res, 403, { error: 'Only on this replicant matrix itself.' });
      const b = await body(req);
      try {
        if (p === '/api/jobs/undo') { const r = undoReceipt(cfg, String(b.id || '')); brain.log('jobs', `undo from a receipt (your click): ${r.file}`); return send(res, 200, { ok: true, ...r }); }
        const r = openAt(cfg, String(b.path || ''), Number(b.line) || 0); brain.log('open', `opened ${r.file}${b.line ? ` at line ${Number(b.line)}` : ''} (${r.how})`); return send(res, 200, { ok: true, how: r.how });
      } catch (e) { return send(res, 409, { error: e.message }); }
    }

    // Housekeeping, topics, past chats and search. Reading works from the phone too; changes only on the PC.
    if ((await tidyRoute({ req, res, p, url, isLocal, cfg, brain, body, send, broadcast })) !== false) return;
    // "Export and import chats" (chat-files.js, off unless turned on). Saving works from the phone too;
    // bringing chats in only on this replicant matrix itself. The file is looked at first and nothing is kept until
    // the owner ticks which chats to bring in.
    if (req.method === 'GET' && p === '/api/chats/save') {
      if (!chatFilesOn(cfg)) return send(res, 403, { error: CHAT_FILES_OFF });
      const fmt = String(url.searchParams.get('as') || 'md');
      const f = saveChat(cfg, safeChatId(url.searchParams.get('id')), FORMATS[fmt] ? fmt : 'md');
      if (!f) return send(res, 404, { error: 'No such chat.' });
      brain.log('chats', `saved a chat as ${f.name.split('.').pop().toUpperCase()}`);
      return send(res, 200, f.body, f.type, { 'content-disposition': `attachment; filename="${f.name.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(f.name)}` });
    }
    // Share a chat: names, folders and addresses taken out, shown to the owner before anything is saved (the window
    // saves the page or draws the picture). Works from the phone too, like saving.
    if (req.method === 'POST' && p === '/api/chats/share') {
      if (!chatFilesOn(cfg)) return send(res, 403, { error: CHAT_FILES_OFF });
      const b = await body(req);
      const r = shareChat(cfg, safeChatId(b.id), { hide: [].concat(b.hide || []).map(String).slice(0, 50), last: Math.max(0, Math.min(5000, Number(b.last) || 0)) });
      return r ? send(res, 200, r) : send(res, 404, { error: 'No such chat.' });
    }
    if (req.method === 'POST' && (p === '/api/chats/look' || p === '/api/chats/bring-in')) {
      if (!isLocal) return send(res, 403, { error: 'Chats can only be brought in on this replicant matrix itself.' });
      if (!chatFilesOn(cfg)) return send(res, 403, { error: CHAT_FILES_OFF });
      if (p === '/api/chats/look') {
        const name = String(req.headers['x-file-name'] || '').slice(0, 200);
        let raw = '';
        try { raw = await rawBody(req, MAX_IMPORT_BYTES); } catch { return send(res, 413, { error: 'That file is over 200 MB. Split it, or bring in the conversations.json from inside the export zip.' }); }
        const r = lookAtFile(cfg, raw, decodeURIComponent(name));
        if (!r.ok) { chatImport = null; return send(res, 200, r); }
        chatImport = { token: crypto.randomUUID(), convs: r.convs, at: Date.now() };
        return send(res, 200, { ok: true, token: chatImport.token, chats: r.chats, more: r.more });
      }
      const b = await body(req);
      if (!chatImport || chatImport.token !== b.token || Date.now() - chatImport.at > 30 * 60_000) return send(res, 409, { error: 'Pick the file again (Bob only holds it for half an hour).' });
      const r = bringIn(cfg, chatImport.convs, [].concat(b.picks || []).map(Number).filter(Number.isInteger).slice(0, MAX_CHATS));
      chatImport = null;
      brain.log('chats', `brought in ${r.done.length} chat${r.done.length === 1 ? '' : 's'}${r.skipped.length ? `, ${r.skipped.length} already here` : ''}`);
      return send(res, 200, { ok: true, ...r });
    }

    if ((await filesRoute({ req, res, p, url, isLocal, cfg, brain, body, send, serveFile })) !== false) return;
    // "Documents in the side panel": a document's words, tables and slides (files.js docPeek, off unless turned on),
    // and a PDF as its pages for windows that can draw them. Same rules as /api/file: over the home network only the inn.
    if (req.method === 'GET' && p === '/api/file/doc') {
      const d = describeFile(cfg, url.searchParams.get('path') || '');
      if (!d.ok || (!isLocal && !d.path.startsWith(path.resolve(cfg.innDir) + path.sep))) return send(res, 404, { error: 'not found' });
      const r = docPeek(cfg, d.path);
      return r.ok ? send(res, 200, r) : send(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' && p === '/api/file/pdf') {
      const d = pdfFile(cfg, url.searchParams.get('path') || '');
      if (!d || (!isLocal && !d.path.startsWith(path.resolve(cfg.innDir) + path.sep))) return send(res, 404, { error: 'not found' });
      // Always sent as a PDF (never sniffed as a page), never framed by another site.
      return serveFile(res, path.dirname(d.path), path.basename(d.path), { 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN', 'content-disposition': 'inline' });
    }
    // 1.5.79: the memories that fit a message, for a chat the phone answers with its own brain (Android app note).
    // Empty while "Relevant memories only" is off. Phone access already guards every /api call.
    if (req.method === 'POST' && p === '/api/memory/recall') {
      const b = await body(req);
      if (!recallOn(cfg)) return send(res, 200, { on: false, text: '' });
      const text = String(b.text || '').slice(0, 4000);
      const r = await brain.recall(String(b.session || '').replace(/[^\w-]/g, '').slice(0, 64) || null, text).catch(() => '');
      return send(res, 200, { on: true, text: r, always: brain.memory() });
    }
    // Bob for iPhone (public/phone/, made by android/tools/make-shared.mjs): the phone screen, added to the Home Screen
    // like an app. Its icons, fonts, Mermaid and diagram drawer are desktop Bob's own files, not copies.
    if (req.method === 'GET' && p.startsWith('/phone')) {
      if (p === '/phone') { res.writeHead(301, { location: '/phone/' }); return res.end(); }
      if (p === '/phone/') return serveFile(res, publicDir, 'phone/index.html');
      if (/^\/phone\/shared\/(icons|fonts)\//.test(p)) return serveFile(res, publicDir, decodeURIComponent(p.slice('/phone/shared/'.length)));
      if (p.startsWith('/phone/vendor/') || p === '/phone/diagram-core.js') return serveFile(res, publicDir, decodeURIComponent(p.slice('/phone/'.length)));
    }
    if (req.method === 'GET') return serveFile(res, publicDir, p === '/' ? 'index.html' : decodeURIComponent(p.slice(1)));
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

// Port taken (usually Bob is already running): say so and quit, rather than sit there not listening.
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${cfg.port} is in use. Bob is probably already running: open http://localhost:${cfg.port}` : `Bob couldn't start: ${e.message}`);
  if (process.versions.electron) throw e; // Bob.exe checks the port first and shows its own message
  process.exit(1);
});
server.listen(cfg.port, startedWide ? remote.bindAddress : cfg.host, () => {
  if (remoteOn) console.log(`Phone access is on for: ${[...remoteHosts].join(', ')}`);
  if (remoteOn && !startedWide) applyRemote(); // the Tailscale addresses, right away
  // 1.5.213: Windows adapter descriptions (VirtualBox, Tailscale), then the door again without those
  readNicDescs().then(() => { ownTs.at = 0; if (remoteOn && !startedWide) applyRemote(); }).catch(() => {});
  console.log(`Bob ${VERSION.label} is open for business at http://${cfg.host === '127.0.0.1' ? 'localhost' : cfg.host}:${cfg.port}`);
  console.log(`Inn folder: ${cfg.innDir}`);
  // 1.5.127 Rented brains: a hired machine Bob started and nobody stopped (a crash, a power cut) is found and offered a Stop button.
  setTimeout(() => brain.rentals?.findLeftovers().catch(() => {}), 5000).unref?.();
  brain.log('start', `Bob started on port ${cfg.port}`);
  applyWindowState(cfg); // 1.5.94 tray and icon, for Bob's own window (nothing in a browser)
});
// Browsers may send "localhost" to the IPv6 loopback (::1) first, so listen there too when Bob is local-only.
if (!startedWide && cfg.host === '127.0.0.1') {
  const v6 = http.createServer(server.listeners('request')[0]);
  v6.on('error', () => {}); // no IPv6 on this replicant matrix: fine, 127.0.0.1 still works
  v6.listen(cfg.port, '::1');
}
// 1.5.94: when the door is opened after start-up, Bob listens on this replicant matrix's Tailscale addresses
// (and only those), so it works without a restart. Tailscale can connect later, so it looks again every minute.
const netServers = new Map(); // address -> server
function tailscaleIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && isTailscaleIp(n.address)) out.push(n.address);
  return out;
}
let ownTs = { at: 0, set: new Set() };
function ownTsHosts() { if (Date.now() - ownTs.at > 30000) ownTs = { at: Date.now(), set: new Set([...tailscaleIps(), ...(remoteHome ? doorIps().map((m) => m.address) : [])].map((ip) => `${ip}:${cfg.port}`)) }; return ownTs.set; }
function remoteLive() { return remoteOn && (startedWide || netServers.size > 0); }
function applyRemote() {
  readRemote();
  ownTs.at = 0; // the switch may have changed
  const want = remoteOn && !startedWide ? [...tailscaleIps(), ...(remoteHome ? doorIps().map((m) => m.address) : [])] : [];
  for (const [ip, s] of netServers) if (!want.includes(ip)) { try { s.close(); } catch {} netServers.delete(ip); }
  for (const ip of want) {
    if (netServers.has(ip)) continue;
    const s = http.createServer(server.listeners('request')[0]);
    s.on('error', (e) => { netServers.delete(ip); brain.log('settings', `couldn't listen on ${ip}:${cfg.port} (${e.code || e.message})`); });
    s.listen(cfg.port, ip, () => brain.log('settings', `listening on ${ip}:${cfg.port} for your other replicant matrices`));
    netServers.set(ip, s);
  }
}
setInterval(() => { if (remoteOn && !startedWide) applyRemote(); }, 60_000).unref();
// One bad request or background job must never take Bob down: log it and keep serving.
// Item 203: logged with the real cause, and a job it left on Working is marked failed and its chat told (brain.onUncaught).
process.on('unhandledRejection', (e) => { console.error('Unhandled:', e); try { brain.log('error', String(e && e.stack || e).slice(0, 500)); brain.onUncaught?.(e); } catch {} });
process.on('uncaughtException', (e) => { console.error('Uncaught:', e); try { brain.log('error', String(e && e.stack || e).slice(0, 500)); brain.onUncaught?.(e); } catch {} });


// 1.5.87: the equipped brains for "How much each brain keeps in mind": one row per model file, with the jobs it does.
function selfWorkNow() {
  let brains = [];
  try { brains = gatherBrains(cfg, { own: ownEntries(cfg), catalog: shop.catalog?.models, catalogFile: (id) => catalogFileFor(cfg, id) }); } catch {} // the catalogue Bob shows (with list updates)
  return { ...selfWorkView(cfg, brains), bobNet: brain.lenders?.bobs?.().length || 0 };
}

// 1.5.205 The models in a slot right now (by catalogue id or engine name), so a removed entry in use isn't hidden.
function inUseIds() { return new Set([...Object.values(cfg.models || {}), ...Object.values(sessionBrains(cfg, { picked: true }) || {})].filter((m) => typeof m === 'string' && m)); }

// 1.5.205 For the Brains page's Set up: each brain in use, how many layers its file has (null when the built-in
// engine doesn't run it), and what was set by hand. Reading it changes nothing.
function brainPlaceView() {
  // every brain in a slot, plus any brain with a setting of its own or a calibration result (1.5.207)
  const models = new Set([...Object.values(cfg.models || {}), ...Object.values(sessionBrains(cfg, { picked: true }) || {}), ...Object.keys(cfg.brainPlace || {}), ...calibrated(cfg)].filter((m) => typeof m === 'string' && m));
  const brains = {};
  for (const model of models) {
    const info = cfg.engine === 'llamacpp' ? brain.engine?.placeInfo?.(model) || null : null;
    const cal = calResult(cfg, model);
    brains[model] = { layers: info?.layers || null, set: cfg.brainPlace?.[model] || { mode: 'auto' }, memType: cfg.brainMemType?.[model] || 'standard', memQ3: cfg.engine === 'llamacpp' ? Boolean(brain.engine?.kvQ3?.()) : false, memTiers: cfg.engine === 'llamacpp' ? Boolean(brain.engine?.kvTiers?.()) : false, turboMem: cfg.turbo === true ? memTypeOf(cfg, model, brain.engine?.memCaps?.() || {}) : null, kv32: cfg.engine === 'llamacpp' ? brain.engine?.kvGB?.(model, 32768) ?? null : null, memEngine: cfg.engine === 'llamacpp', pinned: Number.isInteger(cfg.llamacpp?.nCpuMoe?.[model]), heal: cfg.engine === 'llamacpp' ? (() => { try { const g = brain.engine?.resolve?.(model)?.gguf; return g ? adapterSlot(cfg, model, g) : null; } catch { return null; } })() : null, cal: cal ? { when: cal.when, best: cal.best, rows: cal.rows, speed: cal.speed || null, speedRows: cal.speedRows || [] } : null };
  }
  const run = lab.job?.run?.kind === 'calibrate' ? lab.runView(lab.job.run) : null;
  return { engine: cfg.engine || '', brains, job: run, busy: Boolean(lab.job) && !run, engineHere: cfg.engine === 'llamacpp' && lab.tools().server.found };
}

async function brainCtxView() {
  const jobs = new Map();
  const add = (model, label) => { if (!model || typeof model !== 'string') return; if (!jobs.has(model)) jobs.set(model, []); if (!jobs.get(model).includes(label)) jobs.get(model).push(label); };
  for (const [hat, model] of Object.entries(cfg.models || {})) add(model, SLOT_NAMES[hat] || hat);
  for (const [k, model] of Object.entries(sessionBrains(cfg) || {})) add(model, SLOT_NAMES[k] || ({ coding: 'Coding session' })[k] || k);
  const brains = [];
  let anyStretch = false;
  for (const [model, labels] of jobs) {
    const max = await Promise.resolve(brain.engine?.maxCtx?.(model)).catch(() => null) || null;
    const pick = bobsPick(model, labels.includes('Coding') ? 'tinker' : 'bob');
    // Long memory: which brains could be stretched (shown even with it off, so the switch only appears when it helps).
    const could = await Promise.resolve(brain.engine?.stretchMax?.(model, { evenOff: true })).catch(() => null) || null;
    if (could) anyStretch = true;
    const stretch = stretchOn(cfg) ? could : null;
    const choices = choicesFor(max, { stretch });
    // A stretched size that won't fit this machine stays in the menu, greyed out, with what it would need.
    const room = {};
    for (const v of choices.filter((c) => max && c > max)) room[v] = await Promise.resolve(brain.engine?.roomFor?.(model, v)).catch(() => null) || { fits: null };
    brains.push({ model, name: friendlyName(model), jobs: labels, max, choices, room, bobPick: max ? Math.min(pick, max) : Math.min(pick, SAFE_CTX), picked: pickedCtx({ ...cfg, brainCtxOn: true }, model, max, { stretch }), guide: ctxGuide(max, pick, { gaming: labels.includes(SLOT_NAMES.gaming), stretch }) });
  }
  return { on: ctxOn(cfg), stretch: stretchOn(cfg), canStretch: anyStretch && cfg.engine === 'llamacpp', brains };
}

// The 🩺 Health page's facts (health.js): read when the page asks, nothing changed.
async function healthProbes() {
  const st = await Promise.race([brain.status(), new Promise((r) => setTimeout(() => r(null), 4000))]).catch(() => null);
  const g = (await gpuNow().catch(() => null))?.gpu || null;
  let diskFreeGB = NaN;
  try { const s = fs.statfsSync(cfg.agentDir || cfg.innDir); diskFreeGB = Math.round((Number(s.bavail) * Number(s.bsize)) / 1e8) / 10; } catch {}
  const bobs = brain.lenders?.bobs?.() || [];
  const peers = await Promise.all(bobs.map((b) => Promise.race([brain.lenders.hello(b).then((h) => ({ name: b.name || b.address, ok: Boolean(h?.ok) })), new Promise((r) => setTimeout(() => r({ name: b.name || b.address, ok: false }), 2500))]).catch(() => ({ name: b.name || b.address, ok: false }))));
  // 1.5.207 PC check: status() has `loaded` (the brains on the engine) and `ollama` (the engine answered); its
  // `models` is the saved role map, not a list, and the page got a 500.
  const chatBrain = st?.models?.bob || '';
  return { engineOk: st ? st.ollama !== false : false, engineName: brain.engineName, models: Array.isArray(st?.loaded) ? st.loaded : [], chatBrain, chatBrainName: friendlyName(chatBrain), card: g, diskFreeGB, peers, logText: logTail(), ...(brain.loopStats ? { loopWeek: brain.loopStats.week(), loopReleases: brain.loopStats.releases() } : {}) };
}

// A model id by its friendly catalog name (model ids stay in Advanced).
function friendlyName(id) {
  if (!id) return '';
  const entry = shop.catalog.models.find((m) => m.id === id || (m.ollama && (m.ollama === id || m.ollama === id + ':latest' || m.ollama + ':latest' === id)));
  return entry?.name || id;
}

// Processor load since the last reading (Now running asks every few seconds while it is open).
let cpuSnap = null, gpuReads = 0;
let appCpu = null; // 1.5.42: Bob's own app share of the processor, from Node's own counter (no extra program)
function cpuNow() {
  const cpus = os.cpus();
  const { snap, pct } = cpuLoad(cpuSnap, cpus);
  cpuSnap = snap;
  const now = { t: performance.now(), u: process.cpuUsage() };
  let appPct = null;
  if (appCpu) { const ms = now.t - appCpu.t, used = (now.u.user - appCpu.u.user + now.u.system - appCpu.u.system) / 1000; if (ms > 0) appPct = Math.min(100, Math.round((used / (ms * cpus.length)) * 1000) / 10); }
  appCpu = now;
  return { loadPct: pct, appPct };
}

// Graphics card memory for the Now running panel (NVIDIA only; nvidia-smi ships with the driver).
let gpuCache = { at: 0, val: null };
async function gpuNow() {
  if (Date.now() - gpuCache.at < 3000) return gpuCache.val;
  const { execFile } = await import('node:child_process');
  const t0 = performance.now();
  const gpu = await new Promise((resolve) => execFile('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits'], { timeout: 4000, windowsHide: true }, (err, out) => {
    if (err) return resolve(null);
    const [name, used, total, load] = String(out).split('\n')[0].split(',').map((x) => x.trim());
    // 1.5.30: how busy the card is, from the same nvidia-smi call (no extra program).
    resolve(name ? { name, usedGB: Math.round(Number(used) / 102.4) / 10, totalGB: Math.round(Number(total) / 102.4) / 10, loadPct: Number.isFinite(Number(load)) && load !== '' ? Number(load) : null } : null);
  }));
  gpuCache = { at: Date.now(), val: { gpu }, ms: Math.round((performance.now() - t0) * 10) / 10 }; // nvidia-smi's own run time
  return gpuCache.val;
}
