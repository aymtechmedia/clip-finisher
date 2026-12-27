"""Where a small logo can sit for the whole clip: clear of every word, the face and what each app puts on top.

The studio (studio/src/logo.ts) uses the same boxes to turn the logo red while it is being dragged.
"""
import json
from pathlib import Path

import numpy as np

ZONES = Path(__file__).resolve().parent.parent / "studio/data/platforms.json"
SIZE, AIR = {"tall": 92, "wide": 84}, 14
SIDE, TOP = {"tall": 84, "wide": 64}, {"tall": 24, "wide": 56}
# Liked best first: people look for a channel's mark at the top, and the middle is where hands move.
LIKE = {"top left": 0, "top right": .03, "bottom left": .10, "bottom right": .12, "middle left": .16, "middle right": .18}


def face(masks, cx, top, w_max):
    """A box round the face: from the top of the head down, as wide as the head is, from a few cut-outs of the clip."""
    def wide(y):
        got = []
        for m in masks:
            row = m[int(min(max(y, 0), len(m) - 1))]
            a = b = int(min(max(cx, 0), len(row) - 1))
            if row[a]:
                while a > 0 and row[a - 1]:
                    a -= 1
                while b < len(row) - 1 and row[b + 1]:
                    b += 1
                got.append(b - a)
        return float(np.median(got)) if got else 0
    w = wide(top + 60) or w_max * .6
    for _ in range(6):
        w = min(w_max, wide(top + .5 * w) or w)
    return [round(v) for v in (cx - w / 2, top, w, w * 1.3)]


def over(ax, ay, s, b, air=0):
    """How far a square of side s reaches into box b (x, y, w, h), or 0."""
    w = min(ax + s, b[0] + b[2]) - max(ax, b[0]) + air
    h = min(ay + s, b[1] + b[3]) - max(ay, b[1]) + air
    return min(w, h) if w > 0 and h > 0 else 0


def spots(shape, W, H, busy, face_box, person, dur):
    """The best place in each corner and side, best first. `person`: share of the time the speaker covers each pixel."""
    s, side = SIZE[shape], SIDE[shape]
    zones = [(z["x"], z["y"], z["w"], z["h"]) for p in json.loads(ZONES.read_text())["platforms"] if p["format"] == shape for z in p["zones"]]
    small, k = person[::8, ::8], 8
    found = []
    for name, like in LIKE.items():
        v, h = name.split()
        lo, hi = {"top": (TOP[shape], H * .36), "middle": (H * .36, H * .58), "bottom": (H * .58, H - s - TOP[shape])}[v]
        best = None
        for x in ([side] if h == "left" else [W - side - s, W - side - s - 74]):       # a second column, left of the buttons
            for y in range(int(lo), int(hi), 6):
                if any(over(x, y, s, z, 12) for z in zones):
                    continue
                on_face = over(x, y, s, face_box, AIR) > 0
                words = sum(b["e"] - b["s"] for b in busy if over(x, y, s, b["box"], AIR)) / dur
                body = float(small[y // k:(y + s) // k, x // k:(x + s) // k].mean())
                away = {"top": y - lo, "middle": abs(y - (lo + hi) / 2), "bottom": hi - y}[v] / H
                cost = like + 3 * on_face + (1 + 2 * words if words else 0) + .35 * body + .5 * away + (.02 if x != side and x != W - side - s else 0)
                if best is None or cost < best[0]:
                    best = (cost, x, y, words, on_face)
        if best:
            found.append({"name": name, "x": best[1], "y": best[2], "clear": not best[3] and not best[4], "cost": round(best[0], 3)})
    found.sort(key=lambda q: q["cost"])
    good = [q for q in found if q["clear"]]
    return (good or found[:1])[:4]
