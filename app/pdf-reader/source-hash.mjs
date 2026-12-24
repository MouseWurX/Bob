// One hash of the maths reader's sources (Cargo files, src/, data/, .cargo/), with line ends made the same.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function sourceHash(dir) {
  const files = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else files.push(r);
    }
  };
  for (const top of ['Cargo.toml', 'Cargo.lock', 'src', 'data', '.cargo']) {
    const p = path.join(dir, top);
    if (!fs.existsSync(p)) continue;
    if (fs.statSync(p).isDirectory()) walk(p, top); else files.push(top);
  }
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(`${f}\n`).update(fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n')).update('\n');
  return h.digest('hex');
}
