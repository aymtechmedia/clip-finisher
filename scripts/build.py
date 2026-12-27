#!/usr/bin/env python3
"""Step 3: turn the plan (which words matter) into a HyperFrames project for one style.

build.py <work-dir> <plan.json> <style> [--wide]     --wide: 1920x1080 instead of 1080x1920
Reads <work-dir>/clip.json, when there is one, for the brand kit. Writes blocks.json: what is on screen, and when.
The plan only names word numbers from words.json, so every caption is timed to the voice.
"""
import json
import re
import shutil
import subprocess
import sys
from html import escape, unescape
from pathlib import Path

import cv2
import logo
import numpy as np
import subs
import visuals
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
work, plan, style = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), sys.argv[3]
prep = json.loads((work / "prep.json").read_text())
WIDE = "--wide" in sys.argv
proj = work / (style + "-wide" if WIDE else style)
clip_ = json.loads((work / "clip.json").read_text()) if (work / "clip.json").exists() else {}
geo = json.loads((proj / "geo.json").read_text())
DUR, FPS, W, H = prep["duration"], 30, *((1920, 1080) if WIDE else (1080, 1920))
ACCENT = {"marquee": "#FFE04A", "tower": "#FF8A1F", "premiere": "#F4E4C1", "poster": "#1A1714",
          "sunburst": "#FFF4D8", "gallery": "#171513", "chalk": "#FBF9EE", "chrome": "#E9F0F8", "marker": "#D6FF2F", "duet": "#F4FF61", "paper": "#FFC93C", "blackout": "#FF4A26", "halo": "#7CF5D6", **{k: v["accent"] for k, v in subs.SUBS.items()}}[style]
brand, kit = {}, ROOT / "brands" / str(clip_.get("brand") or "-")
if (kit / "brand.json").exists():
    brand = json.loads((kit / "brand.json").read_text())
if clip_.get("brand_colors") and brand.get("accent") and style not in ("poster", "gallery", "chrome"):   # those three draw in ink or metal
    ACCENT = brand["accent"]
looks = json.loads((ROOT / "studio/data/palettes.json").read_text())
chosen = clip_.get("palette") or ("brand" if clip_.get("brand_colors") and brand.get("accent") else looks["styles"].get(style, "primary"))
dress = visuals.brand_palette(brand["accent"]) if chosen == "brand" and brand.get("accent") else next((p for p in looks["palettes"] if p["id"] == chosen), looks["palettes"][0])
visuals.wear(dress)
visuals.draw_as(clip_.get("drawing") or "")
# The styles built on one huge word behind the head. most/low: largest sizes; enter: how the word arrives.
BIG = {
    "marquee": dict(font="InterDisplay-ExtraBold.otf", track=-.05, case=str.lower, most=330, low=190, enter="streak"),
    "tower": dict(font="Anton-Regular.ttf", track=0, case=str.upper, most=430, low=200, enter="rise"),
    "premiere": dict(font="DMSerifDisplay-Regular.ttf", track=-.03, case=str.lower, most=360, low=190, enter="develop"),
    "poster": dict(font="Anton-Regular.ttf", track=-.005, case=str.upper, most=430, low=170, enter="slap"),
    "sunburst": dict(font="BowlbyOne-Regular.ttf", track=-.02, case=str.upper, most=300, low=150, enter="pop"),
    "gallery": dict(font="DMSerifDisplay-Regular.ttf", track=-.035, case=str.lower, most=350, low=170, enter="develop"),
    "chalk": dict(font="PermanentMarker-Regular.ttf", track=-.01, case=str.lower, most=310, low=160, enter="write"),
    "chrome": dict(font="Archivo-Black.ttf", track=-.045, case=str.upper, most=320, low=150, enter="sheen"),
}
big = BIG.get(style, BIG["marquee"])
FONT = {"hero": big["font"], "lead": "InterDisplay-Light.otf", "wide": "Archivo-Variable.ttf"}


def f(x):
    return f"{x:.3f}".rstrip("0").rstrip(".") or "0"


# ---------------------------------------------------------------- words
def fix_words(ws):
    """Speech recognition blurs words across a removed pause. Pull them back to the right side of the join."""
    for j in prep["joins"]:
        for i, w in enumerate(ws):
            if w["s"] < j - 0.02 and w["e"] > j + 0.12 and j - w["s"] < 0.3:
                w["s"] = j + 0.03
                if i and ws[i - 1]["e"] > j:
                    ws[i - 1]["e"] = j
                break
        after = next((w for w in ws if w["s"] >= j - 0.02), None)
        if after and after["e"] - after["s"] < 0.06:
            after["s"] = j + 0.06
    for i in range(1, len(ws) - 1):      # words given no length share the gap before the next word
        if ws[i]["s"] - ws[i - 1]["s"] < 0.06:
            ws[i]["s"] = ws[i - 1]["s"] + max(0.07, (ws[i + 1]["s"] - ws[i - 1]["s"]) * 0.5)
    return ws


WORDS = fix_words(json.loads((work / "words.json").read_text()))


def word(i, punct=True):
    t = WORDS[i]["w"]
    return t if punct else re.sub(r"[.,!?;:]+$", "", t)


def phrase(a, z, punct=False):
    return " ".join(word(k, punct) for k in range(a, z + 1) if WORDS[k]["w"])      # a blank word is heard but not shown


# ---------------------------------------------------------------- measuring text against the head
def font(kind, size, stretch=125):
    ft = ImageFont.truetype(str(ROOT / "assets/fonts" / FONT[kind]), size)
    if kind == "wide":
        ft.set_variation_by_axes([850, stretch])
    return ft


def width(text, kind, size, track, stretch=125):
    return font(kind, 200, stretch).getlength(text) * size / 200 + track * size * len(text)


def fit(text, kind, track, target, biggest, stretch=125):
    return min(biggest, int(target / width(text, kind, 1000, track, stretch) * 1000))


_masks = {}


def mask_at(t):
    k = int(min(t, DUR - .05) * FPS)
    if k not in _masks:
        cap = cv2.VideoCapture(str(work / "mask.mkv"))
        cap.set(cv2.CAP_PROP_POS_FRAMES, k)
        m, s = cap.read()[1], geo["scale"]
        _masks[k] = cv2.warpAffine(m[..., 0], np.float32([[s, 0, -geo["x0"] * s], [0, s, geo["y0"]]]), (W, H)) > 128
    return _masks[k]


