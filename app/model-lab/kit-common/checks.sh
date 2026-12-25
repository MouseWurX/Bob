# kit-common/checks.sh (Dec 24 2026): what a kit must know, on this pod and with this model, before it spends. safety.sh sources it.
# Why: the owner, Dec 24: "Our kit must make too many assumptions before proceeding". That day two runs ended for want of card memory at
# sizes no rehearsal had used, one planned from prices nobody had measured and went on after its gate said stop, and one was cut off
# two layers short because the laptop's cap was lower than the kit's own.
#   kc_pod_facts                   runs by itself in kc_safety_start: umask, /dev/zero, folders that take and run files, the laptop's cap
#   kc_pod_needs disk=180 ram=64 card=78000 mknod=1 cmd:nvcc 'py:jinja2>=3.1.6'     all at once, before any download
#   kc_ram_plan NAME MODEL 'BYTES' [MAX_PASSES]   the pod's memory against what a step holds, worked out from the model's own config, never from a number typed in
#   kc_card_proof NAME CMD...      the step that needs most card memory, at the run's real sizes, stopped after its first piece
#   kc_small_pass SCRIPT [ARGS]    the kit's own steps on the real model with KC_SMALL=1 (a piece or two of text, one file), before the real ones.
#                                  Every step of the plan must begin and end in it
#   kc_sweep_ok REF DIR PRICES     the prices were measured, every tensor has one or a reason, and they add up to real plans (part_sweep.py)
#   kc_lists_ok REF LIST...        each plan names every matrix of the model, checked right after planning and not an hour later
#   kc_parts_ok ARGS               for a kit that reads the model its own way: the count, from the model's files and the raw scores (proof.py count). Before any full run
#   kc_plan_ok ARGS                the same, and the plan has every part at a size it was tested at (proof.py plan). Right after planning
#   kc_round_ok ARGS               the same, and this exact plan beat the rivals' real files on kept-back text, code too (proof.py round). Right before the rounding
#   kc_state PATH...               what a new pod needs to go on from here. Copied to the rented drive ($KC_KEEP) as it changes and before the cap
# Any of them that fails ends the run through kc_stop. None of them has a key to go past it.

KC_CHECKS_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); KC_SWEEP=()

