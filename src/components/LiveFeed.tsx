"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ASL, isConfigured, supabase, type Concept, type Sign } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";
import { SignVideo, StatusBadge } from "./SignCard";

type Row = Sign & { concepts: Pick<Concept, "slug" | "english"> | null };

export default function LiveFeed() {
  const { byCode } = useLanguages();
  const [rows, setRows] = useState<Row[]>([]);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!isConfigured) return;
    const load = () =>
      supabase
        .from("signs")
        .select("*, concepts(slug, english)")
        .eq("language_code", ASL)
        .order("created_at", { ascending: false })
        .limit(8)
        .then(({ data }) => setRows((data ?? []) as Row[]));
    load();
    const channel = supabase
      .channel("signs-feed")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "signs" }, (payload) => {
        setFlash((payload.new as Sign).id);
        load();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "signs" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  return (
    <section aria-labelledby="feed-title">
      <div className="flex items-center gap-2 mb-3">
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
        </span>
        <h2 id="feed-title" className="font-semibold">Live ASL contributions</h2>
        <span className="text-xs text-black/50">Supabase Realtime</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-black/60 rounded-2xl border border-dashed border-black/20 p-6 text-center">
          No signs yet. <Link href="/contribute" className="underline text-accent">Record the first one.</Link>
        </p>
      ) : (
        <ul className="grid grid-cols-2 md:grid-cols-4 gap-3 enter-stagger">
          {rows.map((s) => {
            const l = byCode[s.language_code];
            return (
              <li key={s.id} className={`rounded-xl overflow-hidden bg-white border transition ${flash === s.id ? "enter border-accent ring-2 ring-accent/40" : "border-black/10"}`}>
                <Link href={`/concept/${s.concepts?.slug ?? ""}`}>
                  <SignVideo sign={s} />
                  <div className="p-2.5 text-sm flex items-center gap-2">
                    <span className="font-semibold text-accent">ASL</span>
                    <span className="font-mono uppercase truncate">{s.gloss}</span>
                    <span className="ml-auto"><StatusBadge status={s.status} /></span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
