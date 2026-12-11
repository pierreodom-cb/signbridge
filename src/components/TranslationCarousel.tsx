"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { teachFromClip } from "@/lib/teach";
import { useLanguages } from "@/lib/useLanguages";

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
        {state === "busy" ? "Watching the clip…" : "🧠 Teach the camera this sign"}
      </button>
      {msg && <span className={`text-[11px] ${state === "error" ? "shake text-rose-700" : "text-black/60"}`}>{msg}</span>}
    </div>
  );
}

export default function TranslationCarousel() {
  const { byCode } = useLanguages();
  const [rows, setRows] = useState<Row[]>([]);
  const track = useRef<HTMLUListElement>(null);

  const load = () =>
    supabase
      .from("signs")
      .select("*, concepts(slug, english, label_fr, label_es)")
      .or("video_url.not.is.null,video_path.not.is.null")
      .neq("status", "disputed")
      .order("score", { ascending: false })
      .limit(30)
      .then(({ data }) => setRows((data ?? []) as Row[]));

  useEffect(() => {
    load();
  }, []);

  const scroll = (dir: 1 | -1) => track.current?.scrollBy({ left: dir * 300, behavior: "smooth" });

  if (!rows.length) return null;

  return (
    <section aria-labelledby="carousel-title" className="flex flex-col gap-3">
      <div className="flex items-end gap-3">
        <div>
          <h2 id="carousel-title" className="font-semibold text-xl tracking-tight">See what each sign means</h2>
          <p className="text-sm text-black/60">Every clip with its meaning in English, French and Spanish. Tap a card to compare languages.</p>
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
          const l = byCode[s.language_code];
          const c = s.concepts;
          return (
            <li key={s.id} className="snap-start shrink-0 w-[min(16rem,72vw)] rounded-2xl bg-surface border border-black/10 overflow-hidden flex flex-col enter">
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
                  <span className="text-xs font-semibold bg-accent/10 text-accent px-2 py-0.5 rounded-full">{l?.flag} {l?.abbr}</span>
                  <span className="font-mono text-sm uppercase truncate">{s.gloss}</span>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-sm">
                  <dt aria-label="English">🇺🇸 EN</dt><dd className="font-medium">{c?.english}</dd>
                  <dt aria-label="French">🇫🇷 FR</dt><dd className="font-medium">{c?.label_fr ?? "—"}</dd>
                  <dt aria-label="Spanish">🇲🇽 ES</dt><dd className="font-medium">{c?.label_es ?? "—"}</dd>
                </dl>
                <div className="mt-auto flex flex-col gap-2">
                  <TeachButton sign={s} onDone={load} />
                  {c && <Link href={`/concept/${c.slug}`} className="text-xs underline text-accent">Compare across sign languages →</Link>}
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
