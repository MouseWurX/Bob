// The coding copy (tinker hat) has the whole workbench: list, map, read, search, edit and write files, the web, and
// run_command / run_recipe (shown only while the Run Hand is on, each run asked for). PR 489's "grant full workspace
// file tools to specialist coding hats" added only a test that was never run; the tools were already there. Dec 13
// 2026: this checks the real list in src/brain-hats.js, so a tool dropped from it fails here.
import fs from 'node:fs';
import { HATS } from '../src/persona.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const src = fs.readFileSync(new URL('../src/brain-hats.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const line = (hat) => (src.match(new RegExp(`^\\s*${hat}: \\[([^\\]]*)\\]`, 'm')) || [])[1] || '';
const tools = (hat) => [...line(hat).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

check('the coding hat exists', Boolean(HATS.tinker?.prompt));
const t = tools('tinker');
const need = ['list_folder', 'code_map', 'read_file', 'search_files', 'edit_file', 'write_file', 'run_command'];
check('the coding copy has every workbench tool', need.every((n) => t.includes(n)), `has ${t.join(', ')}`);
check('the review copy can read and search but never edit or run', ['read_file', 'search_files'].every((n) => tools('reviewer').includes(n)) && !['edit_file', 'write_file', 'run_command'].some((n) => tools('reviewer').includes(n)));
check('the coding copy gets the workbench rules', /TINKER_WORKFLOW_RULES/.test(src) && /git grep exiting with code 1/.test(src));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
