// A first version without any AI: which words are big, and which library pictures land on what is said.
// Claude can do better, but nobody should ever see a clip that is only cut and not finished.
import type { Picture, Word } from "./lib";

const SMALL = new Set(("a an the and or but so if as at by for from in into of on onto to up with without than then that this these those there here it its it's i i'm i've me my you your you're we we're our us he she they them their his her him who whom which what when where why how " +
  "is are was were be been being am do does did done have has had will would can could should may might must just very really kind sort like well also about because while not don't didn't doesn't isn't aren't wasn't can't won't let's got get gets gonna going one some any all more most much many such own same other another each every only even still too yeah okay oh um uh mean know think say said says").split(" "));
const bare = (w: string) => w.toLowerCase().replace(/[’]/g, "'").replace(/^[^a-z0-9$]+|[^a-z0-9%]+$/g, "");
const heavy = (w: string) => { const b = bare(w); return b.length > 1 && !SMALL.has(b); };
const ends = (w: string) => /[.?!]["”']?$/.test(w), pauses = (w: string) => /[,;:]["”']?$/.test(w);

// Runs of words that belong together, each ending on a word worth making big.
export function phrases(w: Word[], most = 7): [number, number][] {
  const out: [number, number][] = []; let a = 0;
  for (let i = 0; i < w.length; i++) {
    const n = i - a + 1, gap = w[i + 1] ? w[i + 1].s - w[i].e : 9, stop = ends(w[i].w) || !w[i + 1], next = w[i + 1] && heavy(w[i + 1].w) && !ends(w[i].w);
    if (stop || (heavy(w[i].w) && ((n > 1 && (gap > .28 || pauses(w[i].w))) || (n >= 4 && !next) || n >= most))) { out.push([a, i]); a = i + 1; }
  }
  // a leftover of one small word joins the phrase before it
  return out.reduce<[number, number][]>((r, p) => { const l = r.at(-1); if (l && p[0] === p[1] && !heavy(w[p[0]].w) && !ends(w[l[1]].w)) l[1] = p[1]; else r.push([...p]); return r; }, []);
}
export function beats(w: Word[], busy: [number, number][] = []) { // busy: seconds when a picture has the chest, so no second line there
  const ps = phrases(w), start = (i: number) => (ps[i] ? w[ps[i][0]].s : (w.at(-1)?.e ?? 0) + .4), chars = (a: number, z: number) => w.slice(a, z + 1).map((x) => x.w).join(" ").length;
  // the big words are the end of the phrase: one word, or two or three when one alone is small or too quick to read
  const hero = ([a, z]: [number, number], until: number) => { let h = z; while (h > a && z - h < 2 && (!heavy(w[h].w) || until - w[h].s < .55 || (/^\d/.test(w[h - 1].w) && h === z)) && chars(h - 1, z) <= 16) h--; return h; };
  const part = (p: [number, number], until: number) => { const h = hero(p, until); return { ...(h > p[0] && { lead: [p[0], h - 1] }), hero: [h, p[1]] }; };
  const out: any[] = [];
  for (let i = 0; i < ps.length; i++) {
    const pair = ps[i + 1] && !ends(w[ps[i][1]].w) && start(i + 2) - w[ps[i][0]].s < 5 && !busy.some(([a, z]) => a < start(i + 2) && z > w[ps[i + 1][0]].s - .1), until = start(i + (pair ? 2 : 1));
    out.push({ top: part(ps[i], until), ...(pair && { low: part(ps[i + 1], until) }) }); if (pair) i++;
  }
  return out;
}

const VAGUE = new Set("million millions challenge hard led big see look find talk play fast free good hard high hot late list long low make new old open past point present problem question read right rise run safe same set show side small smart start strong talk test think time top up use way work year day wait point result results watch write voice best first light fit piece build company story study school leave left life lost press past mind body power love".split(" "));
const stem = (s: string) => bare(s).replace(/'s$/, "").replace(/ies$/, "y").replace(/([^s])s$/, "$1");
export function cards(w: Word[], library: Picture[], apart = 1.6) {
  const by = new Map<string, Picture>();
  for (const p of library) for (const t of [p.id, ...p.tags]) { const k = stem(t); if (k.length > 2 && !VAGUE.has(k) && !by.has(k)) by.set(k, p); }
  const end = (w.at(-1)?.e ?? 0) + .4, out: any[] = [], seen = new Set<string>(); let free = .4;
  for (let i = 0; i < w.length; i++) {
    const b = bare(w[i].w), year = /^(1[5-9]|20)\d\d$/.test(b), p = SMALL.has(b) ? undefined : by.get(stem(b));
    if ((!year && (!p || seen.has(p.id))) || w[i].s < free || end - w[i].s < 1) continue;
    // it stays about two and a half seconds, and leaves on the first word after that
    let u = i + 1; while (w[u] && w[u].s - w[i].s < 2.4) u++;
    out.push(year ? { type: "big", from: i, ...(w[u] && { until: u }), text: b, style: "paper" } : { type: "picture", from: i, ...(w[u] && { until: u }), picture: p!.id, style: "paper" });
    if (p) seen.add(p.id); free = (w[u]?.s ?? end) + apart;
  }
  return out;
}
// The printed page: a paragraph for each sentence or two, the highlighter on the word each longer phrase ends on.
export function marker(w: Word[]) {
  const paras = [0]; w.forEach((x, i) => { if (ends(x.w) && w[i + 1] && i + 1 - paras.at(-1)! >= 8 && w.length - i - 1 >= 4) paras.push(i + 1); });
  const marks = beats(w).map((b) => (b.low ?? b.top).hero).filter(([a, z]: number[]) => w.slice(a, z + 1).some((x) => heavy(x.w)));
  return { paras, marks };
}
// Two voices of type beside the head: thin italics in short lines on the way in, capitals for the point, the lemon colour once a screen.
export function duet(w: Word[]) {
  const thin = ([a, z]: [number, number]) => { const out: any[] = []; let s = a; for (let i = a; i <= z; i++) if (i === z || i - s === 2 || w.slice(s, i + 2).map((x) => x.w).join(" ").length > 17) { out.push([["i", s, i]]); s = i + 1; } return out; };
  const tall = ([a, z]: [number, number], last: string) => { if (w.slice(a, z + 1).map((x) => x.w).join(" ").length <= 13) return [[[last, a, z]]]; const out: any[] = []; for (let i = a; i <= z; i++) out.push([[i === z ? last : "b", i, i]]); return out; };
  const out: { lines: any[] }[] = [];
  for (const b of beats(w)) for (const [p, last] of [[b.top, b.low ? "b" : "y"], [b.low, "y"]] as const) if (p) {
    const lines = [...(p.lead ? thin(p.lead) : []), ...tall(p.hero, last)], was = out.at(-1);
    if (was && ((p === b.low && was.lines.length + lines.length <= 5) || was.lines.length < 2)) was.lines.push(...lines); else out.push({ lines });
  }
  return out;
}
// Any clip in any style: whatever a plan leaves out for this style is written here, and what somebody wrote is never touched.
export function complete(plan: Record<string, any>, style: string, needs: string, wide: boolean, w: Word[], library: Picture[]): Record<string, any> {
  if (!w.length) return plan;
  if (needs === "none") return plan.cards ? plan : { ...plan, cards: cards(w, library) };
  if (needs === "marker" ? plan.marker?.paras : plan[needs]?.length) return plan;
  // headings written for Paper would say the big words twice, and pictures would cover the page and the stacked words
  const list = (Array.isArray(plan.cards) ? plan.cards : []).map((c: any) => (c.type === "title" || c.type === "big" || needs !== "beats" ? { ...c, style: "paper" } : c));
  const busy = list.filter((c: any) => (c.style ?? style) === style && (c.only ?? (wide ? "wide" : "tall")) === (wide ? "wide" : "tall") && w[c.from]).map((c: any): [number, number] => [w[c.from].s, w[c.until]?.s ?? 1e9]);
  return { ...plan, ...(plan.cards && { cards: list }), [needs]: needs === "beats" ? beats(w, busy) : needs === "marker" ? marker(w) : duet(w) };
}
export const autoplan = (title: string, w: Word[], library: Picture[]) => ({ title, auto: true, beats: beats(w), cards: cards(w, library) });
