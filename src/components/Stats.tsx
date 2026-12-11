"use client";

import { useEffect, useState } from "react";
import { ASL, isConfigured, supabase } from "@/lib/supabase";

/** Counts up to the value (ease-out), so changes feel alive. */
function CountUp({ value }: { value: number | null }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (value === null) return;
    const from = shown;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 500);
      setShown(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  if (value === null) return <span className="skeleton inline-block h-8 w-14 align-middle" />;
  return <>{shown}</>;
}

export default function Stats() {
  const [s, setS] = useState<{ words: number; signs: number; learned: number; verified: number } | null>(null);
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
    ]).then(([words, signs, learned, verified]) => setS({ words, signs, learned, verified }));
  }, []);
  const items = [
    ["English words tracked", s?.words],
    ["ASL signs recorded", s?.signs],
    ["Signs the camera knows", s?.learned],
    ["Community-verified", s?.verified],
  ] as const;
  return (
    <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {items.map(([label, value]) => (
        <div key={label} className="lift rounded-2xl bg-surface border border-black/[0.08] p-4">
          <dt className="text-xs text-black/50">{label}</dt>
          <dd className="text-3xl font-semibold tabular-nums mt-1">
            <CountUp value={value ?? null} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
