"use client";

import { makeTemplate, type Contrast, type RawFrame, type Template, type View } from "@/lib/engine";
import { isLetter } from "@/lib/alphabet";
import { ASL, supabase } from "@/lib/supabase";

export type Item = { id: string; gloss: string; english: string; conceptId: number; view?: View };

/** Every ASL recording the camera may learn from: signer consented to training, not disputed. */
export async function loadAslTemplates(): Promise<Template<Item>[]> {
  const { data, error } = await supabase
    .from("signs")
    .select("id, gloss, concept_id, contributor_id, status, view, region, landmarks, raw_landmarks, concepts(english, category)")
    .eq("language_code", ASL)
    .not("landmarks", "is", null)
    .eq("consent_training", true)
    .neq("status", "disputed");
  if (error) throw error;
  // Letters are held still, and this camera reads movement: until it can read fingerspelling, a letter in the list
  // could only be mistaken for a word.
  return (data ?? [])
    .filter((s: any) => !s.concepts || !isLetter(s.concepts))
    .map((s: any) =>
      makeTemplate<Item>({
        id: s.id,
        concept: String(s.concept_id),
        item: { id: s.id, gloss: s.gloss, english: s.concepts?.english ?? s.gloss.toLowerCase(), conceptId: s.concept_id, view: s.view ?? "front" },
        signer: s.contributor_id,
        verified: s.status === "verified",
        view: s.view ?? "front",
        region: s.region,
        raw: s.raw_landmarks,
        legacy: s.raw_landmarks ? null : s.landmarks,
      }),
    )
    .filter(Boolean) as Template<Item>[];
}

// ───────────── Personal adaptation (stays on this device) ─────────────
// When a user taps the right answer after a miss, that take is kept locally and joins the model
// as "your" variant of the sign: few-shot adaptation to how *this* person signs.

// v3 / v2 after the 2026-12-11 reset to one sign per take: corrections learned from the archived phrase
// recordings are ignored.
const KEY = "signbridge:personal:v3";
const MAX = 40;
type PersonalTake = { item: Item; raw: RawFrame[]; at: number };

function read(): PersonalTake[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function personalTemplates(): Template<Item>[] {
  return read()
    .map((p, i) =>
      makeTemplate<Item>({
        id: `me-${i}-${p.at}`,
        concept: String(p.item.conceptId),
        item: p.item,
        signer: "me",
        verified: false,
        personal: true,
        raw: p.raw,
      }),
    )
    .filter(Boolean) as Template<Item>[];
}

export function savePersonal(item: Item, raw: RawFrame[]) {
  const all = [...read(), { item, raw, at: Date.now() }].slice(-MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    localStorage.setItem(KEY, JSON.stringify(all.slice(-MAX / 2)));
  }
}

export function personalCount() {
  return read().length;
}

export function clearPersonal() {
  localStorage.removeItem(KEY);
}

// ───────────── Learned contrasts (corrections): which parameter tells two signs apart for this signer ─────────────

const CONTRAST_KEY = "signbridge:contrasts:v2";

export function contrasts(): Contrast[] {
  try {
    return JSON.parse(localStorage.getItem(CONTRAST_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function saveContrast(c: Contrast) {
  localStorage.setItem(CONTRAST_KEY, JSON.stringify([...contrasts(), c].slice(-60)));
}
