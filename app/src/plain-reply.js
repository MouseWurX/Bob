// Dec 10 2026 (the owner: "final answers to the human should be unslopped"). Bob's final answer gets the mechanical
// part of the unslop rules (skills.js "plain writing") in code, for every brain and chat head: no em or en dashes,
// no chatbot openers or closers, no filler phrases, plain words for the usual AI ones. Code (fenced or `inline`) and
// links are left exactly as they are. What needs judgement (structure, voice) stays with the brain's own rules.
const SWAPS = [
  [/\butiliz(e|es|ed|ing)\b/gi, (m, e) => ({ e: 'use', es: 'uses', ed: 'used', ing: 'using' })[e.toLowerCase()]],
  [/\bleverag(e|es|ed|ing)\b(?=\s+(?:the|a|an|this|that|these|those|its|their|our|your|my|his|her|[a-z]+'s)\b)/gi, (m, e) => ({ e: 'use', es: 'uses', ed: 'used', ing: 'using' })[e.toLowerCase()]],
  [/\bdelv(e|es|ed|ing) into\b/gi, (m, e) => ({ e: 'look at', es: 'looks at', ed: 'looked at', ing: 'looking at' })[e.toLowerCase()]],
  [/\bin order to\b/gi, 'to'],
  [/\b(?:it(?:'s| is) worth noting that|it(?:'s| is) important to note that|it should be noted that|needless to say,?)\s+/gi, ''],
  [/\bseamless(ly)?\b/gi, (m, ly) => (ly ? 'smoothly' : 'smooth')]
];
const OPENER = /^(?:(?:great|good|excellent|fantastic) (?:question|idea|point)|absolutely|certainly|of course|sure thing)[!.,]\s+/i;
const CLOSER = /\n*[ \t]*(?:i hope (?:this|that) helps|hope (?:this|that) helps|let me know if [^\n.!?]*|feel free to [^\n.!?]*|happy to help[^\n.!?]*|don't hesitate to [^\n.!?]*)[.!]?[ \t]*(?:[🙂😊👍])?\s*$/i;
// Only a plain word gets its capital: "this.cfg", "npm_x" or "a/b" at a sentence start is code or a name and stays as it is.
const WORD_END = "(?=[a-z']*(?:[\\s,;:!?)]|\\.(?:\\s|$)|$))";
const cap = (s) => s.replace(new RegExp('^(\\s*)([a-z])' + WORD_END), (m, w, c) => w + c.toUpperCase());

function dashes(t) {
  return t
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2') // 3–5 is a range
    .replace(/\s*—\s*/g, ', ').replace(/\s+–\s+/g, ', ').replace(/(\w)–(\w)/g, '$1-$2')
    .replace(/(^|\n)([ \t]*), /g, '$1$2') // a dash that opened a line
    .replace(/, ([.,;:!?])/g, '$1').replace(/,,/g, ',');
}
function prose(t) {
  let s = dashes(t);
  for (const [re, to] of SWAPS) s = s.replace(re, to);
  // Sentences that started with a removed filler phrase start with a capital again.
  return s.replace(new RegExp('(^|[.!?]\\s+|\\n\\s*)([a-z])' + WORD_END, 'g'), (m, a, c) => a + c.toUpperCase());
}
// Splits off code and links, cleans the rest.
export function unslop(text) {
  const src = String(text ?? '');
  if (!src.trim()) return src;
  const parts = src.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|\]\([^)]*\)|https?:\/\/\S+)/);
  let out = parts.map((p, i) => (i % 2 ? p : prose(p))).join('');
  out = out.replace(OPENER, '');
  for (let i = 0; i < 2; i++) out = out.replace(CLOSER, '');
  out = cap(out).replace(/[ \t]+$/gm, '');
  return out.trim() ? out : src;
}
