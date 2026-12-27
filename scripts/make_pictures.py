#!/usr/bin/env python3
"""Make the library's missing pictures with Muse (about one cent each), then turn each into SVG.

make_pictures.py <folder for Muse's own files> [id ...]     needs META_AI_API_KEY in the environment
Every picture gets the same look and the same colours, so they read as one set. Look at library/sheet.png after."""
import base64, json, os, subprocess, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LIB = Path(__file__).resolve().parent.parent / "library"
LOOK = (" Bold flat vector sticker illustration, one even thick dark navy outline around every shape, solid flat colours only: cobalt blue, warm golden yellow, coral red, white, with a little light blue. "
        "No gradients, no shading, no texture, simple rounded geometric shapes, few details, cheerful and clear at a small size. One single subject, whole subject in frame with generous empty space on every side, "
        "centred on a completely plain flat mint green background. No shadow on the ground, no text, no letters, no numbers, no border.")


def one(it, raw):
    f = raw / f"{it['id']}.webp"
    for go in range(3):
        if f.exists():
            break
        try:
            body = json.dumps({"model": "muse-image-1.0", "prompt": f"{it['draw'][0].upper()}{it['draw'][1:]}.{LOOK}", "size": "1024x1024", "n": 1}).encode()
            r = urllib.request.Request("https://api.meta.ai/v1/images/generations", data=body, headers={"Authorization": "Bearer " + os.environ["META_AI_API_KEY"], "Content-Type": "application/json"})
            f.write_bytes(base64.b64decode(json.load(urllib.request.urlopen(r, timeout=200))["data"][0]["b64_json"]))
        except Exception as e:
            why = str(e)[:140]
    return f"{it['id']} ok" if f.exists() else f"{it['id']} FAILED {why}"


if __name__ == "__main__":
    raw = Path(sys.argv[1]); raw.mkdir(parents=True, exist_ok=True)
    items = [i for i in json.loads((LIB / "items.json").read_text()) if "draw" in i and (i["id"] in sys.argv[2:] or not sys.argv[2:])]
    with ThreadPoolExecutor(20) as p:
        for line in p.map(lambda i: one(i, raw), items):
            print(line, flush=True)
