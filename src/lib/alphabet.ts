// The fingerspelled alphabet. Letters live in the dictionary as "letter a" so a sentence with "I" or "a" in it never
// finds one. Pure logic, so it can be tested.
import type { View } from "./engine.ts";

export const ALPHABET = "alphabet";
export const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"];
/** Every other letter is held still. */
export const MOVING = new Set(["j", "z"]);

type Word = { english: string; category?: string };
export const isLetter = (c: Word) => c.category === ALPHABET;
/** What to show for a dictionary entry: "doctor", or "A" for a letter. */
export const wordOf = (c: Word) => (isLetter(c) ? c.english.slice(-1).toUpperCase() : c.english);
/** Where to record it: letters have their own page. */
export const recordHref = (c: Word & { slug: string }) =>
  isLetter(c) ? `/contribute/alphabet?letter=${c.slug.slice(-1)}` : `/contribute?concept=${c.slug}`;
/** Whether a dictionary entry answers a search. A letter is found by itself, not by every word containing it. */
export const matchesSearch = (c: Word & { aliases: string[] }, q: string) =>
  isLetter(c)
    ? c.english.slice(-1) === q || (q.length > 2 && ("alphabet".startsWith(q) || c.english.startsWith(q)))
    : c.english.toLowerCase().includes(q) || c.aliases.some((a) => a.includes(q));

export type Counts = Record<string, { front: number; side: number }>;
export type Step = { letter: string; pass: number; view: View };

/** Once through A to Z facing the camera, once turned to the side, once facing again: turning once per pass instead of
 *  once per letter, and every letter has a recording after the first pass. */
export const passesFor = (skipSide: boolean): View[] => (skipSide ? ["front", "front"] : ["front", "side", "front"]);

const doneIn = (counts: Counts, letter: string, passes: View[], pass: number) => {
  const view = passes[pass];
  const needed = passes.slice(0, pass + 1).filter((v) => v === view).length;
  return (counts[letter]?.[view] ?? 0) >= needed;
};

/** The counts after adding (or taking back) one take. */
export function withTake(counts: Counts, letter: string, view: View, by = 1): Counts {
  const had = counts[letter] ?? { front: 0, side: 0 };
  return { ...counts, [letter]: { ...had, [view]: had[view] + by } };
}

/** How many letters a pass has. */
export const passCount = (counts: Counts, passes: View[], pass: number) =>
  LETTERS.filter((l) => doneIn(counts, l, passes, pass)).length;

/** The next letter to record: the rest of this pass from the letter after `after`, wrapping round to any that were
 *  jumped over, then the next pass. Null when everything is recorded. */
export function nextStep(counts: Counts, passes: View[], after?: string): Step | null {
  const from = after ? LETTERS.indexOf(after) + 1 : 0;
  for (let pass = 0; pass < passes.length; pass++)
    for (let i = 0; i < LETTERS.length; i++) {
      const letter = LETTERS[(from + i) % LETTERS.length];
      if (!doneIn(counts, letter, passes, pass)) return { letter, pass, view: passes[pass] };
    }
  return null;
}

/** The step for a letter picked by hand: the first pass it's missing from, or one more front take. */
export function stepFor(counts: Counts, passes: View[], letter: string): Step {
  const pass = passes.findIndex((_, i) => !doneIn(counts, letter, passes, i));
  return pass < 0 ? { letter, pass: passes.length - 1, view: "front" } : { letter, pass, view: passes[pass] };
}
