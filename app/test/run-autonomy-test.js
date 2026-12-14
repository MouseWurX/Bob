// A card nobody answered (src/brain-tool-runs.js, "Milestone 11" in PR 489): a silent card is never a "no", and with
// Autonomy on a step that needs no card just goes ahead. Dec 13 2026: the first version of this test was never run,
// and the code let a card that must always ask (a paid cloud helper, a step after reading outside text) go ahead by
// itself once it timed out with Autonomy on. Now those wait for the OK like before. This test runs the real tool path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain } from '../src/brain.js';
import { noteNo } from '../src/job-helps.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-autonomy-'));
const agentDir = path.join(tmp, 'Agent'), innDir = path.join(agentDir, 'inn'), dataDir = path.join(innDir, 'bob');
fs.mkdirSync(dataDir, { recursive: true });

const cfg = { agentDir, innDir, dataDir, settingsFile: path.join(dataDir, 'settings.json'), readOnlyRoots: [], readRoots: [innDir], recycleBin: false, userName: 'Sam',
  hands: { enabled: true, free: true, folders: [] } };
const events = [], logs = [];
const fake = Object.create(Brain.prototype);
Object.assign(fake, { cfg, tools: {}, approvals: new Map(), handApprovals: new Set(), state: { state: 'idle' }, setState() {}, log: (k, t) => logs.push(`${k}: ${t}`), broadcast: (e) => events.push(e), usable: () => true });
let cards = 0;
fake.approve = async (need, emit, signal, group, { out = {} } = {}) => { cards++; out.timedOut = true; return null; }; // nobody answers
let ran = 0;
const job = () => ({ emit: (e) => events.push(e), signal: new AbortController().signal, allowAll: new Set(), job: { id: 'j' } });

fake.tools.plain_step = { check: () => 'Copy a file.', run: async () => { ran++; return 'copied'; } };
fake.tools.paid_step = { check: () => 'Send this job to a cloud helper. It costs money.', run: async () => { ran++; return 'sent'; }, alwaysAsk: true };

let r = await fake.runTool('plain_step', {}, job());
check('Autonomy on: a plain step runs with no card', ran === 1 && cards === 0, r.text);

const c = job();
r = await fake.runTool('paid_step', {}, c);
check('Autonomy on: a card that always asks is still shown', cards === 1);
check('nobody answers it: it does NOT go ahead by itself', ran === 1, `ran ${ran}: ${r.text}`);
check('it is left for the OK, not counted as a no', c.job.waitingOk === true && !/said no/i.test(r.text), r.text);

cfg.hands = { ...cfg.hands, free: false };
const c2 = job();
r = await fake.runTool('plain_step', {}, c2);
check('Autonomy off: a silent card leaves the step for the OK', ran === 1 && cards === 2 && c2.job.waitingOk === true, r.text);

// Only "The user said no" is remembered as a no; a silent card never is.
const brain = { cfg: { jobHelps: { rememberNo: true } }, tools: {}, denyNote: null, log() {} };
const before = JSON.stringify(brain);
noteNo(brain, { job: {} }, 'x', {}, 'Nobody said no; it waits for the OK.');
check('a note that only mentions "said no" isn\'t taken as a no', JSON.stringify(brain) === before);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
