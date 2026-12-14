"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import AnswerButtons from "@/components/AnswerButtons";
import { RegionSelect } from "@/components/RegionPicker";
import { SignVideo } from "@/components/SignCard";
import { recordHref, isLetter, wordOf } from "@/lib/alphabet";
import { buzz } from "@/lib/buzz";
import { parseRegion } from "@/lib/regions";
import { ANSWERS, dayKey, pickReviews, type Answer, type Reviewable } from "@/lib/review";
import { savedSigner, saveSigner, sendAnswer, SIGNER_TYPES } from "@/lib/signer";
import { ASL, errorText as message, SIGN_COLUMNS, supabase, type Sign } from "@/lib/supabase";

// Today's signs stay the same after a refresh. "I don't know this sign" is remembered here and never sent.
const DAY_KEY = "signbridge:dailyReview";
const SKIP_KEY = "signbridge:reviewSkipped";
type Done = Answer | "skip";
type Day = { day: string; ids: string[]; done: Record<string, Done> };
type Item = Sign & { concepts: { english: string; slug: string; category: string } | null };

function stored<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
  } catch {
    return fallback;
  }
}

async function loadDay(): Promise<{ day: Day; items: Item[] }> {
  const today = dayKey();
  let day = stored<Day | null>(DAY_KEY, null);
  if (day?.day !== today || !day.ids.length) {
    const { data: session } = await supabase.auth.getSession();
    const userId = session.session?.user.id ?? null;
    const [open, mine] = await Promise.all([
      supabase.from("signs").select("id, concept_id, contributor_id, status, weighted_score, view, region, created_at")
        .eq("language_code", ASL).neq("status", "verified").order("created_at").limit(1000),
      userId ? supabase.from("sign_votes").select("sign_id").eq("user_id", userId) : null,
    ]);
    if (open.error) throw open.error;
    if (mine?.error) throw mine.error;
    const exclude = [...(mine?.data ?? []).map((v) => v.sign_id as string), ...stored<string[]>(SKIP_KEY, [])];
    const picked = pickReviews((open.data ?? []) as Reviewable[], { userId, region: savedSigner().region, exclude });
    day = { day: today, ids: picked.map((s) => s.id), done: {} };
    localStorage.setItem(DAY_KEY, JSON.stringify(day));
  }
  if (!day.ids.length) return { day, items: [] };
  const { data, error } = await supabase.from("signs").select(`${SIGN_COLUMNS}, concepts(english, slug, category)`).in("id", day.ids);
  if (error) throw error;
  // A sign its owner has since deleted simply drops out.
  const byId = new Map(((data ?? []) as unknown as Item[]).map((s) => [s.id, s]));
  return { day, items: day.ids.flatMap((id) => byId.get(id) ?? []) };
}

