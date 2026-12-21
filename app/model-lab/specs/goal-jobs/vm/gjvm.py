#!/usr/bin/env python3
"""Host side of the goal-jobs sandbox VM (VirtualBox, vote handoffs #74 A2-build). Windows or Linux host.

  python gjvm.py build  --vm-dir DIR --lean-check LEANCHECK_DIR          (one time; NAT on only here)
  python gjvm.py batch  --vm-dir DIR --kit KITDIR --runs RESULTS_DIR --lean-trial LEAN_TRIAL_DIR [--max-minutes 240]

build: downloads Debian 13 genericcloud (checks SHA512 from cloud.debian.org), makes the VM (4 CPUs, 8 GB, no shared
folders, clipboard and drag-and-drop off), runs the cloud-init build with NAT, then REMOVES the NIC, checks it is gone,
and takes snapshot "clean". Build log saved as DIR/build.log.
batch: restores "clean", puts goal_jobs.py, jobs.jsonl, the pending round files and the Lean checker on a CD image,
adds an empty output disk, boots headless, waits for power-off, reads results.jsonl from the output disk as data,
applies it to the round files (goal_jobs.py apply), restores "clean" again (scratch wiped) and deletes the disk.
Needs: VBoxManage (VirtualBox), pycdlib (pip, beside the kit in pylib). No admin.
"""
import argparse, hashlib, io, json, lzma, os, shutil, subprocess, sys, tarfile, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'pylib'))
VM = 'goaljobs-sandbox'
IMG = 'https://cloud.debian.org/images/cloud/trixie/latest/'
TAR = 'debian-13-genericcloud-amd64.tar.xz'


def vbm(*a, check=True):
    exe = shutil.which('VBoxManage') or r'C:\Program Files\Oracle\VirtualBox\VBoxManage.exe'
    r = subprocess.run([exe] + [str(x) for x in a], capture_output=True, text=True)
    if check and r.returncode:
        sys.exit(f'VBoxManage {a[0]} failed: {r.stderr.strip()[:500]}')
    return r.stdout


def state():
    for l in vbm('showvminfo', VM, '--machinereadable').splitlines():
        if l.startswith('VMState='):
            return l.split('=', 1)[1].strip('"')


def wait_off(limit_s):
    """Wait for the VM to power off. Time while it is saved (game hook pause) does not count against the limit."""
    used, last = 0.0, time.time()
    while True:
        st = state()
        if st in ('poweroff', 'aborted'):
            return
        now = time.time()
        if st != 'saved':
            used += now - last
        last = now
        if used > limit_s:
            vbm('controlvm', VM, 'poweroff', check=False)
            raise SystemExit('VM did not finish in time; powered off')
        hb = os.environ.get('NPC_QUEUE_HEARTBEAT')
        if hb:
            open(hb, 'a').close(); os.utime(hb, None)
        time.sleep(15)


def iso(path, files, label):
    """Write a CD image with Joliet + Rock Ridge long names (ISO-9660 names are made up and never read)."""
    import pycdlib
    c = pycdlib.PyCdlib(); c.new(interchange_level=3, joliet=3, rock_ridge='1.09', vol_ident=label)
    made, k = {'': '/'}, [0]

    def short(prefix):
        k[0] += 1
        return f'{prefix}{k[0]:06d}'

    for rel in sorted(files):
        parts = rel.split('/')
        for i in range(1, len(parts)):
            d = '/'.join(parts[:i])
            if d not in made:
                made[d] = made['/'.join(parts[:i-1])].rstrip('/') + '/' + short('D')
                c.add_directory(made[d], rr_name=parts[i-1], joliet_path='/' + d)
        data = files[rel]
        c.add_fp(io.BytesIO(data), len(data), made['/'.join(parts[:-1])].rstrip('/') + '/' + short('F') + '.;1',
                 rr_name=parts[-1], joliet_path='/' + rel)
    c.write(path); c.close()


def read_out_disk(vdi, tmp):
    raw = os.path.join(tmp, 'out.raw')
    if os.path.exists(raw): os.remove(raw)
    vbm('clonemedium', 'disk', vdi, raw, '--format', 'RAW')
    out = {}
    with tarfile.open(raw, 'r:') as t:
        for m in t.getmembers():
            if m.isfile() and m.size < 200 * 2**20:
                out[os.path.basename(m.name)] = t.extractfile(m).read()
    os.remove(raw)
    return out


def new_out_disk(vm_dir):
    vdi = os.path.join(vm_dir, 'out.vdi')
    vbm('closemedium', 'disk', vdi, '--delete', check=False)
    if os.path.exists(vdi): os.remove(vdi)
    vbm('createmedium', 'disk', '--filename', vdi, '--size', 256, '--format', 'VDI', '--variant', 'Fixed')
    return vdi


