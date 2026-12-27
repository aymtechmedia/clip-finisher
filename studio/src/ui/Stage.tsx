import { useEffect, useRef, useState } from "react";
import "@hyperframes/player";
import { Heart, ChatCircle, BookmarkSimple, ShareFat, ThumbsUp, ThumbsDown, PaperPlaneTilt, DotsThree, House, MagnifyingGlass, Plus, User, MonitorPlay, Play, SpeakerHigh, GearSix, CornersOut, MusicNotes, Tray, Repeat } from "@phosphor-icons/react";
import { useS, type Clip, type Platform } from "@/store";
import { place } from "@/measure";
import { cn } from "./kit";
import { LogoHandle } from "./LogoHandle";

export type Player = HTMLElement & { play(): void; pause(): void; seek(t: number): void; currentTime: number; paused: boolean; duration: number };
type Props = { clip: Clip; rev: number; platform?: Platform; player: React.RefObject<Player | null>; onTime: (t: number) => void; onPlay: (p: boolean) => void; toggle: () => void; time: number };

// The clip itself, played live from its page: an edit shows without making the video again.
function Film({ clip, rev, player, onTime, onPlay, time }: Pick<Props, "clip" | "rev" | "player" | "onTime" | "onPlay" | "time">) {
  const box = useRef<HTMLDivElement>(null), at = useRef(time), cb = useRef({ onTime, onPlay }); cb.current = { onTime, onPlay }; at.current = time; // the wanted place, even when it was picked while the player was still loading
  const cut = clip.format === "wide" ? `${clip.style}-wide` : clip.style;
  useEffect(() => {
    const p = document.createElement("hyperframes-player") as Player, on = (n: string, f: (e: any) => void) => p.addEventListener(n, f);
    p.setAttribute("src", `/page/${clip.id}/${cut}/index.html?r=${rev}`); p.setAttribute("width", String(clip.page!.width)); p.setAttribute("height", String(clip.page!.height)); p.setAttribute("disable-click-to-play", ""); p.setAttribute("shader-loading", "none");
    const plain = document.createElement("span"); plain.slot = "loading-mark"; p.append(plain); // no logo while loading
    p.style.opacity = "0"; p.style.transition = "opacity .15s"; p.style.position = "absolute"; p.style.inset = "0";
    on("ready", () => { if (p !== box.current?.lastElementChild) return; // a newer one is loading on top: that one takes over
      p.seek(at.current); player.current = p; setTimeout(() => { p.style.opacity = "1"; while (p.previousElementSibling) p.previousElementSibling.remove(); }, 220); }); // only older ones: two that got ready together once removed each other and left the picture black
    on("timeupdate", () => { if (player.current === p) cb.current.onTime(p.currentTime); });
    on("play", () => cb.current.onPlay(true)); on("pause", () => cb.current.onPlay(false)); on("ended", () => cb.current.onPlay(false));
    if (player.current) { try { player.current.pause(); } catch {} } cb.current.onPlay(false);
    box.current!.append(p); // the old one stays underneath until this one is ready, so nothing flashes
  }, [clip.id, cut, rev]);
  useEffect(() => () => { player.current = null; }, []);
  return <div ref={box} className="absolute inset-0 overflow-hidden bg-black" />;
}

function Zones({ p, show }: { p: Platform; show: boolean }) {
  const W = p.format === "wide" ? 1920 : 1080, H = p.format === "wide" ? 1080 : 1920;
  return <div className={cn("pointer-events-none absolute inset-0 transition-opacity duration-200", show ? "opacity-100" : "opacity-0")}>
    {p.zones.map((z) => <span key={z.name} className="absolute" style={{ left: `${(z.x / W) * 100}%`, top: `${(z.y / H) * 100}%`, width: `${(z.w / W) * 100}%`, height: `${(z.h / H) * 100}%`, background: "repeating-linear-gradient(135deg, rgba(255,97,97,.20) 0 6px, rgba(255,97,97,.09) 6px 12px)", boxShadow: "inset 0 0 0 1px rgba(255,97,97,.45)" }} />)}
  </div>;
}

