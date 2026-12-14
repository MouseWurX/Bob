// A coding helper's own copy of the repository (Dec 14 2026, the owner said yes to it after looking at herdr: "do 1
// and 2"). When Bob hands a Coding part to a helper chat (team.js) and the part names a folder inside a git repository,
// the helper gets a git worktree of that repository on a branch of its own, in Bob's inn (helper-copies), and works there. So it
// never trips over Bob or another team editing the same files at the same time. When its job ends, its changes are
// committed and merged back. A merge that isn't clean is undone and the branch is kept, so nothing is lost, and the
// answer that goes back to Bob says which branch holds the work. No git, no repository named: it works as before.
import fs from 'node:fs';
import path from 'node:path';
import { runGit } from './self-work.js';

// In the inn beside his own code copies (own-code), where his file tools may write; the inn\bob settings folder is
// read-only to them.
export const copiesDir = (cfg) => path.join(cfg.innDir || cfg.dataDir, 'helper-copies');

// Full paths in the task's words: C:\... or C:/... on Windows, /... elsewhere. Quotes and trailing punctuation trimmed.
export function pathsIn(text) {
  const out = [];
  const re = /(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|*?]+(?: [^\s"'`<>|*?\\/]+[\\/][^\s"'`<>|*?]*)*/g;
  for (const m of String(text || '').matchAll(re)) out.push(m[0].replace(/[.,;:)\]]+$/, ''));
  return out;
}

// The repository a path sits in: the nearest folder up from it that holds .git, or ''.
export function repoOf(p, { exists = fs.existsSync } = {}) {
  let dir = path.resolve(p);
  for (let i = 0; i < 40; i++) {
    if (exists(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return '';
}

// The first repository the task names, or ''. The copies' own folder never counts.
export function repoIn(cfg, text, opts = {}) {
  const data = path.resolve(copiesDir(cfg));
  for (const p of pathsIn(text)) {
    const r = repoOf(p, opts);
    if (r && !path.resolve(r).startsWith(data)) return r;
  }
  return '';
}

const slug = (s) => String(s || '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'helper';

// Makes the copy: a worktree of repo on branch bob-helper-<chat>, starting where the repository is now.
export async function openCopy(cfg, { repo, chat }, { git = 'git', run = runGit, mkdir = (d) => fs.mkdirSync(d, { recursive: true }) } = {}) {
  const copy = path.join(copiesDir(cfg), slug(chat));
  const branch = `bob-helper-${slug(chat)}`;
  mkdir(copiesDir(cfg));
  try { await run(git, ['-C', repo, 'worktree', 'remove', '--force', copy], { cwd: repo }); } catch {} // left from a stopped job
  const r = await run(git, ['-C', repo, 'worktree', 'add', '-B', branch, copy, 'HEAD'], { cwd: repo });
  if (r?.code !== 0) throw new Error(`couldn't make its copy (${String(r?.out || '').trim().slice(0, 160)})`);
  return { repo, copy, branch };
}

// The words the helper reads first: where to work.
export const copyWords = ({ repo, copy, branch }) => `## Your own copy\nYou have your own copy of ${repo} at ${copy} (git branch ${branch}). Do all your reading, editing and running there, never in ${repo}: other work may be going on in it. Read the paths in the job as being in your copy. When you finish, your changes are merged back by themselves; don't commit or merge them yourself.\n\n`;

// Puts the helper's work back: commit on its branch, merge into the repository. Clean: the copy and branch go. Not
// clean (or nothing could be saved): the merge is undone, the copy goes and the branch stays, holding the work.
// Returns a line for Bob.
export async function closeCopy({ repo, copy, branch }, message, { git = 'git', run = runGit } = {}) {
  let line = '';
  try {
    await run(git, ['-C', copy, 'add', '-A'], { cwd: copy });
    const c = await run(git, ['-C', copy, 'commit', '-q', '-m', String(message || 'helper work').slice(0, 200)], { cwd: copy });
    const nothing = c?.code !== 0 && /nothing to commit|nothing added/i.test(c?.out || '');
    if (c?.code !== 0 && !nothing) line = `Its changes couldn't be saved; they're still in ${copy}.`;
    else if (nothing) line = 'It changed no files.';
    else {
      const m = await run(git, ['-C', repo, 'merge', '--no-ff', '--no-edit', branch], { cwd: repo });
      if (m?.code === 0) line = `Its changes are merged into ${repo}.`;
      else {
        await run(git, ['-C', repo, 'merge', '--abort'], { cwd: repo }).catch(() => {});
        line = `Its changes clash with other changes in ${repo}, so they weren't merged; they're on branch ${branch}.`;
      }
    }
  } catch (e) { line = `Merging its work back failed (${e.message}); it's on branch ${branch}.`; }
  if (!/couldn't be saved/.test(line)) { try { await run(git, ['-C', repo, 'worktree', 'remove', '--force', copy], { cwd: repo }); } catch {} }
  if (/merged into|changed no files/.test(line)) { try { await run(git, ['-C', repo, 'branch', '-D', branch], { cwd: repo }); } catch {} }
  return line;
}
