"use client";

// Caption display for glasses (Meta Ray-Ban Display web app, 600×600, no touch) or any second screen.
// Black = transparent on an additive see-through display, so it's text only, large, high contrast.
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

type Caption = { text: string; last: string | null; tags: string[]; at: number };

export default function Hud() {
  const params = useSearchParams();
  const router = useRouter();
  const code = (params.get("c") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  const [entry, setEntry] = useState("");
  const [cap, setCap] = useState<Caption | null>(null);
  const [status, setStatus] = useState<"connecting" | "live" | "offline">("connecting");
  const [speak, setSpeak] = useState(false);
  const speakRef = useRef(speak);
  speakRef.current = speak;

  useEffect(() => {
    if (!code) return;
    const ch = supabase
      .channel(`hud:${code}`)
      .on("broadcast", { event: "caption" }, ({ payload }) => {
        const c = payload as Caption;
        setCap((prev) => {
          if (speakRef.current && c.last && c.at !== prev?.at && c.text !== prev?.text) speechSynthesis.speak(new SpeechSynthesisUtterance(c.last));
          return c;
        });
      })
      .subscribe((s) => setStatus(s === "SUBSCRIBED" ? "live" : s === "CLOSED" || s === "CHANNEL_ERROR" ? "offline" : "connecting"));
    return () => {
      supabase.removeChannel(ch);
    };
  }, [code]);

  // Show the end of the running caption: glasses have room for a line or two.
  const words = (cap?.text ?? "").split(" ").filter(Boolean);
  const tail = words.slice(-8).join(" ");

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col p-6 select-none">
      {!code ? (
        <form
          className="m-auto flex flex-col gap-4 w-full max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (entry.trim()) router.replace(`/hud?c=${entry.trim().toUpperCase()}`);
          }}
        >
          <p className="text-2xl font-semibold">SignBridge captions</p>
          <p className="text-white/70">On the phone running the camera, turn on &ldquo;Captions on glasses&rdquo; and type its pairing code here.</p>
          <input
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
            maxLength={6}
            autoFocus
            placeholder="CODE"
            className="rounded-2xl bg-white/10 border border-white/20 px-4 py-3 text-3xl font-mono tracking-[0.3em] uppercase"
          />
          <button className="rounded-2xl bg-white text-black py-3 font-medium">Connect</button>
        </form>
      ) : (
        <>
          <div className="flex items-center gap-2 text-sm text-white/60">
            <span className={`w-2.5 h-2.5 rounded-full ${status === "live" ? "bg-emerald-400" : status === "offline" ? "bg-rose-500" : "bg-amber-400 animate-pulse"}`} />
            {status === "live" ? "live" : status} · {code}
            <button onClick={() => setSpeak(!speak)} className="ml-auto rounded-full border border-white/30 px-3 py-1 text-white/80">
              {speak ? "🔊 speaking" : "🔈 speak"}
            </button>
          </div>
          <div className="mt-auto" aria-live="polite">
            {cap?.tags?.length ? <p className="text-amber-300 text-xl mb-2">{cap.tags.map((t) => t.replace("-", " ")).join(" · ")}</p> : null}
            <p key={cap?.at ?? 0} className="chip-in text-5xl font-semibold leading-tight tracking-tight">
              {tail || <span className="text-white/40 text-3xl">Waiting for signs…</span>}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
