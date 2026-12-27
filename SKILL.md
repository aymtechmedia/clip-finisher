---
name: clip-finisher
description: Turn a talking-head or podcast moment into a finished, styled 9:16 short. Tightens pauses, frames the speaker, cuts them out so big words sit behind the head, and times every caption to the voice. Main styles - marquee (huge lit yellow word behind the head), tower (tall white word with orange outlines), premiere (film-title serif in a wine-red room), poster (black and white paper cut-out on a red disc), sunburst (turning retro rays), gallery (photo card on a clean page), chalk (handwriting on a classroom board), chrome (polished metal letters), marker (the quote as a scrolling white page with a lime highlighter), duet (thin italics, tall capitals and one lemon word stacked beside the head), paper (the untouched speaker with torn-paper cards, drawings, photo cut-outs and diagrams landing on the words). Free subtitle-only styles - punch, clean, bubble, slide, glow, stack, roll, doodle (moving words over the untouched video, no cut-out). Use when the user wants a podcast clip, interview or talking-head video edited or captioned, or names one of the styles.
---

# Clip Finisher

Input: a long video of one or more people talking, and the seconds worth keeping. Output: 1080x1920 shorts in `out/`.
Everything runs on this Mac for free (macOS 14 or later): Apple's Vision for the cut-out, Whisper for word times, HyperFrames for the render.

## 0. The studio and the MCP (the easy way)
`studio/` holds a local MCP (`mcp.ts`) and a player in the browser (`http://localhost:4870`). When its tools are connected, use them instead of the commands below:
`read_video` (words of a long video, to choose moments) -> `new_clip` -> `get_clip` -> `trim_clip` if it starts or ends mid-sentence -> `how_to_plan` -> `set_plan` -> `open_studio`
-> changes with `set_plan`, `fix_words`, `set_look`, `set_brand` -> `export_clip`. `get_view` says what the person is looking at when they say "this".
Without the MCP, the same calls work from a terminal: `bun studio/try-mcp.ts <tool> '<json>'`.
- **Speed:** the first look at a style takes about ten seconds and is a smaller preview; an export makes it in full quality by itself.
- **16:9:** marquee, paper, tower, premiere, chrome. `set_look` with `format: wide`, or `--wide` on `plates.py` and `build.py`. A visual with `"only": "wide"` or `"only": "tall"` shows in one shape.
- **Brand kits:** `brands/<id>/brand.json` (name, accent) and `logo.png`. Poster, gallery and chrome keep their own ink.
- **Logo:** `scripts/logo.py` puts it in the best clear spot by itself. The person can drag it in the player, or use `place_logo`. It turns red when it covers a word, a drawing, the face or an app's buttons. A place chosen by hand is kept per shape (`logo_at` in `clip.json`).
- **App margins:** `studio/data/platforms.json`. Approximate; correct them from a real screenshot.
- After changing the engine or a style, run `studio/rebuild.sh` (every page, about 15 s).

- **Pictures:** `library/items.json` lists 120 labelled drawings (20 free, 100 Pro). In a plan: `{"type":"picture","picture":"brain","from":12,"until":18}`, or by name as an icon in `row`, `grid`, `tree`, `net`. `search_pictures` finds them, `add_picture` or `scripts/vectorize.py` turns any picture, or a photo of a person, into the same kind of SVG.
- **Look before exporting:** `see_clip` gives stills in seconds.
- **First version without Claude:** `studio/auto.ts` picks big words and pictures. Always improve on it.

## 1. Pick the moment
Prefer one unbroken stretch: 10 to 25 seconds with one idea and a turn in it ("X comes from this, Y comes from that, so do Z"). Start on the strongest word:
frame 0 is the thumbnail, so the first key word is already on screen. Use the original wide file, never one that is already cropped or captioned.

Find the pauses, then list the parts to keep, leaving about 0.1 s of air either side of the speech:

    ffmpeg -ss 36 -t 28 -i in.mp4 -af silencedetect=noise=-32dB:d=0.35 -vn -f null -

## 2. Prep (about 25 s)

    .venv/bin/python scripts/prep.py in.mp4 work/<name> --keep 40.95-43.72 44.5-46.0

It prints every word with its number. Read them: a wrong word gets fixed in `work/<name>/words.json` (keep the times).

**Fixed camera and moving hands?** The cut-out can lose a hand for a few frames, or keep a patch of bright window. Run
`scripts/fix_mask.py work/<name>` (15 s) before finishing. It compares each frame with the empty room, so the camera must not move.

## 3. Write the plan
Copy `examples/cameron.plan.json` (or `quest` for `halo`). It holds only word numbers, so timing always follows the voice.

- `beats`: one per phrase. `top.hero` is the big word behind the head (one word, two short ones at most) and `top.lead` the words just before it.
  `low` is the second half of the phrase. Every word belongs to exactly one place, in spoken order.
- Hero words carry the meaning: read only the heroes aloud and the point should survive.
- Fast talkers: the builder prints `TOO SHORT` when a big word is on screen for under half a second. Join it to the words after it, or make the hero two or three words long.
- `low_y` (default 1192) is where the chest line starts. Lower it (1250) when it touches the chin or beard.
- A filler such as "you know what I mean" can be left out of the beats: it is heard but not captioned.
- `halo` also takes `titles` (`*word*` is the accent), up to two connected `cards`, and `statements` (full-screen lines, for the lesson only).
  Titles and cards are our words, so they must say what the speaker says, not more.

