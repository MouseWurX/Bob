# Dec 7 2026 Quiet uv (the owner: "If the tools are good we just rip out the part that talks to a 3rd party", and ship
# our version so it can't be a risk for other people). uv is good, but every download it makes carries a "linehaul"
# block in its User-Agent: the operating system and its version, the CPU, the Python, the libc, whether it runs in CI,
# even which uv command ran. uv has no switch to leave it out (only --offline). This takes it out of uv's source, so
# the User-Agent is just "uv/<version>", like any other program's. Nothing else in uv changes.
# Usage: python trim-uv.py <uv source folder>. Fails (exit 1) if uv's code moved, so a new uv is never built untrimmed.
import pathlib, re, sys

root = pathlib.Path(sys.argv[1])
f = root / 'crates' / 'uv-client' / 'src' / 'base_client.rs'
src = f.read_text(encoding='utf-8')
block = re.compile(r'\n[ \t]*// Add linehaul metadata\.\n[ \t]*let linehaul = LineHaul::new\([^;]*\);\n[ \t]*if let Ok\(output\) = serde_json::to_string\(&linehaul\) \{\n[^\n]*\n[ \t]*\}\n')
src, n = block.subn('\n        // Quiet uv: no linehaul block (system details) in the User-Agent.\n', src)
if n != 1:
    sys.exit('trim-uv: the linehaul block in base_client.rs was not found exactly once; uv changed, look again before building')
src = src.replace('use crate::linehaul::LineHaul;\n', '')
f.write_text(src, encoding='utf-8')
left = [str(p) for p in (root / 'crates').rglob('*.rs') if 'tests' not in p.parts and p.name != 'linehaul.rs' and 'LineHaul::new' in p.read_text(encoding='utf-8', errors='ignore')]
if left:
    sys.exit('trim-uv: LineHaul is still built in: ' + ', '.join(left))
print('trim-uv: linehaul removed from the User-Agent')