export default function Review() {
  const [ready, setReady] = useState<boolean | null>(null); // has this person said who they are?
  const [day, setDay] = useState<Day | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [changing, setChanging] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const known = savedSigner().type !== null;
      if (known !== ready) return setReady(known);
      if (!known) return;
      try {
        const loaded = await loadDay();
        if (!live) return;
        setDay(loaded.day);
        setItems(loaded.items);
        setErr(null);
      } catch (e) {
        if (live) setErr(`Couldn't load today's signs: ${message(e)}`);
      }
    })();
    return () => {
      live = false;
    };
  }, [ready]);

  if (ready === null) return <p className="text-black/65">Loading…</p>;
  if (!ready) return <AboutYou onSaved={() => setReady(true)} />;
  if (!day) return err ? <p role="alert" className="text-sm text-rose-700">{err}</p> : <p className="text-black/65">Loading…</p>;

  /** Moves to another sign (or the end), bringing its video back into view on a phone. */
  function show(id: string | null) {
    setChanging(id);
    requestAnimationFrame(() => {
      card.current?.focus({ preventScroll: true });
      card.current?.scrollIntoView({ block: "start" });
    });
  }

  async function finish(id: string, done: Done, note = "") {
    setBusy(true);
    setErr(null);
    try {
      if (done === "skip") localStorage.setItem(SKIP_KEY, JSON.stringify([...new Set([...stored<string[]>(SKIP_KEY, []), id])]));
      else {
        // Resend who they are in case it was only saved on this device: the answer is weighted by it.
        const me = savedSigner();
        await saveSigner(me.type ?? "", me.region);
        await sendAnswer(id, done, note);
      }
      const next = { ...day!, done: { ...day!.done, [id]: done } };
      localStorage.setItem(DAY_KEY, JSON.stringify(next));
      setDay(next);
      buzz("done");
      show(null);
    } catch (e) {
      setErr(`That didn't save: ${message(e)}`);
      buzz("problem");
    } finally {
      setBusy(false);
    }
  }

  const current = items.find((s) => s.id === changing) ?? items.find((s) => !day.done[s.id]);
  const answered = items.filter((s) => day.done[s.id] && s.id !== current?.id);
  const word = (s: Item) => (s.concepts ? wordOf(s.concepts) : s.gloss.toLowerCase());

  return (
    <div className="flex flex-col gap-6">
      {current ? (
        <section key={current.id} ref={card} tabIndex={-1} className="scroll-mt-20 outline-none" aria-label={`Sign for ${word(current)}`}>
          <SignVideo sign={current} />
          <div className="mt-5 flex flex-col gap-4">
            <div>
              <p className="text-sm text-black/65">Sign {items.indexOf(current) + 1} of {items.length}</p>
              <h2 className="mt-1 text-3xl font-bold">{current.concepts && isLetter(current.concepts) ? <>Is this the letter {word(current)}?</> : <>Is this a sign for &ldquo;{word(current)}&rdquo;?</>}</h2>
              <p className="mt-1 text-sm text-black/65">
                {[
                  current.contributor_name && `Signed by ${current.contributor_name}`,
                  parseRegion(current.region) && `learned in ${parseRegion(current.region)}`,
                  current.is_deaf_contributor && "Deaf or hard of hearing",
                  current.variant,
                ].filter(Boolean).join(" · ")}
              </p>
            </div>
            <AnswerButtons answer={day.done[current.id] === "skip" ? null : ((day.done[current.id] as Answer) ?? null)} busy={busy} onAnswer={(a, note) => finish(current.id, a, note)} />
            {current.id === changing ? (
              // An answer that's already sent can be changed, not skipped.
              <button type="button" disabled={busy} onClick={() => show(null)} className="hit self-start text-sm text-black/65 underline disabled:opacity-50">
                Leave it as it was
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => finish(current.id, "skip")} className="hit self-start text-sm text-black/65 underline disabled:opacity-50">
                I don&rsquo;t know this sign, skip it
              </button>
            )}
            {err && <p role="alert" className="text-sm text-rose-700">{err}</p>}
          </div>
        </section>
      ) : (
        <section ref={card} tabIndex={-1} className="scroll-mt-20 border-l-8 border-mark pl-5 outline-none" role="status">
          <h2 className="text-xl font-semibold">{items.length ? "That's today's review. Thank you." : "Nothing to review right now."}</h2>
          <p className="mt-1 text-black/65">
            {items.length
              ? "Three is enough for one day. Your answers help decide which signs are approved."
              : "Every sign is approved, is yours, or already has your answer. You can show one of your own."}
          </p>
          <Link href="/contribute" className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-accent px-5 font-bold text-white">Show a sign</Link>
        </section>
      )}

      {answered.length > 0 && (
        <section aria-label="Your answers today">
          <h2 className="text-sm font-medium text-black/70">Your answers today</h2>
          <ul className="mt-2 divide-y divide-black/5 border-y border-black/10">
            {answered.map((s) => {
              const done = day.done[s.id];
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                  <span className="font-medium">{word(s)}</span>
                  <span className="text-black/65">{done === "skip" ? "Skipped" : ANSWERS.find((a) => a.id === done)!.label}</span>
                  <span className="ml-auto flex gap-4">
                    {(done === "valid" || done === "wrong") && s.concepts && (
                      <Link href={recordHref(s.concepts)} className="hit text-accent underline">Record your version</Link>
                    )}
                    <button type="button" disabled={busy} onClick={() => show(s.id)} className="hit text-black/65 underline">Change</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Asked once. Answers are weighted by this, and a sign needs a Deaf or hard-of-hearing approval to be approved. */
function AboutYou({ onSaved }: { onSaved: () => void }) {
  const [type, setType] = useState("");
  const [region, setRegion] = useState<string | null>(() => savedSigner().region);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = "mt-1 min-h-11 w-full rounded-lg border-2 border-accent/30 bg-surface px-3 font-normal";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await saveSigner(type === "private" ? "" : type, region);
          onSaved();
        } catch (e) {
          setErr(`That didn't save: ${message(e)}`);
          setBusy(false);
        }
      }}
    >
      <h2 className="text-lg font-semibold">First, about you</h2>
      <label className="text-sm font-medium">
        I am
        <select required value={type} onChange={(e) => setType(e.target.value)} className={input}>
          <option value="" disabled>Choose one</option>
          {SIGNER_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          <option value="private">Prefer not to say</option>
        </select>
      </label>
      <label className="text-sm font-medium">
        Where you learned to sign <span className="font-normal text-black/65">(optional)</span>
        <RegionSelect value={region} onChange={setRegion} empty="Choose a state or province" elsewhere className={input} />
      </label>
      <p className="text-sm text-black/65">
        This stays private when you review. Deaf and hard-of-hearing signers&rsquo; answers count double, and you&rsquo;ll see signs from
        your region first.
      </p>
      <button disabled={busy} className="min-h-11 self-start rounded-lg bg-accent px-5 font-bold text-white disabled:opacity-50">
        {busy ? "Saving…" : "Start reviewing"}
      </button>
      {err && <p role="alert" className="text-sm text-rose-700">{err}</p>}
    </form>
  );
}