**`marker` and `duet` have their own plans** (copy `examples/feifei.plan.json` or `examples/jensen.plan.json`); they do not use `beats`.
- `marker`: `paras` lists the first word of each paragraph, `marks` the word ranges the highlighter runs over. Five or so marks; more and none stand out.
- `duet`: a list of phrases, each a stack of `lines`. A line is a list of `[kind, first word, last word]`: `i` thin italic (the way in), `b` tall capitals (the point),
  `y` lemon capitals (the punch, one per phrase). Lines above the head run the full width, lines beside it are fitted to the free room;
  a phrase can set `width` when the speaker leans in. The builder prints `HIDDEN` when the head covers too much of a word.

**`paper` and the visuals layer.** `paper` has no `beats`: the captions make themselves (one line above the head). Its pictures are the plan's `cards`,
and any other style can use `cards` too when its beats leave the chest free. Copy `examples/imagenet.plan.json`.
- Every time is a word number: `from` (lands), `until` (leaves), `at` (a part inside lands). Show a thing when it is named, never before.
- `title` (lowercase words on the chest), `define` (term, meaning, highlighter), `grid` (many small pictures = "a lot of"), `tree` (categories),
  `big` (a year or number), `sticker` (photo cut-out with a word behind), `row` (drawings side by side, `plus` and `answer` make a sum), `net` (picture in, name out).
- `tag` and `stamp` are the small cut-out labels on the top and bottom edge. Drawings are in `ICONS` in `scripts/visuals.py`; add new ones there, 100 x 100, same three colours.
- A card is our words. It may explain a term the speaker uses, but must be true and must not go further than they do.
- After rendering, look at the card area at five frames a second (`fps=5,crop=1080:740:0:1040,scale=220:-2,tile=10x8`): text on a card must not blink.
- On another style, put small cards under the chest line: see `examples/quest-visuals.plan.json`.
- `card_y` is where cards start: just under the chin, so the face is never covered. Leave the speaker alone for a second or two between cards.
- Photos of people: only with a free licence (Wikimedia Commons, for example), with the credit in the post caption.

**The subtitle styles** (`punch`, `clean`, `bubble`, `slide`, `glow`, `stack`, `roll`, `doodle`) use `beats` only to know which words matter (`hero`). They show every word themselves, place the words
under the chin, and ignore `cards`. `text_y` and `text_y_wide` move the middle of the words. All of it is in `scripts/subs.py`; they share one framed picture per clip.

## 4. Finish (about 5 min for all four main styles)

    scripts/finish.sh work/<name> plans/<name>.json marquee tower premiere poster

## 5. Check before showing anyone
- Open `out/<name>-<style>-check.png` (two frames a second). Also look closely at frame 0, the last frame and each change of beat.
- The sound check must say `differences: none`.
- The builder prints how much of each word the head hides. It raises the word until no letter is more than about a third hidden.
- Posting it, or showing it to anyone else, needs the person's approval of the exact file.

## Which style
| Style | Feels | Good for |
|---|---|---|
| punch (free) | loud, quick | advice, business, comedy |
| clean (free) | calm, simple | interviews, serious topics, brands |
| bubble (free) | friendly, neat | tips, tutorials, everyday talk |
| slide (free) | bright, playful | lists, explainers |
| glow (free) | soft, cinematic | stories, wisdom, relationships |
| stack (free) | big, rhythmic | motivation, sport, strong opinions |
| roll (free) | modern, editorial | tech, design, founders |
| doodle (free) | warm, hand-made | teaching, family, personal stories |
| marquee | loud, bright | advice, lists, hot takes |
| tower | bold, sporty | ambition, business, competition |
| premiere | elegant, cinematic | film, art, life stories |
| poster | graphic, artistic | quotes, culture, a feed that needs to stand out |
| sunburst | retro, playful | punchy one-liners, humour, sport; works well with black and white footage |
| gallery | clean, modern | relationships, wellness, brands that want calm |
| chalk | friendly, hand-made | teaching, wisdom; its thick outline hides a rough cut-out edge |
| chrome | sleek, premium | psychology, tech, business; needs a dark room |
| marker | clear, newsy, smart | explainers, news, science, AI; every word is on the page, so it works with the sound off |
| paper | smart, warm, explains things | explainers about companies, science, money, history: anything with things that can be drawn |
| duet | editorial, stylish | interviews with founders and experts; the speaker must sit to one side with empty room beside them |
| blackout (not in the studio) | tense, cinematic | confession, danger, strong opinions |
| halo (not in the studio) | calm, clear | teaching, comparisons, business and health |

## Match the footage to the style
- Bright garden or window behind the speaker: chalk, poster or gallery. Chrome, tower and marquee darken the room, and leftover light around the hair then glows.
- Captions already burned into the source: pick another clip, however good the line is.
- Swearing: write it as `sh*t` in `words.json` and mute that word in `audio.wav`; mute the whole word, about 0.03 s wider than Whisper says.

## Limits
- Several people or cameras: `people.py` (run by `prep.py`) shows only the person who talks and flips when somebody else does. Correct it with `set_speaker` or `scripts/people.py work/<name> --pick 1:0` (part 1, person 0). A reply of a second or less can be missed. When the original only shows the listener, that is what you see. Only 9:16 then, unless nobody else fits in 16:9.
- Colours are fixed per style: `ACCENT` in `scripts/build.py`, `GLOW` in `scripts/plates.py`.
- The looks were studied from public demos. Fonts, colours, names, layouts and code are ours; never use another tool's files or footage.
