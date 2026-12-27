import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/google-sans-flex";
import "@fontsource-variable/geist-mono";
import "./index.css";
import { WarningCircle, X } from "@phosphor-icons/react";
import { clipId, listen, loadClips, loadJobs, loadSetup, set, useS } from "./store";
import { TipProvider } from "./ui/kit";
import { Editor } from "./ui/Editor";
import { Library } from "./ui/Library";
import { Pictures } from "./ui/Pictures";
function App() {
  const path = useS((s) => s.path), error = useS((s) => s.error), id = clipId(path);
  useEffect(() => { loadSetup(); loadClips(); loadJobs(); listen(); }, []);
  return <TipProvider>{id ? <Editor id={id} /> : path === "/pictures" ? <Pictures /> : <Library />}
    {error && <div role="alert" className="pop fixed bottom-6 left-1/2 z-50 flex max-w-xl -translate-x-1/2 items-start gap-2.5 rounded-xl bg-s3 px-4 py-3 text-[13px] text-t1 shadow-[var(--sh-hud)]"><WarningCircle size={17} weight="fill" className="mt-px shrink-0 text-err" /><span className="whitespace-pre-wrap">{error}</span><button aria-label="Dismiss" onClick={() => set({ error: "" })} className="mt-0.5 text-t3 hover:text-t1"><X size={13} /></button></div>}</TipProvider>;
}
createRoot(document.getElementById("root")!).render(<App />);
