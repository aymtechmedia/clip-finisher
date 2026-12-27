"""Optional, for a camera that never moves: repair the cut-out by comparing each frame with the empty room.

fix_mask.py <work-dir>
Puts back hands the cut-out lost while they moved fast, and removes bright window light seen through a gap (between arm and head).
The first mask is kept as mask.orig.mkv, so running it twice is safe.
"""
import shutil, subprocess, sys, warnings
from pathlib import Path
import cv2
import numpy as np

work = Path(sys.argv[1]); orig = work / "mask.orig.mkv"
if not orig.exists():
    shutil.copy(work / "mask.mkv", orig)
w, h = 960, 540


def read(p, step=1):
    c, k = cv2.VideoCapture(str(p)), 0
    while True:
        ok, i = c.read()
        if not ok:
            return
        if k % step == 0:
            yield i
        k += 1


small = lambda i: cv2.resize(i, (w, h), interpolation=cv2.INTER_AREA)
F = np.array([small(i) for i in read(work / "cut.mp4", 9)]).astype(np.float32)
O = np.array([cv2.dilate(small(m)[..., 0], np.ones((17, 17))) < 20 for m in read(orig, 9)])
F[~O] = np.nan
with warnings.catch_warnings():
    warnings.simplefilter("ignore")        # places that were never visible
    room = np.concatenate([np.nanmedian(F[:, y:y + 60], 0) for y in range(0, h, 60)])
seen = O.sum(0) >= 4                    # room visible often enough to know what is behind
room = np.nan_to_num(room)
del F, O

c = cv2.VideoCapture(str(work / "cut.mp4")); W, H, fps = int(c.get(3)), int(c.get(4)), c.get(5)
enc = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", str(fps),
                        "-i", "-", "-c:v", "ffv1", str(work / "mask.tmp.mkv")], stdin=subprocess.PIPE)
back, light = [], []
for img, m in zip(read(work / "cut.mp4"), read(orig)):
    m = m[..., 0].astype(np.float32) / 255
    s, ms = small(img).astype(np.float32), cv2.resize(m, (w, h), interpolation=cv2.INTER_AREA)
    diff = np.abs(s - room).max(2)
    skin = (s[..., 2] - s[..., 0] > 26) & (s[..., 2] > 80) & (s[..., 2] > s[..., 1])
    lost = ((diff > 30) & skin & seen & (ms < 0.5)).astype(np.uint8)
    lost = cv2.morphologyEx(cv2.morphologyEx(lost, cv2.MORPH_OPEN, np.ones((3, 3))), cv2.MORPH_CLOSE, np.ones((11, 11)))
    n, lab, st, _ = cv2.connectedComponentsWithStats(lost)
    keep = np.isin(lab, [k for k in range(1, n) if st[k, 4] > 500]).astype(np.float32)
    gap = ((s.min(2) > 150) & (s.max(2) - s.min(2) < 45) & (diff < 26) & seen & (ms > 0.3)).astype(np.uint8)
    gap = cv2.dilate(cv2.morphologyEx(gap, cv2.MORPH_OPEN, np.ones((3, 3))), np.ones((5, 5)))
    pale = s.max(2) - s.min(2) < 50                # a large plain white patch is window, even where the room was never seen
    n, lab, st, _ = cv2.connectedComponentsWithStats(((s.min(2) > 178) & pale & (ms > 0.3)).astype(np.uint8))
    big = np.isin(lab, [k for k in range(1, n) if st[k, 4] > 90]).astype(np.uint8)
    gap = np.maximum(gap, cv2.dilate(big, np.ones((13, 13))) & ((s.min(2) > 140) & pale)).astype(np.float32)
    up = lambda x: cv2.resize(cv2.GaussianBlur(x, (0, 0), 1.6), (W, H))
    m = np.maximum(m, up(keep)) * (1 - up(gap))
    back.append(keep.sum() > 0); light.append(gap.sum() > 0)
    enc.stdin.write((np.clip(m, 0, 1) * 255).astype(np.uint8).tobytes())
enc.stdin.close(); enc.wait()
assert enc.returncode == 0
(work / "mask.tmp.mkv").replace(work / "mask.mkv")
print(f"hands put back in {sum(back)} frames, window light removed in {sum(light)} of {len(back)}")
