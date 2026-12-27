#!/usr/bin/env python3
"""Step 5: listen to a finished file. Compares what is said with the planned words and reports loudness.

check_audio.py <work-dir> <final.mp4> [...]
"""
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

from faster_whisper import WhisperModel


def norm(t):
    return re.sub(r"[^a-z0-9' ]", "", t.lower()).split()


want = norm(" ".join(w["w"] for w in json.loads((Path(sys.argv[1]) / "words.json").read_text())))
model = WhisperModel("small.en", device="cpu", compute_type="int8")
for file in sys.argv[2:]:
    segs, _ = model.transcribe(file, language="en")
    got = norm(" ".join(s.text for s in segs))
    diff = [(a, want[b:c], got[d:e]) for a, b, c, d, e in difflib.SequenceMatcher(None, want, got).get_opcodes() if a != "equal"]
    log = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    summary = log[log.rfind("Summary"):]
    loud, peak = re.search(r"I:\s+(-?[\d.]+)", summary), re.search(r"Peak:\s+(-?[\d.]+)", summary)
    print(f"{Path(file).name}: {len(got)}/{len(want)} words, differences: {diff or 'none'}, "
          f"loudness {loud and loud[1]} LUFS, peak {peak and peak[1]} dB")
