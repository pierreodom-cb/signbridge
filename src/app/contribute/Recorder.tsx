"use client";

import { useEffect, useRef, useState } from "react";
import { drawHands, loadHandLandmarker, resample, toFrame, type Sequence, nextTimestamp } from "@/lib/hands";

export type Recording = { blob: Blob; landmarks: Sequence; mime: string };

const MAX_MS = 5000;

export default function Recorder({ onRecorded }: { onRecorded: (r: Recording | null) => void }) {
  const live = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [phase, setPhase] = useState<"idle" | "countdown" | "recording" | "done">("idle");
  const [count, setCount] = useState(3);
  const [preview, setPreview] = useState<string | null>(null);
  const [handsSeen, setHandsSeen] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const frames = useRef<Sequence>([]);
  const recording = useRef(false);

  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  // Track hands continuously while the camera is on; keep frames only while recording.
  useEffect(() => {
    if (!stream) return;
    let raf = 0;
    let stopped = false;
    let lastTime = -1;
    loadHandLandmarker()
      .then((lm) => {
        const loop = () => {
          if (stopped) return;
          const v = live.current;
          if (v && v.readyState >= 2 && v.currentTime !== lastTime) {
            lastTime = v.currentTime;
            const res = lm.detectForVideo(v, nextTimestamp());
            const ctx = canvas.current?.getContext("2d");
            if (ctx) drawHands(ctx, res);
            if (recording.current) {
              const f = toFrame(res);
              if (f) {
                frames.current.push(f);
                setHandsSeen(frames.current.length);
              }
            }
          }
          raf = requestAnimationFrame(loop);
        };
        loop();
      })
      .catch((e) => setError(`Hand tracking failed to load: ${e}`));
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
  }, [stream]);

  async function start() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 640, height: 480 },
        audio: false,
      });
      setStream(s);
      if (live.current) {
        live.current.srcObject = s;
        await live.current.play();
      }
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
    const rec = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      recording.current = false;
      const blob = new Blob(chunks, { type: mime });
      setPreview(URL.createObjectURL(blob));
      setPhase("done");
      onRecorded({ blob, mime, landmarks: frames.current.length >= 8 ? resample(frames.current) : [] });
    };
    frames.current = [];
    setHandsSeen(0);
    recording.current = true;
    setPhase("recording");
    rec.start();
    stopRef.current = () => rec.state === "recording" && rec.stop();
    setTimeout(() => stopRef.current(), MAX_MS);
  }
  const stopRef = useRef<() => void>(() => {});

  return (
    <div className="flex flex-col gap-3">
      <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3]">
        <video ref={live} muted playsInline className={`w-full h-full object-cover -scale-x-100 ${phase === "done" ? "hidden" : ""}`} />
        <canvas ref={canvas} width={640} height={480} className={`absolute inset-0 w-full h-full -scale-x-100 pointer-events-none ${phase === "done" ? "hidden" : ""}`} />
        {preview && phase === "done" && (
          <video src={preview} autoPlay loop muted playsInline className="w-full h-full object-cover -scale-x-100" />
        )}
        {!stream && (
          <button type="button" onClick={start} className="pulse-ring absolute inset-0 m-auto h-fit w-fit rounded-full bg-white px-5 py-2.5 font-medium">
            📷 Turn on camera
          </button>
        )}
        {phase === "countdown" && (
          <div className="absolute inset-0 grid place-items-center text-white text-8xl font-bold bg-black/30"><span key={count} className="pop">{count}</span></div>
        )}
        {phase === "recording" && (
          <div className="chip-in absolute top-3 left-3 flex items-center gap-2 rounded-full bg-red-600 text-white text-sm px-3 py-1">
            ● REC · {handsSeen} hand frames
          </div>
        )}
      </div>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      {stream && (
        <div className="flex gap-2">
          {phase === "recording" ? (
            <button type="button" onClick={() => stopRef.current()} className="rounded-xl bg-red-600 text-white px-4 py-2">
              ■ Stop
            </button>
          ) : (
            <button type="button" onClick={record} disabled={phase === "countdown"} className="rounded-xl bg-black text-white px-4 py-2 disabled:opacity-50">
              {phase === "done" ? "↺ Re-record" : "● Record (3-2-1, up to 5 s)"}
            </button>
          )}
          {phase === "done" && (
            <span className={`text-sm self-center ${handsSeen >= 8 ? "text-emerald-700" : "text-amber-700"}`}>
              {handsSeen >= 8 ? `✓ ${handsSeen} hand frames captured for recognition` : "Few hands detected: keep both hands in frame"}
            </span>
          )}
        </div>
      )}
      <p className="text-xs text-black/50">
        Start with hands down, sign once, drop your hands. The hand skeleton (not your face) is saved as a fingerprint so
        the camera translator can recognize this sign.
      </p>
    </div>
  );
}
