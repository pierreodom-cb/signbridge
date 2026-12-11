"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ASL, signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { teachFromClip } from "@/lib/teach";

type Row = Sign & { concepts: Pick<Concept, "slug" | "english" | "label_fr" | "label_es"> | null };

function TeachButton({ sign, onDone }: { sign: Row; onDone: () => void }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  if (!sign.video_url || sign.landmarks) {
    return sign.landmarks ? (
      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Camera knows this sign</span>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            const r = await teachFromClip(sign.id, sign.video_url!, (n) => setMsg(`${n} hand frames…`));
            setState("done");
            setMsg(r.saved ? `Learned from ${r.frames} frames` : "Already learned");
            onDone();
          } catch (e) {
            setState("error");
            setMsg(e instanceof Error ? e.message : String(e));
          }
        }}
        className="hit min-h-10 rounded-xl bg-black text-white text-sm px-3 disabled:opacity-60"
      >
        {state === "busy" ? <><span className="spinner mr-2" aria-hidden />Watching the clip…</> : "🧠 Teach the camera this sign"}
      </button>
      {msg && <span className={`text-[11px] ${state === "error" ? "shake text-rose-700" : "text-black/60"}`}>{msg}</span>}
    </div>
  );
}

export default function TranslationCarousel() {
  const [rows, setRows] = useState<Row[]>([]);
  const track = useRef<HTMLUListElement>(null);

  const load = () =>
    supabase
      .from("signs")
      .select("*, concepts(slug, english, label_fr, label_es)")
      .eq("language_code", ASL)
      .or("video_url.not.is.null,video_path.not.is.null")
      .neq("status", "disputed")
      .order("score", { ascending: false })
      .limit(30)
      .then(({ data }) => setRows((data ?? []) as Row[]));

  useEffect(() => {
    load();
  }, []);

  const scroll = (dir: 1 | -1) => track.current?.scrollBy({ left: dir * 300, behavior: "smooth" });

  if (!rows.length)
    return (
      <section className="rounded-3xl border border-dashed border-black/20 p-6 text-center">
        <h2 className="font-semibold text-xl tracking-tight">No ASL clips yet</h2>
        <p className="text-sm text-black/60 mt-1">Record the first ASL signs: each one teaches the camera and fills the dictionary.</p>
        <Link href="/contribute" className="btn inline-block mt-3 rounded-full bg-accent text-white px-5 py-2">Record an ASL sign</Link>
      </section>
    );

  return (
    <section aria-labelledby="carousel-title" className="flex flex-col gap-3">
      <div className="flex items-end gap-3">
        <div>
          <h2 id="carousel-title" className="font-semibold text-xl tracking-tight">ASL signs and what they mean</h2>
          <p className="text-sm text-black/60">Every ASL clip with its English meaning. Signs the camera has learned are marked.</p>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => scroll(-1)} aria-label="Previous" className="hit w-10 h-10 rounded-full border border-black/10 bg-surface">‹</button>
          <button type="button" onClick={() => scroll(1)} aria-label="Next" className="hit w-10 h-10 rounded-full border border-black/10 bg-surface">›</button>
        </div>
      </div>
      <ul
        ref={track}
        className="fade-edges flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-px-6 px-6 pb-2 [overscroll-behavior-x:contain] [scrollbar-width:none]"
      >
        {rows.map((s) => {
          const c = s.concepts;
          return (
            <li key={s.id} className="snap-start shrink-0 w-[min(16rem,72vw)] rounded-2xl bg-surface border border-black/10 overflow-hidden flex flex-col enter lift">
              <video
                src={signVideoSrc(s)!}
                className="aspect-video w-full bg-black object-contain"
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                aria-label={`Sign for ${c?.english ?? s.gloss}`}
              />
              <div className="p-3 flex flex-col gap-2 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold bg-accent/10 text-accent px-2 py-0.5 rounded-full">ASL</span>
                  <span className="font-mono text-sm uppercase truncate">{s.gloss}</span>
                </div>
                <p className="text-sm"><span className="text-black/50">English:</span> <span className="font-semibold text-lg">{c?.english}</span></p>
                <div className="mt-auto flex flex-col gap-2">
                  <TeachButton sign={s} onDone={load} />
                  {c && <Link href={`/concept/${c.slug}`} className="text-xs underline text-accent">Sign details →</Link>}
                  {s.attribution && <p className="text-[10px] text-black/40 leading-tight">{s.attribution}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