def letters(text, size, track):
    """Each letter of the word as (x offset, pixel mask), drawn once with its baseline at row `size`."""
    ft, x, out_ = font("hero", size), (W - width(text, "hero", size, track)) / 2, []
    for ch in text:
        im = Image.new("L", (W, int(size * 1.4)))
        ImageDraw.Draw(im).text((x, size), ch, 255, ft, anchor="ls")
        g = np.array(im) > 128
        if g.any():
            out_.append(g)
        x += ft.getlength(ch) + track * size
    return out_


def cover(glyphs, size, base, t0, t1):
    """Worst hidden share of any one letter, and of the whole word, while it is on screen."""
    worst = total = 0
    y = int(base - size)
    for t in np.linspace(t0, t1, 4):
        hid = ink = 0
        for g in glyphs:
            m = mask_at(t)[max(y, 0):y + g.shape[0]]
            seen = g[max(0, -y):][:len(m)]              # the word's box can start above the frame
            h, n = int((seen & m).sum()), int(g.sum())
            worst = max(worst, h / n)
            hid += h
            ink += n
        total = max(total, hid / ink)
    return worst, total


# ---------------------------------------------------------------- page pieces
html, js, audio, report, blocks, busy = [], [], [], [], [], []
uid = 0


def group(cls, start, end, inner, z):
    """A timed block. Its children animate; the block itself is only shown and hidden."""
    global uid
    uid += 1
    end = min(end, DUR)
    html.append((z, f'<div id="g{uid}" class="clip {cls}" data-start="{f(start)}" data-duration="{f(end - start)}" data-track-index="{z}" '
                    f'data-layout-allow-overflow data-layout-allow-overlap data-layout-allow-occlusion>{inner}</div>'))
    text = re.sub(r'<span class="(?:dim|echo[^"]*|shine)">.*?</span>', "", inner)
    text = " ".join(re.sub(r"<[^>]+>", " ", text).split())
    blocks.append({"g": uid, "lane": "big" if z == 2 else "visual" if z == 6 else "words", "s": round(start, 3), "e": round(end, 3),
                   "text": unescape(text)[:140], "words": sorted({int(k) for k in re.findall(r'id="w(\d+)"', inner)})})
    return uid


def taken(x, y, w, h, text, s=None, e=None):
    """Remember where words or a drawing sit, for placing the logo. Times default to the block just made."""
    busy.append({"s": blocks[-1]["s"] if s is None else s, "e": blocks[-1]["e"] if e is None else e, "text": text[:60], "box": [round(v) for v in (x, y, w, h)]})


# The small line above the big word: font and size, as in styles/*.css. The line on the chest is the same, except in marquee.
SMALL = {"marquee": ("InterDisplay-Light.otf", 54), "poster": ("Anton-Regular.ttf", 56), "premiere": ("DMSerifDisplay-Italic.ttf", 62),
         "sunburst": ("BowlbyOne-Regular.ttf", 46), "chalk": ("GochiHand-Regular.ttf", 66)}.get(style, ("InterDisplay-SemiBold.otf", 50))
CHEST = ("InterDisplay-SemiBold.otf", 52) if style == "marquee" else SMALL


def small(text, kind):
    name, size = kind
    return ImageFont.truetype(str(ROOT / "assets/fonts" / name), 200).getlength(text.upper() if style == "poster" else text) * size / 200 + 12


def line(text, top, kind):
    """A centred line of small text."""
    w = small(text, kind)
    taken((W - w) / 2, top, w, kind[1] * 1.12, text)


def spans(a, z, punct=True, upper=False, keys=()):
    return "".join((" " if k > a and WORDS[k]["w"] else "") + f'<span class="w{" k" if k in keys else ""}" id="w{k}">'
                   f'{escape(word(k, punct).upper() if upper else word(k, punct))}</span>' for k in range(a, z + 1))


def anim(sel, a, b, at):
    js.append(f'tl.fromTo("{sel}",{{{a}}},{{{b}}},{f(at)});')


def reveal(sel, at, y=0, dur=.16):
    if at >= 0.1:                       # earlier than that it is simply on screen: frame 0 is the thumbnail
        anim(sel, f'opacity:0,filter:"blur(7px)",y:{y}', f'opacity:1,filter:"blur(0px)",y:0,duration:{dur},ease:"power3.out"', at)


def leave(g, end):
    if end < DUR - .05:
        js.append(f'tl.to("#g{g} .in",{{opacity:0,duration:.1,ease:"power2.in"}},{f(end - .1)});')


# ---------------------------------------------------------------- beats
beats = plan.get("beats", [])
for i, b in enumerate(beats):
    first = min(v[0] for p in ("top", "low") if p in b for v in b[p].values())
    b["s"] = 0 if i == 0 else max(0, WORDS[first]["s"] - .1)
    near = [j for j in prep["joins"] if abs(j - b["s"]) < .3]
    if i and near:                      # change shot exactly where the pause was removed
        b["s"] = near[0]
for i, b in enumerate(beats):
    b["e"] = beats[i + 1]["s"] if i + 1 < len(beats) else DUR
KEYS = {k for b in beats for p in ("top", "low") if p in b for k in range(b[p]["hero"][0], b[p]["hero"][1] + 1)}


def head_top(b):
    a = int(b["s"] * FPS)
    return float(np.median([h[0] for h in geo["head"][a:max(a + 1, int(b["e"] * FPS))]]))


def split(talk, most, chars, extra=lambda cur, k: False):
    chunks, cur = [], []
    for k in talk:
        if cur and (k != cur[-1] + 1 or len(cur) == most or re.search(r"[.,?!]$", word(cur[-1]))
                    or sum(len(word(c)) + 1 for c in cur) + len(word(k)) > chars or extra(cur, k)):
            chunks.append(cur)
            cur = []
        cur.append(k)
    return chunks + [cur]


quiet = []

