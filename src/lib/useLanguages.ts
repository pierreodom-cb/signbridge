"use client";

import { useEffect, useState } from "react";
import { isConfigured, supabase, type SignLanguage } from "@/lib/supabase";

export function useLanguages() {
  const [languages, setLanguages] = useState<SignLanguage[]>([]);
  useEffect(() => {
    if (!isConfigured) return;
    supabase.from("sign_languages").select("*").order("abbr").then(({ data }) => setLanguages(data ?? []));
  }, []);
  const byCode = Object.fromEntries(languages.map((l) => [l.code, l]));
  return { languages, byCode };
}
