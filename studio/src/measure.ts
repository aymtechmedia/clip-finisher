// "Does it fit?": lays the clip out once, out of sight and without its video, and measures where every word and visual
// really is. Then each app's own buttons and captions are compared with those places.
import type { Block, Clip, Format, Platform, Zone } from "./store";
export type Box = { x: number; y: number; w: number; h: number };
export type Spot = { g: number; t: number; text: string; boxes: Box[] };
export type Issue = { g: number; t: number; text: string; what: string; edge?: boolean };

export async function measure(url: string, page: NonNullable<Clip["page"]>, words: Clip["words"]): Promise<Spot[]> {
  const html = (await (await fetch(url)).text()).replace(/<(video|audio)\b[\s\S]*?<\/\1>/g, "").replace("<head>", `<head><base href="${new URL(url, location.href).href}">`);
  const f = document.createElement("iframe");
  f.style.cssText = `position:fixed;left:-9999px;top:0;width:${page.width}px;height:${page.height}px;border:0;opacity:0;pointer-events:none`; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.srcdoc = html;
  document.body.append(f);
  try {
    await new Promise((r) => f.addEventListener("load", r, { once: true }));
    const w = f.contentWindow as any, d = f.contentDocument!; await d.fonts.ready;
    const tl = w.__timelines?.main; if (!tl) return [];
    const out: Spot[] = [], keep = (r: DOMRect): Box | null => { const x = Math.max(0, r.left), y = Math.max(0, r.top), x2 = Math.min(page.width, r.right), y2 = Math.min(page.height, r.bottom); return x2 - x > 4 && y2 - y > 4 ? { x, y, w: x2 - x, h: y2 - y } : null; };
    const textOf = (root: Element) => { const boxes: Box[] = [], it = d.createTreeWalker(root, 4);
      for (let n = it.nextNode(); n; n = it.nextNode()) { if (!n.textContent?.trim() || n.parentElement!.closest(".dim,.echo,.shine,svg")) continue; const r = d.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) { const b = keep(q); if (b) boxes.push(b); } }
      return boxes; };
    for (const b of page.blocks) {
      const el = d.getElementById(`g${b.g}`); if (!el) continue;
      if (el.querySelector(".page")) { // the scrolling page: only the words being said matter
        words.forEach((x, i) => { if (i % 3) return; tl.time(x.s + .05); const q = d.getElementById(`w${i}`); const r = q && keep(q.getBoundingClientRect()); if (r) out.push({ g: b.g, t: x.s, text: x.w, boxes: [r] }); }); continue; }
      const rest = [...el.querySelectorAll<HTMLElement>(".in > .w[style^=left]")]; // the subtitle styles: where each word rests, not where it flies in from; Punch enlarges the spoken word by 9%
      if (rest.length) { out.push({ g: b.g, t: b.s, text: b.text, boxes: rest.map((q) => { const x = q.offsetWidth * (d.body.dataset.style === "punch" ? .045 : 0); return { x: q.offsetLeft - x, y: q.offsetTop, w: q.offsetWidth + 2 * x, h: q.offsetHeight }; }) }); continue; }
      const t = Math.max(b.s, Math.min(b.e - .16, b.s + Math.max(.6, (b.e - b.s) * .7))); tl.time(t);
      const paper = el.querySelector(".torn") ? [keep(el.querySelector(".card")!.getBoundingClientRect())!].filter(Boolean) : [];
      out.push({ g: b.g, t: b.s, text: b.text || b.type || "", boxes: [...paper, ...[...el.querySelectorAll(".edge .strip, .stk")].map((q) => keep(q.getBoundingClientRect())!).filter(Boolean), ...textOf(el)] });
    }
    return out;
  } finally { f.remove(); }
}

const hit = (b: Box, z: Zone) => { const w = Math.min(b.x + b.w, z.x + z.w) - Math.max(b.x, z.x), h = Math.min(b.y + b.h, z.y + z.h) - Math.max(b.y, z.y); return w > 14 && h > 14 && h > b.h * .12; };
// How much of each side a phone cuts off when the app fills a taller screen with a 9:16 video.
export function lostSides(p: Platform) { if (p.fit !== "cover" || p.format !== "tall") return 0; const h = p.screen[1] * (1 - p.bar), w = (h * 9) / 16; return Math.max(0, ((w - p.screen[0]) / 2 / w) * 1080); }
// Where a clip sits on an app's screen, in that app's own measure (1080x1920 or 1920x1080). A clip of the other shape gets black bars, as in the real app.
export function place(p: Platform, format: Format) {
  if (p.format === format) return { k: 1, x: 0, y: 0 };
  if (p.format === "wide") return { k: 1080 / 1920, x: (1920 - 1080 * 1080 / 1920) / 2, y: 0 };
  const x = lostSides(p), k = (1080 - 2 * x) / 1920; return { k, x, y: (1920 - 1080 * k) / 2 };
}
export function check(found: Spot[], p: Platform, format: Format = p.format): Issue[] {
  const at = place(p, format), spots = found.map((s) => ({ ...s, boxes: s.boxes.map((b) => ({ x: b.x * at.k + at.x, y: b.y * at.k + at.y, w: b.w * at.k, h: b.h * at.k })) }));
  const out: Issue[] = [], lost = lostSides(p), seen = new Set<string>();
  for (const s of spots) {
    for (const z of p.zones) if ((!z.first || s.t < .1) && s.boxes.some((b) => hit(b, z)) && !seen.has(s.g + z.name)) { seen.add(s.g + z.name); out.push({ g: s.g, t: s.t, text: s.text, what: `Behind ${z.name}` }); }
    if (lost && s.boxes.some((b) => b.x < lost - 4 || b.x + b.w > 1080 - lost + 4) && !seen.has(s.g + "side")) { seen.add(s.g + "side"); out.push({ g: s.g, t: s.t, text: s.text, what: "Cut off at the side on a tall phone", edge: true }); }
  }
  return out.sort((a, b) => a.t - b.t);
}
export type { Block };
