"use client";

import { buzz } from "@/lib/buzz";
import { useEffect, useRef, useState } from "react";
import { compactRaw, estimateView, facing, featurize, type RawFrame, type Sequence, type View } from "@/lib/engine";
import { BACKDROPS } from "@/lib/backdrop";
import {
  cameraAllowed,
  keepCameraAlive,
  openCamera,
  QUALITY_TEXT,
  resetVision,
  VisionPipeline,
  type BackdropInfo,
  type Quality,
} from "@/lib/vision";

export type Recording = {
  blob: Blob;
  landmarks: Sequence;
  raw: RawFrame[];
  mime: string;
  bodyFrames: number;
  /** Camera angle measured from the body landmarks (null when the body wasn't visible). */
  detectedView: View | "angled" | null;
  /** How long hands were in view during the take. One sign, signed once, is ~1–2.5 s including raising and
   *  lowering the hands; much longer usually means a phrase or a repeat. */
  handsMs: number;
};

const MAX_MS = 4000;
/** Hands in view longer than this: probably more than one sign, or the sign repeated. */
export const LONG_TAKE_MS = 3200;
const CAMERA_KEY = "signbridge:cam:contribute"; // camera was on: turn it back on after navigating away and back
const BACKDROP_KEY = "signbridge:backdrop";

