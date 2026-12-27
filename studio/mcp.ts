// The MCP: what Claude (or any coding agent) uses. It talks to the local studio server and starts it when needed.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { join } from "node:path";
import { openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { STYLES, StyleId, PaletteId, DrawingId, MusicId, MUSIC, Format, Id, ROOT, cutsNote, locked } from "./lib";

const PORT = Number(process.env.CLIP_PORT || 4870), BASE = `http://localhost:${PORT}`;
const up = async () => { try { return (await (await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(800) })).json()).app === "clip-finisher"; } catch { return false; } };
async function start() {
  if (process.platform !== "darwin") throw new Error("Clip Finisher only runs on a Mac for now.");
  if (await up()) return;
  const log = openSync(join(tmpdir(), "clip-finisher-studio.log"), "a");
  Bun.spawn([process.execPath, join(import.meta.dir, "server.ts")], { cwd: ROOT, stdin: "ignore", stdout: log, stderr: log, detached: true, env: process.env }).unref();
  for (let i = 0; i < 40; i++) { await Bun.sleep(150); if (await up()) return; }
  throw new Error(`The studio did not start on port ${PORT}. See ${join(tmpdir(), "clip-finisher-studio.log")}`);
}
async function api(path: string, method = "GET", body?: unknown): Promise<any> {
  await start();
  const r = await fetch(BASE + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Failed (${r.status})`); return j;
}
const link = (id?: string) => (id ? `${BASE}/clip/${id}` : BASE);
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }] });
const safe = <A>(f: (a: A) => Promise<unknown>) => async (a: A) => { try { return text(await f(a)); } catch (e: any) { return { ...text(e.message), isError: true }; } };
// Wait a little, so quick jobs answer at once; long ones hand back an id.
async function settle(job: any, ms = 45000) {
  const end = Date.now() + ms;
  while (job && (job.state === "waiting" || job.state === "working") && Date.now() < end) { await Bun.sleep(700); job = await api(`/api/jobs/${job.id}`); }
  if (job?.state === "failed") throw new Error(`${job.what} stopped: ${job.error}`);
  return job?.state === "done" ? { done: true, ...job.result } : { still_working: job.step, job: job.id, next: "Call check_job with this id in about 30 seconds." };
}

const s = new McpServer({ name: "clip-finisher", version: "0.1.0" }, { instructions:
  `Turns podcast and talking-head video into finished, styled clips, and shows them in a studio in the person's browser.
Usual flow: read_video to choose the moments when the person has not -> new_clip (a video link or file and the seconds to keep) -> get_clip to read the numbered words (trim_clip if it starts or ends mid-sentence) -> how_to_plan for the style -> set_plan -> open_studio so the person can watch it -> small changes with set_plan, fix_words or set_look -> see_clip and fix what looks wrong -> export_clip when they are happy.
Pictures: the library has labelled drawings that land on the words. Always search_pictures before planning visuals, look at the sheet it returns, and use the ones that really show what is said. add_picture turns the person's own picture, or a photo of someone, into the same kind of drawing.
Styles: eight free subtitle styles put moving words over the untouched video (punch, clean, bubble, slide, glow, stack, roll, doodle), and Paper, also free, adds pictures. The other ten cut the speaker out so words stand behind them. Those are Pro and only for clips of up to one minute. When the person just wants subtitles, use a subtitle style.
You make the creative choices; the person should not need the studio to edit. Call get_view when they say "this", "here" or "that word": it says what is on their screen.
Exporting saves a file on this computer. Nothing here posts or uploads anything.` });
const id = Id.describe("The clip's id, from list_clips");
// A misspelt argument is an error, not something to ignore quietly.
const register = s.registerTool.bind(s) as any;
(s as any).registerTool = (name: string, { inputSchema, ...rest }: any, f: any) => register(name, { ...rest, inputSchema: z.object(inputSchema).strict() }, f);

s.registerTool("open_studio", { description: "Open the studio (player and light editor) in the person's browser, on one clip or on the library.", inputSchema: { clip: id.optional() } },
  safe(async ({ clip }) => { if (clip) await api(`/api/clips/${clip}`); await start(); if (!process.env.CLIP_NO_OPEN) Bun.spawn(["open", link(clip)]); return `Opened ${link(clip)}`; }));
s.registerTool("list_styles", { description: "The looks a clip can have, what each suits, and which also work in 16:9.", inputSchema: {}, annotations: { readOnlyHint: true } }, safe(async () => STYLES.map((s) => ({ ...s, ...(locked(s.id) && { locked: locked(s.id) }) }))));
s.registerTool("list_clips", { description: "Every clip in the library.", inputSchema: {}, annotations: { readOnlyHint: true } },
  safe(async () => (await api("/api/clips")).map((c: any) => ({ id: c.id, title: c.title, speaker: c.speaker, seconds: c.duration, style: c.style, format: c.format, studio: link(c.id) }))));
s.registerTool("get_clip", { description: "One clip: its numbered words with times, its plan, and what is on screen when.", inputSchema: { clip: id }, annotations: { readOnlyHint: true } },
  safe(async ({ clip }) => { const c = await api(`/api/clips/${clip}`); return { id: c.id, title: c.title, speaker: c.speaker, seconds: c.duration, style: c.style, format: c.format, brand: c.brand, logo: c.logo, ...(c.drawings?.length && { drawings: c.drawings }),
    words: c.words.map((w: any, i: number) => `${i}:${w.w}@${w.s}`).join(" "), plan: c.plan, on_screen: c.page?.blocks.map((b: any) => `${b.s}-${b.e} ${b.lane}: ${b.text || b.type}`), warnings: c.page?.report.filter((r: string) => r.includes("TOO SHORT") || r.includes("HIDDEN") || r.includes("COVERED") || r.includes("HEAD CUT")),
    ...(c.cuts?.length && { camera_changes: cutsNote(c.cuts) }), ...(c.people && { who_is_shown: c.people.map((p: any) => `part ${p.part}, ${p.s}-${p.e} s: ${p.shows === null ? "nobody in the picture" : p.people.length > 1 ? `person ${p.shows} (${p.people[p.shows]}) of ${p.people.map((n: string, k: number) => `${k} ${n}`).join(", ")}${p.sure ? "" : ", NOT SURE: look with see_clip"}${p.both ? ", somebody else is partly IN THE PICTURE" : ""}` : "the only person in the shot"}`) }), exported: c.versions.filter((v: any) => v.render).map((v: any) => v.render.file), studio: link(c.id) }; }));
s.registerTool("get_view", { description: "What the person is looking at in the studio right now: clip, time, the thing they selected, the platform they are previewing and what that platform would cover.", inputSchema: {}, annotations: { readOnlyHint: true } }, safe(async () => api("/api/view")));
s.registerTool("read_video", { description: "Read what is said in a long video, with times, to choose the moments worth clipping. A link uses the video's own captions and nothing is downloaded; a file on this computer is listened to, about a minute for each half hour, and remembered. Long videos come in parts: pass from to read on. Good clips are one unbroken thought of 10 to 45 seconds that makes sense alone, opens on a strong line and ends on the payoff. Read the whole video before choosing. Times here are to the nearest second or so.",
  inputSchema: { url: z.string().describe("A video link, or a full path to a file on this computer"), from: z.number().optional().describe("Second to start reading from"), to: z.number().optional() }, annotations: { readOnlyHint: true } },
  safe(async ({ url, from = 0, to = Infinity }) => { let r = await api("/api/transcript", "POST", { url }); if (r.job) { const w: any = await settle(r.job); if (!w.done) return { ...w, next: "Still listening. Call read_video again in about 30 seconds." }; r = await api("/api/transcript", "POST", { url }); }
    let n = 0, out = "", next: number | null = null;
    for (const l of r.lines) { if (l.t < from || l.t >= to) continue; const row = `[${l.t}] ${l.text}\n`; if (n + row.length > 60000) { next = l.t; break; } n += row.length; out += row; }
    return `${r.title} (${r.seconds} seconds)\n\n${out}${next === null ? "End." : `More: call again with from=${next}`}`; }));
s.registerTool("new_clip", { description: "Cut a clip out of a long video: tightens pauses, times every word, cuts out the speaker. With several people or cameras the picture always shows only the person who is talking, and changes when somebody else talks. Takes one to three minutes.",
  inputSchema: { source: z.string().describe("A video link or a full path to a file on this computer"), start: z.number().describe("Second where the clip starts"), end: z.number().describe("Second where it ends; 10 to 45 seconds long works best"),
    title: z.string(), speaker: z.string().optional(), show: z.string().optional(), style: StyleId.optional(), format: Format.optional().describe("tall = 9:16 for TikTok, Reels, Shorts; wide = 16:9 for YouTube"), brand: Id.optional() } },
  safe(async (a) => { const r = await api("/api/clips", "POST", a); return { clip: r.id, studio: link(r.id), ...(await settle(r.job)) }; }));
s.registerTool("trim_clip", { description: "Make a clip start and end on exact words. Do this before planning: the words get new numbers, and the plan and any set_speaker corrections start again.", inputSchema: { clip: id, first: z.number().int().describe("Number of the first word to keep"), last: z.number().int().describe("Number of the last word to keep") } },
  safe(async ({ clip, ...b }) => settle((await api(`/api/clips/${clip}/trim`, "POST", b)).job)));
s.registerTool("set_speaker", { description: "Correct who is shown in a clip with several people. get_clip lists the parts and the people in who_is_shown. Only one person is ever shown at a time. With from and to only a stretch of a part changes, for a short reply the app missed. Words and plan stay. Takes about a minute.", inputSchema: { clip: id, picks: z.array(z.object({ part: z.number().int(), person: z.number().int(), from: z.number().optional().describe("Only from this second of the clip"), to: z.number().optional().describe("Only until this second") })) } },
  safe(async ({ clip, picks }) => settle((await api(`/api/clips/${clip}/people`, "PUT", { picks })).job)));
s.registerTool("check_job", { description: "How a long job is going.", inputSchema: { job: z.string() }, annotations: { readOnlyHint: true } }, safe(async ({ job }) => settle(await api(`/api/jobs/${job}`), 25000)));
s.registerTool("how_to_plan", { description: "How to write the plan for a style, with a finished example. Read it before set_plan.", inputSchema: { style: StyleId }, annotations: { readOnlyHint: true } }, safe(async ({ style }) => {
  const st = STYLES.find((x) => x.id === style)!, text = readFileSync(join(import.meta.dir, "data/plan-guide.md"), "utf8");
  const part = (name: string) => text.split(/^## /m).find((x) => x.startsWith(name + "\n"))!.slice(name.length + 1).trim();
  const example = JSON.parse(readFileSync(join(ROOT, `examples/${{ none: "imagenet", marker: "feifei", duet: "jensen", beats: "cameron" }[st.needs]}.plan.json`), "utf8"));
  if (example.cards) example.cards = example.cards.filter((x: any) => x.type !== "sticker");   // needs a photo file of ours
  if (st.words) delete example.cards;
  return `${st.name}: ${st.about}.\n\n${(st.words ? [part("all"), part("words"), part("beats")] : [part("all"), part(st.needs), part("cards")]).join("\n\n")}\n\nFinished example, for another clip:\n${JSON.stringify(example)}`;
}));
s.registerTool("set_plan", { description: "Save the plan: which words are big, and which visuals land when. Give the whole plan. The studio shows the change in about two seconds. Returns warnings about words that are hidden, covered by a picture or too quick to read.",
  inputSchema: { clip: id, plan: z.record(z.string(), z.any()) } }, safe(async ({ clip, plan }) => {
  const r = await api(`/api/clips/${clip}/plan`, "PUT", plan), c = await api(`/api/clips/${clip}`);
  if (!c.page) return { ...(await settle((await api(`/api/clips/${clip}/look`, "POST", { style: c.style, format: c.format })).job)), studio: link(clip) };
  return { saved: true, report: r.report, studio: link(clip) }; }));
s.registerTool("search_pictures", { description: "Search the picture library by what is said (\"money growth\", \"brain\", \"danger\"). Returns names, tags and a sheet to look at. Use a name in a plan's cards: {\"type\":\"picture\",\"picture\":\"brain\",\"from\":12,\"until\":18}, or as an icon in row, grid, tree and net. Leave the words out to see everything in a group.",
  inputSchema: { words: z.string().default(""), group: z.string().optional().describe("animals, money, work, health, technology, objects, places or mine"), most: z.number().int().min(1).max(24).default(12) }, annotations: { readOnlyHint: true } },
  async ({ words, group, most }) => { try {
    const r = await api(`/api/pictures?q=${encodeURIComponent(words)}${group ? `&group=${encodeURIComponent(group)}` : ""}`), top = r.pictures.filter((p: any) => !p.locked).slice(0, most), shut = r.pictures.filter((p: any) => p.locked).length;
    const more = shut ? ` ${shut} more match in the Pro library.` : "";
    if (!top.length) return text(`Nothing in the library fits "${words}".${more} Try other words, or another kind of visual such as title, define or big.`);
    const img = await fetch(`${BASE}/api/pictures/sheet`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: top.map((p: any) => p.id) }) });
    return { content: [...text(top.map((p: any) => `${p.id}: ${p.tags.join(", ")}`).join("\n") + (more && `\n${more.trim()}`)).content, { type: "image" as const, data: Buffer.from(await img.arrayBuffer()).toString("base64"), mimeType: "image/jpeg" }] };
  } catch (e: any) { return { ...text(e.message), isError: true }; } });
s.registerTool("add_picture", { description: "Turn a picture on this computer into a small SVG drawing and add it to the person's own library. The background is removed. look: person for a photo of someone (a poster portrait), flat for drawings, logos and objects.",
  inputSchema: { path: z.string(), name: z.string().describe("Short and plain; it becomes the picture's name in plans"), look: z.enum(["flat", "person"]).optional(), tags: z.string().optional().describe("Words it stands for, so it is found later") } }, safe(async (a) => api("/api/pictures", "POST", a)));
s.registerTool("fix_words", { description: "Correct the spelling or capitals of words on screen. Does not change the sound. To join a word that was split in two (y 'all), write it whole in the first and make the second blank (\"\"): a blank word is heard but not shown.", inputSchema: { clip: id, changes: z.array(z.object({ i: z.number().int(), w: z.string() })) } }, safe(async ({ clip, changes }) => api(`/api/clips/${clip}/words`, "PATCH", { changes })));
s.registerTool("set_look", { description: "Show the clip in another style or shape. The first time takes about ten seconds; after that it is instant.", inputSchema: { clip: id, style: StyleId, format: Format, palette: PaletteId.optional().describe("Colours of the pictures. Leave out to match the style or the brand. brand = made from the brand's colour"), drawing: DrawingId.optional().describe("How the pictures are drawn. Empty = stickers. ink, cutout and engraving only work when every picture in the clip has been drawn that way; see drawings in get_clip"), music: MusicId.optional().describe(`Quiet music under the voice. Empty = none. ${MUSIC.map((m) => `${m.id}: ${m.about}`).join(" ") || "There is no music on this computer; README says how to add some."}`) } },
  safe(async ({ clip, style, format, palette, drawing, music }) => { if (palette !== undefined || drawing !== undefined || music !== undefined) await api(`/api/clips/${clip}`, "PATCH", { palette, drawing, music }); const r = await api(`/api/clips/${clip}/look`, "POST", { style, format }); return { ...(r.ready ? { done: true } : await settle(r.job)), studio: link(clip) }; }));
s.registerTool("set_brand", { description: "Create or change a brand kit (name and colour; the logo is added in the studio) and, if a clip is given, use it on that clip.",
  inputSchema: { brand: Id, name: z.string().optional(), accent: z.string().optional().describe("A colour like #8FCBF8"), clip: id.optional(), use_colors: z.boolean().optional(), use_logo: z.boolean().optional() } },
  safe(async (a) => { let all = (await api("/api/setup")).brands, b = all.find((x: any) => x.id === a.brand);
    if (a.name || a.accent) { all = await api(`/api/brands/${a.brand}`, "PUT", { name: a.name ?? b?.name ?? a.brand, accent: a.accent ?? b?.accent ?? "#FFE04A" }); b = all.find((x: any) => x.id === a.brand); }
    if (!b) throw new Error("There is no such brand yet. Give a name and a colour to create it.");
    if (a.clip) await api(`/api/clips/${a.clip}`, "PATCH", { brand: a.brand, ...(a.use_colors !== undefined && { brand_colors: a.use_colors }), ...(a.use_logo !== undefined && { brand_logo: a.use_logo }) }); return b; }));
s.registerTool("place_logo", { description: "Move the brand logo on a clip, in its current shape. It is placed well by itself; use this when the person wants it elsewhere. The answer says if it covers a word, the face or an app's buttons, and which spots are clear.",
  inputSchema: { clip: id, spot: z.enum(["best", "top left", "top right", "middle left", "middle right", "bottom left", "bottom right"]).optional(), x: z.number().optional().describe("Left edge in pixels: 0 to 1080 in 9:16, 0 to 1920 in 16:9"), y: z.number().optional().describe("Top edge in pixels: 0 to 1920 in 9:16, 0 to 1080 in 16:9") } },
  safe(async ({ clip, ...b }) => api(`/api/clips/${clip}/logo`, "PUT", b)));
s.registerTool("see_clip", { description: "Look at the clip as it is now: stills in the current style, in about ten seconds, without exporting. Always do this after set_plan and before export_clip. Look for: captions or graphics already in the footage that collide with ours, a visual over the face, words cut off, a picture that does not fit what is said, a second person or another camera.",
  inputSchema: { clip: id, at: z.array(z.number()).max(9).optional().describe("Seconds to look at; leave out for the middle of every visual or big word") }, annotations: { readOnlyHint: true } },
  async ({ clip, at }) => { try { await api(`/api/clips/${clip}`); const r = await fetch(`${BASE}/api/clips/${clip}/see`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ at }) }); if (!r.ok) throw new Error((await r.json() as any).error);
    return { content: [...text(`Stills at ${r.headers.get("x-times")} seconds. If captions are burned into the footage, choose another moment or another video: they can't be removed.`).content, { type: "image" as const, data: Buffer.from(await r.arrayBuffer()).toString("base64"), mimeType: "image/jpeg" }] };
  } catch (e: any) { return { ...text(e.message), isError: true }; } });
s.registerTool("export_clip", { description: "Make the final video file on this computer and check its sound. Takes about a minute.", inputSchema: { clip: id, style: StyleId.optional(), format: Format.optional() } },
  safe(async ({ clip, ...o }) => settle((await api(`/api/clips/${clip}/export`, "POST", o)).job)));

await s.connect(new StdioServerTransport());
