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
  v.preload = "auto";
  // Keep it in the DOM (off-screen) so every browser decodes frames.
  v.style.cssText = "position:fixed;left:-9999px;top:0;width:640px;height:360px;";
  document.body.appendChild(v);
  v.src = url;
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error("Could not load the clip for hand tracking."));
    });
    // Step through the clip by seeking (~12 fps): works even when the tab is in the background.
    const frames: Sequence = [];
    const step = 1 / 12;
    let ts = performance.now();
    for (let t = 0; t < v.duration; t += step) {
      await new Promise<void>((res) => {
        v.onseeked = () => res();
        v.currentTime = t;
      });
      ts += 1000 / 12;
      const f = toFrame(lm.detectForVideo(v, ts));
      if (f) {
        frames.push(f);
        onProgress?.(frames.length);
      }
    }
    if (frames.length < 8) throw new Error(`Only ${frames.length} frames with hands detected: not enough to learn from.`);
    const { data, error } = await supabase.rpc("teach_sign", { p_sign_id: signId, p_landmarks: resample(frames) });
    if (error) throw error;
    return { frames: frames.length, saved: data as boolean };
  } finally {
    v.remove();
  }
}
