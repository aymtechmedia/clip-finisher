#!/usr/bin/env python3
"""Step 2: turn the wide cut into a framed, graded 1080x1920 plate for one style, plus the speaker cut-out.

plates.py <work-dir> <style> [--wide] [--draft] [--parts N]     style: marquee | tower | premiere | poster | sunburst | gallery | chalk | chrome | marker | duet | paper | blackout | halo
Writes <work>/<style>/plate.mp4, cutout.webm (not for halo or paper) and geo.json (where the head is in every frame).
--draft: two thirds of the size, for looking at in the studio; leaves a file called "draft" so an export knows to make the full one.
--parts: how many stretches of the clip to work on at the same time.
All positions and sizes below are in full-size pixels; K turns them into pixels of the picture being made.
"""
import json, os, shutil, signal, subprocess, sys
from pathlib import Path
import cv2
import numpy as np
from subs import SUBS

work, style, WIDE = Path(sys.argv[1]), sys.argv[2], "--wide" in sys.argv
PLAIN = style in SUBS             # words only: the real picture, the same one for every such style
W, H = (1920, 1080) if WIDE else (1080, 1920)
DRAFT = "--draft" in sys.argv
arg = lambda name, default: sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default
PARTS, PART = int(arg("--parts", 1)), arg("--part", None)      # --part is how this script starts its own helpers
K = (2 / 3 if WIDE else 1 / 2) if DRAFT else 1
PW, PH = round(W * K), round(H * K)
HEAD_Y = 300 if PLAIN else {"marker": 690, "duet": 580, "paper": 440}.get(style, 480)     # where the top of the head should sit
HEAD_X = {"duet": .735}.get(style, .5)                    # and its middle, as a share of the width
prep = json.loads((work / "prep.json").read_text())
sw, sh = prep["width"], prep["height"]
if WIDE:                           # 16:9: room for the word above the head; for paper the speaker stands left, visuals right
    if not PLAIN and style not in ("marquee", "tower", "premiere", "chrome", "paper"):
        sys.exit(f"{style} is 9:16 only for now")
    HEAD_Y, HEAD_X = (130, .29) if style == "paper" else (150, .5) if PLAIN else (330, .5)
out = work / (style + "-wide" if WIDE else style); out.mkdir(exist_ok=True)


def frames(path, fmt, ch, first=0, last=None, every=1):
    seek = ["-ss", f"{(first - .5) / 30:.4f}"] if first else []
    pick = ["-vf", f"select=not(mod(n\\,{every}))", "-fps_mode", "passthrough"] if every > 1 else []
    stop = ["-frames:v", str(last - first)] if last is not None else []
    p = subprocess.Popen(["ffmpeg", "-nostdin", "-v", "error", *seek, "-i", str(path), *pick, *stop, "-f", "rawvideo", "-pix_fmt", fmt, "-"],
                         stdout=subprocess.PIPE)
    n = sw * sh * ch
    while len(b := p.stdout.read(n)) == n:
        yield np.frombuffer(b, np.uint8).reshape((sh, sw, 3) if ch == 3 else (sh, sw))


def head(m):
    """Top of the head and its centre, from the mask. The centre is measured over the top fifth of the body."""
    big = m > 128
    rows = np.where(big.sum(1) > 24)[0]
    if not len(rows):
        return None
    top = rows[0]
    band = big[top:top + max(20, int((rows[-1] - top) * 0.22))]
    return float(top), float(np.where(band)[1].mean()), float(rows[-1] + 1)


# Framing: one steady crop for the whole clip, from the median head position.
# Where the head is, and how dark the footage is, are the same for every style: found once per clip.
seen_, stamp = work / "heads.json", (work / "mask.mkv").stat().st_mtime
known = json.loads(seen_.read_text()) if seen_.exists() else {}
if known.get("mask") != stamp:
    known = {"mask": stamp, "heads": [head(m) or (sh * .12, sw / 2, sh) for m in frames(work / "mask.mkv", "gray", 1)]}
heads = known["heads"]
top, cx, foot = (np.median([h[k] for h in heads]) for k in range(3))
if foot > sh - 6 or prep.get("follow"):
    foot = sh                      # otherwise the body ends above a strip of names or a desk edge: crop there
