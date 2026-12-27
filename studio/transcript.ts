// The words of a long video with their times, so Claude can choose the moments by reading. No video is downloaded.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib";
export const YTDLP = existsSync("/opt/homebrew/bin/yt-dlp") ? "/opt/homebrew/bin/yt-dlp" : "yt-dlp";
export type Line = { t: number; text: string };

// YouTube's caption file -> one line about every ten seconds, broken where the speaker pauses or a sentence ends.
export function lines(json: any, every = 10): Line[] {
  const w: Line[] = (json.events ?? []).flatMap((e: any) => (e.segs ?? []).map((s: any) => ({ t: (e.tStartMs + (s.tOffsetMs ?? 0)) / 1000, text: s.utf8 as string }))).filter((x: Line) => x.text.trim());
  const out: Line[] = []; let cur: Line | null = null, last = 0;
  for (const x of w) {
    if (cur && (x.t - cur.t > every * 1.6 || (x.t - cur.t > every * .5 && (x.t - last > .8 || /[.?!]["”]?$/.test(cur.text))))) { out.push(cur); cur = null; }
    if (!cur) cur = { t: +x.t.toFixed(1), text: x.text.trim() }; else cur.text += " " + x.text.trim();
    last = x.t;
  }
  if (cur) out.push(cur); return out;
}
const DIR = join(ROOT, "work", ".transcripts");
export function heard(path: string) { // where the words of a file on this computer are kept
  if (!existsSync(path)) throw new Error(`I can't find the file ${path}`);
  mkdirSync(DIR, { recursive: true }); const st = statSync(path); return join(DIR, `file-${new Bun.CryptoHasher("sha1").update(`${path} ${st.size} ${st.mtimeMs}`).digest("hex").slice(0, 16)}.json`);
}
export async function transcript(url: string) {
  if (!/^https:\/\//.test(url)) throw new Error("Give an https video link. For a file on this computer, say which seconds you want.");
  const key = new Bun.CryptoHasher("sha1").update(url).digest("hex").slice(0, 16), dir = join(ROOT, "work", ".transcripts"), file = join(dir, `${key}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as { title: string; seconds: number; lines: Line[] };
  mkdirSync(dir, { recursive: true });
  const p = Bun.spawn([YTDLP, "--no-playlist", "-q", "--no-warnings", "--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", "en-orig,en", "--sub-format", "json3", "--print", "%(title)s\t%(duration)s", "--no-simulate", "-o", join(dir, key), "--", url], { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  const sub = readdirSync(dir).filter((f) => f.startsWith(key) && f.endsWith(".json3")).sort()[0];
  if (!sub) throw new Error(`This video has no captions I can read.${err ? " " + err.trim().split("\n").pop() : ""}`);
  const [title, sec] = out.trim().split("\n")[0].split("\t"), r = { title, seconds: Number(sec) || 0, lines: lines(JSON.parse(readFileSync(join(dir, sub), "utf8"))) };
  writeFileSync(file, JSON.stringify(r)); return r;
}