if style in BIG:
    TR, case, enter = big["track"], big["case"], big["enter"]
    ft = font("hero", 1000)
    up, down = (v / 1000 for v in ft.getmetrics())
    RISE = -ft.getbbox("H", anchor="ls")[1] / 1000      # height of a capital
    OFF = (1.21 - up - down) / 2 + up                   # top of the line box to the baseline, at line-height 1.21
    LOW = 846 if WIDE else plan.get("low_y", 1192)                       # where the chest line starts; keep it clear of the chin
    for n, b in enumerate(beats):
        top = b["top"]
        a, z = top["hero"]
        txt = case(phrase(a, z))
        size = fit(txt, "hero", TR, 1560 if WIDE else 930, big["most"] * (1.06 if WIDE else 1))
        ht, best = head_top(b), None
        mid = float(np.median([h[0] for h in geo["head"][int(b["s"] * FPS):int(b["e"] * FPS) + 1]] or [ht]))    # a raised hand can pass for the head
        above = 88 + (84 if style == "tower" else 0) if "lead" in top else 0      # tower lifts its small line over the outlines (tower.css)
        # Clear of TikTok's tabs (190) when the word can stay big; otherwise at least clear of the phone's own top bar.
        tries = [(40, size, ht), (40, size, max(ht, mid)), (40, int(size * .88), max(ht, mid))] if WIDE else [(196, size, ht), (196, size, max(ht, mid)), (196, int(size * .88), max(ht, mid)), (136, size, ht)]
        for edge, px, start in tries + [(40 if WIDE else 136, int(size * q), max(ht, mid)) for q in (.88, .77, .67)]:
            room = edge + above
            glyphs = letters(txt, px, TR)
            for k in np.arange(.70, -.42, -.06):     # lowest position where every letter can still be read
                y = start + k * RISE * px
                if y - (RISE + .02) * px < room:
                    break
                one, tot = cover(glyphs, px, y, b["s"], b["e"] - .05)
                bad = max(one / .36, tot / .30)
                if best is None or bad < best[0] - .02:
                    best = (bad, px, y, one, tot)
                if bad <= 1:
                    break
            if best and best[0] <= 1:
                break
        if best is None:
            best = (9, int(size * .67), room + (RISE + .02) * size * .67, 1, 1)
        bad, size, base, one, tot = best
        report.append(f"{txt}: {size}px, {tot:.0%} hidden, worst letter {one:.0%}")
        if bad > 1.35:
            report.append(f'HIDDEN: "{txt}" is hard to read behind the head; use a shorter word here')
        for r in (top, b.get("low")):               # a big word needs time to be read
            if r and b["e"] - WORDS[r["hero"][0]]["s"] < .5:
                report.append(f'TOO SHORT: "{phrase(*r["hero"])}" is on screen for {b["e"] - WORDS[r["hero"][0]]["s"]:.2f} s; group it with the next words')
        lead = f'<div class="lead in" style="top:{base - (RISE + .02) * size - 88:.0f}px">{spans(*top["lead"])}</div>' if "lead" in top else ""
        t = escape(txt)
        extra = {"streak": f'<span class="dim">{t}</span>', "rise": "".join(f'<span class="echo e{q}">{t}</span>' for q in (3, 2, 1))}.get(enter, "")
        shine = f'<span class="shine">{t}</span>' if enter == "sheen" else ""
        g = group("behind", b["s"], b["e"],
                  f'{lead}<div class="hero in" style="top:{base - size * OFF:.0f}px;font-size:{size}px"><span class="slide">'
                  f'{extra}<span class="lit">{t}</span>{shine}</span></div>', 2)
        blocks[-1]["words"] = sorted({*blocks[-1]["words"], *range(a, z + 1)})
        tw, climb = width(txt, "hero", size, TR), 3 * min(34, size * .13) if enter == "rise" else 0       # tower's outlines
        taken((W - tw) / 2, base - RISE * size - climb, tw, (RISE + (.2 if txt != txt.upper() else .03)) * size + climb, txt)
        if "lead" in top:
            line(phrase(*top["lead"], True), base - (RISE + .02) * size - above, SMALL)
        on = WORDS[a]["s"]
        S = f"#g{g} .slide"
        if n:                                   # the first word is already there: frame 0 is the thumbnail
            if enter == "streak":
                at = max(b["s"], on - .16)
                js.append(f'tl.set("{S}",{{filter:"url(#streak)"}},{f(b["s"])});')
                anim(S, f"x:{420 if n % 2 else -420},opacity:0", 'x:0,opacity:1,duration:.26,ease:"power4.out"', at)
                anim("#sb", 'attr:{stdDeviation:"46 0"}', 'attr:{stdDeviation:"0 0"},duration:.26,ease:"power3.out"', at)
                js.append(f'tl.set("{S}",{{filter:"none"}},{f(at + .27)});')
                anim(f"#g{g} .lit", "opacity:0", 'opacity:1,duration:.07,ease:"none"', on + .06)
            elif enter == "rise":
                anim(S, f"y:{size * .8:.0f},opacity:0", 'y:0,opacity:1,duration:.3,ease:"expo.out"', max(b["s"], on - .08))
            elif enter == "develop":
                anim(S, 'opacity:0,scale:1.07,filter:"blur(22px)"', 'opacity:1,scale:1,filter:"blur(0px)",duration:.42,ease:"power2.out"', max(b["s"], on - .12))
            elif enter == "pop":
                anim(S, f"opacity:0,scale:.45,rotation:{5 if n % 2 else -5}", 'opacity:1,scale:1,rotation:0,duration:.34,ease:"back.out(2.2)"', max(b["s"], on - .08))
            elif enter == "write":              # drawn from left to right, as long as the word is said
                long = max(.24, min(.6, WORDS[z]["e"] - on))
                anim(S, 'clipPath:"inset(-30% 100% -30% -5%)"', f'clipPath:"inset(-30% -5% -30% -5%)",duration:{f(long)},ease:"power1.inOut"', max(b["s"], on - .1))
            elif enter == "sheen":
                anim(S, 'opacity:0,y:50,scale:.96', 'opacity:1,y:0,scale:1,duration:.3,ease:"power4.out"', max(b["s"], on - .1))
            else:
                anim(S, f"opacity:0,scale:1.32,rotation:{4 if n % 2 else -4}", 'opacity:1,scale:1,rotation:0,duration:.13,ease:"power3.in"', max(b["s"], on - .1))
        if enter == "streak":
            anim(f"#g{g} .lit", f'textShadow:"0 0 46px {ACCENT}ee"', f'textShadow:"0 0 14px {ACCENT}44",duration:.5,ease:"power2.out"', on + .06 if n else 0)
        if enter == "sheen":                    # a band of light runs across the metal once
            anim(f"#g{g} .shine", 'backgroundPosition:"130% 0"', 'backgroundPosition:"-60% 0",duration:1.1,ease:"power2.inOut"', on + .1 if n else .1)
        if enter == "rise":                     # outlines climb out of the word while it is said
            for q in (1, 2, 3):
                anim(f"#g{g} .e{q}", "y:0", f'y:{-q * min(34, size * .13):.0f},duration:{f(max(.5, min(1.4, b["e"] - on)))},ease:"power3.out"', on + .1 if n else 0)
        if "lead" in top:
            for k in range(top["lead"][0], top["lead"][1] + 1) if n else ():      # frame 0 shows the whole first line
                reveal(f"#w{k}", WORDS[k]["s"] - .04)
        leave(g, b["e"])
        if "low" in b:
            (la, lz), le = b["low"]["hero"], b["low"].get("lead")
            lt = case(phrase(la, lz))
            beside = width(phrase(*le, True), "lead", 52, 0) + 60 if WIDE and le else 0      # 16:9 has no chest to write on: one line along the bottom
            ls = fit(lt, "hero", TR, 1640 - beside if WIDE else 820, big["low"] * (.76 if WIDE else 1))
            first = le[0] if le else la
            under = f'<div class="lead under in" style="top:{LOW}px">{spans(*le)}</div>' if le else ""
            doodle = ""
            if enter == "write":                # a loop of chalk around the second line
                lw = width(lt, "hero", ls, TR)
                x0, x9, cy, ry = (W - lw) / 2 - 46, (W + lw) / 2 + 46, LOW + 70 + ls * (.21 + RISE * .5), ls * .68
                doodle = (f'<svg class="loop in" width="{W}" height="{H}"><path pathLength="1" d="M{x0 + lw * .16:.0f} {cy - ry * .82:.0f} '
                          f'C{x0 - 30:.0f} {cy - ry * .7:.0f} {x0 - 26:.0f} {cy + ry:.0f} {W / 2:.0f} {cy + ry * 1.02:.0f} S{x9 + 34:.0f} {cy + ry * .5:.0f} {x9:.0f} {cy - ry * .1:.0f} '
                          f'S{W / 2 + lw * .1:.0f} {cy - ry * 1.18:.0f} {x0 + lw * .05:.0f} {cy - ry * .68:.0f}"/></svg>')
            g = group("front", WORDS[first]["s"] - .06, b["e"],
                      f'{doodle}{"<div class=wlow>" if WIDE else ""}{under}<div class="hero low in{" odd" if n % 2 else ""}" style="top:{LOW + 70 + ls * (.21 + RISE - OFF):.0f}px;font-size:{ls}px"><span class="slide">{escape(lt)}</span></div>{"</div>" if WIDE else ""}', 5)
            blocks[-1]["words"] = sorted({*blocks[-1]["words"], *range(la, lz + 1)})
            tw = width(lt, "hero", ls, TR) + (max(beside, small(phrase(*le, True), CHEST) + 22) if beside else 0)
            taken((W - tw) / 2, H - 58 - ls * 1.1 if WIDE else LOW + 60, tw, ls * 1.1, lt)
            if le and not WIDE:
                line(phrase(*le, True), LOW, CHEST)
            if le:
                for k in range(le[0], le[1] + 1):
                    reveal(f"#w{k}", WORDS[k]["s"] - .04)
            if doodle:
                anim(f"#g{g} .loop path", "strokeDashoffset:1", 'strokeDashoffset:0,duration:.45,ease:"power2.inOut"', min(WORDS[lz]["e"] - .05, b["e"] - .6))
            fr, to = ('opacity:0,scale:1.3', 'opacity:1,scale:1,duration:.12,ease:"power3.in"') if enter in ("slap", "pop") else (
                'opacity:0,y:46,filter:"blur(12px)"', 'opacity:1,y:0,filter:"blur(0px)",duration:.24,ease:"power4.out"')
            anim(f"#g{g} .slide", fr, to, WORDS[la]["s"] - .05)
            leave(g, b["e"])