export default function Recorder({ onRecorded, view = "front", takeKey = "", auto = false, maxMs = MAX_MS, cue, action, children }: {
  onRecorded: (r: Recording | null) => void;
  view?: View;
  /** Changes when the next take is due: the picture goes back to live. */
  takeKey?: string;
  /** Start the next take's countdown by itself when takeKey changes. */
  auto?: boolean;
  maxMs?: number;
  /** What's being signed, shown in the band above the picture. */
  cue?: string;
  /** Shown straight under a finished take, above "Record again". */
  action?: React.ReactNode;
  /** Guidance under the picture, in place of "One sign, one time". */
  children?: React.ReactNode;
}) {
  const live = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const composite = useRef<HTMLCanvasElement>(null);
  const pipe = useRef<VisionPipeline | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [phase, setPhase] = useState<"idle" | "countdown" | "recording" | "done">("idle");
  const [count, setCount] = useState(3);
  const [preview, setPreview] = useState<string | null>(null);
  const [handsSeen, setHandsSeen] = useState(0);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [cleanBg, setCleanBg] = useState(true);
  const [turn, setTurn] = useState<number | null>(null); // 1 = facing the camera, 0 = turned 90°
  const [bdChoice, setBdChoice] = useState("auto");
  const [backdrop, setBackdrop] = useState<BackdropInfo | null>(null);
  const [pipeKey, setPipeKey] = useState(0);
  const aborted = useRef(false);
  const opening = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const frames = useRef<RawFrame[]>([]);
  const handTimes = useRef<number[]>([]);
  const alive = useRef(true);
  const recording = useRef(false);
  const stopRef = useRef<() => void>(() => {});

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const run = useRef(0); // a countdown that has been overtaken stops itself

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      stopRef.current();
    };
  }, []);

  // The last take was published (or another sign was picked): back to the live picture.
  const shownKey = useRef(takeKey);
  useEffect(() => {
    if (shownKey.current === takeKey) return;
    shownKey.current = takeKey;
    run.current++;
    stopRef.current();
    setPreview(null);
    setPhase("idle");
    if (auto && stream) record();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [takeKey]);

  // Remembered backdrop choice; reopen the camera if it was on before navigating to another page and back.
  useEffect(() => {
    setBdChoice(localStorage.getItem(BACKDROP_KEY) ?? "auto");
    if (sessionStorage.getItem(CAMERA_KEY)) cameraAllowed().then((ok) => void (ok && start()));
  }, []);

  // Switching tabs pauses the preview or ends the camera (Safari, phones): resume it, or reopen it.
  useEffect(() => {
    if (!stream || !live.current) return;
    return keepCameraAlive(live.current, stream, () => start());
  }, [stream]);

  // Leaving the tab mid-take would save a frozen video: drop that take.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && recording.current) {
        aborted.current = true;
        stopRef.current();
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  // Track hands + body continuously while the camera is on; keep frames only while recording.
  useEffect(() => {
    if (!stream || !live.current) return;
    let lastQ = "";
    const p = new VisionPipeline({
      video: live.current,
      overlay: overlay.current,
      composite: composite.current,
      background: cleanBg,
      backdrop: localStorage.getItem(BACKDROP_KEY) ?? "auto",
      color: "#7dd3fc",
      onBackdrop: setBackdrop,
      onError: () => {
        // The browser dropped the tracking models' GPU context (long background tab): load fresh ones.
        resetVision();
        setPipeKey((k) => k + 1);
      },
      onFrame: (raw, info) => {
        const q = JSON.stringify(info.quality);
        if (q !== lastQ) setQuality(JSON.parse((lastQ = q)));
        if (info.body) {
          const t = Math.round(facing(info.body, live.current!.videoWidth / live.current!.videoHeight || 4 / 3) * 10) / 10;
          setTurn((prev) => (prev === t ? prev : t));
        }
        if (recording.current && raw) {
          frames.current.push(raw);
          handTimes.current.push(performance.now());
          setHandsSeen(frames.current.length);
        }
      },
    });
    pipe.current = p;
    p.start().catch((e) => setError(`Hand tracking failed to load: ${e}`));
    return () => {
      p.stop();
      pipe.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream, pipeKey]);

  useEffect(() => void pipe.current?.setBackground(cleanBg), [cleanBg]);
  useEffect(() => {
    pipe.current?.setBackdrop(bdChoice);
    localStorage.setItem(BACKDROP_KEY, bdChoice);
  }, [bdChoice]);

  async function start() {
    if (opening.current) return; // one camera at a time (resume and reopen can race)
    opening.current = true;
    setError(null);
    try {
      const s = await openCamera("user");
      if (!alive.current) {
        s.getTracks().forEach((t) => t.stop()); // left the page while the camera was opening
        return;
      }
      if (live.current) {
        live.current.srcObject = s;
        await live.current.play().catch(() => {});
      }
      sessionStorage.setItem(CAMERA_KEY, "1");
      setStream(s);
    } catch (e) {
      setError(`Camera unavailable: ${e instanceof Error ? e.message : e}`);
    } finally {
      opening.current = false;
    }
  }

  async function record() {
    if (!stream || recording.current) return;
    const mine = ++run.current;
    onRecorded(null);
    setPreview(null);
    setPhase("countdown");
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 700));
      if (!alive.current || run.current !== mine) return; // left the page, or moved to another sign
    }
    if (document.visibilityState === "hidden") return setPhase("idle"); // left the tab during the countdown
    const mime = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "video/mp4";
    // With a clean background, the stored video is the signer on a plain backdrop (privacy + consistency).
    const source = cleanBg && pipe.current?.backgroundActive && composite.current ? composite.current.captureStream(30) : stream;
    const rec = new MediaRecorder(source, { mimeType: mime });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      recording.current = false;
      clearTimeout(timer.current); // or it would cut the next take short
      if (!alive.current) return;
      if (run.current !== mine) return pipe.current?.lockBackdrop(false); // moved to another sign mid-take
      pipe.current?.lockBackdrop(false);
      if (aborted.current) {
        aborted.current = false;
        setPhase("idle");
        setError("Recording stopped because you left the tab. Record the take again.");
        return;
      }
      const blob = new Blob(chunks, { type: mime });
      const raw = frames.current;
      setPreview(URL.createObjectURL(blob));
      setPhase("done");
      onRecorded({
        blob,
        mime,
        raw: raw.length >= 8 ? compactRaw(raw) : [],
        landmarks: raw.length >= 8 ? featurize(raw, "full") : [],
        bodyFrames: raw.filter((f) => f.b).length,
        detectedView: estimateView(raw),
        handsMs: handTimes.current.length > 1 ? handTimes.current[handTimes.current.length - 1] - handTimes.current[0] : 0,
      });
    };
    frames.current = [];
    handTimes.current = [];
    setHandsSeen(0);
    setError(null);
    pipe.current?.lockBackdrop(true);
    try {
      rec.start();
    } catch {
      pipe.current?.lockBackdrop(false);
      setPhase("idle");
      return setError("The camera stopped. Turn it on again and record the take once more.");
    }
    recording.current = true;
    buzz("go");
    setPhase("recording");
    stopRef.current = () => rec.state === "recording" && rec.stop();
    timer.current = setTimeout(() => stopRef.current(), maxMs);
  }

  const issues = quality ? [quality.light !== "ok" ? QUALITY_TEXT[quality.light] : null, quality.framing !== "ok" ? QUALITY_TEXT[quality.framing] : null].filter(Boolean) : [];
  const longTake = handTimes.current.length > 1 && handTimes.current[handTimes.current.length - 1] - handTimes.current[0] > LONG_TAKE_MS;
  const turnedOk = turn === null ? null : view === "side" ? turn < 0.5 : turn > 0.75;

  return (
    <div className="flex flex-col gap-3">
      {/* Cues a signer can catch from a few steps back. They go around the picture, never on it: signs are made
          up to the top of the head. */}
      {(stream || cue) && (
        <p role="status" className={`rounded-lg py-2 text-center font-bold ${cue ? "text-5xl leading-tight" : "text-2xl"} ${phase === "recording" ? "bg-mark" : phase === "countdown" ? "bg-foreground text-white" : "bg-accent/10"}`}>
          {{ idle: cue ?? "Show your head and waist", countdown: cue ?? "Get ready", recording: cue ?? "Sign now", done: cue ?? "Here's your take" }[phase]}
        </p>
      )}
      <div className="relative sign-frame aspect-[4/3]" data-live={phase === "recording"}>
        <video ref={live} muted playsInline className={`w-full h-full object-cover -scale-x-100 ${phase === "done" ? "hidden" : ""}`} />
        <canvas ref={composite} className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${cleanBg && stream && phase !== "done" ? "" : "hidden"}`} />
        <canvas ref={overlay} className={`absolute inset-0 w-full h-full object-cover -scale-x-100 pointer-events-none ${phase === "done" ? "hidden" : ""}`} />
        {stream && phase !== "done" && (
          // Framing guide: head and shoulders inside the outline, room above for signs at the head.
          // Side view: a narrower profile outline, with space in front of the body for the hands.
          <div
            aria-hidden
            className={`absolute left-1/2 -translate-x-1/2 top-[12%] h-[82%] border-2 border-dashed border-white/40 pointer-events-none transition-[width,border-radius] duration-300 ${view === "side" ? "w-[30%] rounded-t-[40%]" : "w-[58%] rounded-t-[45%]"}`}
          />
        )}
        {preview && phase === "done" && <video src={preview} autoPlay loop muted playsInline className="w-full h-full object-cover -scale-x-100" />}
        {!stream && (
          <button type="button" onClick={start} className="absolute inset-0 m-auto h-fit min-h-12 w-fit rounded-lg bg-mark px-5 text-lg font-bold">
            Turn on camera
          </button>
        )}
        {phase === "countdown" && (
          <div className="absolute inset-x-0 bottom-4 text-center text-8xl font-bold text-white [text-shadow:0_0_12px_black]" aria-hidden><span key={count} className="pop inline-block">{count}</span></div>
        )}
      </div>
      <div className="h-4 overflow-hidden rounded-lg" aria-hidden>
        {phase === "recording" && <div className="cue-time h-full bg-mark" style={{ animationDuration: `${maxMs}ms` }} />}
      </div>
      {phase === "done" && action}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {stream && (
        <div className="flex flex-wrap gap-2 items-center">
          {phase === "recording" ? (
            <button type="button" onClick={() => stopRef.current()} className="min-h-12 rounded-lg bg-red-700 px-5 font-bold text-white">Stop</button>
          ) : (
            <button type="button" onClick={record} disabled={phase === "countdown"} className="min-h-12 rounded-lg bg-mark px-5 font-bold disabled:opacity-50">
              {phase === "done" ? "Record again" : "Record (starts in 3 seconds)"}
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={cleanBg}
            onClick={() => setCleanBg(!cleanBg)}
            disabled={phase === "recording"}
            className={`hit rounded-full border px-3 py-1.5 text-sm transition-colors ${cleanBg ? "bg-accent text-white border-accent" : "bg-white border-black/15 text-black/70"}`}
          >
            {cleanBg ? "● " : "○ "}Clean background
          </button>
          {cleanBg && phase !== "recording" && (
            <div className="flex items-center gap-1.5" role="group" aria-label="Backdrop colour">
              <button
                type="button"
                aria-pressed={bdChoice === "auto"}
                onClick={() => setBdChoice("auto")}
                className={`hit rounded-full border px-2.5 py-1 text-xs ${bdChoice === "auto" ? "bg-black text-white border-black" : "bg-white border-black/15 text-black/70"}`}
              >
                Auto
              </button>
              {BACKDROPS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-label={`${b.name} backdrop`}
                  title={b.name}
                  aria-pressed={bdChoice === b.id}
                  onClick={() => setBdChoice(b.id)}
                  style={{ background: `rgb(${b.rgb.join(",")})` }}
                  className={`hit w-5 h-5 rounded-full border border-black/20 ${bdChoice === b.id || (bdChoice === "auto" && backdrop?.id === b.id) ? "ring-2 ring-offset-1 ring-accent" : ""}`}
                />
              ))}
            </div>
          )}
          {phase === "done" && (
            <span className={`text-sm ${handsSeen >= 8 ? "text-emerald-700" : "text-amber-700"}`}>
              {handsSeen >= 8 ? "✓ Your hands were clear" : "Your hands were hard to see. Keep them inside the picture."}
            </span>
          )}
          {phase === "done" && longTake && (
            <span className="chip-in text-sm text-amber-800">⚠ Long for one sign: sign the word once, then re-record.</span>
          )}
        </div>
      )}
      {stream && phase !== "done" && view === "side" && (
        <p className="text-lg"><b>Turn to the side</b>, with your signing hand closest to the camera. Sign toward where the other person would stand.</p>
      )}
      {stream && phase !== "done" && (
        <p className="flex min-h-7 flex-wrap gap-x-4 gap-y-1 font-semibold">
          {issues.map((t) => <span key={t} className="rounded-lg bg-mark px-2">{t}</span>)}
          {quality && !issues.length && <span className="text-emerald-800">✓ I can see you</span>}
          {turnedOk === true && <span className="text-emerald-800">✓ {view === "side" ? "Side view" : "Facing the camera"}</span>}
          {turnedOk === false && <span className="rounded-lg bg-mark px-2">{view === "side" ? "Turn further: line up your shoulders" : "Face the camera"}</span>}
        </p>
      )}
      {cleanBg && stream && backdrop && (
        <p className="text-xs text-black/65">
          {backdrop.auto ? `Auto backdrop: ${backdrop.name}, picked to stand out from your skin${backdrop.shirt ? ` and ${backdrop.shirt} top` : ""}.` : `${backdrop.name[0].toUpperCase()}${backdrop.name.slice(1)} backdrop.`}
        </p>
      )}
      {cleanBg && stream && backdrop?.lowShirtContrast && (
        <p className="chip-in text-xs rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
          Your {backdrop.shirt} top is close to your skin tone, so hands signing in front of your chest are harder to see.
          A solid top in a colour that contrasts with your skin helps, which is why interpreters wear solid dark or bright colours.
        </p>
      )}
      {children ?? (
        <>
      <div className="border-l-8 border-mark pl-4" role="note">
        <p className="text-lg font-bold">One sign, one time.</p>
        <p className="mt-1">Start with your hands down. Sign the word once. Put your hands down.</p>
        <p className="mt-1 text-sm text-black/65">If the sign itself repeats, like CHAIR, sign it the way you normally do.</p>
      </div>
      <details className="text-sm text-black/75">
        <summary className="cursor-pointer py-2 font-semibold">Why three takes, and what the camera saves</summary>
        <p>
          Repeating a sign can change its meaning, so each take holds one sign. Three takes (front, side, front) show how
          your signing naturally varies. &ldquo;Clean background&rdquo; replaces what&rsquo;s behind you with a plain color that stands
          out from your skin and clothes, in the saved video too. The camera learns from the outline of your hands and body.
        </p>
      </details>
        </>
      )}
    </div>
  );
}