const Rail = ({ items, bottom }: { items: [React.ReactNode, string?][]; bottom: number }) => <div className="absolute right-2 flex w-11 flex-col items-center gap-4 text-white [filter:drop-shadow(0_1px_2px_rgba(0,0,0,.45))]" style={{ bottom }}>{items.map(([i, n], k) => <span key={k} className="flex flex-col items-center gap-0.5 text-[11px] font-semibold">{i}{n}</span>)}</div>;
const Caption = ({ name, text, extra, bottom }: { name: string; text: string; extra?: React.ReactNode; bottom: number }) => <div className="absolute left-3 right-16 text-white [text-shadow:0_1px_3px_rgba(0,0,0,.6)]" style={{ bottom }}><p className="text-[14px] font-semibold">{name}</p><p className="mt-1 line-clamp-2 text-[13px] leading-snug">{text}</p>{extra}</div>;
const Bar = ({ h, children }: { h: number; children: React.ReactNode }) => <div className="absolute inset-x-0 bottom-0 flex items-start justify-around bg-black pt-2 text-white/90" style={{ height: h }}>{children}</div>;
const Status = () => <div className="absolute inset-x-0 top-0 flex h-11 items-center justify-between px-7 pt-2 text-[14px] font-semibold text-white"><span className="tnum">9:41</span><span className="absolute left-1/2 top-2.5 h-[26px] w-[92px] -translate-x-1/2 rounded-full bg-black" /><span className="h-[10px] w-[21px] rounded-[3px] border border-white/60 p-px"><i className="block h-full w-4/5 rounded-[1px] bg-white" /></span></div>;

// A plain drawing of each app's own controls, at roughly the size and place they really have.
function Phone({ p, clip, children }: { p: Platform; clip: Clip; children: React.ReactNode }) {
  const [W, H] = p.screen, bar = H * p.bar, room = H - bar, w = p.fit === "cover" ? (room * 9) / 16 : W, h = p.fit === "cover" ? room : (W * 16) / 9;
  const brand = useS((s) => s.setup?.brands.find((b) => b.id === clip.brand)), name = brand?.name ?? clip.speaker ?? "Your channel", at = "@" + name.toLowerCase().replace(/\s+/g, ""), i = { size: 30, weight: "fill" as const }, b = { size: 23 };
  const face = brand?.logo ? <img src={`/brand/${brand.id}/${brand.logo}`} alt="" className="size-10 rounded-full ring-1 ring-white" /> : <span className="grid size-10 place-items-center rounded-full bg-s3 ring-1 ring-white"><User size={18} /></span>;
  return (
    <div className="relative overflow-hidden rounded-[52px] bg-black" style={{ width: W, height: H }}>
      <div className="absolute overflow-hidden" style={{ width: w, height: h, left: (W - w) / 2, top: room - h }}>{children}</div>
      <div className="pointer-events-none absolute inset-0">
        <Status />
        {p.id === "tiktok" && <>
          <div className="absolute inset-x-0 top-[54px] flex justify-center gap-5 text-[15px] font-semibold text-white/65 [text-shadow:0_1px_3px_rgba(0,0,0,.5)]"><span>Following</span><span className="border-b-2 border-white pb-1 text-white">For You</span><MagnifyingGlass size={21} className="absolute right-4 text-white" /></div>
          <Rail bottom={bar + 74} items={[[face], [<Heart {...i} />, "24K"], [<ChatCircle {...i} />, "312"], [<BookmarkSimple {...i} />, "1,904"], [<ShareFat {...i} />, "880"]]} />
          <Caption bottom={bar + 14} name={name} text={`${clip.title} #podcast`} extra={<p className="mt-1.5 flex items-center gap-1.5 text-[12px]"><MusicNotes size={12} weight="fill" />original sound</p>} />
          <Bar h={bar}><House {...b} weight="fill" /><MonitorPlay {...b} /><span className="grid h-6 w-9 place-items-center rounded-md bg-white text-black"><Plus size={16} weight="bold" /></span><Tray {...b} /><User {...b} /></Bar></>}
        {p.id === "reels" && <>
          <div className="absolute inset-x-4 top-[56px] flex justify-between text-[20px] font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,.5)]"><span>Reels</span></div>
          <Rail bottom={bar + 80} items={[[<Heart size={27} />, "24K"], [<ChatCircle size={27} />, "312"], [<Repeat size={27} />, "95"], [<PaperPlaneTilt size={26} />, "880"], [<DotsThree size={26} weight="bold" />]]} />
          <Caption bottom={bar + 20} name={at.slice(1)} text={clip.title} />
          <Bar h={bar}><House {...b} /><MonitorPlay {...b} weight="fill" /><PaperPlaneTilt {...b} /><MagnifyingGlass {...b} /><User {...b} /></Bar></>}
        {p.id === "shorts" && <>
          <div className="absolute right-4 top-[56px] flex gap-4 text-white"><MagnifyingGlass size={23} /><DotsThree size={23} weight="bold" /></div>
          <Rail bottom={bar + 66} items={[[<ThumbsUp {...i} size={27} />, "24K"], [<ThumbsDown {...i} size={27} />, "Dislike"], [<ChatCircle {...i} size={27} />, "312"], [<ShareFat {...i} size={27} />, "Share"], [<Repeat {...i} size={27} />, "Remix"]]} />
          <Caption bottom={bar + 18} name={at} text={clip.title} />
          <Bar h={bar}><House {...b} /><Play {...b} weight="fill" /><Plus {...b} /><Tray {...b} /><User {...b} /></Bar></>}
      </div>
      <span className="pointer-events-none absolute inset-0 rounded-[52px] shadow-[inset_0_0_0_2px_rgba(255,255,255,.16)]" />
    </div>);
}
function Watch({ clip, time, children }: { clip: Clip; time: number; children: React.ReactNode }) { // YouTube on a computer
  const brand = useS((s) => s.setup?.brands.find((b) => b.id === clip.brand)), pct = clip.duration ? (time / clip.duration) * 100 : 0;
  return (
    <div className="relative" style={{ width: 1280, height: 838 }}>
      <div className="relative overflow-hidden rounded-[14px] bg-black" style={{ width: 1280, height: 720 }}>{children}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-4 pb-3 pt-14 text-white">
          <div className="h-[4px] rounded-full bg-white/30"><div className="h-full rounded-full bg-[#ff0033]" style={{ width: `${pct}%` }} /></div>
          <div className="mt-3 flex items-center gap-5"><Play size={24} weight="fill" /><SpeakerHigh size={23} /><span className="text-[15px] tnum">{Math.floor(time / 60)}:{String(Math.floor(time % 60)).padStart(2, "0")} / {Math.floor(clip.duration / 60)}:{String(Math.round(clip.duration % 60)).padStart(2, "0")}</span><span className="ml-auto flex gap-5"><GearSix size={23} /><CornersOut size={23} /></span></div>
        </div></div>
      <p className="mt-4 text-[24px] font-semibold tracking-[-.01em]">{clip.title}</p>
      <div className="mt-2.5 flex items-center gap-3 text-[16px]">{brand?.logo && <img src={`/brand/${brand.id}/${brand.logo}`} alt="" className="size-10 rounded-full" />}<span className="font-medium">{brand?.name ?? "Your channel"}</span><span className="rounded-full bg-white px-4 py-1.5 text-[14px] font-medium text-black">Subscribe</span></div>
    </div>);
}

