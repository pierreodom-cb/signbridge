"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SaveButton from "@/components/SaveButton";
import { StatusBadge } from "@/components/SignCard";
import SignPlayer from "@/components/SignPlayer";
import SignTile, { PlayHint } from "@/components/SignTile";
import { isLetter, recordHref, wordOf } from "@/lib/alphabet";
import { parseRegion } from "@/lib/regions";
import { dayKey } from "@/lib/review";
import { ASL, SIGN_COLUMNS, signVideoSrc, supabase, type Concept, type Sign } from "@/lib/supabase";
import { pickForDay } from "@/lib/today";

type Row = Sign & { concepts: Pick<Concept, "slug" | "english" | "category"> | null };
type Word = Pick<Concept, "id" | "slug" | "english" | "category">;
const SHOWN_KEY = "signbridge:todayShown";

/** Opens on a person signing, not on a paragraph of English. The English stays hidden until it's asked for, so a
 *  signer can just watch and a learner gets to guess. */
export default function Today() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [missing, setMissing] = useState<Word[]>([]);
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState("");

  useEffect(() => {
    let live = true;
    const today = dayKey();
    setDay(today);
    setShown(localStorage.getItem(SHOWN_KEY) === today);
    Promise.all([
      supabase.from("signs").select(`${SIGN_COLUMNS}, concepts(slug, english, category)`).eq("language_code", ASL).neq("status", "disputed").order("created_at", { ascending: false }).limit(500),
      supabase.from("concepts").select("id, slug, english, category").order("id").limit(1000),
    ]).then(([s, c]) => {
      if (!live) return;
      if (s.error || c.error) return setFailed(true);
      setFailed(false);
      const usable = (s.data as unknown as Row[]).filter((r) => r.concepts && r.view !== "side" && signVideoSrc(r));
      const have = new Set(usable.map((r) => r.concept_id));
      setRows(usable);
      setMissing((c.data as Word[]).filter((w) => !isLetter(w) && !have.has(w.id)));
    });
    return () => {
      live = false;
    };
  }, []);

  if (failed) return <p role="alert" className="text-rose-700">Today&rsquo;s sign didn&rsquo;t load. Check your connection and reload the page.</p>;
  if (!rows) return <div className="sign-frame aspect-[4/3] max-w-2xl" role="status" aria-label="Loading today's sign" />;

  // Approved signs first: what everyone sees today should be one the community stands behind.
  // Letters are for looking up, not a sign of the day.
  const words = rows.filter((r) => !isLetter(r.concepts!));
  const approved = words.filter((r) => r.status === "verified");
  const sign = pickForDay(approved.length ? approved : words, day);
  const need = pickForDay(missing, day);
  const newest = rows.filter((r, i) => r.concept_id !== sign?.concept_id && rows.findIndex((x) => x.concept_id === r.concept_id) === i).slice(0, 4);

  if (!sign)
    return need ? (
      <section className="sign-frame p-6 text-white sm:p-10" aria-labelledby="need">
        <p className="text-lg">{rows.length ? "Today\u2019s word is" : "Nobody has signed here yet. Today\u2019s word is"}</p>
        <h1 id="need" className="mt-2 text-5xl font-bold sm:text-7xl">{need.english}</h1>
        <p className="mt-5 max-w-lg text-lg">
          If you sign, show how you sign it. It takes about a minute, your name goes on it if you want, and you can delete it any time.
        </p>
        <Link href={recordHref(need)} className="mt-6 inline-flex min-h-12 items-center rounded-lg bg-mark px-5 text-lg font-bold text-foreground">Sign it</Link>
      </section>
    ) : null;

  const word = wordOf(sign.concepts!);
  const same = rows.filter((r) => r.concept_id === sign.concept_id).length;
  return (
    <div className="flex flex-col gap-14">
      <section className="grid gap-x-10 gap-y-6 lg:grid-cols-[3fr_2fr]" aria-labelledby="today">
        <SignPlayer src={signVideoSrc(sign)!} label={shown ? `Sign for ${word}` : "Today's sign"} />
        <div className="flex flex-col items-start gap-5">
          <h1 id="today" className="text-xl font-semibold">Today&rsquo;s sign</h1>
          {shown ? (
            <>
              <p className="text-5xl font-bold sm:text-6xl" aria-live="polite">{word}</p>
              <p className="text-lg text-black/75">
                {sign.contributor_name ? `Signed by ${sign.contributor_name}` : "Signed by a SignBridge signer"}
                {parseRegion(sign.region) && `, who learned in ${parseRegion(sign.region)}`}.
              </p>
              <StatusBadge status={sign.status} />
              <div className="flex flex-wrap gap-3">
                <SaveButton slug={sign.concepts!.slug} />
                <Link href={`/concept/${sign.concepts!.slug}`} className="flex min-h-11 items-center rounded-lg border-2 border-accent/30 bg-surface px-4 font-semibold">
                  {same > 1 ? `See all ${same} ways` : "About this sign"}
                </Link>
              </div>
              <p className="text-black/75">
                Sign it another way? <Link href={recordHref(sign.concepts!)} className="font-semibold text-accent underline">Show yours</Link>
              </p>
            </>
          ) : (
            <>
              <p className="text-lg text-black/75">Watch first. Do you know this one?</p>
              <button
                type="button"
                onClick={() => { localStorage.setItem(SHOWN_KEY, day); setShown(true); }}
                className="min-h-12 rounded-lg bg-mark px-5 text-lg font-bold"
              >
                Show the English
              </button>
            </>
          )}
        </div>
      </section>

      {newest.length > 0 && (
        <section aria-labelledby="newest">
          <h2 id="newest" className="text-2xl font-bold">Just recorded</h2>
          <PlayHint />
          <ul className="mt-4 grid grid-cols-2 gap-x-5 gap-y-6 lg:grid-cols-4">
            {newest.map((s) => <SignTile key={s.id} src={signVideoSrc(s)!} word={wordOf(s.concepts!)} href={`/concept/${s.concepts!.slug}`} detail={parseRegion(s.region)} />)}
          </ul>
        </section>
      )}

      {need && (
        <p className="border-l-8 border-mark pl-5 text-lg">
          No one has shown <b>{need.english}</b> yet.{" "}
          <Link href={recordHref(need)} className="font-semibold text-accent underline">Show how you sign it</Link>
        </p>
      )}
    </div>
  );
}
