// Builds the maths reader: cargo to WebAssembly, then copies it to ../src/pdf-reader.wasm and writes BUILT-FROM.txt
// (a hash of every source file, which `npm test` checks so a change to the Rust can't ship without a new .wasm).
// Needs Rust with the wasm32-unknown-unknown target (rustup target add wasm32-unknown-unknown). Run: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sourceHash } from './source-hash.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown'], { cwd: here, stdio: 'inherit' });
fs.copyFileSync(path.join(here, 'target', 'wasm32-unknown-unknown', 'release', 'bob_pdf_reader.wasm'), path.join(here, '..', 'src', 'pdf-reader.wasm'));
fs.writeFileSync(path.join(here, 'BUILT-FROM.txt'), `${sourceHash(here)}\n`);
console.log('Built ../src/pdf-reader.wasm');
