"""Paper cut-out visuals that land on the word they illustrate: cards, drawings, photo stickers, diagrams.

Any style can use them: add "cards" to the plan (see SKILL.md). Every position in time is a word number, so the
pictures follow the voice. All drawings are ours, made here as code.
"""
import math
import os
import random
import re
import shutil
from html import escape
from pathlib import Path

import cv2
import numpy as np

INK, BLUE, GOLD, PAPER, RED = "#1B1F2A", "#2B50C8", "#FFC93C", "#FBFAF6", "#F2674A"

# ---------------------------------------------------------------- colours
# Every drawing is stored in the colours above and dressed in the clip's own when it is used: the style's, or the brand's.
_dress = {}


def mix(a, b, k):
    a, b = ([int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return "#" + "".join(f"{round(x + (y - x) * k):02X}" for x, y in zip(a, b))


def light(c):
    return sum(int(c[i:i + 2], 16) * k for i, k in ((1, .30), (3, .59), (5, .11))) / 255


def brand_palette(accent):
    """One colour is enough: a pale and a deep version of it stand in for the other two."""
    return {"ink": mix("#14161B", accent, .10), "colors": [accent, mix(accent, "#FFFFFF", .72), mix(accent, "#14161B", .42)]}


def wear(p):
    _dress.clear()
    ink, (a, b, c) = p["ink"], p["colors"]
    if (a, b, c) != (BLUE, GOLD, RED):
        _dress.update({INK: ink, BLUE: a, "#8FB0F5": mix(a, "#FFFFFF", .48), "#CFDDFB": mix(a, "#FFFFFF", .78), GOLD: b, "#FFE39A": mix(b, "#FFFFFF", .5),
                       "#E8A317": mix(b, ink, .22), "#F7B733": b, RED: c, "#C9442B": mix(c, ink, .28), "#FFC2B0": mix(c, "#FFFFFF", .62)})


def tint(text):
    return re.sub(r"#[0-9a-fA-F]{6}", lambda m: _dress.get(m[0].upper(), m[0]), text) if _dress else text

# ---------------------------------------------------------------- drawings, each on a 100 x 100 square
A = f'fill="{GOLD}"'
B = f'fill="{BLUE}"'
C = f'fill="{RED}"'
N = 'fill="none"'
WH = 'fill="#fff"'
DOT = f'fill="{INK}" stroke="none"'
ICONS = {
    "cat": f'<path {A} d="M22 44 L20 18 L38 30 Q50 26 62 30 L80 18 L78 44 Q84 74 50 80 Q16 74 22 44Z"/><circle {DOT} cx="39" cy="50" r="4"/><circle {DOT} cx="61" cy="50" r="4"/>'
           f'<path {N} d="M46 60 L50 64 L54 60 M50 64 V68 M30 60 L14 57 M30 66 L15 69 M70 60 L86 57 M70 66 L85 69"/>',
    "dog": f'<path {WH} d="M28 30 Q50 18 72 30 L74 58 Q70 82 50 82 Q30 82 26 58Z"/><path {B} d="M28 30 Q12 28 14 54 Q18 64 26 56Z M72 30 Q88 28 86 54 Q82 64 74 56Z"/>'
           f'<circle {DOT} cx="40" cy="48" r="4"/><circle {DOT} cx="60" cy="48" r="4"/><ellipse {DOT} cx="50" cy="60" rx="7" ry="5"/><path {N} d="M50 65 Q50 72 42 71 M50 65 Q50 72 58 71"/>',
    "bird": f'<path {C} d="M20 54 Q22 28 48 28 Q62 28 66 42 L84 46 L68 54 Q64 76 40 74 L16 82Z"/><path {WH} d="M34 52 Q46 44 56 56 Q44 68 34 52Z"/><circle {DOT} cx="55" cy="40" r="3.6"/><path {N} d="M42 74 V86 M50 73 V86"/>',
    "fish": f'<path {B} d="M14 50 Q36 22 64 48 L86 32 V70 L64 54 Q36 78 14 50Z"/><circle fill="#fff" cx="32" cy="46" r="5"/><path {N} d="M46 38 Q52 50 46 62"/>',
    "car": f'<path {C} d="M10 62 V50 Q12 46 24 45 L34 30 H62 L76 45 Q90 46 90 54 V62Z"/><path {WH} d="M32 45 L39 35 H49 V45Z M54 45 V35 H60 L69 45Z"/><circle {WH} cx="30" cy="64" r="10"/><circle {WH} cx="70" cy="64" r="10"/>',
    "boat": f'<path {B} d="M12 62 H88 L76 82 H24Z"/><path {WH} d="M48 12 V56 H20Z"/><path {A} d="M54 22 V56 H78Z"/>',
    "bike": f'<circle {N} cx="26" cy="62" r="17"/><circle {N} cx="74" cy="62" r="17"/><path {N} stroke="{RED}" d="M26 62 L40 36 H64 L74 62 M40 36 L50 62 L64 36 M26 62 H50"/><path {N} d="M34 32 H46 M64 36 L62 26 H72"/>',
    "tree": f'<path {A} d="M44 60 H56 V88 H44Z"/><path {B} d="M50 10 Q74 10 74 30 Q88 38 80 54 Q70 68 50 62 Q30 68 20 54 Q12 38 26 30 Q26 10 50 10Z"/>',
    "flower": f'<path {N} d="M50 50 V90 M50 78 Q36 78 32 66 M50 72 Q64 72 68 60"/><g {C}><circle cx="50" cy="20" r="11"/><circle cx="68" cy="33" r="11"/><circle cx="61" cy="53" r="11"/><circle cx="39" cy="53" r="11"/><circle cx="32" cy="33" r="11"/></g><circle {A} cx="50" cy="37" r="10"/>',
    "cup": f'<path {WH} d="M22 34 H70 V66 Q70 80 56 80 H36 Q22 80 22 66Z"/><path {N} d="M70 42 Q88 42 86 54 Q84 66 70 64 M36 24 Q32 18 37 12 M52 24 Q48 18 53 12"/><path {A} d="M22 48 H70 V58 H22Z"/>',
    "chair": f'<path {A} d="M30 10 H68 V48 H30Z"/><path {B} d="M24 48 H74 V60 H24Z"/><path {N} d="M30 60 V90 M68 60 V90 M43 12 V46 M55 12 V46"/>',
    "house": f'<path {WH} d="M22 46 H78 V86 H22Z"/><path {C} d="M12 48 L50 14 L88 48Z"/><path {B} d="M43 60 H57 V86 H43Z"/><path {A} d="M28 54 H38 V64 H28Z M62 54 H72 V64 H62Z"/>',
    "apple": f'<path {C} d="M50 34 Q30 20 20 42 Q14 72 38 86 Q50 80 62 86 Q86 72 80 42 Q70 20 50 34Z"/><path {N} d="M50 34 Q48 22 54 12"/><path {A} d="M54 24 Q66 10 78 18 Q70 30 54 24Z"/>',
    "door": f'<path {WH} d="M20 90 V10 H72 V90"/><path {A} d="M20 10 L56 20 V96 L20 90Z"/><circle {DOT} cx="48" cy="58" r="3.6"/><path {N} d="M8 90 H20 M72 90 H92"/>',
    "locked": f'<path {B} d="M22 8 H78 V92 H22Z"/><path {N} stroke="#fff" stroke-width="2.4" d="M31 17 H69 V34 H31Z M31 74 H69 V84 H31Z"/><path {N} d="M41 50 V44 Q41 36 50 36 Q59 36 59 44 V50"/><path {A} d="M35 49 H65 V69 H35Z"/><circle {DOT} cx="50" cy="57" r="3.4"/><path {DOT} d="M48.4 57 H51.6 V64 H48.4Z"/><path {N} d="M8 92 H92"/>',
    "tape": '<path fill="#2B50C8" d="M8 24 H92 V78 H8 Z"/><path fill="#fff" d="M18 33 H82 V60 H18 Z"/><circle cx="35" cy="46.5" r="9" fill="#F7B733"/><circle cx="65" cy="46.5" r="9" fill="#F7B733"/><path d="M46 46.5 H54 M24 69 H76"/>',
    "road": f'<path {N} stroke-width="17" d="M8 88 Q60 90 56 66 Q52 48 34 48 Q20 46 24 34 Q30 24 66 26"/><path {N} stroke="{GOLD}" stroke-width="11" d="M8 88 Q60 90 56 66 Q52 48 34 48 Q20 46 24 34 Q30 24 66 26"/><path {N} stroke="#fff" stroke-width="2.4" stroke-dasharray="6 6" d="M10 88 Q60 90 56 66 Q52 48 34 48 Q20 46 24 34 Q30 24 66 26"/><path {C} d="M72 4 L94 11 L72 18Z"/><path {N} d="M72 3 V32"/>',
    "photos": f'<g transform="rotate(-10 50 50)"><path {WH} d="M20 24 H74 V72 H20Z"/></g><g transform="rotate(5 50 50)"><path {WH} d="M24 28 H80 V80 H24Z"/><path {A} d="M30 34 H74 V66 H30Z"/><path {B} d="M30 66 L44 48 L54 58 L62 50 L74 66Z"/><circle fill="#fff" cx="64" cy="42" r="4"/></g>',
    "net": "".join(f'<path {N} stroke-width="2" d="M20 {a} L50 {b}"/>' for a in (30, 70) for b in (18, 50, 82)) + "".join(f'<path {N} stroke-width="2" d="M50 {b} L80 {c}"/>' for b in (18, 50, 82) for c in (34, 66))
           + "".join(f'<circle {B} cx="20" cy="{a}" r="8"/>' for a in (30, 70)) + "".join(f'<circle {A} cx="50" cy="{b}" r="8"/>' for b in (18, 50, 82)) + "".join(f'<circle {C} cx="80" cy="{c}" r="8"/>' for c in (34, 66)),
    "gpu": f'<path {N} d="M6 24 V80"/><path {B} d="M10 28 H94 V68 H10Z"/><path {A} d="M24 68 H66 V76 H24Z"/><path {N} stroke-width="2" d="M32 68 V76 M40 68 V76 M48 68 V76 M56 68 V76"/>'
           + "".join(f'<circle {WH} cx="{x}" cy="48" r="15"/><path {N} stroke-width="2.6" d="' + " ".join(f"M{x} 48 Q{x + 9 * math.cos(q + .7):.1f} {48 + 9 * math.sin(q + .7):.1f} {x + 13 * math.cos(q):.1f} {48 + 13 * math.sin(q):.1f}" for q in np.arange(6) * math.pi / 3) + f'"/><circle {DOT} cx="{x}" cy="48" r="3.4"/>' for x in (32, 72)),
}


LIBRARY = Path(__file__).resolve().parent.parent / "library"
MINE = Path(os.environ.get("CLIP_PICTURES") or LIBRARY.parent / "pictures")  # the person's own, made with vectorize.py
_look = ""                                                       # the drawing style: a folder in library/looks, or the plain stickers
_assets = None                                                  # set by Cards: where the page keeps its files


def draw_as(look):
    global _look
    _look = look


def picture(name):
    """The SVG of a library picture, or of one the person added."""
    for f in (MINE / f"{name}.svg", *([LIBRARY / "looks" / _look / f"{name}.svg"] if _look else []), LIBRARY / "pictures" / f"{name}.svg"):
        if f.exists() and "/" not in name:
            return f.read_text() if f.parent == MINE else tint(f.read_text())       # their own pictures keep their own colours
    if name in ICONS:
        return tint(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="none" stroke="{INK}" stroke-width="3.4" '
                f'stroke-linejoin="round" stroke-linecap="round">{ICONS[name]}</g></svg>')
    raise SystemExit(f'There is no picture called "{name}". Search the library for one that is there.')


def cut_out(svg):
    """The same drawing with a white paper edge and a soft shadow, still all code."""
    head, inner = svg[:svg.index(">") + 1], svg[svg.index(">") + 1:svg.rindex("</svg>")]
    if 'viewBox="0 0 100 100"' in head:
        k, edge = .1, f'<g class="e">{inner}</g>'
    else:                               # the first shape is the whole outline
        k, d, move = 1, re.search(r'<path [^>]*? d="([^"]+)"', inner)[1], re.search(r'transform="([^"]+)"', inner)[1]
        edge = f'<path class="e" transform="{move}" d="{d}"/>'
    m, box = 60 * k, 1000 * k
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-m:g} {-m:g} {box + 2 * m:g} {box + 2 * m:g}"><style>.e,.e *{{fill:#fff!important;stroke:#fff!important;stroke-width:{44 * k:g}px!important;stroke-linejoin:round}}'
            f'.s *,.s{{fill:#000!important;stroke:#000!important}}</style><filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="{13 * k:g}"/></filter>'
            f'<g opacity=".42" filter="url(#b)" transform="translate(0 {16 * k:g})">{edge.replace(chr(34) + "e" + chr(34), chr(34) + "e s" + chr(34))}</g>{edge}{inner}</svg>')