# --- the pod ---------------------------------------------------------------------------------------------------------------------------
# a program that isn't there, a folder that won't take a file: found in the first second, all of it in one message
kc_pod_facts() {
  local bad=() d f
  [ "${KC_SMALL:-0}" = 0 ] || bad+=("KC_SMALL is set at launch: only kc_small_pass sets it")
  umask 022   # what the pods have; our test boxes had 000, and a compiler then failed on the pod only
  [ "$(head -c 4 "${KC_DEV_ZERO:-/dev/zero}" 2>/dev/null | wc -c)" = 4 ] || bad+=("/dev/zero can't be read")
  { : > "${KC_DEV_NULL:-/dev/null}"; } 2>/dev/null || bad+=("/dev/null can't be written")
  for d in "${KC_ROOTS[@]}" ${W:+"$W"} "${TMPDIR:-/tmp}"; do
    mkdir -p "$d" 2>/dev/null; f=$d/.kc-try-$$
    if ! printf '#!/bin/sh\nexit 7\n' > "$f" 2>/dev/null; then bad+=("$d takes no files"); continue; fi
    [[ " ${KC_ROOTS[*]} " = *" $d "* ]] || { chmod +x "$f"; "$f" 2>/dev/null; [ $? = 7 ] || bad+=("$d does not run programs"); }
    rm -f "$f"
  done
  if [ -n "${KC_KEEP:-}" ]; then
    mkdir -p "$KC_KEEP" 2>/dev/null
    if ! ( : > "$KC_KEEP/.kc-try" ) 2>/dev/null; then bad+=("the drive $KC_KEEP takes no files")
    elif [ "$(kc_device "$KC_KEEP")" = "$(kc_device /)" ]; then bad+=("$KC_KEEP is on the pod's own disk, not on the rented drive: it would go with the pod"); fi
    rm -f "$KC_KEEP/.kc-try"
  fi
  [ ${#bad[@]} = 0 ] && return 0
  printf 'SAFETY REFUSED: %s\n' "${bad[@]}" | tee -a "$KC_OUT/safety.log"; return 1
}
kc_device() { [ -z "${KC_FAKE_DEVICE:-}" ] || { [ "$1" = / ] && echo root || echo "$KC_FAKE_DEVICE"; return; }; stat -c %d "$1"; }
# The laptop ends the pod at its own cap, whatever the kit is doing. Dec 24: $13 there, $15.50 here, two layers short, everything lost.
# The lower one counts, less what the last pack and its copy home take
kc_driver_cap() {
  local m=${KC_CAP_MARGIN_USD:-} new   # the laptop keeps its last 6 minutes for bringing things home; 8 here, whatever the pod costs
  [ -n "$m" ] || m=$(awk -v r="$KC_RATE" 'BEGIN { m = r * 8 / 60; printf "%.2f", m < 0.25 ? 0.25 : m }')
  [ -n "${DRIVER_CAP_USD:-}" ] || { kc_say "CAP: the launcher did not say where the laptop's own cap is (DRIVER_CAP_USD). If it is under \$$CAP_USD the run will be cut off"; return 0; }
  new=$(awk -v d="$DRIVER_CAP_USD" -v min="${DRIVER_CAP_MIN:-0}" -v r="$KC_RATE" -v c="$CAP_USD" -v m="$m" 'BEGIN { if (min > 0 && min / 60 * r < d) d = min / 60 * r; d -= m; if (d < c) printf "%.2f", d }')
  [ -z "$new" ] && return 0
  kc_say "CAP: the laptop ends this pod at \$$DRIVER_CAP_USD${DRIVER_CAP_MIN:+ or $DRIVER_CAP_MIN min}, before the kit's \$$CAP_USD. Working to \$$new"
  CAP_USD=$new; export CAP_USD
}
# kc_pod_needs WHAT=N...: disk (GB free for $W), ram (GB this pod may use), card (MiB on each card), free (MiB free on each card now), mknod=1,
# cmd:NAME and 'py:NAME>=1.2' (a pod image's own old packages have broken a step an hour in)
kc_pod_needs() {
  local a n v got bad=()
  for a in "$@"; do n=${a%%=*}; v=${a#*=}
    case $a in
      disk=*) got=$(df -B1G --output=avail "${W:-$KC_OUT}" | tail -1 | tr -dc 0-9); [ "$got" -ge "$v" ] || bad+=("disk: $got GB free, $v wanted");;
      ram=*) got=$(kc_ram_gb); [ "$got" -ge "$v" ] || bad+=("memory: $got GB, $v wanted");;
      card=*|free=*) got=$(nvidia-smi --query-gpu="memory.$([ "$n" = card ] && echo total || echo free)" --format=csv,noheader,nounits 2>/dev/null | sort -n | head -1)
        [ "${got:-0}" -ge "$v" ] || bad+=("card memory ($n): ${got:-no card} MiB, $v wanted");;
      mknod=*) got=$(mktemp -d); mknod "$got/zero" c 1 5 2>/dev/null && [ "$(head -c 4 "$got/zero" 2>/dev/null | wc -c)" = 4 ] || bad+=("this pod can't make device files (mknod)"); rm -rf "${got:?}";;
      cmd:*) command -v "${a#cmd:}" > /dev/null || bad+=("${a#cmd:} is not installed");;
      py:*) got=$(python3 - "${a#py:}" 2>&1 <<'PY'
import sys
from importlib.metadata import PackageNotFoundError, version
try:
    from packaging.requirements import Requirement
except ImportError:
    from pip._vendor.packaging.requirements import Requirement
r = Requirement(sys.argv[1])
try:
    v = version(r.name)
except PackageNotFoundError:
    sys.exit(f"{r.name} is not installed")
if not r.specifier.contains(v, prereleases=True):
    sys.exit(f"{r.name} is {v}, {r.specifier} wanted")
PY
        ) || bad+=("python: ${got##*$'\n'}");;
      *) bad+=("kc_pod_needs: what is $a?");;
    esac
  done
  [ ${#bad[@]} = 0 ] && { kc_say "POD: has what the kit needs ($*)"; return 0; }
  kc_stop "THIS POD WON'T DO: $(printf '%s; ' "${bad[@]}")"
}
kc_ram_gb() {
  local all lim; all=$(awk '/^MemTotal/ { print int($2 / 1048576) }' "${KC_MEMINFO:-/proc/meminfo}")
  lim=$(cat "${KC_MEM_MAX:-${KC_CGROUP:-/sys/fs/cgroup}/memory.max}" 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null)
  [[ "$lim" =~ ^[0-9]+$ ]] && lim=$((lim / 1073741824)) && [ "$lim" -lt "$all" ] && all=$lim
  echo "$all"
}

# kc_ram_plan NAME MODEL_DIR 'BYTES' [MAX_PASSES]: BYTES is a sum in the names of the model's config.json (hidden_size, num_hidden_layers, ...; a text_config's
# too) and `passes`. Dec 24: the Hy4.1 plans kit had the width typed in as 1536; it is 3072, so it planned half of what it took. The width is also held
# against the weights themselves. Sets KC_PASSES to the fewest that fit in KC_RAM_MAX percent (85) of what this pod may still take (its cgroup, not
# free, which shows the whole machine), or ends the run
kc_ram_plan() {
  local got; got=$(python3 - "$1" "$2" "$3" "${4:-1}" "$(kc_ram_left_mb)" "${KC_RAM_MAX:-85}" 2>&1 <<'PY'
import glob, json, os, struct, sys
name, model, want, most, left, share = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])
c = json.load(open(os.path.join(model, "config.json")))
have = {k: v for d in (c, c.get("text_config") or {}) for k, v in d.items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
for f in sorted(glob.glob(os.path.join(model, "*.safetensors"))):
    with open(f, "rb") as h:
        head = json.loads(h.read(struct.unpack("<Q", h.read(8))[0]))
    for n, t in head.items():
        if n.endswith("embed_tokens.weight") and "hidden_size" in have and t["shape"][-1] != have["hidden_size"]:
            sys.exit(f"config.json says hidden_size {have['hidden_size']}, {n} is {t['shape'][-1]} wide")
code = compile(want, name, "eval")
unknown = [n for n in code.co_names if n not in have and n != "passes"]
if unknown:
    sys.exit(f"the model's config has no {', '.join(unknown)}")
if not set(code.co_names) - {"passes"}:
    sys.exit("the sum uses nothing from the model's config: a typed-in size is what went wrong before")
room = left * share / 100
for passes in range(1, most + 1):
    need = eval(code, {"__builtins__": {}}, {**have, "passes": passes}) / 1048576
    if need <= room:
        print(passes, f"{name} takes about {need / 1024:.1f} GB in {passes} pass{'es' * (passes > 1)}; this pod has {left / 1024:.1f} GB left"); break
else:
    sys.exit(f"{name} takes about {need / 1024:.1f} GB even in {most} pass{'es' * (most > 1)}; this pod has {left / 1024:.1f} GB left and {share}% of it may be planned with")
PY
  ) || kc_stop "MEMORY: ${got##*$'\n'}"
  KC_PASSES=${got%% *}; export KC_PASSES; kc_say "MEMORY: ${got#* }"
}
# MB this pod may still take: its limit less what its programs hold (files the system keeps in memory can go)
kc_ram_left_mb() {
  local d=${KC_CGROUP:-/sys/fs/cgroup} cur file free; free=$(awk '/^MemAvailable/ { print int($2 / 1024) }' "${KC_MEMINFO:-/proc/meminfo}")
  cur=$(cat "$d/memory.current" 2>/dev/null || cat "$d/memory/memory.usage_in_bytes" 2>/dev/null)
  file=$(awk '$1 == "inactive_file" || $1 == "total_inactive_file" { print $2; exit }' "$d/memory.stat" "$d/memory/memory.stat" 2>/dev/null)
  cur=$(( $(kc_ram_gb) * 1024 - (${cur:-0} - ${file:-0}) / 1048576 ))
  echo $((cur < free ? cur : free))
}

