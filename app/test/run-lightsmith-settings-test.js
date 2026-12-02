// Lightsmith settings catalog (light/ui/settings-catalog.json): every setting in today's Bob, mapped into Lightsmith's
// twelve sections plus Advanced. This checks the file's shape and copy rules, and that nothing was dropped: every
// switch on Bob's Settings page (worked out from public/ and the files it draws its switches from) and every saved
// setting key (src/config.js SETTING_KEYS) has a place. It reads repository files only, never the computer it runs on.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`); } };

const SECTIONS = ['general', 'appearance', 'personalization', 'chat', 'models', 'performance', 'agent', 'tools', 'voice', 'connectors', 'devices', 'data', 'advanced'];
const TYPES = ['switch', 'select', 'text', 'number', 'path', 'secret', 'action'];

// 1. Valid JSON with the expected top level.
let doc = null;
try { doc = JSON.parse(read('light/ui/settings-catalog.json')); } catch (e) { check('the catalog is valid JSON', false, e.message); }
if (doc) check('the catalog is valid JSON', true);
const list = Array.isArray(doc?.settings) ? doc.settings : [];
check('the catalog has a settings list', list.length > 0);
check('the section list is the twelve sections then Advanced', JSON.stringify(doc?.sections) === JSON.stringify(SECTIONS));

// 2. Shape of every entry.
const dupes = list.map((s) => s.key).filter((k, i, a) => a.indexOf(k) !== i);
check('every key is unique', !dupes.length, dupes.join(', '));
const badShape = list.filter((s) => typeof s.key !== 'string' || !s.key || !SECTIONS.includes(s.section) || typeof s.advanced !== 'boolean'
  || !TYPES.includes(s.type) || typeof s.label !== 'string' || typeof s.description !== 'string' || typeof s.was !== 'string' || !s.was || !('default' in s));
check('every entry has key, a valid section, advanced, type, label, description, default and was', !badShape.length, badShape.map((s) => s.key).join(', '));
const noOptions = list.filter((s) => s.type === 'select' && !(Array.isArray(s.options) && s.options.length) && !s.optionsFrom);
check('every select lists its options or where they come from', !noOptions.length, noOptions.map((s) => s.key).join(', '));
const merges = doc?.merges || {};
const badMerge = list.filter((s) => s.merge && !merges[s.merge]);
check('every merge id is described in merges', !badMerge.length, badMerge.map((s) => `${s.key} -> ${s.merge}`).join(', '));
const lonely = Object.keys(merges).filter((m) => list.filter((s) => s.merge === m).length < 2);
check('every merge joins two or more old settings', !lonely.length, lonely.join(', '));

