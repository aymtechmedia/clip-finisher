#!/usr/bin/env python3
"""Who is in the picture and who is talking: turn a clip with several people or cameras into one steady view of the speaker.

people.py <work-dir>                      look again and choose by itself
people.py <work-dir> --pick 2:1 3:0       in part 2 show person 1, in part 3 person 0
people.py <work-dir> --pick 2:1@10.5-12   the same, only from 10.5 to 12 seconds

The clip is split into parts: a new one at every camera change, and inside a shot with several people when somebody else starts to talk.
Every part is moved and enlarged so that its person's head is at the same place and size. After that the clip looks like any other
clip of one person, and nothing further on has to know. The rule: never two people on screen, always the one who talks. Writes people.json; wide.mp4 keeps the untouched picture. A clip of one
person in one shot is left exactly as it is.
"""
import json, re, subprocess, sys
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
FF = ["ffmpeg", "-nostdin", "-v", "error", "-y"]
STEP = 3                    # faces are read in every third frame: ten times a second


def tool(name):
    binary, src = ROOT / "bin" / name, ROOT / f"scripts/{name}.swift"
    if not binary.exists() or binary.stat().st_mtime < src.stat().st_mtime:
        binary.parent.mkdir(exist_ok=True)
        subprocess.run(["swiftc", "-O", str(src), "-o", str(binary)], check=True)
    return binary


def size_of(video):
    s = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(video)], text=True)
    return tuple(map(int, s.strip().split(",")[:2]))


def chin(video, n=14):
    """Where the speaker's chin is, in pixels of the footage: low enough for most of the clip. None when no face is seen."""
    w, h = size_of(video)
    count = int(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=nb_frames", "-of", "csv=p=0", str(video)], text=True).strip().strip(",") or 300)
    dec = subprocess.Popen(FF + ["-i", str(video), "-vf", f"select=not(mod(n\\,{max(1, count // n)}))", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "bgra", "-"], stdout=subprocess.PIPE)
    rows = [json.loads(x)["f"] for x in subprocess.run([str(tool("faces")), str(w), str(h)], stdin=dec.stdout, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True).stdout.splitlines()]
    dec.stdout.close(); dec.wait()
    low = [max(r, key=lambda q: q[3]) for r in rows if r]
    return round(float(np.percentile([q[1] + q[3] for q in low], 75)), 1) if low else None


def camera_changes(video):
    log = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-i", str(video), "-an", "-vf", "scale=320:-2,select='gt(scene,0.18)',metadata=print:file=-",
                          "-f", "null", "-"], capture_output=True, text=True).stdout
    return [round(float(t) * 30) for t in re.findall(r"pts_time:([\d.]+)", log)]


def heads_in(line):
    """People in one frame: [x, y, size, lips]. Size is about the height of the face; lips is None when the face is not seen."""
    d, out = json.loads(line), []
    for x, y, w, h, lips, _ in d["f"]:
        out.append([x + w / 2, y + h / 2, h, lips])
    for hx, hy, nx, ny, _, sure in d["b"]:                  # bodies are also found from the side or behind
        s = float(np.hypot(hx - nx, hy - ny)) / 1.2
        if sure > .5 and s > 20 and not any(abs(p[0] - hx) < p[2] and abs(p[1] - hy) < p[2] for p in out):
            out.append([hx, hy, s, None])
    return out


def tracks(rows, first):
    """The same person from frame to frame. Returns [{frames, x, y, size, lips}], biggest first."""
    found = []
    for i, people in enumerate(rows):
        free = list(found)
        for p in sorted(people, key=lambda p: -p[2]):
            near = [t for t in free if np.hypot(t["x"][-1] - p[0], t["y"][-1] - p[1]) < 1.1 * max(p[2], t["size"][-1]) and .5 < p[2] / t["size"][-1] < 2]
            t = min(near, key=lambda t: np.hypot(t["x"][-1] - p[0], t["y"][-1] - p[1])) if near else None
            if t is None:
                t = {"at": [], "x": [], "y": [], "size": [], "lips": []}
                found.append(t)
            else:
                free.remove(t)
            t["at"].append(first + i * STEP)
            for k, v in zip(("x", "y", "size", "lips"), p):
                t[k].append(v)
    found = [t for t in found if len(t["at"]) >= max(2, .35 * len(rows))]
    return sorted(found, key=lambda t: -np.median(t["size"]))


