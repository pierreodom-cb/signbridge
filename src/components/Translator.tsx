"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ASL, signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";
import { StatusBadge } from "./SignCard";
import { toAslGloss } from "@/lib/asl";
import { bestPerRegion, nearness, parseRegion } from "@/lib/regions";
import { useRegion } from "@/lib/useRegion";
import RegionPicker from "./RegionPicker";

type Token =
  /** `options`: the best take from each region, the one to show first. */
  | { kind: "concept"; text: string; concept: Concept; sign: Sign | null; options: Sign[] }
  | { kind: "unknown"; text: string };

const MAX_N = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STEPS = [
  { id: "reading", label: "Reading English" },
  { id: "ordering", label: "Reordering to ASL grammar" },
  { id: "matching", label: "Finding ASL signs" },
] as const;
type Phase = "idle" | (typeof STEPS)[number]["id"] | "done";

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

const regionName = (s: Sign) => parseRegion(s.region) ?? "Region not given";

export default function Translator() {
  const { languages } = useLanguages();
  const [text, setText] = useState("Hello, my name is ... thank you");
  const target = ASL;
  const { region, guessed, choose } = useRegion();
  const [matches, setMatches] = useState<{ text: string; concept?: Concept; signs: Sign[] }[] | null>(null);
  const [picks, setPicks] = useState<Record<number, string>>({}); // concept id → the version picked by hand
  // Re-ranked on the spot when the region changes.
  const tokens = useMemo<Token[] | null>(
    () =>
      matches?.map((m) => {
        if (!m.concept) return { kind: "unknown", text: m.text };
        const options = bestPerRegion(m.signs, region);
        return { kind: "concept", text: m.text, concept: m.concept, options, sign: options.find((s) => s.id === picks[m.concept!.id]) ?? options[0] ?? null };
      }) ?? null,
    [matches, region, picks],
  );
  const [loading, setLoading] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [run, setRun] = useState(0);
  const [playing, setPlaying] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [grammar, setGrammar] = useState<{ gloss: string[]; notes: string[] } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  async function translate(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading(true);
    setPhase("reading");
    await sleep(160);
    let words = normalize(text);
    setPhase("ordering");
    await sleep(200);
    // ASL: reorder into ASL-style gloss order first (time-first, WH-last, no articles…).
    if (target === "ase" && words.length) {
      const g = toAslGloss(words, /\?\s*$/.test(text));
      setGrammar(g);
      words = g.gloss.map((w) => w.toLowerCase().replace(/-/g, " "));
    } else setGrammar(null);
    setPhase("matching");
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
    setMatches(matched.map((m) => ({ ...m, signs: ((signs ?? []) as Sign[]).filter((s) => s.concept_id === m.concept?.id) })));
    setPicks({});
    setPlaying(0);
    setDir("next");
    setRun((r) => r + 1);
    setPhase("done");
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

  return (
    <section className="grid lg:grid-cols-[1fr_1.1fr] gap-6">
      <form onSubmit={translate} className="rounded-[32px] bg-surface border border-black/10 p-5 flex flex-col gap-4 shadow-sm">
        <label htmlFor="src" className="text-sm font-medium text-black/70">
          English
        </label>
        <textarea
          id="src"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          className="w-full resize-none rounded-xl border border-black/15 p-3 text-lg"
        />
        <div className="flex gap-3 items-end flex-wrap">
          <span className="text-sm font-medium text-black/70">→ American Sign Language (ASL)</span>
          <button
            className={`ml-auto rounded-xl hit bg-accent text-white px-5 py-2.5 font-medium disabled:opacity-80 shadow-sm shadow-accent/30 hover:shadow-md hover:shadow-accent/30 transition-shadow ${loading ? "shimmer" : ""}`}
            disabled={loading}
          >
            {loading ? (<><span className="spinner mr-2" aria-hidden />Translating…</>) : "Translate →"}
          </button>
        </div>

        <RegionPicker
          region={region}
          guessed={guessed}
          choose={(r) => { choose(r); setPicks({}); }}
          label="Show signs first from"
          hint="Signs can differ from place to place."
        />

        <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-black/55" aria-label="Translation steps" aria-live="polite">
          {STEPS.map((s, i) => {
            const order = STEPS.findIndex((x) => x.id === phase);
            const state = phase === "done" || (order > -1 && i < order) ? "done" : s.id === phase ? "active" : "idle";
            return (
              <li key={s.id} className={`flex items-center gap-1.5 transition-colors ${state === "active" ? "text-accent font-medium" : state === "done" ? "text-black/70" : ""}`}>
                <span className="step-dot" data-state={state} aria-hidden />
                {s.label}
                {state === "done" && <span aria-hidden className="text-emerald-600">✓</span>}
              </li>
            );
          })}
        </ol>

        {loading && !tokens && (
          <div className="flex gap-2 pt-2" aria-hidden>
            {[56, 40, 64, 48].map((w, i) => <span key={i} className="skeleton h-8" style={{ width: w }} />)}
          </div>
        )}
        {tokens && (
          <ol key={run} className={`flex flex-wrap gap-2 pt-2 transition-opacity ${loading ? "opacity-40" : ""}`} aria-label="Gloss sequence">
            {tokens.map((t, i) =>
              t.kind === "concept" ? (
                <li key={i} className="chip-in" style={{ animationDelay: `${i * 45}ms` }}>
                  {t.sign ? (
                    <button
                      type="button"
                      onClick={() => { const n = Math.max(0, playable.findIndex((p) => p === t)); setDir(n >= playing ? "next" : "prev"); setPlaying(n); }}
                      className={`rounded-lg px-2.5 py-1.5 font-mono uppercase text-sm border transition-colors ${current === t ? "bg-accent text-white border-accent" : "bg-emerald-50 border-emerald-200 hover:bg-emerald-100"}`}
                    >
                      {t.sign.gloss}
                    </button>
                  ) : (
                    <Link
                      href={`/contribute?concept=${t.concept.slug}&lang=${target}`}
                      className="btn inline-block rounded-lg px-2.5 py-1.5 font-mono uppercase text-sm border border-dashed border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors"
                      title={`No ASL sign for "${t.concept.english}" yet — record it`}
                    >
                      {t.concept.english} <span className="normal-case">＋</span>
                    </Link>
                  )}
                </li>
              ) : (
                <li key={i} style={{ animationDelay: `${i * 45}ms` }} className="chip-in rounded-lg px-2.5 py-1.5 font-mono text-sm text-black/50 border border-black/10" title={/^[a-z]+$/.test(t.text) ? "Not in the dictionary yet: fingerspell" : "ASL grammar marker"}>
                  {/^[a-z]+$/.test(t.text) ? t.text.toUpperCase().split("").join("-") : t.text.toUpperCase().replace(/ /g, "-")}
                </li>
              ),
            )}
          </ol>
        )}
        {grammar && (
          <details key={`g-${run}`} className="chip-in rounded-xl bg-accent/5 border border-accent/15 px-3 py-2 text-sm">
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
        {loading && <div className="absolute inset-0 z-10 shimmer pointer-events-none" aria-hidden />}
        {current?.sign ? (
          <>
            <div className="absolute top-3 inset-x-3 z-10 flex gap-1.5 overflow-x-auto whitespace-nowrap" role="group" aria-label={`Versions of ${current.sign.gloss} by region`}>
              {current.options.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={s.id === current.sign!.id}
                  onClick={() => setPicks((p) => ({ ...p, [current.concept.id]: s.id }))}
                  className={`hit shrink-0 rounded-full px-3 py-1 text-xs ${s.id === current.sign!.id ? "bg-white text-black font-medium" : "bg-black/60 text-white hover:bg-black/75"}`}
                >
                  {nearness(s.region, region) === 2 && "📍 "}{regionName(s)}
                </button>
              ))}
            </div>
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
                Sign details →
              </Link>
            </div>
          </>
        ) : (
          <div className="m-auto text-center text-white/70 p-8 max-w-sm">
            <p className="text-5xl mb-3" aria-hidden>🤟</p>
            <p className="font-medium text-white">No ASL videos for this phrase yet.</p>
            <p className="text-sm mt-1">
              That gap is the problem SignBridge exists to fix. Tap an amber word to record the sign from your webcam.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
