// Qwen 4's reasoning level for one do-jobs step (Dec 16 2026, handoffs #66). Its template takes only reasoning_effort
// xhigh, high, low or off: anything else (such as "medium") is an HTTP 500, and nothing sent means high. So every step
// sends one of those, explicitly, from the owner's per-step table (Bob PR 500, src/solo-effort.js EFFORT_THINK): the
// job's Effort and whether this step plans (Bob's loop asked for thinking) or does (Bob's loop asked for none).
//   low: plan off, do off · medium: plan low, do off · high: plan high, do low · extreme: plan xhigh, do high. Never "max".
export const QWEN4_LEVELS = ['xhigh', 'high', 'low', 'off'];
export const QWEN4_TABLE = { low: { plan: 'off', do: 'off' }, medium: { plan: 'low', do: 'off' }, high: { plan: 'high', do: 'low' }, extreme: { plan: 'xhigh', do: 'high' } };
// jobEffort: low|medium|high|extreme. asked: what Bob's loop asked this step for (false = no thinking; a level name is
// kept when the template takes it). every: --think-every-step (no step goes without thinking).
export function qwen4Effort(jobEffort, asked, { every = false } = {}) {
  if (QWEN4_LEVELS.includes(asked) && !(every && asked === 'off')) return asked;
  const row = QWEN4_TABLE[jobEffort] || QWEN4_TABLE.low;
  const level = asked === false && !every ? row.do : row.plan;
  return every && level === 'off' ? 'high' : level;
}
