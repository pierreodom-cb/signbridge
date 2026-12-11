"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import {
  buildModel,
  classify,
  compactRaw,
  decide,
  features,
  NmmTracker,
  rawMotion,
  type Candidate,
  type Model,
  type NmmTag,
  type RawFrame,
  type Template,
} from "@/lib/engine";
import { ensureUser, isConfigured, supabase } from "@/lib/supabase";
import { loadAslTemplates, personalTemplates, savePersonal, type Item } from "@/lib/templates";
import { QUALITY_TEXT, VisionPipeline, type Quality } from "@/lib/vision";

type Word = { id: number; cands: Candidate<Item>[]; chosen: number | null; tags: NmmTag[]; raw: RawFrame[]; corrected?: boolean };

// Pause detection, in palm lengths per second of wrist + fingertip movement.
const STILL_RATE = 1.6;
const STILL_MS = 320; // holding still this long ends a sign
const GONE_FRAMES = 8; // hands out of frame this long ends a sign
const MIN_FRAMES = 6;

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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Community model + this device's personal takes.
  // personalVersion re-reads this device's takes after a correction.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const model: Model<Item> = useMemo(() => buildModel([...templates, ...(typeof window === "undefined" ? [] : personalTemplates())]), [templates, personalVersion]);
  const modelRef = useRef(model);
  const tolRef = useRef(tolerance);
  const speakRef = useRef(autoSpeak);
  modelRef.current = model;
  tolRef.current = tolerance;
  speakRef.current = autoSpeak;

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
    let wid = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: 640, height: 480 }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const nmm = new NmmTracker();
        let buf: RawFrame[] = [];
        let prev: RawFrame | null = null;
        let prevT = 0;
        let stillMs = 0;
        let gone = 0;
        let held = false;
        let shown: "waiting" | "signing" = "waiting";
        let lastQ = "";
        const show = (s: "waiting" | "signing") => s !== shown && setState((shown = s));
        const emit = () => {
          const tags = nmm.end();
          if (buf.length >= MIN_FRAMES && modelRef.current.templates.length) {
            const cands = classify(modelRef.current, features(buf), 5);
            const ok = decide(cands, tolRef.current);
            const w: Word = { id: ++wid, cands, chosen: ok ? 0 : null, tags, raw: compactRaw(buf, 24) };
            setWords((ws) => [...ws.slice(-30), w]);
            setSelected(ok ? null : w.id);
            const said = phrase(w);
            if (ok && said && speakRef.current) speechSynthesis.speak(new SpeechSynthesisUtterance(said));
          }
          buf = [];
        };
        const p = new VisionPipeline({
          video: v,
          overlay: overlay.current,
          composite: composite.current,
          background: cleanBgRef.current,
          face: faceRef.current,
          onFrame: (raw, info) => {
            const q = JSON.stringify(info.quality);
            if (q !== lastQ) setQuality(JSON.parse((lastQ = q)));
            nmm.push(info.face, shown === "signing");
            const now = performance.now();
            if (raw) {
              gone = 0;
              const dt = Math.max(1, now - prevT) / 1000;
              const rate = prev ? rawMotion(prev, raw) / dt : 99;
              prev = raw;
              prevT = now;
              if (rate < STILL_RATE) stillMs += dt * 1000;
              else {
                stillMs = 0;
                held = false;
              }
              if (!held) {
                buf.push(raw);
                show("signing");
                // A pause (hands held still) after real movement ends the sign.
                if (stillMs >= STILL_MS && buf.length > MIN_FRAMES + 4) {
                  const drop = Math.max(0, Math.round(STILL_MS / 33) - 2);
                  buf = buf.slice(0, Math.max(MIN_FRAMES, buf.length - drop));
                  emit();
                  held = true;
                  show("waiting");
                }
              }
            } else if (++gone === GONE_FRAMES) {
              emit();
              prev = null;
              held = false;
              stillMs = 0;
              show("waiting");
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
      pipe.current?.stop();
      pipe.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, facing]);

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
    setWords((ws) => ws.map((x) => (x.id === w.id ? { ...x, chosen: rank, corrected: true } : x)));
    setSelected(null);
    if (rank !== null) {
      savePersonal(w.cands[rank].item, w.raw);
      setPersonalVersion((v) => v + 1);
    }
    try {
      await ensureUser();
      await supabase.from("recognition_feedback").insert({
        concept_id: rank !== null ? w.cands[rank].item.conceptId : null,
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
          every way the community has signed it and captions the English. Not sure? It shows its top 5 so you can tap the
          right one, and it learns how you sign.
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
            <span className="ml-auto rounded-full bg-black/60 text-white text-xs px-3 py-1">{concepts} signs · {model.variants.length} variants</span>
          </div>
        )}
        <div className="absolute bottom-0 inset-x-0 p-4 bg-gradient-to-t from-black/90 to-transparent text-white min-h-24 flex items-end">
          <p className="text-2xl font-medium leading-snug" aria-live="polite">
            {sentence ? (
              <span key={sentence} className="chip-in inline-block">{sentence}</span>
            ) : (
              <span className="text-white/60 text-base">
                {loading
                  ? "Loading the community's signs…"
                  : model.templates.length === 0
                    ? "The camera hasn't learned any ASL signs yet. Record some on Contribute (3 takes each), then come back."
                    : recent && recent.chosen === null
                      ? "Saw a sign but I'm not sure: tap the right one below."
                      : "Sign, then pause or lower your hands: captions appear here"}
              </span>
            )}
          </p>
        </div>
      </div>

      {error && <p className="text-sm text-rose-700">{error}</p>}

      {picking && (
        <section className="enter rounded-3xl border border-black/10 bg-surface p-4" aria-label="Pick the sign you made">
          <p className="text-sm font-medium">{picking.chosen === null ? "Not sure. Which sign was it?" : "Which sign was it?"} <span className="text-black/50 font-normal">Your answer teaches the camera how you sign.</span></p>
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
        <button onClick={() => { setWords([]); setSelected(null); }} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Clear</button>
        {on && <button onClick={() => setOn(false)} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Stop</button>}
        <label className="text-xs text-black/60 flex flex-col gap-1 ml-auto">
          Match tolerance ({tolerance.toFixed(2)})
          <input type="range" min={0.6} max={1.6} step={0.05} value={tolerance} onChange={(e) => setTolerance(+e.target.value)} />
        </label>
      </div>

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
                className={`chip-in rounded-lg px-2.5 py-1.5 text-sm border text-left ${w.chosen !== null ? "bg-white border-black/10" : "bg-slate-100 border-dashed border-black/20 text-black/50"} ${w.id === selected ? "ring-2 ring-accent" : ""}`}
              >
                {w.chosen !== null ? (
                  <>
                    <span className="font-mono uppercase">{w.cands[w.chosen].item.gloss}</span>
                    {w.corrected && <span className="text-[10px] text-emerald-700"> ✓ you</span>}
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
