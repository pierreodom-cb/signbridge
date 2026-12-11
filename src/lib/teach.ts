"use client";

import { compactRaw, FEATURE_VERSION, featurize } from "@/lib/engine";
import { ensureUser, supabase } from "@/lib/supabase";
import { rawFromClip } from "@/lib/vision";

/**
 * Plays an openly licensed clip (CORS-enabled, e.g. Wikimedia Commons) through hand + body tracking
 * and stores its landmarks, so the camera translator can recognize that sign.
 */
export async function teachFromClip(signId: string, url: string, onProgress?: (frames: number) => void) {
  await ensureUser();
  const raw = await rawFromClip(url, onProgress);
  if (raw.length < 8) throw new Error(`Only ${raw.length} frames with hands detected: not enough to learn from.`);
  const { data, error } = await supabase.rpc("teach_sign", {
    p_sign_id: signId,
    p_landmarks: featurize(raw, "full"),
    p_raw: compactRaw(raw),
    p_version: FEATURE_VERSION,
  });
  if (error) throw error;
  return { frames: raw.length, saved: data as boolean };
}
