import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWERS, answerValue, DAILY, dayKey, pickReviews, type Reviewable } from "../src/lib/review.ts";

const s = (id: string, concept: number, over: Partial<Reviewable> = {}): Reviewable => ({
  id, concept_id: concept, contributor_id: "someone", status: "pending", weighted_score: 0, view: "front", region: null, created_at: "2026-12-01T00:00:00Z", ...over,
});
const ids = (signs: Reviewable[], over: Partial<Parameters<typeof pickReviews>[1]> = {}) =>
  pickReviews(signs, { userId: "me", region: "Texas", exclude: [], ...over }).map((x) => x.id);

test("signing it differently approves the recording; only 'not right' counts against it", () => {
  assert.deepEqual(ANSWERS.map((a) => answerValue(a.id)), [1, 1, -1]);
});

test("picks three undecided signs, one per meaning", () => {
  const picked = ids([s("a", 1), s("a2", 1), s("b", 2), s("c", 3), s("d", 4)]);
  assert.equal(picked.length, DAILY);
  assert.deepEqual(picked, ["a", "b", "c"]);
});

test("never asks about your own, verified, side-view or already answered signs", () => {
  assert.deepEqual(ids([
    s("own", 1, { contributor_id: "me" }), s("done", 2, { status: "verified" }), s("side", 3, { view: "side" }), s("answered", 4), s("ok", 5),
  ], { exclude: ["answered"] }), ["ok"]);
});

test("disputed signs come back for a second opinion", () => {
  assert.deepEqual(ids([s("x", 1, { status: "disputed", weighted_score: -2 })]), ["x"]);
});

test("your region first, then closest to verified, then oldest", () => {
  assert.deepEqual(ids([
    s("old", 1, { created_at: "2026-11-01T00:00:00Z" }),
    s("close", 2, { weighted_score: 2 }),
    s("ok", 3, { region: "Oklahoma" }),
    s("tx", 4, { region: "Texas" }),
    s("new", 5),
  ], { count: 5 }), ["tx", "ok", "close", "old", "new"]);
});

test("the day follows the reviewer's own calendar", () => {
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});
