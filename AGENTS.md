# For agents

New computer, or asked to install or use this? Follow "If you are an AI agent" in [README.md](README.md). To make clips, use the MCP tools or `bun studio/try-mcp.ts <tool> '<json>'`. Everything below is for changing the code.

# Learnings

- **Never put a transition between phrases of one answer.** Version 1 had a blur, a sideways jump, a zoom change and a whoosh at every phrase. It looked like disjointed clips stuck together. Now only the words move, over one slow push-in, with no sound effects.
- **Removed pauses** are hidden by `smooth_joins` in `prep.py`, which rebuilds the six frames around each join with optical flow. It works when the pose is similar on both sides; look at the frames if the speaker moved a lot.
- **Exposure:** measure lit skin (85th percentile of the face). The median reads beard and cap as a dark shot and washes out good footage.
- **Sources:** check the frame before choosing. Re-uploads often sit inside a border at low quality; the show's own channel usually has 4K. Scale 4K to 2560x1440 before prep.
- **Cut-out:** use Vision's `VNGenerateForegroundInstanceMaskRequest`. `VNGeneratePersonSegmentationRequest` cuts a hole where the microphone is. `hyperframes remove-background` needs a 168 MB download and is much slower on CPU.
- **Blotchy dark patches during transitions:** SVG blur works in linear light by default and crushes dark areas. Every filter needs `color-interpolation-filters="sRGB"`.
- **Heads too close to the top:** podcast shots leave no room for words. `plates.py` shrinks the shot, moves it down and grows the background upwards from a soft, speaker-free copy of itself.
- **Word times slip across removed pauses:** Whisper can start a word before the join or give it no length. `fix_words` in `build.py` corrects both.
- **Unspoken words in a caption box:** hiding them leaves an empty box that looks broken. Show them dim, then light them.
- **A fast hand goes dark for a few frames:** Vision drops a blurred hand that is apart from the body. Smoothing the mask over time smears it. `fix_mask.py` works because podcast cameras are locked: it takes the median empty room and puts back skin that differs from it.
- **Glowing fringe in dark styles:** window or garden light inside the cut-out edge only shows once the room is darkened. `chrome` hands bright, colourless edge pixels back to the room; for a whole bright garden, change the style instead.
- **Reading time:** check the two-frames-a-second sheet for hero words that never appear on it. Those are under 0.5 s. `build.py` now warns.
- **A strip of names under the speaker** leaves a gap at the bottom. `plates.py` finds where the body ends and crops there.
- **HyperFrames lint:** about 16 to 39 `nested_structure_needs_subcomposition` warnings are expected because the page is generated flat. Errors are not.
- **Sections cut by yt-dlp start sound and picture at different times** (0.9 s and 7 s out in two files). Before choosing seconds, convert with
  `-af "aresample=48000:async=1:first_pts=0"` into one file; word times and picture then agree.
- **Check who is on camera, not only who is talking.** Lex Fridman's edit shows Lex while Jensen Huang speaks. Run a scene-change check and look at one frame a second first.
- **Window light through glasses** stays bright in a darkened room. `duet` finds cold (bluer than red) pixels in the cut-out and gives them the tone of the room. It relies on warm skin and cool daylight.
- **A scrolling page must stop on whole lines.** Scroll to the top of a real line, never to a fixed distance, or paragraph gaps leave half a line at the top.
- **Relighting only the room leaves a pale rim or glow round the hair** when the wall is bright. `paper` therefore shades the whole picture as one and does not use the cut-out.
- **HyperFrames stills are saved in `.hyperframes/artifacts/snapshots/<id>/`**, not in `snapshots/`.
- **Text on a turning card can blink on and off in the render.** The first paper render lost the small text on the contest card for many frames, while single stills looked fine.
  Two things changed together and it stopped: the shadow is now baked into the card picture (no CSS `drop-shadow` on the card), and the text fades by colour, not opacity. Which one did it was not tested.
- **Look at cards at five frames a second, cropped to the card area.** Two frames a second can miss a blink. An automatic blink detector was tried and dropped: it also flagged landings, a hand and an earphone cable.
- **The sound check can miss small words that are there** (it heard 89 of 92 on the paper clip). Compare the finished sound with `audio.wav` and transcribe that stretch alone before cutting again.
- **A first word lasting under 0.1 s is usually the tail of the sentence before.** Drop it from `words.json`, mute it in `audio.wav`, and move the plan's word numbers down by one.

