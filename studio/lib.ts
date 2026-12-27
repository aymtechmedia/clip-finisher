// Everything about a clip on disk. The server and the tests use this; nothing here knows about HTTP or MCP.
import { complete } from "./auto";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, statSync, renameSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { homedir } from "node:os";
import { z } from "zod";
import { appsFor, judge } from "./src/logo";

export const ROOT = resolve(import.meta.dir, "..");
export const WORK = process.env.CLIP_WORK || join(ROOT, "work"), OUT = process.env.CLIP_OUT || join(ROOT, "out"), BRANDS = join(ROOT, "brands");
export const PY = process.env.CLIP_PY || [join(ROOT, ".venv/bin/python"), join(homedir(), ".pyenv/versions/clip-extractor-env/bin/python")].find((p) => existsSync(p)) || join(ROOT, ".venv/bin/python"); // setup.sh makes .venv

export const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "use small letters, numbers and dashes");
export type Style = { id: string; name: string; feel: string; about: string; good: string; needs: "beats" | "marker" | "duet" | "none"; wide: boolean; cutout?: boolean; words?: boolean }; // cutout: the speaker is cut out of the video, which is the paid part
export const STYLES: Style[] = JSON.parse(readFileSync(join(import.meta.dir, "data/styles.json"), "utf8"));
export const PLATFORMS = JSON.parse(readFileSync(join(import.meta.dir, "data/platforms.json"), "utf8")).platforms as { id: string; name: string; format: Format }[];
export const PALETTES = JSON.parse(readFileSync(join(import.meta.dir, "data/palettes.json"), "utf8")) as { palettes: { id: string; name: string; ink: string; colors: string[] }[]; styles: Record<string, string> };
export const PaletteId = z.enum(["", "brand", ...PALETTES.palettes.map((p) => p.id)] as [string, ...string[]]);
// Quiet music beds, if there are any: library/music/<id>.m4a, listed in items.json there. None come with the public code.
const BEDS = join(ROOT, "library/music");
export const MUSIC = (existsSync(join(BEDS, "items.json")) ? JSON.parse(readFileSync(join(BEDS, "items.json"), "utf8")) as { id: string; name: string; about: string; seconds: number }[] : []).filter((m) => existsSync(join(BEDS, `${m.id}.m4a`)));
export const MusicId = z.enum(["", ...MUSIC.map((m) => m.id)] as [string, ...string[]]);
export const DrawingId = z.enum(["", "ink", "cutout", "engraving"]);
export const StyleId = z.enum(STYLES.map((s) => s.id) as [string, ...string[]]);
export const Format = z.enum(["tall", "wide"]);
export type Format = z.infer<typeof Format>;

export type Clip = { id: string; title: string; speaker?: string; show?: string; source?: string; start?: number; cuts?: number[]; style: string; format: Format; brand?: string;
  palette?: string; drawing?: string; music?: string; brand_colors?: boolean; brand_logo?: boolean; logo_at?: { tall?: [number, number]; wide?: [number, number] }; created: string };
export type Word = { w: string; s: number; e: number };

export const read = <T>(p: string, or: T): T => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : or);
export function write(p: string, v: unknown) { writeFileSync(p + ".tmp", JSON.stringify(v, null, 1) + "\n"); renameSync(p + ".tmp", p); }

export const dir = (id: string) => join(WORK, Id.parse(id));
export const cut = (style: string, format: Format) => (format === "wide" ? `${style}-wide` : style);
export function clip(id: string): Clip {
  const p = join(dir(id), "clip.json");
  if (!existsSync(p)) throw new Error(`There is no clip called "${id}".`);
  return JSON.parse(readFileSync(p, "utf8"));
}
export const saveClip = (c: Clip) => write(join(dir(c.id), "clip.json"), c);
export const words = (id: string) => read<Word[]>(join(dir(id), "words.json"), []);
export const plan = (id: string) => read<Record<string, any>>(join(dir(id), "plan.json"), {});
export const prep = (id: string) => read<{ duration: number; joins: number[]; source: string; keep: [number, number][]; follow?: boolean; tall_only?: boolean } | null>(join(dir(id), "prep.json"), null);
// Who is in the picture, part by part, and who is shown. Null when the clip is one person in one shot.
export type Part = { part: number; s: number; e: number; shows: number | null; sure: boolean; both: boolean; people: string[] };
export function people(id: string): Part[] | null {
  if (!prep(id)?.follow) return null;
  const d = read<{ width: number; parts: { s: number; e: number; pick: number; sure: boolean; both?: boolean; people: { x: number }[] }[] }>(join(dir(id), "people.json"), { width: 0, parts: [] });
  return d.parts.map((p, i) => ({ part: i, s: +(p.s / 30).toFixed(1), e: +(p.e / 30).toFixed(1), shows: p.people.length ? p.pick : null, sure: p.sure, both: !!p.both,
    people: p.people.map((_, k) => (p.people.length === 1 ? "only person" : p.people.length === 2 ? ["left", "right"][k] : `number ${k + 1} from the left`)) }));
}
export const blocks = (id: string, style: string, format: Format) => read<any>(join(dir(id), cut(style, format), "blocks.json"), null);
export const ids = () => (existsSync(WORK) ? readdirSync(WORK).filter((d) => existsSync(join(WORK, d, "clip.json"))) : []);

