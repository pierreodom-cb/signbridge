"use client";

import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import RegionPicker from "@/components/RegionPicker";
import SignCard from "@/components/SignCard";
import { ASL, isConfigured, supabase, type Concept, type Sign } from "@/lib/supabase";
import { parseRegion, signRank } from "@/lib/regions";
import { loadTallies, type Tally } from "@/lib/signer";
import { useLanguages } from "@/lib/useLanguages";
import { useRegion } from "@/lib/useRegion";

export default function ConceptView({ slug }: { slug: string }) {

  const { byCode } = useLanguages();
  const [concept, setConcept] = useState<Concept | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const [loaded, setLoaded] = useState(false);
  const { region, guessed, choose } = useRegion();
  const sorted = useMemo(() => [...signs].sort((a, b) => signRank(b, region) - signRank(a, region)), [signs, region]);
  const places = new Set(signs.map((s) => parseRegion(s.region)).filter(Boolean)).size;

  useEffect(() => {
    if (!isConfigured) return;
    (async () => {
      const { data: c } = await supabase.from("concepts").select("*").eq("slug", slug).maybeSingle();
      setConcept(c);
      if (c) {
        const { data } = await supabase.from("signs").select("*").eq("concept_id", c.id).eq("language_code", ASL).order("score", { ascending: false });
        setSigns(data ?? []);
        loadTallies((data ?? []).map((s) => s.id)).then(setTallies);
      }
      setLoaded(true);
    })();
  }, [slug]);

  if (loaded && !concept) return <p>Unknown concept. <Link className="underline" href="/coverage">Browse all</Link></p>;
  if (!concept) return <p className="text-black/50">Loading…</p>;


  return (
    <div className="flex flex-col gap-8">
      <header>
        <p className="text-sm text-accent font-medium capitalize">{concept.category}</p>
        <h1 className="text-4xl font-semibold tracking-tight">“{concept.english}”</h1>
        <p className="text-sm text-black/60 mt-2">
          {signs.length} ASL {signs.length === 1 ? "recording" : "recordings"}{places > 0 && ` from ${places} ${places === 1 ? "region" : "regions"}`}.
        </p>
        {signs.length > 0 && <div className="mt-3"><RegionPicker region={region} guessed={guessed} choose={choose} label="Show first from" /></div>}
      </header>

      {signs.length > 0 ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sorted.map((s) => (
            <SignCard key={s.id} sign={s} language={byCode[s.language_code]} tally={tallies[s.id]} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-black/20 p-8 text-center text-black/60">
          Nobody has recorded “{concept.english}” in ASL yet.
        </p>
      )}

      <Link
        href={`/contribute?concept=${concept.slug}`}
        className="btn self-start rounded-full bg-accent text-white px-5 py-2.5"
      >
        {signs.length ? "Record another ASL variant" : `Record “${concept.english}” in ASL`}
      </Link>
    </div>
  );
}
