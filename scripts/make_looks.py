#!/usr/bin/env python3
"""Draw library pictures again in another drawing style, as small SVGs that take any brand's colours.

make_looks.py <folder for Muse's own files> <ink|cutout|engraving|all> [id ...]     needs META_AI_API_KEY, about one cent a picture
Files already in the folder are used again. Result: library/looks/<style>/<id>.svg"""
import base64, json, os, re, sys, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np

import vectorize as Z
import visuals as V

LIB = Path(__file__).resolve().parent.parent / "library"
END = " One single subject, whole subject in frame with generous empty space on every side, centred on a completely plain flat {} background. No shadow on the ground, no text, no letters, no numbers, no border, no frame."
# prompt, background, number of inks, and which of the library's colours each ink stands for (visuals.wear() then dresses them)
LOOKS = {
    "ink": ("Loose confident brush-and-ink drawing: uneven black brush strokes that swell and taper, dry-brush ends, only a few lines, with one flat patch of warm tomato colour placed slightly off-register behind the lines. "
            "Editorial magazine illustration, sophisticated, lots of white inside the shape.", "white", 4, {"#111111": V.INK, "#D9573F": V.BLUE, "#FFFFFF": "#FFFFFF"}),
    "cutout": ("Cut-paper collage in the spirit of mid-century modern design: overlapping hand-cut paper shapes with slightly wonky scissor edges, NO outlines at all, flat colours only: deep forest green, terracotta, blush pink, cream and mustard. "
               "Bold abstracted shapes, artful and grown-up.", "pale sky blue", 6, {"#0B4F3C": V.BLUE, "#BF5B3B": V.RED, "#E9A9A0": "#FFC2B0", "#F2E6CB": "#FFE39A", "#C98A1E": V.GOLD}),
    "engraving": ("Vintage copperplate engraving from a 19th-century encyclopedia: fine black hatching and cross-hatching, realistic and detailed, black ink only on white inside the subject, high contrast.", "white", 2, {"#111111": V.INK, "#FFFFFF": "#FFFFFF"}),
}
rgb = lambda h: np.float32([int(h[i:i + 2], 16) for i in (1, 3, 5)])


def draw(job):
    look, i, what, raw = job
    f, why = raw / f"{look}-{i}.webp", ""
    for _ in range(3):
        if f.exists():
            return None
        try:
            body = json.dumps({"model": "muse-image-1.0", "prompt": f"{what[0].upper()}{what[1:]}. {LOOKS[look][0]}{END.format(LOOKS[look][1])}", "size": "1024x1024", "n": 1}).encode()
            r = urllib.request.Request("https://api.meta.ai/v1/images/generations", data=body, headers={"Authorization": "Bearer " + os.environ["META_AI_API_KEY"], "Content-Type": "application/json"})
            f.write_bytes(base64.b64decode(json.load(urllib.request.urlopen(r, timeout=200))["data"][0]["b64_json"]))
        except Exception as e:
            why = str(e)[:140]
    return None if f.exists() else f"{look} {i} NOT DRAWN {why}"


def trace(job):
    look, i, _, raw = job
    src, inks = raw / f"{look}-{i}.webp", LOOKS[look][3]
    if not src.exists():
        return None
    for go in range(3):                 # the Mac's cut-out tool can miss when it is busy
        try:
            svg = Z.vectorize(str(src), "flat", LOOKS[look][2])[0]
            break
        except SystemExit as e:
            if go == 2:
                return f"{look} {i} NOT TRACED {e}"
    svg = re.sub(r"#[0-9a-fA-F]{6}", lambda m: inks[min(inks, key=lambda q: np.linalg.norm(rgb(q) - rgb(m[0])))], svg)
    out = LIB / "looks" / look / f"{i}.svg"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(svg)
    return f"{look} {i} {len(svg) // 1024} KB"


if __name__ == "__main__":
    raw = Path(sys.argv[1]); raw.mkdir(parents=True, exist_ok=True)
    looks, only = list(LOOKS) if sys.argv[2] == "all" else [sys.argv[2]], sys.argv[3:]
    items = [(i["id"], i.get("draw") or f"a {i['name'].lower()}") for i in json.loads((LIB / "items.json").read_text()) if not only or i["id"] in only]
    jobs = [(k, i, what, raw) for k in looks for i, what in items]
    with ThreadPoolExecutor(16) as p:
        print("\n".join(x for x in p.map(draw, jobs) if x))
    with ProcessPoolExecutor(3) as p:
        print("\n".join(x for x in p.map(trace, jobs) if x))
