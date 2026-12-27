"""seed.py KIT: for kit-common/bare_start.sh: a stand-in for DeepSeek and the laptop's door before it, with a made-up key, so that the whole run can be tried for nothing"""
import os, subprocess, sys, tempfile, time
K = sys.argv[1]; T = tempfile.mkdtemp(); key = T + '/key.txt'; open(key, 'w').write('sk-test\n'); L = open(T + '/log', 'w')
for c in ([f'{K}/bare/fakeseek.py', '8199', f'{K}/data'], [f'{K}/keydoor.py', '--cap', '1.5', '--out', T + '/out', '--key-file', key, '--upstream', 'http://127.0.0.1:8199', '--peak-ok', '--port', '8099']):
    subprocess.Popen([sys.executable, '-B', *c], stdout=L, stderr=L, start_new_session=True); time.sleep(3)
