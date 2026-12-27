import { useEffect, useRef, useState } from "react";
import { CircleNotch, ImageSquare, LockSimple, MagnifyingGlass, Plus, Trash, X } from "@phosphor-icons/react";
import { api, attempt, set, useS } from "@/store";
import { Button, Segmented, Tip, cn } from "./kit";
import { Shell } from "./Editor";
import { Tabs } from "./Library";

type Pic = { id: string; name: string; group: string; tags: string[]; tier: string; kb?: number; locked: boolean };
const cap = (s: string) => (s === "mine" ? "Yours" : s[0].toUpperCase() + s.slice(1));
export function Pictures() {
  const [q, setQ] = useState(""), [group, setGroup] = useState(""), [r, setR] = useState<{ pictures: Pic[]; total: number; pro: boolean; groups: string[] } | null>(null), [add, setAdd] = useState(false), rev = useS((s) => s.pics);
  useEffect(() => { let dead = false; const t = setTimeout(() => attempt(async () => { const x = await api(`/api/pictures?q=${encodeURIComponent(q)}&group=${group}`); if (!dead) setR(x); }), q ? 140 : 0); return () => { dead = true; clearTimeout(t); }; }, [q, group, rev]);
  return <Shell middle={<Tabs on="pictures" />} right={<Button variant="accent" onClick={() => setAdd(true)}><Plus size={14} weight="bold" />Add yours</Button>}>
    <main className="min-h-0 flex-1 overflow-y-auto px-8 pb-16 pt-4 max-[880px]:px-4"><div className="mx-auto max-w-[1080px]">
      <label className="field mx-auto flex h-11 max-w-[480px] items-center gap-2.5 rounded-xl bg-black/40 px-3.5 text-t3"><MagnifyingGlass size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search pictures" placeholder={`Search ${r?.total ?? ""} pictures, like money or brain`} className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-t1 outline-none placeholder:text-t4" /></label>
      <div role="group" aria-label="Group" className="mt-4 flex flex-wrap justify-center gap-1.5">{["", ...(r?.groups ?? [])].map((g) => <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)} className={cn("h-7 rounded-full px-3 text-[12px] font-medium transition-colors", g === group ? "bg-white/90 text-[#18191a]" : "text-t3 hover:bg-white/[.06] hover:text-t1")}>{g ? cap(g) : "All"}</button>)}</div>
      <div className="mt-6 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(128px,1fr))]">{r?.pictures.map((p) => <figure key={p.id} className="group relative rounded-[14px] bg-[#f4f1e9] p-3 pb-2.5 text-center">
        <img src={`/thumb/${p.id}`} alt="" loading="lazy" className={cn("mx-auto aspect-square w-full max-w-[112px] object-contain transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-105", p.locked && "opacity-40")} />
        <figcaption className="mt-2 truncate text-[12px] font-medium text-[#2a2c31]">{p.name}</figcaption>
        {p.locked && <Tip label="In the Pro library"><span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-[#1b1f2a] text-white"><LockSimple size={12} weight="fill" /></span></Tip>}
        {p.tier === "mine" && <button aria-label={`Remove ${p.name}`} onClick={() => attempt(async () => { await api(`/api/pictures/${p.id}`, "DELETE"); })} className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-black/10 text-[#2a2c31] opacity-0 transition-opacity hover:bg-black/20 focus-visible:opacity-100 group-hover:opacity-100"><Trash size={12} /></button>}
      </figure>)}</div>
      {r && !r.pictures.length && <div className="pt-16 text-center"><p className="text-[15px] text-t1">{group === "mine" && !q ? "You haven't added any yet" : `Nothing called “${q}” yet`}</p><p className="mt-1.5 text-[13px] text-t3">Add your own picture and it becomes a drawing.</p><Button className="mt-4" onClick={() => setAdd(true)}>Add yours</Button></div>}
    </div></main>{add && <Add close={() => setAdd(false)} />}</Shell>;
}
function Add({ close }: { close: () => void }) {
  const [file, setFile] = useState<File | null>(null), [url, setUrl] = useState(""), [name, setName] = useState(""), [look, setLook] = useState<"flat" | "person">("flat"), [busy, setBusy] = useState(false), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!file) return; const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file]);
  const take = (f?: File | null) => { if (!f) return; if (!f.type.startsWith("image/")) return set({ error: "Choose a picture: PNG, JPG or WebP." }); setFile(f); if (!name) setName(f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").slice(0, 40)); };
  return <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-6" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === "Escape" && close()}>
    <form role="dialog" aria-label="Add a picture" onSubmit={async (e) => { e.preventDefault(); if (!file || !name.trim()) return; setBusy(true); const r = await attempt(() => api(`/api/pictures?name=${encodeURIComponent(name.trim())}&look=${look}`, "POST", file)); setBusy(false); if (r) close(); }} className="pop w-full max-w-[400px] rounded-[20px] bg-s1 p-6 shadow-[var(--sh-hud)]">
      <div className="flex items-start justify-between"><h2 className="text-[20px] font-semibold tracking-[-.02em]">Add a picture</h2><button type="button" aria-label="Close" onClick={close} className="grid size-7 place-items-center rounded-md text-t3 hover:bg-white/[.06] hover:text-t1"><X size={15} /></button></div>
      <button type="button" onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }} className={cn("field mt-5 grid h-44 w-full place-items-center overflow-hidden rounded-xl bg-black/40 text-[13px] text-t3", over && "text-t1")}>
        {url ? <img src={url} alt="" className="h-44 w-full object-contain p-3" /> : <span className="grid justify-items-center gap-2"><ImageSquare size={24} />Drop a picture here, or choose one</span>}</button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Picture file" className="sr-only" tabIndex={-1} onChange={(e) => take(e.target.files?.[0])} />
      <label className="mt-4 block"><span className="mb-1.5 block text-[13px] text-t2">Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Our product" className="field h-9 w-full rounded-lg bg-black/40 px-3 text-[13px] placeholder:text-t4" /></label>
      <div className="mt-4"><span className="mb-1.5 block text-[13px] text-t2">What is it?</span><Segmented full label="What is it?" value={look} onChange={setLook} items={[{ value: "flat", label: "Drawing or object" }, { value: "person", label: "Photo of a person" }]} /></div>
      <Button variant="accent" size="lg" className="mt-6 w-full" disabled={!file || !name.trim() || busy}>{busy ? <><CircleNotch size={15} className="animate-spin" />Drawing it</> : "Turn it into a drawing"}</Button>
    </form></div>;
}
