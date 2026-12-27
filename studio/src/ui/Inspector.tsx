import { useEffect, useRef, useState } from "react";
import { CheckCircle, LockSimple, WarningCircle, CircleNotch, X, UploadSimple } from "@phosphor-icons/react";
import { api, attempt, busy, fmt, jobFor, mmss, loadClip, look as showLook, set, useS, type Clip, type Format, type Platform } from "@/store";
import type { Issue } from "@/measure";
import { Button, H, Remove, Segmented, Switch, cn } from "./kit";
import { label } from "./Timeline";
import { appsFor, judge, logoOf } from "@/logo";

const INK = ["poster", "gallery", "chrome", "clean", "bubble"]; // no colour of their own to change
const KIND = { big: "Big word", words: "Caption", visual: "Visual" };

export function Inspector({ clip, time, platform, issues, checking, seek }: { clip: Clip; time: number; platform?: Platform; issues: Issue[]; checking: boolean; seek: (t: number) => void }) {
  const { setup, selected, jobs, want } = useS(), block = clip.page?.blocks.find((b) => b.g === selected), look = jobFor(jobs, clip.id, "look");
  const change = (body: object) => attempt(() => api(`/api/clips/${clip.id}`, "PATCH", body)), next = want?.id === clip.id ? want : clip, going = next === want ? setup?.styles.find((s) => s.id === want.style) : undefined, show = (style: string, format: Format) => showLook(clip.id, style, format);
  const over = clip.duration > 61 ? `This clip is ${Math.round(clip.duration)} seconds. Pro styles cut the speaker out of the video, and that works up to one minute.` : "";
  const [shut, setShut] = useState(""), brand = setup?.brands.find((b) => b.id === clip.brand), can = (s: string, f: Format) => clip.versions.find((v) => v.style === s && v.format === f), here = setup?.styles.find((s) => s.id === clip.style);
  return (
    <aside className="flex w-[320px] shrink-0 flex-col overflow-hidden rounded-[20px] max-[880px]:w-full bg-s1 shadow-[var(--sh-card)]">
      <div className="flex-1 space-y-7 overflow-y-auto p-5">
        {block && <section className="pop" key={block.g}>
          <H side={<button aria-label="Close" onClick={() => set({ selected: null })} className="grid size-6 place-items-center rounded-md text-t3 hover:bg-white/[.06] hover:text-t1"><X size={13} /></button>}>{KIND[block.lane]}<span className="ml-2 text-[12px] font-normal text-t3 tnum">{fmt(block.s)} to {fmt(block.e)}</span></H>
          {block.words.length > 0 && block.lane !== "visual" ? <Words key={block.words.join() + clip.id} clip={clip} list={block.words} time={time} seek={seek} /> : <p className="rounded-lg bg-black/30 px-3 py-2.5 text-[13px] text-t2 ring-line">{label(block)}</p>}
        </section>}
        {!!clip.cuts?.length && !block && <p className="flex items-start gap-2 text-[12px] leading-snug text-t2"><WarningCircle size={16} weight="fill" className="shrink-0 text-warn" />The camera changes at {clip.cuts.slice(0, 4).map(mmss).join(", ")} in the original video. Clips look best inside one shot of one person.</p>}
        {!block && clip.people?.some((p) => p.people.length > 1) && <People clip={clip} time={time} seek={seek} />}
        {platform && <section>
          <H side={checking ? <CircleNotch size={15} className="animate-spin text-t3" /> : undefined}>Fits on {platform.name}?</H>
          {platform.format !== clip.format && <p className="mb-2.5 text-[12px] leading-snug text-t3">{next.format === platform.format ? `Getting the ${platform.format === "wide" ? "16:9" : "9:16"} version ready. It replaces this in a few seconds.` : !here?.wide ? `${here?.name} has no 16:9 version yet, so you see the 9:16 clip with black bars. In 16:9: ${setup?.styles.filter((s) => s.wide).map((s) => s.name).join(", ")}.` : `${can(clip.style, "wide")?.why ?? ""} So you see the 9:16 clip with black bars.`}</p>}
          {!checking && !issues.length && <p className="flex items-center gap-2 text-[13px] text-t2"><CheckCircle size={17} weight="fill" className="text-ok" />Yes. Nothing you need to read is covered.</p>}
          <div className="space-y-1">{issues.slice(0, 7).map((i, n) => <button key={n} onClick={() => { set({ selected: i.g }); seek(i.t + .5); }} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/[.05]"><WarningCircle size={16} weight="fill" className={cn("mt-0.5 shrink-0", i.edge ? "text-warn" : "text-err")} /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] text-t1">{i.text}</span><span className="block text-[12px] text-t3">{i.what}</span></span><span className="text-[12px] text-t4 tnum">{fmt(i.t)}</span></button>)}
            {issues.length > 7 && <p className="px-2 text-[12px] text-t3">and {issues.length - 7} more</p>}</div>
          <div className="mt-3"><Switch on={useS.getState().zones} set={(zones) => set({ zones })} label="Show what the app covers" hint="Approximate. Apps move their buttons often." /></div>
        </section>}
        <section><H side={<span className="text-[12px] text-t3">{here?.feel}</span>}>Style</H>
          {([["Free", "Words only, or words with pictures", (s) => !s.cutout], ["Pro", "Words behind the speaker, up to one minute", (s) => !!s.cutout]] as [string, string, (s: { cutout?: boolean }) => boolean][]).map(([name, about, mine], n) => <div key={name} className={n ? "mt-5" : ""}><p className="mb-2 flex items-baseline justify-between gap-2 text-[12px]"><span className="font-medium text-t1">{name}</span><span className="truncate text-t3">{about}</span></p>
          <div className="grid grid-cols-3 gap-2">{setup?.styles.filter(mine).map((s) => { const shape: Format = s.wide ? next.format : "tall", off = !s.locked && !!can(s.id, shape)?.why, on = next.style === s.id, wait = on && !!going;
            return <button key={s.id} disabled={off} aria-pressed={on} onClick={() => { setShut(s.locked ? s.name : ""); if (!s.locked) show(s.id, shape); }} title={s.locked ? `${s.about}. Part of Pro.` : shape === next.format ? s.about : `${s.about}. Shown in 9:16.`} className={cn("group relative overflow-hidden rounded-[10px] bg-s2 text-left transition-shadow", on ? "shadow-[0_0_0_2px_var(--color-acc)]" : "ring-line hover:shadow-[0_0_0_1px_rgba(255,255,255,.3)]", off && "opacity-35")}>
              <img src={`/styles/${s.id}.jpg`} alt="" className={cn("aspect-[4/5] w-full object-cover", s.words ? "object-center" : "object-[50%_25%]", s.locked && "opacity-45")} />{s.locked && <span className="absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-black/70 text-t1"><LockSimple size={11} weight="fill" /></span>}<span className={cn("block truncate px-2 py-1.5 text-[12px] font-medium", on ? "text-acc" : "text-t2")}>{s.name}</span>{shape !== next.format && <span className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-t1">9:16</span>}{wait && <><span className="absolute inset-0 bg-black/55" /><CircleNotch size={20} className="absolute left-1/2 top-[38%] -translate-x-1/2 animate-spin text-acc" /></>}</button>; })}</div></div>)}
          {over && <p className="mt-2.5 text-[12px] leading-snug text-t2">{over}</p>}
          {shut ? <p className="mt-2.5 text-[12px] leading-snug text-t2">{shut} is part of Pro: it cuts the speaker out of the video so words can stand behind them. The styles above it are free.</p> : null}
          {busy(look) && going && <p className="mt-2.5 text-[12px] text-t3">{look!.step.startsWith("Waiting for") ? `${look!.step}. ${going.name} is next.` : `Getting ${going.name} ready. The first time takes about ten seconds.`}</p>}
          {look?.state === "failed" && <p className="mt-2.5 text-[12px] text-err">{look.error}</p>}
          <div className="mt-4"><Segmented full label="Shape" value={next.format} onChange={(f) => { if (f !== next.format) show(next.style, f); }} items={[{ value: "tall", label: "9:16" }, { value: "wide", label: "16:9", off: here?.wide ? undefined : `${here?.name} is 9:16 only for now` }]} /></div>
        </section>
        {clip.page?.blocks.some((b) => b.lane === "visual") && setup && <section><H side={<span className="text-[12px] text-t3">{clip.palette ? (clip.palette === "brand" ? "Your brand" : setup.palettes.palettes.find((p) => p.id === clip.palette)?.name) : clip.brand_colors && brand ? "Your brand" : "Matches the style"}</span>}>Pictures</H>
          <div className="flex flex-wrap gap-2">{[{ id: "", name: "Match the style or brand", colors: [] as string[] }, ...(brand ? [{ id: "brand", name: "Your brand", colors: [brand.accent, brand.accent, brand.accent] }] : []), ...setup.palettes.palettes].map((p) => { const on = (clip.palette ?? "") === p.id;
            return <button key={p.id} aria-label={p.name} title={p.name} aria-pressed={on} onClick={() => change({ palette: p.id })} className={cn("relative size-8 overflow-hidden rounded-full transition-shadow", on ? "shadow-[0_0_0_2px_var(--color-s1),0_0_0_4px_var(--color-acc)]" : "hover:shadow-[0_0_0_2px_rgba(255,255,255,.3)]", !p.colors.length && "bg-s3 text-[10px] font-medium text-t2")} style={p.colors.length ? { background: `conic-gradient(${p.colors[0]} 0 50%, ${p.colors[1]} 0 77%, ${p.colors[2]} 0)` } : undefined}>{p.colors.length ? "" : "Auto"}</button>; })}</div>
          {!!clip.drawings?.length && <div className="mt-3 grid grid-cols-2 gap-1.5">{[{ id: "", name: "Sticker" }, ...setup.drawings.filter((d) => clip.drawings!.includes(d.id))].map((d) => { const on = (clip.drawing ?? "") === d.id; return <button key={d.id} aria-pressed={on} onClick={() => change({ drawing: d.id })} className={cn("rounded-lg px-3 py-2 text-left text-[12.5px] font-medium", on ? "bg-s3 text-acc shadow-[0_0_0_1.5px_var(--color-acc)]" : "bg-s2 text-t2 ring-line hover:text-t1")}>{d.name}</button>; })}</div>}</section>}
        {!!setup?.music.length && <section><H side={<span className="text-[12px] text-t3">Quiet, under the voice</span>}>Music</H>
          <div className="grid grid-cols-2 gap-1.5">{[{ id: "", name: "No music", about: "Voice only" }, ...setup.music].map((m) => { const on = (clip.music ?? "") === m.id; return <button key={m.id} title={m.about} aria-pressed={on} onClick={() => change({ music: m.id })} className={cn("rounded-lg px-3 py-2 text-left text-[12.5px] font-medium", on ? "bg-s3 text-acc shadow-[0_0_0_1.5px_var(--color-acc)]" : "bg-s2 text-t2 ring-line hover:text-t1")}>{m.name}</button>; })}</div></section>}
        <section><H>Brand</H>
          <div className="flex items-center gap-2.5">
            {brand?.logo ? <img src={`/brand/${brand.id}/${brand.logo}?`} alt="" className="size-9 rounded-[10px]" /> : <span className="size-9 rounded-[10px]" style={{ background: brand?.accent ?? "#26272c" }} />}
            <select aria-label="Brand" value={clip.brand ?? ""} onChange={(e) => change({ brand: e.target.value })} className="field h-9 min-w-0 flex-1 rounded-lg bg-black/40 px-2.5 text-[13px]"><option value="">No brand</option>{setup?.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </div>
          {brand && <div className="mt-3 space-y-2"><Switch on={!!clip.brand_logo} off={!brand.logo} set={(v) => change({ brand_logo: v })} label="Show the logo" /><LogoSpots clip={clip} />
            <Switch on={!!clip.brand_colors} off={INK.includes(clip.style)} set={(v) => change({ brand_colors: v })} label="Use the brand colour" hint={INK.includes(clip.style) ? "This style keeps its own colours" : undefined} />
            <BrandEdit key={brand.id} brand={brand} onDone={() => loadClip(clip.id)} /></div>}
        </section>
        <section className="pb-2"><Remove id={clip.id} label="Remove clip" ask /></section>
      </div>
    </aside>);
}
// Clips with several people: who is on screen when, and a click to change it. Never two at once.
function People({ clip, time, seek }: { clip: Clip; time: number; seek: (t: number) => void }) {
  const job = jobFor(useS((s) => s.jobs), clip.id, "people"), going = busy(job), parts = clip.people!.filter((p) => p.people.length > 1);
  return <section><H side={going ? <CircleNotch size={15} className="animate-spin text-t3" /> : undefined}>Who is on screen</H>
    <div className="space-y-1.5">{parts.map((p) => <div key={p.part} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2 ring-line", time >= p.s && time < p.e ? "bg-white/[.07]" : "bg-white/[.03]")}>
      <button onClick={() => seek(p.s + .1)} className="min-w-0 flex-1 text-left text-[13px] text-t2 tnum hover:text-t1">{fmt(p.s)} to {fmt(p.e)}{(!p.sure || p.both) && <span className="block text-[12px] text-warn">{p.both ? "Someone else is partly in view" : "Not sure, please check"}</span>}</button>
      {p.people.map((name, k) => { const on = p.shows === k; return <button key={k} disabled={going} aria-pressed={on} aria-label={`Show the person ${name}`} title={on ? "On screen now" : "Show this person"} onClick={() => { if (!on) attempt(() => api(`/api/clips/${clip.id}/people`, "PUT", { picks: [{ part: p.part, person: k }] })); }}
        className={cn("size-11 shrink-0 overflow-hidden rounded-[10px] transition-[box-shadow,opacity]", on ? "shadow-[0_0_0_2px_var(--color-acc)]" : "opacity-55 hover:opacity-100", going && "cursor-wait")}><img src={`/api/clips/${clip.id}/people/${p.part}/${k}`} alt="" className="size-full object-cover" /></button>; })}</div>)}</div>
    <p className={cn("mt-2 text-[12px]", job?.state === "failed" ? "text-err" : "text-t3")}>{job?.state === "failed" ? job.error : going ? `${job!.step}. This takes about a minute.` : "The video shows whoever is talking. Click a face to change it."}</p></section>;
}
function Words({ clip, list, time, seek }: { clip: Clip; list: number[]; time: number; seek: (t: number) => void }) {
  const long = list.length > 24;
  return <><div className={cn("flex flex-wrap gap-1", long && "max-h-44 overflow-y-auto")}>{list.map((i) => { const w = clip.words[i]; if (!w) return null; const now = time >= w.s && time < (clip.words[i + 1]?.s ?? w.e); return (
    <input key={i + w.w} aria-label={`Word ${i + 1}`} defaultValue={w.w} size={Math.max(1, w.w.length)} onFocus={() => seek(w.s + .1)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = w.w; e.currentTarget.blur(); } }}
      onBlur={(e) => { const v = e.target.value.trim(); if (!v) { e.target.value = w.w; return; } if (v !== w.w) attempt(() => api(`/api/clips/${clip.id}/words`, "PATCH", { changes: [{ i, w: v }] })); }}
      className={cn("field h-8 max-w-full rounded-md bg-black/40 px-2 text-[13px] [field-sizing:content]", now && "text-acc")} />); })}</div><p className="mt-2 text-[12px] text-t3">Fix a spelling here. The sound stays as it is.</p></>;
}
function LogoSpots({ clip }: { clip: Clip }) {
  const l = logoOf(clip), apps = appsFor(useS((s) => s.setup?.platforms) ?? [], clip.format); if (!l) return null;
  const bad = judge(l, l.x, l.y, apps, clip.page!.width, clip.page!.height), put = (body: object) => attempt(() => api(`/api/clips/${clip.id}/logo`, "PUT", body));
  return <div className="pb-2 pt-0.5">
    <p className={cn("flex items-start gap-1.5 text-[12px] leading-snug", bad ? "text-err" : "text-t3")}>{bad ? <><WarningCircle size={15} weight="fill" className="shrink-0" />{bad.why}</> : "Drag it in the player, or pick a clear spot."}</p>
    <div className="mt-2 flex flex-wrap gap-1.5">{l.spots.filter((q) => q.clear).map((q, i) => { const on = q.x === l.x && q.y === l.y; return <button key={q.name} aria-pressed={on} onClick={() => put(i ? { x: q.x, y: q.y } : { spot: "best" })} className={cn("h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors", on ? "bg-acc text-ink" : "bg-s2 text-t2 shadow-[var(--sh-control)] hover:bg-s3 hover:text-t1")}>{q.name[0].toUpperCase() + q.name.slice(1)}{i === 0 && <span className="ml-1.5 opacity-60">Best</span>}</button>; })}</div></div>;
}
function BrandEdit({ brand, onDone }: { brand: { id: string; name: string; accent: string }; onDone: () => void }) {
  const file = useRef<HTMLInputElement>(null), [c, setC] = useState(brand.accent); useEffect(() => setC(brand.accent), [brand.accent]);
  const save = async (accent: string) => { if (accent === brand.accent) return; await attempt(() => api(`/api/brands/${brand.id}`, "PUT", { name: brand.name, accent })); await attempt(() => api(`/api/clips/${useS.getState().clip!.id}`, "PATCH", {})); onDone(); };
  return <div className="flex items-center gap-2 pt-1"><label className="flex h-8 flex-1 items-center gap-2 rounded-lg bg-s2 px-2.5 text-[12px] text-t2 shadow-[var(--sh-control)]"><input type="color" value={c} onChange={(e) => setC(e.target.value)} onBlur={() => save(c)} className="size-5 cursor-pointer appearance-none rounded border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-0" /><span className="font-mono">{c.toUpperCase()}</span></label>
    <Button onClick={() => file.current?.click()}><UploadSimple size={14} />Logo</Button>
    <input ref={file} type="file" accept="image/png" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { await attempt(() => api(`/api/brands/${brand.id}/logo`, "POST", f)); await attempt(() => api(`/api/clips/${useS.getState().clip!.id}`, "PATCH", {})); } }} /></div>;
}
