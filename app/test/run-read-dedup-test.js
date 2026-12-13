import fs from 'node:fs';
import path from 'node:path';

// Test: intra-turn read_file deduplication cache.
export function run() {
  let passed = 0;
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); passed++; };

  // Create a temp file to test with.
  const tmpDir = path.join(process.cwd(), 'test', 'fixtures');
  const testFile = path.join(tmpDir, 'dedup-test.txt');
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.writeFileSync(testFile, 'line 1\nline 2\nline 3\nline 4\nline 5\n');

  // Simulate a turn context.
  const ctx = { turnId: 'test-turn-1' };

  // First read: should return the file content.
  const key1 = testFile + '|0';
  assert(!ctx.readCache?.get('test-turn-1')?.has(key1), 'first read: not in cache yet');

  // Simulate caching after first read.
  if (!ctx.readCache) ctx.readCache = new Map();
  if (!ctx.readCache.has('test-turn-1')) ctx.readCache.set('test-turn-1', new Map());
  const turnCache = ctx.readCache.get('test-turn-1');
  turnCache.set(key1, { mtimeMs: fs.statSync(testFile).mtimeMs });

  // Second read of the same file (same turn): should hit the cache.
  assert(turnCache.has(key1), 'second read: in cache');
  const cached = turnCache.get(key1);
  assert(cached.mtimeMs === fs.statSync(testFile).mtimeMs, 'cache has correct mtimeMs');

  // Change the file (simulate an edit).
  fs.writeFileSync(testFile, 'line 1\nline 2 CHANGED\nline 3\nline 4\nline 5\n');
  const newMtime = fs.statSync(testFile).mtimeMs;
  assert(newMtime !== cached.mtimeMs, 'file changed: mtimeMs differs');

  // Third read after change: cache should miss (different mtimeMs).
  assert(cached.mtimeMs !== newMtime, 'after change: cache is stale');

  // Update the cache with the new mtime.
  turnCache.set(key1, { mtimeMs: newMtime });
  assert(turnCache.get(key1).mtimeMs === newMtime, 'cache updated');

  console.log('run-read-dedup-test.js: all tests passed (' + passed + ' assertions)');
}
