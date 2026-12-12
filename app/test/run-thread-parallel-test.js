import { Brain } from '../src/brain.js';

// Test: multi-thread parallel chats in left sidebar.
export function run() {
  let passed = 0;
  const assert = (cond, msg) => { if (!cond) throw new Error(msg); passed++; };

  // Create a mock Brain instance with required config and broadcast function.
  const cfg = { 
    dataDir: 'test/fixtures', 
    userName: 'Squeak',
    readRoots: ['test/fixtures'],
    writeRoots: ['test/fixtures'],
    innDir: 'test/fixtures'
  };
  const broadcast = () => {};
  const brain = new Brain(cfg, broadcast);

  // Test that enqueue creates jobs with unique sessionIds.
  const job1 = brain.enqueue('thread-1', 'hello');
  const job2 = brain.enqueue('thread-2', 'world');

  assert(job1.jobId !== job2.jobId, 'jobs have different ids');
  assert(brain.queue.length >= 2, 'queue has at least 2 jobs');

  // Test that each job has its own sessionId.
  const j1 = brain.queue.find((j) => j.id === job1.jobId);
  const j2 = brain.queue.find((j) => j.id === job2.jobId);

  assert(j1.sessionId === 'thread-1', 'job1 has correct sessionId');
  assert(j2.sessionId === 'thread-2', 'job2 has correct sessionId');

  // Test that threads are isolated (different ctx).
  assert(j1 !== j2, 'jobs are different objects');

  console.log('run-thread-parallel-test.js: all tests passed (' + passed + ' assertions)');
}
