"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AboutYou from "@/components/AboutYou";
import { ALPHABET, LETTERS, MOVING, nextStep, passCount, passesFor, stepFor, withTake, type Counts, type Step } from "@/lib/alphabet";
import { buzz } from "@/lib/buzz";
import type { View } from "@/lib/engine";
import { publishTake, saveContributor, savedContributor, type Contributor } from "@/lib/publish";
import { errorText, supabase } from "@/lib/supabase";
import MyTakes from "../MyTakes";
import Recorder, { type Recording } from "../Recorder";

/** Long enough to settle into a letter and hold it. */
const LETTER_MS = 2500;
const MIN_HAND_MS = 800;
const SKIP_SIDE_KEY = "signbridge:skipSide";
const PASS_NAME = (view: View, pass: number) => (view === "side" ? "From the side" : pass ? "Facing the camera again" : "Facing the camera");

type Take = { letter: string; view: View; recording: Recording };

/** A to Z in one sitting: keep a take and the next letter's countdown starts by itself, while the last one uploads. */
export default function AlphabetRecorder() {
  const params = useSearchParams();
  const asked = params.get("letter")?.toLowerCase() ?? "";
  const [ids, setIds] = useState<Record<string, number> | null>(null); // letter → its dictionary entry
  const [counts, setCounts] = useState<Counts>({});
  const [step, setStep] = useState<Step | null>(null);
  const [skipSide, setSkipSide] = useState(false);
  const [me, setMe] = useState<Contributor>({ name: "", type: "", region: null, consent: true });
  const [recording, setRecording] = useState<Recording | null>(null);
  const [round, setRound] = useState(0); // a new one for every letter shown
  const [auto, setAuto] = useState(false);
  const [waiting, setWaiting] = useState(0); // uploads still going
  const [failed, setFailed] = useState<(Take & { why: string })[]>([]);
  const [saved, setSaved] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const fronts = useRef<Record<string, string>>({}); // letter → this signer's front take, to pair the side one with
  const profile = useRef(""); // the version of "About you" that has been saved
  const kept = useRef<Recording | null>(null);
  const passes = passesFor(skipSide);

  useEffect(() => {
    let live = true;
    setMe(savedContributor());
    const skip = localStorage.getItem(SKIP_SIDE_KEY) === "1";
    setSkipSide(skip);
    (async () => {
      const { data: words, error } = await supabase.from("concepts").select("id, slug").eq("category", ALPHABET);
      if (error) throw error;
      const byLetter = Object.fromEntries((words ?? []).map((w) => [w.slug.slice(-1), w.id as number]));
      const have: Counts = {};
      const { data: session } = await supabase.auth.getSession(); // don't create an account just to look
      const uid = session.session?.user.id;
      if (uid && words?.length) {
        const mine = await supabase.from("signs").select("id, concept_id, view").eq("contributor_id", uid).in("concept_id", words.map((w) => w.id)).order("created_at");
        if (mine.error) throw mine.error;
        const letterOf = new Map(Object.entries(byLetter).map(([l, id]) => [id, l]));
        for (const t of mine.data) {
          const l = letterOf.get(t.concept_id)!;
          const view: View = t.view === "side" ? "side" : "front";
          have[l] ??= { front: 0, side: 0 };
          have[l][view]++;
          if (view === "front") fronts.current[l] ??= t.id;
        }
      }
      if (!live) return;
      setCounts(have);
      setIds(byLetter);
      setStep(LETTERS.includes(asked) ? stepFor(have, passesFor(skip), asked) : nextStep(have, passesFor(skip)));
    })().catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [asked]);

  // Closing the page would lose takes that haven't finished uploading.
  const unsaved = waiting > 0 || failed.length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  /** One upload at a time, in order, so a side take can find its front take. */
  function upload(take: Take) {
    setWaiting((n) => n + 1);
    const by = me;
    queue.current = queue.current.then(async () => {
      try {
        const version = JSON.stringify(by);
        if (profile.current !== version) {
          await saveContributor(by);
          profile.current = version;
        }
        const id = await publishTake({ conceptId: ids![take.letter], gloss: take.letter.toUpperCase(), recording: take.recording, view: take.view, pairedId: fronts.current[take.letter], by });
        if (take.view === "front") fronts.current[take.letter] ??= id;
        setSaved((n) => n + 1);
      } catch (e) {
        buzz("problem");
        setCounts((c) => withTake(c, take.letter, take.view, -1));
        setFailed((f) => [...f, { ...take, why: errorText(e) }]);
      } finally {
        setWaiting((n) => n - 1);
      }
    });
  }

  function go(to: Step | null, byItself = false) {
    setRecording(null);
    setStep(to);
    setAuto(byItself);
    setRound((n) => n + 1);
  }

  function setSide(skip: boolean) {
    localStorage.setItem(SKIP_SIDE_KEY, skip ? "1" : "0");
    setSkipSide(skip);
    go(nextStep(counts, passesFor(skip)));
  }

  function keep() {
    if (!recording || !step || kept.current === recording) return; // a double press must not publish it twice
    kept.current = recording;
    const { letter, view } = step;
    upload({ letter, view, recording });
    buzz("done");
    const after = withTake(counts, letter, view);
    setCounts(after);
    const to = nextStep(after, passes, letter);
    // Between passes the signer has to turn, so the next one waits for them.
    go(to, to?.pass === step.pass);
  }

  function retry() {
    const again = failed;
    setFailed([]);
    for (const t of again) {
      setCounts((c) => withTake(c, t.letter, t.view));
      upload(t);
    }
  }

  if (loadError) return <p role="alert" className="text-rose-700">The alphabet didn&rsquo;t load: {loadError}. Reload the page to try again.</p>;
  if (!ids) return <p className="text-black/65">Loading…</p>;
  if (Object.keys(ids).length < LETTERS.length) return <p role="alert">The alphabet isn&rsquo;t in the dictionary yet.</p>;

  const letter = step?.letter.toUpperCase() ?? "";
  const seen = recording?.detectedView;
  const wrongAngle = !!step && (seen === "front" || seen === "side") && seen !== step.view;
  const unclear = !!recording && (recording.landmarks.length !== 16 || recording.handsMs < MIN_HAND_MS);
  const pass = step?.pass ?? passes.length - 1;
  const done = passCount(counts, passes, pass);
  const startOfPass = !!step && pass > 0 && done === 0;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-bold sm:text-4xl">Record the alphabet</h1>
        <p className="mt-1 text-black/75 sm:text-lg">Keep a take and the next letter starts by itself. Stop any time: your place is saved.</p>
      </header>

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          {step ? (
            <>
              {startOfPass && (
                <p role="status" className="border-l-8 border-mark pl-4 text-lg">
                  {step.view === "side"
                    ? <><b>All 26 letters are in.</b> You can stop here. Going through once more from the side shows the camera the depth of each handshape.</>
                    : <><b>Last time through.</b> Face the camera again. Small differences between takes help.</>}
                </p>
              )}
              <p className="flex justify-between gap-4 font-semibold">
                {PASS_NAME(step.view, pass)} <span className="font-normal text-black/65">{done} of 26 done</span>
              </p>
              <Recorder takeKey={String(round)} auto={auto} maxMs={LETTER_MS} cue={letter} view={step.view} onRecorded={setRecording} action={recording && (
                <div className="flex flex-col gap-3">
                  {unclear && <p role="alert" className="font-semibold text-rose-700">The camera couldn&rsquo;t follow your hand. Keep it inside the picture and record again.</p>}
                  {!unclear && wrongAngle && (
                    <p role="status" className="font-semibold">
                      {step.view === "side" ? "It looks like you were facing the camera. Turn to the side and record again, or keep it if you did turn." : "It looks like you were turned to the side. Face the camera and record again, or keep it if you were facing it."}
                    </p>
                  )}
                  {!unclear && (
                    <button type="button" onClick={keep} className="min-h-14 rounded-lg bg-accent px-5 text-xl font-bold text-white">
                      Keep {letter}
                    </button>
                  )}
                </div>
              )}>
                <p className="border-l-8 border-mark pl-4 text-lg" role="note">
                  {MOVING.has(step.letter)
                    ? <><b>{letter} moves.</b> Draw it once after &ldquo;Sign now&rdquo;, then hold.</>
                    : <><b>Hold {letter} still</b> until the yellow frame goes away.</>}
                </p>
              </Recorder>
              {step.view === "side" && (
                <button type="button" onClick={() => setSide(true)} className="min-h-11 self-start text-black/70 underline">
                  Can&rsquo;t turn? Skip the side view
                </button>
              )}
            </>
          ) : (
            <div role="status" className="border-l-8 border-mark pl-5">
              <h2 className="text-2xl font-bold">You recorded the whole alphabet. Thank you.</h2>
              <p className="mt-1 text-lg text-black/75">Next, Deaf and hard-of-hearing signers look at each letter and approve it.</p>
              <Link href="/coverage" className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-accent px-5 font-bold text-white">See it in the dictionary</Link>
            </div>
          )}

          {skipSide && pass > 0 && (
            <button type="button" onClick={() => setSide(false)} className="min-h-11 self-start text-black/70 underline">Record the side view too</button>
          )}
          {waiting > 0 && <p role="status" className="text-black/65"><span className="spinner mr-2" aria-hidden />Saving {waiting === 1 ? "1 letter" : `${waiting} letters`}. Keep this page open.</p>}
          {failed.length > 0 && (
            <div role="alert" className="rounded-lg border-2 border-rose-700 p-4">
              <p className="font-semibold">{[...new Set(failed.map((f) => f.letter.toUpperCase()))].join(", ")} didn&rsquo;t save.</p>
              <p className="text-sm text-black/75">{failed[0].why}</p>
              <button type="button" onClick={retry} className="mt-3 min-h-11 rounded-lg bg-accent px-4 font-semibold text-white">Try again</button>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="letters">
            <h2 id="letters" className="text-xl font-bold">Letters</h2>
            <p className="text-sm text-black/65">Press a letter to record it next.</p>
            <ul className="mt-3 grid grid-cols-7 gap-2 sm:grid-cols-9 lg:grid-cols-7">
              {LETTERS.map((l) => {
                const c = counts[l] ?? { front: 0, side: 0 };
                const takes = Math.min(passes.length, c.front + c.side);
                const on = step?.letter === l;
                return (
                  <li key={l}>
                    <button
                      type="button"
                      aria-current={on ? "step" : undefined}
                      aria-label={`${l.toUpperCase()}, ${takes} of ${passes.length} takes`}
                      onClick={() => go(stepFor(counts, passes, l))}
                      className={`flex min-h-12 w-full flex-col items-center justify-center rounded-lg border-2 text-lg font-bold leading-none ${on ? "border-mark bg-mark" : takes ? "border-accent/50 bg-accent/10" : "border-accent/20 bg-surface"}`}
                    >
                      {l.toUpperCase()}
                      <span aria-hidden className="mt-1 text-[10px] leading-none tracking-widest">{"●".repeat(takes)}{"○".repeat(passes.length - takes)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <AboutYou value={me} onChange={setMe} />
          <p className="text-sm text-black/65">Anyone can watch and share your letters if they credit you (CC BY 4.0).</p>
          <MyTakes refresh={saved} />
          <Link href="/contribute" className="font-semibold text-accent underline">Record a word instead</Link>
        </div>
      </div>
    </div>
  );
}
