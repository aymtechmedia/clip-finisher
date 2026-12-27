#!/usr/bin/env python3
"""Turn the library's pictures into SVG in the house colours, with a small PNG of each.

build_library.py <folder with Muse's own files> [id ...]"""
import json, re, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np

import vectorize as Z
import visuals as V

LIB = Z.ROOT / "library"
HOUSE = [V.INK, V.BLUE, "#8FB0F5", "#CFDDFB", V.GOLD, "#FFE39A", "#E8A317", V.RED, "#C9442B", "#FFC2B0", "#FFFFFF"]
lab = lambda hexes: cv2.cvtColor(np.uint8([[[int(h[i:i + 2], 16) for i in (5, 3, 1)] for h in hexes]]), cv2.COLOR_BGR2LAB)[0].astype(float)


def one(job):
    it, raw = job
    src = Path(raw) / f"{it['id']}.webp"
    if not src.exists():
        return it["id"], None
    for go in range(3):                 # the Mac's cut-out tool can miss when it is busy
        try:
            svg, info, small = Z.vectorize(src, "flat", 10)
            break
        except SystemExit as e:
            if go == 2:
                print(it["id"], e)
                return it["id"], None
    near = {c: HOUSE[int(np.linalg.norm(lab(HOUSE) - v, axis=1).argmin())] for c, v in zip(info["colors"], lab(info["colors"]))}
    for c in near:                      # any navy is the outline, however bright Muse made it
        r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
        if max(r, g) < 56 and b < 160:
            near[c] = V.INK
    svg = re.sub(r"#[0-9a-f]{6}", lambda m: near[m[0]], svg)
    (LIB / it["file"]).write_text(svg)
    for c, to in near.items():
        rgb = [int(c[i:i + 2], 16) for i in (5, 3, 1)]
        small[(small[..., :3] == rgb).all(2) & (small[..., 3] > 0), :3] = [int(to[i:i + 2], 16) for i in (5, 3, 1)]
    (LIB / "thumbs").mkdir(exist_ok=True)
    cv2.imwrite(str(LIB / "thumbs" / f"{it['id']}.png"), cv2.resize(small, (240, 240), interpolation=cv2.INTER_AREA))
    return it["id"], {"w": info["width"], "h": info["height"], "kb": round(len(svg) / 1024, 1)}


if __name__ == "__main__":
    items, only = json.loads((LIB / "items.json").read_text()), sys.argv[2:]
    todo = [(i, sys.argv[1]) for i in items if "draw" in i and (not only or i["id"] in only)]
    with ProcessPoolExecutor(4) as p:
        got = dict(p.map(one, todo))
    for i in items:
        if got.get(i["id"]):
            i.update(got[i["id"]])
    (LIB / "items.json").write_text("[\n" + ",\n".join(json.dumps(i, ensure_ascii=False) for i in items) + "\n]\n")
    print(sum(1 for v in got.values() if v), "made;", "missing:", [k for k, v in got.items() if not v])