# --- card memory -----------------------------------------------------------------------------------------------------------------------
# kc_card_proof NAME CMD...: the real model, the real sizes, stopped after the first piece (hess_hf.py --try-card). A small rehearsal says
# nothing about this. A program that prints "PEAK n of m MiB" is believed (torch keeps memory it no longer uses, which nvidia-smi counts);
# otherwise the card is read every second. Over KC_CARD_MAX percent (92) counts as not fitting: the later pieces are never all alike
kc_card_proof() {
  [ "${KC_SMALL:-0}" = 1 ] && return 0   # the small pass is no proof of size
  local name=$1 log peak=0 of=0 p rc x; shift; log=$KC_OUT/card-$name.log
  "$@" > "$log" 2>&1 & p=$!
  while kill -0 "$p" 2>/dev/null; do
    while IFS=', ' read -r x rc; do [ "${x:-0}" -gt "$peak" ] && { peak=$x; of=$rc; }; done < <(nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null)
    sleep "${KC_CARD_TICK:-1}"
  done
  wait "$p"; rc=$?
  x=$(grep -aoE 'PEAK [0-9]+ of [0-9]+ MiB' "$log" | sort -k2 -n | tail -1); [ -n "$x" ] && read -r _ peak _ of _ <<< "$x"
  [ $rc = 0 ] || { tail -4 "$log"; kc_stop "CARD: $name does not run at its real size (exit $rc, most seen $peak of $of MiB, card-$name.log)"; }
  [ "$of" -gt 0 ] || kc_stop "CARD: nobody can say how much card memory $name took (no PEAK line, no nvidia-smi)"
  [ $((peak * 100)) -le $((of * ${KC_CARD_MAX:-92})) ] || kc_stop "CARD: $name takes $peak of $of MiB on its first piece, over ${KC_CARD_MAX:-92}%: too close. Fewer pieces, or a bigger card"
  kc_say "CARD: $name takes $peak of $of MiB at its real size"
}

