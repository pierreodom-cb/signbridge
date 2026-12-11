"use client";

import { useEffect, useState } from "react";
import { supabase, type SignLanguage } from "@/lib/supabase";

// Static fallback so the language pickers are never empty (offline, slow network, or DB error).
export const FALLBACK_LANGUAGES: SignLanguage[] = [
  { code: "ase", abbr: "ASL", name: "American Sign Language", native_name: null, region: "United States, English-speaking Canada", flag: "🇺🇸", spoken_lang: "en" },
  { code: "asf", abbr: "Auslan", name: "Australian Sign Language", native_name: null, region: "Australia", flag: "🇦🇺", spoken_lang: "en" },
  { code: "bfi", abbr: "BSL", name: "British Sign Language", native_name: null, region: "United Kingdom", flag: "🇬🇧", spoken_lang: "en" },
  { code: "xml", abbr: "BIM", name: "Malaysian Sign Language (MSL)", native_name: "Bahasa Isyarat Malaysia", region: "Malaysia", flag: "🇲🇾", spoken_lang: "ms" },
  { code: "gsg", abbr: "DGS", name: "German Sign Language", native_name: "Deutsche Gebärdensprache", region: "Germany", flag: "🇩🇪", spoken_lang: "de" },
  { code: "ins", abbr: "ISL", name: "Indian Sign Language", native_name: null, region: "India", flag: "🇮🇳", spoken_lang: "hi" },
  { code: "jsl", abbr: "JSL", name: "Japanese Sign Language", native_name: "日本手話", region: "Japan", flag: "🇯🇵", spoken_lang: "ja" },
  { code: "bzs", abbr: "Libras", name: "Brazilian Sign Language", native_name: "Língua Brasileira de Sinais", region: "Brazil", flag: "🇧🇷", spoken_lang: "pt" },
  { code: "ssp", abbr: "LSE", name: "Spanish Sign Language", native_name: "Lengua de signos española", region: "Spain", flag: "🇪🇸", spoken_lang: "es" },
  { code: "fsl", abbr: "LSF", name: "French Sign Language", native_name: "Langue des signes française", region: "France", flag: "🇫🇷", spoken_lang: "fr" },
  { code: "mfs", abbr: "LSM", name: "Mexican Sign Language (MSL)", native_name: "Lengua de Señas Mexicana", region: "Mexico", flag: "🇲🇽", spoken_lang: "es" },
  { code: "fcs", abbr: "LSQ", name: "Quebec Sign Language", native_name: "Langue des signes québécoise", region: "Québec, Canada", flag: "🇨🇦", spoken_lang: "fr" },
];

export function useLanguages() {
  const [languages, setLanguages] = useState<SignLanguage[]>(FALLBACK_LANGUAGES);
  useEffect(() => {
    supabase
      .from("sign_languages")
      .select("*")
      .order("abbr")
      .then(({ data, error }) => {
        if (error) console.error("Loading sign languages failed:", error.message);
        if (data?.length) setLanguages(data);
      });
  }, []);
  const byCode = Object.fromEntries(languages.map((l) => [l.code, l]));
  return { languages, byCode };
}
