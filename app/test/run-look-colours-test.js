// /api/look (src/look-colours.js): quick view gets the very colours the page's theme uses.
import { lookFor } from '../src/look-colours.js';
import { resolve, fullColors } from '../public/themes.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { if (ok) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name} ${extra}`); } };

const night = lookFor({ theme: 'nightside' });
check('the colours are the page\'s own', night.colors.bg === fullColors(resolve({ theme: 'nightside' })).bg && night.colors.accent === fullColors(resolve({ theme: 'nightside' })).accent);
check('every colour is a plain #rrggbb (no rgba or transparent)', Object.values(night.colors).every((v) => /^#[0-9a-f]{6}$/i.test(v)));
check('the usual colours are all there', ['bg', 'panel', 'card', 'you', 'line', 'text', 'muted', 'accent', 'onAccent', 'good', 'warn', 'bad'].every((k) => k in night.colors));
check('no style gives the default theme, system font, 8 px corners, movement on', (() => { const d = lookFor(); return d.theme === resolve({}).id && d.font === 'system' && d.radius === 8 && d.still === false; })());
check('Drydock brings its own font and square corners', (() => { const d = lookFor({ theme: 'drydock' }); return d.font === 'plex' && d.radius === 0; })());
check('Animations off is passed on', lookFor({ motion: 'off' }).still === true);
check('an unknown theme falls back to the default', lookFor({ theme: 'nope' }).theme === resolve({}).id);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
