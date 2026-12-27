import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { app, PORT } from "./server";
import { can, keepParts, trimParts, STYLES, PLATFORMS, PALETTES, LIB, mayUse, pictures, search, used, cameraCuts, cutsNote, wipe, WORK } from "./lib";
import { beats, cards, complete } from "./auto";
import { lines } from "./transcript";
import { check, lostSides } from "./src/measure";
import { appsFor, judge } from "./src/logo";
const at = (path: string, init: RequestInit = {}, host = `localhost:${PORT}`) => app.fetch(new Request(`http://${host}${path}`, { ...init, headers: { host, ...(init.headers as object) } }));

process.env.CLIP_PLAN = "pro"; // these tests are not about the plan; the ones that are set their own
test("only answers this computer, and not other websites", async () => {
  expect((await at("/api/health")).status).toBe(200);
  expect((await at("/api/health", {}, "evil.example")).status).toBe(403);
  expect((await at("/api/health", { headers: { origin: "https://evil.example" } })).status).toBe(403);
});
test("cannot read files outside its folders", async () => {
  for (const p of ["/out/..%2f..%2f.zshrc", "/out/%2e%2e/%2e%2e/.env", "/brand/..%2fstudio%2flib.ts", "/page/..%2f..%2f/marquee/index.html", "/page/quest/..%2f/clip.json"]) expect((await at(p)).status, p).toBeGreaterThanOrEqual(400);
});
test("sends exactly the part of a file that was asked for", async () => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => app.fetch(new Request(`http://localhost:${PORT}${new URL(r.url).pathname}`, { headers: { ...Object.fromEntries(r.headers), host: `localhost:${PORT}` } })) });
  try {
    const all = await Bun.file(`${import.meta.dir}/dist/styles/punch.jpg`).arrayBuffer();
    for (const [r, a, z] of [["10-19", 10, 20], ["5-", 5, all.byteLength], ["-7", all.byteLength - 7, all.byteLength]] as const) {
      const got = await fetch(`http://127.0.0.1:${s.port}/styles/punch.jpg`, { headers: { range: `bytes=${r}` } });
      expect(got.status).toBe(206); expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(all.slice(a, z)))).toBe(true);
    }
  } finally { s.stop(true); }
});
test("refuses bad input", async () => {
  const post = (b: unknown) => at("/api/clips", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  for (const b of [{}, { source: "/nope.mp4", start: 0, end: 10, title: "x" }, { source: "http://a.b/c", start: 0, end: 10, title: "x" }, { source: "https://a.b", start: 0, end: 1, title: "x" }, { source: "https://a.b", start: 0, end: 10, title: "x", id: "../x" }]) expect((await post(b)).status).toBe(400);
});
test("says when a logo is in a bad place", () => {
  const l = { size: 92, face: [400, 480, 400, 500], busy: [{ s: 4.2, e: 6, text: "storage", box: [200, 250, 700, 200] }, { s: 12, e: 13, text: "", box: [200, 1300, 400, 200] }] }, at = (x: number, y: number) => judge(l, x, y, appsFor(PLATFORMS as any, "tall"), 1080, 1920)?.why ?? null;
  expect(at(84, 620)).toBeNull(); expect(at(300, 300)).toBe("Covers “storage” at 0:04"); expect(at(500, 700)).toBe("Covers the face"); expect(at(300, 1350)).toBe("Covers a drawing at 0:12");
  expect(at(84, 20)).toBe("Behind the tabs at the top on TikTok"); expect(at(960, 1000)).toBe("Behind the like and share buttons on TikTok"); expect(at(10, 620)).toBe("Cut off at the side on TikTok");
});
test("keeps the speech and drops the pauses", () => {
  expect(keepParts("silence_start: 2\nsilence_end: 3 | x\nsilence_start: 9.5\nsilence_end: 10", 100, 110)).toEqual([[100, 102.1], [102.9, 109.6]]);
  expect(keepParts("", 5, 9)).toEqual([[5, 9]]);
});
test("trims across a removed pause", () => {
  expect(trimParts([[10, 14], [16, 20]], 1, 6)).toEqual([[11, 14], [16, 18]]);
  expect(trimParts([[10, 14], [16, 20]], 5, 8)).toEqual([[17, 20]]);
});
test("joins caption words into timed lines", () => {
  const r = lines({ events: [{ tStartMs: 0, segs: [{ utf8: "Hello" }, { utf8: " there.", tOffsetMs: 400 }] }, { tStartMs: 7000, segs: [{ utf8: "Next" }] }, { tStartMs: 7100, segs: [{ utf8: "\n" }] }] });
  expect(r).toEqual([{ t: 0, text: "Hello there." }, { t: 7, text: "Next" }]);
});
test("fit check finds covered text and ignores clear text", () => {
  const p = PLATFORMS.find((x) => x.id === "tiktok") as any, box = (y: number, x = 200) => [{ x, y, w: 400, h: 80 }];
  expect(check([{ g: 1, t: 1, text: "low", boxes: box(1700) }, { g: 2, t: 2, text: "ok", boxes: box(900) }], p).map((i) => i.g)).toEqual([1]);
  expect(lostSides(p)).toBeGreaterThan(40);
});
test("every style has a picture and wide is refused where it does not exist", async () => {
  for (const s of STYLES) expect(await Bun.file(`${import.meta.dir}/public/styles/${s.id}.jpg`).exists()).toBe(true);
  expect(can("none", "gallery", "wide")).toContain("9:16 only");
});
test("the first version made without AI uses every word once, in order, and ends on words that matter", () => {
  const say = "We don't know what to do. Anxiety comes from many options, but no priorities.".split(" "), w = say.map((x, i) => ({ w: x, s: i * .4, e: i * .4 + .3 })), b = beats(w), all = b.flatMap((x: any) => [x.top.lead, x.top.hero, x.low?.lead, x.low?.hero]).filter(Boolean).flatMap(([a, z]: number[]) => Array.from({ length: z - a + 1 }, (_, i) => a + i));
  expect(all).toEqual(w.map((_, i) => i)); expect(b.at(-1).low?.hero.at(-1) ?? b.at(-1).top.hero.at(-1)).toBe(w.length - 1);
  const c = cards("The human brain needs money and in 2012 it grew a lot over time".split(" ").map((x, i) => ({ w: x, s: i, e: i + .5 })), pictures()); expect(c.map((x: any) => x.picture ?? x.text)).toEqual(["brain", "2012"]);
});
test("finds pictures by what is said, and every one has its files", async () => {
  expect(search("wealth").length).toBeGreaterThan(1); expect(search("neuroscience")[0].id).toBe("brain"); expect(search("zzzz")).toEqual([]); expect(search("wall").map((p) => p.id)).not.toContain("wallet");
  for (const p of pictures()) { expect(await Bun.file(`${LIB}/thumbs/${p.id}.png`).exists() || p.tier === "mine").toBe(true); if (p.tier === "pro") expect(await Bun.file(`${LIB}/pictures/${p.id}.svg`).exists()).toBe(true); }
  expect(() => mayUse({ cards: [{ type: "picture", picture: "no-such" }] })).toThrow("no picture called"); expect(used({ cards: [{ icons: ["cat"] }, { items: [{ icon: "gpu" }] }, { branches: [{ icons: ["dog"] }] }] })).toEqual(["cat", "gpu", "dog"]);
});
test("pictures: refuses a bad name, file or removal", async () => {
  expect((await at("/api/pictures?name=brain", { method: "POST", body: "x" })).status).toBe(400); expect((await at("/api/pictures/brain", { method: "DELETE" })).status).toBe(400);
  expect((await at("/api/uploads?name=a.txt", { method: "POST", body: "x" })).status).toBe(400); expect((await at("/thumb/..%2f..%2fitems")).status).not.toBe(200);
});
test("every clip can change to every style, and what somebody wrote is never touched", () => {
  const w = "We don't know what to do. Anxiety comes from many options, but no priorities. So a quest fixes both because you have one path.".split(" ").map((x, i) => ({ w: x, s: i * .4, e: i * .4 + .3 }));
  const all = (n: number[][]) => n.flatMap(([a, z]) => Array.from({ length: z - a + 1 }, (_, i) => a + i)), every = w.map((_, i) => i);
  for (const s of STYLES) for (const plan of [{}, { cards: [{ type: "picture", picture: "road", from: 6, until: 12 }, { type: "title", text: "x", from: 14 }] }]) {
    const p = complete(plan, s.id, s.needs, false, w, pictures()); expect(s.needs === "none" ? p.cards : s.needs === "marker" ? p.marker.paras : p[s.needs]).toBeTruthy();
    if (s.needs === "duet") { expect(all(p.duet.flatMap((b: any) => b.lines.flat().map((r: any) => r.slice(1))))).toEqual(every); expect(p.duet[0].lines.length).toBeGreaterThan(1); }
    if (s.needs === "beats" && plan.cards) for (const b of p.beats) if (b.low) { const a = w[(b.low.lead ?? b.low.hero)[0]].s; expect(a >= w[12].s || a < w[6].s).toBe(true); }
  }
  const own = { beats: [{ top: { hero: [0, 0] } }], cards: [] }; expect(complete(own, "tower", "beats", false, w, [])).toBe(own);
});
test("every style has picture colours that exist", () => { for (const p of Object.values(PALETTES.styles)) expect(PALETTES.palettes.some((x) => x.id === p)).toBe(true); });
test("camera changes are given in the original video's time, without the ones at the very edges", () => {
  expect(cameraCuts("frame:0 pts:1 pts_time:0.25\nframe:1 pts_time:6.548\nframe:2 pts_time:13.8", 100, 114)).toEqual([106.5]);
  expect(cutsNote([106.5])).toContain("1:46.5"); expect(cutsNote([])).toBe("");
});
test("the app only deletes temp folders it made itself", () => {
  const a = mkdtempSync(join(tmpdir(), "cf-")), b = mkdtempSync(join(tmpdir(), "keep-")); writeFileSync(join(a, "x"), ""); wipe(a); wipe(b);
  expect(existsSync(a)).toBe(false); expect(existsSync(b)).toBe(true); rmdirSync(b);
});
test("several people: one at a time, and 16:9 says no when it would show two", async () => {
  const { WORK, people } = await import("./lib"), { mkdirSync, writeFileSync, rmSync } = await import("fs"), d = `${WORK}/test-two-people`;
  mkdirSync(d, { recursive: true });
  try {
    const put = (f: string, v: unknown) => writeFileSync(`${d}/${f}`, JSON.stringify(v));
    put("words.json", [{ w: "Hi", s: 0, e: 1 }]); put("prep.json", { duration: 4, joins: [], keep: [[0, 4]], source: "x" });
    expect(people("test-two-people")).toBeNull(); expect(can("test-two-people", "marquee", "wide")).toBeNull();
    put("prep.json", { duration: 4, joins: [], keep: [[0, 4]], source: "x", follow: true, tall_only: true });
    put("people.json", { width: 1920, parts: [{ s: 0, e: 60, pick: 1, sure: false, people: [{ x: 300 }, { x: 1500 }] }, { s: 60, e: 120, pick: 0, sure: true, people: [] }] });
    const p = people("test-two-people")!; expect(p[0]).toMatchObject({ s: 0, e: 2, shows: 1, sure: false, people: ["left", "right"] }); expect(p[1]!.shows).toBeNull();
    expect(can("test-two-people", "marquee", "tall")).toBeNull(); expect(can("test-two-people", "marquee", "wide")).toContain("one person");
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test("every app view shows every clip: the other shape gets bars and stays inside the screen", async () => {
  const { place } = await import("./src/measure");
  for (const p of PLATFORMS as any[]) for (const f of ["tall", "wide"] as const) {
    const a = place(p, f), [w, h] = f === "wide" ? [1920, 1080] : [1080, 1920], [W, H] = p.format === "wide" ? [1920, 1080] : [1080, 1920];
    expect(a.x + a.k * w).toBeLessThanOrEqual(W! + .01); expect(a.y + a.k * h).toBeLessThanOrEqual(H! + .01); expect(Math.abs(a.x * 2 + a.k * w - W!)).toBeLessThan(.01); expect(Math.abs(a.y * 2 + a.k * h - H!)).toBeLessThan(.01);
  }
});
test("styles that cut the speaker out are Pro, the others are free", () => {
  expect(STYLES.filter((s) => !s.cutout).map((s) => s.id)).toEqual(["punch", "clean", "bubble", "slide", "glow", "stack", "roll", "doodle", "paper"]);
  const ask = (plan: string) => JSON.parse(Bun.spawnSync([process.execPath, "-e", `const L = await import("${import.meta.dir}/lib.ts"); console.log(JSON.stringify([L.locked("marquee"), L.locked("paper"), L.can("none", "chalk", "tall"), L.locked("punch"), L.usual(), L.usual(75)]))`], { env: { ...process.env, CLIP_PLAN: plan } }).stdout.toString());
  const no = "cuts the speaker out of the video, which is part of Pro. The subtitle styles and Paper are free.";
  expect(ask("free")).toEqual([`Billboard ${no}`, null, `Chalk ${no}`, null, "punch", "punch"]);
  expect(ask("pro")).toEqual([null, null, "This clip has no words yet.", null, "marquee", "punch"]);
});
test("the speaker is only cut out of clips of up to one minute", () => {
  const d = join(WORK, "test-long"); mkdirSync(d, { recursive: true });
  try {
    const set = (duration: number) => writeFileSync(join(d, "prep.json"), JSON.stringify({ duration, joins: [], keep: [[0, duration]], source: "x" })); writeFileSync(join(d, "words.json"), JSON.stringify([{ w: "Hi", s: 0, e: 1 }]));
    set(60.9); expect(can("test-long", "marquee", "tall")).toBeNull(); set(75);
    expect(can("test-long", "marquee", "tall")).toBe("Billboard cuts the speaker out of the video, which is for shorts of up to one minute. This clip is 75 seconds. Make it shorter (trim_clip), or use a subtitle style.");
    for (const s of STYLES.filter((x) => !x.cutout)) for (const f of ["tall", "wide"] as const) expect(can("test-long", s.id, f)).toBeNull();
  } finally { for (const f of ["prep.json", "words.json"]) unlinkSync(join(d, f)); rmdirSync(d); }
});
test("a change in any script the page is built with makes the page out of date", async () => {
  const root = join(import.meta.dir, ".."), build = readFileSync(join(root, "scripts/build.py"), "utf8"), lib = readFileSync(join(import.meta.dir, "lib.ts"), "utf8");
  const own = [...build.matchAll(/^import (\w+)/gm)].map((m) => `${m[1]}.py`).filter((f) => existsSync(join(root, "scripts", f)));
  expect(own).toContain("subs.py");
  for (const f of own) expect(lib).toContain(`"${f}"`);
});