## Studio (2026-12-24)
- **The top of the "head" can be a hand.** `head()` in `plates.py` takes the first row of the mask, so a hand raised above the head counts as the head. `build.py` now also tries the median head height and never places a word off screen.
- **An export is "out of date" by content, not by time.** `exported.txt` holds a hash of the page. File times gave false alarms after every rebuild.
- **The player shows HyperFrames' green logo while loading**, even with `shader-loading="none"`. An empty element with `slot="loading-mark"` removes it.
- **Do not restart the server during an export**: the job belongs to that process. `bun run build` alone is safe, the server reads `dist` from disk.
- **Restart the server after changing `server.ts`, `lib.ts`, `transcript.ts` or `data/`** (`pkill -f studio/server.ts`); the next MCP call starts it again.
- YouTube caption times are only good to about a second: cut a little wide, then `trim_clip` to exact words.
- The Browser pane pauses animations when it is hidden: half-faded screenshots there are not a bug in the page.
- **Bun 1.3.9 sends a sliced file to its end** whatever the slice says (`file.slice(0, 1000)` in a Response sent the whole file). Video still played, with hundreds of `ERR_CONTENT_LENGTH_MISMATCH` errors. `send()` reads the part first; a test covers it.
- **Changing `process.env.PATH` does not change what `Bun.spawn` finds** unless `env: process.env` is passed. Started by an app with a bare PATH, the server ran but could not find `aq`. To test that: `env -i HOME=$HOME PATH=/usr/bin:/bin ~/.bun/bin/bun studio/try-mcp.ts open_studio`.
- **Never `export default` the Hono app from `server.ts`.** Bun serves a default export with a `fetch` by itself, on port 3000 and on every network address, next to our own server. It also crashes the start when 3000 is taken.
- **One font name, one font.** Two `@font-face` rules with the same family: the later one wins everywhere. Duet's Bebas Neue silently replaced Anton in Tower and Poster. Duet now uses "CF Narrow".
- **Test on a copy:** `cp -cR work <tmp>` costs no disk space (APFS), then `CLIP_WORK=<tmp> CLIP_OUT=<tmp2> CLIP_PORT=4871 bun studio/server.ts`.
- **`plates.py` sizes are in full-size pixels.** `K` scales them for `--draft`. A new blur, shift or grid must be multiplied by `K`, and picture arrays use `PW, PH`, not `W, H`. Check with a PSNR against the full version (a preview is right at about 45 dB, full quality at 52 or more).
- **More parallel parts is not faster.** Four parts beat six on the M4 (10 cores): OpenCV and the encoders already use several threads each. libvpx-vp9 in ffmpeg takes `-cpu-used` up to 8, 9 fails.
- **A CSS font family called `Serif` without quotes is the browser's own serif**, not ours. Quote names and avoid the built-in words.
- **Paper blends the footage into a made-up room above it.** Where the head is near the top edge, the cut-out person must be put back over the blend or the hair goes soft.
- **Source clips can have captions burned in** part of the time. Look at `see_clip` before exporting.
- **A plan has parts for different styles** (`beats`, `marker`, `duet`, `cards`). Never refuse a style because its part is missing: `complete()` writes it. The plan a page was really built from is `<style>/plan.json`.
- **Never `cat` a folder of task output files**: the command's own output file is in it, so it reads itself and grew to 5 GB on a nearly full disk.
- **Tracing drawings:** outlines, cut paper and engravings trace well; halftone and two-ink prints turn to mud. Keep light areas off pure white, or they vanish on the white paper card.

## Exports and music (2026-12-25)
- **HyperFrames leaves extracted frames in the temp folder** (`$TMPDIR/hyperframes-extract-cache-<uid>`, up to 1.1 GB per video) and only cleans up much later. Three renders filled the Mac and the next one failed with nothing useful in the error. The studio's export now sets its own `TMPDIR` and removes it. `finish.sh` still uses the shared one.
- **Sound check with music:** Whisper can mishear a word or fill in the muted swear word when a bed is under the voice. Transcribe `work/<id>/audio.wav` (voice only) before changing captions.
- **A microphone that pops in and out of the cut-out** (Vision counts it as part of the person only some of the time) shows badly in Poster, Sunburst and Chalk. `scripts/steady_mask.py work/<id>` keeps it in; then delete that clip's style folder so it is framed again. Only for a camera that does not move. The white edge where the mic meets the shirt can still flicker a little.

