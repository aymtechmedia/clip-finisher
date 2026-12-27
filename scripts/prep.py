#!/usr/bin/env python3
"""Step 1: cut the kept seconds out of a long video, tighten pauses, time every word, find the speaker, cut them out.

prep.py <video> <work-dir> --keep 41.0-43.7 44.5-46.0 ...
Writes cut.mp4 (wide, 30 fps), audio.wav, words.json, mask.mkv (lossless grey), prep.json.
"""
import argparse, json, subprocess, sys
from pathlib import Path

import cv2
import numpy as np

import people

ROOT = Path(__file__).resolve().parent.parent
FF = ["ffmpeg", "-nostdin", "-v", "error", "-y"]


def run(cmd, **kw):
    subprocess.run([str(c) for c in cmd], check=True, **kw)


def smooth_joins(path, joins, w, h, n=3):
    """Hide each removed pause: rebuild the six frames around it by moving every pixel from one pose to the other."""
    cap, new = cv2.VideoCapture(str(path)), {}

    def grab(k):
        cap.set(cv2.CAP_PROP_POS_FRAMES, k)
        return cap.read()[1]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    for j in joins:
        k = round(j * 30)
        a, b = grab(k - n - 1), grab(k + n)
        if a is None or b is None:
            continue
        ga, gb = (cv2.cvtColor(cv2.resize(i, (w // 2, h // 2)), cv2.COLOR_BGR2GRAY) for i in (a, b))
        if np.abs(cv2.resize(ga, (64, 36), interpolation=cv2.INTER_AREA).astype(int) - cv2.resize(gb, (64, 36), interpolation=cv2.INTER_AREA)).mean() > 22:
            continue                                                       # another camera: a clean cut, not a melt
        ab, ba = (cv2.GaussianBlur(cv2.resize(dis.calc(p, q, None), (w, h)) * 2, (0, 0), 4) for p, q in ((ga, gb), (gb, ga)))
        for i in range(2 * n):
            t = (i + 1) / (2 * n + 1)
            t = t * t * (3 - 2 * t)
            fa = cv2.remap(a, xx - t * ab[..., 0], yy - t * ab[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            fb = cv2.remap(b, xx - (1 - t) * ba[..., 0], yy - (1 - t) * ba[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            new[k - n + i] = cv2.addWeighted(fa, 1 - t, fb, t, 0)
    cap.release()
    tmp = path.with_name("smooth.mp4")
    dec = subprocess.Popen(FF + ["-i", path, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(FF[:1] + ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", "30", "-i", "-",
                                     "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", "-pix_fmt", "yuv420p", tmp], stdin=subprocess.PIPE)
    k = 0
    while len(raw := dec.stdout.read(w * h * 3)) == w * h * 3:
        enc.stdin.write(new[k].tobytes() if k in new else raw)
        k += 1
    enc.stdin.close()
    if enc.wait() or dec.wait():
        sys.exit("smoothing the joins failed")
    tmp.replace(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video"); ap.add_argument("work")
    ap.add_argument("--keep", nargs="+", required=True, help="start-end seconds in the source")
    ap.add_argument("--model", default="small.en")
    ap.add_argument("--skip-words", action="store_true")
    a = ap.parse_args()
    work = Path(a.work); work.mkdir(parents=True, exist_ok=True)
    keep = [tuple(map(float, k.split("-"))) for k in a.keep]

    # Snap each kept part to whole frames so picture and sound stay the same length.
    parts, joins, t = [], [], 0.0
    lo, hi = keep[0][0] - 1 if keep[0][0] > 1 else 0, keep[-1][1] + 1
    for i, (s, e) in enumerate(keep):
        d = round((e - s) * 30) / 30
        s0 = s - lo
        parts.append(f"[0:v]fps=30,trim={s0}:{s0 + d},setpts=PTS-STARTPTS[v{i}];"
                     f"[0:a]aresample=48000,atrim={s0}:{s0 + d},asetpts=PTS-STARTPTS,"
                     f"afade=t=in:d=0.012,afade=t=out:st={d - 0.012}:d=0.012[a{i}]")
        t += d
        joins.append(round(t, 4))
    n = len(keep)
    graph = ";".join(parts) + ";" + "".join(f"[v{i}][a{i}]" for i in range(n)) + \
        f"concat=n={n}:v=1:a=1[v][a0x];[a0x]loudnorm=I=-15:TP=-1.5:LRA=9,aresample=48000[a]"
    run(FF + ["-ss", lo, "-t", hi - lo, "-i", a.video, "-filter_complex", graph,
              "-map", "[v]", "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", "-pix_fmt", "yuv420p",
              work / "cut.mp4", "-map", "[a]", "-ac", "2", work / "audio.wav"])

    if not a.skip_words:
        from faster_whisper import WhisperModel
        segs, _ = WhisperModel(a.model, device="cpu", compute_type="int8").transcribe(
            str(work / "audio.wav"), word_timestamps=True, language="en")
        words = [{"w": w.word.strip(), "s": round(w.start, 3), "e": round(w.end, 3)} for s in segs for w in s.words]
        (work / "words.json").write_text(json.dumps(words, indent=0))
        print(" ".join(f"{i}:{w['w']}@{w['s']}" for i, w in enumerate(words)))

    w, h = people.size_of(work / "cut.mp4")
    if len(joins) > 1:
        smooth_joins(work / "cut.mp4", joins[:-1], w, h)
    (work / "wide.mp4").unlink(missing_ok=True)
    seen = people.show(work, people.scan(work, work / "cut.mp4"))          # several people or cameras: keep to the speaker
    (work / "prep.json").write_text(json.dumps({"source": a.video, "keep": keep, "joins": joins[:-1],
                                                "duration": joins[-1], "width": w, "height": h, **seen}, indent=1))
    print(f"duration {joins[-1]:.2f}s, joins at {joins[:-1]}")


main()
