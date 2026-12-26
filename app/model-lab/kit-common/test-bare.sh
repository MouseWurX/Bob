#!/usr/bin/env bash
# kit-common/test-bare.sh (Dec 25 2026): bare_check.py and bare_start.sh against the faults that stopped Hy4.1's kit on a paid pod. Linux, as root, about half a minute, no GPU, no network.
set -uo pipefail
KC=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; n=0; bad=0; PYV=$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')
ok() { n=$((n + 1)); if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=$((bad + 1)); fi; }
kit() {  # kit NAME: a small kit that is all right
  local k=$T/$1/k; mkdir -p "$k/bare"
  printf '%s\n' 'set -uo pipefail; K=$(cd "$(dirname "$0")" && pwd); mkdir -p "${OUT:?}"' 'export ROWS=${ROWS:-7}' '[ "$(nproc)" = 24 ] && [ "$(awk "/^MemTotal/ {print \$2}" /proc/meminfo)" = 197132288 ] || { echo "RUN FAILED: not the pod"; exit 1; }' \
    'python3 "$K/list.py" > "$OUT/list.txt" || { echo "RUN FAILED: list"; exit 1; }' 'python3 "$K/oncard.py" "$OUT" && [ -s "$OUT/scores.txt" ] || { echo "RUN FAILED: scores"; exit 1; }' 'echo "RUN DONE"' > "$k/a.sh"
  printf 'import os\nprint(int(os.environ["ROWS"]))\n' > "$k/list.py"; printf 'raise SystemExit("no card")\n' > "$k/oncard.py"
  echo oncard.py > "$k/bare/programs.txt"; printf 'import sys\nopen(sys.argv[2] + "/scores.txt", "w").write("1")\n' > "$k/bare/standin.py"; printf 'open("/workspace/from-an-earlier-run", "w").write("x")\n' > "$k/bare/seed.py"
  printf '{"name": "bob-t", "image": "x/py%s", "gpus": ["NVIDIA RTX PRO 6000 Blackwell Server Edition"], "minRam": 188, "minVcpu": 24, "networkVolume": {"id": "x"}, "run": "{ tar -xzf rest.tgz && [ -s /workspace/from-an-earlier-run ] && OUT=/workspace/o bash k/a.sh > /workspace/pods/t/run.log 2>&1; } || { echo HOLD20 >> /workspace/pods/t/hold.txt; sleep 1200; false; }"}' "$PYV" > "$T/$1/job.json"
}
go() { bash "$KC/bare_start.sh" "$T/$1/k" "$T/$1/job.json" "$T/$1/w" > "$T/$1/said" 2>&1; }
says() { grep -q -- "$2" "$T/$1/said"; }
rec() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import bare_check; b = bare_check.record(sys.argv[2]); print(b); sys.exit(1 if b else 0)' "$KC" "$1" > "$T/rec" 2>&1; }
if [ "$(id -u)" = 0 ] && unshare -m true 2> /dev/null; then
  kit good; ROWS=9 go good; ok "a kit that brings everything itself passes" 'says good "BARE START PASSED" && rec "$T/good/k"'
  ok "nothing of it is left on this machine" '[ ! -e /workspace/from-an-earlier-run ]'
  echo "# a word" >> "$T/good/k/list.py"; ok "a kit changed after its bare start is refused" '! rec "$T/good/k" && grep -q "changed after" "$T/rec"'
  kit four; sed -i 's/"minRam": 188, "minVcpu": 24/"minRam": 47, "minVcpu": 6, "gpuCount": 4, "rates": {"NVIDIA RTX PRO 6000 Blackwell Server Edition": 0.5}/' "$T/four/job.json"
  sed -i '2i [ "$(nvidia-smi --query-gpu=index --format=csv,noheader | tr "\\n" " ")" = "0 1 2 3 " ] \&\& [ "$RATE_USD_H" = 2.0 ] || { echo "RUN FAILED: not four cards"; exit 1; }' "$T/four/k/a.sh"
  go four; ok "a pod with four cards has four times the memory, cores and price of one" 'says four "BARE START PASSED"'
  kit var; sed -i 's/export ROWS/ROWS/' "$T/var/k/a.sh"; ROWS=9 go var; ok "a variable set but not exported is refused, though this shell has it" 'says var "without exporting" && ! rec "$T/var/k"'
  kit hidden; sed -i 's/export ROWS=.*/true/' "$T/hidden/k/a.sh"; ROWS=9 go hidden; ok "a variable only this shell has is found by the start itself" 'says hidden "KeyError" && ! rec "$T/hidden/k"'
  kit module; echo 'import a_package_nobody_installed' >> "$T/module/k/list.py"; go module; ok "a package the image lacks is found, and the hold line does not hold us" 'says module "ModuleNotFoundError" && ! rec "$T/module/k"'
  kit skip; sed -i 's/^python3 "$K\/oncard.py".*/true/' "$T/skip/k/a.sh"; go skip; ok "a kit that never reaches its card program is refused" 'says skip "never reached: oncard.py"'
  kit lost; sed -i 's/"networkVolume"/"fetch": ["t-out"], "networkVolume"/' "$T/lost/job.json"; go lost; ok "a job that would leave its results on the pod is refused before the start" 'says lost "nothing in it comes home" && ! rec "$T/lost/k"'
