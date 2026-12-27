#!/bin/bash
# Steps 2 to 5 for one clip: frame and grade, build, render, check the sound. Heavy steps wait in aq when it is installed.
# finish.sh <work-dir> <plan.json> [style ...]      default: marquee tower premiere poster
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${CLIP_PY:-$ROOT/.venv/bin/python}"; [ -x "$PY" ] || PY="$HOME/.pyenv/versions/clip-extractor-env/bin/python"
HF="$(grep -oE 'hyperframes@[0-9.]+' "$ROOT/studio/server.ts" | head -1)"
queued() { if command -v aq >/dev/null; then aq run "$@"; else while [ "$1" != -- ]; do shift; done; shift; "$@"; fi; }   # aq is a job queue some computers have
WORK="$(cd "$1" && pwd)"; PLAN="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift 2
STYLES=("$@"); [ ${#STYLES[@]} -gt 0 ] || STYLES=(marquee tower premiere poster)
NAME="$(basename "$WORK")"
mkdir -p "$ROOT/out"

export PY ROOT WORK
queued -p clip-finisher -n "$NAME framing" -w 4 -- bash -c \
  'pids=(); for s in "$@"; do "$PY" "$ROOT/scripts/plates.py" "$WORK" "$s" & pids+=($!); done; for p in "${pids[@]}"; do wait "$p"; done' _ "${STYLES[@]}"

FILES=()
for s in "${STYLES[@]}"; do
  "$PY" "$ROOT/scripts/build.py" "$WORK" "$PLAN" "$s"
  FILES+=("$ROOT/out/$NAME-$s.mp4")
  (cd "$WORK/$s" && queued -p clip-finisher -n "$NAME $s render" -w 4 -- \
    npx --yes "$HF" render . -q delivery -o "$ROOT/out/$NAME-$s.mp4" </dev/null >"$WORK/$s.log" 2>&1) \
    || { tail -20 "$WORK/$s.log"; exit 1; }
done
for f in "${FILES[@]}"; do      # film grain makes huge files: squeeze anything over 60 MB
  if [ "$(stat -f %z "$f")" -gt 60000000 ]; then
    queued -p clip-finisher -n "$NAME shrink" -w 2 -- ffmpeg -nostdin -v error -y -i "$f" -c:v libx264 -crf 21 -preset medium -pix_fmt yuv420p \
      -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a copy -movflags +faststart "${f%.mp4}.tmp.mp4" && mv "${f%.mp4}.tmp.mp4" "$f"
  fi
done
queued -p clip-finisher -n "$NAME sound check" -w 2 -- "$PY" "$ROOT/scripts/check_audio.py" "$WORK" "${FILES[@]}"
for f in "${FILES[@]}"; do      # two frames a second, to look at before anyone sees the clip
  ffmpeg -nostdin -v error -y -i "$f" -vf "fps=2,scale=200:-2,tile=9x6" -frames:v 1 "${f%.mp4}-check.png"
done
ls -la "${FILES[@]}"