def icon(name, size, cls=""):
    if name not in ICONS or (MINE / f"{name}.svg").exists() or (_look and (LIBRARY / "looks" / _look / f"{name}.svg").exists()):
        (_assets / f"pic-{name}.svg").write_text(picture(name))
        return f'<img class="ic {cls}" src="assets/pic-{name}.svg" style="width:{size}px;height:{size}px">'
    return (f'<svg class="ic {cls}" width="{size}" height="{size}" viewBox="0 0 100 100" fill="none" stroke="{INK}" stroke-width="3.4" '
            f'stroke-linejoin="round" stroke-linecap="round">{ICONS[name]}</svg>')


# ---------------------------------------------------------------- paper
PAD = 72                                # room for the shadow round every sheet and sticker


def shadowed(rgb, a):
    """Bake a close and a wide shadow under a cut-out. A live CSS shadow on a turning card makes its text flicker."""
    H, W = a.shape

    def cast(dy, blur, k):
        return cv2.GaussianBlur(cv2.warpAffine(a, np.float32([[1, 0, 0], [0, 1, dy]]), (W, H)), (0, 0), blur) * k
    s = 1 - (1 - cast(3, 2.5, .38)) * (1 - cast(20, 17, .46))
    out = a + s * (1 - a)
    return np.dstack([rgb * (a / np.maximum(out, 1e-4))[..., None], out])


