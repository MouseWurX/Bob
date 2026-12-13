// Milestone 9: VS 2022 CMake\bin and MSBuild\Current\Bin are found on disk and prepended to PATH, once.
import fs from 'node:fs';
import { safeEnv, vsPaths, withVsPaths } from '../src/hands-run.js';

let pass = 0, fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); ok ? pass++ : fail++; };

const dirs = vsPaths();
check('vsPaths returns an array', Array.isArray(dirs));
check('every vsPaths directory exists on disk', dirs.every((d) => fs.existsSync(d) && fs.statSync(d).isDirectory()));
check('every vsPaths directory is a CMake\\bin or MSBuild\\Current\\Bin', dirs.every((d) => /CMake[\\/]bin$|MSBuild[\\/]Current[\\/]Bin$/i.test(d)));

// Prepending: missing dirs go in front, existing ones are not duplicated, and it is idempotent.
const fake = { PATH: dirs.length ? dirs[0] + ';C:\\Windows' : 'C:\\Windows' };
const w = withVsPaths(fake);
check('withVsPaths keeps the original PATH entries', w.PATH.split(';').map((x) => x.trim()).includes('C:\\Windows'));
check('no duplicate PATH entries after withVsPaths', new Set(w.PATH.split(';').map((x) => x.trim().toLowerCase()).filter(Boolean)).size === w.PATH.split(';').filter((x) => x.trim()).length);
check('withVsPaths is idempotent (running it twice changes nothing)', withVsPaths(w).PATH === w.PATH);
check('withVsPaths does not mutate the input env', fake.PATH === (dirs.length ? dirs[0] + ';C:\\Windows' : 'C:\\Windows'));
check('withVsPaths returns the same env when nothing is found', withVsPaths({ PATH: 'x', ProgramFiles: 'C:\\Nonexistent' }).PATH === 'x');

// safeEnv still filters secrets and now carries the VS paths.
const e = safeEnv({ PATH: 'C:\\Windows', BOB_TOKEN: 'abc', ProgramFiles: dirs.length ? process.env.ProgramFiles : 'C:\\Nonexistent' });
check('safeEnv drops secret-looking keys', e.BOB_TOKEN === undefined);
check('safeEnv keeps PATH', typeof e.PATH === 'string' && e.PATH.length > 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);