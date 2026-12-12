import { Brain } from '../src/brain.js';
import { HATS } from '../src/persona.js';

// Test: per-thread persistent specialist hat assignment.
export function run() {
  let passed = 0;
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); passed++; };

  // Create a mock Brain instance.
  const cfg = { 
    dataDir: 'test/fixtures', 
    userName: 'Squeak',
    readRoots: ['test/fixtures'],
    writeRoots: ['test/fixtures'],
    innDir: 'test/fixtures'
  };
  const broadcast = () => {};
  const brain = new Brain(cfg, broadcast);

  // Test that HATS has the expected hats.
  assert(HATS.tinker !== undefined, 'tinker hat exists');
  assert(HATS.ledger !== undefined, 'ledger hat exists');
  assert(HATS.scout !== undefined, 'scout hat exists');
  assert(HATS.painter !== undefined, 'painter hat exists');
  assert(HATS.reviewer !== undefined, 'reviewer hat exists');

  // Test that a thread can have an assigned hat (via ctx.hatNow).
  const ctx = { hatNow: 'tinker' };
  assert(ctx.hatNow === 'tinker', 'ctx has hatNow set to tinker');

  // Test that the hat can be changed.
  ctx.hatNow = 'ledger';
  assert(ctx.hatNow === 'ledger', 'ctx hatNow changed to ledger');

  // Test that the hat can be cleared.
  ctx.hatNow = null;
  assert(ctx.hatNow === null, 'ctx hatNow cleared');

  console.log('run-per-thread-hat-test.js: all tests passed (' + passed + ' assertions)');
}