def torn(path, w, h, seed, tone=PAPER, straight=False):
    """A sheet of torn paper as a PNG: rough edge, a lighter torn rim, a little fibre, its shadow. PAD px of margin."""
    rng, m = np.random.default_rng(seed), PAD
    H, W = h + 2 * m, w + 2 * m
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    def wob(n):
        a = np.zeros(n, np.float32)
        if straight:
            return a
        for step, amp in ((90, 5), (26, 3.2), (9, 2.0)):
            k = rng.normal(0, 1, n // step + 3)
            a += amp * np.interp(np.arange(n) / step, np.arange(len(k)), k).astype(np.float32)
        return a
    d = np.minimum.reduce([yy - m - wob(W)[None, :], H - m - yy - wob(W)[None, :], xx - m - wob(H)[:, None], W - m - xx - wob(H)[:, None]])
    alpha = np.clip(d + .5, 0, 1)
    rgb = np.float32([int(tone[i:i + 2], 16) for i in (5, 3, 1)]) / 255
    fib = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), sigmaX=5, sigmaY=.8)
    img = np.repeat((rgb[None, None] + (fib / fib.std() * .010)[..., None]), 3 if rgb.ndim == 0 else 1, axis=2)
    rim = np.clip(1 - (d - 1) / 6, 0, 1)[..., None]
    rim = rim * (0 if straight else 1)
    img = img * (1 - rim) + (np.float32([.93, .95, .96]) if tone == PAPER else np.float32([.97, .97, .97])) * rim
    cv2.imwrite(str(path), (np.clip(shadowed(np.clip(img, 0, 1), alpha), 0, 1) * 255 + .5).astype(np.uint8))


