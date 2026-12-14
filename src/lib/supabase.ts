import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// The project URL and publishable key are public by design (RLS protects the data),
// so they ship as defaults: a deploy works even if the env vars were not set at build time.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://riqbixzbeanladzhtuwh.supabase.co";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_ITnqCTgYnnhlBlHOLaCD3A_3r_GjJvp";

export const isConfigured = Boolean(url && key);

export const supabase: SupabaseClient = createClient(url, key);

export const BUCKET = "sign-videos";

/** SignBridge currently focuses on American Sign Language only. */
export const ASL = "ase";

export type SignLanguage = {
  code: string;
  abbr: string;
  name: string;
  native_name: string | null;
  region: string | null;
  flag: string | null;
  spoken_lang: string | null;
};

export type Concept = {
  id: number;
  slug: string;
  english: string;
  category: string;
  aliases: string[];
  label_fr?: string | null;
  label_es?: string | null;
};

export type Sign = {
  id: string;
  concept_id: number;
  language_code: string;
  gloss: string;
  variant: string | null;
  handshape: string | null;
  location: string | null;
  movement: string | null;
  notes: string | null;
  video_path: string | null;
  video_url?: string | null;
  attribution?: string | null;
  landmarks?: unknown;
  source_url: string | null;
  license: string;
  contributor_id?: string | null;
  contributor_name: string | null;
  is_deaf_contributor: boolean;
  score: number;
  status: "pending" | "verified" | "disputed";
  /** Camera angle of the take: front, or turned 90° (side). */
  view?: "front" | "side";
  /** Where the signer learned to sign (state or province). */
  region?: string | null;
  created_at: string;
};

/** Everything the pages show about a sign. Leaves out the hand tracking data (about 30 KB a sign), which only the
 *  camera needs. */
export const SIGN_COLUMNS =
  "id, concept_id, language_code, gloss, variant, handshape, location, movement, notes, video_path, video_url, attribution, source_url, license, contributor_id, contributor_name, is_deaf_contributor, score, status, view, region, created_at";

/** A readable message from anything thrown: Supabase errors are plain objects, not Errors. */
export const errorText = (e: unknown) => (e as { message?: string })?.message || String(e);

export function videoUrl(path: string | null) {
  if (!path) return null;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Video for a sign: an openly licensed external clip, or a community upload in Storage. */
export function signVideoSrc(sign: Pick<Sign, "video_path" | "video_url">) {
  return sign.video_url || videoUrl(sign.video_path);
}

/** Signs in anonymously on first contribution or vote (needs "Allow anonymous sign-ins" in Supabase Auth settings). */
export async function ensureUser() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user;
  const { data: anon, error } = await supabase.auth.signInAnonymously();
  if (error) throw new Error(`Sign-in failed: ${error.message}. Enable anonymous sign-ins in Supabase → Authentication → Sign In / Providers.`);
  return anon.user!;
}
