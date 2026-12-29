#!/usr/bin/env bash
# kit-common/bare_start.sh KIT_DIR JOB.json [WORK_DIR] (Dec 25 2026): starts a kit the way the pod does, for free, before anything is rented. Linux, as root.
# Why: Hy4.1's kit passed three checks and a rehearsal and still failed twice at its start on a paid pod, because the check and the rehearsal had set by hand
# what the kit forgot. So this gives it nothing the pod doesn't: the job's own `run` line, an empty environment but for what the laptop's driver
# passes, the image's own Python and torch with no other package, and a fresh drive.
#   Private to it (a mount namespace, gone afterwards): /workspace, /scratch, /root/.ssh, and the memory the pod would have.
#   Stand-ins, because there is no card: nvidia-smi, nproc, df's free space, and the programs named in the kit's bare/programs.txt (one file name a line).
#   Those go to the kit's bare/standin.py FILE ARGS...: import the real program first, so that its own imports and variables are tried too, then leave a made-up
#   result of the right form; or os.execv the real one when that call needs no card. bare/seed.py, if there, fills the drive first (sys.argv[1] is the kit).
#   A one-line `python3 -c` that uses torch's cuda passes. Everything else is real: downloads that are asked for, installs, builds, checks, plans.
# It passes when the run line ends with 0, no log holds a fault, and every program in bare/programs.txt was reached. Then KIT/bare-start.json is written, with the
# fingerprint of every file; safety_check.py refuses a kit without it, or changed since. No key goes around it.
# What it can't see: the card's own arithmetic, its memory and its speed, and whether the results are any good.
set -uo pipefail
KIT=$(cd "${1:?the kit}" && pwd); JOB=$(realpath "${2:?the job.json of the laptop}"); WORK=${3:-$(mktemp -d)}; mkdir -p "$WORK"; WORK=$(cd "$WORK" && pwd); HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); REC=$KIT/bare-start.json
note() { python3 - "$REC" "$@" <<'P'
import json, sys, time
json.dump(dict(state=sys.argv[2], why=sys.argv[3], files=sys.argv[4], pid=int(sys.argv[5]), python=sys.argv[6], when=time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime())), open(sys.argv[1], "w"))
P
}
refuse() { note failed "$1" "" $$ ""; echo "BARE START REFUSED: $1"; echo "logs: $WORK"; exit 1; }
[ "$(id -u)" = 0 ] && unshare -m true 2> /dev/null || { echo "BARE START REFUSED: this needs Linux and root (its own mounts)"; exit 1; }
python3 "$HERE/bare_check.py" "$KIT" || refuse "bare_check.py, above"
python3 "$HERE/job_check.py" "$JOB" || refuse "job_check.py, above"
IMAGE=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8-sig"))["image"])' "$JOB") || refuse "no image in $JOB"
PY=$(grep -oE 'py(thon)?-?3\.[0-9]+' <<< "$IMAGE" | grep -oE '3\.[0-9]+' | head -1); PY=${BARE_PYTHON:-${PY:?the image name does not say its Python; give BARE_PYTHON=3.x}}
TORCH=$(grep -oE 'pytorch:[0-9]+\.[0-9]+\.[0-9]+' <<< "$IMAGE" | cut -d: -f2)
command -v "python$PY" > /dev/null || refuse "python$PY, which the image has, is not installed here"
V=$WORK/python; [ -x "$V/bin/python3" ] || { "python$PY" -m venv "$V" && { [ -z "$TORCH" ] || "$V/bin/pip" install -q "torch==$TORCH" numpy --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple; }; } > "$WORK/venv.log" 2>&1 || refuse "the image's Python and torch ($WORK/venv.log)"
B=$WORK/bin; rm -rf "$B" "$WORK/drive" "$WORK/scratch" "$WORK/reached.txt" "$WORK/logs"; mkdir -p "$B" "$WORK/drive" "$WORK/scratch" "$WORK/logs"; touch "$WORK/reached.txt" "$WORK/programs.txt"
[ ! -f "$KIT/bare/programs.txt" ] || grep -vE '^\s*(#|$)' "$KIT/bare/programs.txt" > "$WORK/programs.txt"; [ ! -f "$KIT/bare/standin.py" ] || cp "$KIT/bare/standin.py" "$WORK/standin.py"
cat > "$B/python3" <<S
#!/bin/bash
f=\${1##*/}
if [ "\${1:-}" = -c ] && [[ "\${2:-}" == *torch*cuda* ]]; then echo "stand-in: a card test passed"; exit 0; fi
if [ -n "\$f" ] && grep -qxF -- "\$f" "$WORK/programs.txt"; then echo "\$f" >> "$WORK/reached.txt"; exec "$V/bin/python3" "$WORK/standin.py" "\$@"; fi
exec "$V/bin/python3" "\$@"
S
cp "$B/python3" "$B/python"; printf '#!/bin/bash\nexec "%s/bin/python3" -m pip "$@"\n' "$V" > "$B/pip"
# minVcpu, minRam and rates in the job file are for one card: a pod with gpuCount cards has that many times as much
read -r CPU RAM DISK CARDS < <(python3 -c 'import json, sys; j = json.load(open(sys.argv[1], encoding="utf-8-sig")); n = int(j.get("gpuCount") or 1); print(n * (j.get("minVcpu") or 8), n * (j.get("minRam") or 32), j.get("disk") or 100, n)' "$JOB")
printf '#!/bin/bash\necho %s\n' "$CPU" > "$B/nproc"
cat > "$B/df" <<S
#!/bin/bash
[[ "\$*" == *output=avail* ]] && { echo Avail; echo ${DISK}G; exit; }; exec /usr/bin/df "\$@"
S
cat > "$B/nvidia-smi" <<'S'
#!/bin/bash
u=" MiB"; [[ "$*" == *nounits* ]] && u=""; q=$(grep -oE 'query-gpu=[^ ]+' <<< "$*" | cut -d= -f2); [ -n "$q" ] || { echo "a stand-in card"; exit; }
IFS=, read -ra F <<< "$q"; for ((i = 0; i < BARE_COUNT; i++)); do o=""; for f in "${F[@]}"; do case $f in name) v="BARE_CARD";; memory.total|memory.free) v="BARE_MIB$u";; memory.used) v="0$u";; index) v=$i;; *) v=0;; esac; o+="${o:+, }$v"; done; echo "$o"; done
S
CARD=$(python3 -c 'import json, sys; j = json.load(open(sys.argv[1], encoding="utf-8-sig")); print((j.get("gpus") or ["a card"])[0])' "$JOB")
case $CARD in *6000*BLACKWELL*|*6000*Blackwell*) MIB=97887;; *B200*) MIB=183359;; *H200*) MIB=143771;; *H100*|*A100*80*) MIB=81559;; *L40*) MIB=46068;; *4090*|*3090*|*L4*|*A5000*) MIB=24564;; *5090*) MIB=32607;; *) MIB=48000;; esac
# process 1 here is this container's own, hours old, and would count as rented time; on a pod it is as old as the pod
printf '#!/bin/bash\ncase "$*" in *"etimes= -p 1") echo 60;; *) exec /usr/bin/ps "$@";; esac\n' > "$B/ps"
sed -i "s/BARE_CARD/$CARD/; s/BARE_MIB/$MIB/; s/BARE_COUNT/$CARDS/" "$B/nvidia-smi"; [ ! -d "$KIT/bare/bin" ] || cp "$KIT/bare/bin"/* "$B/"; chmod +x "$B"/*
printf 'MemTotal: %s kB\nMemFree: %s kB\nMemAvailable: %s kB\n' $((RAM * 1048576)) $((RAM * 1040000)) $((RAM * 1040000)) > "$WORK/meminfo"; rm -rf "$WORK/none"; mkdir -p "$WORK/none"
# what the pod gets from pod-run.mjs: the job's env, RATE_USD_H, DRIVER_CAP_USD, DRIVER_CAP_MIN, the pod's id, and HF_TOKEN when the job asks for it (here a word that opens nothing).
# The names of a proxy and its certificates are passed on, because this machine may need them to reach the internet at all
python3 - "$JOB" "$WORK" "$KIT" <<'P'
import json, os, re, sys
j = json.load(open(sys.argv[1], encoding="utf-8-sig")); w = sys.argv[2]; n = re.sub("^bob-", "", j["name"]); d = f"/workspace/pods/{n}" if j.get("networkVolume") else "/workspace"
e = {k: str(v) for k, v in (j.get("env") or {}).items()}; e.update(RATE_USD_H=str(round(int(j.get("gpuCount") or 1) * float((j.get("rates") or {}).get((j.get("gpus") or [""])[0], 2)), 4)), DRIVER_CAP_USD=str(j.get("capUsd", "")), DRIVER_CAP_MIN=str(j.get("capMin", "")), RUNPOD_POD_ID="bare-start")
if j.get("networkVolume"): e["KC_FAKE_DEVICE"] = "bare-start-drive"  # the drive's stand-in is a folder on this machine's one disk; on a pod it is another device
if j.get("hfToken"): e["HF_TOKEN"] = "bare-start-opens-nothing"
for k, v in os.environ.items():
    if re.fullmatch(r"(?i)(https?|no|all)_proxy|ssl_cert_file|requests_ca_bundle|curl_ca_bundle|pip_cert|git_ssl_cainfo", k) or re.fullmatch(r"GIT_CONFIG_\w+", k): e.setdefault(k, v)
e.update(PATH=f"{w}/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", HOME="/root", LANG="C.UTF-8")
open(f"{w}/env", "wb").write(b"\0".join(f"{k}={v}".encode() for k, v in e.items())); open(f"{w}/dir", "w").write(d); open(f"{w}/run.sh", "w").write(f"cd {d}/kit && {{ {j['run']}\n}}\n")
P
[ -s "$WORK/run.sh" ] || refuse "$JOB has no run line this can use"
note running "" "" $$ "$PY"
top=$(basename "$KIT"); rm -rf "$WORK/up"; mkdir -p "$WORK/up"; cp -r "$KIT" "$WORK/up/$top"; find "$WORK/up" \( -name __pycache__ -o -name .pytest_cache \) -prune -exec rm -rf {} +
tar -C "$WORK/up" -czf "$WORK/rest.tgz" "$top"; export KIT WORK V
unshare -m bash -c '
mount --make-rprivate / && mkdir -p /workspace /scratch /root/.ssh && mount --bind "$WORK/drive" /workspace && mount --bind "$WORK/scratch" /scratch && mount -t tmpfs none /root/.ssh && mount --bind "$WORK/meminfo" /proc/meminfo && mount --bind "$WORK/none" /sys/fs/cgroup || exit 97
[ ! -x /usr/sbin/sshd ] || mount --bind /bin/true /usr/sbin/sshd; [ ! -x /usr/bin/ssh-keygen ] || mount --bind /bin/true /usr/bin/ssh-keygen
d=$(cat "$WORK/dir"); mkdir -p "$d/kit"; cp "$WORK/rest.tgz" "$d/kit/"; tar -C "$d/kit" -xzf "$WORK/rest.tgz"
[ ! -f "$KIT/bare/seed.py" ] || "$V/bin/python3" "$KIT/bare/seed.py" "$KIT" > "$WORK/seed.log" 2>&1 || { tail -5 "$WORK/seed.log"; exit 96; }
mapfile -d "" -t E < "$WORK/env"; sleep() { :; }
env -i "${E[@]}" bash "$WORK/run.sh" > "$WORK/logs/console.log" 2>&1; echo $? > "$WORK/rc"
' &
ns=$!; t0=$(date +%s); while kill -0 $ns 2> /dev/null; do sleep 5; if grep -qsr HOLD20 "$WORK/drive" --include=hold.txt; then pkill -TERM -P $ns; kill $ns 2> /dev/null; break; fi; [ $(($(date +%s) - t0)) -lt "${BARE_SECS:-5400}" ] || { pkill -TERM -P $ns; kill $ns; refuse "not done after ${BARE_SECS:-5400} s"; }; done; wait $ns; nrc=$?
[ $nrc != 96 ] || refuse "bare/seed.py ($WORK/seed.log)"; [ $nrc != 97 ] || refuse "its own mounts could not be made"
find "$WORK/drive" -name '*.log' -size -20M -exec sh -c 'cp "$1" "$2/$(echo "$1" | md5sum | cut -c1-6)-$(basename "$1")"' _ {} "$WORK/logs" \;
rc=$(cat "$WORK/rc" 2> /dev/null || echo "none (the run line gave up)")
F=$(grep -rnE 'Traceback|SyntaxError|ModuleNotFoundError|KeyError|unbound variable|command not found|No such file or directory|syntax error|PRELAUNCH REFUSED|SAFETY REFUSED|(^| )[A-Z0-9 ]*(FAILED|STOPPED)[ :]' "$WORK/logs" | grep -vE '/usr/sbin/sshd: No such file|:r[0-9]+ [A-Za-z0-9_.-]+ +fail +[0-9.]+s check failed: Traceback' | head -8)  # the way in for our own laptop, which this machine need not have; and goal_jobs.py's own verdict line on a made-up answer its check could not read (Dec 27)
[ -z "$F" ] || { echo "$F" | cut -c1-300; tail -n 6 "$(ls -t "$WORK"/logs/* | head -1)" | cut -c1-300; refuse "a fault in its logs (above)"; }
[ "$rc" = 0 ] || { tail -n 12 "$WORK/logs/console.log" | cut -c1-300; refuse "the run line ended with $rc"; }
M=$(sort -u "$WORK/programs.txt" | comm -23 - <(sort -u "$WORK/reached.txt")); [ -z "$M" ] || refuse "never reached: $(echo $M)"
note passed "" "$(python3 "$HERE/bare_check.py" fingerprint "$KIT")" $$ "$PY"
echo "BARE START PASSED on Python $PY, $(sort -u "$WORK/reached.txt" | wc -l) card programs reached with made-up results, $(( ($(date +%s) - t0) / 60 )) min. Logs: $WORK/logs"
