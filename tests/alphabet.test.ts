import assert from "node:assert/strict";
import { test } from "node:test";
import { toAslGloss } from "../src/lib/asl.ts";
import { LETTERS, matchesSearch, nextStep, passCount, passesFor, recordHref, stepFor, withTake, wordOf, type Counts } from "../src/lib/alphabet.ts";

const passes = passesFor(false);
const all = (front: number, side: number): Counts => Object.fromEntries(LETTERS.map((l) => [l, { front, side }]));
const entry = (l: string) => ({ english: `letter ${l}`, slug: `letter-${l}`, category: "alphabet", aliases: [] });

test("goes A to Z facing the camera, then A to Z from the side, then facing again", () => {
  let counts: Counts = {};
  const seen: string[] = [];
  let step = nextStep(counts, passes);
  while (step) {
    seen.push(`${step.letter}${step.view}`);
    counts = withTake(counts, step.letter, step.view);
    step = nextStep(counts, passes, step.letter);
  }
  assert.equal(seen.length, 78);
  assert.deepEqual([seen[0], seen[25], seen[26], seen[51], seen[52], seen[77]], ["afront", "zfront", "aside", "zside", "afront", "zfront"]);
});

test("picks up where someone left off, and comes back for letters they jumped over", () => {
  const counts = { a: { front: 1, side: 0 }, b: { front: 1, side: 0 } };
  assert.equal(nextStep(counts, passes)?.letter, "c");
  assert.equal(nextStep({ ...counts, m: { front: 1, side: 0 } }, passes, "m")?.letter, "n");
  const butC = { ...all(1, 0), c: { front: 0, side: 0 } };
  assert.deepEqual(nextStep(butC, passes, "z"), { letter: "c", pass: 0, view: "front" });
});

test("someone who can't turn does two front passes", () => {
  assert.deepEqual(nextStep(all(1, 0), passesFor(true)), { letter: "a", pass: 1, view: "front" });
  assert.equal(nextStep(all(2, 0), passesFor(true)), null);
  assert.equal(nextStep(all(2, 1), passes), null);
});

test("counts a pass and offers another take of a finished letter", () => {
  assert.equal(passCount({ a: { front: 1, side: 0 } }, passes, 0), 1);
  assert.equal(passCount(all(1, 1), passes, 2), 0);
  assert.equal(stepFor(all(1, 0), passes, "q").view, "side");
  assert.equal(stepFor(all(2, 1), passes, "q").view, "front");
});

test("letters show as capitals, have their own recording page, and don't crowd a search", () => {
  assert.equal(wordOf(entry("q")), "Q");
  assert.equal(wordOf({ english: "doctor", category: "people" }), "doctor");
  assert.equal(recordHref(entry("q")), "/contribute/alphabet?letter=q");
  assert.deepEqual(LETTERS.filter((l) => matchesSearch(entry(l), "e")), ["e"]);
  assert.equal(matchesSearch(entry("b"), "alph"), true);
  assert.equal(matchesSearch(entry("b"), "letter b"), true);
  assert.equal(matchesSearch(entry("c"), "letter b"), false);
});

test("contractions typed without an apostrophe still work", () => {
  const gloss = (t: string) => toAslGloss(t.split(" ")).gloss.join(" ");
  assert.equal(gloss("i dont know"), gloss("i don't know"));
  assert.equal(gloss("im sick"), "ME SICK");
  assert.equal(gloss("well"), "WELL");
});
