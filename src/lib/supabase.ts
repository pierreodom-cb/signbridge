import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && key);

// Placeholder values keep `next build` working before env vars are set;
// the UI shows a setup banner instead of making requests.
export const supabase: SupabaseClient = createClient(
  url ?? "https://placeholder.supabase.co",
  key ?? "placeholder-anon-key",
);

export const BUCKET = "sign-videos";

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
  source_url: string | null;
  license: string;
  contributor_name: string | null;
  is_deaf_contributor: boolean;
  score: number;
  status: "pending" | "verified" | "disputed";
  created_at: string;
};

export function videoUrl(path: string | null) {
  if (!path) return null;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Signs in anonymously on first contribution or vote (needs "Allow anonymous sign-ins" in Supabase Auth settings). */
export async function ensureUser() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) return data.session.user;
  const { data: anon, error } = await supabase.auth.signInAnonymously();
  if (error) throw new Error(`Sign-in failed: ${error.message}. Enable anonymous sign-ins in Supabase → Authentication → Sign In / Providers.`);
  return anon.user!;
}