CUT = bool(top <= 2)               # the head touches the top edge of the footage
s = max(W / sw, min(2.2, (H - HEAD_Y) / (foot - top)))
yo = int(round(H - foot * s))
if PLAIN:                          # nothing is made up above the head: the footage fills the picture
    s = max(s, H / foot)
    yo = min(0, int(round(H - foot * s)))
if style == "paper":               # a smaller speaker leaves the chest free for visuals; the picture may end above the bottom edge
    s = max(W / sw, min(s, 1120 / (foot - top)))
    yo = int(round(HEAD_Y - top * s))
    if CUT and not WIDE:           # the footage itself ends at the head: no room can be made up above it, so it starts at the top of the picture, closer
        s = max(s, min(2.2, 1500 / sh))
        yo = 0
if WIDE:
    s = max(W / sw, min(1.45 * W / sw, W * max(HEAD_X / cx, (1 - HEAD_X) / (sw - cx))))      # just close enough to put the speaker where they belong
    yo = int(round(max(H - sh * s, 0 if CUT else HEAD_Y - top * s)))
if WIDE and PLAIN:
    yo = min(0, yo)
low_edge = H + 400 if WIDE else yo + sh * s             # where the footage ends; below H for every style that fills the frame
cw = W / s
x0 = float(np.clip(cx - cw * HEAD_X, 0, sw - cw))
M = np.float32([[s, 0, -x0 * s], [0, s, yo]]) * K
geo = {"scale": s, "x0": x0, "y0": yo, "headroom": max(0, yo), "head_cut": CUT and yo > 0, "flush": CUT and yo <= 0,
       "head": [[round(t * s + yo, 1), round((c - x0) * s, 1)] for t, c, _ in heads]}
if style == "marker":              # the picture of the article starts just under the head
    geo["photo"] = int(float(np.median([h[0] for h in geo["head"]])) + 215)
if PLAIN and PART is None:         # the words go under the chin
    if "chin" not in known:
        from people import chin
        known["chin"] = chin(work / "cut.mp4")
        tmp = work / f"heads.{os.getpid()}.tmp"; tmp.write_text(json.dumps(known)); tmp.replace(seen_)
    geo["chin"] = known["chin"] and round(known["chin"] * s + yo, 1)
if PART is None:
    (out / "geo.json").write_text(json.dumps(geo))
    if PLAIN:                      # another words-only style has this picture already: share it
        for other in SUBS:
            d = work / (other + "-wide" if WIDE else other)
            have = next((p for p in (d / "assets/plate.mp4", d / "plate.mp4") if p.exists()), None)
            if other == style or not have or not (d / "geo.json").exists() or (d / "draft").exists() != DRAFT or (d / "parts").exists():
                continue
            if json.loads((d / "geo.json").read_text()) == geo and have.stat().st_mtime > (work / "cut.mp4").stat().st_mtime:
                subprocess.run(["cp", "-c", str(have), str(out / "plate.mp4")], check=True)
                (out / "draft").touch() if DRAFT else (out / "draft").unlink(missing_ok=True)
                print(f"{style}: same picture as {other}")
                sys.exit()
    print(f"{style}: scale {s:.2f}, added headroom {max(0, yo)} px, head top {top * s + yo:.0f}")

yy = np.linspace(0, 1, PH, dtype=np.float32)[:, None, None]
xx = np.linspace(-1, 1, PW, dtype=np.float32)[None, :, None]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(img, sigma):
    return cv2.GaussianBlur(img, (0, 0), sigma * K)


