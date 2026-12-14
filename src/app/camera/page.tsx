"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  applyContrasts,
  applyRegion,
  ASPECT_TEXT,
  buildModel,
  classify,
  compactRaw,
  decide,
  features,
  learnContrast,
  NmmTracker,
  rawMotion,
  type Candidate,
  type Contrast,
  type Model,
  type NmmTag,
  type RawFrame,
  type Template,
} from "@/lib/engine";
import RegionPicker from "@/components/RegionPicker";
import { nearness } from "@/lib/regions";
import { ensureUser, isConfigured, supabase } from "@/lib/supabase";
import { contrasts, loadAslTemplates, personalTemplates, saveContrast, savePersonal, type Item } from "@/lib/templates";
import { useRegion } from "@/lib/useRegion";
import { cameraAllowed, keepCameraAlive, openCamera, QUALITY_TEXT, resetVision, VisionPipeline, type Quality } from "@/lib/vision";

type Word = {
  id: number;
  cands: Candidate<Item>[];
  /** The candidate shown (the camera's guess, or the signer's answer); null = not a sign it knows. */
  chosen: number | null;
  /** The guess was within tolerance and clearly ahead: no need to ask. */
  confident: boolean;
  /** Which utterance (stretch of signing between pauses to rest) the sign belongs to. */
  utt: number;
  tags: NmmTag[];
  raw: RawFrame[];
  corrected?: boolean;
  skipped?: boolean;
};

// Pause detection, in palm lengths per second of wrist + fingertip movement.
const STILL_RATE = 1.6;
const STILL_MS = 320; // holding still this long ends a sign
const GONE_FRAMES = 8; // hands out of frame this long ends a sign
const MIN_FRAMES = 6;
// Finished signing: hands down / out of frame, or resting still, for this long. Only then does it ask.
const FINISH_MS = 1100;
const REST_MS = 1600;
// Beyond this, the closest sign is too far off to show as a guess.
const GUESS_MAX = 2.2;
// A sign moves: a stretch with less total movement than this (palm lengths) is hands resting, not a sign.
const MIN_TRAVEL = 1;
const CAMERA_KEY = "signbridge:cam:camera";

const TAG_LABEL: Record<NmmTag, string> = {
  "yn-question": "❓ yes/no question (brows up)",
  "wh-question": "❔ WH-question (brows down)",
  negation: "🚫 negation (head shake)",
  affirmation: "✔ affirmation (nod)",
};

const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

function phrase(w: Word) {
  if (w.chosen === null) return null;
  let t = w.cands[w.chosen].item.english;
  if (w.tags.includes("negation")) t = `not ${t}`;
  if (w.tags.includes("yn-question") || w.tags.includes("wh-question")) t += "?";
  return t;
}

