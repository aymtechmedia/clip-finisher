import { create } from "zustand";
import type { Logo } from "./logo";
export type Format = "tall" | "wide";
export type Style = { id: string; words?: boolean; name: string; feel: string; about: string; good: string; needs: string; wide: boolean; cutout?: boolean; locked?: boolean };
export type Zone = { name: string; x: number; y: number; w: number; h: number; first?: boolean };
export type Platform = { id: string; name: string; format: Format; screen: [number, number]; bar: number; fit: "cover" | "contain"; zones: Zone[] };
export type Block = { g: number; lane: "big" | "words" | "visual"; s: number; e: number; text: string; words: number[]; card?: number; type?: string };
export type Version = { style: string; format: Format; built: boolean; why: string | null; render: { url: string; file: string; size: number; stale: boolean } | null };
export type Brand = { id: string; name: string; accent: string; logo?: string };
export type Summary = { id: string; title: string; speaker?: string; show?: string; style: string; format: Format; duration: number; ready: boolean; poster: string; video: string | null; styles: number; created: string };
export type Clip = Omit<Summary, "styles"> & { brand?: string; palette?: string; drawing?: string; music?: string; drawings?: string[]; brand_colors?: boolean; brand_logo?: boolean; words: { w: string; s: number; e: number }[]; plan: any; versions: Version[];
  draft?: boolean; cuts?: number[]; people?: { part: number; s: number; e: number; shows: number | null; sure: boolean; both: boolean; people: string[] }[] | null;
  page: { duration: number; width: number; height: number; accent: string; blocks: Block[]; report: string[]; logo?: Logo | null } | null };
export type Job = { id: string; clip: string; what: string; state: string; step: string; error?: string; started: number; result?: any };

type S = { setup: { pro: boolean; styles: Style[]; palettes: { palettes: { id: string; name: string; ink: string; colors: string[] }[]; styles: Record<string, string> }; drawings: { id: string; name: string }[]; music: { id: string; name: string; about: string }[]; platforms: Platform[]; brands: Brand[] } | null; clips: Summary[] | null; clip: Clip | null; rev: number; pics: number; jobs: Record<string, Job>; path: string; error: string;
  platform: string; zones: boolean; selected: number | null; want: { id: string; style: string; format: Format } | null; ready: string[] };
export const useS = create<S>(() => ({ setup: null, clips: null, clip: null, rev: 0, pics: 0, jobs: {}, path: location.pathname, error: "", platform: "none", zones: true, selected: null, want: null, ready: [] }));
export const set = useS.setState, get = useS.getState;

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const r = await fetch(path, { method, headers: body && !raw ? { "content-type": "application/json" } : {}, body: raw ? body : body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: "The studio stopped answering. Ask your AI agent to open it again." }));
  if (!r.ok) throw new Error((j.error || "Something went wrong").replace(/ \([a-z]+_[a-z]+\)/g, "")); return j; // tool names are for agents, not for people
}
// Run something and show its error in the bar at the bottom instead of losing it.
export async function attempt<T>(f: () => Promise<T>): Promise<T | undefined> { try { return await f(); } catch (e: any) { set({ error: e.message }); } }
export const go = (path: string) => { history.pushState(null, "", path); set({ path, selected: null, ready: get().ready.filter((x) => x !== clipId(path)) }); };
export const clipId = (p: string) => /^\/clip\/([a-z0-9-]+)/.exec(p)?.[1] ?? null;

export const loadSetup = () => attempt(async () => set({ setup: await api("/api/setup") }));
export const loadClips = () => attempt(async () => set({ clips: await api("/api/clips") }));
export const loadJobs = () => attempt(async () => set({ jobs: Object.fromEntries((await api<Job[]>("/api/jobs")).map((j) => [j.id, j])) }));
export async function loadClip(id: string) {
  await attempt(async () => { const c = await api<Clip>(`/api/clips/${id}`); if (clipId(get().path) !== id) return;
    const old = get().clip;
    const same = old && old.id === id && JSON.stringify(old.page) === JSON.stringify(c.page) && JSON.stringify([old.words, old.plan, old.style, old.format, old.brand, old.brand_logo, old.brand_colors, old.draft]) === JSON.stringify([c.words, c.plan, c.style, c.format, c.brand, c.brand_logo, c.brand_colors, c.draft]);
    set({ clip: c, rev: same ? get().rev : get().rev + 1 }); });
}
// Show another style or shape. The choice is marked at once; the picture follows when it is ready, straight away for one that is.
export async function look(id: string, style: string, format: Format) {
  const want = { id, style, format }, mine = () => get().want === want; set({ want });
  const r = await attempt(() => api(`/api/clips/${id}/look`, "POST", { style, format }));
  if (r?.job) set({ jobs: { ...get().jobs, [r.job.id]: get().jobs[r.job.id] ?? r.job } }); else { if (r) await loadClip(id); if (mine()) set({ want: null }); }
  return r;
}
export function listen() {
  const es = new EventSource("/api/events");
  es.onmessage = (m) => { const e = JSON.parse(m.data), id = clipId(get().path);
    if (e.type === "job") { set({ jobs: { ...get().jobs, [e.job.id]: e.job } });
      if (e.job.state === "done" && id !== e.job.clip && /^(new clip|export|trim)/.test(e.job.what)) set({ ready: [...new Set([...get().ready, e.job.clip])] }); const w = get().want;
      if (w && w.id === e.job.clip && e.job.what === `look ${w.style} ${w.format}` && !busy(e.job)) loadClip(w.id).then(() => { if (get().want === w) set({ want: null }); }); }
    if (e.type === "clip") { if (id === e.id) loadClip(e.id); loadClips(); }
    if (e.type === "clips") loadClips(); if (e.type === "setup") loadSetup(); if (e.type === "pictures") set({ pics: get().pics + 1 }); };
  let lost = false; es.onerror = () => { lost = true; };
  es.onopen = () => { if (lost) { lost = false; set({ error: "" }); loadSetup(); loadClips(); loadJobs(); const id = clipId(get().path); if (id) loadClip(id); } };
  window.addEventListener("popstate", () => set({ path: location.pathname, selected: null }));
}
export const jobFor = (jobs: Record<string, Job>, id: string, kind?: string) => Object.values(jobs).filter((j) => j.clip === id && (!kind || j.what.startsWith(kind))).sort((a, b) => b.started - a.started)[0];
export const busy = (j?: Job) => !!j && (j.state === "waiting" || j.state === "working");
export const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
export const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
