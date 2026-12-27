"""python scripts/test_people.py: the rule that only one person is ever on screen."""
import people


def part(ps, pick, s=0, e=100):
    return {"s": s, "e": e, "pick": pick, "sure": True, "crowd": [], "people": [{"x": x, "y": y, "size": z, "path": []} for x, y, z in ps]}


def outside(parts):
    """How far outside the picture the nearest other face is, in pixels of the source."""
    d = {"width": 1920, "height": 1080, "parts": parts}
    views, w = people.view(d)
    res = []
    for p, v in zip(parts, views):
        half = w / 2 if w == 1920 else 540 * (1080 - v["top"]) / 1440
        res += [abs(v["x"] + v["z"] * (o["x"] - v["from_x"]) - w / 2) - .5 * v["z"] * o["size"] - half for k, o in enumerate(p["people"]) if k != p["pick"]]
    return min(res), w


ROOMS = {"far apart": [(318, 307, 144), (1450, 340, 125)], "side by side call": [(513, 430, 379), (1469, 530, 394)], "couch": [(780, 400, 190), (1080, 400, 190)],
         "three": [(400, 400, 150), (960, 400, 150), (1500, 400, 150)]}
for name, ps in ROOMS.items():
    for pick in range(len(ps)):
        gap, w = outside([part(ps, pick)])
        assert gap > 0, (name, pick, gap)
        gap, _ = outside([part([(900, 420, 330)], 0), part(ps, pick, 100, 200)])
        assert gap > 0, (name, "after a close-up", pick, gap)
d = {"width": 1920, "height": 1080, "parts": [part([(880, 400, 230), (1040, 400, 230)], 0)]}
people.view(d)
assert d["parts"][0]["both"], "faces almost touching must be flagged"
assert not people.needed({"parts": [part([(900, 420, 330)], 0)]}), "one person in one shot stays as it is"

# the cut-out is told where the other person's face is: away from the middle, where the speaker is
d = {"width": 1920, "height": 1080, "frames": 200, "parts": [part(ROOMS["far apart"], 0, 0, 100), part(ROOMS["far apart"], 1, 100, 200)]}
move, away, w = people.moves(d)
assert len(move) == len(away) == 200 and all(abs(a[0][0] - w / 2) > 200 for a in away), (away[0], w)
print("ok")
