"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ASL, SIGN_COLUMNS, signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import SignPlayer from "./SignPlayer";
import { toAslGloss } from "@/lib/asl";
import { bestPerRegion, parseRegion } from "@/lib/regions";
import { useRegion } from "@/lib/useRegion";
import RegionPicker from "./RegionPicker";

type Token =
  /** `options`: the best take from each region, the one to show first. */
  | { kind: "concept"; text: string; concept: Concept; sign: Sign | null; options: Sign[] }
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

const regionName = (s: Sign) => parseRegion(s.region) ?? "Region not given";

export default function Translator() {
  const [text, setText] = useState("");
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
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(0);
  const [grammar, setGrammar] = useState<{ gloss: string[]; notes: string[] } | null>(null);

  async function translate(e?: React.FormEvent) {
    e?.preventDefault();
    let words = normalize(text);
    if (!words.length) return;
    setLoading(true);
    setFailed(false);
    // ASL: reorder into ASL-style gloss order first (time-first, WH-last, no articles…).
    if (target === "ase" && words.length) {
      const g = toAslGloss(words, /\?\s*$/.test(text));
      setGrammar(g);
      words = g.gloss.map((w) => w.toLowerCase().replace(/-/g, " "));
    } else setGrammar(null);
    const { data: concepts, error } = await supabase.rpc("match_terms", { terms: ngrams(words) });
    if (error) {
      setFailed(true);
      setLoading(false);
      return;
    }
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
    const { data: signs, error: signsError } = ids.length
      ? await supabase.from("signs").select(SIGN_COLUMNS).in("concept_id", ids).eq("language_code", target)
      : { data: [], error: null };
    if (signsError) {
      setFailed(true);
      setLoading(false);
      return;
    }
    setMatches(matched.map((m) => ({ ...m, signs: ((signs ?? []) as unknown as Sign[]).filter((s) => s.concept_id === m.concept?.id) })));
    setPicks({});
    setPlaying(0);
    setLoading(false);
  }

  const playable = (tokens ?? []).filter(
    (t): t is Extract<Token, { kind: "concept" }> => t.kind === "concept" && !!t.sign && !!signVideoSrc(t.sign),
  );
  const current = playable[playing % Math.max(playable.length, 1)];

  const step = (by: number) => setPlaying((p) => (p + by + playable.length) % playable.length);
  const box = "min-h-11 rounded-lg px-3 font-semibold border-2";

  return (
    <section aria-labelledby="lookup" className="border-t border-black/10 pt-10">
      <h2 id="lookup" className="scroll-mt-20 text-2xl font-bold">English to signs</h2>
      <p className="mt-1 max-w-2xl text-black/75">
        Type a word or a short sentence. You get one sign per word, in ASL order. Real ASL also uses the face and the space
        around the signer, so this isn&rsquo;t a full translation.
      </p>
      <form onSubmit={translate} className="mt-4 flex max-w-2xl flex-wrap gap-3">
        <label htmlFor="src" className="sr-only">English</label>
        <input id="src" value={text} onChange={(e) => setText(e.target.value)} placeholder="help, doctor, what is your name?" autoComplete="off" className="min-h-12 min-w-0 flex-1 basis-60 rounded-lg border-2 border-accent/40 bg-surface px-4 text-lg" />
        <button disabled={loading} className="min-h-12 rounded-lg bg-accent px-5 text-lg font-bold text-white disabled:opacity-60">{loading ? "Looking…" : "Show signs"}</button>
      </form>
      {failed && <p role="alert" className="mt-3 text-rose-700">That didn&rsquo;t load. Check your connection and try again.</p>}

      {tokens && (
        <div className="mt-6 grid gap-x-10 gap-y-6 lg:grid-cols-[3fr_2fr]">
          {current?.sign ? (
            <SignPlayer key={`${playing}-${current.sign.id}`} src={signVideoSrc(current.sign)!} label={`Signing ${current.sign.gloss}`} loop={playable.length === 1} onEnded={() => step(1)} />
          ) : (
            <p className="sign-frame grid min-h-60 place-items-center p-8 text-center text-lg text-white">Nobody has signed {tokens.length === 1 ? "this word" : "these words"} here yet.</p>
          )}
          <div className="flex min-w-0 flex-col gap-5">
            <ol className="flex flex-wrap gap-2" aria-label="Signs in ASL order">
              {tokens.map((t, i) =>
                t.kind === "concept" && t.sign ? (
                  <li key={i}>
                    <button type="button" aria-current={current === t ? "step" : undefined} onClick={() => setPlaying(Math.max(0, playable.findIndex((p) => p === t)))} className={`${box} ${current === t ? "border-mark bg-mark" : "border-accent/30 bg-surface"}`}>{t.sign.gloss}</button>
                  </li>
                ) : t.kind === "concept" ? (
                  <li key={i}>
                    <Link href={`/contribute?concept=${t.concept.slug}`} className={`${box} flex flex-col justify-center border-dashed border-accent/50 py-1 leading-tight`}>
                      {t.concept.english.toUpperCase()}
                      <span className="text-sm font-normal text-accent underline">No sign yet. Show it</span>
                    </Link>
                  </li>
                ) : (
                  <li key={i} className={`${box} flex flex-col justify-center border-transparent py-1 leading-tight text-black/75`}>
                    {/^[a-z]+$/.test(t.text) ? t.text.toUpperCase().split("").join("-") : t.text.toUpperCase().replace(/ /g, "-")}
                    {/^[a-z]+$/.test(t.text) && <span className="text-sm font-normal">Fingerspell it</span>}
                  </li>
                ),
              )}
            </ol>
            {playable.length > 1 && (
              <div className="flex gap-2">
                <button type="button" onClick={() => step(-1)} className={`${box} border-accent/30 bg-surface`}>Previous</button>
                <button type="button" onClick={() => step(1)} className={`${box} border-accent/30 bg-surface`}>Next</button>
              </div>
            )}
            {current && current.options.length > 1 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label={`Ways to sign ${current.concept.english}, by region`}>
                {current.options.map((s) => (
                  <button key={s.id} type="button" aria-pressed={s.id === current.sign!.id} onClick={() => setPicks((p) => ({ ...p, [current.concept.id]: s.id }))} className={`${box} text-sm ${s.id === current.sign!.id ? "border-accent bg-accent text-white" : "border-accent/30 bg-surface"}`}>{regionName(s)}</button>
                ))}
              </div>
            )}
            {current && <Link href={`/concept/${current.concept.slug}`} className="self-start font-semibold text-accent underline">More about {current.concept.english}</Link>}
            <RegionPicker region={region} guessed={guessed} choose={(r) => { choose(r); setPicks({}); }} label="Show signs first from" hint="Signs differ from place to place." />
            {grammar && grammar.notes.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold">Why this order?</summary>
                <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-black/75">{grammar.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </details>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
