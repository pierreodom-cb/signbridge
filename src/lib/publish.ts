"use client";

import type { Recording } from "@/app/contribute/Recorder";
import { FEATURE_VERSION, type View } from "./engine";
import { parseRegion } from "./regions";
import { ASL, BUCKET, ensureUser, supabase } from "./supabase";
import { LEARNED_KEY } from "./useRegion";

/** Who is recording. Remembered on this device. */
export type Contributor = { name: string; type: string; region: string | null; consent: boolean };

export function savedContributor(): Contributor {
  return {
    name: localStorage.getItem("signbridge:name") ?? "",
    type: localStorage.getItem("signbridge:signerType") ?? (localStorage.getItem("signbridge:deaf") === "1" ? "deaf" : ""),
    region: parseRegion(localStorage.getItem(LEARNED_KEY)),
    consent: localStorage.getItem("signbridge:consentTraining") !== "0",
  };
}

/** Saves the private profile that weighs this person's answers and records their consent. */
export async function saveContributor(c: Contributor) {
  const user = await ensureUser();
  const { error } = await supabase.from("profiles").upsert({
    user_id: user.id,
    display_name: c.name.trim() || null,
    region: c.region,
    signer_type: c.type || null,
    consent_training: c.consent,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  localStorage.setItem("signbridge:name", c.name);
  localStorage.setItem("signbridge:signerType", c.type);
  localStorage.setItem(LEARNED_KEY, c.region ?? "");
  localStorage.setItem("signbridge:consentTraining", c.consent ? "1" : "0");
}

/** Uploads a take and adds it to the dictionary. Returns the new sign's id. */
export async function publishTake(take: {
  conceptId: number;
  gloss: string;
  recording: Recording;
  view: View;
  /** The signer's front take of the same sign, for a side take. */
  pairedId?: string | null;
  by: Contributor;
  details?: { variant?: string; handshape?: string; location?: string; movement?: string; notes?: string };
}): Promise<string> {
  const { recording: r, by, details: d = {} } = take;
  const user = await ensureUser();
  const path = `${user.id}/${crypto.randomUUID()}.${r.mime.includes("mp4") ? "mp4" : "webm"}`;
  const up = await supabase.storage.from(BUCKET).upload(path, r.blob, { contentType: r.mime });
  if (up.error) throw up.error;
  const { data, error } = await supabase.from("signs").insert({
    concept_id: take.conceptId,
    language_code: ASL,
    gloss: take.gloss,
    variant: d.variant || null,
    handshape: d.handshape || null,
    location: d.location || null,
    movement: d.movement || null,
    notes: d.notes || null,
    video_path: path,
    contributor_name: by.name.trim() || null,
    is_deaf_contributor: by.type === "deaf" || by.type === "hard_of_hearing",
    landmarks: r.landmarks,
    raw_landmarks: r.raw.length >= 8 ? r.raw : null, // the database refuses fewer: a slow phone may not catch more
    feature_version: FEATURE_VERSION,
    region: by.region,
    consent_training: by.consent,
    view: take.view,
    paired_sign_id: take.view === "side" ? (take.pairedId ?? null) : null,
  }).select("id").single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]); // don't leave a video nobody can find or delete
    throw error;
  }
  return data.id;
}