else echo "skip the starts themselves: they need Linux and root"; fi
kit fs; printf 'import os\nprint(f"{os.environ.get("HOME", 1)}")\n' > "$T/fs/k/late.py"; ok "a line only Python 3.12 can read is refused" '! python3 "$KC/bare_check.py" "$T/fs/k" > /dev/null'
printf "import os\nprint(f\"{os.environ.get('HOME', 1)} {'a' + str({1: 2}[1]):>4} {{}}\")\n" > "$T/fs/k/late.py"; ok "the same with the other quotes passes" 'python3 "$KC/bare_check.py" "$T/fs/k" > /dev/null'
kit none; ok "a kit never started bare is refused" '! rec "$T/none/k" && grep -q "never started bare" "$T/rec"'
echo "{\"state\": \"running\", \"pid\": $$}" > "$T/none/k/bare-start.json"; ok "a start that only says it is running is refused" '! rec "$T/none/k"'
job() { printf '%s' "$2" > "$T/j.json"; python3 "$KC/job_check.py" $1 "$T/j.json" > "$T/jsaid" 2>&1; }
ok "a folder in fetch without liveOut is refused" '! job "" "{\"fetch\": [\"run.log\", \"d-out\"]}" && grep -q "(d-out)" "$T/jsaid"'
ok "the same with a slash at the end" '! job "" "{\"fetch\": [\"v1.5/\"]}"'
ok "a folder in fetch beside liveOut passes" 'job "" "{\"fetch\": [\"d-out\"], \"liveOut\": \"d-out\"}"'
ok "single files without liveOut pass" 'job "" "{\"fetch\": [\"pods/d/run.log\", \"d-out/a.tgz\"]}"'
PUB="ssh-ed25519 $(printf 'A%.0s' {1..68}) laptop"
ok "words in place of the ssh key pass before the launch" 'job "" "{\"env\": {\"TUNNEL_PUB\": \"set (laptop ssh public key)\"}}"'
ok "and are refused at the launch" '! job --launch "{\"env\": {\"TUNNEL_PUB\": \"set (laptop ssh public key)\"}}"'
ok "a run line that wants a key nobody gives is refused at the launch" '! job --launch "{\"run\": \"echo \$TUNNEL_PUB\"}"'
ok "a real key passes at the launch" 'job --launch "{\"env\": {\"TUNNEL_PUB\": \"$PUB\"}}"'
ok "a job without a tunnel passes at the launch" 'job --launch "{\"run\": \"bash a.sh\"}"'
[ $bad = 0 ] && echo "ALL $n BARE START CHECKS PASSED" || { echo "$bad of $n FAILED"; exit 1; }