# --- every step once, small, on the real model ----------------------------------------------------------------------------------------
# kc_small_pass SCRIPT [ARGS]: runs the kit's own script with KC_SMALL=1, its results in $OUT/small and its work in $W/small. The kit uses KC_SMALL to
# cut pieces, files and sizes, never to skip a step, and takes the downloaded model from $W. Nothing it measured may be used.
# Afterwards every step the small pass planned has to be done, up to the first check that wants every test: a few tests don't get past it, not even
# here, so the small pass ends there. What comes after is tried at home, with every test, on a tiny model
kc_small_pass() {
  [ "${KC_SMALL:-0}" = 1 ] && return 0
  local o=$KC_OUT/small w=${W:?}/small t0 rc left steps=$KC_OUT/small/.kc-steps; t0=$(date +%s)
  rm -rf "${o:?}" "${w:?}"; mkdir -p "$o" "$w"; : > "$steps"
  kc_say "SMALL PASS: every step once, on the real model"
  KC_SMALL=1 OUT=$o KC_BIG_W=$W W=$w KC_STEPS=$steps KC_KEEP='' bash "$@" > "$o/small.log" 2>&1; rc=$?
  [ $rc = 0 ] || { tail -5 "$o/small.log"; kc_stop "SMALL PASS: failed (exit $rc) after $(( $(date +%s) - t0 )) s, before anything expensive (small/small.log)"; }
  [ -s "$steps" ] || kc_stop "SMALL PASS: it planned no steps, so it proves nothing"
  [ -s "$o/.kc-small-end" ] && { left=$(awk -F'\t' '$4 == "todo" { printf "%s ", $1 }' "$steps")
    rm -rf "${w:?}"; kc_say "SMALL PASS: ran up to $(cat "$o/.kc-small-end"), which rightly refused a few tests, $(( $(date +%s) - t0 )) s. Not tried on this pod: ${left:-nothing}"; return 0; }
  left=$(awk -F'\t' '$4 == "todo" { printf "%s ", $1 }' "$steps")
  [ -z "$left" ] || kc_stop "SMALL PASS: it never came to: $left"
  rm -rf "${w:?}"; kc_say "SMALL PASS: every step ran, $(( $(date +%s) - t0 )) s"
}