if style == "blackout":
    for n, b in enumerate(beats):
        a, z = b["top"]["hero"]
        txt = phrase(a, z).upper()
        for stretch in (125, 110, 95, 80, 70, 62):      # long words get narrower letters, not smaller ones
            size = fit(txt, "wide", -.02, 940, 250, stretch)
            if size >= 190:
                break
        one, gap = width(txt, "wide", size, -.02, stretch), size * .42 + 90
        on = max(b["s"], WORDS[a]["s"] - .05)
        on = 0 if on < .1 else on
        t = escape(txt)
        # The full word starts inside the frame, so it can be read before it repeats off the edge.
        g = group("behind", on, b["e"],
                  f'<div class="ticker in" style="top:{head_top(b) + .30 * .70 * size - size * .92:.0f}px;font-size:{size}px;font-stretch:{stretch}%;'
                  f'left:{(W - one) / 2 if one < W - 60 else 40:.0f}px;gap:{gap:.0f}px">'
                  + f'<span class="neon">{t}</span>' * (2 + int(W * 1.6 / (one + gap))) + "</div>", 2)
        d = 14 if n % 2 else -14
        anim(f"#g{g} .ticker", f"x:{-d}", f'x:{d},duration:{f(b["e"] - on)},ease:"none"', on)
        if on:
            for dt, o in ((0, .15), (.05, .9), (.1, .3), (.16, 1)):     # a tube catching, then steady
                js.append(f'tl.set("#g{g} .ticker span",{{opacity:{o}}},{f(on + dt)});')
        report.append(f"{txt}: {size}px, {one:.0f}px wide, letter width {stretch}%")
    # Captions: one to three words, broken at pauses, commas, shot changes and around the key words.
    chunks = split(range(len(WORDS)), 3, 15, lambda cur, k: (k in KEYS) != (cur[-1] in KEYS)
                   or any(WORDS[cur[-1]]["s"] < b["s"] <= WORDS[k]["s"] + .02 for b in beats))
    for n, ch in enumerate(chunks):
        s0 = max(0, WORDS[ch[0]]["s"] - .05)
        s0 = 0 if s0 < .1 else s0
        e0 = WORDS[chunks[n + 1][0]]["s"] - .05 if n + 1 < len(chunks) else DUR
        key = ch[0] in KEYS
        g = group("cap", s0, e0, f'<div class="pill in{" key" if key else ""}">{spans(ch[0], ch[-1], False)}</div>', 5)
        if s0:
            anim(f"#g{g} .pill", f"scale:{1.16 if key else .94},opacity:0", 'scale:1,opacity:1,duration:.12,ease:"power3.out"', s0)
        for k in ch[1:]:
            anim(f"#w{k}", "opacity:.38", "opacity:1,duration:.07", WORDS[k]["s"] - .03)

