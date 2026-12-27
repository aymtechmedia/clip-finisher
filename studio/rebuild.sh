#!/bin/bash
# Rebuild the page of every framed clip after an engine change. Four at a time; about 15 seconds for 17 pages.
cd "$(dirname "$0")/.." || exit 1
PY="${CLIP_PY:-$PWD/.venv/bin/python}"; [ -x "$PY" ] || PY="$HOME/.pyenv/versions/clip-extractor-env/bin/python"; n=0
for p in work/*/*/assets/plate.mp4 work/*/*/plate.mp4; do
  [ -f "$p" ] || continue
  d="${p%/plate.mp4}"; d="${d%/assets}"; w="$(dirname "$d")"; s="$(basename "$d")"; a=""
  case "$s" in *-wide) a="--wide"; s="${s%-wide}";; blackout|halo) continue;; esac
  [ -f "$w/plan.json" ] || continue
  ( "$PY" scripts/build.py "$w" "$w/plan.json" "$s" $a >/dev/null 2>"/tmp/cf-build-$$-$n" || { echo "FAILED $w $s $a"; tail -2 "/tmp/cf-build-$$-$n"; }; rm -f "/tmp/cf-build-$$-$n" ) &
  n=$((n+1)); [ $((n%4)) = 0 ] && wait
done; wait; echo "$n pages"
