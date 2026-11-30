// Nov 30 2026: a rented brain on the Android app itself (PhoneRent.kt), for when no Bob on your network is reachable.
// Off until switched on; its own locked key per service that never goes back to the page; fixed addresses; a month
// limit that starts at 0 and blocks everything; the same events as the phone brain, so the page's tool rounds work;
// Gemini's tool-call signatures kept. The Kotlin can't run here, so these read the source (fakes only, no network).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(app, p), 'utf8').replace(/\r\n/g, '\n');
const kt = read('android/app/src/main/java/ca/mousewurx/bob/PhoneRent.kt');
const bridge = read('android/app/src/main/java/ca/mousewurx/bob/Bridge.kt');
const js = read('android/app/src/main/assets/www/phone.js');
const html = read('android/app/src/main/assets/www/index.html');
const help = read('android/app/src/main/assets/www/help.js');

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };

// ---- off by default ----
check('the phone setting starts off', /const RENT_DEFAULTS = \{ on: false, service: 'gemini', model: 'gemini-4-neon'/.test(js));
check('it only answers when switched on, with a key saved and a month limit above 0', /const rentOn = \(\) => \{ const r = rentSet\(\); return r\.on === true && Boolean\(rentStatus\.keys\?\.\[r\.service\]\) && rentStatus\.cap > 0; \}/.test(js));
check('the switch on the page is unticked in the HTML', /<input type="checkbox" id="rent-on">/.test(html));

// ---- keys ----
check('keys are locked with SecretBox', /SecretBox\.seal\(value\.trim\(\)\)/.test(kt) && /SecretBox\.open\(prefs\.getString\("key:\$id", null\)\)/.test(kt));
check('status tells only whether a key is saved, never the key', /keys\.put\(s\.id, key\(s\.id\) != null\)/.test(kt) && !/put\("key", /.test(kt));
check('the bridge has no op that reads a key back', !/rent\.(get|read)Key/.test(bridge) && /"rent\.key" -> answer\(id, rent\.saveKey\(/.test(bridge));
check('the page clears the key box before it sends it', /const key = box\.value\.trim\(\); box\.value = '';/.test(js));
check('the key box is a password field', /id="rent-key" type="password"/.test(html));
check('a key in an error message is blanked', (kt.match(/replace\(k[!]*[,]? *"•••"\)|replace\(k!!, "•••"\)|replace\(it, "•••"\)/g) || []).length >= 2);

// ---- addresses fixed in Kotlin ----
check('Google Gemini goes to Google\'s own OpenAI-style address', /Service\("gemini", "Google Gemini", "https:\/\/generativelanguage\.googleapis\.com\/v1beta\/openai", mapOf\("gemini-4-neon" to \(3\.0 to 15\.0\)\)\)/.test(kt));
check('the page can\'t give an address: rent.chat takes a service id only', !/baseUrl|address/.test(js.slice(js.indexOf('const brainCall'), js.indexOf('const brainCall') + 400)) && /val s = service\(o\.optString\("service"\)\)/.test(kt));
check('every address is https', [...kt.matchAll(/Service\("[\w-]+", "[^"]+", "([^"]+)"/g)].every((m) => m[1].startsWith('https://')));

// ---- money ----
check('the month limit starts at 0 and 0 blocks every request', /prefs\.getFloat\("cap", 0f\)/.test(kt) && /cap\(\) <= 0\.0 -> "set the month limit/.test(kt));
check('a month at its limit stops it', /spent\(\) >= cap\(\) -> "the rented brain reached this month's limit/.test(kt));
check('spending resets each month', /if \(prefs\.getString\("month", ""\) == month\(\)\)/.test(kt));
check('the service\'s own cost wins, else words times the price', /val spentNow = usd \?: cost\(/.test(kt) && /\(p\.first \* inTok \+ p\.second \* outTok\) \/ 1e6/.test(kt));
check('each answer shows about what it cost', /toast\(`🏗 About \$\{usd\(m\.usd\)\}/.test(js));

// ---- the same rounds as the phone brain ----
check('the rented brain sends its events as the phone brain\'s', /r\.listener = \{ send\(JSONObject\(it\)\.put\("event", "brain"\)\) \}/.test(bridge));
check('done carries content and tool calls like the phone brain', /mapOf\("type" to "done", "content" to content\.toString\(\), "calls" to out/.test(kt));
check('tool rounds go back to whichever brain started them', /brainCall\(\{ \.\.\.a, after: loop\.after \}\)/.test(js));
check('Stop stops it too, and closes the stream', /phone\('rent\.stop'\)/.test(js) && /fun stop\(\) \{ stopAsked = true; job\?\.cancel\(\); runCatching \{ conn\?\.disconnect\(\) \} \}/.test(kt));
check('Gemini\'s tool-call signatures are kept and sent back', /tc\.optJSONObject\("extra_content"\)/.test(kt) && /x\.put\("extra_content", it\)/.test(kt) && /putSignatures\(ChatShape\.toModel\(msgs\), after\)/.test(kt));
check('a home Bob still answers first when he\'s reachable (it stands in for the phone brain only)', /phoneOn: settings\.phoneOn \|\| rentOn\(\), phoneReady: phoneReady\(\) \|\| rentOn\(\)/.test(js));

// ---- help ----
check('help explains it, with the Neon model name', /id: 'phone-rent'/.test(help) && /gemini-4-neon/.test(help) && /Unproven in our lab, as we have yet to test/.test(help));
check('glossary and FAQ', /<dt>Rented brain<\/dt>/.test(help) && /Can I use Gemini 4 Neon on my phone without my PC\?/.test(help));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
