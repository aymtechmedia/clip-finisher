"""The free styles: animated subtitles over the untouched speaker. Nobody is cut out and nothing else is on screen.

build.py calls draw(). Every word gets its own measured place, so a box can travel from word to word and lines never jump.
A plan can move the words with "text_y" (their middle, in pixels) and says which words matter through its beats.
"""
import re
from html import escape

from PIL import ImageFont

# font: file and, for a variable font, its settings. most/chars: words and letters on screen at once. rows: lines at most.
SUBS = {
    "punch": dict(font=("Archivo-Variable.ttf", [900, 108]), size=98, track=-.02, upper=True, most=5, chars=25, rows=2, step=1.02, accent="#FFE04A"),
    "clean": dict(font=("InterDisplay-SemiBold.otf", None), size=74, track=-.025, most=4, chars=22, rows=1, step=1.1, accent="#FFFFFF"),
    "bubble": dict(font=("InterDisplay-SemiBold.otf", None), size=64, track=-.025, most=5, chars=24, rows=1, step=1.1, accent="#FFFFFF"),
    "slide": dict(font=("Bricolage-Variable.ttf", [96, 800, 100]), size=88, track=-.01, most=5, chars=27, rows=2, step=1.22, accent="#B8F34A"),
    "glow": dict(font=("DMSerifDisplay-Regular.ttf", None), key=("DMSerifDisplay-Italic.ttf", None), size=78, big=138, track=-.012, most=5, chars=27, rows=3, step=1.08, accent="#FFF3DC"),
    "stack": dict(font=("Anton-Regular.ttf", None), size=100, track=0, upper=True, most=6, chars=30, rows=3, step=1, accent="#FF5A36"),
    "roll": dict(font=("InterDisplay-ExtraBold.otf", None), size=100, track=-.045, most=6, chars=34, rows=3, step=1.02, accent="#FFD23F"),
    "doodle": dict(font=("PermanentMarker-Regular.ttf", None), size=102, track=-.01, lower=True, most=5, chars=24, rows=2, step=1.12, accent="#FFE36B"),
}
SMALL = r"[\d,.]+|an?|the|of|to|in|on|and|or|but|from|with|for|by|that|this|is|was|are|my|your|our|his|her|their|i|we|you|it's|if|as|at|so"


