"use client";

import { loadHandLandmarker, resample, toFrame, type Sequence } from "@/lib/hands";
import { ensureUser, supabase } from "@/lib/supabase";

/**
 * Plays an openly licensed clip (CORS-enabled, e.g. Wikimedia Commons) through hand tracking
 * and stores its landmark fingerprint, so the camera translator can recognize that sign.
 */
export async function teachFromClip(signId: string, url: string, onProgress?: (frames: number) => void) {
  await ensureUser();
  const lm = await loadHandLandmarker();
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.src = url;
  await new Promise<void>((res, rej) => {
    v.onloadeddata = () => res();
    v.onerror = () => rej(new Error("Could not load the clip for hand tracking."));
  });
  const frames: Sequence = [];
  let last = -1;
  await v.play();
  await new Promise<void>((res) => {
    const tick = () => {
      if (v.ended) return res();
      if (v.currentTime !== last) {
        last = v.currentTime;
        const f = toFrame(lm.detectForVideo(v, performance.now()));
        if (f) {
          frames.push(f);
          onProgress?.(frames.length);
        }
      }
      requestAnimationFrame(tick);
    };
    v.onended = () => res();
    tick();
  });
  if (frames.length < 8) throw new Error(`Only ${frames.length} frames with hands detected: not enough to learn from.`);
  const { data, error } = await supabase.rpc("teach_sign", { p_sign_id: signId, p_landmarks: resample(frames) });
  if (error) throw error;
  return { frames: frames.length, saved: data as boolean };
}
