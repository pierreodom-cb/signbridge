"use client";

import Link from "next/link";

import { useEffect, useState } from "react";
import SignCard from "@/components/SignCard";
import { ASL, isConfigured, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";

export default function ConceptView({ slug }: { slug: string }) {

  const { byCode } = useLanguages();
  const [concept, setConcept] = useState<Concept | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!isConfigured) return;
    (async () => {
      const { data: c } = await supabase.from("concepts").select("*").eq("slug", slug).maybeSingle();
      setConcept(c);
      if (c) {
        const { data } = await supabase.from("signs").select("*").eq("concept_id", c.id).eq("language_code", ASL).order("score", { ascending: false });
        setSigns(data ?? []);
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
          {signs.length} ASL {signs.length === 1 ? "recording" : "recordings"}.
        </p>
      </header>

      {signs.length > 0 ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {signs.map((s) => (
            <SignCard key={s.id} sign={s} language={byCode[s.language_code]} />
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
