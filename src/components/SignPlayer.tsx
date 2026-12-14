"use client";

import { useEffect, useRef, useState } from "react";
import { settle } from "@/lib/clip";

const SLOW_KEY = "signbridge:slow";

/**
 * A signing video with its controls underneath: nothing ever covers the signer.
 * Tap the video to pause, drag across it to move back and forth, or use the controls.
 */
export default function SignPlayer({ src, label, loop = true, onEnded, className = "" }: {
  src: string;
  label: string;
  loop?: boolean;
  onEnded?: () => void;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; t: number; moved: boolean } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [slow, setSlow] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => setSlow(localStorage.getItem(SLOW_KEY) === "1"), []);
  useEffect(() => {
    if (video.current) video.current.playbackRate = slow ? 0.5 : 1;
  }, [slow, src]);

  // Clips last a second or two, so the bar follows every frame.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v && bar.current && Number.isFinite(v.duration)) bar.current.value = String(v.currentTime / v.duration);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const seek = (part: number) => {
    const v = video.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.pause();
    v.currentTime = Math.min(1, Math.max(0, part)) * v.duration;
    if (bar.current) bar.current.value = String(part);
  };

  const control = "min-h-11 rounded-lg px-3 text-sm font-semibold border-2";
  return (
    <div className={className}>
      <div
        className="sign-frame aspect-[4/3] touch-pan-y select-none cursor-pointer"
        data-playing={playing}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, t: video.current?.currentTime ?? 0, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current, v = video.current;
          if (!d || !v || !Number.isFinite(v.duration)) return;
          const dx = e.clientX - d.x;
          if (!d.moved && Math.abs(dx) < 10) return;
          d.moved = true;
          seek((d.t + (dx / e.currentTarget.clientWidth) * v.duration) / v.duration);
        }}
        onPointerUp={() => {
          if (drag.current && !drag.current.moved) toggle();
          drag.current = null;
        }}
        onPointerCancel={() => (drag.current = null)}
      >
        {failed ? (
          <p className="grid h-full place-items-center p-6 text-center text-white">This video won&rsquo;t load. Check your connection and reload the page.</p>
        ) : (
          <video
            ref={video}
            src={src}
            autoPlay
            muted
            loop={loop}
            playsInline
            aria-label={label}
            onLoadedMetadata={(e) => settle(e.currentTarget)}
            onPlay={(e) => { e.currentTarget.playbackRate = slow ? 0.5 : 1; setPlaying(true); }}
            onPause={() => setPlaying(false)}
            onEnded={(e) => {
              if (e.currentTarget.dataset.measuring) return;
              setPlaying(false);
              onEnded?.();
            }}
            onError={() => setFailed(true)}
            className={`pointer-events-none h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
          />
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={toggle} className={`${control} w-20 border-accent bg-accent text-white`}>{playing ? "Pause" : "Play"}</button>
        <input ref={bar} type="range" min={0} max={1} step={0.005} defaultValue={0} onChange={(e) => seek(+e.target.value)} className="scrub flex-1 basis-24" aria-label="Move through the sign" />
        <button
          type="button"
          aria-pressed={slow}
          onClick={() => { localStorage.setItem(SLOW_KEY, slow ? "0" : "1"); setSlow(!slow); }}
          className={`${control} ${slow ? "border-accent bg-accent text-white" : "border-accent/30 bg-surface"}`}
        >
          Slow
        </button>
        <button type="button" aria-pressed={mirror} onClick={() => setMirror(!mirror)} className={`${control} ${mirror ? "border-accent bg-accent text-white" : "border-accent/30 bg-surface"}`}>
          Mirror
        </button>
      </div>
    </div>
  );
}