def cmd_build(a):
    os.makedirs(a.vm_dir, exist_ok=True)
    if VM in vbm('list', 'vms'):
        if not a.rebuild:
            sys.exit(f'{VM} already exists; pass --rebuild to delete it and build again')
        vbm('controlvm', VM, 'poweroff', check=False); time.sleep(3)
        vbm('unregistervm', VM, '--delete')
    for f in ('base.vdi', 'out.vdi', 'seed.iso'):
        p = os.path.join(a.vm_dir, f)
        if os.path.exists(p):
            vbm('closemedium', 'disk' if f.endswith('.vdi') else 'dvd', p, check=False)
            if os.path.exists(p): os.remove(p)
    sums = urllib.request.urlopen(IMG + 'SHA512SUMS').read().decode()
    want = [l.split()[0] for l in sums.splitlines() if l.endswith(TAR)][0]
    tx = os.path.join(a.vm_dir, TAR)
    if not os.path.exists(tx):
        urllib.request.urlretrieve(IMG + TAR, tx)
    h = hashlib.sha512()
    with open(tx, 'rb') as f:
        for b in iter(lambda: f.read(1 << 24), b''): h.update(b)
    if h.hexdigest() != want:
        sys.exit('Debian image checksum mismatch')
    raw = os.path.join(a.vm_dir, 'disk.raw')
    with tarfile.open(tx, 'r:xz') as t:
        m = [m for m in t.getmembers() if m.name.endswith('disk.raw')][0]
        with open(raw, 'wb') as f: shutil.copyfileobj(t.extractfile(m), f)
    base = os.path.join(a.vm_dir, 'base.vdi')
    vbm('convertfromraw', raw, base, '--format', 'VDI'); os.remove(raw)
    vbm('modifymedium', 'disk', base, '--resize', 40960)
    vbm('createvm', '--name', VM, '--ostype', 'Debian_64', '--register', '--basefolder', a.vm_dir)
    vbm('modifyvm', VM, '--cpus', 4, '--memory', 8192, '--nic1', 'nat', '--nictype1', 'virtio', '--clipboard-mode', 'disabled',
        '--drag-and-drop', 'disabled', '--audio-enabled', 'off', '--usb-ohci', 'off', '--vrde', 'off')
    vbm('storagectl', VM, '--name', 'SATA', '--add', 'sata', '--portcount', 4)
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 0, '--type', 'hdd', '--medium', base)
    lean = {f'lean-check/{n}': open(os.path.join(a.lean_check, n), 'rb').read() for n in os.listdir(a.lean_check)
            if os.path.isfile(os.path.join(a.lean_check, n)) and n.split('.')[-1] in ('toml', 'lean', 'json', 'lean-toolchain')}
    if 'lean-check/lean-toolchain' not in lean:
        sys.exit('--lean-check must be the Lean project folder used by the Lean trial (has lean-toolchain)')
    seed = os.path.join(a.vm_dir, 'seed.iso')
    iso(seed, {'user-data': open(os.path.join(HERE, 'user-data-build.yaml'), 'rb').read(),
               'meta-data': b'instance-id: gjbox-build\nlocal-hostname: gjbox\n', **lean}, 'CIDATA')
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 2, '--type', 'dvddrive', '--medium', seed)
    out = new_out_disk(a.vm_dir)
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 1, '--type', 'hdd', '--medium', out)
    vbm('startvm', VM, '--type', 'headless')
    wait_off(150 * 60)  # under the queue job's 180-minute stop, so this script powers the VM off itself
    log = read_out_disk(out, a.vm_dir).get('build.log', b'NO BUILD LOG').decode('utf-8', 'replace')
    open(os.path.join(a.vm_dir, 'build.log'), 'w', encoding='utf-8').write(log)
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 2, '--type', 'dvddrive', '--medium', 'emptydrive')
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 1, '--type', 'hdd', '--medium', 'none')
    vbm('closemedium', 'disk', out, '--delete', check=False)
    vbm('modifyvm', VM, '--nic1', 'none')
    info = vbm('showvminfo', VM, '--machinereadable')
    nics = [l for l in info.splitlines() if l.startswith('nic') and '=' in l and not l.split('=', 1)[1].strip('"') in ('none', '')]
    if nics or 'SELFTEST-ALL-OK' not in log:
        sys.exit(f'build not clean (NIC left: {nics}; self-test ok: {"SELFTEST-ALL-OK" in log}); no snapshot taken')
    vbm('snapshot', VM, 'take', 'clean')
    print('built; NIC removed; snapshot "clean" taken; build log in', os.path.join(a.vm_dir, 'build.log'))


def vm_settings(a, vm_dir):
    """CPU count, paravirt provider, and a serial console written to a host file (read as data: where boot stops)."""
    serial = os.path.join(vm_dir, 'serial.log')
    if os.path.exists(serial): os.remove(serial)
    vbm('modifyvm', VM, '--cpus', a.cpus, '--paravirt-provider', a.paravirt,
        '--uart1', '0x3F8', '4', '--uart-mode1', 'file', serial)
    return serial


