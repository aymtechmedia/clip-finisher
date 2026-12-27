// Is this a good place for the logo? The player, the side panel and Claude all ask the same question here.
// The logo stays put for the whole clip, so everything that is ever on screen counts, in every app of that shape.
import { lostSides, type Box } from "./measure";
import type { Clip, Platform } from "./store";
export type Logo = { x: number; y: number; size: number; auto: boolean; spots: { name: string; x: number; y: number; clear: boolean }[]; face: number[]; busy: { s: number; e: number; text: string; box: number[] }[] };
export type Bad = { why: string; box: Box; t?: number };

const box = ([x, y, w, h]: number[]): Box => ({ x, y, w, h });
const meets = (x: number, y: number, s: number, b: Box, by = 6) => Math.min(x + s, b.x + b.w) - Math.max(x, b.x) > by && Math.min(y + s, b.y + b.h) - Math.max(y, b.y) > by;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function judge(l: Pick<Logo, "size" | "face" | "busy">, x: number, y: number, apps: Platform[], W: number, H: number): Bad | null {
  const s = l.size, words = l.busy.filter((b) => meets(x, y, s, box(b.box)));
  if (words.length) { const w = words[0], text = w.text.length > 26 ? w.text.slice(0, 25).trimEnd() + "…" : w.text, what = text ? `“${text}”` : "a drawing"; return { why: words.length > 1 ? `Covers words or drawings ${words.length} times, first ${what}` : `Covers ${what} at ${clock(w.s)}`, box: box(w.box), t: w.s }; }
  if (meets(x, y, s, box(l.face), 12)) return { why: "Covers the face", box: box(l.face) };
  for (const p of apps) {
    const z = p.zones.find((q) => meets(x, y, s, q)); if (z) return { why: `Behind ${z.name} on ${p.name}`, box: z };
    const lost = Math.round(lostSides(p));
    if (lost && x < lost) return { why: `Cut off at the side on ${p.name}`, box: { x: 0, y: 0, w: lost, h: H } };
    if (lost && x + s > W - lost) return { why: `Cut off at the side on ${p.name}`, box: { x: W - lost, y: 0, w: lost, h: H } };
  }
  return null;
}
export const appsFor = (all: Platform[], format: string) => all.filter((p) => p.format === format);
export const nearest = (l: Logo, x: number, y: number, reach: number) => l.spots.find((q) => q.clear && Math.hypot(q.x - x, q.y - y) < reach);
export const logoOf = (c: Clip): Logo | null => (c.brand && c.brand_logo && c.page?.logo) || null;