if style == "halo":
    ex = plan["halo"]

    def starts(k):                      # when word k starts, or the end of the clip
        return WORDS[k]["s"] if k < len(WORDS) else DUR + .1

    def snap(t):                        # line up with a beat when one is close
        return next((b["s"] for b in beats if abs(b["s"] - t) < .35), t)

    for st in ex.get("statements", []):
        a, z = st["from"], st["to"]
        s0, e0 = snap(starts(a) - .1), snap(starts(z + 1) - .1)
        quiet.append((s0, e0))
        g = group("front", s0, e0, f'<div class="state in"><i></i>{spans(a, z, keys=range(st["hero"][0], st["hero"][1] + 1))}</div>', 6)
        anim(f"#g{g} i", "scaleX:0", 'scaleX:1,duration:.35,ease:"power4.out"', s0 + .05)
        for k in range(a, z + 1):
            reveal(f"#w{k}", WORDS[k]["s"] - .04, 14, .2)
        leave(g, e0)
        anim("#zoomA", 'filter:"blur(0px)"', 'filter:"blur(26px)",duration:.28,ease:"power2.out"', s0)
        anim("#dark", "opacity:0", 'opacity:.62,duration:.28,ease:"power2.out"', s0)
        js.append(f'tl.to("#zoomA",{{filter:"blur(0px)",duration:.2,ease:"power2.inOut"}},{f(e0 - .06)});')
        js.append(f'tl.to("#dark",{{opacity:0,duration:.2,ease:"power2.inOut"}},{f(e0 - .06)});')

    def until_quiet(s0, e0):
        return min([e0] + [q[0] for q in quiet if q[0] > s0])

    for t in ex.get("titles", []):
        s0 = max(0, starts(t["from"]) - .08)
        s0 = 0 if s0 < .1 else s0
        e0 = until_quiet(s0, starts(t["to"] + 1) - .08)
        size = fit(t["text"].replace("*", ""), "hero", -.03, 900, 104)
        text = re.sub(r"\*(.+?)\*", r"<em>\1</em>", escape(t["text"]))
        g = group("front", s0, e0, f'<div class="title in" style="font-size:{size}px">{text}</div>', 5)
        if s0:
            anim(f"#g{g} .title", 'opacity:0,filter:"blur(12px)"', 'opacity:1,filter:"blur(0px)",duration:.26,ease:"power3.out"', s0)
        leave(g, e0)
    for n, c in enumerate(ex.get("cards", [])):
        s0, e0 = starts(c["from"]) - .05, starts(c["to"] + 1) - .08
        g = group("front", s0, e0, f'<div class="card in" style="left:{594 if n % 2 else 96}px"><small>{escape(c["kicker"])}</small><b>{escape(c["text"])}</b></div>', 5)
        anim(f"#g{g} .card", 'opacity:0,y:26,filter:"blur(10px)"', 'opacity:1,y:0,filter:"blur(0px)",duration:.3,ease:"power4.out"', s0)
        leave(g, e0)
        if n % 2:
            g = group("front", s0 - .2, e0, '<svg class="arrow in" width="78" height="40" viewBox="0 0 78 40"><path d="M4 20H72M58 7L72 20L58 33" pathLength="1"/></svg>', 5)
            anim(f"#g{g} path", "strokeDashoffset:1", 'strokeDashoffset:0,duration:.3,ease:"power2.inOut"', s0 - .18)
            leave(g, e0)
    talk = [k for k in range(len(WORDS)) if not any(q[0] - .02 <= WORDS[k]["s"] < q[1] - .02 for q in quiet)]
    for ch in split(talk, 4, 21):
        s0 = max(0, WORDS[ch[0]]["s"] - .06)
        s0 = 0 if s0 < .1 else s0
        e0 = until_quiet(s0, starts(ch[-1] + 1) - .06)
        group("cap", s0, e0, f'<div class="strip in">{spans(ch[0], ch[-1], False, True, KEYS)}</div>', 5)
        for k in ch[1:]:
            if WORDS[k]["s"] > .1:
                anim(f"#w{k}", "opacity:.38", "opacity:1,duration:.08", WORDS[k]["s"] - .04)

def reach(b, k):                        # how long word k stays on screen
    return b["e"] - WORDS[k]["s"]


