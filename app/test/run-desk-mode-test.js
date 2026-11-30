// 🖥 Desktop layout in desktop mode (Bob for Android, off to start with): Samsung DeX, desk mode or another display
// turn the phone page into a PC-like shape, and Bob's hands follow the app in front onto that screen. No phone here:
// the page's rules with fakes, and the Kotlin read as text (it's compiled against Android on a PC by hand).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const www = path.join(root, 'android/app/src/main/assets/www');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${extra ? `: ${extra}` : ''}`); } };
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

await import(pathToFileURL(path.join(www, 'shared.js')));
await import(pathToFileURL(path.join(www, 'logic.js')));
await import(pathToFileURL(path.join(www, 'help.js')));
const L = globalThis.BobLogic, H = globalThis.BobHelp;

// ---- Enter sends only in the desktop layout
const key = (o) => ({ key: 'Enter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, ...o });
check('desktop layout: Enter sends', L.deskEnterSends(key({}), true));
check('desktop layout: Shift+Enter is a new line', !L.deskEnterSends(key({ shiftKey: true }), true));
check('desktop layout: Ctrl/Alt/Meta+Enter and a word still being made (IME) don\'t send', !L.deskEnterSends(key({ ctrlKey: true }), true) && !L.deskEnterSends(key({ altKey: true }), true) && !L.deskEnterSends(key({ metaKey: true }), true) && !L.deskEnterSends(key({ isComposing: true }), true));
check('phone screen: Enter stays a new line', !L.deskEnterSends(key({}), false));
check('other keys never send', !L.deskEnterSends(key({ key: 'a' }), true) && !L.deskEnterSends(null, true));
check('games, Adventure, Hands-free and the lock still take the whole window', ['journey', 'adventure', 'games', 'handsfree', 'lock-screen'].every(L.deskFull) && !L.deskFull('settings') && !L.deskFull('menu'));

// ---- The page: off by default, wired to Android's signal
const js = read('android/app/src/main/assets/www/phone.js');
check('opt-in: Desktop layout starts off', /const DEFAULTS = \{[^\n]*deskLayout: false/.test(js));
check('only with the switch on AND Android saying desktop mode', /const on = settings\.deskLayout === true && display\.desktop === true;/.test(js));
check('asks Android at start and hears when the screen changes', /phone\('display\.state'\)/.test(js) && /m\.event === 'display'/.test(js));
check('names on hover only in the desktop layout', /addEventListener\('mouseover'[\s\S]{0,200}classList\.contains\('desk'\)\) return;/.test(js));
const css = read('android/app/src/main/assets/www/phone.css');
check('panels open beside the chat (the chat moves over), not on top of it', /html\.desk\.side body \{ padding-right: var\(--side\); \}/.test(css) && /html\.desk \.panel:not\(#journey\)/.test(css));
check('the chat and message box keep a readable width', /html\.desk #chat \{ padding-inline: max\(12px, calc\(\(100% - 900px\) \/ 2\)\); \}/.test(css));
check('the iPhone and web screens get the same files', ['phone.js', 'phone.css', 'logic.js', 'help.js'].every((f) => read(`public/phone/${f}`) === read(`android/app/src/main/assets/www/${f}`)));
check('the web bridge answers display.state (a phone browser is never in desktop mode)', /'display\.state': \(\) => \(\{ desktop: false/.test(read('public/phone/web-bridge.js')));
check('the iPhone app answers display.state', /case "display\.state":/.test(read('ios/Bob/Bridge.swift')));

// ---- Android: how it tells
const dm = read('android/app/src/main/java/ca/mousewurx/bob/DeskMode.kt');
check('Samsung DeX by its own field, read by reflection (other phones don\'t have it)', /getField\("semDesktopModeEnabled"\)/.test(dm) && /getField\("SEM_DESKTOP_MODE_ENABLED"\)/.test(dm) && /runCatching/.test(dm));
check('Android\'s desk mode and another display count too', /UI_MODE_TYPE_DESK/.test(dm) && /Display\.DEFAULT_DISPLAY/.test(dm));
check('not Samsung only: a free-floating window, and a wide window with a mouse or keyboard, count too', /isInMultiWindowMode/.test(dm) && /maximumWindowMetrics/.test(dm) && /val fallback = \(mouse \|\| keyboard\) && wide/.test(dm) && /const val WIDE_DP = 840/.test(dm));
check('plugging in a mouse or keyboard doesn\'t restart Bob', /configChanges="[^"]*keyboard\|[^"]*navigation/.test(read('android/app/src/main/AndroidManifest.xml')));
check('the words the page shows', /dex -> "Samsung DeX"/.test(dm) && /other -> "another screen"/.test(dm));
const main = read('android/app/src/main/java/ca/mousewurx/bob/MainActivity.kt');
check('a resize or DeX switch tells the page, without restarting Bob', /override fun onConfigurationChanged/.test(main) && /bridge\.onDisplay\(\)/.test(main) && /configChanges="[^"]*screenSize[^"]*uiMode/.test(read('android/app/src/main/AndroidManifest.xml')));
check('the bridge answers display.state', /"display\.state" -> answer\(id, DeskMode\.read\(activity\)\)/.test(read('android/app/src/main/java/ca/mousewurx/bob/Bridge.kt')));

// ---- Bob's hands on the big screen
const hs = read('android/app/src/main/java/ca/mousewurx/bob/HandsService.kt');
check('hands: the app in front is looked for on every display', /windowsOnAllDisplays/.test(hs) && /frontWindow\(\)\?\.root \?: rootInActiveWindow/.test(hs));
check('hands: bar and OK card drawn on that display, and taken off the same one', /createDisplayContext\(d\)\.createWindowContext\(WindowManager\.LayoutParams\.TYPE_ACCESSIBILITY_OVERLAY/.test(hs) && /barWm\?\.removeView/.test(hs) && /cardWm\?\.removeView/.test(hs));
check('hands: taps and swipes go to that display, sized to it', /setDisplayId\(frontDisplay\(\)\)/.test(hs) && /val r = displaySize\(frontDisplay\(\)\)/.test(hs));
check('hands: a bare tap checks the windows on that display', /windowsOnAllDisplays\.get\(frontDisplay\(\)\)/.test(hs));

// ---- Help
const sec = (id) => H.sections.find((s) => s.id === id)?.html || '';
check('help: not only Samsung (Android\'s own, Motorola, a free window, mouse and keyboard)', /It isn't only for Samsung/.test(sec('desk-layout')) && /Motorola Ready For/.test(sec('desk-layout')) && /840 dp/.test(sec('desk-layout')));
check('help: Desktop layout (DeX, Enter sends, side panels, not the PC version, unproven)', /Samsung DeX/.test(sec('desk-layout')) && /Shift\+Enter/.test(sec('desk-layout')) && /beside the chat/.test(sec('desk-layout')) && /needs the Bob on your other replicant matrix/.test(sec('desk-layout')) && /Not yet proven/.test(sec('desk-layout')));
check('glossary: Desktop mode', sec('glossary').includes('<dt>Desktop mode</dt>'));
check('FAQ: DeX looks stretched, and Enter', /In DeX Bob looks like a stretched phone app/.test(sec('faq')) && /Enter makes a new line/.test(sec('faq')));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
