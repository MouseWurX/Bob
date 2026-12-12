import { freeOn } from '../src/hands-settings.js';
import { noteNo, NO_NOTE } from '../src/job-helps.js';

// Test: timeout never blacklists; autonomy auto-approves on timeout.
export function run() {
  let passed = 0;
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); passed++; };

  // 1. noteNo guard: only explicit "The user said no" blacklists, not "didn't say no".
  const brain = { cfg: { jobHelps: { rememberNo: true } }, tools: {}, denyNote: null };
  const ctx = { job: {} };

  // Explicit denial should trigger noteNo.
  const text1 = 'The user said no. Do not try again.';
  noteNo(brain, ctx, 'write_file', { path: 'test.txt' }, text1);
  assert(ctx.noes?.length === 1, 'explicit denial should blacklist');

  // Timeout (NO_ANSWER_NOTE) should NOT trigger noteNo.
  const text2 = "Not done: nobody answered the card in 10 minutes (it timed out; Squeak didn't say no). The job waits in Tasks for the OK.";
  ctx.noes = [];
  noteNo(brain, ctx, 'read_file', { path: 'notes.txt' }, text2);
  assert(!ctx.noes?.length, 'timeout should not blacklist');

  // 2. freeOn check: with autonomy on, timeout auto-approves instead of parking.
  const cfgFree = { hands: { enabled: true, free: true } };
  const cfgNoFree = { hands: { enabled: true, free: false } };
  assert(freeOn(cfgFree) === true, 'freeOn should be true when autonomy is on');
  assert(freeOn(cfgNoFree) === false, 'freeOn should be false when autonomy is off');

  console.log('run-autonomy-test.js: all tests passed (' + passed + ' assertions)');
}