def sticker(src, dst, width, most):
    """A cut-out photo with a white paper margin round it."""
    im = cv2.imread(str(src), cv2.IMREAD_UNCHANGED)
    s = width / im.shape[1]
    im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    im = cv2.copyMakeBorder(im, 24, 0, 24, 24, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0)).astype(np.float32) / 255
    a = np.clip((im[..., 3] - .35) / .4, 0, 1)
    solid = (cv2.morphologyEx((a > .5).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)))
    grow = cv2.dilate(solid, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 23))).astype(np.float32)
    e = np.clip((cv2.GaussianBlur(grow, (0, 0), 3) - .42) / .16, 0, 1)
    rgb = im[..., :3] * a[..., None] + .985 * (1 - a[..., None])
    w, h = rgb.shape[1], min(rgb.shape[0], most)
    rgb, e = (cv2.copyMakeBorder(v[:h], PAD, PAD, PAD, PAD, cv2.BORDER_CONSTANT, value=0) for v in (rgb, e.astype(np.float32)))
    cv2.imwrite(str(dst), (np.clip(shadowed(rgb, e), 0, 1) * 255 + .5).astype(np.uint8))
    return w, h


def strip(text, kind="blue", cls="", style=""):
    """A small label cut out with scissors."""
    r = random.Random(text)
    n = 9
    up = [f"{i * 100 / n:.1f}% {r.uniform(0, 7):.1f}%" for i in range(n + 1)]
    dn = [f"{100 - i * 100 / n:.1f}% {100 - r.uniform(0, 7):.1f}%" for i in range(n + 1)]
    return f'<b class="strip {kind} {cls}" style="clip-path:polygon({",".join(up + dn)});{style}">{escape(text)}</b>'


