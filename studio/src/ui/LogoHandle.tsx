import { useEffect, useRef, useState } from "react";
import { api, attempt, useS, type Clip } from "@/store";
import { appsFor, judge, logoOf, nearest } from "@/logo";
import { cn } from "./kit";

// Drag the logo on the video itself. Suggested spots pull it in; anywhere it would cover something, it turns red and says why.
export function LogoHandle({ clip, page }: { clip: Clip; page: () => Document | null }) {
  const l = logoOf(clip), apps = appsFor(useS((s) => s.setup?.platforms) ?? [], clip.format), W = clip.page!.width, H = clip.page!.height;
  const root = useRef<HTMLDivElement>(null), from = useRef<{ px: number; py: number; x: number; y: number; k: number; moved: boolean } | null>(null), timer = useRef<Timer>(undefined), now = useRef<[number, number]>([0, 0]); // now: the latest place, ahead of the next redraw
  const [at, setAt] = useState<[number, number] | null>(null), [drag, setDrag] = useState(false);
  useEffect(() => { setAt(null); }, [clip.id, clip.style, clip.format, l?.x, l?.y]);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!l) return null;
  const [x, y] = at ?? [l.x, l.y]; if (!from.current && !at) now.current = [l.x, l.y];
  const bad = judge(l, x, y, apps, W, H), spot = l.spots.find((q) => q.x === x && q.y === y), pc = (v: number, of: number) => `${(v / of) * 100}%`;
  const move = (nx: number, ny: number, pull = true) => { nx = Math.round(Math.max(0, Math.min(W - l.size, nx))); ny = Math.round(Math.max(0, Math.min(H - l.size, ny)));
    const n = pull ? nearest(l, nx, ny, 34) : undefined; if (n) { nx = n.x; ny = n.y; }
    const img = page()?.querySelector<HTMLElement>("#brand img"); if (img) { img.style.left = nx + "px"; img.style.top = ny + "px"; } // the real logo moves at once
    now.current = [nx, ny]; setAt([nx, ny]); return now.current; };
  const save = async ([sx, sy]: [number, number]) => { if (sx === l.x && sy === l.y) return; const ok = await attempt(() => api(`/api/clips/${clip.id}/logo`, "PUT", { x: sx, y: sy })); if (!ok) move(l.x, l.y, false); };
  const live = drag || !!at;
  return (
    <div ref={root} className="pointer-events-none absolute inset-0">
      {drag && l.spots.filter((q) => q.clear && !(q.x === x && q.y === y)).map((q, i) => <span key={q.name} className={cn("absolute rounded-[28%] border-dashed", i ? "border-white/60" : "border-acc")} style={{ left: pc(q.x, W), top: pc(q.y, H), width: pc(l.size, W), height: pc(l.size, H), borderWidth: W / 270 }} />)}
      {drag && bad && <span className="absolute" style={{ left: pc(bad.box.x, W), top: pc(bad.box.y, H), width: pc(bad.box.w, W), height: pc(bad.box.h, H), background: "repeating-linear-gradient(135deg, rgba(255,97,97,.34) 0 8px, rgba(255,97,97,.16) 8px 16px)", boxShadow: "inset 0 0 0 2px rgba(255,97,97,.7)" }} />}
      <button aria-label={`Logo. ${bad ? bad.why : "Good place"}. Drag it, or use the arrow keys.`} title={live ? undefined : "Drag to move the logo"}
        onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.focus({ preventScroll: true }); e.currentTarget.setPointerCapture(e.pointerId); from.current = { px: e.clientX, py: e.clientY, x, y, k: W / root.current!.getBoundingClientRect().width, moved: false }; }}
        onPointerMove={(e) => { const f = from.current; if (!f) return; const dx = (e.clientX - f.px) * f.k, dy = (e.clientY - f.py) * f.k; if (!f.moved && Math.hypot(e.clientX - f.px, e.clientY - f.py) < 3) return; f.moved = true; setDrag(true); move(f.x + dx, f.y + dy); }}
        onPointerUp={() => { const f = from.current; from.current = null; setDrag(false); if (f?.moved) save(now.current); }}
        onPointerCancel={() => { from.current = null; setDrag(false); move(l.x, l.y, false); }}
        onKeyDown={(e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const n = e.shiftKey ? 40 : 8, to = move(now.current[0] + d[0] * n, now.current[1] + d[1] * n, false); clearTimeout(timer.current); timer.current = setTimeout(() => save(to), 500); }}
        className={cn("group peer pointer-events-auto absolute touch-none rounded-[28%] outline-none transition-[box-shadow] duration-100", drag ? "cursor-grabbing" : "cursor-grab")}
        style={{ left: pc(x, W), top: pc(y, H), width: pc(l.size, W), height: pc(l.size, H) }}>
        {bad && <span className="absolute inset-0 rounded-[28%] bg-err/45" />}
        <span className={cn("absolute rounded-[30%] transition-opacity duration-100", bad ? "border-err" : spot ? "border-acc" : "border-white", live || bad ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100")} style={{ inset: -W / 180, borderWidth: W / 270, borderStyle: "solid" }} />
      </button>
      {(bad || (drag && spot)) && <span role={drag ? "status" : undefined} className={cn("absolute w-max transition-opacity duration-100", !drag && "opacity-0 peer-hover:opacity-100 peer-focus-visible:opacity-100", " max-w-[70%] rounded-[.5em] px-[.7em] py-[.35em] font-medium leading-tight", bad ? "bg-err text-white" : "bg-acc text-ink")}
        style={{ fontSize: W / (W > H ? 56 : 30), top: pc(y > H * .75 ? y - l.size * .85 : y + l.size * 1.2, H), ...(x > W / 2 ? { right: pc(W - x - l.size, W) } : { left: pc(x, W) }) }}>{bad ? bad.why : spot === l.spots[0] ? "Best spot" : "Good spot"}</span>}
    </div>);
}
