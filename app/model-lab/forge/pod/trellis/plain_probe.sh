# plain_probe.sh (Dec 22 2026, Glimmer full run): sourced by wick-moe.sh and wick-nano.sh. plain_probe SRC FRAME [quantize
# options...] quantizes PROBE_N single layers (spread over the layers the drift tables cover) to PROBE_TYPE, the rest as the
# frame, reads each one's KLD on the same base as the run's KLD, and stops the run (fail) when plain_probe.py finds the
# tables mis-rank layers. Uses the caller's B IM GAPS W OUT TP P REF TE JOBS say fail step. PROBE=0 skips it;
# PROBE_FORCE=1 records a mismatch and goes on.
plain_probe() {
  local src=$1 frame=$2; shift 2
  [ "${PROBE:-1}" = 0 ] && { say "probe: skipped (PROBE=0)"; return 0; }
  local t=${PROBE_TYPE:-IQ2_XXS} L ls rx po=$OUT/probe pf
  ls=$(python3 "$TP/plain_probe.py" --pick "${PROBE_N:-4}" --err "$W"/plain/err-*.tsv) || fail "probe: pick layers"
  step "probe: real KLD of single layers at $t ($ls) against the drift tables"
  mkdir -p "$po"
  KLD_BASE="$KLD_PROBE_BASE" bash "$P/kld_check.sh" "$REF" "$TE" "$po" "$B/llama-perplexity" "FRAME=$frame" > "$OUT/probe-kld.log" 2>&1 || fail "probe: frame KLD"
  for L in $ls; do
    grep -q "^PROBE-$L	" "$po/kld.tsv" 2>/dev/null && continue
    pf=$W/probe-$L.gguf
    rx=$(python3 "$TP/plain_probe.py" --regex "$L" --err "$W"/plain/err-*.tsv) || fail "probe: layer $L pattern"
    "$B/llama-quantize" --allow-requantize --imatrix "$IM" "${GAPS[@]}" --tensor-type "$rx=${t,,}" "$@" "$src" "$pf" Q8_0 "$JOBS" > "$OUT/probe-quant-$L.log" 2>&1 || fail "probe: quantize layer $L"
    KLD_BASE="$KLD_PROBE_BASE" bash "$P/kld_check.sh" "$REF" "$TE" "$po" "$B/llama-perplexity" "PROBE-$L=$pf" >> "$OUT/probe-kld.log" 2>&1 || fail "probe: KLD layer $L"
    rm -f "$pf"
  done
  python3 "$TP/plain_probe.py" --err "$W"/plain/err-*.tsv --kld "$po/kld.tsv" --type "$t" --layers "$ls" --limit "${PROBE_LIMIT:-8}" --out "$OUT/probe.txt" | tee -a "$S"
  case ${PIPESTATUS[0]} in
    0) return 0;;
    2) [ "${PROBE_FORCE:-0}" = 1 ] && { say "probe: mismatch recorded, going on (PROBE_FORCE=1)"; return 0; }; fail "probe: the drift tables mis-rank layers (probe.txt)";;
    *) fail "probe: check";;
  esac
}
