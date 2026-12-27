#!/usr/bin/env python3
"""Turn a picture into a small, clean SVG.

vectorize.py <picture> <out.svg> [--look flat|person] [--colors 8] [--ink "#1B1F2A,#2B50C8,..."]
flat    drawings, logos, objects: keeps the picture's own colours
person  a photo of someone: a poster portrait in a few even tones (their own colours, or --ink from dark to light)
A background is removed with the Mac's own cut-out tool (bin/matte) when the picture has none of its own.
Everything is ours: k-means colours, specks merged away, outlines smoothed into curves with the corners kept.
"""
import argparse, json, subprocess, sys
from pathlib import Path

import cv2
import numpy as np

import people

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1000                             # the drawing's own square


def cut(im):
    """The subject alone, as BGRA."""
    if im.ndim == 2:
        im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    if im.shape[2] == 4 and (im[..., 3] < 128).mean() > .02:
        return im
    im = im[..., :3].copy()
    h, w = im.shape[:2]
    r = subprocess.run([str(people.tool("matte")), str(w), str(h)], input=cv2.cvtColor(im, cv2.COLOR_BGR2BGRA).tobytes(), capture_output=True, check=True)
    a = np.frombuffer(r.stdout, np.uint8).reshape(h, w)
    if (a > 127).mean() < .005:
        sys.exit("No clear subject was found in this picture. Use one with the subject in full view.")
    return np.dstack([im, plain(im, a)])


