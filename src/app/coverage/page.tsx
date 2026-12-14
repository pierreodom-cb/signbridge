"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import SignTile, { PlayHint } from "@/components/SignTile";
import { isLetter, LETTERS, matchesSearch, recordHref, wordOf } from "@/lib/alphabet";
import { nearness, parseRegion, signRank } from "@/lib/regions";
import { useSaved } from "@/lib/saved";
import { ASL, SIGN_COLUMNS, signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useRegion } from "@/lib/useRegion";

const PAGE = 24;

export default function DictionaryPage() {
  const [concepts, setConcepts] = useState<Concept[] | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  const [onlySaved, setOnlySaved] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const { saved } = useSaved();
  const { region } = useRegion();

  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.from("concepts").select("*").order("english"),
      supabase.from("signs").select(SIGN_COLUMNS).eq("language_code", ASL),
    ]).then(([c, s]) => {
      if (!live) return;
      if (c.error || s.error) return setFailed(true);
      setFailed(false);
      setConcepts(c.data);
      setSigns(s.data as unknown as Sign[]);
    });
    return () => {
      live = false;
    };
  }, []);

  // One still per word: the best front view for this person's region.
  const best = useMemo(() => {
    const map = new Map<number, { sign: Sign; ways: number }>();
    for (const s of signs) {
      if (s.view === "side" || !signVideoSrc(s)) continue;
      const had = map.get(s.concept_id);
      map.set(s.concept_id, { sign: !had || signRank(s, region) > signRank(had.sign, region) ? s : had.sign, ways: (had?.ways ?? 0) + 1 });
    }
    return map;
  }, [signs, region]);

  const q = filter.trim().toLowerCase();
  const shown = (concepts ?? []).filter(
    (c) => (!onlySaved || saved.includes(c.slug)) && (!q || matchesSearch(c, q)),
  );
  const letters = shown.filter(isLetter).sort((a, b) => a.slug.localeCompare(b.slug));
  const signed = shown.filter((c) => !isLetter(c) && best.has(c.id));
  const wanted = shown.filter((c) => !isLetter(c) && !best.has(c.id));

  const detail = (c: Concept) => {
    const { sign, ways } = best.get(c.id)!;
    const place = parseRegion(sign.region);
    return [ways > 1 && `${ways} ways to sign it`, place && (nearness(sign.region, region) === 2 ? `${place}, your region` : place)].filter(Boolean).join(" · ") || null;
  };

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-4xl font-bold">Dictionary</h1>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} placeholder="Find a word" aria-label="Find a word" className="min-h-12 min-w-0 max-w-md flex-1 basis-56 rounded-lg border-2 border-accent/40 bg-surface px-4 text-lg" />
          <button type="button" aria-pressed={onlySaved} onClick={() => setOnlySaved(!onlySaved)} className={`min-h-12 rounded-lg border-2 px-4 font-semibold ${onlySaved ? "border-accent bg-accent text-white" : "border-accent/30 bg-surface"}`}>
            Saved ({saved.length})
          </button>
        </div>
        <p className="mt-3 text-black/75">
          Know the sign but not the English word? <Link href="/camera" className="font-semibold text-accent underline">Sign it to the camera</Link>
        </p>
      </header>

      {failed && <p role="alert" className="text-rose-700">The dictionary didn&rsquo;t load. Check your connection and reload the page.</p>}
      {!concepts && !failed && <p role="status" className="text-black/65">Loading…</p>}
      {concepts && onlySaved && !saved.length && <p className="text-lg">Nothing saved yet. Press Save on a sign you want to find again.</p>}
      {concepts && q && !shown.length && (
        <p className="text-lg">
          &ldquo;{filter.trim()}&rdquo; isn&rsquo;t here{onlySaved && " in your saved signs"}. <Link href="/contribute" className="font-semibold text-accent underline">Add it by signing it</Link>
        </p>
      )}

      {signed.length > 0 && (
        <section aria-label="Words with signs">
          <PlayHint />
          <ul className="mt-4 grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-4">
            {signed.slice(0, limit).map((c) => <SignTile key={c.id} src={signVideoSrc(best.get(c.id)!.sign)!} word={c.english} href={`/concept/${c.slug}`} detail={detail(c)} />)}
          </ul>
          {signed.length > limit && (
            <button type="button" onClick={() => setLimit(limit + PAGE)} className="mt-6 min-h-12 rounded-lg border-2 border-accent/30 bg-surface px-5 font-semibold">Show more signs</button>
          )}
        </section>
      )}

      {letters.length > 0 && (
        <section aria-labelledby="alphabet">
          <h2 id="alphabet" className="text-2xl font-bold">Fingerspelled alphabet</h2>
          {letters.some((c) => best.has(c.id)) ? (
            <ul className="mt-4 grid grid-cols-3 gap-x-4 gap-y-5 sm:grid-cols-4 lg:grid-cols-7">
              {letters.map((c) => best.has(c.id)
                ? <SignTile key={c.id} src={signVideoSrc(best.get(c.id)!.sign)!} word={wordOf(c)} href={`/concept/${c.slug}`} />
                : (
                  <li key={c.id}>
                    <Link href={recordHref(c)} className="grid aspect-[4/3] place-items-center rounded-[1.25rem] border-2 border-dashed border-accent/40 text-sm font-semibold text-accent underline">Show it</Link>
                    <p className="mt-1 py-2 text-lg font-semibold leading-tight">{wordOf(c)}</p>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-1 text-lg text-black/75">
              {letters.length === LETTERS.length ? "Nobody has signed the letters yet." : `Nobody has signed ${letters.map(wordOf).join(", ")} yet.`}{" "}
              <Link href={letters.length === LETTERS.length ? "/contribute/alphabet" : recordHref(letters[0])} className="font-semibold text-accent underline">
                {letters.length === LETTERS.length ? "Record A to Z" : "Show it"}
              </Link>
            </p>
          )}
        </section>
      )}

      {wanted.length > 0 && (
        <section aria-labelledby="wanted">
          <h2 id="wanted" className="text-2xl font-bold">No sign yet</h2>
          <p className="mt-1 text-black/75">Choose a word to show how you sign it.</p>
          <ul className="mt-3 columns-2 gap-5 sm:columns-3 lg:columns-4">
            {wanted.map((c) => (
              <li key={c.id}><Link href={`/contribute?concept=${c.slug}`} className="block min-h-11 py-2.5 text-lg hover:underline">{c.english}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