# a check that wants every test said no in the small pass, as it must: end the small pass, well
kc_small_end() { [ "${KC_SMALL:-0}" = 1 ] || return 0; echo "$1" > "${OUT:-$KC_OUT}/.kc-small-end"; kc_say "SMALL PASS: $1 refuses a small pass's tests, as it must"; exit 0; }

# --- prices and plans ------------------------------------------------------------------------------------------------------------------
# $TP is WickTrim's src/wicktrim/scripts at a pinned commit
kc_sweep_ok() {
  local ref=$1 im=$2 dir=$3 prices=$4
  [ -s "$dir/report.tsv" ] && cp "$dir/report.tsv" "$KC_OUT/sweep-report.tsv"
  python3 "${TP:?}/part_sweep.py" require --ref "$ref" --imatrix "$im" --dir "$dir" --prices "$prices" 2>&1 | tee -a "$KC_OUT/sweep.txt"
  local rc=${PIPESTATUS[0]}
  [ "$rc" = 0 ] || kc_small_end kc_sweep_ok
  [ "$rc" = 0 ] || kc_stop "PRICES: not measured, not complete, or they don't add up to real plans (sweep.txt). No plan is made from them"
  KC_SWEEP=(--imatrix "$im" --dir "$dir" --prices "$prices")   # kc_lists_ok: no size a part was never tested at, no plan squeezed harder than those the check measured
  kc_say "PRICES: every part tested alone at every size, and they add up"
}
kc_lists_ok() {
  local ref=$1 l; shift; [ $# -gt 0 ] || kc_stop "PLANS: kc_lists_ok got no list"
  [ ${#KC_SWEEP[@]} -gt 0 ] || kc_stop "PLANS: kc_sweep_ok comes first"
  for l in "$@"; do
    python3 "${TP:?}/part_sweep.py" cover --ref "$ref" --lines "$l" "${KC_SWEEP[@]}" 2>&1 | tee -a "$KC_OUT/lists.txt"
    [ "${PIPESTATUS[0]}" = 0 ] || kc_stop "PLANS: $l is not a plan for this model (lists.txt)"
  done
}

# A kit whose own program reads the model writes three plain tables (proof.py says which); these look at the model's files and the raw scores again each time.
kc_proof() {
  local what=$1; shift
  python3 "$KC_CHECKS_DIR/proof.py" "$what" "$@" 2>&1 | tee -a "$KC_OUT/parts-check.txt"
  [ "${PIPESTATUS[0]}" = 0 ] && return 0
  kc_small_end "kc_proof $what"; kc_stop "PARTS CHECK, $what: no (parts-check.txt)"
}
kc_parts_ok() { kc_proof count "$@"; }
kc_plan_ok() { kc_proof plan "$@"; }
kc_round_ok() { kc_proof round "$@"; }

# --- going on after the cap -----------------------------------------------------------------------------------------------------------
# kc_state PATH...: files or folders. Every KC_STATE_SECS (300), and once more before the cap or on any exit, what is new goes to $KC_KEEP/state, each
# file whole or not at all (write to NAME.part and rename, as every tool here does). budget.sh keeps the time that takes free. A kit starts with kc_state_back
kc_state() {
  [ -n "${KC_KEEP:-}" ] || kc_stop "STATE: KC_KEEP is not set (a folder on the rented drive), so a run cut off at the cap would start from nothing"
  local p; for p in "$@"; do printf '%s\n' "$p" >> "$KC_OUT/.kc-state"; done; sort -u -o "$KC_OUT/.kc-state" "$KC_OUT/.kc-state"
}
# the files not yet on the drive in this shape: PATH <tab> bytes
kc_state_new() {
  local p f to; [ -s "$KC_OUT/.kc-state" ] || return 0
  while IFS= read -r p; do [ -e "$p" ] || continue
    find "$p" -type f ! -name '*.part' ! -name '*.tmp*' -printf '%p\t%s\n' 2>/dev/null
  done < "$KC_OUT/.kc-state" | while IFS=$'\t' read -r p f; do
    to=$KC_KEEP/state$p; { [ "$(stat -c %s "$to" 2>/dev/null)" = "$f" ] && [ "$(stat -c %Y "$p")" -le "$(stat -c %Y "$to")" ]; } || printf '%s\t%s\n' "$p" "$f"
  done
}
# seconds the output not yet packed takes on its way home, at KC_HOME_MBS (8 MB/s, the pod's web door). A big last file gets its time kept free too
kc_home_secs() {
  local since=$KC_OUT.live/.mark; [ -e "$since" ] || since=$KC_OUT/.kc-start
  [ -n "${DRIVER_CAP_USD:-}" ] && [ -e "$since" ] || { echo 0; return; }
  find "$KC_OUT" -type f -newer "$since" ! -name '*.kld' ! -name '*.kld.part' ! -name '*.tmp.*' -printf '%s\n' 2>/dev/null | awk -v r="${KC_HOME_MBS:-8}" '{ s += $1 } END { printf "%.0f", s / 1048576 / r }'
}
kc_state_secs() { kc_state_new | awk -F'\t' -v r="$(cat "$KC_OUT/.kc-state-rate" 2>/dev/null || echo 80)" '{ s += $2 } END { printf "%.0f", s / 1048576 / r * 1.3 }'; }
kc_state_save() {
  [ -n "${KC_KEEP:-}" ] && [ -s "$KC_OUT/.kc-state" ] || return 0
  ( flock 7; local p b to n=0 sum=0 t0; t0=$(date +%s%N)
    while IFS=$'\t' read -r p b; do to=$KC_KEEP/state$p; mkdir -p "$(dirname "$to")"
      if cp -p "$p" "$to.part" && [ "$(stat -c %s "$to.part")" = "$b" ]; then mv -f "$to.part" "$to"; n=$((n + 1)); sum=$((sum + b))
      else rm -f "$to.part"; echo "$(date -u +%FT%TZ) WARNING: $p is not on the drive (it changed, or the drive is full); next time again" >> "$KC_OUT/safety.log"; fi
    done < <(kc_state_new)
    [ $n -gt 0 ] || exit 0
    [ $sum -gt 268435456 ] && awk -v b=$sum -v t=$(( $(date +%s%N) - t0 )) 'BEGIN { r = b / 1048576 / (t / 1e9); printf "%.1f\n", r < 1 ? 1 : r }' > "$KC_OUT/.kc-state-rate"
    echo "$(date -u +%FT%TZ) $n files, $((sum / 1048576)) MB to $KC_KEEP/state" >> "$KC_OUT/state.txt"
  ) 7> "$KC_OUT/.kc-state.lock"
}
kc_state_back() {  # what an earlier pod left on the drive, put where it was. Newer files here stay
  [ -d "${KC_KEEP:-/nowhere}/state" ] || return 0
  find "$KC_KEEP/state" -name '*.part' -delete; cp -rpu "$KC_KEEP/state/." / && kc_say "STATE: going on from what the drive holds ($(du -sh "$KC_KEEP/state" | cut -f1))" || kc_stop "STATE: the drive's files could not be put back"
}
