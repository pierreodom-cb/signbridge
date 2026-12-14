"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import SaveButton from "@/components/SaveButton";
import RegionPicker from "@/components/RegionPicker";
import SignCard from "@/components/SignCard";
import { isLetter, recordHref, wordOf } from "@/lib/alphabet";
import type { Answer } from "@/lib/review";
import { ASL, errorText, isConfigured, SIGN_COLUMNS, supabase, type Concept, type Sign } from "@/lib/supabase";
import { parseRegion, signRank } from "@/lib/regions";
import { loadTallies, type Tally } from "@/lib/signer";
import { useRegion } from "@/lib/useRegion";

export default function ConceptView({ slug }: { slug: string }) {
  const [concept, setConcept] = useState<Concept | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const [me, setMe] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({}); // what this person already said
  const [failed, setFailed] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { region, guessed, choose } = useRegion();
  const sorted = useMemo(() => [...signs].sort((a, b) => signRank(b, region) - signRank(a, region)), [signs, region]);
  const places = new Set(signs.map((s) => parseRegion(s.region)).filter(Boolean)).size;

  useEffect(() => {
    if (!isConfigured) return;
    let live = true;
    (async () => {
      const { data: c, error } = await supabase.from("concepts").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      if (!live) return;
      setConcept(c);
      if (c) {
        const [found, { data: session }] = await Promise.all([
          supabase.from("signs").select(`${SIGN_COLUMNS}, landmarks`).eq("concept_id", c.id).eq("language_code", ASL).order("score", { ascending: false }),
          supabase.auth.getSession(),
        ]);
        if (found.error) throw found.error;
        const list = (found.data ?? []) as unknown as Sign[];
        const ids = list.map((s) => s.id);
        const uid = session.session?.user.id ?? null;
        const mine = uid && ids.length ? await supabase.from("sign_votes").select("sign_id, answer, value").eq("user_id", uid).in("sign_id", ids) : null;
        if (!live) return;
        setMe(uid);
        setAnswers(Object.fromEntries((mine?.data ?? []).map((v) => [v.sign_id, v.answer ?? (v.value > 0 ? "valid" : "wrong")])));
        setSigns(list);
        loadTallies(ids).then((t) => live && setTallies(t));
      }
      setLoaded(true);
    })().catch((e) => live && setFailed(errorText(e)));
    return () => {
      live = false;
    };
  }, [slug]);

  if (failed) return <p role="alert" className="text-rose-700">This sign didn&rsquo;t load: {failed}. Reload the page to try again.</p>;
  if (loaded && !concept) return <p>That word isn&rsquo;t in the dictionary. <Link className="underline" href="/coverage">See all words</Link></p>;
  if (!concept || !loaded) return <p className="text-black/65">Loading…</p>;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-5xl font-bold">{isLetter(concept) ? `Letter ${wordOf(concept)}` : concept.english}</h1>
          {signs.length > 0 && (
            <p className="mt-2 text-lg text-black/75">
              {signs.length} {signs.length === 1 ? "video" : "videos"}{places > 1 && ` from ${places} regions`}. Different isn&rsquo;t wrong.
            </p>
          )}
        </div>
        <SaveButton slug={concept.slug} />
      </header>
      {places > 1 && <RegionPicker region={region} guessed={guessed} choose={choose} label="Show first from" />}

      {signs.length > 0 ? (
        <div className="grid gap-x-10 gap-y-12 md:grid-cols-2">
          {sorted.map((s) => (
            <SignCard key={s.id} sign={s} tally={tallies[s.id]} own={!!me && s.contributor_id === me} given={answers[s.id] ?? null} />
          ))}
        </div>
      ) : (
        <p className="sign-frame p-8 text-lg text-white">Nobody has shown this sign yet.</p>
      )}

      <Link
        href={recordHref(concept)}
        className="flex min-h-12 items-center self-start rounded-lg bg-mark px-5 text-lg font-bold"
      >
        {signs.length ? "Sign it another way? Show yours" : "Show how you sign it"}
      </Link>
    </div>
  );
}
