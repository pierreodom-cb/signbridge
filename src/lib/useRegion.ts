"use client";

import { useEffect, useState } from "react";
import { parseRegion } from "@/lib/regions";

/** Where this person learned to sign: saved with the signs they record. */
export const LEARNED_KEY = "signbridge:region";
// Whose signs to show first. Separate from the above: someone can learn in New York and live in Texas.
const VIEW_KEY = "signbridge:viewRegion";
const ANY = "any";

/** The region whose signs come first: the person's choice, else where they learned to sign, else a guess from
 *  their network location. A guess is never saved and never attached to a recording. */
export function useRegion() {
  const [region, setRegion] = useState<string | null>(null);
  const [guessed, setGuessed] = useState(false);

  useEffect(() => {
    // Runs again whenever the page is shown, so a choice made on another page carries over.
    const saved = localStorage.getItem(VIEW_KEY);
    const known = parseRegion(saved) ?? parseRegion(localStorage.getItem(LEARNED_KEY));
    if (saved === ANY || known) {
      setRegion(saved === ANY ? null : known);
      setGuessed(false);
      return;
    }
    let live = true;
    fetch("/api/region")
      .then((r) => r.json())
      .then((d) => {
        const r = parseRegion(d?.region);
        // Skip the guess if they picked a region while it was loading.
        if (!live || !r || localStorage.getItem(VIEW_KEY)) return;
        setRegion(r);
        setGuessed(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const choose = (r: string | null) => {
    localStorage.setItem(VIEW_KEY, r ?? ANY);
    setRegion(r);
    setGuessed(false);
  };
  return { region, guessed, choose };
}
