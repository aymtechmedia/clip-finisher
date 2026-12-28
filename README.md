# Clip Finisher

**Premium short edits, free.** Nineteen styles like the ones creators pay editors for: huge words behind the speaker's head, captions that hit the voice, drawings and diagrams that land on the word. Give your coding agent a podcast or a talk and get back a finished short. No account, no watermark.

See all nineteen: https://clipfinisher.pages.dev

    video + seconds to keep -> prep.py -> words + cut-out -> plan.json -> plates.py -> build.py -> HyperFrames -> out/*.mp4

Everything runs on your own computer: the agent tools (MCP), the studio, the styles, fonts and pictures are all in this repo. There is no server, no account and no key. The internet is only used to install and to fetch a video when you give a link.

**Mac only for now** (macOS 14 or later): the speaker is cut out with the tool built into the Mac.

## If you are an AI agent
Do these in order. Tell the person before you start: it downloads about 1.5 GB and takes 5 to 15 minutes the first time.

1. Check the computer: a Mac with macOS 14 or later and 5 GB free. It does not run on Linux or Windows; stop there and say so.
2. Get the code: `git clone https://github.com/aymtechmedia/clip-finisher.git && cd clip-finisher`.
3. Run `./setup.sh`. It is safe to run again. If it stops, it says what is missing: do that, then run it again.
4. It ends with one line for each coding agent. Run the line for yours. New tools appear in your next session, not in this one.
5. No need to wait for a new session: every tool also works from the command line, with the same names and answers.

       bun studio/try-mcp.ts                                            # list the tools
       bun studio/try-mcp.ts read_video '{"url":"<video link or full path>"}'   # read what is said, to choose a moment
       bun studio/try-mcp.ts new_clip '{"source":"<the same link or path>","start":61,"end":84,"title":"Why teams fail","style":"marquee"}'
       bun studio/try-mcp.ts check_job '{"job":"<id>"}'                 # when an answer says still_working
       bun studio/try-mcp.ts get_clip '{"clip":"<id>"}'                 # the numbered words
       bun studio/try-mcp.ts how_to_plan '{"style":"marquee"}'          # read this before writing a plan
       bun studio/try-mcp.ts set_plan '{"clip":"<id>","plan":{...}}'
       bun studio/try-mcp.ts see_clip '{"clip":"<id>"}'                 # stills, to check your work
       bun studio/try-mcp.ts export_clip '{"clip":"<id>"}'              # the finished video

6. Always read `how_to_plan` and write your own plan: the first version is made without AI and picks weak big words. Then look with `see_clip` and fix every warning before exporting. The video is saved in `out/`. Nothing is ever posted or uploaded.

## Install by hand
A Mac with macOS 14 or later and about 5 GB free. One command installs everything it needs and prints the line that connects it to your coding agent (Claude Code, Codex, Gemini, Antigravity, Muse, Cursor):

    ./setup.sh

It works without an agent too: `bun studio/server.ts`, then open http://localhost:4870.

## Styles
All nineteen are free. The tools take the id, in small letters.

- **Subtitles only**, for any clip: Punch, Clean, Bubble, Slide, Glow, Stack, Roll, Doodle. Moving words over the untouched video.
- **With pictures**, for any clip: Paper.
- **Words behind the speaker**, for clips of up to one minute because the speaker is cut out of the video: Billboard (`marquee`), Tower, Premiere, Chrome, Poster, Sunburst, Gallery, Chalk, Marker, Duet.

## Several people in the picture
Only one person is ever on screen: whoever is talking. The picture flips when somebody else talks. Under "Who is on screen" in the studio you can click another face; an agent uses `set_speaker`, also for a stretch of a second or two. 16:9 is refused when it would show two people.

## Use it
Ask your agent, for example: "Find the three best moments in <video link>, make them in Billboard and open the studio."
The studio is a player and light editor at http://localhost:4870. It answers this computer only and starts by itself. Tests: `cd studio && bun test`.

How it works, and doing it by hand: [SKILL.md](SKILL.md). Before changing the code: [AGENTS.md](AGENTS.md).

`setup.sh` keeps Python and its packages in `.venv` (versions in `requirements.txt`); override with `CLIP_PY`. Exports wait for each other in the studio's own queue.

## Music
None is included. To offer your own under the voice, put `<id>.m4a` files in `library/music/` with an `items.json`: `[{"id":"calm","name":"Calm","about":"Soft piano","seconds":45}]`. Set them to about -20 LUFS.

## Licence
[MIT](LICENSE): use it, change it, sell what you make with it. The fonts and the preview pictures of the styles have their own terms, see [NOTICE.md](NOTICE.md). You need the rights to the videos you put in.

`work/`, `out/` and source footage are never committed.
