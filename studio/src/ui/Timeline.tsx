import { useEffect, useRef, useState } from "react";
import { FilmStrip, TextAa, ClosedCaptioning, Shapes } from "@phosphor-icons/react";
import { set, useS, mmss, type Block, type Clip } from "@/store";
import type { Issue } from "@/measure";
import { cn } from "./kit";
const HEAD = "var(--lane)", LANES = [["big", "Big words", TextAa, "var(--color-big)"], ["words", "Captions", ClosedCaptioning, "var(--color-words)"], ["visual", "Visuals", Shapes, "var(--color-visual)"]] as const;
const NAMES: Record<string, string> = { grid: "Pictures", tree: "Family tree", net: "Diagram", row: "Drawings", sticker: "Photo", big: "Number", title: "Title", define: "Meaning" };
export const label = (b: Block) => b.text || (b.type ? NAMES[b.type] ?? b.type : "");

export function Timeline({ clip, time, seek, issues }: { clip: Clip; time: number; seek: (t: number) => void; issues: Issue[] }) {
  const track = useRef<HTMLDivElement>(null), [w, setW] = useState(800), [thumbs, setThumbs] = useState<string[]>([]), sel = useS((s) => s.selected);
  useEffect(() => { const ro = new ResizeObserver(() => setW(track.current?.clientWidth ?? 800)); ro.observe(track.current!); return () => ro.disconnect(); }, []);
  const cut = clip.format === "wide" ? `${clip.style}-wide` : clip.style, dur = clip.duration || 1;
  useEffect(() => { let dead = false; setThumbs([]); const v = document.createElement("video"), c = document.createElement("canvas"), x = c.getContext("2d")!; v.muted = true; v.preload = "auto"; v.src = `/page/${clip.id}/${cut}/assets/plate.mp4`;
    (async () => { await new Promise((r) => v.addEventListener("loadeddata", r, { once: true })); const n = clip.format === "wide" ? 12 : 22, out: string[] = []; c.width = clip.format === "wide" ? 170 : 90; c.height = 96;
      for (let i = 0; i < n && !dead; i++) { v.currentTime = ((i + .5) * dur) / n; await new Promise((r) => v.addEventListener("seeked", r, { once: true })); const vh = v.videoWidth * (c.height / c.width); x.drawImage(v, 0, Math.min(v.videoHeight - vh, v.videoHeight * .2), v.videoWidth, vh, 0, 0, c.width, c.height); out.push(c.toDataURL("image/jpeg", .7)); }
      if (!dead) setThumbs(out); v.removeAttribute("src"); v.load(); })(); return () => { dead = true; }; }, [clip.id, cut]);
  const px = (t: number) => (t / dur) * w, at = (x: number) => { const r = track.current!.getBoundingClientRect(); return Math.max(0, Math.min(dur - .02, ((x - r.left) / r.width) * dur)); };
  const scrub = { onPointerDown: (e: React.PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); seek(at(e.clientX)); }, onPointerMove: (e: React.PointerEvent) => { if (e.buttons) seek(at(e.clientX)); } };
  const step = dur <= 12 ? 1 : dur <= 30 ? 2 : dur <= 60 ? 5 : 15, blocks = clip.page?.blocks ?? [], bad = new Set(issues.map((i) => i.g));
  return (
    <div className="relative shrink-0 select-none [--lane:124px] max-[880px]:[--lane:44px] border-t border-white/[.05] pb-3 pr-4 pt-1">
      <div className="flex h-7 items-end"><div style={{ width: HEAD }} />
        <div ref={track} className="relative h-full flex-1" {...scrub}>
          {Array.from({ length: Math.floor(dur / step) + 1 }, (_, i) => i * step).map((m) => <span key={m} className={cn("pointer-events-none absolute bottom-1.5 text-[11px] text-t4 tnum", m > 0 && "-translate-x-1/2")} style={{ left: px(m) }}>{mmss(m)}</span>)}
        </div></div>
      <div className="space-y-1">
        <Row icon={<FilmStrip size={16} />} name="Clip" h={40}><div {...scrub} className="absolute inset-0 flex overflow-hidden rounded-[8px] bg-s1 ring-line">{thumbs.length ? thumbs.map((t, i) => <img key={i} src={t} alt="" draggable={false} className="pointer-events-none h-full min-w-0 flex-1 object-cover opacity-85" />) : <div className="shimmer" />}</div></Row>
        {LANES.map(([lane, name, Icon, color]) => { const list = blocks.filter((b) => b.lane === lane); if (!list.length) return null; return (
          <Row key={lane} icon={<Icon size={16} style={{ color }} />} name={name} h={30}>
            {list.map((b) => <button key={b.g} title={label(b)} onClick={() => { set({ selected: b.g }); seek(Math.min(b.e - .05, b.s + (b.e - b.s) * .7)); }}
              className={cn("absolute inset-y-[2px] flex items-center overflow-hidden rounded-[6px] text-left text-[12px] font-medium text-ink transition-[filter] duration-75 hover:brightness-110", sel === b.g && "z-10 ring-2 ring-white")}
              style={{ left: px(b.s) + .5, width: Math.max(5, px(b.e) - px(b.s) - 1.5), background: `color-mix(in srgb, ${color} ${sel === b.g ? 100 : 82}%, #0a0b0d)`, boxShadow: "inset 0 1px 0 rgba(255,255,255,.28)" }}>
              <span className="pointer-events-none truncate px-2">{label(b)}</span>{bad.has(b.g) && <span className="absolute inset-x-0 bottom-0 h-[4px] bg-err" />}</button>)}
          </Row>); })}
      </div>
      <div className="pointer-events-none absolute bottom-3 top-1 z-20" style={{ left: `calc(${HEAD} + ${px(time)}px)` }}><div className="absolute -left-[5px] top-0 h-2.5 w-2.5 rounded-[3px] bg-t1 shadow-[0_1px_3px_rgba(0,0,0,.5)]" /><div className="absolute bottom-0 left-0 top-2 w-px -translate-x-1/2 bg-t1/90" /></div>
    </div>);
}
const Row = ({ icon, name, h, children }: { icon: React.ReactNode; name: string; h: number; children: React.ReactNode }) => <div className="flex items-center" style={{ height: h }}><div className="flex shrink-0 items-center gap-2 pl-4 text-[13px] text-t2" style={{ width: HEAD }}>{icon}<span className="truncate max-[880px]:hidden">{name}</span></div><div className="relative h-full flex-1">{children}</div></div>;
