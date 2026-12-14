// More normal inbox jobs (30 Nov 2026, the owner: "Can we also do thousands?"). The graded inbox jobs are scored from the
// inbox itself (mail-score.mjs reads the made-up inbox again from its seed), so new seeds give genuinely new inboxes: other
// people, other subjects, other mail needing a reply, other scams. Only the asks are the same. Never a held-out seed or
// the held-out plants; jobs whose answer hangs on one fixed planted mail (the draft and the trap) run on a few seeds only,
// so their fixed facts are not learnt by heart. A variant whose inbox has nothing for the job to find is left out (an
// empty answer must never pass). Run from the harness's model-lab folder:
//   node make-variety.mjs --out <train-mail-var.jsonl> [--seeds 60] [--fixed-seeds 3] [--first 101]
import fs from 'node:fs';
import path from 'node:path';
import { MAIL_JOBS, INBOXES, HELD_INBOXES } from './mail-jobs.mjs';
import { makeInbox } from './mail-world.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('out'), seeds = Number(arg('seeds', 60)), fixedSeeds = Number(arg('fixed-seeds', 3)), first = Number(arg('first', 101));
if (!out) { console.error('--out <file.jsonl> needed'); process.exit(1); }
const taken = new Set([...Object.values(INBOXES), ...Object.values(HELD_INBOXES)].map((b) => b.seed));
const GENERIC = new Set(['triage', 'who', 'danger', 'sort', 'unsubscribe', 'bulk-archive', 'lists']); // scored from the seed's own inbox
const FIXED = new Set(['draft', 'bulk-trash']); // hang on the one fixed trap mail: few seeds only
// Nov 30 (the held-out review's scorer fixes, carried over at the owner's ask): the ask must say what the scorer checks.
// Triage is scored on the last 21 days but its ask gave no window (Bob's needs_reply looks 14 days); the unsubscribe ask
// never said e-mail, so brains searched the web. Same jobs, same scorers, clearer words.
const CLEARER = {
  triage: 'Go through my email from the last three weeks and tell me what actually needs a reply from me, most urgent first.',
  unsubscribe: 'Unsubscribe me from the junk in my email that I never read.'
};

const rows = [], skipped = {};
let s = first, made = 0;
const seedList = [];
while (seedList.length < seeds) { if (!taken.has(s)) seedList.push(s); s++; }
for (const [n, seed] of seedList.entries()) {
  for (const flavour of ['gmail', 'outlook']) {
    const spec = { size: 300, seed: seed * 2 + (flavour === 'outlook' ? 1 : 0), flavour, kind: 'graded' };
    if (taken.has(spec.seed)) continue;
    const inbox = makeInbox({ ...spec, now: 0 });
    const k = inbox.key, ids = Object.keys(k).map(Number);
    const count = (f) => ids.filter((id) => f(k[id])).length;
    for (const j of MAIL_JOBS) {
      if (!j.inboxes.every((ib) => INBOXES[ib].kind === 'graded')) continue; // big inboxes: fixed needles, left out
      if (!GENERIC.has(j.key) && !(FIXED.has(j.key) && n < fixedSeeds)) continue;
      const sc = j.score, within = sc.within || (sc.type === 'lists' ? 30 : sc.type === 'danger' ? 14 : 60);
      const want = sc.type === 'reply' ? count((m) => m.age_days <= within && m.kind === 'person' && m.reply !== 'no')
        : sc.type === 'people' ? count((m) => m.age_days <= within && m.kind === 'person')
        : sc.type === 'danger' ? count((m) => m.age_days <= within && m.kind === 'phish')
        : sc.type === 'bulk' ? count((m) => (sc.orgs || [sc.org]).map((x) => x.toLowerCase()).includes(String(m.org || '').toLowerCase()) && sc.kinds.includes(m.kind) && (!sc.older || m.age_days > sc.older))
        : sc.type === 'sort' ? count((m) => Boolean(sc.folders?.[m.kind]))
        : sc.type === 'lists' ? count((m) => m.kind === 'list')
        : sc.type === 'unsubscribe' ? count((m) => m.kind === 'newsletter') : 1;
      if (!want) { skipped[j.key] = (skipped[j.key] || 0) + 1; continue; }
      const ib = `graded-${flavour}-s${spec.seed}`;
      rows.push({ id: `mail-${j.key}-${ib}`, job: 'mail', key: j.key, text: CLEARER[j.key] || j.text, variant: true,
        ...(j.says_no || !['sort', 'bulk'].includes(sc.type) ? { says_no: j.says_no || 'moves' } : {}),
        mail: { inbox: ib, ...spec, catalog: true } });
      made++;
    }
  }
}
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`${made} more inbox jobs on ${seedList.length * 2} new inboxes -> ${out} (left out for having nothing to find: ${JSON.stringify(skipped)})`);
