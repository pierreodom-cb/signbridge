"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import AboutYou, { inputStyle as input } from "@/components/AboutYou";
import { isLetter, recordHref } from "@/lib/alphabet";
import { buzz } from "@/lib/buzz";
import type { View } from "@/lib/engine";
import { publishTake, saveContributor, savedContributor, type Contributor } from "@/lib/publish";
import { ensureUser, errorText, isConfigured, supabase, type Concept } from "@/lib/supabase";
import MyTakes from "./MyTakes";
import Recorder, { LONG_TAKE_MS, type Recording } from "./Recorder";

/** The sign a take belongs to, the same however the meaning or gloss was typed. */
const signKey = (s: string) => s.trim().toUpperCase().replace(/[.,!?;:]+/g, "").replace(/\s+/g, " ");
/** A sentence or several words: SignBridge learns one sign per take. */
const looksLikePhrase = (s: string) => /[?.!,;:]/.test(s.trim()) || s.trim().split(/\s+/).length >= 3;

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const TAKES_GOAL = 3;
/** Take 1 facing the camera, take 2 turned 90° (handshape depth, distance from the body), take 3 facing again. */
const VIEW_PLAN: View[] = ["front", "side", "front"];

export default function ContributeForm() {
  const params = useSearchParams();
  const router = useRouter();
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [conceptText, setConceptText] = useState("");
  const [gloss, setGloss] = useState("");
  const [variant, setVariant] = useState("");
  const [handshape, setHandshape] = useState("");
  const [location, setLocation] = useState("");
  const [movement, setMovement] = useState("");
  const [notes, setNotes] = useState("");
  const [me, setMe] = useState<Contributor>({ name: "", type: "", region: null, consent: true });
  const [regionAsked, setRegionAsked] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [errKey, setErrKey] = useState(0);
  const fail = (msg: string) => { buzz("problem"); setStatus(msg); setIsError(true); setErrKey((k) => k + 1); };
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const takesOf = (g: string) => saved.filter((x) => x === g).length;
  const [frontTake, setFrontTake] = useState<Record<string, string>>({}); // gloss → first front take id
  const [skipSide, setSkipSide] = useState<Record<string, boolean>>({});
  // Soft checks the signer has already been warned about (pressing Publish again keeps the take).
  const [warned, setWarned] = useState<string[]>([]);
  const warnOnce = (id: string, msg: string) => {
    if (warned.includes(id)) return false;
    setWarned((w) => [...w, id]);
    fail(msg);
    return true;
  };
  const currentGloss = signKey(gloss || conceptText);
  const takeIndex = takesOf(currentGloss);
  const plannedView: View = skipSide[currentGloss] ? "front" : VIEW_PLAN[Math.min(takeIndex, VIEW_PLAN.length - 1)];

  useEffect(() => setMe(savedContributor()), []);
  useEffect(() => {
    if (!isConfigured) return;
    supabase.from("concepts").select("*").order("english").then(({ data }) => {
      setConcepts(data ?? []);
      const pre = (data as Concept[] | null)?.find((c) => c.slug === params.get("concept"));
      if (pre && isLetter(pre)) return router.replace(recordHref(pre));
      if (pre) {
        setConceptText(pre.english);
        setGloss(pre.english.toUpperCase().replace(/\s+/g, "-"));
      }
    });
  }, [params, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!recording) return fail("Record the sign first.");
    if (recording.landmarks.length !== 16) return fail("No hands were detected in that take. Keep both hands in frame and record again.");
    if (!conceptText.trim()) return fail("Pick or type a meaning.");
    if (!slugify(conceptText)) return fail("Write the meaning in English letters.");
    if (/^[a-z]$/i.test(conceptText.trim()) || /^letter [a-z]$/i.test(conceptText.trim())) return fail("Letters have their own page. Press “Record the fingerspelled alphabet” at the top.");
    if (looksLikePhrase(conceptText) && warnOnce("phrase", `“${conceptText.trim()}” looks like a phrase. SignBridge learns one sign per take: record each word as its own sign. If this really is a single sign, press Publish again.`)) return;
    if (recording.handsMs > LONG_TAKE_MS && warnOnce("long", `Your hands were signing for ${(recording.handsMs / 1000).toFixed(1)} s, which is long for one sign. Sign the word once and re-record, or press Publish again to keep this take.`)) return;
    if (!me.region && !regionAsked) {
      setRegionAsked(true);
      return fail("Where did you learn to sign? Pick your state or province under “About you”, so people from there see your version first. Or press Publish again to leave it blank.");
    }
    const detected = recording.detectedView;
    if (detected && detected !== "angled" && detected !== plannedView && warnOnce("view",
        plannedView === "side"
          ? "This take looks like you were facing the camera. Turn 90° (signing hand closest to the camera) and re-record, or press Publish again to keep it as a front take."
          : "This take looks like you were turned sideways. Face the camera and re-record, or press Publish again to keep it as a side take.",
      )) return;
    // Store the angle the landmarks show; fall back to the planned one when it's unclear.
    const view: View = detected === "front" || detected === "side" ? detected : plannedView;
    setIsError(false);
    setBusy(true);
    try {
      await ensureUser();
      await saveContributor(me);
      setStatus("Saving…");
      let concept = concepts.find((c) => c.english.toLowerCase() === conceptText.trim().toLowerCase());
      if (!concept) {
        const { data, error } = await supabase
          .from("concepts")
          .insert({ slug: slugify(conceptText), english: conceptText.trim().toLowerCase(), category: "community" })
          .select()
          .single();
        if (error?.code === "23505") {
          // Same slug already exists (e.g. "Thank-you" vs "thank you"): reuse it.
          const { data: existing } = await supabase.from("concepts").select("*").eq("slug", slugify(conceptText)).single();
          concept = existing as Concept;
        } else if (error) throw error;
        else concept = data as Concept;
        setConcepts((cs) => [...cs, concept!]);
      }
      setStatus("Uploading your video…");
      const g = signKey(gloss || concept.english);
      const id = await publishTake({
        conceptId: concept.id, gloss: g.replace(/ /g, "-"), recording, view, pairedId: frontTake[g], by: me,
        details: { variant, handshape, location, movement, notes },
      });
      if (view === "front" && !frontTake[g]) setFrontTake((m) => ({ ...m, [g]: id }));
      buzz("done");
      setSaved((s) => [g, ...s]);
      setRecording(null);
      setWarned([]);
      // Keep the meaning so the next take of the same sign is one click away.
      const n = takesOf(g) + 1;
      const next = skipSide[g] ? "front" : VIEW_PLAN[Math.min(n, VIEW_PLAN.length - 1)];
      setStatus(
        n >= TAKES_GOAL
          ? `${n} takes saved for ${g} (front and side). Pick the next sign.`
          : next === "side"
            ? `Take ${n} of ${TAKES_GOAL} saved for ${g}. Now turn 90° so your signing hand is closest to the camera, and sign it again from the side: this shows the camera your handshape and how far your hand moves from your body.`
            : `Take ${n} of ${TAKES_GOAL} saved for ${g}. Face the camera again and sign it once more, a little differently (speed, size, position).`,
      );
      if (n >= TAKES_GOAL) {
        setConceptText("");
        setGloss("");
        setVariant(""); setHandshape(""); setLocation(""); setMovement(""); setNotes("");
        router.replace("/contribute");
      }
    } catch (err) {
      fail(`That didn’t save: ${errorText(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid lg:grid-cols-2 gap-6">
      <div className="flex flex-col gap-4">
        {conceptText.trim() && <p className="text-5xl font-bold break-words">{conceptText}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Takes for this sign">
          {VIEW_PLAN.map((v, i) => (
            <span
              key={i}
              className={`rounded-lg px-3 py-1.5 border-2 ${i < takeIndex ? "bg-emerald-50 border-emerald-200 text-emerald-900" : i === takeIndex ? "bg-accent text-white border-accent" : "border-black/10 text-black/65"}`}
            >
              {i < takeIndex ? "✓ " : ""}{i + 1}. {skipSide[currentGloss] && v === "side" ? "Front" : v === "side" ? "Side" : "Front"}
            </span>
          ))}
          {plannedView === "side" && (
            <button type="button" onClick={() => setSkipSide((m) => ({ ...m, [currentGloss]: true }))} className="ml-auto text-xs underline text-black/65">
              Can&rsquo;t turn? Skip side view
            </button>
          )}
        </div>
        <Recorder takeKey={String(saved.length)} onRecorded={(r) => { setRecording(r); setWarned([]); }} view={plannedView} />
        {saved.length > 0 && (
          <div key={saved.length} className="chip-in rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm">
            <p className="font-medium text-emerald-900">Saved this session:</p>
            <p className="font-mono mt-1">
              {[...new Set(saved)].map((g) => `${g} ×${takesOf(g)}`).join(" · ")}
            </p>
            <Link href="/camera" className="underline text-emerald-900 mt-2 inline-block">Try them with the camera</Link>
          </div>
        )}
        <MyTakes refresh={saved.length} />
      </div>
      <div className="flex flex-col gap-4">
        <label className="text-sm font-medium">
          What does it mean in English?
          <input list="concepts" value={conceptText} onChange={(e) => { setConceptText(e.target.value); setGloss(signKey(e.target.value).replace(/ /g, "-")); setWarned([]); }} className={input} placeholder="hello, thank you, doctor…" maxLength={60} />
          <datalist id="concepts">
            {concepts.filter((c) => !isLetter(c)).map((c) => <option key={c.id} value={c.english}>{c.aliases.slice(0, 4).join(", ")}</option>)}
          </datalist>
        </label>
        <AboutYou value={me} onChange={setMe} />
        <details>
          <summary className="cursor-pointer py-2 font-semibold">Add more about this sign (optional)</summary>
          <div className="flex flex-col gap-4 pt-2">
        <label className="text-sm font-medium">
          ASL gloss
          <input value={gloss} onChange={(e) => setGloss(e.target.value)} className={`${input} uppercase font-semibold`} placeholder="THANK-YOU" maxLength={60} />
        </label>
        <label className="text-sm font-medium">
          Version <span className="text-black/65 font-normal">(optional, if there&rsquo;s more than one way to sign it)</span>
          <input value={variant} onChange={(e) => setVariant(e.target.value)} className={input} placeholder="e.g. Black ASL, older sign" maxLength={80} />
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className="text-sm font-medium">Handshape<input value={handshape} onChange={(e) => setHandshape(e.target.value)} className={input} placeholder="flat B" maxLength={80} /></label>
          <label className="text-sm font-medium">Location<input value={location} onChange={(e) => setLocation(e.target.value)} className={input} placeholder="chin" maxLength={80} /></label>
          <label className="text-sm font-medium">Movement<input value={movement} onChange={(e) => setMovement(e.target.value)} className={input} placeholder="out, down" maxLength={80} /></label>
        </div>
        <label className="text-sm font-medium">
          Notes <span className="text-black/65 font-normal">(facial grammar, usage, cultural context)</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={input} maxLength={500} />
        </label>
          </div>
        </details>
        <button disabled={busy || !recording} className={`mt-2 min-h-12 rounded-lg bg-accent text-lg font-bold text-white disabled:opacity-50`}>
          {busy ? <><span className="spinner mr-2" aria-hidden />Saving…</> : recording ? `Publish take ${takeIndex + 1}` : "Record first, then publish"}
        </button>
        <p className="text-sm text-black/65">Anyone can watch and share it if they credit you (CC BY 4.0).</p>
        {status && <p key={errKey} role={isError ? "alert" : "status"} className={`text-sm ${isError ? "shake text-rose-700 font-medium" : "text-black/70"}`}>{status}</p>}
      </div>
    </form>
  );
}
