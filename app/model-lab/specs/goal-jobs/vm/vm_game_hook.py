#!/usr/bin/env python3
"""Game hook for the goal-jobs sandbox VMs (npc job queue, Lightsmith PR 143 game_hook).

  python vm_game_hook.py pause    save the state of every running goaljobs-sandbox* VM (frees its RAM and CPU)
  python vm_game_hook.py resume   start again, headless, the VMs this hook saved

The batch scripts (gjvm.py batch, resume_batch.py) wait while a VM is "saved" and do not count that time against
their limit, so a saved batch carries on where it stopped. Saving an 8 GB VM takes about 10 to 60 seconds (it writes
its RAM to disk beside the VM). No admin needed. The list of saved VMs is kept beside this script (game-hook-state.json).
"""
import json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, 'game-hook-state.json')


def vbm(*a):
    exe = shutil.which('VBoxManage') or r'C:\Program Files\Oracle\VirtualBox\VBoxManage.exe'
    return subprocess.run([exe] + list(a), capture_output=True, text=True)


def running():
    out = vbm('list', 'runningvms').stdout
    return [l.split('"')[1] for l in out.splitlines() if l.startswith('"goaljobs-sandbox')]


def main():
    what = sys.argv[-1] if len(sys.argv) > 1 else ''
    log = open(os.path.join(HERE, 'game-hook.log'), 'a', encoding='utf-8')
    stamp = time.strftime('%Y-%m-%d %H:%M:%S')
    if what == 'pause':
        saved = json.load(open(STATE)) if os.path.exists(STATE) else []
        for vm in running():
            t = time.time(); r = vbm('controlvm', vm, 'savestate')
            log.write(f'{stamp} pause {vm}: {"saved" if r.returncode == 0 else "FAILED " + r.stderr.strip()[:200]} in {time.time() - t:.0f} s\n')
            if r.returncode == 0 and vm not in saved:
                saved.append(vm)
        json.dump(saved, open(STATE, 'w'))
    elif what == 'resume':
        saved = json.load(open(STATE)) if os.path.exists(STATE) else []
        left = []
        for vm in saved:
            r = vbm('startvm', vm, '--type', 'headless')
            log.write(f'{stamp} resume {vm}: {"started" if r.returncode == 0 else "FAILED " + r.stderr.strip()[:200]}\n')
            if r.returncode:
                left.append(vm)
        json.dump(left, open(STATE, 'w'))
    else:
        sys.exit('usage: vm_game_hook.py pause|resume')


if __name__ == '__main__':
    main()
