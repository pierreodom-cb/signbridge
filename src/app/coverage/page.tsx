"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ASL, isConfigured, supabase, type Concept } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";

type Cell = { concept_id: number; language_code: string; status: string };

export default function CoveragePage() {
  const { languages: all } = useLanguages();
  const languages = all.filter((l) => l.code === ASL);
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [cells, setCells] = useState<Cell[]>([]);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (!isConfigured) return;
    supabase.from("concepts").select("*").order("category").order("english").then(({ data }) => setConcepts(data ?? []));
    supabase.from("signs").select("concept_id, language_code, status").eq("language_code", ASL).then(({ data }) => setCells(data ?? []));
  }, []);

  const map = new Map<string, string>();
  for (const c of cells) {
    const k = `${c.concept_id}:${c.language_code}`;
    if (map.get(k) !== "verified") map.set(k, c.status);
  }
  const shown = concepts.filter(
    (c) => !filter || c.english.includes(filter.toLowerCase()) || c.aliases.some((a) => a.includes(filter.toLowerCase())),
  );
  const total = concepts.length * languages.length;
  const pct = total ? Math.round((map.size / total) * 1000) / 10 : 0;

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">ASL dictionary</h1>
        <p className="text-black/60 mt-1">
          Every English word we track, and whether it has a recorded ASL sign. {pct}% filled. Click an empty square to
          record that sign.
        </p>
      </header>
      <input
        placeholder="Filter: hello, doctor, help…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="rounded-xl border border-black/15 px-3 py-2 max-w-sm bg-white"
        aria-label="Filter concepts"
      />
      <div className="overflow-auto rounded-2xl border border-black/10 bg-white">
        <table className="text-sm border-collapse">
          <thead className="sticky top-0 bg-white">
            <tr>
              <th className="text-left p-2 min-w-40">Concept</th>
              {languages.map((l) => (
                <th key={l.code} className="p-2 font-medium text-xs" title={l.name}>
                  <div>{l.flag}</div>
                  {l.abbr}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.id} className="border-t border-black/5">
                <td className="p-2">
                  <Link href={`/concept/${c.slug}`} className="hover:underline">{c.english}</Link>
                  <span className="text-[10px] text-black/40 ml-1">{c.category}</span>
                </td>
                {languages.map((l) => {
                  const st = map.get(`${c.id}:${l.code}`);
                  const color = st === "verified" ? "bg-emerald-500" : st === "disputed" ? "bg-rose-400" : st ? "bg-sky-300" : "bg-slate-100 hover:bg-amber-200";
                  return (
                    <td key={l.code} className="p-1 text-center">
                      <Link
                        href={st ? `/concept/${c.slug}` : `/contribute?concept=${c.slug}&lang=${l.code}`}
                        className={`block w-7 h-7 mx-auto rounded-md ${color}`}
                        aria-label={`${c.english} in ${l.abbr}: ${st ?? "missing"}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-black/50 flex gap-4">
        <span><span className="inline-block w-3 h-3 rounded bg-emerald-500 align-middle" /> verified</span>
        <span><span className="inline-block w-3 h-3 rounded bg-sky-300 align-middle" /> pending</span>
        <span><span className="inline-block w-3 h-3 rounded bg-rose-400 align-middle" /> disputed</span>
        <span><span className="inline-block w-3 h-3 rounded bg-slate-100 border align-middle" /> missing</span>
      </p>
    </div>
  );
}
