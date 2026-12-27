import * as React from "react";
import { useState } from "react";
import { api, attempt, go, loadClips, useS } from "@/store";
import { cva, type VariantProps } from "class-variance-authority";
import * as T from "@radix-ui/react-tooltip";
import { Slot } from "@radix-ui/react-slot";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export const cn = (...i: ClassValue[]) => twMerge(clsx(i));

const v = cva("relative inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-[background,color,box-shadow,transform] duration-150 ease-[var(--ease-out)] active:scale-[.98] disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0", {
  variants: {
    variant: {
      accent: "bg-acc text-ink shadow-[inset_0_1px_0_rgba(255,255,255,.45),0_1px_2px_rgba(0,0,0,.35)] hover:bg-acc-hi",
      light: "bg-white/90 text-[#18191a] shadow-[inset_0_1px_0_rgba(255,255,255,.6),0_1px_2px_rgba(0,0,0,.4)] hover:bg-white",
      control: "bg-s2 text-t1 shadow-[var(--sh-control)] hover:bg-s3", ghost: "text-t2 hover:bg-white/[.06] hover:text-t1" },
    size: { sm: "h-7 rounded-md px-2.5 text-[12px]", md: "h-8 rounded-lg px-3 text-[13px]", lg: "h-9 rounded-lg px-4 text-[13px]", icon: "size-8 rounded-md" } },
  defaultVariants: { variant: "control", size: "md" } });
export function Button({ className, variant, size, asChild, ...p }: React.ComponentProps<"button"> & VariantProps<typeof v> & { asChild?: boolean }) { const C = asChild ? Slot : "button"; return <C className={cn(v({ variant, size }), className)} {...p} />; }

export function Segmented<X extends string>({ value, onChange, items, className, full, label }: { value: X; onChange: (v: X) => void; full?: boolean; className?: string; label: string; items: { value: X; label: string; icon?: React.ReactNode; off?: string }[] }) {
  const i = Math.max(0, items.findIndex((x) => x.value === value));
  return (
    <div role="group" aria-label={label} className={cn("relative grid rounded-[10px] bg-white/[.04] p-0.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,.05)]", full ? "w-full" : "w-max", className)} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      <span className="absolute inset-y-0.5 left-0.5 rounded-[8px] bg-[#2a2b30] shadow-[var(--sh-raised)] transition-transform duration-200 ease-[var(--ease-out)]" style={{ width: `calc((100% - 4px) / ${items.length})`, transform: `translateX(${i * 100}%)` }} />
      {items.map((x) => <button key={x.value} title={x.off} aria-pressed={value === x.value} aria-disabled={x.off ? true : undefined} onClick={() => onChange(x.value)} className={cn("relative z-10 flex h-7 items-center justify-center gap-1.5 px-3 text-[13px] font-medium transition-colors duration-75 aria-disabled:opacity-35", value === x.value ? "text-t1" : "text-t3 hover:text-t2")}>{x.icon}{x.label}</button>)}
    </div>);
}
export function Switch({ on, set, label, hint, off }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string; off?: boolean }) {
  return (
    <button role="switch" aria-checked={on} disabled={off} onClick={() => set(!on)} className="flex w-full items-center gap-3 rounded-lg py-1 text-left disabled:opacity-40">
      <span className="flex-1"><span className="block text-[13px] text-t1">{label}</span>{hint && <span className="mt-0.5 block text-[12px] leading-snug text-t3">{hint}</span>}</span>
      <span className={cn("relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors duration-150", on ? "bg-acc" : "bg-white/[.14]")}><span className={cn("absolute left-0 top-[2px] size-[14px] rounded-full shadow-[0_1px_2px_rgba(0,0,0,.4)] transition-transform duration-150 ease-[var(--ease-out)]", on ? "translate-x-[14px] bg-ink" : "translate-x-[2px] bg-white")} /></span>
    </button>);
}
export function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  return <T.Root delayDuration={250}><T.Trigger asChild>{children}</T.Trigger><T.Portal><T.Content sideOffset={6} className="z-50 max-w-60 rounded-md bg-[rgba(28,29,33,.94)] px-2 py-1 text-[12px] text-t1 shadow-[var(--sh-hud)]">{label}</T.Content></T.Portal></T.Root>;
}
export const TipProvider = T.Provider;
export const H = ({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) => <div className="mb-3 flex items-center justify-between"><h3 className="text-[14px] font-medium text-t1">{children}</h3>{side}</div>;
export function Mark({ size = 24 }: { size?: number }) { // a word, and the head in front of it
  return <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden><rect x="1" y="4.5" width="20" height="7.5" rx="2.2" fill="#FFE04A" /><path d="M4.8 20.5c0-3.7 2.2-5.4 6.2-5.4s6.2 1.7 6.2 5.4z" fill="#f5f5f7" /><circle cx="11" cy="10.3" r="4.4" fill="#f5f5f7" stroke="#0a0b0d" strokeWidth="1.6" /></svg>;
}
export function Copy({ text, label }: { text: string; label: string }) {
  const [ok, set] = React.useState(false);
  return <Button size="sm" onClick={async () => { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 1600); }}>{ok ? "Copied" : label}</Button>;
}

// The clip goes to the Mac's Trash; finished videos stay.
export function Remove({ id, label, ask }: { id: string; label: string; ask?: boolean }) {
  const [sure, setSure] = useState(!ask), gone = async () => { if (await attempt(() => api(`/api/clips/${id}`, "DELETE"))) { go("/"); loadClips(); } };
  return sure ? <div className="flex items-center justify-center gap-2">{ask && <span className="mr-auto text-[12px] leading-snug text-t3">It moves to the Trash. Finished videos stay.</span>}{ask && <Button size="sm" variant="ghost" onClick={() => setSure(false)}>Keep it</Button>}<Button size={ask ? "sm" : undefined} variant={ask ? "control" : "accent"} onClick={gone}>{ask ? "Remove" : label}</Button></div>
    : <Button variant="ghost" className="w-full text-t3" onClick={() => setSure(true)}>{label}</Button>;
}

// A clip's picture: the original video until it is framed, then the clip itself.
export function Cover({ c }: { c: { id: string; ready?: boolean; video?: string | null } }) {
  const clips = useS((s) => s.clips), [bad, setBad] = useState<unknown>(null); // tried again when the list changes, for a cover that arrives late
  return bad && bad === clips ? null : <img src={`/api/clips/${c.id}/poster?${c.ready ? c.video ?? "cut" : "first"}`} alt="" onError={() => setBad(clips)} className="h-full w-full object-cover" />;
}