export function Stage(q: Props) {
  const wrap = useRef<HTMLDivElement>(null), [room, setRoom] = useState({ w: 0, h: 0 }), zones = useS((s) => s.zones);
  useEffect(() => { const el = wrap.current!, ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  const p = q.platform, wide = q.clip.format === "wide";
  const size: [number, number] = p ? (p.id === "youtube" ? [1280, 838] : p.screen) : wide ? [1920, 1080] : [1080, 1920], k = Math.min(room.w / size[0], room.h / size[1]) || 0;
  const doc = () => { try { return q.player.current?.shadowRoot?.querySelector("iframe")?.contentDocument ?? null; } catch { return null; } };
  const at = p ? place(p, q.clip.format) : { k: 1, x: 0, y: 0 }, [cw, ch] = wide ? [1920, 1080] : [1080, 1920], [aw, ah] = (p ? p.format === "wide" : wide) ? [1920, 1080] : [1080, 1920], pc = (v: number, of: number) => `${(v / of) * 100}%`;
  const film = <><div className="absolute" style={{ left: pc(at.x, aw), top: pc(at.y, ah), width: pc(cw * at.k, aw), height: pc(ch * at.k, ah) }}><Film {...q} /><button aria-label="Play or pause" onClick={q.toggle} className="absolute inset-0" /><LogoHandle clip={q.clip} page={doc} /></div>{p && <Zones p={p} show={zones} />}</>;
  return (
    <div ref={wrap} className="relative min-h-0 min-w-0 flex-1">
      <div className="absolute left-1/2 top-1/2" style={{ width: size[0] * k, height: size[1] * k, transform: "translate(-50%,-50%)" }}>
        <div key={p?.id ?? "none"} style={{ width: size[0], height: size[1], transform: `scale(${k})`, transformOrigin: "0 0" }}>
          {!p ? <div className="relative h-full w-full overflow-hidden shadow-[var(--sh-video)]" style={{ borderRadius: 12 / (k || 1) }}>{film}</div> : p.id === "youtube" ? <Watch clip={q.clip} time={q.time}>{film}</Watch> : <Phone p={p} clip={q.clip}>{film}</Phone>}
        </div>
      </div>
    </div>);
}
