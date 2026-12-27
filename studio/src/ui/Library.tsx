import { useRef, useState } from "react";
import { CircleNotch, FilmStrip, Plus, X } from "@phosphor-icons/react";
import { api, attempt, busy, go, jobFor, mmss, useS, type Summary } from "@/store";
import { Button, Copy, Cover, Segmented, cn } from "./kit";
import { Shell } from "./Editor";

export const Tabs = ({ on }: { on: "clips" | "pictures" }) => <Segmented label="Library" value={on} onChange={(v) => go(v === "clips" ? "/" : "/pictures")} items={[{ value: "clips", label: "Clips" }, { value: "pictures", label: "Pictures" }]} />;
export function Library() {
  const { clips, setup } = useS(), [add, setAdd] = useState(false);
  return <Shell middle={<Tabs on="clips" />} right={<Button variant="accent" onClick={() => setAdd(true)}><Plus size={14} weight="bold" />New clip</Button>}>
    <main className="min-h-0 flex-1 overflow-y-auto px-8 pb-16 pt-6 max-[880px]:px-4"><div className="mx-auto max-w-[1280px]">
      {clips && !clips.length ? <div className="mx-auto max-w-md pt-[16vh] text-center"><h1 className="text-[44px] font-semibold leading-[1.02] tracking-[-.035em]">Drop in a podcast.<br /><span className="text-t3">Get the clip.</span></h1><p className="mt-4 text-[15px] leading-relaxed text-t3">Add a video here, or ask your AI agent to do it.</p><Button variant="accent" size="lg" className="mt-6" onClick={() => setAdd(true)}>New clip</Button></div>
        : <div className="grid gap-x-4 gap-y-7 [grid-template-columns:repeat(auto-fill,minmax(min(196px,42vw),1fr))]">{clips?.map((c, i) => <Card key={c.id} c={c} i={i} style={setup?.styles.find((s) => s.id === c.style)?.name ?? c.style} />)}</div>}
    </div></main>{add && <New close={() => setAdd(false)} />}</Shell>;
}
function Card({ c, i, style }: { c: Summary; i: number; style: string }) {
  const v = useRef<HTMLVideoElement>(null), [on, setOn] = useState(false), job = useS((s) => jobFor(s.jobs, c.id));
  return <button onClick={() => go(`/clip/${c.id}`)} onPointerEnter={() => setOn(true)} onPointerLeave={() => setOn(false)} className="pop group text-left" style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}>
    <span className="relative block aspect-[9/16] overflow-hidden rounded-[14px] bg-s1 shadow-[var(--sh-video)] transition-transform duration-300 ease-[var(--ease-out)] group-hover:-translate-y-1">
      <Cover c={c} />
      {on && c.video && <video ref={v} src={c.video} muted autoPlay loop playsInline className="absolute inset-0 h-full w-full object-cover" />}
      {busy(job) && <span className="absolute inset-0 flex items-end bg-gradient-to-t from-black/85 via-black/30 to-black/10 p-3"><span className="flex w-full items-center gap-2 text-left text-[12px] leading-snug text-t1"><CircleNotch size={16} className="shrink-0 animate-spin text-acc" />{job.step}</span></span>}
      {!c.ready && job?.state === "failed" && <span className="absolute inset-0 flex items-end bg-gradient-to-t from-black/85 to-transparent p-3 text-[12px] text-warn">That did not work</span>}
      {!!c.duration && !busy(job) && <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white tnum">{mmss(c.duration)}</span>}
    </span>
    <span className="mt-2.5 line-clamp-2 block text-[14px] font-medium leading-snug text-t1">{c.title}</span><span className="mt-0.5 block text-[12px] text-t3">{[c.speaker, style].filter(Boolean).join(", ")}</span></button>;
}
const secs = (t: string) => { const p = t.trim().split(":").map(Number); return p.some(Number.isNaN) || !t.trim() ? NaN : p.reduce((a, b) => a * 60 + b, 0); };
function New({ close }: { close: () => void }) {
  const [f, set] = useState({ source: "", from: "", to: "", title: "" }), [up, setUp] = useState<{ name: string; part: number; seconds?: number } | null>(null), pickFile = useRef<HTMLInputElement>(null), a = secs(f.from), z = secs(f.to), ok = f.source.trim() && f.title.trim() && z - a >= 3 && z - a <= 180;
  const wrong = (f.from.trim() && Number.isNaN(a)) || (f.to.trim() && Number.isNaN(z)) ? "Write times like 12:04." : Number.isNaN(z - a) ? "" : z <= a ? "The end has to come after the start." : z - a < 3 ? "Keep at least three seconds." : z - a > 180 ? "Keep it under three minutes." : "";
  const field = (k: keyof typeof f, label: string, hint: string, cls = "") => <label className={cn("block", cls)}><span className="mb-1.5 block text-[13px] text-t2">{label}</span><input value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} placeholder={hint} autoFocus={k === "source"} className="field h-9 w-full rounded-lg bg-black/40 px-3 text-[13px] placeholder:text-t4" /></label>;
  // the file goes to the studio on this computer, never to the internet
  const take = (file?: File | null) => { if (!file) return; setUp({ name: file.name, part: 0 }); const x = new XMLHttpRequest(), sorry = (error: string) => { setUp(null); useS.setState({ error }); };
    x.upload.onprogress = (e) => setUp({ name: file.name, part: e.total ? e.loaded / e.total : 0 }); x.onerror = () => sorry("The video could not be read. Try again.");
    x.onload = () => { const r = JSON.parse(x.responseText || "{}"); if (x.status !== 200) return sorry(r.error ?? "The video could not be read."); setUp({ name: file.name, part: 1, seconds: r.seconds });
      set((p) => ({ ...p, source: r.path, title: p.title || file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").slice(0, 80), ...(r.seconds <= 180 && { from: "0:00", to: mmss(Math.floor(r.seconds)) }) })); };
    x.open("POST", `/api/uploads?name=${encodeURIComponent(file.name)}`); x.send(file); };
  return <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-6" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === "Escape" && close()}>
    <form role="dialog" aria-label="New clip" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; const r = await attempt(() => api("/api/clips", "POST", { source: f.source.trim(), start: a, end: z, title: f.title.trim() })); if (r) { close(); go(`/clip/${r.id}`); } }} className="pop w-full max-w-[460px] rounded-[20px] bg-s1 p-6 shadow-[var(--sh-hud)]">
      <div className="flex items-start justify-between"><h2 className="text-[20px] font-semibold tracking-[-.02em]">New clip</h2><button type="button" aria-label="Close" onClick={close} className="grid size-7 place-items-center rounded-md text-t3 hover:bg-white/[.06] hover:text-t1"><X size={15} /></button></div>
      <button type="button" onClick={() => pickFile.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]); }} className="field relative mt-5 grid h-24 w-full place-items-center overflow-hidden rounded-xl bg-black/40 px-4 text-[13px] text-t3 hover:text-t1">
        {up && up.part < 1 && <span className="absolute inset-y-0 left-0 bg-white/[.07]" style={{ width: `${up.part * 100}%` }} />}
        <span className="relative grid justify-items-center gap-2"><FilmStrip size={22} />{!up ? "Drop your video here, or choose one" : up.seconds ? <span className="max-w-[360px] truncate text-t1">{up.name}, {mmss(up.seconds)}</span> : `Reading ${Math.round(up.part * 100)}%`}</span></button>
      <input ref={pickFile} type="file" accept="video/*,.mkv" aria-label="Video file" className="sr-only" tabIndex={-1} onChange={(e) => take(e.target.files?.[0])} />
      <div className="mt-4 space-y-4">{!up && field("source", "Or paste a link", "https://www.youtube.com/watch?v=…")}<div className="flex gap-3">{field("from", "Starts at", "12:04", "flex-1")}{field("to", "Ends at", "12:31", "flex-1")}</div>{field("title", "Title", "What the clip says")}</div>
      {wrong && <p role="alert" className="mt-3 text-[12px] text-warn">{wrong}</p>}
      <Button variant="accent" size="lg" className="mt-6 w-full" disabled={!ok}>Cut the clip</Button>
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[.06] pt-4 text-[12px] leading-snug text-t3"><span>Don't know which part? Let your AI agent read it and choose.</span><Copy label="Copy the message" text={`Find the best moments in ${f.source.trim() || "<video link>"} and make clips with Clip Finisher.`} /></div>
    </form></div>;
}