// 3. Copy rules.
const words = (t) => t.trim().split(/\s+/).filter(Boolean).length;
const longOnes = list.filter((s) => words(s.description) >= 20);
check('every description is under 20 words', !longOnes.length, longOnes.map((s) => `${s.key} (${words(s.description)})`).join(', '));
const noStop = list.filter((s) => !s.description.trim().endsWith('.'));
check('every description ends with a period', !noStop.length, noStop.map((s) => s.key).join(', '));
const EMOJI = /[\u{1F000}-\u{1FAFF}]|[☀-➿]/u;
const emoji = (t) => [...t].some((c) => EMOJI.test(c) && c !== '✓' && c !== '⚠');
const withEmoji = list.filter((s) => emoji(s.label) || emoji(s.description));
check('no emoji in labels or descriptions', !withEmoji.length, withEmoji.map((s) => s.key).join(', '));
// "I " as a word (not the end of API or GUI), "my ", and the old in-jokes.
const BANNED = [[/(^|[^A-Za-z])I\s/, 'I '], [/(^|[^A-Za-z])my\s/i, 'my '], [/replicant/i, 'replicant'], [/brain/i, 'brain']];
const banned = list.flatMap((s) => BANNED.filter(([rx]) => rx.test(s.label) || rx.test(s.description)).map(([, w]) => `${s.key} ("${w}")`));
check('no "I ", "my ", "replicant" or "brain" in labels or descriptions', !banned.length, banned.join(', '));
const badLabel = list.filter((s) => !s.label || /[.!?:;,]$/.test(s.label) || /^[a-z]/.test(s.label));
check('labels start with a capital or digit and have no end punctuation', !badLabel.length, badLabel.map((s) => s.key).join(', '));
// Option labels: selects whose options are stored values carry display labels, one per option, under the same rules.
// Options that already read as words (a capital first letter, like Automatic or Single model) need none.
const isDisplay = (o) => typeof o === 'string' && /^[A-Z]/.test(o);
const needLabels = list.filter((s) => s.type === 'select' && Array.isArray(s.options) && !s.options.every(isDisplay));
const noLabels = needLabels.filter((s) => !Array.isArray(s.optionLabels));
check('every select with stored-value options has optionLabels', !noLabels.length, noLabels.map((s) => s.key).join(', '));
const badLen = list.filter((s) => Array.isArray(s.optionLabels) && s.optionLabels.length !== (s.options || []).length);
check('optionLabels has one label per option', !badLen.length, badLen.map((s) => s.key).join(', '));
const optProblems = list.flatMap((s) => (s.optionLabels || []).filter((l) => typeof l !== 'string' || !l || /[.!?:;,]$/.test(l) || /^[a-z]/.test(l) || emoji(l)
  || BANNED.some(([rx]) => rx.test(l)) || /\bBob\b/.test(l)).map((l) => `${s.key}: "${l}"`));
check('option labels follow the copy rules', !optProblems.length, optProblems.join(', '));
const bobAsPerson = list.filter((s) => /\bBob\b/.test(s.label) || /\bBob\b/.test(s.description));
check('labels and descriptions never name Bob', !bobAsPerson.length, bobAsPerson.map((s) => s.key).join(', '));

