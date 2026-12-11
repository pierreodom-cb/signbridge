"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import SignCard from "@/components/SignCard";
import { isConfigured, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";

export default function ConceptPage() {
  const { slug } = useParams<{ slug: string }>();
  const { languages, byCode } = useLanguages();
  const [concept, setConcept] = useState<Concept | null>(null);
  const [signs, setSigns] = useState<Sign[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!isConfigured) return;
    (async () => {
      const { data: c } = await supabase.from("concepts").select("*").eq("slug", slug).maybeSingle();
      setConcept(c);
      if (c) {
        const { data } = await supabase.from("signs").select("*").eq("concept_id", c.id).order("score", { ascending: false });
        setSigns(data ?? []);
      }
      setLoaded(true);
    })();
  }, [slug]);

  if (loaded && !concept) return <p>Unknown concept. <Link className="underline" href="/coverage">Browse all</Link></p>;
  if (!concept) return <p className="text-black/50">Loading…</p>;

  const covered = new Set(signs.map((s) => s.language_code));
  const missing = languages.filter((l) => !covered.has(l.code));

  return (
    <div className="flex flex-col gap-8">
      <header>
        <p className="text-sm text-accent font-medium capitalize">{concept.category}</p>
        <h1 className="text-4xl font-semibold tracking-tight">“{concept.english}”</h1>
        {concept.aliases.length > 0 && (
          <p className="text-black/60 mt-1">Also: {concept.aliases.join(", ")}</p>
        )}
        <p className="text-sm text-black/60 mt-2">
          {covered.size} of {languages.length} sign languages covered.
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
          Nobody has recorded “{concept.english}” in any sign language yet.
        </p>
      )}

      {missing.length > 0 && (
        <section>
          <h2 className="font-semibold mb-3">Missing: help fill the gap</h2>
          <ul className="flex flex-wrap gap-2">
            {missing.map((l) => (
              <li key={l.code}>
                <Link
                  href={`/contribute?concept=${concept.slug}&lang=${l.code}`}
                  className="inline-block rounded-full border border-dashed border-amber-400 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100"
                >
                  {l.flag} {l.abbr} ＋
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
