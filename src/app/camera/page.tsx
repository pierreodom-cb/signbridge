"use client";

import { useEffect, useRef, useState } from "react";
import { classify, drawHands, loadHandLandmarker, motion, toFrame, type Sequence, type Template } from "@/lib/hands";
import { isConfigured, supabase } from "@/lib/supabase";
import { useLanguages } from "@/lib/useLanguages";

type Item = { id: string; gloss: string; language_code: string; english: string };
type Word = { item: Item | null; distance: number; alts: string[]; at: number };

const STILL = 0.012; // motion below this counts as "holding still"
const STILL_FRAMES = 10; // ≈ 1/3 s hold ends a sign
const GONE_FRAMES = 8; // hands out of frame this long ends a sign
const MIN_FRAMES = 6;

export default function CameraPage() {
  const { languages, byCode } = useLanguages();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [on, setOn] = useState(false);
  const [lang, setLang] = useState("all");
  const [templates, setTemplates] = useState<Template<Item>[]>([]);
  const [words, setWords] = useState<Word[]>([]);
  const [threshold, setThreshold] = useState(4);
  const [state, setState] = useState<"waiting" | "signing">("waiting");
  const [error, setError] = useState<string | null>(null);
  const tplRef = useRef(templates);
  const thrRef = useRef(threshold);
  tplRef.current = templates;
  thrRef.current = threshold;

  useEffect(() => {
    if (!isConfigured) return;
    let q = supabase
      .from("signs")
      .select("id, gloss, language_code, landmarks, status, concepts(english)")
      .not("landmarks", "is", null)
      .neq("status", "disputed");
    if (lang !== "all") q = q.eq("language_code", lang);
    q.then(({ data }) =>
      setTemplates(
        (data ?? []).map((s: any) => ({
          item: { id: s.id, gloss: s.gloss, language_code: s.language_code, english: s.concepts?.english ?? "" },
          seq: s.landmarks as Sequence,
        })),
      ),
    );
  }, [lang]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: 640, height: 480 }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const lm = await loadHandLandmarker();
        let buf: Sequence = [];
        let prev: number[] | null = null;
        let still = 0;
        let gone = 0;
        let held = false;
        let last = -1;
        let shown: "waiting" | "signing" = "waiting";
        const show = (s: "waiting" | "signing") => {
          if (s !== shown) setState((shown = s));
        };
        const emit = () => {
          if (buf.length >= MIN_FRAMES) {
            const [best, ...rest] = classify(buf, tplRef.current, 3);
            const ok = best && best.distance <= thrRef.current;
            setWords((w) => [
              ...w.slice(-30),
              { item: ok ? best.item : null, distance: best?.distance ?? Infinity, alts: ok ? rest.map((r) => r.item.gloss) : [best, ...rest].filter(Boolean).map((r) => r.item.gloss), at: Date.now() },
            ]);
          }
          buf = [];
        };
        const loop = () => {
          if (stopped) return;
          if (v.readyState >= 2 && v.currentTime !== last) {
            last = v.currentTime;
            const res = lm.detectForVideo(v, performance.now());
            const ctx = canvas.current?.getContext("2d");
            if (ctx) drawHands(ctx, res, "#a5b4fc");
            const f = toFrame(res);
            if (f) {
              gone = 0;
              const m = prev ? motion(prev, f) : 1;
              prev = f;
              if (m < STILL) still++;
              else {
                still = 0;
                held = false;
              }
              if (!held) {
                buf.push(f);
                show("signing");
                // A pause (hands held still) after real movement ends the sign.
                if (still >= STILL_FRAMES && buf.length > STILL_FRAMES + MIN_FRAMES) {
                  buf = buf.slice(0, -STILL_FRAMES + 2);
                  emit();
                  held = true;
                  show("waiting");
                }
              }
            } else if (++gone === GONE_FRAMES) {
              emit();
              prev = null;
              held = false;
              show("waiting");
            }
          }
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch (e) {
        setError(`Camera or hand tracking unavailable: ${e instanceof Error ? e.message : e}`);
        setOn(false);
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, facing]);

  const sentence = words.filter((w) => w.item).map((w) => w.item!.english).join(" ");
  const lastWord = words[words.length - 1];
  const recent = lastWord && Date.now() - lastWord.at < 2500 ? lastWord : null;

  function speak() {
    if (!sentence) return;
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(sentence));
  }

  const mirror = facing === "user" ? "-scale-x-100" : "";

  return (
    <div className="flex flex-col gap-5 max-w-3xl mx-auto">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Camera translator</h1>
        <p className="text-black/60 mt-1">
          Point your phone at someone signing. Each time they pause or lower their hands, SignBridge matches the sign
          against {templates.length} community recordings and adds it to the caption.
        </p>
      </header>

      <div className="relative rounded-3xl overflow-hidden bg-black aspect-[4/3]">
        <video ref={video} muted playsInline className={`w-full h-full object-cover ${mirror}`} />
        <canvas ref={canvas} width={640} height={480} className={`absolute inset-0 w-full h-full pointer-events-none ${mirror}`} />
        {!on && (
          <button onClick={() => { setError(null); setOn(true); }} className="absolute inset-0 m-auto h-fit w-fit rounded-full bg-white px-6 py-3 font-medium text-lg">
            📷 Start translating
          </button>
        )}
        {on && (
          <div className="absolute top-3 right-3 rounded-full bg-black/60 text-white text-xs px-3 py-1">
            {templates.length} signs learned
          </div>
        )}
        {on && (
          <div className="absolute top-3 left-3 rounded-full bg-black/60 text-white text-xs px-3 py-1">
            {state === "signing" ? "● watching sign…" : "○ waiting for hands"}
          </div>
        )}
        <div className="absolute bottom-0 inset-x-0 p-4 bg-gradient-to-t from-black/90 to-transparent text-white min-h-24 flex items-end">
          <p className="text-2xl font-medium leading-snug" aria-live="polite">
            {sentence || (
              <span className="text-white/60 text-base">
                {templates.length === 0
                  ? "The camera hasn't learned any signs yet. Record signs on Contribute, or tap “Teach the camera” on the home page."
                  : recent && !recent.item
                    ? `Saw a sign, but no confident match (closest: ${recent.alts[0] ?? "none"}). Try loosening the strictness slider.`
                    : "Sign, then pause or lower your hands: captions appear here"}
              </span>
            )}
          </p>
        </div>
      </div>

      {error && <p className="text-sm text-rose-700">{error}</p>}

      <div className="flex flex-wrap gap-3 items-end">
        <label className="text-sm font-medium flex flex-col gap-1">
          Listen for
          <select value={lang} onChange={(e) => setLang(e.target.value)} className="rounded-xl border border-black/15 px-3 py-2 bg-white">
            <option value="all">All sign languages</option>
            {languages.map((l) => <option key={l.code} value={l.code}>{l.flag} {l.abbr}</option>)}
          </select>
        </label>
        <button onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} className="rounded-xl border border-black/15 px-3 py-2 bg-white">
          🔄 {facing === "user" ? "Front" : "Back"} camera
        </button>
        <button onClick={speak} disabled={!sentence} className="rounded-xl bg-accent text-white px-4 py-2 disabled:opacity-50">🔊 Speak</button>
        <button onClick={() => setWords([])} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Clear</button>
        {on && <button onClick={() => setOn(false)} className="rounded-xl border border-black/15 px-3 py-2 bg-white">Stop</button>}
        <label className="text-xs text-black/60 flex flex-col gap-1 ml-auto">
          Match strictness ({threshold.toFixed(1)})
          <input type="range" min={1} max={8} step={0.5} value={threshold} onChange={(e) => setThreshold(+e.target.value)} />
        </label>
      </div>

      {words.length > 0 && (
        <ol className="flex flex-wrap gap-2">
          {words.map((w, i) => (
            <li key={w.at + "-" + i} className={`rounded-lg px-2.5 py-1.5 text-sm border ${w.item ? "bg-white border-black/10" : "bg-slate-100 border-dashed border-black/20 text-black/50"}`}>
              {w.item ? (
                <>
                  <span className="font-mono uppercase">{w.item.gloss}</span>{" "}
                  <span className="text-xs text-accent">{byCode[w.item.language_code]?.abbr}</span>{" "}
                  <span className="text-[10px] text-black/40">d={w.distance.toFixed(2)}</span>
                </>
              ) : (
                <>? <span className="text-[10px]">(closest: {w.alts[0] ?? "none"})</span></>
              )}
            </li>
          ))}
        </ol>
      )}

      <p className="text-xs text-black/50">
        Honest scope: this recognizes isolated signs that someone has recorded in SignBridge, using the hand skeleton
        only. Facial grammar, classifiers and continuous signing are next. Every recording you contribute makes it
        better. Video never leaves the device: only hand landmarks are compared, in the browser.
      </p>
    </div>
  );
}
