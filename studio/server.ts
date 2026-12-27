// The studio's local server: serves the editor, the clips and a small API. Only this computer can reach it.
import { Hono } from "hono";
import { z } from "zod";
import { existsSync, mkdirSync, copyFileSync, unlinkSync, writeFileSync, rmSync, readdirSync, renameSync, statfsSync, readFileSync, mkdtempSync, statSync } from "node:fs";
import { basename, join, normalize } from "node:path";
import { homedir, tmpdir } from "node:os";
import * as L from "./lib";
import { heard, transcript, YTDLP } from "./transcript";
import { autoplan } from "./auto";

// Started from an app rather than a terminal, the usual command folders can be missing.
const node = join(homedir(), ".nvm/versions/node"), extra = [join(homedir(), ".local/bin"), join(homedir(), ".bun/bin"), "/opt/homebrew/bin", "/usr/local/bin", join(L.ROOT, ".venv/bin"), ...(existsSync(node) ? readdirSync(node).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((v) => join(node, v, "bin")) : [])];
process.env.PATH = [...new Set([...(process.env.PATH ?? "").split(":"), ...extra])].filter(Boolean).join(":");
export const PORT = Number(process.env.CLIP_PORT || 4870);
const DIST = join(import.meta.dir, "dist"), HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

// ---------------------------------------------------------------- live updates
const listeners = new Set<(s: string) => void>();
const tell = (type: string, data: unknown = {}) => { const s = `data: ${JSON.stringify({ type, ...(data as object) })}\n\n`; listeners.forEach((f) => f(s)); };

