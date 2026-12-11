"use client";

import { useEffect, useRef, useState } from "react";
import { compactRaw, featurize, type RawFrame, type Sequence } from "@/lib/engine";
import { QUALITY_TEXT, VisionPipeline, type Quality } from "@/lib/vision";

export type Recording = { blob: Blob; landmarks: Sequence; raw: RawFrame[]; mime: string; bodyFrames: number };

const MAX_MS = 5000;

export default function Recorder({ onRecorded }: { onRecorded: (r: Recording | null) => void }) {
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
  const [error, setError] = useState<string | null>(null);
  const frames = useRef<RawFrame[]>([]);
  const recording = useRef(false);
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  // Track hands + body continuously while the camera is on; keep frames only while recording.
  useEffect(() => {
    if (!stream || !live.current) return;
    let lastQ = "";
    const p = new VisionPipeline({
      video: live.current,
      overlay: overlay.current,
      composite: composite.current,
      background: cleanBg,
      color: "#7dd3fc",
      onFrame: (raw, info) => {
        const q = JSON.stringify(info.quality);
        if (q !== lastQ) setQuality(JSON.parse((lastQ = q)));
        if (recording.current && raw) {
          frames.current.push(raw);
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
  }, [stream]);

  useEffect(() => void pipe.current?.setBackground(cleanBg), [cleanBg]);

  async function start() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 480 }, audio: false });
      if (live.current) {
        live.current.srcObject = s;
        await live.current.play();
      }
      setStream(s);
    } catch (e) {
      setError(`Camera unavailable: ${e instanceof Error ? e.message : e}`);
    }
  }

  async function record() {
    if (!stream) return;
    onRecorded(null);
    setPreview(null);
    setPhase("countdown");
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 700));
    }
    const mime = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "video/mp4";
    // With a clean background, the stored video is the signer on a plain backdrop (privacy + consistency).
    const source = cleanBg && pipe.current?.backgroundActive && composite.current ? composite.current.captureStream(30) : stream;
    const rec = new MediaRecorder(source, { mimeType: mime });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      recording.current = false;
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
      });
    };
    frames.current = [];
    setHandsSeen(0);
    recording.current = true;
    setPhase("recording");
    rec.start();
    stopRef.current = () => rec.state === "recording" && rec.stop();
    setTimeout(() => stopRef.current(), MAX_MS);
  }

  const issues = quality ? [quality.light !== "ok" ? QUALITY_TEXT[quality.light] : null, quality.framing !== "ok" ? QUALITY_TEXT[quality.framing] : null].filter(Boolean) : [];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3]">
        <video ref={live} muted playsInline className={`w-full h-full object-cover -scale-x-100 ${phase === "done" ? "hidden" : ""}`} />
        <canvas ref={composite} className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${cleanBg && stream && phase !== "done" ? "" : "hidden"}`} />
        <canvas ref={overlay} className={`absolute inset-0 w-full h-full object-cover -scale-x-100 pointer-events-none ${phase === "done" ? "hidden" : ""}`} />
        {stream && phase !== "done" && (
          // Framing guide: head and shoulders inside the outline, room above for signs at the head.
          <div aria-hidden className="absolute left-1/2 -translate-x-1/2 top-[12%] w-[58%] h-[82%] rounded-t-[45%] border-2 border-dashed border-white/40 pointer-events-none" />
        )}
        {preview && phase === "done" && <video src={preview} autoPlay loop muted playsInline className="w-full h-full object-cover -scale-x-100" />}
        {!stream && (
          <button type="button" onClick={start} className="pulse-ring absolute inset-0 m-auto h-fit w-fit rounded-full bg-white px-5 py-2.5 font-medium">
            📷 Turn on camera
          </button>
        )}
        {stream && phase !== "done" && (
          <div className="absolute bottom-3 inset-x-3 flex flex-wrap gap-1.5">
            {issues.map((t) => (
              <span key={t} className="chip-in rounded-full bg-amber-400/90 text-black text-xs px-3 py-1 font-medium">⚠ {t}</span>
            ))}
            {quality && !issues.length && <span className="rounded-full bg-emerald-500/80 text-white text-xs px-3 py-1">✓ head and shoulders in frame</span>}
          </div>
        )}
        {phase === "countdown" && (
          <div className="absolute inset-0 grid place-items-center text-white text-8xl font-bold bg-black/30"><span key={count} className="pop">{count}</span></div>
        )}
        {phase === "recording" && (
          <div className="chip-in absolute top-3 left-3 flex items-center gap-2 rounded-full bg-red-600 text-white text-sm px-3 py-1">● REC · {handsSeen} hand frames</div>
        )}
      </div>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      {stream && (
        <div className="flex flex-wrap gap-2 items-center">
          {phase === "recording" ? (
            <button type="button" onClick={() => stopRef.current()} className="rounded-xl bg-red-600 text-white px-4 py-2">■ Stop</button>
          ) : (
            <button type="button" onClick={record} disabled={phase === "countdown"} className="rounded-xl bg-black text-white px-4 py-2 disabled:opacity-50">
              {phase === "done" ? "↺ Re-record" : "● Record (3-2-1, up to 5 s)"}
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
          {phase === "done" && (
            <span className={`text-sm ${handsSeen >= 8 ? "text-emerald-700" : "text-amber-700"}`}>
              {handsSeen >= 8 ? `✓ ${handsSeen} hand frames captured` : "Few hands detected: keep both hands in frame"}
            </span>
          )}
        </div>
      )}
      <p className="text-xs text-black/50">
        Start with hands down, sign once, drop your hands. Record each sign 3 times (a little differently each time) so the
        camera learns your natural variation. Clean background replaces what&rsquo;s behind you with a plain backdrop in the
        saved video. The hand and body skeleton is what the camera learns from.
      </p>
    </div>
  );
}
