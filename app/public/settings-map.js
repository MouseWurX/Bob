// Settings, two views of the same panels : Simple = topic cards, Advanced = a side list.
// One toggle swaps them. Nothing is hidden in either view: every panel sits on one card and in one group.
// Panel ids are the ones Help links and cards already jump to (ev-... and adv-...).

// Advanced: the side list, top to bottom. The groups line up with the Simple cards (Bob himself, How Bob works, Fun...).
// Dec 7 2026 (the owner: "lay them out the way Lightsmith does", the format big inference providers use): one list of
// sections down the side, in Lightsmith's order and names (lightsmith ui/src/screens.rs SECTIONS). A section opens
// whole: every panel in it, open, on one page. Search still looks in every section.
export const GROUPS = [
  ['General', ['ev-pc', 'adv-quiet']],
  ['Appearance', ['ev-bob', 'adv-look']],
  ['Personalization', ['ev-persona', 'adv-personality', 'adv-house', 'adv-presets']],
  ['Chat', ['ev-chat', 'adv-chatx', 'adv-prompts']],
  ['Models', ['ev-models', 'adv-brains', 'adv-online']],
  ['Performance', ['adv-speed', 'adv-engines']],
  ['Agent', ['ev-how', 'adv-jobs', 'adv-checkins', 'ev-howtos']],
  ['Tools and permissions', ['ev-tools', 'adv-hands', 'adv-search', 'adv-privweb', 'adv-tools', 'adv-daily']],
  ['Voice', ['ev-voice', 'adv-voice']],
  ['Connectors', ['adv-claude', 'adv-openai', 'adv-gemini', 'adv-qwen', 'adv-opencode', 'adv-discord', 'adv-telegram', 'adv-email', 'adv-apps']],
  ['Devices', ['adv-bobnet']],
  ['Data and privacy', ['ev-home', 'ev-save', 'ev-projects', 'ev-backup', 'adv-housekeeping', 'ev-lock', 'ev-secrets']],
  ['Games', ['adv-adventure', 'adv-games']],
  ['Advanced', ['adv-health', 'adv-tracelog', 'adv-remove']]
];

// Simple: the cards. `about` says what's inside, in a few plain words.
export const CARDS = [
  { id: 'bob', icon: '🙂', name: 'Bob himself', about: 'Voice, look, personality, house style and presets.', topics: ['ev-bob', 'ev-persona', 'ev-voice', 'adv-voice', 'adv-look', 'adv-personality', 'adv-house', 'adv-presets'] },
  { id: 'how', icon: '⚡', name: 'How Bob works', about: 'Sessions, plans, notes, jobs, saved prompts, start-up, check-ins.', words: 'facts first fact check sources look it up read what you were given read first', topics: ['ev-how', 'ev-chat', 'ev-tools', 'adv-jobs', 'adv-prompts', 'adv-chatx', 'adv-quiet', 'adv-daily', 'adv-checkins', 'adv-tools'] },
  { id: 'brains', icon: '🧠', name: 'Brains and speed', about: 'Which brain does what, memory and engines.', words: 'calibrate calibration set up gpu card layers experts speed', topics: ['ev-models', 'adv-brains', 'adv-speed', 'adv-engines'] },
  { id: 'net', icon: '🌐', name: 'My other Bobs', about: 'Bob-Net, your phone and sharing brains.', topics: ['adv-bobnet'] },
  { id: 'online', icon: '☁', name: 'Online and other apps', about: 'Cloud helpers, email, rentals, other apps.', words: 'comfyui openrouter rented brains search api keys tavily brave firecrawl private web privacy proxy tor vpn captcha robot check', topics: ['adv-online', 'adv-search', 'adv-privweb', 'adv-email', 'adv-apps'] },
  { id: 'agents', icon: '🤝', name: 'Agents', about: 'Claude, OpenAI, Gemini, Qwen, OpenCode, Discord, Telegram.', words: 'claude anthropic codex chatgpt gemini google qwen opencode discord telegram chat head cube moderate moderator keep order kick ban spam bot', topics: ['adv-claude', 'adv-openai', 'adv-gemini', 'adv-qwen', 'adv-opencode', 'adv-discord', 'adv-telegram'] },
  { id: 'may', icon: '✋', name: 'What Bob may do', about: 'Files, programs, apps and the tools he made.', words: '3d in blender smooth blend mesh', topics: ['adv-hands', 'ev-howtos'] },
  { id: 'fun', icon: '🎲', name: 'Fun', about: 'Adventure and games.', topics: ['adv-adventure', 'adv-games'] },
  { id: 'pc', icon: '💻', name: 'This replicant matrix', about: 'Updates, passcode, secrets, folders, backups, tidying, removing Bob.', words: 'monitoring log trace timing slow steps debug opentelemetry', topics: ['ev-pc', 'adv-health', 'ev-lock', 'ev-projects', 'ev-home', 'ev-secrets', 'ev-save', 'ev-backup', 'adv-housekeeping', 'adv-tracelog', 'adv-remove'] }
];

export const VIEW_KEY = 'bob-settings-view';
export const allTopics = () => GROUPS.flatMap(([, ids]) => ids);
export const cardOf = (topic) => CARDS.find((c) => c.topics.includes(topic)) || null;
export const groupOf = (topic) => (GROUPS.find(([, ids]) => ids.includes(topic)) || [''])[0];

// Which view to start in. `saved` is what the toggle last stored; `oldSwitch` is the old "Show advanced
// settings" switch ('1' = it was on), so someone who had it on starts in Advanced. Otherwise Simple.
export function startView(saved, oldSwitch) {
  if (saved === 'simple' || saved === 'advanced') return saved;
  return oldSwitch === '1' ? 'advanced' : 'simple';
}

// Old addresses still land somewhere: a panel that moved, or an id written without its "adv-".
export function topicFor(id, moved = {}) {
  const all = allTopics();
  const t = moved[id] || id;
  if (all.includes(t)) return t;
  if (all.includes('adv-' + t)) return 'adv-' + t;
  return '';
}

// The section a panel sits in, and the panels of a section.
export const sectionOf = (topic) => GROUPS.find(([, ids]) => ids.includes(topic)) || null;