if style == "marker":
    # The whole answer is one printed page. It scrolls as the speaker talks; words turn from grey to ink when
    # they are said, and a highlighter runs over the ones that matter.
    mk, SIZE, STEP, LEFT, ROOM = plan["marker"], 98, 116, 72, 930
    ft = ImageFont.truetype(str(ROOT / "assets/fonts/Archivo-Variable.ttf"), 200)
    ft.set_variation_by_axes([720, 100])

    def wide(t):
        return (ft.getlength(t) / 200 - .03 * len(t)) * SIZE
    marked = {k: n for n, (a, z) in enumerate(mk["marks"]) for k in range(a, z + 1)}
    lines, y = [], 0
    for n, a in enumerate(mk["paras"]):
        z = mk["paras"][n + 1] if n + 1 < len(mk["paras"]) else len(WORDS)
        cur = []
        for k in range(a, z):
            if cur and wide(phrase(cur[0], k, True)) > ROOM:
                lines.append((y, cur))
                y, cur = y + STEP, []
            cur.append(k)
        lines.append((y, cur))
        y += STEP + 46
    TOP, rows, sweeps = 176, [], []
    for ly, ks in lines:
        out_, n = "", 0
        while n < len(ks):
            m = marked.get(ks[n])
            run = [ks[n]]
            while m is not None and n + 1 < len(ks) and marked.get(ks[n + 1]) == m:
                n += 1
                run.append(ks[n])
            t = " ".join(f'<span class="w" id="w{k}">{escape(word(k))}</span>' for k in run)
            if m is not None:
                t = f'<span class="mk"><i id="s{run[0]}"></i>{t}</span>'
                sweeps.append(run)
            out_ += t + " "
            n += 1
        rows.append(f'<div class="row" style="top:{TOP + ly}px">{out_}</div>')
    total = lines[-1][0]
    g = group("behind", 0, DUR, f'<div class="page" style="height:{geo["photo"]}px"><div class="sheet">{"".join(rows)}</div></div><b class="thumb"></b>', 2)
    taken(0, 0, W, geo["photo"], "the page")
    for k in range(len(WORDS)):
        if k not in lines[0][1]:
            js.append(f'tl.fromTo("#w{k}",{{color:"#B7BBC3"}},{{color:"#14161B",duration:.1,ease:"none"}},{f(max(0, WORDS[k]["s"] - .05))});')
    for run in sweeps:
        s0, long = WORDS[run[0]]["s"] - .04, WORDS[run[-1]]["e"] - WORDS[run[0]]["s"]
        anim(f"#s{run[0]}", "scaleX:0", f'scaleX:1,duration:{f(max(.22, min(.9, long)))},ease:"power2.out"', max(0, s0))
    was = 0
    for n, (ly, ks) in enumerate(lines):
        to = lines[max(0, n - 2)][0]                        # two lines stay above the one being said
        if to > was:
            at = max(0, WORDS[ks[0]]["s"] - .22)
            nxt = WORDS[lines[n + 1][1][0]]["s"] - .24 if n + 1 < len(lines) else DUR
            d = max(.25, min(.55, nxt - at))
            js.append(f'tl.fromTo("#g{g} .sheet",{{y:{-was}}},{{y:{-to},duration:{f(d)},ease:"power2.inOut",immediateRender:false}},{f(at)});')
            js.append(f'tl.fromTo("#g{g} .thumb",{{y:{f(was / total * 330)}}},{{y:{f(to / total * 330)},duration:{f(d)},ease:"power2.inOut",immediateRender:false}},{f(at)});')
            was = to
    report.append(f"{len(lines)} lines, {len(sweeps)} highlighter strokes")

if style == "duet":
    # Two voices of type: a thin italic for the way in, tall capitals for the point, one colour for the punch.
    # The words stack beside the head and pass behind the speaker; above the head they may run the full width.
    FT = {"i": ("InstrumentSerif-Italic.ttf", -.02, .70), "b": ("BebasNeue-Regular.ttf", -.012, .70), "y": ("BebasNeue-Regular.ttf", -.012, .70)}
    fonts = {q: ImageFont.truetype(str(ROOT / "assets/fonts" / v[0]), 400) for q, v in FT.items()}
    HY = float(np.median([h[0] for h in geo["head"]]))
    X0, NARROW, FULL, START = 60, plan.get("duet_width", 500), 960, plan.get("duet_top", 262)

    def say(q, a, z):
        t = phrase(a, z, q == "i")
        return t if q == "i" else t.upper()

    def long(q, t):
        return fonts[q].getlength(t) / 400 + FT[q][1] * len(t)

    dt = plan["duet"]
    for n, b in enumerate(dt):
        b["s"] = 0 if n == 0 else WORDS[b["lines"][0][0][1]]["s"] - .1
    for n, b in enumerate(dt):
        b["e"] = dt[n + 1]["s"] if n + 1 < len(dt) else DUR
        inner, y, ids, runs = "", START, [], []
        for ln in b["lines"]:
            only = all(q == "i" for q, *_ in ln)
            rel = {"i": 1 if only else .60, "b": 1, "y": 1.0}
            unit = sum(long(q, say(q, a, z)) * rel[q] for q, a, z in ln) + .16 * (len(ln) - 1)
            most = 118 if only else 286
            size = min(most, FULL / unit)
            if y + .70 * size > HY + 24:                    # level with the head: only the room beside it
                size = min(118 if only else 236, b.get("width", NARROW) / unit)
                a0, end = ln[0][1], b["e"] - .05
                while "width" not in b and size > 90:       # heads differ: shrink the line until it clears this one
                    x1, y1 = int(min(W, X0 + unit * size)), int(y)
                    if max(float(mask_at(v)[y1:y1 + int(.70 * size), X0:x1].mean()) for v in np.linspace(WORDS[a0]["s"], end, 5)) < .05:
                        break
                    size *= .94
            base, x = y + .70 * size, X0
            for q, a, z in ln:
                t, sz = say(q, a, z), size * rel[q]
                up, down = (v / 400 for v in fonts[q].getmetrics())
                top = base - sz * ((1 - up - down) / 2 + up)
                ws = " ".join(f'<span class="w" id="w{k}">{escape(word(k, q == "i") if q == "i" else word(k, False).upper())}</span>' for k in range(a, z + 1))
                inner += f'<div class="run {q} in" style="left:{x:.0f}px;top:{top:.0f}px;font-size:{sz:.0f}px">{ws}</div>'
                im = Image.new("L", (W, H))
                ImageDraw.Draw(im).text((x, base), t, 255, fonts[q].font_variant(size=int(sz)), anchor="ls")
                ink = np.array(im) > 128
                hid = max(float((ink & mask_at(v)).sum() / max(1, ink.sum())) for v in np.linspace(WORDS[a]["s"], b["e"] - .05, 5))
                report.append(f'{t}: {sz:.0f}px at {x:.0f},{base:.0f}, {hid:.0%} hidden{"   HIDDEN" if hid > .2 else ""}')
                if q != "i" and reach(b, a) < .5:
                    report.append(f'TOO SHORT: "{t}" is on screen for {reach(b, a):.2f} s')
                ids += [(q, k) for k in range(a, z + 1)]
                runs.append((x, base - .74 * sz, long(q, t) * sz, .78 * sz, t))
                x += (long(q, t) * rel[q] + .16) * size
            y = base + (34 if only else 30)
        g = group("behind", b["s"], b["e"], inner, 2)
        for r in runs:
            taken(*r)
        for q, k in ids if n else [v for v in ids if v[1] > b["lines"][1][-1][2]]:     # frame 0 shows the first two lines
            at = max(b["s"], WORDS[k]["s"] - .06)
            if q == "i":
                anim(f"#w{k}", 'opacity:0,filter:"blur(8px)"', 'opacity:1,filter:"blur(0px)",duration:.18,ease:"power2.out"', at)
            else:
                anim(f"#w{k}", f'opacity:0,filter:"blur(18px)",y:{26 if q == "b" else 0},scale:{1 if q == "b" else 1.18}',
                     'opacity:1,filter:"blur(0px)",y:0,scale:1,duration:.26,ease:"power3.out"', at)
        leave(g, b["e"])