// ---------------------------------------------------------------- jobs, one after another per clip; aq keeps the whole computer in order
type Job = { id: string; clip: string; what: string; state: "waiting" | "working" | "done" | "failed"; step: string; error?: string; started: number; result?: unknown };
const jobs = new Map<string, Job>(), tails = new Map<string, Promise<unknown>>();
let count = 0;
const active = (f: (j: Job) => boolean) => [...jobs.values()].some((j) => (j.state === "waiting" || j.state === "working") && f(j));
// Showing another style does not wait for an export of the same clip, only for work that changes the clip itself.
function job(clip: string, what: string, work: (step: (s: string) => void) => Promise<unknown>): Job {
  const same = [...jobs.values()].find((j) => j.clip === clip && j.what === what && (j.state === "waiting" || j.state === "working"));
  if (same) return same;
  const j: Job = { id: `job-${Date.now().toString(36)}-${++count}`, clip, what, state: "waiting", step: "Waiting its turn", started: Date.now() };
  jobs.set(j.id, j); if (jobs.size > 60) jobs.delete(jobs.keys().next().value!);
  const set = (p: Partial<Job>) => { Object.assign(j, p); tell("job", { job: j }); };
  const look = what.startsWith("look "), remakes = (w: string) => ["trim", "new clip", "people"].includes(w), lane = look ? `${clip} look` : clip;
  const before = [tails.get(lane), ...(look && active((x) => x.clip === clip && remakes(x.what)) ? [tails.get(clip)] : []), ...(remakes(what) ? [tails.get(`${clip} look`)] : [])];
  const run = Promise.all(before).then(async () => {
    set({ state: "working", step: "Starting" });
    try { const result = await work((step) => set({ step })); set({ state: "done", step: "Ready", result }); }
    catch (e: any) { set({ state: "failed", step: "Stopped", error: String(e?.message ?? e).slice(-900) }); }
    tell("clip", { id: clip });
  });
  tails.set(lane, run); tell("job", { job: j });
  return j;
}
const drain = async (s: ReadableStream<Uint8Array>, hear?: (s: string) => void) => { const d = new TextDecoder(); let all = ""; for await (const b of s as any) { const t = d.decode(b, { stream: true }); all += t; hear?.(t); } return all; };
async function sh(cmd: string[], cwd = L.ROOT, hear?: (s: string) => void, stop?: AbortSignal) {
  if (cmd[0].includes("/") ? !existsSync(cmd[0]) : !Bun.which(cmd[0], { PATH: process.env.PATH })) throw new Error(`Clip Finisher is not fully set up: ${basename(cmd[0])} is missing. Run ./setup.sh in ${L.ROOT}, then try again.`);
  const p = Bun.spawn(cmd, { cwd, env: process.env, signal: stop, killSignal: "SIGTERM", stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err0, code] = await Promise.all([new Response(p.stdout).text(), drain(p.stderr, hear), p.exited]);
  const err = err0.split("\n").filter((l) => !l.startsWith("[aq]")).join("\n"); // the queue's own lines are not the reason
  if (code) throw new Error((err.trim() || out.trim()).split("\n").slice(/Traceback/.test(err) ? -1 : -6).join("\n") || `${basename(cmd[0])} stopped (${code})`);
  return out + err;
}
const BUSY = "Waiting for another video on this computer to finish";
const HF = "hyperframes@0.10.46"; // the version our looks were checked with; setup.sh reads it from here
const AQ = Bun.which("aq", { PATH: process.env.PATH }); // this Mac's shared job queue; without it (everybody else) the studio keeps its own
let load = 0; const line: (() => void)[] = [];
async function own(weight: number, cmd: string[], cwd?: string, step?: (s: string) => void, now = "Working", stop?: AbortSignal) { // same rule as aq: four units of work at a time, in order
  if (load + weight > 4 || line.length) { step?.(BUSY); await new Promise<void>((go) => line.push(() => (load + weight <= 4 ? (load += weight, line.shift(), go(), line[0]?.()) : undefined))); } else load += weight;
  try { stop?.throwIfAborted(); step?.(now); return await sh(cmd, cwd, undefined, stop); } finally { load -= weight; line[0]?.(); }
}
const queued = (name: string, weight: number, cmd: string[], cwd?: string, step?: (s: string) => void, now = "Working", stop?: AbortSignal) => !AQ ? own(weight, cmd, cwd, step, now, stop) : sh(["aq", "run", "-p", "clip-finisher", "-n", name, "-w", String(weight), "--", ...cmd], cwd, step && ((s) => { if (s.includes("[aq] waiting")) step(BUSY); else if (s.includes("[aq] start")) step(now); }), stop);

const room = (gb: number, what: string) => { const s = statfsSync(tmpdir()), has = (s.bavail * s.bsize) / 1e9; if (has < gb) throw new Error(`${what} needs about ${gb} GB of free space for a moment, and this computer has ${(Math.floor(has * 10) / 10).toFixed(1)} GB. Free some space, then try again.`); };
const wideArg = (f: L.Format) => (f === "wide" ? ["--wide"] : []);
const paging = new Map<string, Promise<unknown>>(); // one build of a page at a time
const page = (id: string, style: string, format: L.Format): Promise<string[]> => {
  const key = `${id} ${style} ${format}`, p = (paging.get(key) ?? Promise.resolve()).catch(() => {}).then(() => build(id, style, format)); paging.set(key, p); return p;
};
const build = async (id: string, style: string, format: L.Format) => {
  const from = L.inputs(id, style, format), made = join(L.dir(id), L.cut(style, format), "plan.json"); L.write(made, L.planFor(id, style, format));
  const out = await sh([L.PY, "scripts/build.py", L.dir(id), made, style, ...wideArg(format)]);
  L.markBuilt(id, style, format, from);
  return out.split("\n").filter((l) => l.startsWith("  ")).map((l) => l.trim());
};
// Lighting the footage for a style: small and quick for looking at, full size for an export. The same one is never made twice at once.
const framing = new Map<string, Promise<unknown>>();
async function frame(id: string, style: string, format: L.Format, full: boolean, step?: (s: string) => void, stop?: AbortSignal) {
  const key = `${id} ${style} ${format}`;
  await framing.get(key)?.catch(() => {});
  if (L.framed(id, style, format) && !(full && L.draft(id, style, format))) return;
  const p = queued(`${id} ${style} ${full ? "framing" : "preview"}`, full ? 4 : 2, [L.PY, "scripts/plates.py", L.dir(id), style, ...wideArg(format), ...(full ? ["--parts", "3"] : ["--draft", "--parts", "4"])], undefined, step, full ? "Lighting the shot in full quality" : "Lighting the shot", stop).then(() => page(id, style, format));
  framing.set(key, p); try { await p; } finally { if (framing.get(key) === p) framing.delete(key); }
}
async function ensure(id: string, style: string, format: L.Format, step: (s: string) => void, full = false, stop?: AbortSignal) {
  if (!L.framed(id, style, format) || (full && L.draft(id, style, format))) { step(full ? "Lighting the shot in full quality" : "Lighting the shot"); await frame(id, style, format, full, step, stop); if (full) tell("clip", { id }); }
  if (L.current(id, style, format)) return [];
  step("Placing the words"); return page(id, style, format);
}
// A plan or word edit: rebuild the page now. If it does not build, put the old file back so the clip never breaks.
const editing = new Map<string, Promise<unknown>>();
async function edit(id: string, file: "plan.json" | "words.json" | "clip.json", next: unknown) {
  const turn = (editing.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const p = join(L.dir(id), file), bak = p + ".bak", had = existsSync(p);
    if (had) copyFileSync(p, bak);
    L.write(p, next);
    const c = L.clip(id); let report: string[] = [];
    if (L.framed(id, c.style, c.format) && !L.can(id, c.style, c.format)) {
      try { report = await page(id, c.style, c.format); }
      catch (e: any) { if (/IndexError/.test(e.message)) e = new Error(`The plan uses a word number that does not exist. Words run from 0 to ${L.words(id).length - 1}. Nothing was changed.`); if (had) renameSync(bak, p); await page(id, c.style, c.format).catch(() => {}); throw e; }
    }
    tell("clip", { id }); return report;
  });
  editing.set(id, turn); return turn;
}

// ---------------------------------------------------------------- what the person is looking at, so Claude can be told "make this bigger"
let view: Record<string, unknown> = {};
let fit: Record<string, unknown> = {};

