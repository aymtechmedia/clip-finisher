"""Optional, for a camera that never moves: a microphone or mug that pops in and out of the cut-out stays in it.

steady_mask.py <work-dir> [--look out.png]
Finds things that do not move but are in the cut-out only some of the time, and keeps them in every frame.
The mask before this step is kept as mask.before-steady.mkv, so running it twice is safe. About 20 s for 15 s of video.
"""
import shutil
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

work = Path(sys.argv[1]); first = work / "mask.before-steady.mkv"
if not first.exists():
    shutil.copy(work / "mask.mkv", first)
w, h = 960, 540


def read(p, step=1):
    c, k = cv2.VideoCapture(str(p)), 0
    while c.grab():
        if k % step == 0:
            yield c.retrieve()[1]
        k += 1


small = lambda i: cv2.resize(i, (w, h), interpolation=cv2.INTER_AREA)
F = np.array([cv2.GaussianBlur(small(i), (0, 0), 2) for i in read(work / "cut.mp4", 6)]).astype(np.float32)
M = np.array([small(m)[..., 0] for m in read(first, 6)]).astype(np.float32) / 255
on = (M > .5).mean(0).astype(np.float32)
still = np.concatenate([np.percentile(np.abs(F[:, y:y + 60] - np.median(F[:, y:y + 60], 0)).max(3), 90, axis=0) for y in range(0, h, 60)]) < 14
whole = np.hypot(cv2.Sobel(on, cv2.CV_32F, 1, 0), cv2.Sobel(on, cv2.CV_32F, 0, 1)) < .15   # a thing comes and goes in one piece; the edge of a moving person is a ramp
odd = ((on > .1) & (on < .98) & still & whole).astype(np.uint8)
odd = cv2.morphologyEx(cv2.morphologyEx(odd, cv2.MORPH_OPEN, np.ones((7, 7))), cv2.MORPH_CLOSE, np.ones((15, 15)))
n, lab, st, _ = cv2.connectedComponentsWithStats(odd)
found = [k for k in range(1, n) if st[k, 4] > 700 and on[lab == k].std() < .05]
keep = np.zeros((h, w), np.float32)
for k in found:                                                     # its shape: the average of the frames where it is there
    area = cv2.dilate((lab == k).astype(np.uint8), np.ones((13, 13))) > 0
    there = [m for m in M if m[lab == k].mean() > .85]
    if there:
        keep = np.maximum(keep, np.median(there, 0) * area * still)
print("steady things kept:", [tuple(int(v) * 2 for v in st[k, :4]) for k in found])
if "--look" in sys.argv:
    cv2.imwrite(sys.argv[-1], np.hstack([F[0].astype(np.uint8), cv2.cvtColor((on * 255).astype(np.uint8), cv2.COLOR_GRAY2BGR), cv2.cvtColor((keep * 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)]))
if not found:
    sys.exit()
c = cv2.VideoCapture(str(work / "cut.mp4")); W, H, fps = int(c.get(3)), int(c.get(4)), c.get(5)
big = cv2.resize(cv2.GaussianBlur(keep, (0, 0), 1), (W, H))
enc = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", str(fps),
                        "-i", "-", "-c:v", "ffv1", str(work / "mask.tmp.mkv")], stdin=subprocess.PIPE)
for m in read(first):
    enc.stdin.write((np.clip(np.maximum(m[..., 0] / 255., big), 0, 1) * 255).astype(np.uint8).tobytes())
enc.stdin.close(); enc.wait()
assert enc.returncode == 0
(work / "mask.tmp.mkv").replace(work / "mask.mkv")
