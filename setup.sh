#!/bin/bash
# Everything Clip Finisher needs, in one go. Safe to run again. For a Mac with macOS 14 or later.   ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"; ROOT="$PWD"
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
say() { printf '\n%s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

[ "$(uname)" = Darwin ] || stop "Clip Finisher only runs on a Mac for now."
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] || stop "Clip Finisher needs macOS 14 or later. This is $(sw_vers -productVersion)."
xcrun -f swiftc >/dev/null 2>&1 || stop "Apple's command line tools are missing. Run: xcode-select --install   then run ./setup.sh again."
free=$(( $(df -Pk "$ROOT" | awk 'NR==2 {print $4}') / 1048576 )); [ "$free" -ge "${CLIP_MIN_GB:-5}" ] || stop "Only $free GB free on this disk. Clip Finisher needs about 5 GB to install and work."

need=(); for t in ffmpeg node yt-dlp uv; do command -v "$t" >/dev/null || need+=("$t"); done
command -v bun >/dev/null || need+=("oven-sh/bun/bun")
if [ ${#need[@]} -gt 0 ]; then
  command -v brew >/dev/null || stop "These are missing: ${need[*]}. Install Homebrew from https://brew.sh, then run ./setup.sh again."
  say "Installing ${need[*]} with Homebrew"; brew install "${need[@]}"
fi

say "1 of 4  Speech and picture tools"
[ -x .venv/bin/python ] || uv venv -q --python 3.12 .venv
uv pip install -q --python .venv/bin/python -r requirements.txt
say "2 of 4  Finding and cutting out the speaker"
mkdir -p bin; [ bin/matte -nt scripts/matte.swift ] || swiftc -O scripts/matte.swift -o bin/matte
[ bin/faces -nt scripts/faces.swift ] || swiftc -O scripts/faces.swift -o bin/faces
say "3 of 4  Listening models (about 750 MB the first time)"
.venv/bin/python - <<'PY'
from faster_whisper import WhisperModel, download_model
for m in ("base", "base.en", "small.en"): download_model(m)
import os, tempfile, wave, cv2, PIL  # and try them once, so a bad install shows here and not in somebody's first clip
with tempfile.TemporaryDirectory() as d:
    f = os.path.join(d, "t.wav")
    with wave.open(f, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(bytes(64000))
    list(WhisperModel("base", device="cpu", compute_type="int8").transcribe(f, language="en")[0])
PY
say "4 of 4  The studio and the video maker"
(cd studio && bun install --silent && bun run build >/dev/null)
HF=$(grep -oE 'hyperframes@[0-9.]+' studio/server.ts | head -1)
npx --yes "$HF" browser ensure >.setup.log 2>&1 || { cat .setup.log >&2; stop "The video maker's browser could not be set up. The reason is in the lines above."; }
rm -f .setup.log

M="$(command -v bun)"; S="$ROOT/studio/mcp.ts"
cat <<END

Ready. Connect it to the coding agent you use:

  Claude Code   claude mcp add clip-finisher -s user -- "$M" "$S"
  Codex         codex mcp add clip-finisher -- "$M" "$S"
  Gemini        gemini mcp add -s user clip-finisher "$M" "$S"
  Antigravity   agy mcp add clip-finisher "$M" "$S"
  Muse          muse mcp add clip-finisher -- "$M" "$S"
  Cursor and others: add this to their MCP settings
                {"mcpServers":{"clip-finisher":{"command":"$M","args":["$S"]}}}

Or without an agent:  bun "$ROOT/studio/server.ts"   then open http://localhost:4870
END