// ---------------------------------------------------------------- api
const app = new Hono();
app.use("*", async (c, next) => {
  // Other websites must not be able to reach this through the browser.
  const o = c.req.header("origin");
  if (!HOSTS.has(c.req.header("host") ?? "")) return c.text("This only answers on this computer.", 403);
  if (o && !HOSTS.has(o.replace(/^http:\/\//, ""))) return c.text("Not allowed from another site.", 403);
  await next(); c.header("cache-control", "no-cache"); c.header("x-content-type-options", "nosniff");
});
app.onError((e, c) => c.json({ error: e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : e.message }, 400));
const body = async <T>(c: any, s: z.ZodType<T>): Promise<T> => s.parse(await c.req.json());

app.get("/api/health", (c) => c.json({ app: "clip-finisher", version: 1 }));
app.get("/api/setup", (c) => c.json({ styles: L.STYLES.map((s) => ({ ...s, locked: !!L.locked(s.id) })), pro: L.pro(), palettes: L.PALETTES, drawings: L.DRAWINGS, music: L.MUSIC, platforms: L.PLATFORMS, brands: L.brands() }));
app.get("/api/clips", (c) => c.json(L.ids().map(L.summary).sort((a, b) => b.created.localeCompare(a.created))));
// Stills of the clip as it is now, without exporting it, so Claude can look at its own work.
app.post("/api/clips/:id/see", async (c) => {
  const id = L.Id.parse(c.req.param("id")), { at } = await body(c, z.object({ at: z.array(z.number().min(0)).max(9).optional() })), k = L.clip(id); if (!L.built(id, k.style, k.format)) throw new Error("There is nothing to look at yet. Write the plan first.");
  const b = L.blocks(id, k.style, k.format), end = b.duration - .1, mids = (lane: string) => b.blocks.filter((x: any) => x.lane === lane).map((x: any) => (x.s + x.e) / 2);
  let t = at?.length ? at : [.1, ...(mids("visual").length ? mids("visual") : mids("big")), end]; if (t.length > 9) t = Array.from({ length: 9 }, (_, i) => t[Math.round(i * (t.length - 1) / 8)]);
  t = [...new Set(t.map((x) => +Math.min(x, end).toFixed(2)))].sort((a, z) => a - z);
  const out = join(tmpdir(), `cf-see-${Math.random().toString(36).slice(2)}`);
  try { await queued(`${id} stills`, 1, ["npx", "--yes", HF, "snapshot", ".", "--at", t.join(","), "--no-end", "-o", out], join(L.dir(id), L.cut(k.style, k.format)));
    return new Response(await Bun.file(join(out, "contact-sheet.jpg")).arrayBuffer(), { headers: { "content-type": "image/jpeg", "x-times": t.join(",") } }); } finally { L.wipe(out); }
});
app.get("/api/clips/:id", (c) => { const id = c.req.param("id"), k = L.clip(id); return c.json({ ...L.full(id), drawings: L.drawings(L.planFor(id, k.style, k.format)) }); });
app.post("/api/transcript", async (c) => { // a link has captions of its own; a file on this computer is listened to once
  const { url } = await body(c, z.object({ url: z.string() })); if (/^https?:\/\//.test(url)) return c.json(await transcript(url));
  const f = heard(url); if (existsSync(f)) return c.json(JSON.parse(readFileSync(f, "utf8")));
  return c.json({ job: job("listening", `listen ${basename(url)}`, async (step) => { step("Listening to the file"); await queued("listen to a long file", 2, [L.PY, "scripts/listen.py", url, f], undefined, step, "Listening to the file"); return { ready: true }; }) });
});
// A file chosen in the browser: kept in the studio's own folder, so clips can be cut and trimmed from it.
app.post("/api/uploads", async (c) => {
  const name = (c.req.query("name") ?? "video").toLowerCase(), end = /\.(mp4|mov|mkv|webm|m4v)$/.exec(name)?.[0], size = Number(c.req.header("content-length") ?? 0); if (!end) throw new Error("Use a video file: mp4, mov, mkv, webm or m4v.");
  mkdirSync(join(L.WORK, ".uploads"), { recursive: true }); const d = statfsSync(L.WORK); if (d.bavail * d.bsize - size < 2e9) throw new Error("There is not enough free space on this computer for that video.");
  const p = join(L.WORK, ".uploads", `${Date.now().toString(36)}-${name.slice(0, -end.length).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "video"}${end}`);
  const out = Bun.file(p).writer(); let got = 0; try { for await (const b of c.req.raw.body as any) { got += b.length; out.write(b); if (got % 8e6 < b.length) await out.flush(); } } finally { await out.end(); }
  if (size && got !== size) { unlinkSync(p); throw new Error("The upload was cut off. Try again."); }
  try { const sec = Number((await sh(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p])).trim()); if (!(sec > 0)) throw 0; return c.json({ path: p, seconds: sec }); } catch { unlinkSync(p); throw new Error("That file is not a video this computer can read."); }
});

// ---------------------------------------------------------------- pictures
app.get("/api/pictures", (c) => { const all = L.search(c.req.query("q") ?? "", c.req.query("group") || undefined), has = L.pictures(); return c.json({ pictures: all.map((p) => ({ ...p, locked: !L.open(p) })), total: has.length, pro: L.pro(), groups: [...new Set(has.map((p) => p.group))] }); });
app.post("/api/pictures/sheet", async (c) => {
  const { ids } = await body(c, z.object({ ids: z.array(L.Id).min(1).max(24) })), f = join(tmpdir(), `cf-sheet-${Math.random().toString(36).slice(2)}.jpg`);
  try { await sh([L.PY, "scripts/sheet.py", f, ...ids.filter((i) => L.thumb(i)).map((i) => `${i}=${L.thumb(i)}`)]); return new Response(await Bun.file(f).arrayBuffer(), { headers: { "content-type": "image/jpeg" } }); } finally { rmSync(f, { force: true }); }
});
// The person's own picture, a photo of someone included, turned into SVG and added to their library. The body is the picture, or JSON with a path.
app.post("/api/pictures", async (c) => {
  const json = c.req.header("content-type")?.startsWith("application/json"), Q = z.object({ name: z.string().trim().min(1).max(60), look: z.enum(["flat", "person"]).default("flat"), tags: z.string().max(300).default(""), path: z.string().optional() }), q = Q.parse(json ? await c.req.json() : c.req.query());
  const id = L.Id.parse(q.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50)), mine = L.pictures().filter((p) => p.tier === "mine");
  if (L.pictures().some((p) => p.id === id)) throw new Error(`There is already a picture called "${id}". Give this one another name.`);
  let src = q.path; if (json && (!src || !existsSync(src))) throw new Error(`I can't find the picture ${src ?? ""}`);
  if (!json) { const a = new Uint8Array(await c.req.arrayBuffer()); if (!a.length || a.length > 25e6) throw new Error("Use a picture under 25 MB."); src = join(tmpdir(), `cf-pic-${Math.random().toString(36).slice(2)}`); writeFileSync(src, a); }
  mkdirSync(L.MINE, { recursive: true });
  try { const info = JSON.parse((await sh([L.PY, "scripts/vectorize.py", src!, join(L.MINE, `${id}.svg`), "--look", q.look, "--name", q.name, "--thumb", join(L.MINE, `${id}.png`)])).split("\n").find((l) => l.startsWith("{"))!);
    const was = Bun.file(src!).size, p: L.Picture = { id, name: q.name, group: "mine", tags: [...new Set([...q.name.toLowerCase().split(/\s+/), ...q.tags.toLowerCase().split(/[\s,]+/)])].filter(Boolean), tier: "mine", w: info.width, h: info.height, kb: +(info.bytes / 1024).toFixed(1) };
    L.write(join(L.MINE, "items.json"), [p, ...mine]); tell("pictures"); return c.json({ ...p, was_kb: Math.round(was / 1024) }); }
  finally { if (!json) rmSync(src!, { force: true }); }
});
app.delete("/api/pictures/:id", (c) => { const id = L.Id.parse(c.req.param("id")), all = L.pictures().filter((p) => p.tier === "mine"); if (!all.some((p) => p.id === id)) throw new Error("Only your own pictures can be removed.");
  const by = L.ids().filter((k) => L.used(L.plan(k)).includes(id)); if (by.length) throw new Error(`This picture is used in "${L.clip(by[0]).title}". Take it out there first.`);
  L.write(join(L.MINE, "items.json"), all.filter((p) => p.id !== id)); for (const e of ["svg", "png"]) rmSync(join(L.MINE, `${id}.${e}`), { force: true }); tell("pictures"); return c.json({}); });
app.get("/thumb/:id", (c) => { const t = L.thumb(L.Id.parse(c.req.param("id"))); return t ? new Response(Bun.file(t)) : c.text("Not found", 404); });
app.get("/api/jobs", (c) => c.json([...jobs.values()].reverse()));
app.get("/api/jobs/:id", (c) => { const j = jobs.get(c.req.param("id")); return j ? c.json(j) : c.json({ error: "No such job" }, 404); });
app.get("/api/view", (c) => c.json({ ...view, fit }));
app.post("/api/view", async (c) => { view = await body(c, z.record(z.string(), z.any())); return c.json({}); });
app.post("/api/fit", async (c) => { fit = await body(c, z.record(z.string(), z.any())); return c.json({}); });

const New = z.object({ source: z.string().min(1), start: z.number().min(0), end: z.number(), title: z.string().min(1).max(120), id: L.Id.optional(), speaker: z.string().max(80).optional(),
  show: z.string().max(80).optional(), style: L.StyleId.optional(), format: L.Format.default("tall"), brand: L.Id.optional() })
  .refine((v) => v.end - v.start >= 3 && v.end - v.start <= 180, "a clip is 3 to 180 seconds long");
app.post("/api/clips", async (c) => {
  const asked = await body(c, New), b = { ...asked, style: asked.style ?? L.usual(asked.end - asked.start) }, shut = L.locked(b.style); if (shut) throw new Error(shut); if (/^(www\.|m\.)?[a-z0-9-]+\.[a-z]{2,}\//i.test(b.source)) b.source = `https://${b.source}`; // a link copied without https
  const isUrl = /^https?:\/\//.test(b.source);
  if (isUrl && !/^https:\/\//.test(b.source)) throw new Error("Use an https link.");
  if (!isUrl && !existsSync(b.source)) throw new Error(`I can't find the file ${b.source}`);
  let id = b.id ?? (b.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "clip");
  if (existsSync(L.dir(id))) { if (b.id) throw new Error(`There is already a clip called "${id}".`); let n = 2; while (existsSync(L.dir(`${id}-${n}`))) n++; id = `${id}-${n}`; }
  mkdirSync(L.dir(id), { recursive: true });
  L.saveClip({ id, title: b.title, speaker: b.speaker, show: b.show, source: b.source, start: b.start, style: b.style, format: b.format, brand: b.brand, created: new Date().toISOString() });
  L.write(join(L.dir(id), "plan.json"), { title: b.title });
  // The video's own cover, so the clip has a face while it is being fetched. A file on this computer gives a real frame (see poster).
  const yt = isUrl && /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/)([\w-]{11})/.exec(b.source)?.[1];
  const cover = (size: string) => fetch(`https://i.ytimg.com/vi/${yt}/${size}.jpg`, { signal: AbortSignal.timeout(6000) }); // these two are widescreen, without black bars
  if (yt) void cover("maxresdefault").then((r) => (r.ok ? r : cover("mqdefault"))).then(async (r) => { if (r.ok && existsSync(L.dir(id))) { writeFileSync(join(L.dir(id), "cover.jpg"), new Uint8Array(await r.arrayBuffer())); tell("clips"); } }).catch(() => {});
  tell("clips"); return c.json({ id, job: job(id, "new clip", async (step) => {
    let src = b.source, from = b.start, to = b.end;
    if (isUrl) {
      step("Getting that part of the video");
      const lo = Math.max(0, b.start - 2), raw = join(L.dir(id), "raw");
      await sh([YTDLP, "--no-playlist", "-q", "--no-warnings", "-f", "bv*[height<=1440]+ba/b", "--download-sections", `*${lo}-${b.end + 2}`, "--force-keyframes-at-cuts", "--merge-output-format", "mkv", "-o", raw + ".%(ext)s", "--", b.source]).catch((e) => { throw new Error(`The video could not be fetched. ${e.message.split("\n").filter((l: string) => l.trim()).pop()!.replace(/^ERROR: (\[[^\]]+\] )?([\w-]+: )?/, "")}`); });
      step("Getting it ready"); src = join(L.dir(id), "source.mov");
      await queued(`${id} convert`, 2, ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", raw + ".mkv", "-c:v", "libx264", "-crf", "14", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-af", "aresample=async=1:first_pts=0", "-c:a", "pcm_s16le", src]);
      unlinkSync(raw + ".mkv"); from = b.start - lo; to = b.end - lo;
    }
    const has = JSON.parse(await sh(["ffprobe", "-v", "quiet", "-print_format", "json", "-show_entries", "stream=codec_type:format=duration", src]).catch(() => "{}")), kinds = (has.streams ?? []).map((x: any) => x.codec_type), long = Number(has.format?.duration) || 0;
    if (!kinds.includes("video")) throw new Error("That file is not a video this computer can read.");
    if (!kinds.includes("audio")) throw new Error("This video has no sound, and the words come from what is said. Choose the version with sound.");
    if (long && from >= long - 3) throw new Error(`That part starts after the video ends. It is ${Math.floor(long)} seconds long.`);
    step("Finding the pauses");
    const cuts = L.cameraCuts(await sh(["ffmpeg", "-nostdin", "-hide_banner", "-ss", String(from), "-t", String(to - from), "-i", src, "-an", "-vf", "scale=320:-2,select='gt(scene,0.18)',metadata=print:file=-", "-f", "null", "-"]), from, to).map((t) => +(t - from + b.start).toFixed(1));
    if (cuts.length) L.saveClip({ ...L.clip(id), cuts });
    const log = await sh(["ffmpeg", "-nostdin", "-hide_banner", "-ss", String(from), "-t", String(to - from), "-i", src, "-af", "silencedetect=noise=-32dB:d=0.35", "-vn", "-f", "null", "-"]);
    const keep = L.keepParts(log, from, to); if (!keep.length) throw new Error("There is no speech in that part of the video.");
    step("Timing the words and finding the speaker");
    await queued(`${id} prep`, 2, [L.PY, "scripts/prep.py", src, L.dir(id), "--keep", ...keep.map(([a, z]) => `${a}-${z}`)]);
    if (!L.words(id).length) throw new Error("No words could be made out in that part of the video.");
    L.write(join(L.dir(id), "plan.json"), autoplan(b.title, L.words(id), L.pictures().filter(L.open)));
    const followed = L.people(id); if (followed) { const { cuts: _, ...k } = L.clip(id); L.saveClip(k); } // the speaker is followed from camera to camera, so nothing to warn about
    const note = followed ? "" : L.cutsNote(cuts), narrow = b.format === "wide" && L.prep(id)?.tall_only; if (narrow) { b.format = "tall"; L.saveClip({ ...L.clip(id), format: "tall" }); }
    const over = L.long(id, b.style); if (over) { b.style = L.usual(L.SHORT + 1); L.saveClip({ ...L.clip(id), style: b.style }); } // too long to cut the speaker out: words only
    const show = !L.can(id, b.style, b.format); if (show) await ensure(id, b.style, b.format, step).catch((e) => { throw new Error([e.message, note].filter(Boolean).join(" ")); });
    const whole = b.end - b.start, kept = L.prep(id)?.duration ?? whole;
    return { id, seconds: +kept.toFixed(1), ...(whole - kept > 1 && { shorter: `${(whole - kept).toFixed(1)} of the ${whole.toFixed(1)} seconds were pauses and silence, and were taken out.` }), ...(over && { style: `Made in ${L.STYLES.find((s) => s.id === b.style)!.name}. ${over}` }), ...(note && { camera_changes: note }), ...(followed && { people: "More than one person or camera: the picture follows whoever is talking. Look with see_clip; get_clip lists who is shown when, and set_speaker corrects it." }), ...(narrow && { format: "Made in 9:16: only that shape can keep to one person at a time in this footage." }), words: L.words(id).length, next: `${show ? "A first version made without AI is on screen." : "This style needs a plan of its own."} Read get_clip and how_to_plan, then write a better plan with set_plan.` };
  }) });
});
// To the Trash, so it can be put back. Finished videos in out/ stay.
async function trash(files: string[]) {
  await sh(["/usr/bin/trash", ...files]); return "The Trash on this Mac";
}
app.delete("/api/clips/:id", async (c) => {
  const id = c.req.param("id"); L.clip(id); if (active((j) => j.clip === id)) throw new Error("This clip is still being worked on. Try again when it is done.");
  const src = L.clip(id).source ?? "", mine = src.startsWith(join(L.WORK, ".uploads") + "/") && existsSync(src) && !L.ids().some((x) => x !== id && L.clip(x).source === src);
  const where = await trash([L.dir(id), ...(mine ? [src] : [])]); for (const [k, j] of jobs) if (j.clip === id) jobs.delete(k); tell("clips"); return c.json({ removed: id, where: `${where}. Finished videos were kept.` });
});
app.post("/api/clips/:id/trim", async (c) => { // start and end on exact words
  const id = c.req.param("id"), b = await body(c, z.object({ first: z.number().int().min(0), last: z.number().int().min(0) })), w = L.words(id), p = L.prep(id);
  if (!p?.keep || !w[b.first] || !w[b.last] || b.last <= b.first) throw new Error("Give the first and last word numbers to keep.");
  if (!existsSync(p.source)) throw new Error("The original footage is no longer on this computer, so this clip can't be trimmed. Make it again with new_clip.");
  const from = b.first ? Math.max((w[b.first - 1].s + w[b.first].s) / 2, w[b.first].s - .06) : 0, next = w[b.last + 1], to = next ? Math.max(w[b.last].e, next.s - .05) : p.duration, keep = L.trimParts(p.keep, from, to);
  if (to - from < 3) throw new Error("That would leave less than three seconds.");
  return c.json({ job: job(id, "trim", async (step) => {
    await Promise.allSettled([...framing].filter(([k]) => k.startsWith(id + " ")).map(([, p]) => p));
    step("Trimming and timing the words"); await queued(`${id} trim`, 2, [L.PY, "scripts/prep.py", p.source, L.dir(id), "--keep", ...keep.map(([a, z]) => `${a}-${z}`)]);
    // the word numbers have moved and every framed version is the old length
    copyFileSync(join(L.dir(id), "plan.json"), join(L.dir(id), "plan.before-trim.json")); L.write(join(L.dir(id), "plan.json"), autoplan(L.clip(id).title, L.words(id), L.pictures().filter(L.open)));
    for (const s of L.STYLES) for (const f of ["tall", "wide"] as L.Format[]) rmSync(join(L.dir(id), L.cut(s.id, f)), { recursive: true, force: true });
    const k = L.clip(id); if (!L.can(id, k.style, k.format)) await ensure(id, k.style, k.format, step);
    return { id, words: L.words(id).length, next: "The plan was started again and the word numbers may have changed: read get_clip again, then write the plan again." };
  }) });
});
// Who is shown in each part. The words and the plan stay; every framed version is made again.
app.put("/api/clips/:id/people", async (c) => {
  const id = c.req.param("id"), b = await body(c, z.object({ picks: z.array(z.object({ part: z.number().int().min(0), person: z.number().int().min(0), from: z.number().min(0).optional(), to: z.number().min(0).optional() })).min(1).max(60) })), now = L.people(id);
  if (!now) throw new Error("This clip shows one person in one shot, so there is nobody else to show.");
  for (const p of b.picks) if (!now[p.part]?.people[p.person]) throw new Error(`Part ${p.part} has no person ${p.person}.`);
  if (new Set(b.picks.map((p) => p.part)).size < b.picks.length) throw new Error("Give one change per part at a time.");
  return c.json({ job: job(id, "people", async (step) => {
    await Promise.allSettled([...framing].filter(([k]) => k.startsWith(id + " ")).map(([, p]) => p));
    step("Moving to the other person"); await queued(`${id} people`, 2, [L.PY, "scripts/people.py", L.dir(id), "--pick", ...b.picks.map((p) => `${p.part}:${p.person}${p.from === undefined && p.to === undefined ? "" : `@${p.from ?? now[p.part].s}-${p.to ?? now[p.part].e}`}`)]);
    for (const s of L.STYLES) for (const f of ["tall", "wide"] as L.Format[]) rmSync(join(L.dir(id), L.cut(s.id, f)), { recursive: true, force: true });
    if (L.prep(id)?.tall_only) L.saveClip({ ...L.clip(id), format: "tall" });
    const k = L.clip(id); if (!L.can(id, k.style, k.format)) await ensure(id, k.style, k.format, step);
    return { id, people: L.people(id) };
  }) });
});
app.get("/api/clips/:id/people/:part/:person", async (c) => { // a small picture of one person in one part
  const id = c.req.param("id"), d = L.read<any>(join(L.dir(id), "people.json"), null), p = d?.parts[Number(c.req.param("part"))], q = p?.people[Number(c.req.param("person"))], src = join(L.dir(id), "wide.mp4");
  if (!q || !existsSync(src)) return c.body(null, 404);
  const n = Math.round(Math.min(q.size * 2.2, d.height)), at = (v: number, m: number) => Math.round(Math.max(0, Math.min(m - n, v - n / 2)));
  const jpg = Bun.spawn(["ffmpeg", "-nostdin", "-v", "error", "-ss", String((p.s + p.e) / 60), "-i", src, "-frames:v", "1", "-vf", `crop=${n}:${n}:${at(q.x, d.width)}:${at(q.y, d.height)},scale=128:128`, "-q:v", "4", "-f", "mjpeg", "-"], { stdout: "pipe" });
  return new Response(await new Response(jpg.stdout).arrayBuffer(), { headers: { "content-type": "image/jpeg", "cache-control": "max-age=600" } });
});
const Look = z.object({ style: L.StyleId, format: L.Format }), wanted = new Map<string, string>(), making = new Map<string, AbortController>(); // the last look asked for wins, and work on the one before it stops
app.post("/api/clips/:id/look", async (c) => { // show this clip in another style or shape
  const id = c.req.param("id"), b = await body(c, Look), no = L.can(id, b.style, b.format); if (no) throw new Error(no);
  const key = `${b.style} ${b.format}`, mine = () => wanted.get(id) === key; if (wanted.get(id) !== key) making.get(id)?.abort(); wanted.set(id, key);
  if (L.built(id, b.style, b.format)) { if (!L.current(id, b.style, b.format)) await page(id, b.style, b.format as L.Format); if (mine()) L.saveClip({ ...L.clip(id), ...b }); tell("clip", { id }); return c.json({ ready: true }); }
  return c.json({ job: job(id, `look ${key}`, async (step) => {
    if (!mine()) return { skipped: "Another style was chosen since." };
    const c = new AbortController(); making.set(id, c); let report: string[];
    try { report = await ensure(id, b.style, b.format as L.Format, step, false, c.signal); } catch (e) { if (c.signal.aborted) return { skipped: "Another style was chosen since." }; throw e; } finally { if (making.get(id) === c) making.delete(id); }
    if (mine()) L.saveClip({ ...L.clip(id), ...b }); return { report };
  }) });
});
app.put("/api/clips/:id/plan", async (c) => { const b = await body(c, z.record(z.string(), z.any())); L.mayUse(b); const was = L.plan(c.req.param("id")), keep = Object.fromEntries(was.auto ? [] : ["beats", "marker", "duet"].filter((k) => was[k] && !(k in b)).map((k) => [k, was[k]])); // a plan for one style leaves the others alone
  return c.json({ report: await edit(c.req.param("id"), "plan.json", { ...keep, ...b, title: b.title ?? L.clip(c.req.param("id")).title }) }); });
app.patch("/api/clips/:id/words", async (c) => {
  const id = c.req.param("id"), b = await body(c, z.object({ changes: z.array(z.object({ i: z.number().int().min(0), w: z.string().trim().max(60) })).min(1) })), w = L.words(id);
  for (const x of b.changes) { if (!w[x.i]) throw new Error(`There is no word ${x.i}.`); w[x.i] = { ...w[x.i], w: x.w }; }
  return c.json({ report: await edit(id, "words.json", w) });
});
const Edit = z.object({ title: z.string().min(1).max(120), speaker: z.string().max(80), show: z.string().max(80), brand: z.union([L.Id, z.literal("")]), brand_colors: z.boolean(), brand_logo: z.boolean(), palette: L.PaletteId, drawing: L.DrawingId, music: L.MusicId }).partial();
app.patch("/api/clips/:id", async (c) => { const id = c.req.param("id"); return c.json({ report: await edit(id, "clip.json", { ...L.clip(id), ...(await body(c, Edit)) }) }); });
// Where the logo sits. "best" follows the recommendation, also after later changes; anything else stays where it was put.
app.put("/api/clips/:id/logo", async (c) => {
  const id = c.req.param("id"), b = await body(c, z.object({ spot: z.string().optional(), x: z.number().optional(), y: z.number().optional() })), k = L.clip(id), l = L.blocks(id, k.style, k.format)?.logo;
  if (!l) throw new Error("This clip shows no logo yet. Turn it on first.");
  const [W, H] = k.format === "wide" ? [1920, 1080] : [1080, 1920], at = { ...k.logo_at };
  if (b.spot === "best") delete at[k.format];
  else if (b.spot) { const q = l.spots.find((s: any) => s.name === b.spot); if (!q) throw new Error(`"${b.spot}" is not free in this clip. Free: ${l.spots.filter((s: any) => s.clear).map((s: any) => s.name).join(", ") || "none"}.`); at[k.format] = [q.x, q.y]; }
  else if (b.x !== undefined && b.y !== undefined) { const fit = (v: number, m: number) => Math.round(Math.max(0, Math.min(m - l.size, v))); at[k.format] = [fit(b.x, W), fit(b.y, H)]; }
  else throw new Error("Give a spot, or x and y.");
  await edit(id, "clip.json", { ...k, logo_at: at }); return c.json(L.logo(id));
});
app.post("/api/clips/:id/export", async (c) => {
  const id = c.req.param("id"), k = L.clip(id), b = await body(c, Look.partial()), style = b.style ?? k.style, format = (b.format ?? k.format) as L.Format, no = L.can(id, style, format); if (no) throw new Error(no);
  room(1.5, "Making a video"); return c.json({ job: job(id, `export ${style} ${format}`, async (step) => {
    await ensure(id, style, format, step, true); mkdirSync(L.OUT, { recursive: true });
    const name = L.outName(id, style, format), out = join(L.OUT, name), tmp = join(L.dir(id), `new-${name}`);
    const made = L.pageStamp(id, style, format); step("Making the video");
    const tempdir = mkdtempSync(join(tmpdir(), "cf-")); // the renderer leaves up to 1 GB of frames per video in the temp folder, so each export gets its own and clears it
    try { await queued(`${id} ${style} render`, 4, ["env", `TMPDIR=${tempdir}`, "npx", "--yes", HF, "render", ".", "-q", "delivery", "-o", tmp], join(L.dir(id), L.cut(style, format)), step, "Making the video"); }
    finally { L.wipe(tempdir); }
    step("Checking the sound"); const sound = (await queued(`${id} sound check`, 2, [L.PY, "scripts/check_audio.py", L.dir(id), tmp])).split("\n").find((l) => l.includes("words, differences")) ?? "";
    renameSync(tmp, out); L.markExported(id, style, format, made);
    return { file: out, sound: sound.replace(/^.*?: /, "") };
  }) });
});
app.get("/api/clips/:id/poster", async (c) => {
  const id = c.req.param("id"), v = L.versions(id), k = L.clip(id), r = v.find((x) => x.render && x.style === k.style && x.format === k.format)?.render ?? v.find((x) => x.render)?.render;
  const b = v.find((x) => x.built); let src = r?.file ?? (b ? join(L.dir(id), L.cut(b.style, b.format), "assets/plate.mp4") : join(L.dir(id), "cut.mp4")), at = .6;
  if (!b && !r) { const cover = join(L.dir(id), "cover.jpg"), file = k.source && !/^https?:/.test(k.source) && existsSync(k.source); // not framed yet: the original video
    if (file) { src = k.source!; at = (k.start ?? 0) + .6; } else if (existsSync(cover)) return new Response(Bun.file(cover)); }
  if (!existsSync(src)) return c.body(null, 404);
  const p = join(L.dir(id), "poster.jpg"), new_ = !existsSync(p) || Bun.file(p).lastModified < Bun.file(src).lastModified;
  if (new_) await sh(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", String(at), "-i", src, "-frames:v", "1", "-vf", "scale=-2:960", "-q:v", "4", p]);
  return new Response(Bun.file(p));
});
const BrandIn = z.object({ name: z.string().min(1).max(60), handle: z.string().max(60).optional(), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "use a colour like #8FCBF8") });
app.put("/api/brands/:id", async (c) => { const id = L.Id.parse(c.req.param("id")), old = L.brands().find((b) => b.id === id); L.saveBrand({ ...old, ...(await body(c, BrandIn)), id }); tell("setup"); return c.json(L.brands()); });
app.post("/api/brands/:id/logo", async (c) => {
  const id = L.Id.parse(c.req.param("id")), b = L.brands().find((x) => x.id === id); if (!b) throw new Error("Save the brand first.");
  const a = new Uint8Array(await c.req.arrayBuffer()); if (a.length > 4e6) throw new Error("Use a logo under 4 MB.");
  if (!(a[0] === 0x89 && a[1] === 0x50 && a[2] === 0x4e && a[3] === 0x47)) throw new Error("Use a PNG logo.");
  writeFileSync(join(L.BRANDS, id, "logo.png"), a); L.saveBrand({ ...b, logo: "logo.png" }); tell("setup"); return c.json(L.brands());
});
app.get("/api/events", (c) => {
  let f: (s: string) => void, t: Timer;
  return new Response(new ReadableStream({
    start(q) { const e = new TextEncoder(); f = (s) => { try { q.enqueue(e.encode(s)); } catch { listeners.delete(f); } }; listeners.add(f); f(": hello\n\n"); t = setInterval(() => f(": still here\n\n"), 15000); },
    cancel() { listeners.delete(f); clearInterval(t); },
  }), { headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } });
});

// ---------------------------------------------------------------- files, with byte ranges so video can seek
async function send(c: any, root: string, rel: string) {
  const p = normalize(join(root, decodeURIComponent(rel))); if (!p.startsWith(root + "/") || !existsSync(p)) return c.text("Not found", 404);
  const file = Bun.file(p), r = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? ""), h: Record<string, string> = { "accept-ranges": "bytes", "content-type": file.type, "cache-control": "no-cache", etag: `"${file.lastModified}-${file.size}"` };
  if (c.req.query("save") !== undefined) h["content-disposition"] = `attachment; filename="${basename(p)}"`;
  if (!r || (!r[1] && !r[2])) return new Response(file, { headers: h });
  const a = r[1] ? +r[1] : Math.max(0, file.size - +r[2]), z = r[1] && r[2] ? Math.min(+r[2], file.size - 1) : file.size - 1;
  if (a > z) return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
  // Bun sends a sliced file up to its end whatever the slice says, so a range that stops earlier is read first.
  const part = z === file.size - 1 ? file.slice(a) : await file.slice(a, z + 1).arrayBuffer();
  return new Response(part, { status: 206, headers: { ...h, "content-range": `bytes ${a}-${z}/${file.size}`, "content-length": String(z - a + 1) } });
}
app.get("/out/*", (c) => send(c, L.OUT, c.req.path.slice(5)));
app.get("/brand/*", (c) => send(c, L.BRANDS, c.req.path.slice(7)));
app.get("/page/:id/:cut/*", (c) => { const { id, cut } = c.req.param(); if (!/^[a-z]+(-wide)?$/.test(cut)) return c.text("Not found", 404); return send(c, join(L.dir(id), cut), c.req.path.split("/").slice(4).join("/")); });
app.get("*", (c) => { const p = c.req.path === "/" || !c.req.path.includes(".") ? "/index.html" : c.req.path; return existsSync(DIST) ? send(c, DIST, p.slice(1)) : c.text("Run `bun run build` in studio first.", 503); });

if (import.meta.main) {
  // An export that was cut off (a restart, a crash) leaves up to 1 GB of frames behind.
  for (const d of readdirSync(tmpdir())) if (/^cf-[A-Za-z0-9]{6}$/.test(d)) { const p = join(tmpdir(), d); try { if (Date.now() - statSync(p).mtimeMs > 3 * 3600e3) L.wipe(p); } catch {} }
  Bun.serve({ port: PORT, hostname: "127.0.0.1", fetch: app.fetch, idleTimeout: 120, maxRequestBodySize: 20e9 }); console.error(`Clip Finisher studio: http://localhost:${PORT}`); }
export { app }; // not a default export: Bun would also serve that, on port 3000, to the whole network
