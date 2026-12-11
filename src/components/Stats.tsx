"use client";

import { useEffect, useState } from "react";
import { ASL, isConfigured, supabase } from "@/lib/supabase";

export default function Stats() {
  const [s, setS] = useState({ languages: 0, concepts: 0, signs: 0, verified: 0 });
  useEffect(() => {
    if (!isConfigured) return;
    const count = (table: string, f?: (q: any) => any) => {
      let q: any = supabase.from(table).select("*", { count: "exact", head: true });
      if (f) q = f(q);
      return q.then((r: { count: number | null }) => r.count ?? 0);
    };
    Promise.all([
      count("concepts"),
      count("signs", (q) => q.eq("language_code", ASL)),
      count("signs", (q) => q.eq("language_code", ASL).not("landmarks", "is", null)),
      count("signs", (q) => q.eq("language_code", ASL).eq("status", "verified")),
    ]).then(([languages, concepts, signs, verified]) => setS({ languages, concepts, signs, verified }));
  }, []);
  const items = [
    ["English words tracked", s.languages],
    ["ASL signs recorded", s.concepts],
    ["Signs the camera knows", s.signs],
    ["Community-verified", s.verified],
  ] as const;
  return (
    <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-2xl bg-white border border-black/10 p-4">
          <dt className="text-xs text-black/50">{label}</dt>
          <dd className="text-3xl font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