// Where the camera changes inside the part that was kept, in seconds of the original video, from ffmpeg's list of sudden changes.
export const cameraCuts = (log: string, from: number, to: number) => [...log.matchAll(/pts_time:([\d.]+)/g)].map((m) => +(from + Number(m[1])).toFixed(1)).filter((t) => t > from + .4 && t < to - .4);
export const cutsNote = (cuts?: number[]) => (cuts?.length ? `The camera changes at ${cuts.slice(0, 6).map((t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`).join(", ")} in the original video. A clip looks best inside one shot of one person: choose a part between those times, or check those moments closely.` : "");

// Delete one of our own temp folders (cf-…). Bun's rmSync silently leaves everything behind on external exFAT drives, where macOS adds "._" files; rm does not.
export const wipe = (d: string) => { if (/^cf-[\w-]+$/.test(basename(d)) && existsSync(d)) Bun.spawnSync(["/bin/rm", "-rf", "--", d]); };

// ---------------------------------------------------------------- pictures: the library, and the person's own
export type Picture = { id: string; name: string; group: string; tags: string[]; tier: "free" | "pro" | "mine"; w?: number; h?: number; kb?: number };
export const LIB = join(ROOT, "library"), MINE = process.env.CLIP_PICTURES || join(ROOT, "pictures");
// Every style is open on every Mac for now. CLIP_PLAN=free shows what somebody without Pro gets. A label, not a lock: there is no sign-in or payment yet.
export const pro = () => process.env.CLIP_PLAN !== "free";
export const pictures = (): Picture[] => [...read<Picture[]>(join(MINE, "items.json"), []), ...read<Picture[]>(join(LIB, "items.json"), [])];
export const open = (p: Picture) => p.tier !== "pro" || pro();
export const pictureFile = (id: string) => [join(MINE, `${id}.svg`), join(LIB, "pictures", `${id}.svg`)].find((f) => existsSync(f)) ?? join(LIB, "items.json");
// Drawing styles beside the plain stickers. One is offered for a clip only when every picture in it has been drawn that way, so two styles never mix.
export const DRAWINGS = [{ id: "ink", name: "Brush and ink" }, { id: "cutout", name: "Cut paper" }, { id: "engraving", name: "Engraving" }];
const drawn = (look: string, id: string) => join(LIB, "looks", look, `${id}.svg`);
export const drawings = (plan: any) => { const ids = used(plan).filter((i) => !existsSync(join(MINE, `${i}.svg`))); return ids.length ? DRAWINGS.filter((d) => ids.every((i) => existsSync(drawn(d.id, i)))).map((d) => d.id) : []; };
export const thumb = (id: string) => [join(MINE, `${id}.png`), join(LIB, "thumbs", `${id}.png`)].find((f) => existsSync(f)) ?? null;
// Every picture a plan asks for, wherever it is used.
export const used = (p: Record<string, any>): string[] => { const out = new Set<string>(); for (const c of Array.isArray(p.cards) ? p.cards : []) for (const v of [c?.picture, c?.icon, ...(c?.icons ?? []), ...(c?.items ?? []).map((i: any) => i?.icon), ...(c?.branches ?? []).flatMap((b: any) => b?.icons ?? [])]) if (typeof v === "string") out.add(v); return [...out]; };
export function mayUse(p: Record<string, any>) {
  const all = new Map(pictures().map((x) => [x.id, x]));
  for (const id of used(p)) { const x = all.get(id); if (!x) throw new Error(`There is no picture called "${id}". Use search_pictures to find one that is there.`); if (!open(x)) throw new Error(`"${x.name}" is a Pro picture. Choose a free one.`); }
}
const stem = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(ies)$/, "y").replace(/(ing|es|s|ed)$/, "");
export function search(query: string, group?: string): Picture[] {
  const ask = query.split(/[\s,]+/).map(stem).filter((x) => x.length > 1);
  return pictures().filter((p) => !group || p.group === group).map((p) => { const name = p.name.split(" ").map(stem), tags = p.tags.map(stem);
    return { p, n: ask.reduce((n, a) => n + (name.includes(a) ? 5 : tags.includes(a) ? 3 : [...name, ...tags].some((t) => a.length > 4 && t.length > 4 && (t.startsWith(a) || a.startsWith(t))) ? 1 : 0), 0) }; })
    .filter((x) => !ask.length || x.n > 0).sort((a, b) => b.n - a.n || Number(open(b.p)) - Number(open(a.p))).map((x) => x.p);
}

// The plan as this style uses it: what the clip has, with anything the style still needs written by the studio.
export const planFor = (id: string, style: string, format: Format) => complete(plan(id), style, STYLES.find((s) => s.id === style)?.needs ?? "none", format === "wide", words(id), pictures().filter(open));
export const locked = (style: string) => { const s = STYLES.find((x) => x.id === style); return s?.cutout && !pro() ? `${s.name} cuts the speaker out of the video, which is part of Pro. The subtitle styles and Paper are free.` : null; };
// Cutting out the speaker is for shorts: a minute, and a second for rounding.
export const SHORT = 61;
export const usual = (seconds = 0) => (pro() && seconds <= SHORT ? "marquee" : "punch");
export function long(id: string, style: string) { const n = prep(id)?.duration ?? 0, s = STYLES.find((x) => x.id === style);
  return s?.cutout && n > SHORT ? `${s.name} cuts the speaker out of the video, which is for shorts of up to one minute. This clip is ${Math.round(n)} seconds. Make it shorter (trim_clip), or use a subtitle style.` : null; }
export function can(id: string, style: string, format: Format): string | null {
  const s = STYLES.find((x) => x.id === style); if (!s) return `There is no style called "${style}".`;
  const no = locked(style) ?? long(id, style); if (no) return no;
  if (format === "wide" && !s.wide) return `${s.name} is 9:16 only for now.`;
  if (!words(id).length) return "This clip has no words yet.";
  if (format === "wide" && prep(id)?.tall_only) return "This footage has more than one person or camera. Only 9:16 can keep to one person at a time.";
  return null;
}
export const framed = (id: string, style: string, format: Format) => existsSync(join(dir(id), cut(style, format), "assets/plate.mp4"));
export const draft = (id: string, style: string, format: Format) => existsSync(join(dir(id), cut(style, format), "draft")); // prepared small, for looking at only
// Everything a page is made from. While this has not changed, the page does not need building again.
export function inputs(id: string, style: string, format: Format) {
  const c = clip(id), h = new Bun.CryptoHasher("sha1"), code = (d: string, end: string) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(end)).sort().map((f) => join(ROOT, d, f));
  const own = plan(id), full = planFor(id, style, format); if (full !== own && JSON.stringify(full) !== JSON.stringify(own)) h.update(JSON.stringify(full));
  if (c.drawing) h.update(c.drawing);
  if (c.music) h.update(`music ${c.music}`);
  if (c.palette || full.cards?.length) h.update(`${c.palette ?? ""} ${readFileSync(join(import.meta.dir, "data/palettes.json"), "utf8")}`);
  h.update(JSON.stringify([c.brand, c.brand_colors, c.brand_logo, c.logo_at?.[format]]));
  for (const p of [join(dir(id), "plan.json"), join(dir(id), "words.json"), join(dir(id), cut(style, format), "geo.json"), ...(c.brand ? [join(BRANDS, c.brand, "brand.json"), join(BRANDS, c.brand, "logo.png")] : []),
    ...["build.py", "subs.py", "logo.py", "visuals.py"].map((f) => join(ROOT, "scripts", f)), ...code("styles", ".css"), ...used(full).map(pictureFile), ...(c.drawing ? used(full).map((i) => drawn(c.drawing!, i)).filter((f) => existsSync(f)) : [])]) h.update(existsSync(p) ? readFileSync(p) : "-");
  return h.digest("hex");
}
const inputFile = (id: string, style: string, format: Format) => join(dir(id), cut(style, format), "built.txt");
export const current = (id: string, style: string, format: Format) => built(id, style, format) && existsSync(inputFile(id, style, format)) && readFileSync(inputFile(id, style, format), "utf8") === inputs(id, style, format);
export const markBuilt = (id: string, style: string, format: Format, was: string) => writeFileSync(inputFile(id, style, format), was);
export const built = (id: string, style: string, format: Format) => framed(id, style, format) && existsSync(join(dir(id), cut(style, format), "index.html")) && existsSync(join(dir(id), cut(style, format), "blocks.json"));
export const outName = (id: string, style: string, format: Format) => `${id}-${cut(style, format)}.mp4`;
// An export is out of date only when its page has really changed since, not when it was merely rebuilt.
const stamp = (page: string) => new Bun.CryptoHasher("sha1").update(readFileSync(page)).digest("hex");
const stampFile = (id: string, style: string, format: Format) => join(dir(id), cut(style, format), "exported.txt");
const readStamp = (id: string, style: string, format: Format) => (existsSync(stampFile(id, style, format)) ? readFileSync(stampFile(id, style, format), "utf8") : "");
export const markExported = (id: string, style: string, format: Format, page = pageStamp(id, style, format)) => writeFileSync(stampFile(id, style, format), page);
export const pageStamp = (id: string, style: string, format: Format) => stamp(join(dir(id), cut(style, format), "index.html"));
export function rendered(id: string, style: string, format: Format) {
  const f = join(OUT, outName(id, style, format)); if (!existsSync(f)) return null;
  const st = statSync(f), page = join(dir(id), cut(style, format), "index.html");
  return { file: f, url: `/out/${outName(id, style, format)}?v=${Math.round(st.mtimeMs)}`, size: st.size, stale: existsSync(page) && readStamp(id, style, format) !== stamp(page) };
}
export function versions(id: string) {
  return STYLES.flatMap((s) => (["tall", "wide"] as Format[]).map((f) => ({ style: s.id, format: f, built: built(id, s.id, f), why: can(id, s.id, f), render: rendered(id, s.id, f) })))
    .filter((v) => v.built || v.render || !v.why);
}
export function summary(id: string) {
  const c = clip(id), p = prep(id), v = versions(id);
  const r = v.find((x) => x.style === c.style && x.format === c.format && x.render) ?? v.find((x) => x.render);
  return { ...c, duration: p?.duration ?? 0, ready: !!p, poster: `/api/clips/${id}/poster`, video: r?.render?.url ?? null, styles: v.filter((x) => x.built || x.render).length };
}
export function full(id: string) {
  const c = clip(id), p = prep(id);
  return { ...c, people: people(id), duration: p?.duration ?? 0, joins: p?.joins ?? [], words: words(id), plan: plan(id), logo: logo(id), versions: versions(id), page: built(id, c.style, c.format) ? blocks(id, c.style, c.format) : null, draft: draft(id, c.style, c.format) };
}
// The logo as Claude should hear about it: where it is, whether that is a problem, and the better places.
export function logo(id: string) {
  const c = clip(id), p = blocks(id, c.style, c.format), l = p?.logo; if (!l) return null;
  return { x: l.x, y: l.y, size: l.size, following_the_recommendation: l.auto, problem: judge(l, l.x, l.y, appsFor(PLATFORMS as any, c.format), p.width, p.height)?.why ?? null, clear_spots_best_first: l.spots.filter((s: any) => s.clear).map((s: any) => s.name) };
}
export type Brand = { id: string; name: string; handle?: string; accent: string; logo?: string };
export const brands = (): Brand[] => (existsSync(BRANDS) ? readdirSync(BRANDS).filter((d) => existsSync(join(BRANDS, d, "brand.json"))).map((d) => ({ ...read<any>(join(BRANDS, d, "brand.json"), {}), id: d })) : []);
export function saveBrand(b: Brand) { mkdirSync(join(BRANDS, Id.parse(b.id)), { recursive: true }); const { id, ...rest } = b; write(join(BRANDS, id, "brand.json"), rest); }

// Pauses found by ffmpeg -> the parts worth keeping, with a little air left around the speech.
export function keepParts(log: string, from: number, to: number, air = 0.1): [number, number][] {
  const s = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => +m[1]), e = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const out: [number, number][] = []; let a = from;
  s.forEach((x, i) => { const s0 = from + Math.max(0, x), e0 = e[i] === undefined ? to : from + e[i]; if (s0 + air - a > 0.25) out.push([a, Math.min(to, s0 + air)]); a = Math.max(from, e0 - air); });
  if (to - a > 0.25) out.push([a, to]);
  return out.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]);
}
// The same parts of the source, cut down to the stretch between two times of the finished clip.
export function trimParts(keep: [number, number][], from: number, to: number): [number, number][] {
  const out: [number, number][] = []; let t = 0;
  for (const [a, z] of keep) { const s = Math.max(a, a + from - t), e = Math.min(z, a + to - t); if (e - s > .05) out.push([+s.toFixed(3), +e.toFixed(3)]); t += z - a; }
  return out;
}