def draw(style, plan, chin, WORDS, KEYS, DUR, W, H, WIDE, ACCENT, ROOT, light, f, group, taken, anim, js, html, report):
    KEYS = {k for k in KEYS if not re.fullmatch(SMALL, re.sub(r"[.,?!;:]+$", "", WORDS[k]["w"]).lower())}
    S = SUBS[style]
    k_ = .84 if WIDE else 1
    ROOM = 1300 if WIDE else 730 if style == "punch" else 800      # clear of the like and share buttons; Punch enlarges the spoken word
    # Under the chin, and above what the apps put at the bottom. A plan can say where the middle of the words goes.
    own = plan.get("text_y_wide" if WIDE else "text_y")
    FLOOR = min((chin or 0) + 24, 800) if WIDE else min(max(1130, (chin or 0) + 44), 1390)
    MID = own or max(900 if WIDE else 1290, FLOOR + S["size"] * k_ * S["step"] * min(S["rows"], 1 if WIDE else 2) / 2)
    END = H - 64 if WIDE else 1580
    INK = "#14161B" if light(ACCENT) > .45 else "#FFFFFF"
    shown = [k for k in range(len(WORDS)) if WORDS[k]["w"]]      # a blank word is heard but not shown
    fonts = {}

    def face(spec):
        if spec not in fonts:
            ft = ImageFont.truetype(str(ROOT / "assets/fonts" / spec[0]), 400)
            if spec[1]:
                ft.set_variation_by_axes(list(spec[1]))
            fonts[spec] = ft
        return fonts[spec]

    plain = (S["font"][0], tuple(S["font"][1]) if S["font"][1] else None)
    strong = (S["key"][0], None) if "key" in S else plain

    def text(k):
        t = WORDS[k]["w"]
        t = t[:1].upper() + t[1:] if k == shown[0] else t
        t = t if style in ("clean", "bubble", "roll", "glow") else re.sub(r"[.,;:]+$", "", t)
        return t.upper() if S.get("upper") else t.lower() if S.get("lower") and t not in ("I", "I'm", "I'll", "I've", "I'd") else t

    def long(t, size, spec=plain):
        return face(spec).getlength(t) / 400 * size + S["track"] * size * len(t)

    def total(ks, size, spec=plain):
        return sum(long(text(k), size, spec) for k in ks) + (len(ks) - 1) * gap(size, spec)

    def gap(size, spec=plain):
        return face(spec).getlength(" ") / 400 * size + (S["track"] + {"punch": .15, "slide": .17, "stack": .07}.get(style, 0)) * size

    # ---------------------------------------------------------------- which words are on screen together
    # Every way to cut a sentence into screens is scored, and the best one wins: break at commas and before "but" or
    # "because", after a word that matters, never after "the", and never so short that nobody can read it.
    said = lambda k: WORDS[k]["w"]
    LINKS = r"but|and|because|so|when|if|that|which|who|then|or|than|where|while|until|not|to|from|for|with|in|on|of|at|by"

    def cost(ks, more, end):
        size = sum(len(said(k)) + 1 for k in ks) - 1
        if len(ks) > 1 and (len(ks) > S["most"] or size > S["chars"]):
            return 1e6
        time, last = end - WORDS[ks[0]]["s"], said(ks[-1]).lower()
        c = 1.3 * ((size - S["chars"] * .68) / (S["chars"] * .68)) ** 2 + max(0, .7 - time) * 14
        c += 1.4 * sum(bool(re.search(r"[,;:]$", said(k))) for k in ks[:-1])
        if len(ks) == 1 and (ks[0] not in KEYS or len(said(ks[0])) < 6):
            c += 4
        if more:
            comma = re.search(r"[,;:]$", last)
            c += -1 if comma else 2.6 if re.fullmatch(SMALL, last) else 0
            c -= 1 if WORDS[more]["s"] - WORDS[ks[-1]]["e"] > .3 else 0       # a pause is a good place to break
            c -= .7 if re.fullmatch(LINKS, said(more).lower()) else 0
            c += 2 if ks[-1] in KEYS and more in KEYS and not comma else -.4 if ks[-1] in KEYS else 0
        return c

    def screens(ks, after):
        best = [(0, 0)] + [(1e9, 0)] * len(ks)
        for z in range(1, len(ks) + 1):
            more = ks[z] if z < len(ks) else None
            for a in range(max(0, z - S["most"]), z):
                c = best[a][0] + cost(ks[a:z], more, WORDS[more]["s"] if more else after)
                if c < best[z][0]:
                    best[z] = (c, a)
        out, z = [], len(ks)
        while z:
            out.insert(0, ks[best[z][1]:z])
            z = best[z][1]
        return out

    lines, cur = [], []
    for i, k in enumerate(shown):
        cur.append(k)
        after = WORDS[shown[i + 1]]["s"] if i + 1 < len(shown) else DUR
        if i + 1 == len(shown) or re.search(r"[.?!]$", said(k)) or after - WORDS[k]["e"] > .9:
            lines += screens(cur, after)
            cur = []

    def rows(ks):
        """The words of one screen, split over lines: [(words, size, font)]."""
        size = S["size"] * k_
        if style in ("glow", "stack"):                  # the word that matters gets a line of its own, much larger
            runs = []
            for k in ks:
                if runs and (k in KEYS) == (runs[-1][-1] in KEYS) and len(runs[-1]) < (3 if style == "stack" else 5):
                    runs[-1].append(k)
                else:
                    runs.append([k])
            n_ = 0
            while n_ < len(runs) - 1:                   # "of" or "the" never gets a line of its own
                if all(re.fullmatch(SMALL, said(k).lower()) for k in runs[n_]):
                    runs[n_:n_ + 2] = [runs[n_] + runs[n_ + 1]]
                else:
                    n_ += 1
            if len(runs) > 1 and all(re.fullmatch(SMALL, said(k).lower()) for k in runs[-1]):
                runs[-2:] = [runs[-2] + runs[-1]]
            if len(runs) > S["rows"]:
                runs = halves(ks, 2)
            if style == "stack":
                fit = [min(260 * k_, ROOM * (.62 if WIDE else 1) / total(r, 100) * 100) for r in runs]
                tall = sum(fit) * .92
                q = min(1, min(330 if WIDE else 470, END - FLOOR) / tall)
                return [(r, z * q, plain) for r, z in zip(runs, fit)]
            return [(r, min(S["big"] * k_, ROOM / total(r, 100, strong) * 100), strong) if any(k in KEYS for k in r) else (r, min(size, ROOM / total(r, 100) * 100), plain) for r in runs]
        if WIDE and total(ks, size) <= ROOM:
            return [(ks, size, plain)]
        n_ = 1
        while n_ < S["rows"] and total(ks, size) > ROOM * n_ * (.80 if n_ > 1 else 1):
            n_ += 1
        parts = halves(ks, n_)
        size = min(size, *(ROOM / total(p, 100) * 100 for p in parts))
        return [(p, size, plain) for p in parts]

    def halves(ks, n_):
        """Lines of about the same width."""
        if n_ < 2 or len(ks) < 2:
            return [ks]
        if n_ == 2:
            cut = min(range(1, len(ks)), key=lambda c: max(total(ks[:c], 100), total(ks[c:], 100)))
            return [ks[:cut], ks[cut:]]
        cut = min(range(1, len(ks)), key=lambda c: abs(total(ks[:c], 100) - total(ks, 100) / n_))
        return [ks[:cut]] + halves(ks[cut:], n_ - 1)

    # ---------------------------------------------------------------- drawing
    before, shut = None, 0                              # bubble: the box as it was, and when it was put away
    if style in ("glow", "stack", "roll"):
        html.append((2, f'<div class="clip veil" id="veil" data-start="0" data-duration="{f(DUR)}" data-track-index="2" data-layout-allow-occlusion></div>'))
    for n, ks in enumerate(lines):
        s0 = 0 if n == 0 else max(0, WORDS[ks[0]]["s"] - .06)
        e0 = WORDS[lines[n + 1][0]]["s"] - .06 if n + 1 < len(lines) else DUR
        if e0 - WORDS[ks[-1]]["e"] > 1:
            e0 = WORDS[ks[-1]]["e"] + .6
        if e0 - s0 < .4:
            report.append(f'TOO SHORT: "{" ".join(text(k) for k in ks)}" is on screen for {e0 - s0:.2f} s')
        rs = rows(ks)
        step = [z * (.98 if style == "stack" else S["step"]) for _, z, _ in rs]
        y, inner, place, boxes = MID - sum(step) / 2, "", {}, []
        if not own:
            y = min(max(y, FLOOR), END - sum(step))
        for (r, size, spec), high in zip(rs, step):
            up, down = (v / 400 for v in face(spec).getmetrics())
            wide = total(r, size, spec)
            x = 96 if style == "roll" and not WIDE else (W - wide) / 2
            cap = -face(spec).getbbox("H", anchor="ls")[1] / 400
            base = y + high / 2 + cap * size / 2        # capitals sit in the middle of their line
            top = base - size * ((1 - up - down) / 2 + up)
            boxes.append((x, base - cap * size - 6, wide, cap * size + size * .2, " ".join(text(k) for k in r)))
            for k in r:
                t, w = text(k), long(text(k), size, spec)
                key = k in KEYS
                place[k] = (x, base - cap * size / 2, w, size)
                cls = f'w{" k" if key else ""}{" it" if spec is strong and strong is not plain else ""}'
                look = f"left:{x:.1f}px;top:{top:.1f}px;font-size:{size:.1f}px"
                if style == "roll":                     # each word rolls up from behind an edge of its own
                    look = f"left:{x - 8:.1f}px;top:{top - size * .1:.1f}px;font-size:{size:.1f}px;width:{w + 20:.1f}px;height:{size * 1.2:.1f}px"
                    inner += f'<span class="{cls}" id="w{k}" style="{look}"><b>{escape(t)}</b></span>'
                elif style == "doodle":
                    tilt = (-2.2, 1.6, -1, 2.4, -1.8)[k % 5]
                    inner += f'<span class="{cls}" id="w{k}" style="{look}"><b style="rotate:{tilt}deg">{escape(t)}</b></span>'
                    if key and w > 90:
                        yy = base + size * .16
                        inner += (f'<svg class="mark" id="m{k}" style="left:{x - 14:.0f}px;top:{yy - 16:.0f}px" width="{w + 28:.0f}" height="44" viewBox="0 0 {w + 28:.0f} 44">'
                                  f'<path pathLength="1" d="M8 22 C{w * .3:.0f} 8 {w * .7:.0f} 10 {w + 18:.0f} 16 C{w * .7:.0f} 20 {w * .4:.0f} 26 {w * .22:.0f} 36"/></svg>')
                else:
                    inner += f'<span class="{cls}" id="w{k}" style="{look}">{escape(t)}</span>'
                x += w + gap(size, spec)
            y += high
        if style == "slide":
            inner = '<i class="hl"></i>' + inner
        g = group("front", s0, e0, f'<div class="in" style="transform-origin:{W / 2:.0f}px {MID}px">{inner}</div>', 5)
        for b in boxes:
            taken(*b)
        at = lambda k: max(s0, WORDS[k]["s"] - .04)
        out = f'tl.to("#g{g} .in",{{opacity:0,duration:.1,ease:"power2.in"}},{f(e0 - .1)});'

        if style == "punch":                            # the line pops in, the word being said jumps and lights up
            if n:
                anim(f"#g{g} .in", "scale:.8,opacity:0", 'scale:1,opacity:1,duration:.2,ease:"back.out(2.4)"', s0)
            for i, k in enumerate(ks):
                js.append(f'tl.set("#w{k}",{{color:"{ACCENT}"}},{f(at(k))});')
                js.append(f'tl.fromTo("#w{k}",{{scale:1}},{{scale:1.09,duration:.07,ease:"power2.out",immediateRender:false}},{f(at(k))});')
                js.append(f'tl.to("#w{k}",{{scale:1,duration:.16,ease:"power2.out"}},{f(at(k) + .07)});')
                if i + 1 < len(ks):
                    js.append(f'tl.set("#w{k}",{{color:"#fff"}},{f(at(ks[i + 1]))});')
        elif style == "clean":
            for k in ks if n else ():
                anim(f"#w{k}", 'opacity:0,y:16,filter:"blur(9px)"', 'opacity:1,y:0,filter:"blur(0px)",duration:.24,ease:"power3.out"', at(k))
            if e0 < DUR - .05:
                js.append(out)
        elif style == "bubble":                         # one white bubble for the whole clip: it stretches to the next line
            x, yy, w, size = min(p[0] for p in place.values()), next(iter(place.values()))[1], boxes[0][2], rs[0][1]
            now = (x - 36, w + 72)
            if before is None or s0 - shut > .05:       # it was away: it opens
                to = f'tl.set("#bubble",{{x:{f(now[0])},width:{f(now[1])}}},{f(s0)});'
                js.append(to)
                if n:
                    js.append(f'tl.fromTo("#bubble",{{opacity:0,scale:.8}},{{opacity:1,scale:1,duration:.22,ease:"back.out(1.8)",immediateRender:false}},{f(s0)});')
            else:
                js.append(f'tl.to("#bubble",{{x:{f(now[0])},width:{f(now[1])},duration:.24,ease:"expo.out"}},{f(s0)});')
            before, shut = now, e0
            nxt = WORDS[lines[n + 1][0]]["s"] - .06 if n + 1 < len(lines) else DUR
            if nxt - e0 > .05:
                js.append(f'tl.to("#bubble",{{opacity:0,scale:.9,duration:.14,ease:"power2.in"}},{f(e0 - .14)});')
            for i, k in enumerate(ks):
                if n:
                    anim(f"#w{k}", "opacity:0,y:14", 'opacity:1,y:0,duration:.18,ease:"power3.out"', s0 + .03 * i)
                if n + i:                               # frame 0 is the thumbnail: its first word is dark already
                    js.append(f'tl.fromTo("#w{k}",{{color:"#A9AEB8"}},{{color:"#12141A",duration:.09,ease:"none"}},{f(at(k))});')
            if n == 0:
                high = size * 1.72
                html.append((4, f'<div class="clip front" id="bub" data-start="0" data-duration="{f(DUR)}" data-track-index="4" data-layout-allow-occlusion>'
                                f'<i id="bubble" style="top:{yy - high / 2:.0f}px;height:{high:.0f}px;width:{now[1]:.0f}px"></i></div>'))
        elif style == "slide":                          # a coloured box travels from word to word
            if n:
                anim(f"#g{g} .in", "opacity:0,y:22", 'opacity:1,y:0,duration:.16,ease:"power3.out"', s0)
            for i, k in enumerate(ks):
                x, yy, w, size = place[k]
                px, py = size * .15, size * .60
                to = f"x:{f(x - px)},y:{f(yy - py)},width:{f(w + 2 * px)},height:{f(2 * py)}"
                if i == 0:
                    js.append(f'tl.set("#g{g} .hl",{{{to}}},{f(s0)});')
                else:
                    js.append(f'tl.to("#g{g} .hl",{{{to},duration:.16,ease:"power3.out"}},{f(at(k) - .02)});')
                js.append(f'tl.set("#w{k}",{{color:"{INK}",textShadow:"none"}},{f(at(k) if i else s0)});')
                if i + 1 < len(ks):
                    js.append(f'tl.set("#w{k}",{{color:"#fff",textShadow:"0 3px 18px rgba(0,0,0,.6)"}},{f(at(ks[i + 1]) - .02)});')
        elif style == "glow":                           # words come out of the light and settle
            for k in ks if n else ():
                big = k in KEYS
                anim(f"#w{k}", f'opacity:0,scale:{1.12 if big else 1.04},filter:"blur({20 if big else 12}px)"', f'opacity:1,scale:1,filter:"blur(0px)",duration:{.5 if big else .34},ease:"power2.out"', at(k) - .06)
            if e0 < DUR - .05:
                js.append(f'tl.to("#g{g} .in",{{opacity:0,filter:"blur(10px)",duration:.16,ease:"power2.in"}},{f(e0 - .16)});')
        elif style == "stack":                          # each word slams into its place in the block
            for i, k in enumerate(ks if n else ()):
                anim(f"#w{k}", "opacity:0,scale:1.7", 'opacity:1,scale:1,duration:.13,ease:"power3.in"', max(s0, at(k) - .07))
                js.append(f'tl.fromTo("#g{g} .in",{{y:9}},{{y:0,duration:.16,ease:"elastic.out(1,.5)",immediateRender:false}},{f(max(s0, at(k) - .07) + .13)});')
        elif style == "roll":
            for k in ks if n else ():
                anim(f"#w{k} b", "yPercent:112", 'yPercent:0,duration:.4,ease:"expo.out"', at(k) - .04)
            if e0 < DUR - .05:
                js.append(f'tl.to("#g{g} .w b",{{yPercent:-112,duration:.15,ease:"power2.in"}},{f(e0 - .15)});')
        elif style == "doodle":
            for k in ks:
                d = max(.14, min(.34, WORDS[k]["e"] - WORDS[k]["s"]))
                if n:
                    anim(f"#w{k}", 'clipPath:"inset(-20% 100% -20% -6%)"', f'clipPath:"inset(-20% -8% -20% -6%)",duration:{f(d)},ease:"power1.inOut"', at(k))
                if n and f'id="m{k}"' in inner:          # the line follows once the word is written
                    when = min(at(k) + d, max(at(k), e0 - .3))
                    anim(f"#m{k}", "opacity:0", "opacity:1,duration:.02", when)
                    anim(f"#m{k} path", "strokeDashoffset:1", 'strokeDashoffset:0,duration:.24,ease:"power2.inOut"', when)
    report.append(f"{len(lines)} screens of words")