export default function CameraPage() {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const composite = useRef<HTMLCanvasElement>(null);
  const pipe = useRef<VisionPipeline | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [on, setOn] = useState(false);
  const [templates, setTemplates] = useState<Template<Item>[]>([]);
  const [personalVersion, setPersonalVersion] = useState(0);
  const [words, setWords] = useState<Word[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [tolerance, setTolerance] = useState(1.3);
  const [state, setState] = useState<"waiting" | "signing">("waiting");
  const [quality, setQuality] = useState<Quality | null>(null);
  const [cleanBg, setCleanBg] = useState(false);
  const [faceOn, setFaceOn] = useState(true);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [hud, setHud] = useState<string | null>(null);
  const [review, setReview] = useState<number | null>(null); // utterance whose unsure signs to ask about
  const [learned, setLearned] = useState<string | null>(null);
  const [restart, setRestart] = useState(0);
  const contrastRef = useRef<Contrast[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Community model + this device's personal takes.
  // personalVersion re-reads this device's takes after a correction.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model: Model<Item> = useMemo(() => buildModel([...templates, ...(typeof window === "undefined" ? [] : personalTemplates())]), [templates, personalVersion]);
  const modelRef = useRef(model);
  const tolRef = useRef(tolerance);
  const speakRef = useRef(autoSpeak);
  const { region, guessed, choose: chooseRegion } = useRegion();
  const regionRef = useRef(region);
  regionRef.current = region;
  modelRef.current = model;
  tolRef.current = tolerance;
  speakRef.current = autoSpeak;

  useEffect(() => {
    contrastRef.current = contrasts();
    // Camera was on before navigating away: turn it back on.
    if (sessionStorage.getItem(CAMERA_KEY)) cameraAllowed().then((ok) => ok && setOn(true));
  }, []);
  useEffect(() => void (on && sessionStorage.setItem(CAMERA_KEY, "1")), [on]);
  useEffect(() => {
    if (!learned) return;
    const t = setTimeout(() => setLearned(null), 6000);
    return () => clearTimeout(t);
  }, [learned]);

  useEffect(() => {
    if (!isConfigured) return;
    loadAslTemplates()
      .then(setTemplates)
      .catch((e) => setError(`Could not load signs: ${e.message ?? e}`))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    let stopAlive: (() => void) | null = null;
    let wid = Date.now();
    (async () => {
      try {
        stream = await openCamera(facing);
        if (stopped) {
          // Turned off (or restarted) while the camera was opening: release it, or its light stays on.
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play().catch(() => {});
        // Switching tabs pauses the preview or ends the camera (Safari, phones): resume or reopen it.
        stopAlive = keepCameraAlive(v, stream, () => setRestart((r) => r + 1));
        const nmm = new NmmTracker();
        let buf: RawFrame[] = [];
        let prev: RawFrame | null = null;
        let prevT = 0;
        let stillMs = 0;
        let gone = 0;
        let held = false;
        let shown: "waiting" | "signing" = "waiting";
        let lastQ = "";
        let utt = Date.now(); // unique across camera restarts
        let travel = 0;
        let finished = true; // between utterances
        let goneSince = 0;
        const show = (s: "waiting" | "signing") => {
          if (s === shown) return;
          setState((shown = s));
          if (s === "signing") setReview(null); // never interrupt someone who is signing
        };
        const finish = () => {
          if (finished) return;
          finished = true;
          setReview(utt);
        };
        const emit = () => {
          const tags = nmm.end();
          if (buf.length >= MIN_FRAMES && travel >= MIN_TRAVEL && modelRef.current.templates.length) {
            const f = features(buf);
            const ranked = applyContrasts(modelRef.current, f, classify(modelRef.current, f, 5), contrastRef.current);
            // Still too close to call: prefer the form used where the signer is from.
            const cands = applyRegion(modelRef.current, ranked, (r) => nearness(r, regionRef.current));
            const ok = decide(cands, tolRef.current);
            if (finished) {
              utt++;
              finished = false;
            }
            // Always guess; unsure guesses are asked about once the signer has finished.
            const guess = cands.length > 0 && cands[0].score <= GUESS_MAX;
            const w: Word = { id: ++wid, cands, chosen: guess ? 0 : null, confident: ok, utt, tags, raw: compactRaw(buf, 24) };
            setWords((ws) => [...ws.slice(-30), w]);
            const said = phrase(w);
            if (ok && said && speakRef.current) speechSynthesis.speak(new SpeechSynthesisUtterance(said));
          }
          buf = [];
          travel = 0;
        };
        if (stopped) return;
        const p = new VisionPipeline({
          video: v,
          overlay: overlay.current,
          composite: composite.current,
          background: cleanBgRef.current,
          face: faceRef.current,
          onError: () => {
            // The browser dropped the tracking models' GPU context (long background tab): load fresh ones.
            resetVision();
            setRestart((r) => r + 1);
          },
          onFrame: (raw, info) => {
            const q = JSON.stringify(info.quality);
            if (q !== lastQ) setQuality(JSON.parse((lastQ = q)));
            nmm.push(info.face, shown === "signing");
            const now = performance.now();
            if (raw) {
              gone = 0;
              if (prev && now - prevT > 700) prev = null; // a gap (tab was hidden): not a measure of speed
              const dt = Math.max(1, now - prevT) / 1000;
              const step = prev ? rawMotion(prev, raw) : 0;
              const rate = prev ? step / dt : 99;
              prev = raw;
              prevT = now;
              if (rate < STILL_RATE) stillMs += dt * 1000;
              else {
                stillMs = 0;
                held = false;
              }
              if (held && stillMs >= REST_MS) finish(); // hands resting in view
              if (!held) {
                buf.push(raw);
                travel += step;
                if (travel >= 0.3) show("signing");
                // A pause (hands held still) after real movement ends the sign.
                if (stillMs >= STILL_MS && buf.length > MIN_FRAMES + 4) {
                  if (travel >= MIN_TRAVEL) {
                    const drop = Math.max(0, Math.round(STILL_MS / 33) - 2);
                    buf = buf.slice(0, Math.max(MIN_FRAMES, buf.length - drop));
                    emit();
                  } else {
                    nmm.end();
                    buf = []; // hands resting in view: nothing was signed
                    travel = 0;
                  }
                  held = true;
                  show("waiting");
                }
              }
            } else {
              if (gone === 0) goneSince = now;
              if (++gone === GONE_FRAMES) {
                emit();
                prev = null;
                held = false;
                stillMs = 0;
                show("waiting");
              }
              if (gone >= GONE_FRAMES && now - goneSince >= FINISH_MS) finish(); // hands down
            }
          },
        });
        pipe.current = p;
        await p.start();
        if (stopped) p.stop();
      } catch (e) {
        setError(`Camera or hand tracking unavailable: ${e instanceof Error ? e.message : e}`);
        setOn(false);
      }
    })();
    return () => {
      stopped = true;
      stopAlive?.();
      pipe.current?.stop();
      pipe.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, facing, restart]);

  // Toggles apply to the running pipeline without restarting the camera.
  const cleanBgRef = useRef(cleanBg);
  const faceRef = useRef(faceOn);
  cleanBgRef.current = cleanBg;
  faceRef.current = faceOn;
  useEffect(() => void pipe.current?.setBackground(cleanBg), [cleanBg]);
  useEffect(() => void pipe.current?.setFace(faceOn), [faceOn]);

  const sentence = words.map(phrase).filter(Boolean).join(" ");

  // Captions to glasses / a second screen over Supabase Realtime broadcast.
  const chan = useRef<RealtimeChannel | null>(null);
  useEffect(() => {
    if (!hud) return;
    const ch = supabase.channel(`hud:${hud}`, { config: { broadcast: { self: false } } });
    ch.subscribe();
    chan.current = ch;
    return () => {
      supabase.removeChannel(ch);
      chan.current = null;
    };
  }, [hud]);
  useEffect(() => {
    const last = words[words.length - 1];
    chan.current?.send({
      type: "broadcast",
      event: "caption",
      payload: { text: sentence, last: last ? phrase(last) : null, tags: last?.tags ?? [], at: Date.now() },
    });
  }, [sentence, words]);

  async function choose(w: Word, rank: number | null) {
    const guess = w.chosen;
    setWords((ws) => ws.map((x) => (x.id === w.id ? { ...x, chosen: rank, corrected: true } : x)));
    setSelected(null);
    // A wrong guess: learn which parameter of the sign tells the two apart for this signer.
    let learnt: Contrast | null = null;
    if (rank !== null && guess !== null && rank !== guess) {
      learnt = learnContrast(model, features(w.raw), w.cands[rank].concept, w.cands[guess].concept);
      if (learnt) {
        saveContrast(learnt);
        contrastRef.current = contrasts();
        setLearned(`Learned: your ${w.cands[rank].item.gloss} differs from ${w.cands[guess].item.gloss} mostly in ${ASPECT_TEXT[learnt.aspect]}.`);
      }
    } else if (rank !== null) setLearned(`Thanks: that ${w.cands[rank].item.gloss} now counts as one of your takes.`);
    if (rank !== null) {
      savePersonal(w.cands[rank].item, w.raw);
      setPersonalVersion((v) => v + 1);
    }
    try {
      await ensureUser();
      await supabase.from("recognition_feedback").insert({
        concept_id: rank !== null ? w.cands[rank].item.conceptId : null,
        guessed_concept_id: guess !== null ? w.cands[guess].item.conceptId : null,
        aspect: learnt?.aspect ?? null,
        chosen_rank: rank,
        score: w.cands[0]?.score ?? null,
        n_templates: model.templates.length,
      });
    } catch {
      /* feedback is best-effort */
    }
  }

  function speak() {
    if (!sentence) return;
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(sentence));
  }

  const mirror = facing === "user" ? "-scale-x-100" : "";
  const recent = words[words.length - 1] ?? null;
  const picking = words.find((w) => w.id === selected) ?? null;
  // After the signer finishes: the unsure guesses from what they just signed, one at a time.
  const pending = review === null ? [] : words.filter((w) => w.utt === review && !w.confident && !w.corrected && !w.skipped);
  const asking = picking ? null : (pending[0] ?? null);
  const said = asking ? words.filter((w) => w.utt === asking.utt) : [];
  const signers = new Set(model.templates.map((t) => t.signer ?? t.id)).size;
  const concepts = model.byConcept.size;
  const issues = quality ? [quality.light !== "ok" ? QUALITY_TEXT[quality.light] : null, quality.framing !== "ok" ? QUALITY_TEXT[quality.framing] : null].filter(Boolean) : [];
  const hudUrl = hud && typeof window !== "undefined" ? `${window.location.origin}/hud?c=${hud}` : "";

  return (
    <div className="flex flex-col gap-5 max-w-3xl mx-auto">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">ASL → English camera</h1>
        <p className="text-black/60 mt-1">
          Point your phone at someone signing ASL. When they pause or lower their hands, SignBridge compares the sign with
          every way the community has signed it and captions its best guess. Once they&rsquo;ve finished signing, it asks about
          any sign it was unsure of. A correction teaches it what tells the two signs apart.
        </p>
      </header>

      <div className="relative rounded-3xl overflow-hidden bg-black aspect-[4/3]">
        <video ref={video} muted playsInline className={`w-full h-full object-cover ${mirror}`} />
        <canvas ref={composite} className={`absolute inset-0 w-full h-full object-cover ${mirror} ${cleanBg && on ? "" : "hidden"}`} />
        <canvas ref={overlay} className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${mirror}`} />
        {!on && (
          <button onClick={() => { setError(null); setOn(true); }} className="pulse-ring absolute inset-0 m-auto h-fit w-fit rounded-full bg-white px-6 py-3 font-medium text-lg">
            📷 Start translating
          </button>
        )}
        {on && (
          <div className="absolute top-3 inset-x-3 flex flex-wrap gap-1.5 items-start">
            <span className="rounded-full bg-black/60 text-white text-xs px-3 py-1">
              {state === "signing" ? <><span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse mr-1.5 align-middle" />watching sign…</> : "○ waiting for hands"}
            </span>
            {issues.map((t) => (
              <span key={t} className="chip-in rounded-full bg-amber-400/90 text-black text-xs px-3 py-1 font-medium">⚠ {t}</span>
            ))}
            {quality && !issues.length && <span className="rounded-full bg-emerald-500/80 text-white text-xs px-3 py-1">✓ good framing</span>}
            <span className="ml-auto rounded-full bg-black/60 text-white text-xs px-3 py-1">{concepts} sign{concepts === 1 ? "" : "s"} · {model.variants.length} form{model.variants.length === 1 ? "" : "s"}</span>
          </div>
        )}
        <div className="absolute bottom-0 inset-x-0 p-4 bg-gradient-to-t from-black/90 to-transparent text-white min-h-24 flex items-end">
          <p className="text-2xl font-medium leading-snug" aria-live="polite">
            {sentence ? (
              <span key={sentence} className="chip-in inline-block">
                {words.map((w) => {
                  const t = phrase(w);
                  if (!t) return null;
                  const unsure = !w.confident && !w.corrected;
                  return (
                    <span key={w.id} className={unsure ? "text-white/70 underline decoration-dotted decoration-amber-300 underline-offset-4" : ""}>
                      {t}{" "}
                    </span>
                  );
                })}
              </span>
            ) : (
              <span className="text-white/60 text-base">
                {loading
                  ? "Loading the community's signs…"
                  : model.templates.length === 0
                    ? "The camera hasn't learned any ASL signs yet. Record some on Contribute (one sign per take, 3 takes each), then come back."
                    : recent && recent.chosen === null
                      ? "Saw a sign it doesn't know yet."
                      : "Sign, then pause or lower your hands: captions appear here"}
              </span>
            )}
          </p>
        </div>
      </div>

      {error && <p className="text-sm text-rose-700">{error}</p>}

      {learned && <p className="chip-in rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm px-4 py-2" role="status">✓ {learned}</p>}

      {asking && (
        <section className="enter rounded-3xl border border-amber-300 bg-amber-50/60 p-4" aria-label="Check the signs it was unsure about">
          <p className="text-sm text-black/60">
            You signed:{" "}
            {said.map((w) => (
              <span key={w.id} className={`font-mono uppercase ${w.id === asking.id ? "font-semibold text-black bg-amber-200 rounded px-1" : ""}`}>
                {w.chosen !== null ? w.cands[w.chosen].item.gloss : "?"}{" "}
              </span>
            ))}
            {pending.length > 1 && <span className="ml-1 text-xs">({pending.length} to check)</span>}
          </p>
          <p className="mt-2 font-medium">
            {asking.chosen !== null ? <>Was the highlighted sign <span className="font-mono uppercase">{asking.cands[asking.chosen].item.gloss}</span>?</> : "Which sign was the highlighted one?"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {asking.chosen !== null && (
              <button onClick={() => choose(asking, asking.chosen)} className="hit rounded-xl bg-emerald-600 text-white px-4 py-2 font-medium">
                ✓ Yes, {asking.cands[asking.chosen].item.gloss}
              </button>
            )}
            {asking.cands.map((c, i) =>
              i === asking.chosen ? null : (
                <button key={c.concept} onClick={() => choose(asking, i)} className="hit lift rounded-xl border border-black/10 bg-white px-3 py-2 text-left">
                  <span className="font-mono uppercase text-sm">{c.item.gloss}</span>
                  <span className="block text-[11px] text-black/50">{c.item.english}</span>
                </button>
              ),
            )}
            <button onClick={() => choose(asking, null)} className="hit rounded-xl border border-dashed border-black/20 px-3 py-2 text-sm text-black/60">None of these</button>
            <button
              onClick={() => setWords((ws) => ws.map((x) => (x.id === asking.id ? { ...x, skipped: true } : x)))}
              className="hit rounded-xl px-3 py-2 text-sm text-black/50 underline"
            >
              Skip
            </button>
          </div>
          <p className="mt-2 text-xs text-black/50">If it guessed wrong, your answer teaches it what tells the two signs apart.</p>
        </section>
      )}

      {picking && (
        <section className="enter rounded-3xl border border-black/10 bg-surface p-4" aria-label="Pick the sign you made">
          <p className="text-sm font-medium">Which sign was it? <span className="text-black/50 font-normal">Your answer teaches the camera how you sign.</span></p>
          <div className="mt-3 flex flex-wrap gap-2">
            {picking.cands.map((c, i) => (
              <button key={c.concept} onClick={() => choose(picking, i)} className="hit lift rounded-xl border border-black/10 bg-white px-3 py-2 text-left">
                <span className="font-mono uppercase text-sm">{c.item.gloss}</span>
                <span className="block text-[11px] text-black/50">
                  {c.item.english} · {(Math.max(0, 1 - c.score / 2) * 100).toFixed(0)}% match
                  {c.variants > 1 && ` · form ${c.variant} of ${c.variants}`}
                  {c.personal ? " · your take" : c.verified ? " · ✓ verified" : ""}
                </span>
              </button>
            ))}
            <button onClick={() => choose(picking, null)} className="hit rounded-xl border border-dashed border-black/20 px-3 py-2 text-sm text-black/60">None of these</button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-2 items-end">
        <button onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} className="rounded-xl border border-black/15 px-3 py-2 bg-white">
          🔄 {facing === "user" ? "Front" : "Back"} camera
        </button>
        <button onClick={speak} disabled={!sentence} className="rounded-xl bg-accent text-white px-4 py-2 disabled:opacity-50">🔊 Speak</button>
        <button onClick={() => { setWords([]); setSelected(null); setReview(null); }} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Clear</button>
        {on && <button onClick={() => { sessionStorage.removeItem(CAMERA_KEY); setOn(false); }} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Stop</button>}
        <label className="text-xs text-black/60 flex flex-col gap-1 ml-auto">
          Match tolerance ({tolerance.toFixed(2)})
          <input type="range" min={0.6} max={1.6} step={0.05} value={tolerance} onChange={(e) => setTolerance(+e.target.value)} />
        </label>
      </div>

      <RegionPicker region={region} guessed={guessed} choose={chooseRegion} label="The signer is from" hint="Only used when two signs are too close to call." />

      <div className="flex flex-wrap gap-2 text-sm">
        <Toggle on={cleanBg} set={setCleanBg} label="Clean background" hint="removes people and clutter behind the signer" />
        <Toggle on={faceOn} set={setFaceOn} label="Facial grammar" hint="brows and head shakes mark questions and negation" />
        <Toggle on={autoSpeak} set={setAutoSpeak} label="Speak each sign" hint="plays through paired earbuds or glasses" />
        <Toggle on={!!hud} set={(v) => setHud(v ? newCode() : null)} label="👓 Captions on glasses" hint="Meta Ray-Ban Display or any 2nd screen" />
      </div>

      {hud && (
        <div className="enter rounded-2xl border border-accent/30 bg-accent/5 p-4 text-sm">
          <p>
            On your glasses (Meta Ray-Ban Display web app) or any second screen, open{" "}
            <a href={hudUrl} target="_blank" rel="noreferrer" className="font-mono underline break-all">{hudUrl}</a>
          </p>
          <p className="mt-1 text-black/60">Pairing code <span className="font-mono font-semibold tracking-widest text-black">{hud}</span>. Captions stream live; with &ldquo;Speak each sign&rdquo; on, the voice plays through the glasses&rsquo; speakers when they&rsquo;re paired to this phone.</p>
        </div>
      )}

      {words.length > 0 && (
        <ol className="flex flex-wrap gap-2">
          {words.map((w) => (
            <li key={w.id}>
              <button
                onClick={() => setSelected(w.id === selected ? null : w.id)}
                className={`chip-in rounded-lg px-2.5 py-1.5 text-sm border text-left ${w.chosen !== null ? (w.confident || w.corrected ? "bg-white border-black/10" : "bg-amber-50 border-dashed border-amber-300") : "bg-slate-100 border-dashed border-black/20 text-black/50"} ${w.id === selected || w.id === asking?.id ? "ring-2 ring-accent" : ""}`}
              >
                {w.chosen !== null ? (
                  <>
                    <span className="font-mono uppercase">{w.cands[w.chosen].item.gloss}</span>
                    {w.corrected && <span className="text-[10px] text-emerald-700"> ✓ you</span>}
                    {!w.confident && !w.corrected && <span className="text-[10px] text-amber-700"> guess</span>}
                    {w.cands[w.chosen].resolvedBy && !w.corrected && <span className="block text-[10px] text-black/50">told apart by {ASPECT_TEXT[w.cands[w.chosen].resolvedBy!]}</span>}
                    {w.cands[w.chosen].byRegion && !w.corrected && <span className="block text-[10px] text-black/50">📍 close call, picked by region</span>}
                  </>
                ) : (
                  <>? <span className="text-[10px]">tap to pick</span></>
                )}
                {w.tags.map((t) => <span key={t} className="block text-[10px] text-accent">{TAG_LABEL[t]}</span>)}
              </button>
            </li>
          ))}
        </ol>
      )}

      <p className="text-xs text-black/50">
        Learned from {model.templates.length} takes by {signers} signers, grouped into {model.variants.length} ways of signing {concepts} meanings.{" "}
        <Link href="/learned" className="underline">How the camera learns →</Link> Video never leaves your device: only body and hand
        landmarks are compared, in the browser. This is a learning and lookup tool, not a replacement for a qualified interpreter.
      </p>
    </div>
  );
}

function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => set(!on)}
      title={hint}
      className={`hit rounded-full border px-3 py-1.5 transition-colors duration-150 ${on ? "bg-accent text-white border-accent" : "bg-white border-black/15 text-black/70"}`}
    >
      {on ? "● " : "○ "}
      {label}
    </button>
  );
}
