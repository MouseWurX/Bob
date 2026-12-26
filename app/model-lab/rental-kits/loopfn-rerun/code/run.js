// Runs solution.js on test cases and checks what it prints. It runs inside this one Node process (no other program is
// started), feeding each case's input as standard input: fs.readFileSync(0), process.stdin events and readline all work.
//   node test/run.js [cases.json]      (default: test/examples.json)
// Each case: { "input": "...", "output": "..." }. Output is compared line by line, ignoring spaces at line ends and blank
// lines at the end. A case that runs longer than 20 seconds counts as a fail (so an endless loop can't hang the run; the owner set 20 s
// on Nov 30). Each line shows how long the case took.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

const root = path.resolve(__dirname, '..');
const casesFile = path.resolve(root, process.argv[2] || path.join('test', 'examples.json'));
const solFile = path.join(root, 'solution.js');
const LIMIT_MS = 20000;
const norm = (t) => String(t).replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');

function runOne(code, input) {
  let out = '';
  const write = (s) => { out += String(s); return true; };
  const stdin = new EventEmitter();
  stdin.setEncoding = () => stdin; stdin.resume = () => stdin; stdin.pause = () => stdin; stdin.isTTY = false; stdin.fd = 0;
  const fakeFs = Object.assign({}, fs, {
    readFileSync: (f, ...rest) => (f === 0 || f === '/dev/stdin' || f === 'stdin') ? (rest.length ? input : Buffer.from(input)) : fs.readFileSync(f, ...rest)
  });
  const fakeReadline = {
    createInterface: () => {
      const rl = new EventEmitter();
      rl.close = () => rl.emit('close');
      rl.question = (q, cb) => { write(q); cb(input.split('\n')[0]); };
      rl[Symbol.asyncIterator] = async function* () { for (const l of lines) yield l; };
      const lines = input.replace(/\n$/, '').split('\n');
      pending.push(() => { for (const l of lines) rl.emit('line', l); rl.emit('close'); });
      return rl;
    }
  };
  const pending = [];
  const consoleLike = { log: (...a) => write(a.map((x) => typeof x === 'string' ? x : require('util').inspect(x)).join(' ') + '\n'), error: () => {}, warn: () => {}, info: (...a) => consoleLike.log(...a) };
  const proc = { stdin, stdout: { write }, stderr: { write: () => true }, argv: ['node', 'solution.js'], env: {}, exit: () => { throw { __exit: true }; }, on: () => proc, nextTick: (f, ...a) => pending.push(() => f(...a)), hrtime: process.hrtime, memoryUsage: process.memoryUsage };
  const req = (m) => m === 'fs' || m === 'node:fs' ? fakeFs : m === 'readline' || m === 'node:readline' ? fakeReadline : require(m);
  const module = { exports: {} };
  const ctx = vm.createContext({ require: req, module, exports: module.exports, process: proc, console: consoleLike, Buffer, setTimeout: (f) => pending.push(f), setImmediate: (f) => pending.push(f), BigInt, Math, JSON, Date, __filename: solFile, __dirname: root });
  const run = (src) => { try { vm.runInContext(src, ctx, { timeout: LIMIT_MS }); } catch (e) { if (!(e && e.__exit)) throw e; } };
  run(code);
  stdin.emit('data', input); stdin.emit('end'); stdin.emit('close');
  for (let i = 0; i < pending.length && i < 100000; i++) { const f = pending[i]; ctx.__f = f; run('__f()'); }
  return out;
}

let code = '';
try { code = fs.readFileSync(solFile, 'utf8'); } catch { console.log('FAIL solution.js is not there'); process.exitCode = 1; return; }
const cases = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
let pass = 0;
cases.forEach((c, i) => {
  let got = '', why = '';
  const t0 = Date.now();
  try { got = runOne(code, c.input); } catch (e) { why = /timed out/i.test(String(e && e.message)) ? 'took longer than 20 s' : `error: ${String(e && e.message || e).split('\n')[0].slice(0, 200)}`; }
  const ms = Date.now() - t0;
  if (!why && norm(got) === norm(c.output)) { pass++; console.log(`PASS case ${i + 1} (${ms} ms)`); }
  else console.log(`FAIL case ${i + 1} (${ms} ms): ${why || `expected ${JSON.stringify(norm(c.output).slice(0, 200))}, got ${JSON.stringify(norm(got).slice(0, 200))}`}`);
});
console.log(`${pass} passed, ${cases.length - pass} failed`);
if (pass !== cases.length) process.exitCode = 1;
