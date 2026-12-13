// Milestone 4: defaultJobTimeoutMinutes overrides the job wall-clock timeout everywhere.
// timeLimitMs (job-helps.js) and ceilingMins/ceilingMs (loop-guard.js) all prefer cfg.defaultJobTimeoutMinutes
// when it is a finite number in 1..480 (rounded to an integer), and fall back to cleanJobHelps().minutes otherwise.
import { timeLimitMs } from '../src/job-helps.js';
import { ceilingMins, ceilingMs } from '../src/loop-guard.js';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra && !ok ? ' -> ' + extra : ''}`); };

// ---------- defaults (no override) ----------
{
  const cfg = { jobHelps: {} };
  check('no override: timeLimitMs is 600000 (10 min default)', timeLimitMs(cfg) === 600000, `got ${timeLimitMs(cfg)}`);
  check('no override: ceilingMins is 10', ceilingMins(cfg) === 10, `got ${ceilingMins(cfg)}`);
  check('no override: ceilingMs is 600000', ceilingMs(cfg) === 600000, `got ${ceilingMs(cfg)}`);
}

// ---------- override wins over jobHelps.minutes ----------
{
  const cfg = { jobHelps: { minutes: 15 }, defaultJobTimeoutMinutes: 30 };
  check('override 30 beats jobHelps.minutes 15: timeLimitMs=1800000', timeLimitMs(cfg) === 1800000, `got ${timeLimitMs(cfg)}`);
  check('override 30 beats jobHelps.minutes 15: ceilingMins=30', ceilingMins(cfg) === 30, `got ${ceilingMins(cfg)}`);
  check('override 30 beats jobHelps.minutes 15: ceilingMs=1800000', ceilingMs(cfg) === 1800000, `got ${ceilingMs(cfg)}`);
}
{
  const cfg = { jobHelps: { minutes: 5 }, defaultJobTimeoutMinutes: 60 };
  check('override 60 beats jobHelps.minutes 5: timeLimitMs=3600000', timeLimitMs(cfg) === 3600000, `got ${timeLimitMs(cfg)}`);
  check('override 60 beats jobHelps.minutes 5: ceilingMins=60', ceilingMins(cfg) === 60, `got ${ceilingMins(cfg)}`);
  check('override 60 beats jobHelps.minutes 5: ceilingMs=3600000', ceilingMs(cfg) === 3600000, `got ${ceilingMs(cfg)}`);
}

// ---------- out of range falls back ----------
{
  const cfg = { jobHelps: { minutes: 20 }, defaultJobTimeoutMinutes: 999 };
  check('999 out of range: timeLimitMs falls back to 20 min', timeLimitMs(cfg) === 1200000, `got ${timeLimitMs(cfg)}`);
  check('999 out of range: ceilingMins falls back to 20', ceilingMins(cfg) === 20, `got ${ceilingMins(cfg)}`);
  check('999 out of range: ceilingMs falls back to 1200000', ceilingMs(cfg) === 1200000, `got ${ceilingMs(cfg)}`);
}
{
  const cfg = { jobHelps: { minutes: 10 }, defaultJobTimeoutMinutes: 0 };
  check('0 out of range: timeLimitMs falls back to 10 min', timeLimitMs(cfg) === 600000, `got ${timeLimitMs(cfg)}`);
  check('0 out of range: ceilingMins falls back to 10', ceilingMins(cfg) === 10, `got ${ceilingMins(cfg)}`);
}
{
  const cfg = { jobHelps: { minutes: 10 }, defaultJobTimeoutMinutes: 481 };
  check('481 out of range: timeLimitMs falls back to 10 min', timeLimitMs(cfg) === 600000, `got ${timeLimitMs(cfg)}`);
  check('481 out of range: ceilingMins falls back to 10', ceilingMins(cfg) === 10, `got ${ceilingMins(cfg)}`);
}

// ---------- boundary values 1 and 480 are valid ----------
{
  const cfg1 = { jobHelps: { minutes: 10 }, defaultJobTimeoutMinutes: 1 };
  check('1 is valid: timeLimitMs=60000', timeLimitMs(cfg1) === 60000, `got ${timeLimitMs(cfg1)}`);
  check('1 is valid: ceilingMins=1', ceilingMins(cfg1) === 1, `got ${ceilingMins(cfg1)}`);
  const cfg480 = { jobHelps: { minutes: 10 }, defaultJobTimeoutMinutes: 480 };
  check('480 is valid: timeLimitMs=28800000', timeLimitMs(cfg480) === 28800000, `got ${timeLimitMs(cfg480)}`);
  check('480 is valid: ceilingMins=480', ceilingMins(cfg480) === 480, `got ${ceilingMins(cfg480)}`);
}

// ---------- non-numeric / missing override falls back ----------
{
  const cfg = { jobHelps: { minutes: 15 }, defaultJobTimeoutMinutes: 'abc' };
  check('non-numeric override: timeLimitMs falls back to 15 min', timeLimitMs(cfg) === 900000, `got ${timeLimitMs(cfg)}`);
  check('non-numeric override: ceilingMins falls back to 15', ceilingMins(cfg) === 15, `got ${ceilingMins(cfg)}`);
}
{
  const cfg = { jobHelps: { minutes: 15 } };
  check('no override key: timeLimitMs falls back to 15 min', timeLimitMs(cfg) === 900000, `got ${timeLimitMs(cfg)}`);
  check('no override key: ceilingMins falls back to 15', ceilingMins(cfg) === 15, `got ${ceilingMins(cfg)}`);
}

// ---------- undefined cfg gives defaults ----------
{
  check('undefined cfg: timeLimitMs=600000', timeLimitMs(undefined) === 600000, `got ${timeLimitMs(undefined)}`);
  check('undefined cfg: ceilingMins=10', ceilingMins(undefined) === 10, `got ${ceilingMins(undefined)}`);
  check('undefined cfg: ceilingMs=600000', ceilingMs(undefined) === 600000, `got ${ceilingMs(undefined)}`);
}

// ---------- rounding ----------
{
  const cfg = { jobHelps: { minutes: 10 }, defaultJobTimeoutMinutes: 25.7 };
  check('25.7 rounds to 26: timeLimitMs=1560000', timeLimitMs(cfg) === 1560000, `got ${timeLimitMs(cfg)}`);
  check('25.7 rounds to 26: ceilingMins=26', ceilingMins(cfg) === 26, `got ${ceilingMins(cfg)}`);
}

console.log(`\n${pass} pass, ${fail} fail.`);
process.exit(fail ? 1 : 0);