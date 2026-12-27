#!/usr/bin/env python3
"""The words of a long file on this computer, with times: listen.py <video or audio> <out.json> [model]
Same shape as a video's own captions, so the moments can be chosen by reading. About a minute for each half hour."""
import json, subprocess, sys
from pathlib import Path

from faster_whisper import WhisperModel

src, out = Path(sys.argv[1]), Path(sys.argv[2])
wav = out.with_suffix(".wav")
subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", str(wav)], check=True)
segs, info = WhisperModel(sys.argv[3] if len(sys.argv) > 3 else "base", device="cpu", compute_type="int8").transcribe(str(wav), vad_filter=True, beam_size=1, condition_on_previous_text=False)
lines = []
for s in segs:
    if lines and s.end - lines[-1]["t"] < 9 and s.start - lines[-1]["_"] < .8:
        lines[-1]["text"] += " " + s.text.strip(); lines[-1]["_"] = s.end
    else:
        lines.append({"t": round(s.start, 1), "text": s.text.strip(), "_": s.end})
wav.unlink()
if not lines:
    sys.exit("There is no speech in this file.")
out.write_text(json.dumps({"title": src.stem, "seconds": round(info.duration), "lines": [{"t": l["t"], "text": l["text"]} for l in lines]}))
