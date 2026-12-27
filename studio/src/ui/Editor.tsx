import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CheckCircle, CircleNotch, DownloadSimple, Export, Pause, Play, SkipBack, SkipForward } from "@phosphor-icons/react";
import { api, attempt, busy, clipId, fmt, go, jobFor, loadClip, look, set, useS, type Clip } from "@/store";
import { check, measure, type Spot } from "@/measure";
import { Button, Copy, Cover, Mark, Remove, Segmented, Tip, cn } from "./kit";
import { Stage, type Player } from "./Stage";
import { Timeline } from "./Timeline";
import { Inspector } from "./Inspector";

export function Editor({ id }: { id: string }) {
  const { clip, rev, setup, platform, jobs, selected } = useS(), player = useRef<Player | null>(null), [time, setTime] = useState(0), [playing, setPlaying] = useState(false), [spots, setSpots] = useState<Spot[] | null>(null);
  useEffect(() => { loadClip(id); setTime(0); return () => set({ clip: null }); }, [id]);
  const c = clip?.id === id ? clip : null, p = setup?.platforms.find((x) => x.id === platform);
  const seek = useCallback((t: number) => { player.current?.seek(Math.max(0, t)); setTime(Math.max(0, t)); }, []);
  const toggle = useCallback(() => { const v = player.current; if (!v) return; if (v.paused) { if (v.currentTime >= (v.duration || 1e9) - .1) v.seek(0); v.play(); } else v.pause(); }, []);
  const step = useCallback((d: number) => { player.current?.pause(); seek((player.current?.currentTime ?? 0) + d / 30); }, [seek]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest("input,textarea,select") || e.metaKey || e.ctrlKey) return;
    if (e.code === "Space" || e.key === "k") { e.preventDefault(); toggle(); } else if (e.key === "ArrowLeft") { e.preventDefault(); step(e.shiftKey ? -15 : -1); } else if (e.key === "ArrowRight") { e.preventDefault(); step(e.shiftKey ? 15 : 1); } else if (e.key === "Escape") set({ selected: null }); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [toggle, step]);

  // measure once per change, then compare with whichever app is being previewed
  useEffect(() => { if (!c?.page) { setSpots(null); return; } let dead = false; setSpots(null); const cut = c.format === "wide" ? `${c.style}-wide` : c.style;
    const t = setTimeout(() => measure(`/page/${c.id}/${cut}/index.html?m=${rev}`, c.page!, c.words).then((s) => !dead && setSpots(s)).catch(() => !dead && setSpots([])), 250); return () => { dead = true; clearTimeout(t); }; }, [c?.id, rev]);
  const issues = useMemo(() => (spots && p ? check(spots, p, c!.format) : []), [spots, p, c?.format]);
  // so Claude can be asked to change "this"
  useEffect(() => { if (!c) return; const b = c.page?.blocks.find((x) => x.g === selected), t = setTimeout(() => api("/api/view", "POST", { clip: c.id, style: c.style, format: c.format, time: +time.toFixed(2), playing, selected: b ?? null, platform: p?.name ?? "none" }).catch(() => {}), 300); return () => clearTimeout(t); }, [c?.id, c?.style, c?.format, playing ? 0 : Math.round(time * 10), playing, selected, p?.id]);
  useEffect(() => { if (c && p && spots) api("/api/fit", "POST", { platform: p.name, covered: issues }).catch(() => {}); }, [issues, p?.id]);

  if (!c) return <Shell><div className="grid flex-1 place-items-center"><CircleNotch size={22} className="animate-spin text-t3" /></div></Shell>;
  const plats = setup?.platforms ?? [];
  function pick(pid: string) { // the clip is shown in the app's own shape; only when there is no such version it gets bars
    set({ platform: pid }); const w = useS.getState().want, to = w?.id === c!.id ? w : c!; // a version on its way counts, so going back stops it
    const q = plats.find((x) => x.id === pid), v = q && c!.versions.find((x) => x.style === to.style && x.format === q.format);
    if (q && v && !v.why && q.format !== to.format) look(c!.id, to.style, q.format);
  }
  const job = jobFor(jobs, c.id), ex = jobFor(jobs, c.id, "export"), v = c.versions.find((x) => x.style === c.style && x.format === c.format), done = v?.render;
  return (
    <Shell title={<><span className="text-t1">{c.title}</span>{c.speaker && <span className="text-t3">, {c.speaker}</span>}</>} right={c.page && <>
      {done && !done.stale && !busy(ex) ? <Button asChild variant="accent" size="md" className="px-3.5"><a href={`${done.url}&save`} download><DownloadSimple size={15} weight="bold" />Download<span className="font-normal opacity-60 tnum">{(done.size / 1e6).toFixed(0)} MB</span></a></Button>
        : <Button variant="accent" className="px-3.5" disabled={busy(ex)} onClick={() => attempt(() => api(`/api/clips/${c.id}/export`, "POST", {}))}>{busy(ex) ? <CircleNotch size={15} className="animate-spin" /> : <Export size={15} weight="bold" />}{busy(ex) ? ex!.step : done ? "Export again" : "Export"}</Button>}</>}>
      {!c.page ? <Waiting clip={c} job={job} /> : <>
        <main className="flex min-h-0 flex-1 gap-3 p-3 pt-0 max-[880px]:flex-col max-[880px]:overflow-y-auto">
          <div className="flex min-w-0 flex-1 flex-col max-[880px]:h-full max-[880px]:min-h-[380px] max-[880px]:flex-none">
            <div className="flex h-12 shrink-0 items-center justify-center max-[880px]:justify-start max-[880px]:overflow-x-auto"><Segmented label="Preview as" value={platform} onChange={pick} items={[{ value: "none", label: "Clip only" }, ...plats.map((x) => ({ value: x.id, label: x.name }))]} /></div>
            <Stage clip={c} rev={rev} platform={p} player={player} onTime={setTime} onPlay={setPlaying} toggle={toggle} time={time} />
            <div className="flex h-14 shrink-0 items-center justify-center gap-3">
              <span className="w-[72px] text-right text-[13px] text-t1 tnum">{fmt(time)}</span>
              <Tip label="Back one frame (←)"><Button variant="ghost" size="icon" aria-label="Back one frame" onClick={() => step(-1)}><SkipBack size={17} /></Button></Tip>
              <Tip label={playing ? "Pause (Space)" : "Play (Space)"}><button aria-label={playing ? "Pause" : "Play"} onClick={toggle} className="grid size-9 place-items-center rounded-full text-t1 shadow-[inset_0_0_0_1.5px_rgba(245,245,247,.85)] transition-[transform,background] duration-150 hover:bg-white/[.06] active:scale-95">{playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}</button></Tip>
              <Tip label="Forward one frame (→)"><Button variant="ghost" size="icon" aria-label="Forward one frame" onClick={() => step(1)}><SkipForward size={17} /></Button></Tip>
              <span className="w-[72px] text-[13px] text-t3 tnum">{fmt(c.duration)}</span>
            </div>
          </div>
          <Inspector clip={c} time={time} platform={p} issues={issues} checking={!spots} seek={seek} />
        </main>
        <Timeline clip={c} time={time} seek={seek} issues={issues} /></>}
    </Shell>);
}
function Waiting({ clip, job }: { clip: Clip; job?: any }) {
  const b = busy(job), ready = clip.words.length > 0 && !b;
  return <div className="grid flex-1 place-items-center px-6"><div className="pop max-w-md text-center">
    {b && <div className="mx-auto mb-6 aspect-[9/16] w-[200px] overflow-hidden rounded-[14px] bg-s1 shadow-[var(--sh-video)]"><Cover c={clip} /></div>}
    <h2 className="text-[26px] font-semibold tracking-[-.025em]">{b ? <span className="inline-flex items-center gap-2.5 text-[20px]"><CircleNotch size={20} className="shrink-0 animate-spin text-acc" />{job.step}</span> : job?.state === "failed" ? "That did not work" : "Ready for its words"}</h2>
    <p className="mt-2.5 text-[14px] leading-relaxed text-t3">{b ? "This takes a minute or two. You can leave this page: it keeps going, and the top bar shows how far it is." : job?.state === "failed" ? job.error : "The clip is cut and the speaker is cut out. This style needs your AI agent to lay out the words."}</p>
    {!b && job?.state === "failed" && <div className="mt-6"><Remove id={clip.id} label="Remove it and start again" /></div>}
    {ready && job?.state !== "failed" && <div className="mt-5"><Copy label="Copy the message for your agent" text={`Plan the clip "${clip.id}" in Clip Finisher.`} /></div>}
    {ready && <p className="mt-6 rounded-xl bg-s1 p-4 text-left text-[13px] leading-relaxed text-t2 ring-line">{clip.words.map((w) => w.w).join(" ")}</p>}
  </div></div>;
}
// What is being made, on every page except that clip's own, and what became ready while you were elsewhere.
function Working() {
  const { jobs, clips, path, ready } = useS(), here = clipId(path), on = Object.values(jobs).filter((j) => busy(j) && j.clip !== here).sort((a, b) => a.started - b.started), j = on[0], done = ready.filter((x) => x !== here && clips?.some((c) => c.id === x)).at(-1);
  const name = (id: string) => clips?.find((c) => c.id === id)?.title ?? "New clip", open = j?.clip ?? done; if (!open) return null;
  return <button onClick={() => (clips?.some((c) => c.id === open) ? go(`/clip/${open}`) : undefined)} title={j ? `${name(open)}: ${j.step}` : `Open ${name(open)}`} className="pop flex h-8 min-w-0 max-w-[260px] items-center gap-2 rounded-lg bg-white/[.06] px-3 text-[12px] hover:bg-white/[.1] max-[880px]:max-w-[150px]">
    {j ? <CircleNotch size={14} className="shrink-0 animate-spin text-acc" /> : <CheckCircle size={15} weight="fill" className="shrink-0 text-ok" />}<span className="truncate"><span className="font-medium text-t1">{j ? name(open) : `${name(open)} is ready`}</span>{j && <span className="text-t3"> {j.step}</span>}</span>{on.length > 1 && <span className="shrink-0 text-t3 tnum">+{on.length - 1}</span>}</button>;
}
export function Shell({ title, middle, right, children }: { title?: React.ReactNode; middle?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex h-full flex-col"><header className={cn("relative h-12 shrink-0 items-center px-4", title ? "grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] max-[880px]:flex" : "flex")}>
    <button onClick={() => go("/")} className="flex items-center gap-2 justify-self-start rounded-md py-1 pr-2">{title ? <ArrowLeft size={15} className="text-t3" /> : null}<Mark /><span className="text-[13px] font-semibold tracking-[-.01em]">Clip Finisher</span></button>
    {middle && <div className="absolute left-1/2 -translate-x-1/2">{middle}</div>}{title && <div className="truncate px-3 text-[13px] font-medium max-[880px]:hidden">{title}</div>}<div className="ml-auto flex min-w-0 items-center gap-2"><Working />{right}</div></header>{children}</div>;
}