def room(img, a):
    """Background with the speaker removed, small and soft. Used to fill the added headroom."""
    k = 8
    i = cv2.resize(img, (W // k, H // k), interpolation=cv2.INTER_AREA)
    keep = 1 - cv2.dilate(cv2.resize(a, (W // k, H // k), interpolation=cv2.INTER_AREA), np.ones((7, 7)))
    keep[:max(0, yo) // k + 1] = 0
    num, den, res, got = i * keep[..., None], keep, np.zeros_like(i), np.zeros_like(keep)
    for sig in (3, 8, 20, 50):       # near colours first, then further away
        n2, d2 = cv2.GaussianBlur(num, (0, 0), sig), cv2.GaussianBlur(den, (0, 0), sig)
        w = np.clip(d2 * 6, 0, 1) * (1 - got)
        res += (n2 / np.maximum(d2, 1e-4)[..., None]) * w[..., None]; got += w
    return res / np.maximum(got, 1e-3)[..., None]


def extension(img, a):
    r, y = room(img, a), max(0, yo) // 8
    if y:
        r[:y] = r[y:2 * y + 0][::-1] if 2 * y <= r.shape[0] else r[y]
    return r


def enlarge(r):
    return blur(cv2.resize(r, (PW, PH), interpolation=cv2.INTER_CUBIC), 14)


def grey(img):
    return cv2.transform(img, np.float32([[1 / 3, 1 / 3, 1 / 3]]))


def aligned(f, m):
    """One frame and its mask, in place."""
    img = cv2.LUT(cv2.warpAffine(f, M, (PW, PH), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), LIGHT)
    a = cv2.warpAffine(m, M, (PW, PH), flags=cv2.INTER_CUBIC, borderValue=0).astype(np.float32) / 255
    return img, smooth(0.30, 0.92, blur(a, 1.2))


def exposure():
    """Gamma that brings a speaker filmed in a dark room up to a normal level. 1.0 for well lit footage."""
    cap, lum = cv2.VideoCapture(str(work / "cut.mp4")), []
    cap2 = cv2.VideoCapture(str(work / "mask.mkv"))
    for k in np.linspace(0, len(heads) - 2, 6).astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, k); cap2.set(cv2.CAP_PROP_POS_FRAMES, k)
        g, m = cv2.cvtColor(cap.read()[1], cv2.COLOR_BGR2GRAY), cap2.read()[1][..., 0] > 200
        t, c, _ = heads[k]
        r = int(sh * .16)               # the face: a box under the top of the head
        box = np.zeros_like(m); box[int(t) + r // 2:int(t) + 2 * r, max(0, int(c) - r // 2):int(c) + r // 2] = True
        if (m & box).any():
            lum.append(np.percentile(g[m & box], 85) / 255)  # lit skin, not beard, hair or cap
    if not lum:
        sys.exit("No single speaker could be found in this part of the video. Choose a part with one person facing the camera.")
    return float(np.clip(np.log(0.62) / np.log(np.median(lum)), 0.62, 1.0))


if "gamma" not in known:
    known["gamma"] = exposure()
    tmp = work / f"heads.{os.getpid()}.tmp"; tmp.write_text(json.dumps(known)); tmp.replace(seen_)
gam = known["gamma"]
LIGHT = (np.arange(256, dtype=np.float32) / 255) ** (gam if gam < 0.98 else 1)      # each 8-bit value, brightened
TMP = out / "parts"
if PART is None:
    print(f"exposure gamma {gam:.2f}")
    shutil.rmtree(TMP, ignore_errors=True); TMP.mkdir()
    # The empty room that fills the space above the picture, once a second, each blended with the ones before it.
    rooms = []
    if yo > 0 or style == "halo":
        for f, m in zip(frames(work / "cut.mp4", "bgr24", 3, every=30), frames(work / "mask.mkv", "gray", 1, every=30)):
            r = extension(*aligned(f, m))
            rooms.append(rooms[-1] * .7 + r * .3 if rooms else r)
    np.save(TMP / "rooms.npy", np.array(rooms, np.float32))
    total = len(heads)
    n = max(1, min(PARTS, total // 60))
    cuts = [round(total / 30 * k / n) * 30 for k in range(n)] + [total]      # whole seconds, so the parts join exactly
    helpers = [subprocess.Popen([sys.executable, __file__, str(work), style, *(["--wide"] if WIDE else []), *(["--draft"] if DRAFT else []),
                                 "--part", f"{k}:{cuts[k]}:{cuts[k + 1]}"], env={**os.environ, "OMP_NUM_THREADS": "2"}) for k in range(n)]
    def stop(*_):                      # another style was chosen: end the helpers too
        for h in helpers:
            h.terminate()
        shutil.rmtree(TMP, ignore_errors=True); os._exit(1)
    signal.signal(signal.SIGTERM, stop)
    if any([h.wait() for h in helpers]):
        sys.exit("framing failed")
    for name in ("plate.mp4", "cutout.webm"):
        if (TMP / f"0-{name}").exists():
            (TMP / "list.txt").write_text("".join(f"file '{k}-{name}'\nduration {(cuts[k + 1] - cuts[k]) / 30:.6f}\n" for k in range(n)))
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(TMP / "list.txt"), "-c", "copy",
                            *(["-metadata:s:v:0", "alpha_mode=1"] if name.endswith("webm") else []), str(TMP / name)], check=True)
    for name in ("plate.mp4", "cutout.webm"):
        if (TMP / name).exists():
            (TMP / name).replace(out / name)
    (out / "draft").touch() if DRAFT else (out / "draft").unlink(missing_ok=True)
    shutil.rmtree(TMP)
    sys.exit()

part, first, last = map(int, PART.split(":"))
rooms = np.load(TMP / "rooms.npy")
rng = np.random.default_rng(7)
GRAIN = [rng.normal(0, 0.020, (PH, PW, 1)).astype(np.float32) for _ in range(6)]
EDGE = [cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 7) for _ in range(3)]   # rough paper edge
EDGE = [e / e.std() for e in EDGE]
if style == "poster":
    PAPER = np.float32([206, 229, 240]) / 255        # BGR
    fibre = cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 1.6)[..., None]
    PAPER = np.clip(PAPER + fibre * 0.05, 0, 1)
    yg, xg = np.mgrid[0:PH, 0:PW].astype(np.float32) / K
    hc = (float(np.median([h[1] for h in geo["head"]])), float(np.median([h[0] for h in geo["head"]])) + 330)
    disc = smooth(-3, 3, 470 + EDGE[0] * 2.5 - np.hypot(xg - hc[0], yg - hc[1]))[..., None]
    PAPER = PAPER * (1 - disc) + np.float32([42, 62, 226]) / 255 * (1 + fibre * 0.08) * disc
    DOTS = (np.cos((xg + yg) * np.pi / 6.5) * np.cos((xg - yg) * np.pi / 6.5))      # print screen, 45 degrees
yg, xg = np.mgrid[0:PH, 0:PW].astype(np.float32) / K
hx, hy = (float(np.median([h[k] for h in geo["head"]])) for k in (1, 0))      # middle and top of the head


def outline(a, reach, soft=0.03):
    """The cut-out grown outwards by about `reach` pixels, with a clean edge."""
    sm = cv2.GaussianBlur(cv2.resize(a, (PW // 2, PH // 2), interpolation=cv2.INTER_AREA), (0, 0), K * reach / 2.6)
    return smooth(0.10, 0.10 + soft, cv2.resize(sm, (PW, PH)))


def drop(e, dx, dy, blur):
    s4 = cv2.GaussianBlur(cv2.resize(e, (PW // 4, PH // 4)), (0, 0), K * blur / 4)
    return cv2.resize(cv2.warpAffine(s4, np.float32([[1, 0, K * dx / 4], [0, 1, K * dy / 4]]), (PW // 4, PH // 4)), (PW, PH))[..., None]


if style == "sunburst":
    RAY_A, RAY_B = np.float32([58, 190, 255]) / 255, np.float32([42, 104, 243]) / 255       # BGR: yellow, orange
    cxr, cyr = hx, hy + 260
    ang, rad = np.arctan2(yg - cyr, xg - cxr), np.hypot(xg - cxr, yg - cyr)
    fall = (1 - 0.30 * smooth(500, 1500, rad))[..., None]
    paper = cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 1.2)[..., None] * 0.035
if style == "gallery":
    PAGE = np.float32([232, 240, 243]) / 255 + cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 1.4)[..., None] * 0.012
    x1, x2, y1, y2, rr = 78, W - 78, hy + 205, 1590, 54                 # the photo card; the head stands out of its top
    qx, qy = np.abs(xg - (x1 + x2) / 2) - (x2 - x1) / 2 + rr, np.abs(yg - (y1 + y2) / 2) - (y2 - y1) / 2 + rr
    card = np.clip(0.5 - (np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rr), 0, 1)
    PAGE = PAGE * (1 - 0.30 * drop(card, 0, 26, 40))
    # Above the card only the head may show; below it the person is cut off with the photo.
    allow = np.maximum(card, ((yg < y1 + rr) & (xg > x1 + 6) & (xg < x2 - 6)).astype(np.float32))
if style == "marker":                # a clean white page; the picture of the article starts just under the head
    PAGE = np.float32([250, 250, 249]) / 255 + cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 1.3)[..., None] * 0.010
    cut = geo["photo"]
if style == "chalk":
    BOARD = np.float32([62, 84, 34]) / 255
    smear = cv2.GaussianBlur(rng.normal(0, 1, (H // 8, W // 8)).astype(np.float32), (0, 0), 14)
    smear = cv2.resize(smear / smear.std(), (PW, PH), interpolation=cv2.INTER_CUBIC)[..., None]
    dust = cv2.GaussianBlur(rng.normal(0, 1, (PH, PW)).astype(np.float32), (0, 0), K * 1.0)[..., None]
    BOARD = BOARD * (1 + 0.10 * smear) + 0.012 * smear + dust * 0.018
    line = np.maximum(1 - smooth(0.6, 2.0, np.abs((xg - 540) % 90 - 45)), 1 - smooth(0.6, 2.0, np.abs(yg % 90 - 45)))[..., None]
    BOARD = np.clip(BOARD + line * 0.055, 0, 1)
vig = 1 - 0.32 * smooth(0.45, 1.15, np.abs(xx))
v = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{PW}x{PH}", "-r", "30", "-i", "-",
                      "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-crf", "20" if DRAFT else "13", "-preset", "ultrafast" if DRAFT else "veryfast",
                      "-g", "30", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                      str(TMP / f"{part}-plate.mp4")], stdin=subprocess.PIPE)
c = None
if style not in ("halo", "paper") and not PLAIN:
    c = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{PW}x{PH}", "-r", "30", "-i", "-",
                          "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libvpx-vp9", "-crf", "32" if DRAFT else "20", "-b:v", "0",
                          "-cpu-used", "8" if DRAFT else "6", "-deadline", "realtime", "-row-mt", "1", "-threads", "4", "-g", "30", "-pix_fmt", "yuva420p",
                          "-auto-alt-ref", "0", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                          "-metadata:s:v:0", "alpha_mode=1", str(TMP / f"{part}-cutout.webm")], stdin=subprocess.PIPE)

GLOW = np.float32([214, 245, 124]) / 255   # BGR of the halo colour
ext = None
for n, (f, m) in enumerate(zip(frames(work / "cut.mp4", "bgr24", 3, first, last), frames(work / "mask.mkv", "gray", 1, first, last)), first):
    img, a = aligned(f, m)
    A = a[..., None]
    if len(rooms) and (ext is None or n % 30 == 0):
        ext = enlarge(rooms[min(n // 30, len(rooms) - 1)])
    seam = max(0, yo)
    bg = img if not seam else ext + (img - ext) * smooth(seam / H, (seam + 150) / H, yy)
    if PLAIN:                           # natural light, a little deeper, darker towards the bottom where the words are
        bg = np.clip((img - 0.5) * 1.06 + 0.495, 0, 1) * (1 - 0.34 * smooth(0.50, 0.92, yy)) * (1 - 0.14 * smooth(0.6, 1.15, np.abs(xx)))
        person = bg
    elif style == "marquee":
        bg = bg * (0.50 + 0.22 * smooth(0.1, 0.5, yy)) * vig
        person = np.clip(img * 1.04, 0, 1)
    elif style == "tower":              # cold steel room, natural skin
        g = grey(bg)[..., None]
        bg = (g + (bg - g) * 0.25) * np.float32([1.22, 1.0, 0.86]) * (0.42 + 0.2 * smooth(0.1, 0.5, yy)) * vig
        person = np.clip((img - 0.5) * 1.08 + 0.52, 0, 1)
    elif style == "premiere":           # wine-red room, warm skin, film grain
        g = grey(bg)[..., None] ** 0.9
        bg = (np.float32([0.072, 0.036, 0.27]) * (0.45 + 1.5 * g) + g * 0.10) * (0.72 + 0.28 * smooth(0.05, 0.5, yy)) * vig + GRAIN[n % 6]
        g = grey(img)[..., None]
        person = np.clip(((g + (img - g) * 0.86) * np.float32([0.88, 0.98, 1.06]) - 0.5) * 1.06 + 0.52 + GRAIN[n % 6], 0, 1)
    elif style == "poster":             # printed cut-out on paper
        bg = PAPER
        g = cv2.GaussianBlur(grey(img), (0, 0), K * 0.8)
        g = np.clip((g - 0.44) * 1.5 + 0.52, 0, 1)
        g = np.clip(g + DOTS * 0.10 * (1 - np.abs(2 * g - 1)), 0, 1)
        ink = g[..., None] * np.float32([0.93, 0.98, 1.0]) * 0.95 + 0.035
        sm = cv2.resize(a, (PW // 2, PH // 2), interpolation=cv2.INTER_AREA)
        wide = cv2.resize(cv2.GaussianBlur(sm, (0, 0), K * 8), (PW, PH))
        edge = smooth(0.10, 0.13, wide + EDGE[n // 5 % 3] * 0.007)      # white margin, re-torn six times a second
        person = np.where(A > 0, ink * A + 0.97 * (1 - A), 0.97).astype(np.float32)
        shade = cv2.GaussianBlur(cv2.resize(edge, (PW // 4, PH // 4)), (0, 0), K * 5)
        shade = cv2.resize(cv2.warpAffine(shade, np.float32([[1, 0, K * 3], [0, 1, K * 4]]), (PW // 4, PH // 4)), (PW, PH))[..., None]
        bg = bg * (1 - 0.38 * shade)
        a, A = edge, edge[..., None]
    elif style == "sunburst":           # slowly turning rays, a hard blue shadow behind the speaker
        r = smooth(-0.02, 0.02, np.sin(ang * 11 + n / 30 * 0.42))[..., None]
        bg = np.clip((RAY_A * r + RAY_B * (1 - r)) * fall + paper, 0, 1)
        dark = cv2.warpAffine(outline(a, 7), np.float32([[1, 0, K * 20], [0, 1, K * 16]]), (PW, PH))[..., None]
        bg = bg * (1 - dark) + np.float32([74, 32, 27]) / 255 * dark
        person = np.clip((np.power(img, 0.86) - 0.5) * 1.04 + 0.55, 0, 1)      # bright and flat, like a print
    elif style == "gallery":            # a photo card on a clean page, the head outside it
        bg = PAGE * (1 - card[..., None]) + np.clip(bg * 0.86, 0, 1) * card[..., None]
        a = a * allow
        A = a[..., None]
        person = np.clip(img * 1.03, 0, 1)
    elif style == "marker":             # white page above, the untouched picture below, the head standing out of it
        bg = np.where(yg[..., None] < cut, PAGE * (1 - 0.20 * drop(a, 0, 16, 34)), img).astype(np.float32)
        person = np.clip(img * 1.03, 0, 1)
    elif style == "paper":              # the real picture, lit as one: relighting only the room leaves a rim round the hair
        shade = (0.62 + 0.38 * smooth((hy - 260) / H, (hy + 200) / H, yy)) * (1 - 0.20 * smooth(0.55, 1.1, np.abs(xx)))
        shade = shade * (1 - 0.985 * smooth((low_edge - 230) / H, (low_edge - 4) / H, yy))
        bg = bg * (1 - a[..., None]) + img * a[..., None]      # hair near the top edge of the footage stays sharp where the room above it is made up
        bg = np.clip((bg - 0.5) * 1.05 + 0.50, 0, 1) * shade
        if WIDE:                        # captions run along the bottom
            bg = bg * (1 - 0.6 * smooth(0.74, 0.98, yy))
        person = bg
    elif style == "duet":               # the room cool, soft and nearly grey, darker to the left where the words stand
        small = cv2.GaussianBlur(cv2.resize(bg.astype(np.float32), (PW // 4, PH // 4), interpolation=cv2.INTER_AREA), (0, 0), K * 4)
        bg = cv2.resize(small, (PW, PH), interpolation=cv2.INTER_CUBIC)
        g = grey(bg)[..., None]
        g = 0.10 + 0.34 * np.clip(g, 0, 1)                   # bright windows and dark posts pulled close together
        spot = 0.62 + 0.62 * np.exp(-(((xx - 0.42) / 0.75) ** 2 + ((yy - 0.42) / 0.36) ** 2))
        bg = (g * np.float32([1.10, 1.0, 0.94]) + (bg - grey(bg)[..., None]) * 0.10) * spot + GRAIN[n % 6] * 0.5
        g = grey(img)[..., None]
        person = np.clip((g + (img - g) * 0.86 - 0.5) * 1.08 + 0.51, 0, 1)
        # Cold window light seen through glasses or caught on edges and table tops: give it the tone of the room.
        cold = cv2.GaussianBlur(smooth(0.025, 0.085, img[..., 0] - img[..., 2]), (0, 0), K * 1.2)[..., None]
        person = person * (1 - cold) + (0.02 + 0.40 * g) * np.float32([1.10, 1.0, 0.94]) * cold
        low = 1 - 0.72 * smooth(0.80, 0.97, yy)
        bg, person = bg * low, (person * low).astype(np.float32)
    elif style == "chalk":              # classroom board, thick yellow outline
        if low_edge >= H - 2:           # the cut-out fades in its last rows, which drew a thin line along the bottom of the picture
            k = max(2, round(K * 8))
            a[-k:] = a[-k - 1]
            A = a[..., None]
        e = outline(a, 15)[..., None]
        yel = np.float32([74, 225, 255]) / 255
        bg = BOARD * vig * (1 - 0.45 * drop(e[..., 0], 8, 12, 24))
        person = (np.clip(img * 1.05, 0, 1) * A + yel * (1 - A)).astype(np.float32)
        a, A = e[..., 0], e
    elif style == "chrome":             # the real room, darker and cooler, so the metal shines
        g = grey(bg)[..., None]
        lit = cv2.resize(cv2.GaussianBlur(cv2.resize(g[..., 0] * (1 - a), (PW // 8, PH // 8), interpolation=cv2.INTER_AREA), (0, 0), K * 6), (PW, PH))
        lit = lit / np.maximum(cv2.resize(cv2.GaussianBlur(cv2.resize(1 - a, (PW // 8, PH // 8), interpolation=cv2.INTER_AREA), (0, 0), K * 6), (PW, PH)), .02)   # how bright the room is just outside him
        bg = (g + (bg - g) * 0.55) * np.float32([1.16, 1.0, 0.88]) * (0.34 + 0.16 * smooth(0.1, 0.5, yy)) * vig
        person = np.clip((img - 0.5) * 1.08 + 0.51, 0, 1)
        # Window light caught in the edge of the cut-out glows once the room is dark: hand those pixels back to the room.
        # Only where the room itself is bright there: white hair in a dark room looks just like window light.
        lum, sat = grey(img), img.max(2) - img.min(2)
        rim = 1 - smooth(0.80, 0.99, cv2.resize(cv2.GaussianBlur(cv2.resize(a, (PW // 4, PH // 4)), (0, 0), K * 5), (PW, PH)))
        spill = cv2.GaussianBlur(rim * smooth(0.40, 0.58, lum) * (1 - smooth(0.14, 0.26, sat)) * smooth(0.30, 0.45, lit), (0, 0), K * 1.5)[..., None]
        person = (person * (1 - spill) + img * 0.42 * spill).astype(np.float32)
        a = a * (1 - spill[..., 0])             # and keep them from covering the letters
        A = a[..., None]
    elif style == "blackout":
        g = grey(bg)[..., None]
        bg = (g + (bg - g) * 0.45) * 0.42 * smooth(0.12, 0.42, yy) * vig
        g = grey(img)[..., None]
        person = np.clip((g + (img - g) * 0.82 - 0.5) * 1.12 + 0.47, 0, 1)
    else:
        small = cv2.resize(ext * .55 + img * .45, (PW // 6, PH // 6), interpolation=cv2.INTER_AREA)
        bg = cv2.resize(cv2.GaussianBlur(small, (0, 0), K * 6), (PW, PH), interpolation=cv2.INTER_CUBIC) * 0.30 * vig
        sm = cv2.resize(a, (PW // 4, PH // 4), interpolation=cv2.INTER_AREA)
        near, far = (cv2.resize(cv2.GaussianBlur(sm, (0, 0), K * k), (PW, PH))[..., None] for k in (3.2, 16))
        bg = bg + GLOW * (0.55 * near ** 1.5 + 0.30 * far)
        person = np.clip(img * 1.05, 0, 1)
    if style not in ("halo", "poster", "sunburst", "chalk", "marker", "duet", "paper") and not PLAIN:
        person = person * (1 - 0.45 * smooth(0.60, 0.80, yy))   # quieter chest, so the lower words read
    bg, person = (np.ascontiguousarray(np.broadcast_to(z, (PH, PW, 3)), np.float32) for z in (bg, person))
    v.stdin.write(cv2.convertScaleAbs(np.maximum(cv2.blendLinear(person, bg, np.float32(a), np.float32(1 - a)), 0), alpha=255).tobytes())
    if c:
        c.stdin.write(cv2.merge([cv2.convertScaleAbs(np.maximum(person, 0), alpha=255), cv2.convertScaleAbs(np.float32(a), alpha=255)]).tobytes())
for p in (v, c):
    if p:
        p.stdin.close()
        if p.wait():
            sys.exit("encode failed")