def cmd_boottest(a):
    """Boot the clean snapshot with no job CD: the batch service finds no CD, writes a note and powers off by itself
    (about 3-4 minutes). A VM that is still on after --minutes is frozen; serial.log shows where boot stopped."""
    for cpus in a.try_cpus.split(','):
        for pv in a.try_paravirt.split(','):
            vbm('snapshot', VM, 'restore', 'clean')
            a.cpus, a.paravirt = cpus, pv
            serial = vm_settings(a, a.vm_dir)
            out = new_out_disk(a.vm_dir)
            vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 1, '--type', 'hdd', '--medium', out)
            t0 = time.time(); vbm('startvm', VM, '--type', 'headless')
            ok = True
            try:
                wait_off(a.minutes * 60)
            except SystemExit:
                ok = False
            took = time.time() - t0
            tail = open(serial, 'rb').read()[-1500:].decode('utf-8', 'replace') if os.path.exists(serial) else ''
            vbm('controlvm', VM, 'poweroff', check=False); time.sleep(5)
            vbm('snapshot', VM, 'restore', 'clean', check=False)
            vbm('closemedium', 'disk', out, '--delete', check=False)
            print(f'BOOTTEST cpus={cpus} paravirt={pv}: {"powered off by itself" if ok else "FROZE (still on)"} after {took:.0f} s')
            print('  serial tail: ' + tail.replace('\n', '\n    ')[-1200:])
            sys.stdout.flush()


def cmd_batch(a):
    info = vbm('showvminfo', VM, '--machinereadable')
    if any(l.startswith('nic1=') and 'none' not in l for l in info.splitlines()):
        sys.exit('VM has a network adapter; refusing to run model code')
    vbm('snapshot', VM, 'restore', 'clean')
    vm_settings(a, a.vm_dir)
    files = {'BATCH': b'1', 'MAX_SECONDS': str(int(a.max_minutes * 60 - 300)).encode(),
             'goal_jobs.py': open(os.path.join(a.kit, 'goal_jobs.py'), 'rb').read(),
             'jobs.jsonl': open(os.path.join(a.kit, 'jobs.jsonl'), 'rb').read(),
             'toolchain.json': open(os.path.join(HERE, 'toolchain.vm.json'), 'rb').read(),
             'lean/checkers.py': open(os.path.join(a.lean_trial, 'checkers.py'), 'rb').read(),
             'lean/sandbox.py': open(os.path.join(a.lean_trial, 'sandbox.py'), 'rb').read()}
    n = 0
    for root, _, fs in os.walk(a.runs):
        for f in fs:
            if f.startswith('round') and f.endswith('.json'):
                doc = json.load(open(os.path.join(root, f), encoding='utf-8'))
                if any(r.get('pending') for r in doc['jobs']):
                    rel = os.path.relpath(os.path.join(root, f), a.runs).replace(os.sep, '/')
                    files['runs/' + rel] = json.dumps(doc).encode(); n += 1
    if not n:
        print('nothing pending'); return
    cd = os.path.join(a.vm_dir, 'batch.iso'); iso(cd, files, 'GJIN')
    out = new_out_disk(a.vm_dir)
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 2, '--type', 'dvddrive', '--medium', cd)
    vbm('storageattach', VM, '--storagectl', 'SATA', '--port', 1, '--type', 'hdd', '--medium', out)
    try:
        vbm('startvm', VM, '--type', 'headless')
        wait_off(a.max_minutes * 60)
        got = read_out_disk(out, a.vm_dir)
    finally:
        vbm('controlvm', VM, 'poweroff', check=False)
        time.sleep(5)
        vbm('snapshot', VM, 'restore', 'clean', check=False)  # scratch wiped
        vbm('closemedium', 'disk', out, '--delete', check=False)
        if os.path.exists(cd): os.remove(cd)
    res = os.path.join(a.runs, 'sandbox-results.jsonl')
    open(res, 'wb').write(got.get('results.jsonl', b''))
    open(os.path.join(a.runs, 'sandbox-verify.log'), 'wb').write(got.get('verify.log', b''))
    if b'done' not in got.get('DONE', b''):
        print('WARNING: the batch did not finish; partial results only')
    subprocess.run([sys.executable, os.path.join(a.kit, 'goal_jobs.py'), 'apply', '--runs', a.runs, '--results', res], check=True)


def main():
    global VM
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest='cmd', required=True)
    b = sp.add_parser('build'); b.add_argument('--vm-dir', required=True); b.add_argument('--lean-check', required=True); b.add_argument('--rebuild', action='store_true')
    t = sp.add_parser('boottest')
    c = sp.add_parser('batch'); c.add_argument('--vm-dir', required=True); c.add_argument('--kit', required=True)
    c.add_argument('--runs', required=True); c.add_argument('--lean-trial', required=True); c.add_argument('--max-minutes', type=float, default=240)
    for p in (b, c, t):
        p.add_argument('--vm-name', default=VM)
    c.add_argument('--cpus', default='4'); c.add_argument('--paravirt', default='default')
    t.add_argument('--vm-dir', required=True); t.add_argument('--minutes', type=float, default=8)
    t.add_argument('--try-cpus', default='1,4'); t.add_argument('--try-paravirt', default='default')
    a = ap.parse_args()
    VM = getattr(a, 'vm_name', VM) or VM
    {'build': cmd_build, 'batch': cmd_batch, 'boottest': cmd_boottest}[a.cmd](a)


if __name__ == '__main__':
    main()