# ---------------------------------------------------------------- the layer
class Cards:
    def __init__(self, words, dur, assets, root, top, group, js, f):
        self.W, self.dur, self.assets, self.root, self.top = words, dur, assets, root, top
        self.group, self.js, self.f, self.n = group, js, f, 0
        global _assets
        _assets = Path(assets)

    def at(self, k, lead=.08):
        return max(0, self.W[k]["s"] - lead)

    def pop(self, sel, t, rot=0, big=False):
        """Paper being put down: a little too large or tilted, settled in a fifth of a second."""
        if t < .1:
            return
        a, b = (.90, 40) if big else (.6, 0)
        self.js.append(f'tl.fromTo("{sel}",{{opacity:0,scale:{a},y:{b},rotation:{rot - 5 if big else rot + 8}}},'
                       f'{{opacity:1,scale:1,y:0,rotation:{rot},duration:{.26 if big else .22},ease:"back.out({1.4 if big else 2.2})"}},{self.f(t)});')

    def draw(self, sel, t, d=.35):
        self.js.append(f'tl.fromTo("{sel}",{{strokeDashoffset:1}},{{strokeDashoffset:0,duration:{d},ease:"power1.inOut"}},{self.f(t)});')

    def sheet(self, w, h, inner, tone=PAPER, square=False):
        name = f"card{self.n}.png"
        torn(self.assets / name, w, h, 40 + self.n, tone, square)
        bg = f'<img class="torn" src="assets/{name}" style="left:-{PAD}px;top:-{PAD}px;width:{w + 2 * PAD}px;height:{h + 2 * PAD}px">'
        return f'<div class="sheet-in" style="width:{w}px;height:{h}px">{bg}{inner}</div>'

    def place(self, c, w, h, inner, rot=-1.2, y=None):
        """Put one card on the chest from the first word to the last, turning very slightly while it is there."""
        s, e = self.at(c["from"]), (self.at(c["until"], .12) if "until" in c else self.dur)
        y = c.get("y", self.top if y is None else y)
        g = self.group("front", s, e, f'<div class="card" style="left:{(1080 - w) / 2:.0f}px;top:{y:.0f}px;width:{w}px;height:{h}px"><div class="drift">{inner}</div></div>', 6)
        self.js.append(f'tl.fromTo("#g{g} .drift",{{rotation:-0.5}},{{rotation:0.6,duration:{self.f(e - s)},ease:"none"}},{self.f(s)});')
        if s >= .1:
            self.pop(f"#g{g} .card", s, rot, True)
        else:
            self.js.append(f'tl.set("#g{g} .card",{{rotation:{rot}}},0);')
        if e < self.dur - .05:
            self.js.append(f'tl.to("#g{g} .card",{{opacity:0,scale:.95,y:26,duration:.12,ease:"power2.in"}},{self.f(e - .12)});')
        return g

    def labels(self, c, w, h):
        """`tag` sits on the top edge, `stamp` on the bottom edge. Returns the html and the timed parts."""
        out, later = "", []
        for key, css, kind in (("tag", "top:-30px", "blue"), ("stamp", "bottom:-34px", "gold")):
            if key in c:
                v = c[key]
                out += f'<div class="edge {key}" style="{css}">{strip(v["text"], v.get("kind", kind))}</div>'
                later.append((f".{key}", v.get("at", c["from"]), {"tag": -1.5, "stamp": 1.5}[key]))
        return out, later

    def add(self, c):
        self.n += 1
        getattr(self, "do_" + c["type"])(c)

    def finish(self, g, later):
        for sel, k, rot in later:
            self.pop(f"#g{g} {sel}", self.at(k, .04), rot)

    # ---- card types
    def do_title(self, c):
        s, e = self.at(c["from"]), self.at(c["until"], .12) if "until" in c else self.dur
        small = f'<span class="small">{escape(c["small"])}</span>' if "small" in c else ""
        rows = "".join(f"<span>{escape(t)}</span>" for t in c["text"].split("\n"))
        g = self.group("front", s, e, f'<div class="ttl" style="top:{c.get("y", self.top + 90):.0f}px;font-size:{c.get("size", 112)}px">{rows}{small}</div>', 6)
        if s >= .1:
            self.js.append(f'tl.fromTo("#g{g} .ttl",{{opacity:0,y:24}},{{opacity:1,y:0,duration:.2,ease:"power3.out"}},{self.f(s)});')
        if e < self.dur - .05:
            self.js.append(f'tl.to("#g{g} .ttl",{{opacity:0,duration:.1}},{self.f(e - .1)});')

    def do_define(self, c):
        w, h = 800, c.get("h", 270)
        lab, later = self.labels(c, w, h)
        rows = "".join(f"<span>{escape(t)}</span>" for t in c["means"].split("\n"))
        g = self.place(c, w, h, self.sheet(w, h, f'<div class="def"><h3><i class="hl"></i><em>{escape(c["term"])}</em></h3><p>{rows}</p></div>{lab}'), -1.4, self.top + 90)
        s = self.at(c["from"])
        self.js.append(f'tl.fromTo("#g{g} .hl",{{scaleX:0}},{{scaleX:1,duration:.35,ease:"power2.out"}},{self.f(s + .25)});')
        self.js.append(f'tl.fromTo("#g{g} p",{{color:"rgba(61,67,80,0)"}},{{color:"rgba(61,67,80,1)",duration:.25}},{self.f(self.at(c.get("means_at", c["from"])) + .3)});')
        self.finish(g, later)

    def do_grid(self, c):
        """Little photos landing one after another."""
        cols, rows, cell = c.get("cols", 6), c.get("rows", 4), c.get("cell", 122)
        w, h = cols * cell + 60, rows * cell + 84
        lab, later = self.labels(c, w, h)
        tones = ["#DCE6FF", "#FFE9AE", "#FFD6CB", "#E4EFE2", "#ECE4F7"]
        cells, names = "", c["icons"]
        for i in range(cols * rows):
            r, q = divmod(i, cols)
            cells += (f'<div class="ph" id="p{self.n}_{i}" style="left:{30 + q * cell}px;top:{46 + r * cell}px;width:{cell - 12}px;height:{cell - 12}px;'
                      f'background:{tones[(i * 3 + r) % 5]}">{icon(names[(i + r) % len(names)], cell - 34)}</div>')
        g = self.place(c, w, h, self.sheet(w, h, cells + lab), -1.2)
        t0, t1 = self.at(c["from"]) + .12, self.at(c.get("full", c["from"] + 2))
        order = list(range(cols * rows))
        random.Random(3).shuffle(order)
        for n, i in enumerate(order):
            t = t0 + (t1 - t0) * n / len(order)
            self.js.append(f'tl.fromTo("#p{self.n}_{i}",{{opacity:0,scale:.5}},{{opacity:1,scale:1,duration:.16,ease:"back.out(2)"}},{self.f(t)});')
        self.finish(g, later)

    def do_tree(self, c):
        """A family tree of ideas: one root, its branches, and drawings under each."""
        w, h = 860, 560
        lab, later = self.labels(c, w, h)
        br = c["branches"]
        cx = [w * (i + .5) / len(br) for i in range(len(br))]
        lines, nodes, t = "", f'<div class="node root" style="left:{w / 2}px;top:62px">{escape(c["root"])}</div>', []
        for i, b in enumerate(br):
            lines += f'<path class="ln l{i}" pathLength="1" d="M{w / 2} 92 V142 H{cx[i]:.0f} V178"/>'
            nodes += f'<div class="node n{i}" style="left:{cx[i]:.0f}px;top:210px">{escape(b["name"])}</div>'
            for j, name in enumerate(b["icons"]):
                x = cx[i] + (j - (len(b["icons"]) - 1) / 2) * 134
                lines += f'<path class="ln m{i}" pathLength="1" d="M{cx[i]:.0f} 242 V292 H{x:.0f} V336"/>'
                nodes += f'<div class="leaf f{i}" style="left:{x - 58:.0f}px;top:344px">{icon(name, 116)}</div>'
        g = self.place(c, w, h, self.sheet(w, h, f'<svg class="wires" width="{w}" height="{h}">{lines}</svg>{nodes}{lab}'), 1.0)
        s, step = self.at(c["from"]) + .2, c.get("step", .26)
        for i in range(len(br)):
            a = s + i * step
            self.draw(f"#g{g} .l{i}", a, .22)
            self.js.append(f'tl.fromTo("#g{g} .n{i}",{{opacity:0}},{{opacity:1,duration:.12}},{self.f(a + .16)});')
            self.draw(f"#g{g} .m{i}", a + .24, .22)
            self.pop(f"#g{g} .f{i}", a + .36)
        self.finish(g, later)

    def do_big(self, c):
        """One huge number or word straight on the picture, with a paper strip under it."""
        lab, later = self.labels(c, 800, 330)
        g = self.place(c, 800, 330, f'<div class="slab" style="font-size:{c.get("size", 330)}px">{escape(c["text"])}</div>{lab}', -2, self.top + 60)
        self.finish(g, later)

    def do_sticker(self, c):
        """A photo cut out with scissors, a big word behind it."""
        drop = 104 if "behind" in c else 0
        w, h = sticker(self.root / c["photo"], self.assets / f"sticker{self.n}.png", c.get("w", 560), c.get("h", 600) - drop)
        h += drop
        lab, later = self.labels(c, w, h)
        word = f'<div class="slab back" style="font-size:{c.get("size", 210)}px">{escape(c["behind"])}</div>' if "behind" in c else ""
        g = self.place(c, w, h, f'{word}<div class="stk" style="width:{w}px;height:{h - drop}px;top:{drop}px"><img src="assets/sticker{self.n}.png" style="left:-{PAD}px;top:-{PAD}px"></div>{lab}', 0, self.top - 10)
        if "photo_at" in c:
            self.pop(f"#g{g} .stk", self.at(c["photo_at"]), -1.5, True)
        self.finish(g, later)

    def do_picture(self, c):
        """One library picture on the chest, cut out like a sticker. `behind` puts a big word at its back."""
        drop = 104 if "behind" in c else 0
        h = min(620, c.get("h", 470))
        name, m = c["picture"], .06 / 1.12  # the edge and shadow sit in a margin of 6% round the drawing
        svg = picture(name)
        (self.assets / f"pic{self.n}.svg").write_text(cut_out(svg))
        full = h / (1 - 2 * m)
        w = 900 if drop else h + 40
        lab, later = self.labels(c, w, h + drop)
        word = f'<div class="slab back" style="font-size:{c.get("size", 190)}px">{escape(c["behind"])}</div>' if drop else ""
        pic = f'<img src="assets/pic{self.n}.svg" style="left:{-full * m:.0f}px;top:{-full * m:.0f}px;width:{full:.0f}px;height:{full:.0f}px">'
        g = self.place(c, w, h + drop, f'{word}<div class="stk" style="left:{(w - h) / 2:.0f}px;width:{h}px;height:{h}px;top:{drop}px">{pic}</div>{lab}', 0, self.top + 20)
        if "picture_at" in c:
            self.pop(f"#g{g} .stk", self.at(c["picture_at"]), -1.5, True)
        self.finish(g, later)

    def do_row(self, c):
        """A few drawings side by side, each landing on its own word; plus signs between them if asked."""
        it = c["items"]
        size, h = c.get("size", 330 if len(it) < 3 else 214), c.get("h", 420)
        w = c.get("w", 860)
        # everything stays on the card: a lower card gets smaller drawings, with room left for their names and the answer
        size = max(90, min(size, h - 64 - (56 if any("name" in v for v in it) else 0) - (130 if "answer" in c else 0)))
        lab, later = self.labels(c, w, h)
        inner, gap = "", w / len(it)
        for i, v in enumerate(it):
            x, cap = gap * (i + .5), f'<span>{escape(v["name"])}</span>' if "name" in v else ""
            inner += f'<div class="it i{i}" style="left:{x - gap / 2:.0f}px;top:44px;width:{gap:.0f}px">{icon(v["icon"], size)}{cap}</div>'
            if i and c.get("plus"):
                inner += f'<div class="plus q{i}" style="left:{x - gap / 2 - 30:.0f}px;top:{44 + size / 2 - 48:.0f}px">+</div>'
        if "answer" in c:
            inner += f'<div class="ans" style="top:{h - 150}px"><i class="hl"></i><em>{escape(c["answer"]["text"])}</em></div>'
        g = self.place(c, w, h, self.sheet(w, h, inner + lab), c.get("rot", -1.0))
        for i, v in enumerate(it):
            self.pop(f"#g{g} .i{i}", self.at(v["at"], .04))
            if i and c.get("plus"):
                self.pop(f"#g{g} .q{i}", self.at(v["at"], .14))
        if "answer" in c:
            t = self.at(c["answer"]["at"], .04)
            self.pop(f"#g{g} .ans", t)
            self.js.append(f'tl.fromTo("#g{g} .ans .hl",{{scaleX:0}},{{scaleX:1,duration:.4,ease:"power2.out"}},{self.f(t + .15)});')
        self.finish(g, later)

    def do_net(self, c):
        """A picture goes in on the left, runs through the network, and its name comes out on the right."""
        w, h = 860, 520
        lab, later = self.labels(c, w, h)
        cols = [(290, (120, 210, 300, 390)), (430, (75, 165, 255, 345, 435)), (570, (120, 210, 300, 390))]
        wires, dots = [], ""
        for a, b in zip(cols, cols[1:]):
            wires.append("".join(f'<path class="wr" pathLength="1" d="M{a[0]} {p} L{b[0]} {q}"/>' for p in a[1] for q in b[1]))
        hot = [(120 + 90, 165), (165, 300)]
        glow = f'<path class="go" pathLength="1" d="M196 255 L290 210 L430 165 L570 300 L664 255"/>'
        for i, (x, ys) in enumerate(cols):
            dots += "".join(f'<circle class="nd d{i}{" hot" if y == (210, 165, 300)[i] else ""}" cx="{x}" cy="{y}" r="21"/>' for y in ys)
        ins = "".join(f'<path class="wr" pathLength="1" d="M196 255 L290 {y}"/>' for y in cols[0][1])
        outs = "".join(f'<path class="wr" pathLength="1" d="M570 {y} L664 255"/>' for y in cols[2][1])
        svg = f'<svg class="wires net" width="{w}" height="{h}"><g class="s0">{ins}</g><g class="s1">{wires[0]}</g><g class="s2">{wires[1]}</g><g class="s3">{outs}</g>{glow}{dots}</svg>'
        pic = f'<div class="ph in" style="left:46px;top:180px;width:150px;height:150px;background:#FFE9AE">{icon(c["icon"], 118)}</div>'
        out = f'<div class="out">{escape(c["says"])}</div>'
        g = self.place(c, w, h, self.sheet(w, h, svg + pic + out + lab, BLUE, True), .8)
        s, e = self.at(c["from"]) + .2, self.at(c["says_at"], 0)
        step = max(.12, min(.4, (e - s - .5) / 4))
        for i in range(4):
            self.draw(f"#g{g} .s{i} path", s + i * step, step * 1.3)
        self.draw(f"#g{g} .go", e - .5, .5)
        self.js.append(f'tl.fromTo("#g{g} .hot",{{fill:"#FBFAF6"}},{{fill:"{GOLD}",duration:.12,stagger:.1}},{self.f(e - .4)});')
        self.pop(f"#g{g} .out", e)
        self.finish(g, later)