def plain(im, a):
    """On a plain background, also clear what the cut-out left of it: inside curls, between arms, along edges."""
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    edge = np.concatenate([lab[:9].reshape(-1, 3), lab[-9:].reshape(-1, 3), lab[:, :9].reshape(-1, 3), lab[:, -9:].reshape(-1, 3)])
    back = np.median(edge, 0)
    if np.percentile(np.linalg.norm(edge - back, axis=1), 90) > 7:
        return a
    like = (np.linalg.norm(lab - back, axis=2) < 9) & (a > 127)
    near = cv2.dilate((a <= 127).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    n, cc = cv2.connectedComponents(like.astype(np.uint8), connectivity=4)
    touch = np.unique(cc[like & near])
    gone = np.isin(cc, touch[touch > 0])
    return np.where(gone, 0, a).astype(np.uint8)


def fit(im):
    """Crop to the subject and set it in the square, 2% air around it."""
    ys, xs = np.where(im[..., 3] > 127)
    im = im[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    k = SIZE * .96 / max(im.shape[:2])
    w, h = max(1, round(im.shape[1] * k)), max(1, round(im.shape[0] * k))
    f = im.astype(np.float32)
    f[..., :3] *= f[..., 3:] / 255
    f = cv2.resize(f, (w, h), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    a = np.clip(f[..., 3], 0, 255)
    rgb = np.clip(f[..., :3] / np.maximum(a, 1)[..., None] * 255, 0, 255).astype(np.uint8)
    return rgb, a > 127


def merge(lab, inside, least):
    """Give every speck the colour most of its edge touches, smallest first."""
    for _ in range(3):
        done = True
        for k in np.unique(lab[inside]):
            n, cc, st, _c = cv2.connectedComponentsWithStats(((lab == k) & inside).astype(np.uint8), connectivity=4)
            for i in np.argsort(st[1:, 4]) + 1:
                if st[i, 4] >= least:
                    break
                x, y, w, h = st[i, :4]
                y0, x0 = max(0, y - 2), max(0, x - 2)
                box = (slice(y0, y + h + 2), slice(x0, x + w + 2))
                m = cc[box] == i
                ring = (cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~m & inside[box]
                if ring.any():
                    lab[box][m] = np.bincount(lab[box][ring]).argmax()
                    done = False
        if done:
            break
    return lab


def curve(p, tol):
    """One closed outline: smoothed, thinned, corners kept sharp, curves through the rest."""
    p = p[:, 0, :].astype(np.float32)
    n = len(p)
    if n < 8:
        return ""
    pad = 9
    q = np.vstack([p[-pad:], p, p[:pad]])
    q = np.dstack([cv2.GaussianBlur(q[:, i:i + 1], (1, 13), 1.8) for i in (0, 1)])[pad:-pad, 0]
    v = cv2.approxPolyDP(q.reshape(-1, 1, 2), tol, True)[:, 0]
    if len(v) < 3:
        return ""
    a, b = np.roll(v, 1, 0) - v, np.roll(v, -1, 0) - v
    la, lb = np.linalg.norm(a, axis=1), np.linalg.norm(b, axis=1)
    sharp = ((a * b).sum(1) / np.maximum(la * lb, 1e-6) > -.35) & (np.minimum(la, lb) > 14)
    m = (v + np.roll(v, -1, 0)) / 2
    r = lambda z: f"{z[0]:.0f} {z[1]:.0f}"
    d = "M" + r(m[-1])
    for i in range(len(v)):
        d += (f"L{r(v[i])}L{r(m[i])}" if sharp[i] else f"Q{r(v[i])} {r(m[i])}")
    return d + "Z"


def outlines(mask, tol, least=30):
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    return "".join(curve(c, tol) for c in cs if cv2.contourArea(c) >= least)


def vectorize(src, look="flat", colors=None, inks=None, name="object"):
    im = cv2.imread(str(src), cv2.IMREAD_UNCHANGED)
    if im is None:
        sys.exit(f"Could not read {src}")
    rgb, inside = fit(cut(im))
    person = look == "person"
    colors = min(24, max(2, colors or (len(inks) if inks else 12 if person else 8)))
    for _ in range(4 if person else 2):
        rgb = cv2.bilateralFilter(rgb, 9, 38 if person else 30, 11 if person else 7)
    space = cv2.cvtColor(rgb, cv2.COLOR_BGR2LAB).astype(np.float32)
    if person:                          # even light, so the face keeps its shape in a few tones
        L = space[..., 0]
        lo, hi = np.percentile(L[inside], (2, 98))
        space[..., 0] = np.clip((L - lo) / max(1, hi - lo), 0, 1) * 225 + 15
    pts = space[inside]
    cv2.setRNGSeed(7)
    if inks:                            # tones only: from the darkest ink to the lightest
        q = np.quantile(pts[:, 0], np.linspace(0, 1, len(inks) + 1)[1:-1])
        ids, cols = np.digitize(pts[:, 0], q), inks
    else:
        take = pts[np.random.default_rng(7).choice(len(pts), min(len(pts), 60000), replace=False)]
        _, _, c = cv2.kmeans(take, colors, None, (3, 40, .3), 4, cv2.KMEANS_PP_CENTERS)
        ids = np.concatenate([((p[:, None] - c[None]) ** 2).sum(2).argmin(1) for p in np.array_split(pts, 40)])
        cols = ["#%02x%02x%02x" % tuple(int(x) for x in v[::-1]) for v in cv2.cvtColor(c[None].clip(0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)[0]]
    lab = np.zeros(inside.shape, np.int32)
    lab[inside] = ids
    lab = cv2.medianBlur(lab.astype(np.uint8), 7 if person else 5).astype(np.int32)
    lab = merge(lab, inside, 260 if person else 90)
    order = sorted(np.unique(lab[inside]), key=lambda k: -(lab[inside] == k).sum())
    h, w = inside.shape
    tol, parts = 1.5 if person else 1.1, []
    grow = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    for n, k in enumerate(order):       # large colours first; each reaches a little under the ones drawn after it, so no gaps
        mine, over = (lab == k) & inside, np.isin(lab, order[n + 1:]) & inside
        d = outlines(inside if n == 0 else mine | (over & (cv2.dilate(mine.astype(np.uint8), grow) > 0)), tol)
        if d:
            parts.append(f'<path fill="{cols[k]}" stroke="{cols[k]}" d="{d}"/>')
    x, y = (SIZE - w) // 2, (SIZE - h) // 2
    small = np.zeros((SIZE, SIZE, 4), np.uint8)
    for k in order:
        small[y:y + h, x:x + w][(lab == k) & inside] = [int(cols[k][i:i + 2], 16) for i in (5, 3, 1)] + [255]
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}"><g transform="translate({x} {y})" '
           f'stroke-width="1.6" stroke-linejoin="round" fill-rule="evenodd">{"".join(parts)}</g></svg>')
    return svg, {"width": round(w / SIZE, 3), "height": round(h / SIZE, 3), "colors": [cols[k] for k in order], "bytes": len(svg)}, small


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("picture"); ap.add_argument("out")
    ap.add_argument("--look", choices=["flat", "person"], default="flat")
    ap.add_argument("--colors", type=int); ap.add_argument("--ink", help="colours from dark to light, comma separated")
    ap.add_argument("--name", default="object", help="what it shows, for finding it in the picture")
    ap.add_argument("--thumb", help="also save a small PNG of it here")
    a = ap.parse_args()
    svg, info, small = vectorize(a.picture, a.look, a.colors, a.ink.split(",") if a.ink else None, a.name)
    Path(a.out).write_text(svg)
    if a.thumb:
        cv2.imwrite(a.thumb, cv2.resize(small, (240, 240), interpolation=cv2.INTER_AREA))
    print(json.dumps(info))