if style == "paper":
    # One small line above the head, the word being said in colour. A line never crosses a full stop or a long pause.
    lines_, cur = [], []
    for k in range(len(WORDS)):
        if cur and (len(phrase(cur[0], k, True)) > 34 or re.search(r"[.?!]$", word(cur[-1])) or
                    (re.search(r"[,;:]$", word(cur[-1])) and len(phrase(cur[0], cur[-1], True)) > 16)):
            hold = []                       # never leave "15", "a" or "big" hanging at the end of a line
            while len(cur) > 2 and not re.search(r"[.,?!;:]$", word(cur[-1])) and re.fullmatch(
                    r"[\d,.]+|an?|the|of|to|in|on|and|or|but|from|with|for|by|that|this|is|was|big|my|your|our", word(cur[-1], False).lower()):
                hold.insert(0, cur.pop())
            lines_.append(cur)
            cur = hold
        cur.append(k)
    lines_.append(cur)
    y = 950 if WIDE else plan.get("sub_y", 1400 if geo.get("flush") else 300)      # no room above the head: under the pictures instead
    for n, ks in enumerate(lines_):
        s0 = 0 if n == 0 else WORDS[ks[0]]["s"] - .06
        e0 = WORDS[lines_[n + 1][0]]["s"] - .06 if n + 1 < len(lines_) else DUR
        group("front", s0, e0, f'<div class="sub" style="top:{y}px">{spans(ks[0], ks[-1])}</div>', 5)
        line(phrase(ks[0], ks[-1], True), y, ("InterDisplay-SemiBold.otf", 48))
        for i, k in enumerate(ks):
            js.append(f'tl.set("#w{k}",{{color:"{ACCENT}"}},{f(max(0, WORDS[k]["s"] - .05))});')
            if i + 1 < len(ks):
                js.append(f'tl.set("#w{k}",{{color:"#fff"}},{f(WORDS[ks[i + 1]]["s"] - .05)});')
    report.append(f"{len(lines_)} caption lines")

if style in subs.SUBS:                  # words only: no pictures
    subs.draw(style, plan, geo.get("chin"), WORDS, KEYS, DUR, W, H, WIDE, ACCENT, ROOT, visuals.light, f, group, taken, anim, js, html, report)
    plan["cards"] = []

if plan.get("cards"):                   # paper visuals, for any style
    (proj / "assets").mkdir(exist_ok=True)
    deck = visuals.Cards(WORDS, DUR, proj / "assets", ROOT, plan.get("card_y", 1060) - (290 if style == "paper" and geo.get("flush") and not WIDE else 0), lambda cls, *a: group(cls + " cardg", *a), js, f)
    words_only = len(busy)
    for n, c_ in enumerate(plan["cards"]):
        if c_.get("only", "wide" if WIDE else "tall") != ("wide" if WIDE else "tall"):
            continue                        # a drawing can belong to one shape only
        if c_.get("style", style) != style:
            continue                        # or to one style only
        deck.add(c_)
        blocks[-1].update(card=n, type=c_["type"])
        q = re.search(r'class="card" style="left:(-?\d+)px;top:(-?\d+)px;width:(\d+)px;height:(\d+)px', html[-1][1])
        t = re.search(r'class="ttl" style="top:(-?\d+)px;font-size:(\d+)px', html[-1][1])
        x, y, w, h = [int(v) for v in q.groups()] if q else (90, int(t[1]), 900, int(t[2]) * (c_["text"].count("\n") + 1.7)) if t else (90, 900, 900, 500)
        if q:                                                       # torn edges and the labels on them stick out
            x, y, w, h = x - 14, y - 34, w + 28, h + 72
        if WIDE:                                                    # the same moves as shared.css
            x, y = x + 890, y - 900
        if "behind" in c_ or c_["type"] == "big":                   # a huge word wider than its card
            ww = ImageFont.truetype(str(ROOT / "assets/fonts/Bricolage-Variable.ttf"), 200)
            ww.set_variation_by_axes([96, 800, 90])
            ww = ww.getlength(c_.get("behind") or c_["text"]) / 200 * c_.get("size", 210 if "behind" in c_ else 330)
            x, w = min(x, x + w / 2 - ww / 2), max(w, ww)
        if q and not WIDE:
            z_, up_, oy = (.82, 46, 1040) if style == "paper" else (.62, 34, 1440)
            x, y, w, h = 510 + (x - 510) * z_, oy + (y - oy) * z_ - up_, w * z_, h * z_
        for r in busy[:words_only]:                                 # nobody can read a word with a drawing on it
            (X, Y, ww_, hh_), s_, e_ = r["box"], max(r["s"], blocks[-1]["s"]), min(r["e"], blocks[-1]["e"])
            over = max(0, min(X + ww_, x + w) - max(X, x)) * max(0, min(Y + hh_, y + h) - max(Y, y))
            if e_ - s_ > .25 and over > .12 * ww_ * hh_:
                report.append(f'COVERED: the {c_.get("picture") or c_["type"]} on card {n} sits on "{r["text"]}" from {s_:.1f} to {e_:.1f} s; show it when those words are gone, or leave that line out')
        taken(x, y, w, h, blocks[-1]["text"])
    report.append(f"{len(plan['cards'])} visuals")

