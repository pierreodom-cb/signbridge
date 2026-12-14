"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loadTallies } from "@/lib/signer";
import { supabase } from "@/lib/supabase";
import { newsFor, snapshot, type OwnSign, type SeenSign } from "@/lib/today";

const KEY = "signbridge:seenAnswers";

/** Tells a signer what became of the signs they gave. Shown once per change, and only when there is something to say. */
export default function SinceLastTime() {
  const [news, setNews] = useState<ReturnType<typeof newsFor>>([]);
  const [own, setOwn] = useState<OwnSign[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      const { data } = await supabase.auth.getSession(); // never creates an account just to look
      const id = data.session?.user.id;
      if (!id) return;
      const { data: signs } = await supabase.from("signs").select("id, gloss, status").eq("contributor_id", id);
      if (!signs?.length) return;
      const tallies = await loadTallies(signs.map((s) => s.id));
      if (!live) return;
      const mine: OwnSign[] = signs.map((s) => ({ ...s, mine: tallies[s.id]?.mine ?? 0, valid: tallies[s.id]?.valid ?? 0 }));
      let seen: Record<string, SeenSign> = {};
      try { seen = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* start again */ }
      setOwn(mine);
      setNews(newsFor(mine, seen));
    })().catch(() => {}); // a greeting, not worth an error message
    return () => {
      live = false;
    };
  }, []);

  if (!news.length) return null;
  return (
    <section className="rounded-xl border-2 border-mark bg-surface p-5" aria-labelledby="since">
      <h2 id="since" className="text-xl font-bold">Since you were last here</h2>
      <ul className="mt-2 flex flex-col gap-1 text-lg">
        {news.slice(0, 5).map((n) => (
          <li key={n.id}>
            {n.approved
              ? <>Your sign <b>{n.gloss}</b> is approved. It&rsquo;s in the dictionary for good.</>
              : <>{n.approvals} {n.approvals === 1 ? "person" : "people"} said your sign <b>{n.gloss}</b> is right.</>}
          </li>
        ))}
        {news.length > 5 && <li className="text-black/65">And {news.length - 5} more of your signs.</li>}
      </ul>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" onClick={() => { localStorage.setItem(KEY, JSON.stringify(snapshot(own))); setNews([]); }} className="min-h-11 rounded-lg bg-accent px-4 font-semibold text-white">Got it</button>
        <Link href="/contribute" className="flex min-h-11 items-center font-semibold text-accent underline">Your signs</Link>
      </div>
    </section>
  );
}
