"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";
import { StatusBadge } from "./SignCard";
import { toAslGloss } from "@/lib/asl";

type Token =
  | { kind: "concept"; text: string; concept: Concept; sign: Sign | null }
  | { kind: "unknown"; text: string };

const MAX_N = 4;

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[.,!?¿¡;:"()]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function ngrams(words: string[]) {
  const out = new Set<string>();
  for (let n = 1; n <= MAX_N; n++)
    for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return [...out];
}

const rank = (s: Sign) => (s.status === "verified" ? 1000 : s.status === "disputed" ? -1000 : 0) + s.score;

export default function Translator() {
  const { languages, byCode } = useLanguages();
  const [text, setText] = useState("Hello, my name is ... thank you");
  const [target, setTarget] = useState("ase");
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [grammar, setGrammar] = useState<{ gloss: string[]; notes: string[] } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  async function translate(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    let words = normalize(text);
    // ASL: reorder into ASL-style gloss order first (time-first, WH-last, no articles…).
    if (target === "ase" && words.length) {
      const g = toAslGloss(words, /\?\s*$/.test(text));
      setGrammar(g);
      words = g.gloss.map((w) => w.toLowerCase().replace(/-/g, " "));
    } else setGrammar(null);
    const { data: concepts } = await supabase.rpc("match_terms", { terms: ngrams(words) });
    const lookup = new Map<string, Concept>();
    for (const c of (concepts ?? []) as Concept[]) {
      lookup.set(c.english.toLowerCase(), c);
      for (const a of c.aliases) if (!lookup.has(a)) lookup.set(a, c);
    }
    // Greedy longest match, left to right.
    const matched: { text: string; concept?: Concept }[] = [];
    for (let i = 0; i < words.length; ) {
      let hit = false;
      for (let n = Math.min(MAX_N, words.length - i); n >= 1; n--) {
        const phrase = words.slice(i, i + n).join(" ");
        const c = lookup.get(phrase);
        if (c) {
          matched.push({ text: phrase, concept: c });
          i += n;
          hit = true;
          break;
        }
      }
      if (!hit) matched.push({ text: words[i++] });
    }
    const ids = [...new Set(matched.flatMap((m) => (m.concept ? [m.concept.id] : [])))];
    const { data: signs } = ids.length
      ? await supabase.from("signs").select("*").in("concept_id", ids).eq("language_code", target)
      : { data: [] as Sign[] };
    const best = new Map<number, Sign>();
    for (const s of (signs ?? []) as Sign[]) {
      const cur = best.get(s.concept_id);
      if (!cur || rank(s) > rank(cur)) best.set(s.concept_id, s);
    }
    setTokens(
      matched.map((m) =>
        m.concept
          ? { kind: "concept", text: m.text, concept: m.concept, sign: best.get(m.concept.id) ?? null }
          : { kind: "unknown", text: m.text },
      ),
    );
    setPlaying(0);
    setLoading(false);
  }

  useEffect(() => {
    if (languages.length) translate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [languages.length, target]);

  const playable = (tokens ?? []).filter(
    (t): t is Extract<Token, { kind: "concept" }> => t.kind === "concept" && !!t.sign && !!signVideoSrc(t.sign),
  );
  const current = playable[playing % Math.max(playable.length, 1)];
  const lang = byCode[target];

  return (
    <section className="grid lg:grid-cols-[1fr_1.1fr] gap-6">
      <form onSubmit={translate} className="rounded-[32px] bg-surface border border-black/10 p-5 flex flex-col gap-4 shadow-sm">
        <label htmlFor="src" className="text-sm font-medium text-black/70">
          Type in English, French or Spanish
        </label>
        <textarea
          id="src"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          className="w-full resize-none rounded-xl border border-black/15 p-3 text-lg"
        />
        <div className="flex gap-3 items-end flex-wrap">
          <label className="flex flex-col text-sm font-medium text-black/70 gap-1">
            Sign it in
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded-xl border border-black/15 px-3 py-2 text-base bg-white">
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.flag} {l.abbr} — {l.name}
                </option>
              ))}
            </select>
          </label>
          <button className="ml-auto rounded-xl hit bg-accent text-white px-5 py-2.5 font-medium disabled:opacity-60" disabled={loading}>
            {loading ? "Translating…" : "Translate →"}
          </button>
        </div>

        {tokens && (
          <ol className="flex flex-wrap gap-2 pt-2" aria-label="Gloss sequence">
            {tokens.map((t, i) =>
              t.kind === "concept" ? (
                <li key={i}>
                  {t.sign ? (
                    <button
                      type="button"
                      onClick={() => { const n = Math.max(0, playable.findIndex((p) => p === t)); setDir(n >= playing ? "next" : "prev"); setPlaying(n); }}
                      className={`rounded-lg px-2.5 py-1.5 font-mono uppercase text-sm border ${current === t ? "bg-accent text-white border-accent" : "bg-emerald-50 border-emerald-200"}`}
                    >
                      {t.sign.gloss}
                    </button>
                  ) : (
                    <Link
                      href={`/contribute?concept=${t.concept.slug}&lang=${target}`}
                      className="inline-block rounded-lg px-2.5 py-1.5 font-mono uppercase text-sm border border-dashed border-amber-400 bg-amber-50 text-amber-900"
                      title={`No ${lang?.abbr} sign for "${t.concept.english}" yet — record it`}
                    >
                      {t.concept.english} <span className="normal-case">＋</span>
                    </Link>
                  )}
                </li>
              ) : (
                <li key={i} className="rounded-lg px-2.5 py-1.5 font-mono text-sm text-black/50 border border-black/10" title={/^[a-z]+$/.test(t.text) ? "Not in the dictionary yet: fingerspell" : "ASL grammar marker"}>
                  {/^[a-z]+$/.test(t.text) ? t.text.toUpperCase().split("").join("-") : t.text.toUpperCase().replace(/ /g, "-")}
                </li>
              ),
            )}
          </ol>
        )}
        {grammar && (
          <details className="rounded-xl bg-accent/5 border border-accent/15 px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium text-accent">
              ASL word order: <span className="font-mono">{grammar.gloss.join(" ")}</span>
            </summary>
            <ul className="mt-2 list-disc pl-5 text-black/70 flex flex-col gap-1">
              {grammar.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          </details>
        )}
        <p className="text-xs text-black/50">
          <span className="inline-block w-2.5 h-2.5 rounded bg-emerald-200 align-middle" /> has a sign ·{" "}
          <span className="inline-block w-2.5 h-2.5 rounded bg-amber-200 align-middle" /> missing: tap to record it ·{" "}
          <span className="inline-block w-2.5 h-2.5 rounded border border-black/20 align-middle" /> unknown: fingerspell
        </p>
      </form>

      <div className="rounded-3xl bg-black overflow-hidden relative min-h-72 flex flex-col">
        {current?.sign ? (
          <>
            <video
              ref={videoRef}
              key={current.sign.id}
              src={signVideoSrc(current.sign)!}
              autoPlay
              muted
              playsInline
              onEnded={() => { setDir("next"); setPlaying((p) => (p + 1) % playable.length); }}
              className={`w-full flex-1 object-contain ${dir === "next" ? "step-next" : "step-prev"}`}
              aria-label={`Signing ${current.sign.gloss}`}
            />
            <div className="absolute bottom-0 inset-x-0 p-4 scrim text-white flex items-center gap-3">
              {playable.length > 1 && (
                <button type="button" aria-label="Previous sign" className="hit w-9 h-9 rounded-full bg-white/15 hover:bg-white/25"
                  onClick={() => { setDir("prev"); setPlaying((p) => (p - 1 + playable.length) % playable.length); }}>‹</button>
              )}
              <span key={current.sign.id} className={`font-mono text-2xl uppercase ${dir === "next" ? "step-next" : "step-prev"}`}>{current.sign.gloss}</span>
              {playable.length > 1 && (
                <button type="button" aria-label="Next sign" className="hit w-9 h-9 rounded-full bg-white/15 hover:bg-white/25"
                  onClick={() => { setDir("next"); setPlaying((p) => (p + 1) % playable.length); }}>›</button>
              )}
              <StatusBadge status={current.sign.status} />
              <Link href={`/concept/${current.concept.slug}`} className="ml-auto text-sm underline">
                Compare across languages →
              </Link>
            </div>
          </>
        ) : (
          <div className="m-auto text-center text-white/70 p-8 max-w-sm">
            <p className="text-5xl mb-3" aria-hidden>🤟</p>
            <p className="font-medium text-white">No {lang?.abbr ?? ""} videos for this phrase yet.</p>
            <p className="text-sm mt-1">
              That gap is the problem SignBridge exists to fix. Tap an amber word to record the sign from your webcam.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