## Product test (2026-12-25)
- **Bun's `rmSync(dir, { recursive, force })` leaves everything behind on external exFAT drives and reports no error** (macOS adds `._` files). Repeating it does not help; `/bin/rm -rf` does. Use `wipe()` in `lib.ts`, which only touches `cf-…` folders.
- **Pin what a fresh install fetches.** av 18 broke faster-whisper, and `npx hyperframes` without a version took a newer one whose browser was missing. `setup.sh` reads the version from `HF` in `server.ts`.
- **`pictures/` in `.gitignore` also hid `library/pictures`.** Use `/pictures/` for a folder at the top only.
- **A failing job shows the queue's last line, not the reason**, unless lines starting with `[aq]` are dropped first (`sh()` does this).
- **A camera change shows as ffmpeg `scene` above 0.18** at 320 px wide: 0.29 to 0.55 for real cuts, nothing on the three single-shot clips tried; zooms added in editing are found too. Under half a second per clip.
- **Give an agent our MCP for one run without touching its settings:** Claude `--strict-mcp-config --mcp-config file`; Codex `-c mcp_servers.<name>.command=…` and `default_tools_approval_mode="approve"`; Muse a `.mcp.json` in a git repo plus `--trust-workspace`; Antigravity a plugin in `.agents/plugins/<name>/` (`.agents/mcp_config.json` is ignored) and the permission `mcp(<name>_<name>/*)`.
- **What agents get wrong is usually our text.** They asked about files they cannot open and a tool that was renamed. Ask each test run what was confusing.

## Several people in one clip (2026-12-25)
- **The rule: never two people on screen, always the one who talks.** `scripts/people.py` does it before the cut-out, by turning the footage into a view of one person, so styles, plates and pages needed no change. `scripts/test_people.py` tests the rule. To check a finished video, count faces in it with `bin/faces`.
- **Who talks:** movement of the mouth area compared with the forehead, plus how much the lip gap changes when lips are visible on everybody. Matching movement with loudness did not work (correlation about zero), nor did the lip gap alone.
- **Face detection misses people seen from the side.** Body pose finds them. In a video call it is the other way round, so both are used.
- **A reply of about a second while both laugh cannot be told from the picture.** Quicker switching gave no gain on six test clips, so doubtful stretches are marked `sure: false` instead, and `set_speaker` takes `from` and `to`.
- **The middle of a face is not the middle of the head** when somebody looks aside (off by up to 0.7 of the face height). `centre_heads` measures it from the cut-out.
- **Brightening a dark camera with a gamma curve makes it hazy.** The curve in `lights` keeps black black.
- `wide.mp4` is the untouched picture; `cut.mp4` is what everything else reads. Trimming starts the choice of people again.
- The person's notes box in the studio was removed (nobody leaves a note there when they are already talking to their agent). `get_view` still tells the agent what is selected and where the player is.
- **OpenCV's built-in Haar face finder is not good enough** (tried 2026-12-25): 0 of 21 frames of Sadhguru, 8 of 32 of Jensen with 25 false ones.
- Use `CLIP_WORK`, `CLIP_OUT` and `CLIP_PORT` for a separate copy.
- **Changing `studio/*.ts` changes the live app at once:** every new `mcp.ts` is started fresh from the files while the running server keeps the old code. Restart 4870 soon after.

- **Mac only.** The cut-out (`matte.swift`) and the face finder (`faces.swift`) use Apple's Vision.

## Subtitle styles (2026-12-26)
- **`scripts/subs.py` makes all eight.** Add one: an entry in `SUBS`, a branch in `draw()`, `styles/<id>.css`, an entry with `"words": true` in `studio/data/styles.json`, and a picture in `studio/public/styles/`. `beats` only tells it which words matter.
- **Lines are chosen by scoring every way to cut a sentence** (`cost()`). A simple "fill until full" rule left lines ending in "the" and single words alone.
- **Words go under the chin**, which the face finder measures once per clip (`chin` in `heads.json`). A fixed height put them on the mouth in tight footage.
- They share one framed picture per clip: `plates.py` clones it from another subtitle style, so switching takes about a second.
- Words are placed one by one at measured positions (PIL). Variable fonts need the same axes in PIL and in the css, or the widths differ.
- A `filter: drop-shadow` on a word also darkens what is behind it when its colour changes; use `text-shadow`.
- The one-minute rule for cut-outs is `SHORT` in `studio/lib.ts`.
- **A new script that `build.py` imports must be listed in `inputs()` (`studio/lib.ts`)**, or the studio keeps showing the old page and calls the old export current. This happened with `subs.py`; a test now compares the two.
- The fit check (`studio/src/measure.ts`) reads `offsetLeft` and friends for these styles: a word that has not landed yet sits there invisible at two or three times its size and gave false warnings.
- **Chrome and white hair:** its clean-up of window light round the head looks for bright, colourless pixels at the edge, which is also what white hair looks like. It is now limited to places where the room itself is bright (`lit` in `plates.py`). A white object right behind the head can still leave a small trace. Test Chrome on a white-haired speaker in a dark room and on one in front of a window.