# ---------------------------------------------------------------- camera
# One slow push-in from first frame to last. The picture never cuts, jumps or blurs between phrases:
# it is one moment and has to look like one. Only the words change.
js.append(f'tl.fromTo(".zoom",{{scale:1}},{{scale:{1.03 if style in ("poster", "sunburst", "gallery", "chalk", "marker", "paper") else 1.07},duration:{f(DUR)},ease:"none"}},0);')

# ---------------------------------------------------------------- files
shutil.rmtree(proj / "assets/fonts", ignore_errors=True)
(proj / "assets").mkdir(exist_ok=True)
SHARE = ["-c"]                          # shares the disk space with the original where the disk can do that
subprocess.run(["cp", *SHARE, "-R", str(ROOT / "assets/fonts"), str(proj / "assets/fonts")], check=True)
for x in ("plate.mp4", "cutout.webm"):
    if (proj / x).exists():
        (proj / x).replace(proj / "assets" / x)
subprocess.run(["cp", *SHARE, str(work / "audio.wav"), str(proj / "assets/voice.wav")], check=True)
audio.append(f'<audio id="voice" class="clip" src="assets/voice.wav" data-start="0" data-duration="{f(DUR)}" data-track-index="10" data-volume="1"></audio>')
bed = ROOT / f"library/music/{clip_.get('music') or '-'}.m4a"      # beds are at -20 LUFS, the voice at -15; the bed plays 16 under the voice
if bed.exists():
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-stream_loop", "-1", "-i", str(bed), "-t", f(DUR), "-af",
                    f"volume=-11dB,afade=t=in:d=0.25,afade=t=out:st={f(max(0, DUR - 1.2))}:d=1.2", "-ar", "48000", str(proj / "assets/music.wav")], check=True)
    audio.append(f'<audio id="music" class="clip" src="assets/music.wav" data-bed="{bed.stem}" data-start="0" data-duration="{f(DUR)}" data-track-index="11" data-volume="1"></audio>')
else:
    (proj / "assets/music.wav").unlink(missing_ok=True)
cutout = "" if style in ("halo", "paper", *subs.SUBS) else (
    '<div class="zoom" id="zoomB" style="z-index:3"><video id="cut" class="clip" muted playsinline data-layout-allow-occlusion '
    f'src="assets/cutout.webm" data-start="0" data-duration="{f(DUR)}" data-track-index="3"></video></div>')
dark, mark = '<div id="dark"></div>' if style == "halo" else "", None
if clip_.get("brand_logo") and brand.get("logo"):
    shutil.copy(kit / brand["logo"], proj / "assets/logo.png")
    shape, seen = "wide" if WIDE else "tall", [mask_at(t) for t in np.linspace(.05, DUR - .1, 8)]
    hy, hx = (float(np.median([h[k] for h in geo["head"]])) for k in (0, 1))
    face_ = logo.face(seen, hx, hy, W * (.27 if WIDE else .5))
    best = logo.spots(shape, W, H, busy, face_, np.mean(seen, axis=0), DUR)
    at = clip_.get("logo_at", {}).get(shape)                        # where the person put it; otherwise the best spot
    lx, ly = at or (best[0]["x"], best[0]["y"])
    mark = {"x": lx, "y": ly, "size": logo.SIZE[shape], "auto": not at, "spots": best, "face": face_, "busy": busy}
    html.append((7, f'<div id="brand" class="clip front" data-start="0" data-duration="{f(DUR)}" data-track-index="7"><img src="assets/logo.png" alt="" style="left:{lx}px;top:{ly}px"></div>'))
css = (ROOT / "styles/shared.css").read_text() + ((ROOT / "styles/subs.css").read_text() if style in subs.SUBS else "") + (ROOT / f"styles/{style}.css").read_text() + (visuals.tint((ROOT / "styles/cards.css").read_text()) if plan.get("cards") else "")
html = [(z, visuals.tint(h) if "cardg" in h[:200] else h) for z, h in html]
on_main = "" if visuals.light(dress["colors"][0]) < .62 else f' --on-main: {dress["ink"]};'
head_px = round(float(np.median([h[0] for h in geo["head"]])))
nl = "\n"
(proj / "index.html").write_text(f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width={W}, height={H}" />
<title>{escape(plan["title"])}</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
:root {{ --accent: {ACCENT}; --head: {head_px}px; --w: {W}px; --h: {H}px;{on_main} }}
{css}
</style>
</head>
<body data-style="{style}">
<div id="root" class="{"wide" if WIDE else "tall"} s-{style}" data-composition-id="main" data-start="0" data-duration="{f(DUR)}" data-width="{W}" data-height="{H}">
<svg width="0" height="0" style="position:absolute"><defs>
<filter id="streak" color-interpolation-filters="sRGB" x="-60%" y="-20%" width="220%" height="140%"><feGaussianBlur id="sb" stdDeviation="0 0" /></filter>
</defs></svg>
<div id="stage">
<div class="zoom" id="zoomA" style="z-index:1"><video id="plate" class="clip" muted playsinline src="assets/plate.mp4" data-start="0" data-duration="{f(DUR)}" data-track-index="1"></video></div>
{dark}{cutout}
{nl.join(h for _, h in sorted(html, key=lambda q: q[0]))}
</div>
{nl.join(audio)}
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
{nl.join(js)}
window.__timelines["main"] = tl;
</script>
</body>
</html>
""")
(proj / "hyperframes.json").write_text(json.dumps({"paths": {"assets": "assets"}}, indent=1))
if geo.get("head_cut"):
    report.append("HEAD CUT OFF: the original footage cuts the top of the head off and it shows as a flat edge; choose another moment or a wider shot")
(proj / "blocks.json").write_text(json.dumps({"duration": DUR, "width": W, "height": H, "accent": ACCENT, "blocks": blocks, "report": report, "logo": mark}))
print(f"{style}: {len(html)} blocks, beats at", [round(b["s"], 2) for b in beats])
print("\n".join("  " + r for r in report))