def talking(greys, t, frames):
    """How much this person's mouth is at work in each frame: movement around the mouth against the top of the head, and the lips themselves."""
    x, y, s = (float(np.median(t[k])) for k in ("x", "y", "size"))
    k = greys[0].shape[1] / t["w"]

    def moves(y0, y1):
        cut = [g[int(max(0, (y + y0 * s) * k)):int((y + y1 * s) * k) + 1, int(max(0, (x - .6 * s) * k)):int((x + .6 * s) * k) + 1] for g in greys]
        return np.array([0.] + [float(np.abs(a - b).mean()) for a, b in zip(cut, cut[1:])]) / (np.mean([c.std() for c in cut]) + 1e-3)
    mouth, brow = moves(.1, .75), moves(-.6, 0)
    lips = np.full(len(frames), np.nan)
    for a, v in zip(t["at"], t["lips"]):
        if v is not None:
            lips[(a - frames[0]) // STEP] = v
    return mouth, brow, lips


def score(m, a, b):
    mouth, brow, lips = (v[max(0, a):b] for v in m)
    seen = np.isfinite(lips)
    return float(np.log((mouth.mean() + .004) / (brow.mean() + .004))), (float(np.log(np.nanstd(lips) + .003)) if seen.sum() > 5 and seen.mean() > .3 else None)


def lead(ms, a, b):
    """A score per person for one stretch. The lips count only when they can be seen on everybody."""
    r = [score(m, a, b) for m in ms]
    return [q + (l if all(z[1] is not None for z in r) else 0) for q, l in r]


def scan(work, video):
    w, h = size_of(video)
    k = 960 if w > 960 else w
    dec = subprocess.Popen(FF + ["-i", str(video), "-vf", f"select=not(mod(n\\,{STEP}))", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "bgra", "-"], stdout=subprocess.PIPE)
    see = subprocess.Popen([str(tool("faces")), str(w), str(h)], stdin=dec.stdout, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    dec.stdout.close()
    lines = see.stdout.read().splitlines()
    failed = see.wait()
    if dec.wait() or failed:
        sys.exit("looking for people failed")
    rows, total = [heads_in(l) for l in lines], round(float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)], text=True)) * 30)
    edges = [0] + [c for c in camera_changes(video) if 6 < c < total - 6] + [total]
    edges = [e for i, e in enumerate(edges) if i == 0 or e - edges[i - 1] > 5 or e == total]
    words = json.loads((work / "words.json").read_text()) if (work / "words.json").exists() else []
    gaps = [round((a["e"] + b["s"]) / 2 * 30) for a, b in zip(words, words[1:])]
    parts, greys = [], None
    for a, b in zip(edges, edges[1:]):
        i0, i1 = -(-a // STEP), max(-(-a // STEP) + 1, -(-b // STEP))
        ts = tracks(rows[i0:i1], i0 * STEP)
        if ts:
            big = np.median(ts[0]["size"])
            crowd = [t for t in ts if np.median(t["size"]) < .5 * big]          # an audience, a picture on the wall
            ts = [t for t in ts if np.median(t["size"]) >= .5 * big]
        else:
            crowd = []
        ts.sort(key=lambda t: np.median(t["x"]))
        turns, sure = [(a, b, 0)], True
        if len(ts) > 1:
            if greys is None:
                raw = subprocess.run(FF + ["-i", str(video), "-vf", f"select=not(mod(n\\,{STEP})),scale={k}:-2,gblur=1", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                                     capture_output=True, check=True).stdout
                gh = round(h * k / w / 2) * 2
                greys = np.frombuffer(raw, np.uint8).reshape(-1, gh, k)
            fr, g = [i * STEP for i in range(i0, i1)], [x.astype(np.float32) for x in greys[i0:i1]]
            ms = [talking(g, {**t, "w": w}, fr) for t in ts]
            turns, sure = who(ms, a, b, i0, i1, gaps)
        for s, e, pick in turns:
            parts.append({"s": s, "e": e, "pick": pick, "sure": sure, "crowd": [[round(float(np.median(t[q]))) for q in ("x", "y")] for t in crowd], "people": [
                {"x": round(float(np.median(t["x"])), 1), "y": round(float(np.median(t["y"])), 1), "size": round(float(np.median(t["size"])), 1),
                 "path": [[at, round(x, 1), round(y, 1)] for at, x, y in zip(t["at"], t["x"], t["y"]) if s <= at < e]} for t in ts]})
    d = {"width": w, "height": h, "frames": total, "parts": parts}
    if needed(d):
        centre_heads(video, w, h, parts)
    return d


def centre_heads(video, w, h, parts):
    """The middle of the face is not the middle of the head when somebody looks aside: take it from the cut-out."""
    cap, frames, about = cv2.VideoCapture(str(video)), [], []
    for p in parts:
        for t in (.2, .5, .8) if p["people"] else ():
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(p["s"] + (p["e"] - p["s"]) * t))
            f = cap.read()[1]
            if f is not None:
                frames.append(cv2.cvtColor(f, cv2.COLOR_BGR2BGRA).tobytes()); about.append(p)
    if not frames:
        return
    out = subprocess.run([str(tool("matte")), str(w), str(h)], input=b"".join(frames), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout
    masks = np.frombuffer(out[:len(out) // (w * h) * w * h], np.uint8).reshape(-1, h, w)
    for p in parts:
        for q in p["people"]:
            found = []
            for m, own in zip(masks, about):
                if own is not p:
                    continue
                at = min(q["path"], key=lambda r: abs(r[0] - (p["s"] + p["e"]) / 2)) if q["path"] else [0, q["x"], q["y"]]
                x0, x1 = int(max(0, at[1] - 1.1 * q["size"])), int(at[1] + 1.1 * q["size"])
                for row in m[int(max(0, q["y"] - .7 * q["size"])):int(q["y"] + .2 * q["size"]):4, x0:x1] > 128:
                    k = np.flatnonzero(row)
                    if len(k) > .3 * q["size"]:
                        found.append(x0 + (k[0] + k[-1]) / 2 - at[1])
            if len(found) > 5:
                move = round(float(np.clip(np.median(found), -.7 * q["size"], .7 * q["size"])), 1)
                q["x"] = round(q["x"] + move, 1)
                q["path"] = [[a, round(x + move, 1), y] for a, x, y in q["path"]]


def who(ms, a, b, i0, i1, gaps, reach=9, stay=1.2):
    """The cheapest story of who talks when: every change of person costs something, so a laugh or a nod does not cut away."""
    n = i1 - i0
    centres = list(range(0, n, 5)) or [0]
    S = np.array([lead(ms, c - reach, c + reach) for c in centres])
    S -= S.mean(1, keepdims=True)
    whole = lead(ms, 0, n)
    S = .7 * S + .3 * (np.array(whole) - np.mean(whole))
    best, back = S[0].copy(), []
    for row in S[1:]:
        move = best.max() - 2.2
        back.append(np.where(best >= move, np.arange(len(best)), best.argmax()))
        best = np.maximum(best, move) + row
    p = [int(best.argmax())]
    for bk in reversed(back):
        p.append(int(bk[p[-1]]))
    p.reverse()
    turns = [[a, b, p[0]]]
    for i in range(1, len(p)):
        if p[i] != p[i - 1]:
            at = (i0 + (centres[i] + centres[i - 1]) // 2) * STEP
            at = min((g for g in gaps if abs(g - at) < 24 and a < g < b), key=lambda g: abs(g - at), default=at)      # change between two words
            turns[-1][1] = at
            turns.append([at, b, p[i]])
    while len(turns) > 1:                                    # a turn too short to look at goes to its neighbour
        k = min(range(len(turns)), key=lambda k: turns[k][1] - turns[k][0])
        if turns[k][1] - turns[k][0] >= stay * 30:
            break
        s, e, _ = turns.pop(k)
        if k:
            turns[k - 1][1] = e
        else:
            turns[0][0] = s
        for q in range(len(turns) - 1, 0, -1):
            if turns[q][2] == turns[q - 1][2]:
                turns[q - 1][1] = turns.pop(q)[1]
    margin = sorted(whole)[-1] - sorted(whole)[-2]
    off = [max(row) - row[q] for row, q in zip(np.array([lead(ms, c - 7, c + 7) for c in centres]), p)]
    return turns, bool((margin > .25 or len(turns) > 1) and not any(x > .1 and y > .1 and x + y > .7 for x, y in zip(off, off[1:])))     # a second of doubt: ask


def needed(d):
    return len(d["parts"]) > 1 or any(len(p["people"]) > 1 for p in d["parts"])


def view(d):
    """For each part: how much to enlarge and where the head goes. Heads end up at one height, one place and nearly one size."""
    w, h, up = d["width"], d["height"], []
    main = [(p, p["people"][p["pick"]]) for p in d["parts"] if p["people"]]
    if not main:
        return [None] * len(d["parts"]), w
    sizes = np.concatenate([np.full(p["e"] - p["s"], q["size"]) for p, q in main])
    goal = max(.2 * h, float(np.median(sizes)))
    most = 2.1 * h / 1080
    zoom = [min(most, max(1, goal / q["size"])) for _, q in main]
    tops = [max(4, q["y"] - .8 * q["size"]) for _, q in main]                  # the hair is a bit above the face
    top = min(.25 * h, *(z * t for z, t in zip(zoom, tops)))
    zoom = [max(z, (h - top) / (h - t)) for z, t in zip(zoom, tops)]             # no gap at the bottom
    lo, hi = max(w - z * (w - q["x"]) for z, (_, q) in zip(zoom, main)), min(z * q["x"] for z, (_, q) in zip(zoom, main))
    # Never two people on screen. In 16:9 that means: nobody else inside the whole picture.
    also_wide = lo <= hi and not any(-.8 * o["size"] * z < np.clip(w / 2, lo, hi) + z * (o["x"] - q["x"]) < w + .8 * o["size"] * z
                                     for z, (p, q) in zip(zoom, main) for o in p["people"] if o is not q)
    out_w = w if also_wide else min(w, round(.45 * h) * 2)                        # too far apart for 16:9: a narrow picture, without the others in it
    tx = float(np.clip(w / 2, lo, hi)) if also_wide else out_w / 2
    half = 540 * (h - top) / 1440                                                # what a 9:16 picture shows on each side
    shift = []
    for i, (p, q) in enumerate(main):                                            # somebody sits close: step aside, then come closer
        move = 0.
        for side in (-1, 1):
            near = [(o["x"] - q["x"]) * side - .75 * o["size"] for o in p["people"] if o is not q and (o["x"] - q["x"]) * side > 0]
            if near and zoom[i] * min(near) < half:
                room = max(min(near), .55 * q["size"])
                zoom[i] = min(max(zoom[i], .72 * half / room), 1.5 * zoom[i], 1.3 * most)
                move += side * max(0, half - zoom[i] * room)
        shift.append(float(np.clip(move, -.3 * half, .3 * half)))
    it, res = iter(zip(zoom, tops, main, shift)), []
    for p in d["parts"]:
        if not p["people"]:
            res.append(None); continue
        z, t, (_, q), aside = next(it)
        x = tx
        if not also_wide:
            x = min(max(tx + aside, tx + half - z * (w - q["x"])), tx - half + z * q["x"]) if z * w > 2 * half else tx
        p["both"] = any(abs(x + z * (o["x"] - q["x"]) - out_w / 2) - .5 * z * o["size"] < (w / 2 if also_wide else half) for o in p["people"] if o is not q)
        res.append({"z": z, "x": x, "top": top, "from_x": q["x"], "from_top": t, "q": q})
    return res, out_w


def path(part, v):
    """Follow somebody who walks about; hold still for somebody who does not."""
    n, q = part["e"] - part["s"], v["q"]
    pts = q["path"]
    if len(pts) < 4:
        return np.full(n, v["from_x"])
    xs = np.interp(np.arange(part["s"], part["e"]), [p[0] for p in pts], [p[1] for p in pts])
    if np.percentile(xs, 95) - np.percentile(xs, 5) < 1.0 * q["size"]:
        return np.full(n, v["from_x"])
    return cv2.GaussianBlur(xs.astype(np.float32)[None], (0, 0), 24, borderType=cv2.BORDER_REPLICATE)[0]


def lights(work, d):
    """Cameras in one room differ in brightness: a curve per part that brings its face to the level of the others."""
    cap, seen = cv2.VideoCapture(str(work / "wide.mp4")), []
    for p in d["parts"]:
        v = []
        if p["people"]:
            q = p["people"][p["pick"]]
            x, y, r = int(q["x"]), int(q["y"]), int(q["size"] * .5)
            for k in np.linspace(p["s"] + 1, p["e"] - 2, 4).astype(int):
                cap.set(cv2.CAP_PROP_POS_FRAMES, int(k))
                f = cap.read()[1]
                if f is not None:
                    v.append(np.percentile(cv2.cvtColor(f[max(0, y - r):y + r, max(0, x - r):x + r], cv2.COLOR_BGR2GRAY), 85) / 255)
        seen.append(float(np.clip(np.median(v), .04, .96)) if v else None)
    known = [(v, p["e"] - p["s"]) for v, p in zip(seen, d["parts"]) if v]
    if len(known) < 2:
        return [None] * len(seen)
    goal = float(np.median(np.concatenate([np.full(n, v) for v, n in known])))
    res = []
    for v in seen:
        g = float(np.clip(goal * (1 - v) / (v * (1 - goal)), .7, 2)) if v else 1       # lifts the face; black stays black
        x = np.arange(256) / 255
        res.append(None if abs(g - 1) < .1 else (x * g / (1 + (g - 1) * x) * 255).round().astype(np.uint8))
    return res


def moves(d):
    """Per frame: how the picture is moved and enlarged (None: nobody there), and where other people's faces end up."""
    views, out_w = view(d)
    move, away = [], []
    for part, v in zip(d["parts"], views):
        xs = path(part, v) if v else None
        others = [(q["x"], q["y"]) for n, q in enumerate(part["people"]) if n != part["pick"]] + [tuple(c) for c in part["crowd"]]
        for i in range(part["e"] - part["s"]):
            if not v:
                move.append(None); away.append([]); continue
            z = v["z"]
            M = np.float32([[z, 0, v["x"] - z * xs[i]], [0, z, v["top"] - z * v["from_top"]]])
            to = lambda x, y: (round(M[0, 0] * x + M[0, 2]), round(M[1, 1] * y + M[1, 2]))
            move.append(M); away.append([to(x, y) for x, y in others])
    return move, away, out_w


def follow(work, d):
    """Make cut.mp4 from wide.mp4."""
    w, h = d["width"], d["height"]
    move, _, out_w = moves(d)
    light = [lut for part, lut in zip(d["parts"], lights(work, d)) for _ in range(part["e"] - part["s"])]
    dec = subprocess.Popen(FF + ["-i", str(work / "wide.mp4"), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{out_w}x{h}", "-r", "30", "-i", "-",
                            "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", "-pix_fmt", "yuv420p", str(work / "follow.mp4")], stdin=subprocess.PIPE)
    for M, lut in zip(move, light):
        raw = dec.stdout.read(w * h * 3)
        if len(raw) < w * h * 3:
            break
        f = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
        if M is None:                                                            # nobody there: the middle of the shot
            enc.stdin.write(f[:, (w - out_w) // 2:(w - out_w) // 2 + out_w].tobytes()); continue
        f = cv2.warpAffine(f, M, (out_w, h), flags=cv2.INTER_CUBIC if M[0, 0] > 1.01 else cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        enc.stdin.write((f if lut is None else cv2.LUT(f, lut)).tobytes())
    enc.stdin.close()
    if enc.wait() or dec.wait():
        sys.exit("following the speaker failed")
    (work / "follow.mp4").replace(work / "cut.mp4")
    return out_w


def cut_out(work, d):
    """The speaker's mask for every frame, in mask.mkv, made with the Mac's own tool: no cost, no account."""
    w, h = size_of(work / "cut.mp4")
    away, extra = moves(d)[1] if needed(d) else [], []                            # one person in one shot: everything in front of the room is kept
    if any(away):
        (work / "away.txt").write_text("\n".join(" ".join(f"{x},{y}" for x, y in p if 0 <= x < w and 0 <= y < h) for p in away) + "\n")
        extra = [str(work / "away.txt")]
    dec = subprocess.Popen(FF + ["-i", str(work / "cut.mp4"), "-f", "rawvideo", "-pix_fmt", "bgra", "-"], stdout=subprocess.PIPE)
    mat = subprocess.Popen([str(tool("matte")), str(w), str(h), *extra], stdin=dec.stdout, stdout=subprocess.PIPE)
    dec.stdout.close()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}", "-r", "30", "-i", "-", "-c:v", "ffv1", str(work / "mask.new.mkv")], stdin=mat.stdout, check=True)
    if dec.wait() or mat.wait():
        sys.exit("cut-out failed")
    (work / "away.txt").unlink(missing_ok=True)
    (work / "mask.new.mkv").replace(work / "mask.mkv")


def show(work, d):
    """Apply the choice in people.json. Returns what prep.json should remember."""
    if not needed(d):
        (work / "people.json").write_text(json.dumps(d))
        if (work / "wide.mp4").exists():
            (work / "wide.mp4").replace(work / "cut.mp4")
        cut_out(work, d)
        return {}
    if not (work / "wide.mp4").exists():
        (work / "cut.mp4").replace(work / "wide.mp4")
    out_w = follow(work, d)
    (work / "people.json").write_text(json.dumps(d))                             # view() marks parts where somebody else could not be kept out
    cut_out(work, d)
    return {"follow": True, "tall_only": out_w < d["width"], "width": out_w}


def main():
    work, picks = Path(sys.argv[1]), sys.argv[3:] if sys.argv[2:3] == ["--pick"] else None
    prep = json.loads((work / "prep.json").read_text())
    if picks:
        d = json.loads((work / "people.json").read_text())
        for p in sorted(picks, key=lambda p: -int(p.split(":")[0])):                # from the back, so that part numbers stay right while splitting
            p, _, span = p.partition("@")
            i, k = map(int, p.split(":"))
            if not (0 <= i < len(d["parts"]) and 0 <= k < len(d["parts"][i]["people"])):
                sys.exit(f"There is no person {k} in part {i}.")
            old = d["parts"][i]
            s, e = (max(old["s"], min(old["e"], round(float(t) * 30))) for t in span.split("-")) if span else (old["s"], old["e"])
            if e - s < 15:
                sys.exit(f"Give at least half a second inside part {i}, which runs from {old['s'] / 30:.1f} to {old['e'] / 30:.1f}.")
            d["parts"][i:i + 1] = [{**old, "s": a, "e": b, "pick": q, "sure": True, "people": [{**o, "path": [r for r in o["path"] if a <= r[0] < b]} for o in old["people"]]}
                                   for a, b, q in ((old["s"], s, old["pick"]), (s, e, k), (e, old["e"], old["pick"])) if b > a]
    else:
        d = scan(work, work / "wide.mp4" if (work / "wide.mp4").exists() else work / "cut.mp4")
    prep = {**{k: v for k, v in prep.items() if k not in ("follow", "tall_only")}, "width": d["width"]}
    prep.update(show(work, d))
    (work / "prep.json").write_text(json.dumps(prep, indent=1))
    for i, p in enumerate(d["parts"]):
        print(f"part {i}: {p['s'] / 30:.1f}-{p['e'] / 30:.1f} s, {len(p['people'])} people, shows {p['pick'] if p['people'] else 'nobody'}{'' if p['sure'] else ' (not sure)'}")


if __name__ == "__main__":
    main()