// 4. Every switch on Bob's Settings page, worked out from the page source.
const pub = fs.readdirSync(path.join(root, 'public')).filter((f) => f.endsWith('.js')).sort();
const pageSrc = Object.fromEntries(pub.map((f) => [f, read(`public/${f}`)]));
const all = (rx, text) => [...text.matchAll(rx)].map((m) => m[1]);
const companies = all(/id: '([a-z]+)'/g, pageSrc['agent-companies.js'] || '');
const RENAMED = { autoCheck: 'updates.autoCheck', engineAuto: 'engineUpdates.auto', qwenPresetsOn: 'qwenPresets.on', selfWork: 'selfWork.enabled', workshop: 'workshop.enabled', resumeOnStart: 'downloads.resumeOnStart' };
const pageSwitches = new Map(); // stored key -> where it was found
const add = (key, from) => { if (!pageSwitches.has(key)) pageSwitches.set(key, from); };
for (const [f, text] of Object.entries(pageSrc)) {
  for (const k of all(/sswitch\('([A-Za-z0-9_.-]+)'/g, text)) {
    if (k === 'jh') continue; // the Jobs panel's wrapper, read below
    if (k === 'chatHead-') { for (const c of companies) add(`chatHeads.${c}`, f); continue; }
    add(RENAMED[k] || k, f);
  }
}
const pages = pageSrc['cellar-pages.js'] || '';
const jobs = pages.slice(pages.indexOf('const jobsHtml'), pages.indexOf('const dailyHtml'));
for (const k of all(/\$\{sw\('([A-Za-z]+)'/g, jobs)) add(`jobHelps.${k}`, 'cellar-pages.js (Jobs)');
// Plain checkboxes saved through data-set (ComfyUI, context per brain).
for (const [f, text] of Object.entries(pageSrc)) for (const k of all(/type="checkbox" data-set="([A-Za-z]+)"/g, text)) add(RENAMED[k] || k, f);
// Chat extras, Quiet hours and Health (harness.js): the LABELS table.
const harness = pageSrc['harness.js'] || '';
const labels = harness.slice(harness.indexOf('export const LABELS'), harness.indexOf('};', harness.indexOf('export const LABELS')));
const HARNESS_ON = { fadeChat: 'fadeChat.on', quietHours: 'quietHours.on', globalAsk: 'globalAsk.on' };
for (const k of all(/^\s+([A-Za-z]+): \[/gm, labels)) add(HARNESS_ON[k] || k, 'harness.js');
// Discord, Discord moderation, Telegram and Brains for other apps: each file's own sw() keys.
for (const k of all(/\bsw\('([A-Za-z]+)'/g, pageSrc['discord.js'] || '')) add(`discord.${k}`, 'discord.js');
for (const k of all(/\bmsw\('([A-Za-z]+)'/g, pageSrc['discord.js'] || '')) add(`discord.mod.${k}`, 'discord.js');
for (const k of all(/\bsw\('([A-Za-z]+)'/g, pageSrc['telegram.js'] || '')) add(`telegram.${k}`, 'telegram.js');
for (const k of all(/\bsw\('([A-Za-z]+)'/g, pageSrc['apps-door.js'] || '')) add(`appsDoor.${k}`, 'apps-door.js');
// Hands (one switch per Hand, one per hard limit) and More tools: their lists live in src, the page draws them.
const hands = read('src/hands-settings.js');
const handsBlock = hands.slice(hands.indexOf('export const HANDS'), hands.indexOf('export const LIMITS'));
for (const k of all(/^ {2}([a-zA-Z]+): \{/gm, handsBlock)) add(`hands.${k}.on`, 'src/hands-settings.js HANDS');
const limitsBlock = hands.slice(hands.indexOf('export const LIMITS'), hands.indexOf('};', hands.indexOf('export const LIMITS')));
for (const k of all(/^ {2}([a-zA-Z]+): \{/gm, limitsBlock)) add(`hands.limits.${k}`, 'src/hands-settings.js LIMITS');
for (const k of all(/\{ key: '([a-zA-Z]+)', label:/g, read('src/more-tools.js'))) add(`moreTools.${k}`, 'src/more-tools.js');
for (const k of all(/^export const ORDER = \[([^\]]+)\]/gm, read('src/web-search.js')).flatMap((x) => all(/'([a-z]+)'/g, x))) add(`searchBackup.use.${k}`, 'search-backup.js');
// One-off switches with their own data attribute: the attribute must still be on the page, and its setting in the catalog.
const SINGLE = {
  'hands.js': { 'data-hmaster': 'hands.enabled', 'data-htoday': 'hands.today', 'data-hfree': 'hands.free', 'data-heyes': 'hands.eyesCheck', 'data-hstrict': 'hands.strictOffline', 'data-hschedtask': 'scheduleTask' },
  'presets.js': { 'data-presets-on': 'chatPresets' },
  'checkins.js': { 'data-ci-on': 'checkins.enabled' },
  'trace-log.js': { 'data-tl-on': 'traceLog.on', 'data-tl-details': 'traceLog.details' },
  'private-web.js': { 'data-pw-on': 'privateWeb.on', 'data-pw-other': 'privateWeb.otherSources', 'data-pw-human': 'privateWeb.humanCheck' },
  'lock-settings.js': { 'data-lock-on': 'lock.enabled', 'data-lock-enc': 'lock.encrypt', 'data-reset-way="email"': 'lock.reset.email', 'data-reset-way="discord"': 'lock.reset.discord' },
  'secrets.js': { 'data-sec-on': 'lockSecrets' },
  'backup-panel.js': { 'data-bkauto': 'backup.auto' },
  'quarantine.js': { 'data-qon': 'quarantine.on' },
  'phone-access.js': { 'data-phone-on': 'remote.enabled', 'data-phone-home': 'remote.homeNet' },
  'net-log.js': { 'data-ni="on"': 'noInternet.on', 'data-ni="home"': 'noInternet.home', 'data-ni="bobNet"': 'noInternet.bobNet' },
  'coding-agents.js': { 'data-ag-on': 'codingAgents.on', 'data-ag-hand': 'codingAgents.handOff', 'data-ag-claude': 'codingAgents.claudeStatus' },
  'claude-door.js': { 'data-cd-on': 'claudeDoor.on' },
  'cellar-home.js': { 'data-hk="enabled"': 'housekeeping.enabled', 'data-hk="wakeBrain"': 'housekeeping.wakeBrain' },
  'cellar-voice.js': { "prox('ear'": 'bob-wake', "prox('speak'": 'bob-speak' },
  'share-brains.js': { 'data-share-lend ': 'share.lend', 'data-share-take ': 'share.takeJobs', 'data-share-pass ': 'share.passAlong', 'data-share-lendchecks ': 'share.lendChecks', 'data-share-cards ': 'share.cardsEverywhere', 'data-share-askchecks ': 'share.borrow.checks', 'data-share-homenet ': 'share.homeNet', 'data-share-scut ': 'share.scut', 'data-share-scutseal ': 'share.scutSeal', 'data-share-linkdebug ': 'share.linkDebug', 'data-share-card ': 'share.lendCard', 'data-share-freesown ': 'share.lendFreesOwn', 'data-share-send ': 'share.borrow.jobs', 'data-share-borrow ': 'share.borrow.on' }
};
const gone = [];
for (const [f, map] of Object.entries(SINGLE)) for (const [attr, key] of Object.entries(map)) { if ((pageSrc[f] || '').includes(attr)) add(key, f); else gone.push(`${f} ${attr}`); }
check('every one-off switch this test knows is still on the page', !gone.length, gone.join(', '));
const keys = new Set(list.map((s) => s.key));
// A switch that only Bob has (its Bob Light window switches) sits in the internal list, with why.
const internalKeys = new Set((doc?.internal || []).map((x) => x.key));
const missing = [...pageSwitches.keys()].filter((k) => !keys.has(k) && !internalKeys.has(k));
check(`every switch on Bob's Settings page is in the catalog (${pageSwitches.size} switches)`, !missing.length, missing.map((k) => `${k} (${pageSwitches.get(k)})`).join(', '));
check('the page has at least 94 switches', pageSwitches.size >= 94, String(pageSwitches.size));

// 5. Every saved setting key (src/config.js SETTING_KEYS) has a place: an entry, a group of entries, a plugin or internal.
const cfgSrc = read('src/config.js');
const keyList = (src, name) => (new RegExp(`export const ${name} = \\[([^\\]]+)\\]`).exec(src) || [, ''])[1];
const settingsList = keyList(cfgSrc, 'SETTING_KEYS');
const settingKeys = all(/'([^']+)'/g, settingsList);
// ...SPREADS inside it (HARNESS_KEYS) come from their own src file.
const srcFiles = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).sort();
for (const name of all(/\.\.\.([A-Z_]+)/g, settingsList)) {
  const f = srcFiles.find((x) => keyList(read(`src/${x}`), name));
  settingKeys.push(...all(/'([^']+)'/g, f ? keyList(read(`src/${f}`), name) : ''));
  if (!f) check(`SETTING_KEYS spreads ${name}, found in src`, false);
}
const pluginKeys = new Set((doc?.plugins || []).flatMap((p) => p.keys || []));
const internal = new Set((doc?.internal || []).map((x) => x.key));
const placed = (k) => keys.has(k) || [...keys].some((x) => x.startsWith(`${k}.`)) || pluginKeys.has(k) || internal.has(k);
const unplaced = settingKeys.filter((k) => !placed(k));
check(`every saved setting key has a place (${settingKeys.length} keys)`, settingKeys.length > 100 && !unplaced.length, unplaced.join(', '));
const exampleKeys = Object.keys(JSON.parse(read('config.example.json')));
const exampleMissing = exampleKeys.filter((k) => !placed(k) && !['cloud'].includes(k) ? !keys.has(k) && ![...keys].some((x) => x.startsWith(`${k}.`)) : false);
check('every config.example.json key has a place (cloud is under Cloud model API keys)', !exampleMissing.length && keys.has('cloudHelpers'), exampleMissing.join(', '));

// 6. The owner's mapping.
const get = (k) => list.find((s) => s.key === k) || {};
check('plugins are not settings: Adventure, Games, Journey and Star Citizen co-pilot are listed as plugins',
  ['adventure', 'games', 'journey', 'star-citizen-copilot'].every((id) => (doc?.plugins || []).some((p) => p.id === id)) && !keys.has('adventure') && !keys.has('games'));
const ADVANCED = ['toolHelp', 'toolSets', 'toolLearning', 'allTools', 'copyGuess', 'turboEveryday', 'preloadNext', 'readyWhileTyping', 'lockBrainMemory', 'hotExperts'];
const notHidden = ADVANCED.filter((k) => get(k).advanced !== true);
check('the ten engine and tool tricks sit behind Advanced', !notHidden.length, notHidden.join(', '));
const fast = list.filter((s) => s.merge === 'fast-mode');
check('Turbo and its five tricks merge into Fast mode under Performance', get('turbo').label === 'Fast mode' && get('turbo').advanced === false
  && ['turboExperts', 'turboStandins', 'turboDriveStandins', 'turboKeepGuesses', 'turboSink'].every((k) => get(k).merge === 'fast-mode' && get(k).advanced === true && get(k).section === 'performance') && fast.length >= 6);
check('One brain and Auto session merge into Model routing', ['oneBrain', 'autoSession'].every((k) => get(k).merge === 'model-routing' && get(k).section === 'models'));
check('the six memory switches merge into Memory', ['quickNotes', 'smartNotes', 'memoryExpiry', 'memoryRecall', 'memoryWhere', 'memorySources'].every((k) => get(k).merge === 'memory'));
check('the five document switches merge into Documents', ['docTools', 'docMeaning', 'docPlaces', 'docFresh', 'docView'].every((k) => get(k).merge === 'documents') && get('docMeaning').options?.join() === 'keyword,semantic');
check('the four update switches merge into Updates', list.filter((s) => s.merge === 'updates').length === 4 && merges.updates?.options?.join() === 'Automatic,Notify only,Off');
check('Talk with Bob, Talk over Bob and Stop and wait words merge into Conversation mode', ['talkWithBob', 'talkOver', 'stopWords'].every((k) => get(k).merge === 'conversation-mode') && get('talkOver').facet === 'interruptions');
check('Everyday tools are off by default', ['todayCard', 'focusTimer', 'receipts', 'weeklyDigest'].every((k) => get(k).default === false && get(k).section === 'tools' && get(k).merge === 'everyday-tools'));
check('Show reasoning (was Thinking bubble) is in Chat and on by default', get('thinkBubble').label === 'Show reasoning' && get('thinkBubble').default === true && get('thinkBubble').section === 'chat');
check('Plain status messages is in Personalization', get('statusJokes').label === 'Plain status messages' && get('statusJokes').section === 'personalization' && get('statusJokes').invert === true);
check('renames: uncensored models, Tools and permissions, Lamplight engine, Sampling parameters',
  get('naughtyList').label === 'Show uncensored models' && get('hands.enabled').label === 'Tools and permissions' && get('engine').label === 'Lamplight engine' && get('qwenPresets.on').label === 'Sampling parameters');

// Reported, not checked: how many switches show without opening Advanced, against the target.
const visible = list.filter((s) => s.type === 'switch' && !s.advanced).length;
console.log(`\nVisible switches: ${visible} (target ${doc?.visibleTarget ?? 'not set'}${doc?.visibleTarget ? `, ${visible > doc.visibleTarget ? `${visible - doc.visibleTarget} over` : 'within'}` : ''})`);
console.log(`Settings per section: ${SECTIONS.map((s) => `${s} ${list.filter((x) => x.section === s).length}`).join(', ')}`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
